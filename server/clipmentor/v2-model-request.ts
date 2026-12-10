import {randomUUID} from 'node:crypto';
import {logViewing, responseTraceIds} from './v2-viewing-trace';
import type {ViewingMedia} from './v2-viewing-media';
import {getKey} from '../keystore';

export class V2PayloadError extends Error {}
export class V2TransportError extends Error {
  readonly reason: 'timeout' | 'http_5xx' | 'media_unavailable';
  constructor(reason: V2TransportError['reason'], message: string) {
    super(message);
    this.reason = reason;
  }
}
type RequestPhase = 'notes' | 'draft' | 'review';
export type V2ModelRequest = (instruction: string, input: unknown, schema: unknown,
  visualFrames: Buffer[] | undefined, phase: RequestPhase, listeningWindow?:readonly [number,number],
  draftDeadline?: AbortSignal) => Promise<unknown>;

const requestTimeoutMs = {notes:75_000, draft: 180_000, review: 120_000} satisfies Record<RequestPhase, number>;

// Both draft attempts share one clock. Only a local re-listen gets a shorter first attempt.
export async function requestV2Draft(request: V2ModelRequest, instruction: string, input: unknown, schema: unknown,
  signal: AbortSignal, listeningWindow?: readonly [number, number]) {
  const deadline = AbortSignal.timeout(requestTimeoutMs.draft);
  const send = (window?: readonly [number, number]) => request(instruction, input, schema, undefined, 'draft', window, deadline);
  try {
    return {raw: await send(listeningWindow), generationRetries: 0};
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof V2TransportError) || deadline.aborted) throw error;
    return {raw: await send(), generationRetries: 1};
  }
}

async function rejectedMedia(response: Response, externalFile: boolean, phase: RequestPhase) {
  if (response.status === 413 || response.status === 415) return true;
  const fileStatus = externalFile && [400,403,404,422].includes(response.status);
  if (phase === 'notes' && fileStatus) return true;
  if (!fileStatus && response.status !== 400) return false;
  const detail = await response.text();
  if (phase === 'notes') return /media|mime|video|audio|payload|too large|size limit/i.test(detail);
  if (/response[_ ]?schema|generation[_ ]?config|api[_ ]?key/iu.test(detail)) return false;
  return /file[_ ]?(?:uri|data)|videoMetadata|mime|cannot read media|(?:fetch|download|retrieve).{0,40}(?:url|uri|file|video|audio)|unsupported (?:media|video|audio)|payload too large|size limit/iu.test(detail);
}

