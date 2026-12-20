import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {requestV2Draft, requestV2Polish, requestV2Review, requestV2Structured, V2PayloadError, V2TransportError} from './v2-model-request';

function event(parts: unknown[], finishReason?: string) {
  return 'data: ' + JSON.stringify({candidates:[{content:{parts}, finishReason}]}) + '\r\n\r\n';
}

export function streamReply(value: unknown) {
  return new Response(event([{text:JSON.stringify(value)}], 'STOP'));
}

export function modelReply(url: Parameters<typeof fetch>[0], output: unknown) {

  assert.ok(String(url).endsWith(':streamGenerateContent?alt=sse'));
  return streamReply(output);
}

// The R2 header timeout leaves 90 seconds for the next route, even while bytes keep arriving.
async function verifyNotesMediaBudget(signal: AbortSignal) {
  const originalTimeout = AbortSignal.timeout;
  const routes: string[] = [];
  let deadlines = 0;
  let cancelled = false;
  let body!: ReadableStreamDefaultController<Uint8Array>;
  try {
    AbortSignal.timeout = ms => {
      assert.equal(ms,180_000);
      deadlines++;
      const deadline = new AbortController();
      setTimeout(() => deadline.abort(),ms);
      return deadline.signal;
    };
    globalThis.fetch = async (url,init) => {
      assert.ok(String(url).endsWith(':streamGenerateContent?alt=sse'));
      assert.equal(new Headers(init?.headers).get('accept'),'text/event-stream');
      const parts = JSON.parse(String(init?.body)).contents[0].parts;
      if (parts.some((p:{fileData?:object}) => p.fileData)) {
        routes.push('r2');
        const active = init!.signal!;
        return new Promise<Response>((_resolve,reject) =>
          active.addEventListener('abort', () => reject(active.reason), {once:true}));
      }
      routes.push(parts.at(-1).inlineData.mimeType);
      return new Response(new ReadableStream({
        start(controller) { body = controller; },
        cancel() { cancelled = true; },
      }), {headers:{'x-oneapi-request-id':'notes-deadline'}});
    };
    const media = {videoUrl:'https://media.invalid/example',video:Buffer.from('video'),audio:Buffer.from('audio')};
    const notes = requestV2Structured([],signal,media);
    const expired = assert.rejects(notes('',{}, {},undefined,'notes'), /blueprint_viewing_inputs_unavailable/);
    mock.timers.tick(90_000);
    await settle();
    assert.deepEqual(routes,['r2','video/mp4']);
    mock.timers.tick(45_000);
    body.enqueue(Buffer.from(': ping\n\n'));
    await settle();
    assert.equal(cancelled,false);
    mock.timers.tick(44_999);
    body.enqueue(Buffer.from(': ping\n\n'));
    await settle();
    mock.timers.tick(1);
    await expired;
    assert.ok(cancelled);
    assert.equal(deadlines,1);
    assert.deepEqual(routes,['r2','video/mp4']);
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
}

export async function verifyModelStream() {
  const originalFetch = globalThis.fetch;
  const originalInfo = console.info;
  const originalTimeout = AbortSignal.timeout;
  const signal = new AbortController().signal;
  const logs: {stage:string; phase:string; requestId:string; modelVersion:string|null; outcome:string;
    route:string; startsWithBrace:boolean|null; parseLocation:string|null; sseEventCount:number; textBytes:number; finishReason:string;
    attempt:number; headersMs?:number; firstTextMs?:number;
    payload?:V2PayloadError['diagnostic']; status?:number; responseIds?:{'x-oneapi-request-id'?:string}}[] = [];
  console.info = (_tag, message) => logs.push(JSON.parse(message));
  const headers = {'x-oneapi-request-id':'test-stream-42'};
  const draft = () => requestV2Draft(requestV2Structured([],signal),'',{}, {},signal);
  const review = () => requestV2Review(requestV2Structured([],signal),'',{}, {},undefined,signal);
  try {
    const wire = ': heartbeat\r\n\r\n' + event([{thought:true,text:'ignore'}])
      + event([{text:'{"title":"汉'}]) + event([{text:'🙂"}'}], 'STOP') + 'data: [DONE]\n\n';
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        for (const byte of Buffer.from(wire)) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }), {headers});
    assert.deepEqual(await draft(), {raw:{title:'汉🙂'}, generationRetries:0});
    assert.equal(typeof logs.at(-1)?.firstTextMs, 'number');
    assert.equal(logs.at(-1)?.modelVersion,null);

    const metadata = (modelVersion:unknown) => 'data: ' + JSON.stringify({modelVersion}) + '\n\n';
    let requestId:string | null = null;
    globalThis.fetch = async (_url,init) => {
      requestId = new Headers(init?.headers).get('x-request-id');
      return new Response(event([{text:'{"ok":true}'}],'STOP') + metadata('gemini-4-neon'));
    };
    assert.deepEqual(await review(),{ok:true});
    const observed = logs.at(-1)!;
    assert.ok(requestId);
    assert.equal(observed.requestId,requestId);
    assert.equal(observed.phase,'review');
    assert.equal(observed.modelVersion,'gemini-4-neon');
    for (const value of ['gemini-media-routing-test','sk-private','gemini-key?token=secret','a'.repeat(200),{text:'private'}]) {
      globalThis.fetch = async () => new Response(metadata(value) + event([{text:'{}'}],'STOP'));
      assert.deepEqual(await review(),{});
      assert.equal(logs.at(-1)?.modelVersion,null);
    }

    for (const [wire, code] of [
      [event([{text:'{}'}],'MAX_TOKENS'), 'incomplete'],
      [event([{text:'{}'}]), 'incomplete'],
      [event([{text:'{' }],'STOP'), 'invalid_json'],
      ['data: {\n\n', 'invalid_json'],
    ]) {
      globalThis.fetch = async () => new Response(wire, {headers});
      await assert.rejects(requestV2Draft(requestV2Structured([],signal),'',{}, {},signal,false), (e:unknown) =>
        e instanceof V2PayloadError && e.message === 'blueprint_response_' + code);
      assert.equal(logs.at(-1)?.attempt,1);
      assert.equal(logs.at(-1)?.responseIds?.['x-oneapi-request-id'],'test-stream-42');
    }

    const partial = event([{thought:true,text:'hidden'}, {text:'{汉🙂'}]);
    for (const [wire, parseLocation, sseEventCount, textBytes, finishReason] of [
      ['data: {private\n\n', 'sse_packet', 1, 0, 'MISSING'],
      [': ping\n\n' + partial + 'data: {private\n\n', 'sse_packet', 2, 8, 'MISSING'],
      [partial + event([{text:'!'}], 'STOP') + 'data: [DONE]\n\n', 'model_text', 2, 9, 'STOP'],
      [event([], 'STOP'), 'model_text', 1, 0, 'STOP'],
    ] as const) {
      const before = logs.length;
      globalThis.fetch = async () => new Response(wire);
      const once = requestV2Structured([],signal,undefined,undefined,{allowRetry:false});
      await assert.rejects(requestV2Review(once,'',{}, {},undefined,signal), {message:'blueprint_response_invalid_json'});
      assert.equal(logs.length, before + 1);
      const failed = logs.at(-1)!;
      assert.equal(failed.outcome, 'invalid_payload');
      assert.deepEqual(failed.payload, {code:'blueprint_response_invalid_json',parseLocation,sseEventCount,textBytes,finishReason,
        startsWithBrace:textBytes ? true : null});
      assert.doesNotMatch(JSON.stringify(failed), /private|hidden|汉|media-routing-test/u);
    }

    const packet = (code?:number) => new Response(metadata('gemini-3.8-flash') + event([{text:'{unfinished'}])
      + 'data: ' + JSON.stringify({error:{code}}) + '\n\n', {headers});
    const media = {videoUrl:'https://media.invalid/test',video:Buffer.from('video')};
    for (const run of [
      () => requestV2Structured([],signal,media)('',{}, {},undefined,'notes'),
      async () => (await draft()).raw,
      review,
      () => requestV2Polish(requestV2Structured([],signal),'',{}, {},signal),
    ]) {
      let calls = 0;
      const deadlines:number[] = [];
      AbortSignal.timeout = ms => { deadlines.push(ms); return originalTimeout(ms); };
      globalThis.fetch = async () => ++calls === 1 ? packet(502) : streamReply({recovered:true});
      assert.deepEqual(await run(),{recovered:true});
      assert.equal(calls,2);
      assert.equal(deadlines.length,1,'both attempts share one stage deadline');
      assert.deepEqual(logs.slice(-2).map(e=>[e.attempt,e.status,e.outcome]),
        [[1,200,'http_error'],[2,200,'response_parsed']]);
      assert.deepEqual(logs.slice(-2).map(e=>e.modelVersion),['gemini-3.8-flash',null]);
      assert.deepEqual(logs.at(-2)?.payload,{code:'blueprint_response_incomplete',finishReason:'ERROR_PACKET',packetCode:502});
    }
    AbortSignal.timeout = originalTimeout;
    for (const code of [408,500,599]) {
      globalThis.fetch = async () => packet(code);
      const request = requestV2Structured([],signal,undefined,undefined,{allowRetry:false});
      await assert.rejects(requestV2Draft(request,'',{}, {},signal), (error:unknown) =>
        error instanceof V2TransportError && error.reason === (code===408?'timeout':'http_5xx')
        && error.message === `Blueprint draft SSE ${code}`);
      assert.equal(logs.at(-1)?.outcome,code===408?'timeout':'http_error');
      assert.equal(logs.at(-1)?.attempt,1);
    }
    for (const code of [400,429,499,600,undefined]) {
      globalThis.fetch = async () => packet(code);
      await assert.rejects(draft(), (error:unknown) => error instanceof V2PayloadError
        && error.diagnostic.finishReason === 'ERROR_PACKET' && error.diagnostic.packetCode === code);
      assert.equal(logs.at(-1)?.outcome,'invalid_payload');
      assert.equal(logs.at(-1)?.attempt,1);
    }

    for (const tool of ['functionCall','functionResponse','executableCode','codeExecutionResult']) {
      let cancelled = false;
      globalThis.fetch = async () => new Response(new ReadableStream({
        start(controller) {
          const packet = {candidates:[{index:1,content:{parts:[{thought:true,[tool]:{}}]}}]};
          controller.enqueue(Buffer.from('data: ' + JSON.stringify(packet) + '\n\n'));
        },
        cancel() { cancelled = true; },
      }));
      await assert.rejects(draft(), /blueprint_unexpected_model_tool/);
      assert.ok(cancelled);
    }

    mock.timers.enable({apis:['setTimeout']});
    const schema = {type:'OBJECT',required:['ok']};
    const valid = event([{thought:true,text:'# ignore'},{text:' \t'}]) + event([{text:'\r\n{"ok":true}'}],'STOP');
    const invalid = {message:'blueprint_response_invalid_json'};
    for (const prefix of ['**', '```json', '#', '[', '\u00a0']) {
      let pulls = 0;
      let cancelled = false;
      globalThis.fetch = async () => new Response(new ReadableStream({
        pull(controller) {
          pulls++;
          controller.enqueue(Buffer.from(pulls === 1 ? event([{thought:true,text:'{'},{text:' \n'},{text:prefix}]) : valid));
          if (pulls > 1) controller.close();
        },
        cancel() { cancelled = true; },
      }, {highWaterMark:0}));
      const once = requestV2Structured([],signal,media,undefined,{allowRetry:false});
      await assert.rejects(once('',{},schema,undefined,'notes'),invalid);
      assert.equal(pulls,1);
      assert.ok(cancelled);
      assert.deepEqual(logs.at(-1)?.payload,{code:invalid.message,parseLocation:'model_text',startsWithBrace:false,
        sseEventCount:1,textBytes:2+Buffer.byteLength(prefix),finishReason:'MISSING'});
    }
    for (const phase of ['notes','draft','polish','review'] as const) {
      const bodies:string[] = [];
      const request = requestV2Structured([],signal,media);
      const tries = phase === 'draft' || phase === 'polish' ? 2 : 3;
      globalThis.fetch = async (_url,init) => {
        bodies.push(String(init?.body));
        const n = bodies.length;
        const wire = n === tries ? valid : n === 1 ? event([{text:'{"other":1}'}],'STOP') : event([{text:'**'}]);
        return new Response(metadata('gemini-3.8-flash') + wire,{headers:{'x-oneapi-request-id':'sample-'+n}});
      };
      const result = phase === 'notes' ? request('',{},schema,undefined,phase)
        : phase === 'draft' ? requestV2Draft(request,'',{},schema,signal).then(d=>d.raw)
        : phase === 'review' ? requestV2Review(request,'',{},schema,undefined,signal)
        : requestV2Polish(request,'',{},schema,signal);
      for (let i=1;i<tries;i++) {
        await settle();
        assert.equal(bodies.length,i);
        mock.timers.tick(2000);
      }
      assert.deepEqual(await result,{ok:true});
      assert.equal(bodies.length,tries);
      assert.equal(new Set(bodies).size,1);
      const rows = logs.slice(-tries);
      assert.equal(rows[0].payload?.contractViolation,'missing_required');
      assert.equal(new Set(rows.map(row=>row.requestId)).size,tries);
      rows.forEach((row,i)=>{
        assert.equal(row.attempt,i+1);
        assert.equal(row.route,phase==='notes'?'r2':'frames');
        assert.equal(row.modelVersion,'gemini-3.8-flash');
        assert.equal(row.responseIds?.['x-oneapi-request-id'],'sample-'+(i+1));
        assert.equal(row.outcome,i+1===tries?'response_parsed':'invalid_payload');
        assert.equal(row.parseLocation,i+1===tries?null:'model_text');
      });
      const success = rows.at(-1)!;
      assert.deepEqual([success.sseEventCount,success.textBytes,success.startsWithBrace,success.finishReason],[3,15,true,'STOP']);
    }
    for (const failures of [['```json\n{}\n```','{','{}'], ['{}',503,'{}'], ['{}','{}',503], ['bad packet']]) {
      let count = 0;
      globalThis.fetch = async () => {
        const next = failures[count++];
        if (next === 503) return new Response(null,{status:503});
        return new Response(next === 'bad packet' ? 'data: {\n\n' : event([{text:next}],'STOP'));
      };
      const failed = assert.rejects(requestV2Draft(requestV2Structured([],signal),'',{},schema,signal),
        failures.at(-1)===503 ? /HTTP 503/ : invalid);
      for (let i=1;i<failures.length;i++) {
        await settle();
        mock.timers.tick(2000);
      }
      await failed;
      assert.equal(count,failures.length);
    }
    let r2Calls = 0;
    globalThis.fetch = async (_url, init) => {
      const parts = JSON.parse(String(init?.body)).contents[0].parts;
      assert.equal(parts.at(-1).fileData.fileUri,media.videoUrl);
      r2Calls++;
      return new Response(event([{text:'```json\n{"ok":true}\n```'}],'STOP'));
    };
    const exhausted = assert.rejects(requestV2Structured([],signal,media)('',{},schema,undefined,'notes'),invalid);
    for (let i=0;i<2;i++) {
      await settle();
      mock.timers.tick(2000);
    }
    await exhausted;
    assert.equal(r2Calls,3);
    const clock = new AbortController();
    AbortSignal.timeout = () => clock.signal;
    const expiring = assert.rejects(requestV2Structured([],signal,media)('',{},schema,undefined,'notes'),invalid);
    await settle();
    clock.abort();
    await expiring;
    assert.equal(r2Calls,4);
    AbortSignal.timeout = originalTimeout;
    const stop = new AbortController();
    let sent = 0;
    globalThis.fetch = async () => { sent++; return streamReply({}); };
    const interrupted = assert.rejects(requestV2Draft(requestV2Structured([],stop.signal),'',{},schema,stop.signal),/stop backoff/);
    await settle();
    stop.abort(Error('stop backoff'));
    await interrupted;
    assert.equal(sent,1);
    await verifyNotesMediaBudget(signal);
    assert.equal(logs.at(-1)?.stage,'notes');
    assert.equal(logs.at(-1)?.outcome,'timeout');
    assert.equal(logs.at(-1)?.responseIds?.['x-oneapi-request-id'],'notes-deadline');
    let calls = 0;
    globalThis.fetch = async (_url, init) => {
      if (++calls === 2) return streamReply({recovered:true});
      return new Promise<Response>((_resolve,reject) => {
        const active = init!.signal!;
        active.addEventListener('abort', () => reject(active.reason), {once:true});
      });
    };
    const noHeaders = draft();
    mock.timers.tick(89_999);
    await settle();
    assert.equal(calls,1);
    mock.timers.tick(1);
    assert.deepEqual(await noHeaders,{raw:{recovered:true}, generationRetries:1});
    assert.equal(logs.at(-2)?.outcome,'timeout');
    assert.equal(logs.at(-2)?.headersMs,undefined);

    calls = 0;
    let stalled!: ReadableStreamDefaultController<Uint8Array>;
    let cancelled = false;
    globalThis.fetch = async () => {
      if (++calls === 2) return streamReply({reviewed:true});
      return new Response(new ReadableStream({
        start(controller) { stalled = controller; },
        cancel() { cancelled = true; },
      }), {headers});
    };
    const silent = review();
    await settle();
    mock.timers.tick(59_999);
    stalled.enqueue(Buffer.from(': heartbeat\n\n' + event([{thought:true,text:'ignore'}])));
    await settle();
    mock.timers.tick(59_999);
    assert.equal(calls,1);
    stalled.enqueue(Buffer.from(event([{text:'{unfinished'}])));
    await settle();
    mock.timers.tick(60_000);
    assert.deepEqual(await silent,{reviewed:true});
    assert.ok(cancelled);
    const first = logs.at(-2)!;
    assert.equal(first.outcome,'timeout');
    assert.equal(first.status,200);
    assert.equal(typeof first.headersMs,'number');
    assert.equal(typeof first.firstTextMs,'number');
    assert.equal(first.responseIds?.['x-oneapi-request-id'],'test-stream-42');

    // Even an active second attempt shares the stage's original deadline.
    let deadlines = 0;
    AbortSignal.timeout = ms => {
      assert.equal(ms,210_000);
      deadlines++;
      const deadline = new AbortController();
      setTimeout(() => deadline.abort(), ms);
      return deadline.signal;
    };
    calls = 0;
    globalThis.fetch = async (_url, init) => {
      if (++calls === 1) {
        const active = init!.signal!;
        return new Promise<Response>((_resolve,reject) =>
          active.addEventListener('abort', () => reject(active.reason), {once:true}));
      }
      return new Response(new ReadableStream({start(controller) { stalled = controller; }}), {headers});
    };
    const expired = assert.rejects(review(), {message:'Blueprint review request timed out'});
    mock.timers.tick(90_000);
    await settle();
    assert.equal(calls,2);
    for (let i = 0; i < 3; i++) {
      mock.timers.tick(39_999);
      stalled.enqueue(Buffer.from(': keep-alive\n\n'));
      await settle();
    }
    mock.timers.tick(3);
    await expired;
    assert.equal(deadlines,1);
    assert.equal(calls,2);
    assert.equal(logs.at(-1)?.firstTextMs,undefined);
    assert.equal(logs.at(-1)?.responseIds?.['x-oneapi-request-id'],'test-stream-42');
  } finally {
    AbortSignal.timeout = originalTimeout;
    mock.timers.reset();
    globalThis.fetch = originalFetch;
    console.info = originalInfo;
  }
}
