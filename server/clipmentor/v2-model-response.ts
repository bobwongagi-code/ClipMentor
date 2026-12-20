import {createParser} from 'eventsource-parser';

type ParseLocation = 'sse_packet' | 'model_text';

export class V2PayloadError extends Error {
  readonly diagnostic: {code:string;finishReason?:string;packetCode?:number;
    parseLocation?:ParseLocation;sseEventCount?:number;textBytes?:number};
  constructor(message:string,reason?:unknown,code?:unknown){
    super(message);
    this.diagnostic={code:message,
      ...(typeof reason==='string'&&/^[A-Z_]{1,48}$/.test(reason)?{finishReason:reason}:{}),
      ...(typeof code==='number'&&Number.isSafeInteger(code)?{packetCode:code}:{})};
  }
}

type Part = {
  text?: string; thought?: boolean; functionCall?: unknown; functionResponse?: unknown;
  executableCode?: unknown; codeExecutionResult?: unknown;
};
type Candidate = {index?: number; content?: {parts?: Part[]}; finishReason?: string};

function checkParts(parts: Part[]) {
  if (parts.some(p => 'functionCall' in p || 'functionResponse' in p || 'executableCode' in p || 'codeExecutionResult' in p)) {
    throw Error('blueprint_unexpected_model_tool');
  }
}

export function streamLiveness() {
  const local = new AbortController();
  const expire = () => local.abort();
  let timer = setTimeout(expire, 90_000);
  return {
    signal: local.signal,
    onActivity() {
      clearTimeout(timer);
      timer = setTimeout(expire, 60_000);
    },
    close() { clearTimeout(timer); },
  };
}

export async function readStreamResponse(response: Response, signal: AbortSignal, onBytes: () => void,
  onFirstText: () => void, onModelVersion?: (value:string) => void) {
  if (!response.body) throw new V2PayloadError('blueprint_response_incomplete');
  const text: string[] = [];
  let reason: string | undefined;
  let sseEventCount = 0;
  function parseJson(raw: string, parseLocation: ParseLocation) {
    try {
      return JSON.parse(raw);
    } catch {
      const error = new V2PayloadError('blueprint_response_invalid_json', reason ?? 'MISSING');
      error.diagnostic.parseLocation = parseLocation;
      error.diagnostic.sseEventCount = sseEventCount;
      error.diagnostic.textBytes = Buffer.byteLength(text.join(''));
      throw error;
    }
  }
  function finish() {
    if (reason !== 'STOP') throw new V2PayloadError('blueprint_response_incomplete',reason??'MISSING');
    return parseJson(text.join(''), 'model_text');
  }
  const parser = createParser({onEvent({data}) {
    if (!data.trim() || data.trim() === '[DONE]') return;
    sseEventCount++;
    const packet = parseJson(data, 'sse_packet');
    if (typeof packet?.modelVersion === 'string') onModelVersion?.(packet.modelVersion);
    if (packet?.error) throw new V2PayloadError('blueprint_response_incomplete','ERROR_PACKET',packet.error.code);
    const candidates: Candidate[] = packet?.candidates ?? [];
    for (const [i, candidate] of candidates.entries()) {
      const parts = candidate.content?.parts ?? [];
      checkParts(parts);
      if ((candidate.index ?? i) !== 0) continue;
      for (const part of parts) {
        if (part.thought || !part.text) continue;
        if (!text.length) onFirstText();
        text.push(part.text);
      }
      if (candidate.finishReason) reason = candidate.finishReason;
    }
  }});
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, {once:true});
  try {
    signal.throwIfAborted();
    for (;;) {
      const {done, value} = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (value.byteLength) {
        onBytes();
        parser.feed(decoder.decode(value, {stream:true}));
      }
    }
    parser.feed(decoder.decode() + '\n\n');
    return finish();
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