export function requestV2Structured(sheets: Buffer[], signal: AbortSignal, media?:ViewingMedia): V2ModelRequest {
  const key = getKey('ROOTIFY_GATEWAY_API_KEY');
  if (!key) throw Error('blueprint_model_credential_required');
  const endpoint = 'https://rootifyaiapi.rootifyglobal.com/v1beta/models/gemini-3.8-flash:generateContent';
  const images = sheets.map(sheet => ({inlineData: {mimeType: 'image/jpeg', data: sheet.toString('base64')}}));
  type MediaPart = ({fileData:{mimeType:string;fileUri:string}} | {inlineData:{mimeType:string;data:string}})
    & {videoMetadata?:{startOffset:string;endOffset:string}};
  let heardMedia:MediaPart | undefined;
  const attempts = {notes:0,draft:0,review:0};
  let draftWindow:readonly [number,number] | undefined;
  function* viewingInputs(value:ViewingMedia): Generator<MediaPart> {
    if (value.videoUrl) yield {fileData:{mimeType:'video/mp4',fileUri:value.videoUrl}};
    if (value.video) yield {inlineData:{mimeType:'video/mp4',data:value.video.toString('base64')}};
    if (value.audio) yield {inlineData:{mimeType:'audio/mp3',data:value.audio.toString('base64')}};
  }
  class UnsupportedMedia extends Error {}
  const send = async (instruction:string, input:unknown, schema:unknown, visualFrames:Buffer[], phase:RequestPhase, part?:MediaPart, deadline=AbortSignal.timeout(requestTimeoutMs[phase])) => {
    const hasVideo = part && ('fileData' in part || part.inlineData.mimeType === 'video/mp4');
    signal.throwIfAborted();
    const includeSheets = phase !== 'notes' || !hasVideo;
    const body = JSON.stringify({systemInstruction: {parts: [{text: instruction}]},
      contents: [{role: 'user', parts: [{text: JSON.stringify(input)}, ...(includeSheets ? images : []),
        ...(part ? [part] : []),
        ...visualFrames.map(image => ({inlineData: {mimeType: 'image/jpeg', data: image.toString('base64')}}))]}],
      generationConfig: {responseMimeType: 'application/json', responseSchema: schema,
        temperature: 0.25, maxOutputTokens: phase === 'notes' ? 4096 : 12288, thinkingConfig: {thinkingLevel: 'LOW'}}});
    const start = performance.now();
    const trace = {
      stage:phase, attempt:++attempts[phase], requestId:randomUUID(), startedAt:new Date().toISOString(),
      requestBytes:Buffer.byteLength(body), listeningWindow:phase==='draft' ? draftWindow : undefined,
      jpegBytes:[...(includeSheets ? sheets : []),...visualFrames].reduce((n,v)=>n+v.length,0),
    };
    let response:Response | undefined;
    let headersMs:number | undefined;
    let outcome = 'request_failed';
    try {
      response = await fetch(endpoint, {method:'POST', redirect:'error', signal:AbortSignal.any([signal, deadline]),
        headers:{'Content-Type':'application/json','x-goog-api-key':key,'x-request-id':trace.requestId},body});
      headersMs = Math.round(performance.now()-start);
      const failure = `Blueprint ${phase} HTTP ${response.status}`;
      if (response.status === 408) throw new V2TransportError('timeout', failure);
      if (response.status >= 500 && response.status < 600) throw new V2TransportError('http_5xx', failure);
      if (!response.ok && part && await rejectedMedia(response,'fileData' in part,phase)) {
        throw new UnsupportedMedia(failure);
      }
      if (!response.ok) throw Error(failure);
      const data = await response.json();
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts;
      if (Array.isArray(parts) && parts.some(part => part.functionCall || part.functionResponse || part.executableCode || part.codeExecutionResult)) {
        throw Error('blueprint_unexpected_model_tool');
      }
      if (candidate?.finishReason !== 'STOP' || !Array.isArray(parts)) throw new V2PayloadError('blueprint_response_incomplete');
      try {
        const result = JSON.parse(parts.filter(part => !part.thought).map(part => part.text).join(''));
        outcome = 'response_parsed';
        return result;
      }
      catch {throw new V2PayloadError('blueprint_response_invalid_json');}
    } catch (error) {
      if (signal.aborted) outcome = 'cancelled';
      else if (error instanceof V2PayloadError) outcome = 'invalid_payload';
      else if (error instanceof UnsupportedMedia) outcome = 'unsupported_media';
      else if (response && !response.ok) outcome = 'http_error';
      signal.throwIfAborted();
      const cause = error instanceof Error ? error.cause as {code?: string} | undefined : undefined;
      if (deadline.aborted || ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'ETIMEDOUT'].includes(cause?.code ?? '')) {
        outcome = 'timeout';
        throw new V2TransportError('timeout', `Blueprint ${phase} request timed out`);
      }
      throw error;
    } finally {
      // A proxy may stream an error body after its status has already decided the route.
      // Cancellation is cleanup; preserve the original HTTP error if the stream already failed.
      if (response && !response.ok && !response.bodyUsed) {
        void response.body?.cancel().catch(() => {});
      }
      const route = !part ? 'frames' : 'fileData' in part ? 'r2' : hasVideo ? 'inline_video' : 'inline_audio';
      logViewing({...trace,route,sentWindow:part?.videoMetadata,outcome,elapsedMs:Math.round(performance.now()-start),headersMs,
        status:response?.status,responseIds:response && responseTraceIds(response.headers,key)});
    }
  };
  return async (instruction,input,schema,frames=[],phase,listeningWindow,draftDeadline) => {
    if (phase === 'draft' && listeningWindow) draftWindow = listeningWindow;
    if (phase === 'notes' && media) {
      const deadline = AbortSignal.timeout(requestTimeoutMs.notes);
      for (const part of viewingInputs(media)) {
        if (deadline.aborted) break;
        try {
          const result = await send(instruction,input,schema,frames,phase,part,deadline);
          heardMedia = part;
          return result;
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof UnsupportedMedia || error instanceof V2TransportError || error instanceof TypeError)) throw error;
        }
      }
      throw new UnsupportedMedia('blueprint_viewing_inputs_unavailable');
    }
    if (phase === 'draft' && heardMedia && listeningWindow) {
      const part = heardMedia;
      heardMedia = undefined; // Any existing draft transport retry uses the verified transcript and frames.
      try {
        const videoMetadata = 'inlineData' in part && part.inlineData.mimeType === 'audio/mp3' ? undefined : {
          startOffset:listeningWindow[0].toFixed(3)+'s',endOffset:listeningWindow[1].toFixed(3)+'s',
        };
        const mediaDeadline = AbortSignal.timeout(75_000);
        const deadline = draftDeadline ? AbortSignal.any([draftDeadline, mediaDeadline]) : mediaDeadline;
        return await send(instruction,input,schema,frames,phase,{...part,videoMetadata},deadline);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof UnsupportedMedia || error instanceof TypeError) {
          throw new V2TransportError('media_unavailable', 'Blueprint draft media unavailable');
        }
        throw error;
      }
    }
    return send(instruction,input,schema,frames,phase,undefined,draftDeadline);
  };
}
