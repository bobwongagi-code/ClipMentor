import assert from 'node:assert/strict';
import {requestV2Draft, requestV2Review, requestV2Structured} from './v2-model-request';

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
      await assert.rejects(requestV2Draft(scoped,'',{}, {},signal),new RegExp('HTTP '+status));
      assert.equal(sends,2,'a request-level rejection must not send the same draft again');
    }

    // A stream stalled until the shared deadline cannot start another 180-second attempt.
    const stageClock = new AbortController();
    let started = 0;
    AbortSignal.timeout = ms => {
      assert.equal(ms,180_000);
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

    // Review transport 5xx retries once within the remaining 120s budget and preserves visual frames.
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
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"ok":true}'}]}}]});
    };
    assert.deepEqual(await requestV2Review(requestV2Structured([],signal),'',{}, {},[visualFrame],signal),{ok:true});
    assert.equal(calls,2);

    for (const status of [400, 403] as const) {
      let sends = 0;
      globalThis.fetch = async () => { sends++; return new Response('rejected',{status}); };
      await assert.rejects(requestV2Review(requestV2Structured([],signal),'',{}, {},undefined,signal),new RegExp('HTTP '+status));
      assert.equal(sends,1,'a non-5xx review rejection must not retry');
    }

    const reviewClock = new AbortController();
    let reviewStarted = 0;
    AbortSignal.timeout = ms => {
      assert.equal(ms,120_000);
      return reviewClock.signal;
    };
    globalThis.fetch = async (_url, init) => {
      reviewStarted++;
      reviewClock.abort();
      init?.signal?.throwIfAborted();
      assert.fail('review must be cancelled');
    };
    await assert.rejects(requestV2Review(requestV2Structured([],signal),'',{}, {},undefined,signal),/review request timed out/);
    assert.equal(reviewStarted,1);
  } finally {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  }
}
