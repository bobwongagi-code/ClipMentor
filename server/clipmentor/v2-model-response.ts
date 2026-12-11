import {createParser} from 'eventsource-parser';

export class V2PayloadError extends Error {}

function parseJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new V2PayloadError('blueprint_response_invalid_json');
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

function finish(reason: string | undefined, text: string) {
  if (reason !== 'STOP') throw new V2PayloadError('blueprint_response_incomplete');
  return parseJson(text);
}

export async function readNotesResponse(response: Response) {
  const candidate: Candidate | undefined = (await response.json())?.candidates?.[0];
  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts)) throw new V2PayloadError('blueprint_response_incomplete');
  if (parts.some(p => p.functionCall || p.functionResponse || p.executableCode || p.codeExecutionResult)) {
    throw Error('blueprint_unexpected_model_tool');
  }
  return finish(candidate?.finishReason, parts.filter(p => !p.thought).map(p => p.text).join(''));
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

export async function readStreamResponse(response: Response, signal: AbortSignal, onBytes: () => void, onFirstText: () => void) {
  if (!response.body) throw new V2PayloadError('blueprint_response_incomplete');
  const text: string[] = [];
  let reason: string | undefined;
  const parser = createParser({onEvent({data}) {
    if (!data.trim() || data.trim() === '[DONE]') return;
    const packet = parseJson(data);
    if (packet?.error) throw new V2PayloadError('blueprint_response_incomplete');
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
    return finish(reason, text.join(''));
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
