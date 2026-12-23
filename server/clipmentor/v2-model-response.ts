import {createParser} from 'eventsource-parser';

type ParseLocation = 'sse_packet' | 'model_text';

export type StreamMetrics = {
  sseEventCount:number; textBytes:number; startsWithBrace:boolean|null; firstCharCode?:number|null;
  finishReason:string; parseLocation:ParseLocation|null;
};

export function streamMetrics(): StreamMetrics {
  return {sseEventCount:0, textBytes:0, startsWithBrace:null, firstCharCode:null, finishReason:'MISSING', parseLocation:null};
}

function isReason(value:unknown): value is string {
  return typeof value === 'string' && /^[A-Z_]{1,48}$/.test(value);
}

export class V2PayloadError extends Error {
  readonly diagnostic: {code:string;finishReason?:string;packetCode?:number;
    parseLocation?:ParseLocation;sseEventCount?:number;textBytes?:number;startsWithBrace?:boolean|null; firstCharCode?:number|null;
    contractViolation?:'missing_required'};
  constructor(message:string,reason?:unknown,code?:unknown){
    super(message);
    this.diagnostic={code:message,
      ...(isReason(reason)?{finishReason:reason}:{}),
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

export function streamLiveness(initialMs = 90_000, idleMs = 60_000) {
  const local = new AbortController();
  const expire = () => local.abort();
  let timer = setTimeout(expire, initialMs);
  return {
    signal: local.signal,
    onActivity() {
      clearTimeout(timer);
      timer = setTimeout(expire, idleMs);
    },
    close() { clearTimeout(timer); },
  };
}

export async function readStreamResponse(response: Response, signal: AbortSignal, onBytes: () => void,
  onFirstText: () => void, onModelVersion?: (value:string) => void, schema?:unknown, metrics=streamMetrics(), onUsable?:()=>void) {
  if (!response.body) throw new V2PayloadError('blueprint_response_incomplete');
  const text: string[] = [];
  function invalid(location: ParseLocation, violation?:'missing_required'): never {
    metrics.parseLocation = location;
    const error = new V2PayloadError('blueprint_response_invalid_json');
    Object.assign(error.diagnostic, metrics);
    if (violation) error.diagnostic.contractViolation = violation;
    throw error;
  }
  function parseJson(raw: string, location: ParseLocation): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      invalid(location);
    }
  }
  function finish() {
    if (metrics.finishReason !== 'STOP') throw new V2PayloadError('blueprint_response_incomplete',metrics.finishReason);
    const value = parseJson(text.join(''), 'model_text');
    if (schema && typeof schema === 'object' && 'type' in schema && schema.type === 'OBJECT'
        && 'required' in schema && Array.isArray(schema.required)
        && (!value || typeof value !== 'object' || Array.isArray(value)
          || schema.required.some(key => !Object.hasOwn(value,key)))) invalid('model_text','missing_required');
    return value;
  }
  const parser = createParser({onEvent({data}) {
    if (!data.trim() || data.trim() === '[DONE]') return;
    metrics.sseEventCount++;
    const packet = parseJson(data, 'sse_packet') as {
      modelVersion?:string; error?:{code?:number}; candidates?:Candidate[];
    };
    if (typeof packet?.modelVersion === 'string') onModelVersion?.(packet.modelVersion);
    if (packet?.error) throw new V2PayloadError('blueprint_response_incomplete','ERROR_PACKET',packet.error.code);
    const candidates: Candidate[] = packet?.candidates ?? [];
    for (const [i, candidate] of candidates.entries()) {
      const parts = candidate.content?.parts ?? [];
      checkParts(parts);
      if ((candidate.index ?? i) !== 0) continue;
      if (candidate.finishReason) {
        metrics.finishReason = isReason(candidate.finishReason) ? candidate.finishReason : 'UNKNOWN';
      }
      for (const part of parts) {
        if (part.thought || !part.text) continue;
        if (typeof part.text !== 'string') invalid('model_text');
        if (!text.length) onFirstText();
        text.push(part.text);
        metrics.textBytes += Buffer.byteLength(part.text);
        if (metrics.startsWithBrace === null) {
          const first = /[^ \t\r\n]/.exec(part.text);
          if (!first) continue;
          metrics.firstCharCode = part.text.codePointAt(first.index);
          metrics.startsWithBrace = first[0] === '{';
          if (!metrics.startsWithBrace) invalid('model_text');
        }
      }
    }
    // A partial object may still be followed by an error packet. Wait for a validated STOP, not EOF.
    if (onUsable && metrics.finishReason === 'STOP') {
      finish();
      onUsable();
      onUsable = undefined;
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
