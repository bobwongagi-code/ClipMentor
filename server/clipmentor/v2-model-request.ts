import {getKey} from '../keystore';

export class V2PayloadError extends Error {}
export class V2TransportError extends Error {
  readonly reason: 'timeout' | 'http_5xx';
  constructor(reason: 'timeout' | 'http_5xx', message: string) {
    super(message);
    this.reason = reason;
  }
}
type RequestPhase = 'draft' | 'review';
export type V2ModelRequest = (instruction: string, input: unknown, schema: unknown,
  visualFrames: Buffer[] | undefined, phase: RequestPhase) => Promise<unknown>;

const requestTimeoutMs = {draft: 180_000, review: 120_000} satisfies Record<RequestPhase, number>;

export function requestV2Structured(sheets: Buffer[], signal: AbortSignal): V2ModelRequest {
  const key = getKey('ROOTIFY_GATEWAY_API_KEY');
  if (!key) throw Error('blueprint_model_credential_required');
  const endpoint = 'https://rootifyaiapi.rootifyglobal.com/v1beta/models/gemini-3.8-flash:generateContent';
  const images = sheets.map(sheet => ({inlineData: {mimeType: 'image/jpeg', data: sheet.toString('base64')}}));
  return async (instruction, input, schema, visualFrames = [], phase) => {
    signal.throwIfAborted();
    const deadline = AbortSignal.timeout(requestTimeoutMs[phase]);
    try {
      const response = await fetch(endpoint, {method: 'POST', redirect: 'error',
        signal: AbortSignal.any([signal, deadline]),
        headers: {'Content-Type': 'application/json', 'x-goog-api-key': key},
        body: JSON.stringify({systemInstruction: {parts: [{text: instruction}]},
          contents: [{role: 'user', parts: [{text: JSON.stringify(input)}, ...images,
            ...visualFrames.map(image => ({inlineData: {mimeType: 'image/jpeg', data: image.toString('base64')}}))]}],
          generationConfig: {responseMimeType: 'application/json', responseSchema: schema,
            temperature: 0.25, maxOutputTokens: 12288, thinkingConfig: {thinkingLevel: 'LOW'}}}),
      });
      const failure = `Blueprint ${phase} HTTP ${response.status}`;
      if (response.status === 408) throw new V2TransportError('timeout', failure);
      if (response.status >= 500 && response.status < 600) throw new V2TransportError('http_5xx', failure);
      if (!response.ok) throw Error(failure);
      const data = await response.json();
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts;
      if (Array.isArray(parts) && parts.some(part => part.functionCall || part.functionResponse || part.executableCode || part.codeExecutionResult)) {
        throw Error('blueprint_unexpected_model_tool');
      }
      if (candidate?.finishReason !== 'STOP' || !Array.isArray(parts)) throw new V2PayloadError('blueprint_response_incomplete');
      try {return JSON.parse(parts.filter(part => !part.thought).map(part => part.text).join(''));}
      catch {throw new V2PayloadError('blueprint_response_invalid_json');}
    } catch (error) {
      signal.throwIfAborted();
      const cause = error instanceof Error ? error.cause as {code?: string} | undefined : undefined;
      if (deadline.aborted || ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'ETIMEDOUT'].includes(cause?.code ?? '')) {
        throw new V2TransportError('timeout', `Blueprint ${phase} request timed out`);
      }
      throw error;
    }
  };
}
