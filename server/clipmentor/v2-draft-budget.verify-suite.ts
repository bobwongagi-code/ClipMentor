import {createProductionStageEffects} from './production-stage-effects';
import type {ProductionTask} from './production-types';
import {streamReply} from './v2-model-stream.verify-suite';
import assert from 'node:assert/strict';
import {requestV2Draft, requestV2Polish, requestV2Review, requestV2Structured} from './v2-model-request';

export async function verifyDraftBudget() {
  const originalTimeout = AbortSignal.timeout;
  const originalFetch = globalThis.fetch;
  const signal = new AbortController().signal;
  try {
    for(const allowRetry of [false,true]){
      const task={stage:'blueprint',repairs:0,effects:{},attempts:{model:0},input:{humanBlueprintReview:true,
        gatewayRecovery:allowRetry?'bounded':'none',budget:{model:1,preview_review:1}}} as unknown as ProductionTask;
      const noop=async()=>{};
      const rows=()=>Object.values(task.effects)[0]?.requests??[];
      const sent:string[]=[];
      const stage=createProductionStageEffects(task,{check:()=>{},checkPause:noop,published:noop,save:noop});
      globalThis.fetch=async (_url,init)=>{
        const id=new Headers(init?.headers).get('x-request-id')!;
        const pending=rows().at(-1)!;
        assert.equal(pending.requestId,id);
        assert.equal(pending.outcome,'pending');
        sent.push(id);
        if(pending.attempt===1)return new Response('',{status:pending.phase==='notes'?415:503});
        return streamReply({ok:true});
      };
      const run=()=>stage.effect('model','blueprint-v2',async operationId=>{
        const request=requestV2Structured([],signal,{videoUrl:'https://media.invalid/test',video:Buffer.from('fixture')},
          undefined,{allowRetry,record:entry=>stage.recordBlueprintRequest(operationId,entry)});
        const notes=()=>request('',{}, {},undefined,'notes');
        const draft=()=>requestV2Draft(request,'',{}, {},signal);
        const review=()=>requestV2Review(request,'',{}, {},undefined,signal);
        if(allowRetry){
          await notes();
          assert.equal((await draft()).generationRetries,1);
          await review();
          return requestV2Polish(request,'',{}, {},signal);
        }
        await assert.rejects(notes(),/HTTP 415/);
        await assert.rejects(draft(),/HTTP 503/);
        await assert.rejects(review(),/HTTP 503/);
        return requestV2Polish(request,'',{}, {},signal);
      });
      if(allowRetry){
        assert.deepEqual(await run(),{ok:true});
        assert.deepEqual(await run(),{ok:true},'reuse the completed operation without resending requests');
      }else await assert.rejects(run(),/HTTP 503/);
      assert.equal(task.attempts.model,1);
      assert.equal(Object.values(task.effects)[0].status,allowRetry?'completed':'failed');
      assert.deepEqual(rows().map(r=>r.requestId),sent);
      assert.equal(new Set(sent).size,allowRetry?8:4);
      assert.deepEqual(rows().map(r=>[r.phase,r.route,r.attempt,r.status,r.outcome]),[
        ['notes','r2',1,415,'unsupported_media'],['notes','inline_video',2,200,'response_parsed'],
        ['draft','frames',1,503,'http_error'],['draft','frames',2,200,'response_parsed'],
        ['review','frames',1,503,'http_error'],['review','frames',2,200,'response_parsed'],
        ['polish','frames',1,503,'http_error'],['polish','frames',2,200,'response_parsed'],
      ].filter(row=>allowRetry||row[2]===1));
    }
    // An early gateway rejection can keep streaming its body after sending headers.
    // Release that response before starting the frames attempt.
    let cancelled = false;
    let calls = 0;
    globalThis.fetch = async () => {
      if (++calls === 1) {
        return new Response(new ReadableStream({cancel() { cancelled = true; }}), {status:503});
      }
      assert.ok(cancelled, 'release the gateway error body before retrying');
      return streamReply({});
    };
    const early = await requestV2Draft(requestV2Structured([],signal),'',{}, {},signal);
    assert.equal(early.generationRetries,1);
    assert.equal(calls,2);

    for (const [status,message] of [[400,'Invalid generationConfig.responseSchema for video'], [403,'API key denied']] as const) {
      const scoped = requestV2Structured([],signal,{videoUrl:'https://media.invalid/example'});
      let sends = 0;
      globalThis.fetch = async () => ++sends === 1
        ? streamReply({})
        : new Response(message,{status});
      await scoped('',{}, {},undefined,'notes');
      await assert.rejects(requestV2Draft(scoped,'',{}, {},signal),new RegExp('HTTP '+status));
      assert.equal(sends,2,'a request-level rejection must not send the same draft again');
    }

    // A stream stalled until the shared deadline cannot start another 240-second attempt.
    const stageClock = new AbortController();
    let started = 0;
    AbortSignal.timeout = ms => {
      assert.equal(ms,240_000);
      return stageClock.signal;
    };
    globalThis.fetch = async (_url,init) => {
      started++;
      stageClock.abort();
      init?.signal?.throwIfAborted();
      assert.fail('draft must be cancelled');
    };
    await assert.rejects(requestV2Draft(requestV2Structured([],signal),'',{}, {},signal),/draft request timed out/);
    assert.equal(started,1);

    // Review transport 5xx retries once within the remaining 210s budget and preserves visual frames.
    AbortSignal.timeout = originalTimeout;
    cancelled = false;
    calls = 0;
    const visualFrame = Buffer.from('jpeg-fixture');
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      const parts = body.contents?.[0]?.parts ?? [];
      assert.ok(parts.some((p: {inlineData?: {data?: string}}) => p.inlineData?.data === visualFrame.toString('base64')));
      if (++calls === 1) {
        return new Response(new ReadableStream({cancel() { cancelled = true; }}), {status:503});
      }
      assert.ok(cancelled, 'release the review gateway error body before retrying');
      return streamReply({ok:true});
    };
    assert.deepEqual(await requestV2Review(requestV2Structured([],signal),'',{}, {},[visualFrame],signal),{ok:true});
    assert.equal(calls,2);

    for (const status of [400, 403] as const) {
      let sends = 0;
      globalThis.fetch = async () => { sends++; return new Response('rejected',{status}); };
      await assert.rejects(requestV2Review(requestV2Structured([],signal),'',{}, {},undefined,signal),new RegExp('HTTP '+status));
      assert.equal(sends,1,'a non-5xx review rejection must not retry');
    }

    for (const phase of ['review','polish'] as const) {
      const clock = new AbortController();
      let started = 0;
      AbortSignal.timeout = ms => {
        assert.equal(ms,phase==='review'?210_000:120_000);
        return clock.signal;
      };
      globalThis.fetch = async (_url, init) => {
        started++;
        clock.abort();
        init?.signal?.throwIfAborted();
        assert.fail(phase+' must be cancelled');
      };
      const request=requestV2Structured([],signal);
      await assert.rejects(phase==='review'?requestV2Review(request,'',{}, {},undefined,signal)
        :requestV2Polish(request,'',{}, {},signal),new RegExp(phase+' request timed out'));
      assert.equal(started,1);
    }
  } finally {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  }
}
