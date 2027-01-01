import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {getKey} from '../keystore';
import type {BlueprintRequest} from './production-types';
import {readStreamResponse,streamMetrics,V2PayloadError} from './v2-model-response';
import {hashBody,requestModel} from './v3-protocol';

export type Phase='cutplan'|'mentor'|'final'|'translation';
type IO={send:(body:string,id:string,signal:AbortSignal)=>Promise<Response>;
  sleep:(ms:number,signal:AbortSignal)=>Promise<void>;now:()=>number;timeout:(ms:number)=>AbortSignal};
const gateway:IO={
  now:Date.now,timeout:ms=>AbortSignal.timeout(ms),sleep:(ms,signal)=>delay(ms,undefined,{signal}),
  async send(body,id,signal) {
    const key=getKey('ROOTIFY_GATEWAY_API_KEY');
    if(!key)throw Error('blueprint_model_credential_required');
    const url=`https://rootifyaiapi.rootifyglobal.com/v1beta/models/${requestModel}:streamGenerateContent?alt=sse`;
    return fetch(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key,'x-request-id':id},
      redirect:'error',signal,body});
  },
};
export class GatewayFailure extends Error {}
// Never catch a failed journal write, cancellation or lost reservation as a translation miss.
export function serialTransport(parent:AbortSignal,allowRetry:boolean,record:(r:BlueprintRequest)=>Promise<void>,io:IO=gateway) {
  return async (phase:Phase,body:string):Promise<unknown>=>{
    const bodySha256=hashBody(body);
    for(let attempt=1;;attempt++) {
      parent.throwIfAborted();
      const row:BlueprintRequest={phase,route:phase==='translation'?'text':'inline_video',attempt,bodySha256,
        requestId:randomUUID(),requestedModel:requestModel,startedAt:new Date(io.now()).toISOString(),outcome:'pending'};
      await record({...row});
      const start=io.now();
      const signal=AbortSignal.any([parent,io.timeout(300000)]);
      const metrics=streamMetrics();
      let value:unknown,retry=false;
      try {
        signal.throwIfAborted();
        const response=await io.send(body,row.requestId,signal);
        row.status=response.status;
        if(row.status!==200) {
          await response.body?.cancel();
          throw Error('v3_http_failure');
        }
        value=await readStreamResponse(response,signal,()=>{},()=>{row.ttftMs=io.now()-start;},
          model=>{row.modelVersion=model;},undefined,metrics,undefined,usage=>{row.usage={...row.usage,...usage};},true);
        signal.throwIfAborted();
        if(io.now()-start>=300000)throw Error('v3_timeout');
        row.outcome='response_parsed';
      } catch(error) {
        row.outcome=parent.aborted?'cancelled':signal.aborted||io.now()-start>=300000?'timeout':
          row.status!==undefined&&row.status!==200?'http_error':error instanceof V2PayloadError?'invalid_payload':'request_failed';
        const incomplete=attempt===1&&row.status===200&&error instanceof V2PayloadError&&
          error.message==='blueprint_response_incomplete'&&error.diagnostic.finishReason!=='ERROR_PACKET'&&
          metrics.finishReason==='MISSING'&&!metrics.parseLocation&&!signal.aborted&&io.now()-start<300000;
        if(incomplete)row.incompleteFirstAttempt=true;
        retry=incomplete&&phase!=='translation'&&allowRetry;
      }
      row.elapsedMs=io.now()-start;
      row.finishReason=metrics.finishReason;
      await record(row);
      parent.throwIfAborted();
      if(retry)await io.sleep(15000,parent);
      await io.sleep(3000,parent);
      if(retry)continue;
      if(row.outcome!=='response_parsed')throw new GatewayFailure(`v3_${phase}_${row.outcome}_${row.status??0}_${row.finishReason}`);
      return value;
    }
  };
}
