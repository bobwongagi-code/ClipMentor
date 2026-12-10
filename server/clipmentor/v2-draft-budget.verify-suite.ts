import assert from 'node:assert/strict';
import {requestV2Draft, requestV2Structured} from './v2-model-request';

export async function verifyDraftBudget() {
  const originalTimeout = AbortSignal.timeout;
  const originalFetch = globalThis.fetch;
  const signal = new AbortController().signal;
  try {
    // An early gateway rejection can keep streaming its body after sending headers.
    // Release that response before starting the frames attempt.
    let cancelled = false;
    let calls = 0;
    globalThis.fetch = async () => {
      if (++calls === 1) {
        return new Response(new ReadableStream({cancel() { cancelled = true; }}), {status:503});
      }
      assert.ok(cancelled, 'release the gateway error body before retrying');
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'{}'}]}}]});
    };
    const early = await requestV2Draft(requestV2Structured([],signal),'',{}, {},signal);
    assert.equal(early.generationRetries,1);
    assert.equal(calls,2);

    for (const [status,message] of [[400,'Invalid generationConfig.responseSchema for video'], [403,'API key denied']] as const) {
      const scoped = requestV2Structured([],signal,{videoUrl:'https://media.invalid/example'});
      let sends = 0;
      globalThis.fetch = async () => ++sends === 1
        ? Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'{}'}]}}]})
        : new Response(message,{status});
      await scoped('',{}, {},undefined,'notes');
      await assert.rejects(requestV2Draft(scoped,'',{}, {},signal,[1,2]),new RegExp('HTTP '+status));
      assert.equal(sends,2,'a request-level rejection must not send the same draft again');
    }

    // Drive the actual fetch signal without sleeping. The fallback inherits the original deadline.
    for (const expiry of ['media', 'fallback', 'total'] as const) {
      const stageClock = new AbortController();
      const mediaClock = new AbortController();
      const routes: string[] = [];
      const timers: number[] = [];
      const request = requestV2Structured([Buffer.from('jpeg')], signal, {videoUrl:'https://media.invalid/example'});
      const ok = () => Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'{}'}]}}]});
      globalThis.fetch = async (_url, init) => {
        const parts = JSON.parse(String(init?.body)).contents[0].parts as {fileData?:unknown}[];
        routes.push(parts.some(part => part.fileData) ? 'r2' : 'frames');
        if (routes.length === 1) return ok();
        assert.ok(init?.signal && !init.signal.aborted);
        if (routes.length === 2) {
          (expiry === 'total' ? stageClock : mediaClock).abort();
          init.signal.throwIfAborted();
          assert.fail('media must be cancelled');
        }
        if (expiry === 'fallback') {
          stageClock.abort();
          init.signal.throwIfAborted();
          assert.fail('frames must stop at the draft deadline');
        }
        return ok();
      };
      await request('',{}, {},undefined,'notes');
      try {
        AbortSignal.timeout = ms => {
          timers.push(ms);
          if (ms === 180_000) return stageClock.signal;
          assert.equal(ms,75_000);
          return mediaClock.signal;
        };
        const draftRequest = requestV2Draft(request,'',{}, {},signal,[1,3.5]);
        if (expiry === 'media') assert.equal((await draftRequest).generationRetries,1);
        else await assert.rejects(draftRequest,/draft request timed out/);
      } finally { AbortSignal.timeout = originalTimeout; }
      assert.deepEqual(routes,expiry === 'total' ? ['r2','r2'] : ['r2','r2','frames']);
      assert.deepEqual(timers,[180_000,75_000]);
    }
  } finally {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  }
}
