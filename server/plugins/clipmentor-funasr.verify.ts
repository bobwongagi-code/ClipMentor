import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { transcribeClipMentorSource, parseFunAsrResponse, clipMentorFunAsrPlugin } from './clipmentor-funasr.ts';
import { ASR_AUDIO, isSourceTranscription, planAsrChunks, stitchAsrChunks, type AsrChunk } from '../../shared/clipmentor-asr.ts';
import { keyStatus, seedKeystore } from '../keystore.ts';
import { verifyAsrCrashRecovery } from './clipmentor-funasr-crash.verify-suite.ts';

const directory = await mkdtemp(join(tmpdir(), 'cc-funasr-verify-'));
const secret = 'test-secret-never-echo';
const hash = 'a'.repeat(64);
const endpoint = 'https://test-workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
let calls = 0, duration = 100, failAt = -1, oversized = false, missingTimes = false;
let submitted: Record<string, unknown>[] = [];
const deps = {
  directory, key: () => secret, endpoint: () => endpoint, resolve: () => '/test/master.mp4', hash: async () => hash,
  probe: async () => ({ duration, fps: 30, bytes: 123 }),
  encode: async (_file: string, start: number, end: number) => oversized && end - start > 130 ? new Uint8Array(8_000_001) : new Uint8Array([Math.round(start) % 255, 1, 2]),
  fetch: (async (_input, init) => {
    calls++; submitted.push(JSON.parse(String(init?.body)));
    assert.equal(_input, endpoint);
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    assert(init?.signal instanceof AbortSignal, 'ASR cancellation/deadline reaches dispatch');
    assert.deepEqual(Object.fromEntries(new Headers(init?.headers)), {
      authorization: `Bearer ${secret}`, 'content-type': 'application/json', 'x-dashscope-sse': 'disable',
    });
    if (calls === failAt) throw new Error(`Sensitive upstream failure ${secret}`);
    return Response.json({ request_id: 'request-test', output: { sentence: { text: 'hello',
      ...(missingTimes ? {} : { words: [{ text: 'hello', begin_time: 640, end_time: 900 }] }) } } });
  }) as typeof fetch,
};
const args = () => ({ src: '/media/uploads/master.mp4', expectedSourceHash: hash, language: 'auto', operationId: randomUUID(), maxRequests: 10 });
function verifyChunkTail() {
  const response = { output: { sentence: { text: 'akhir.', words: [
    { text: 'akhir', punctuation: '.', begin_time: 1000, end_time: 1050 },
  ] } } };
  const parse = (limit?: number) => parseFunAsrResponse(response, 9, limit);
  for (const limit of [undefined, NaN, Infinity, 9, 9.999, 10.05, 11]) {
    assert.equal(parse(limit).words[0].end_seconds, 10.05);
  }
  const boundary = parse(10);
  assert.deepEqual(boundary.words, [{ text: 'akhir', start_seconds: 10, end_seconds: 10 }]);
  assert.deepEqual(boundary.sentences, [{ text: 'akhir.', start_seconds: 10, end_seconds: 10 }]);
}
try {
  await verifyAsrCrashRecovery(directory);
  verifyChunkTail();
  {
    let submissions=0,status=200;
    const scoped={...deps,directory:join(directory,'capability'),
      fetch:(async()=>{
        submissions++;
        return status===200?Response.json({output:{sentence:{words:[{text:'hello',begin_time:10,end_time:100}]}}})
          :new Response(null,{status});
      }) as typeof fetch};
    assert.equal((await transcribeClipMentorSource(args(),scoped)).status,'completed');
    status=405;
    const first=await transcribeClipMentorSource({...args(),language:'vi'},scoped);
    assert.equal(first.requests_attempted,1);
    assert.equal(first.chunks[0].http_status,405);
    const otherHash='b'.repeat(64);
    const other={...scoped,hash:async()=>otherHash,probe:async()=>({duration:130,fps:30,bytes:123})};
    const next=await transcribeClipMentorSource({...args(),expectedSourceHash:otherHash,language:'ms'},other);
    assert.equal(submissions,2,'known endpoint capability survives a different source, range and language');
    assert.equal(next.requests_attempted,0);
    assert.equal(next.chunks[0].status,'not_requested');
    assert(isSourceTranscription(next));
    assert.equal((await transcribeClipMentorSource(args(),scoped)).status,'completed');
    assert.equal(submissions,2,'an already saved result remains reusable during the outage');
    status=404;
    const ambiguous={...other,directory:join(directory,'ambiguous-capability')};
    await transcribeClipMentorSource({...args(),expectedSourceHash:otherHash},ambiguous);
    status=400;
    await transcribeClipMentorSource({...args(),language:'vi'}, {...ambiguous,hash:deps.hash});
    assert.equal(submissions,4,'ambiguous 404 does not blacklist a different payload');
    status=405;
    await transcribeClipMentorSource({...args(),expectedSourceHash:otherHash}, {...other,key:()=> 'different-account'});
    assert.equal(submissions,5,'capability cache is isolated by account');
  }
  assert.equal(parseFunAsrResponse({ output: { sentence: { words: [
    { text: 'hello', begin_time: 0, end_time: 200 }, { text: ' ', begin_time: 200, end_time: 250 },
  ] } } }, 0).words.length, 1, 'provider whitespace separators are not spoken words');
  const surface = parseFunAsrResponse({output:{sentence:{text:'Lepas pakai. Orang perempuan.',words:[
    {text:'Lep',begin_time:0,end_time:80}, {text:'as',begin_time:80,end_time:200},
    {text:' pak',begin_time:200,end_time:300}, {text:'ai',punctuation:'.',begin_time:300,end_time:450},
    {text:' ',begin_time:450,end_time:500},
    {text:'Or',begin_time:500,end_time:600}, {text:'ang',begin_time:600,end_time:700},
    {text:' per',begin_time:700,end_time:800}, {text:'emp',begin_time:800,end_time:900},
    {text:'uan',punctuation:'.',begin_time:900,end_time:1000},
  ]}}},10);
  assert.deepEqual(surface.sentences,[
    {text:'Lepas pakai.',start_seconds:10,end_seconds:10.45},
    {text:'Orang perempuan.',start_seconds:10.5,end_seconds:11},
  ]);
  assert.deepEqual(surface.words.map(word=>word.text),['Lep','as','pak','ai','Or','ang','per','emp','uan']);
  const unaligned=parseFunAsrResponse({output:{sentence:{text:'Added words.',words:[
    {text:'Hello',punctuation:'.',begin_time:0,end_time:100},
  ]}}},0);
  assert.equal(unaligned.sentences,undefined,'an unsupported replacement never enters the display transcript');
  const decimal=parseFunAsrResponse({output:{sentence:{text:'Minum 1.5 liter. Ulang sekali.',words:[
    {text:'Minum',begin_time:0,end_time:100},{text:' 1.',begin_time:100,end_time:200},
    {text:'5',begin_time:200,end_time:300},{text:' liter',punctuation:'.',begin_time:300,end_time:400},
    {text:' Ulang',begin_time:500,end_time:600},{text:' sekali',punctuation:'.',begin_time:600,end_time:700},
  ]}}},0);
  assert.deepEqual(decimal.sentences?.map(s=>s.text),['Minum 1.5 liter.','Ulang sekali.']);
  assert.deepEqual(planAsrChunks(601), [[0, 240], [238, 478], [476, 601]]);
  assert.deepEqual(planAsrChunks(240), [[0, 240]]);
  const first = args(); const result = await transcribeClipMentorSource(first, deps);
  assert(isSourceTranscription(result)); assert.equal(calls, 1);
  assert.deepEqual(result.audio, ASR_AUDIO); assert.equal(result.words[0].start_seconds, 0.64);
  assert.equal(result.requested_language, 'auto'); assert.equal(result.detected_language, null);
  assert(!('language_hints' in (submitted[0].parameters as Record<string, unknown>)));
  assert.deepEqual(submitted[0], {
    model: 'fun-asr-flash-2026-06-15',
    input: { messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: 'data:audio/mp3;base64,AAEC' } }] }] },
    parameters: { format: 'mp3', sample_rate: '16000' }, resources: [],
  }, 'ASR wire retains exact encoded bytes and frozen model/format; local source identity/budget are not upstream parameters');
  assert.equal(result.status, 'completed');
  assert.deepEqual(await transcribeClipMentorSource(first, deps), result); assert.equal(calls, 1, 'same operation never charges again');
  const firstLedger=join(directory,`${first.operationId}.json`),savedFirst=JSON.parse(await readFile(firstLedger,'utf8'));
  savedFirst.result.status='failed';savedFirst.result.words=[];savedFirst.result.chunks[0].status='failed';savedFirst.result.chunks[0].words=[];savedFirst.result.chunks[0].failure_stage='timestamps';
  savedFirst.result.issues=['chunk-1:provider_request_failed_or_invalid_timestamps'];
  const frozenFailure=JSON.stringify(savedFirst);await writeFile(firstLedger,frozenFailure);
  const recovered=await transcribeClipMentorSource(first,deps);assert.equal(recovered.status,'completed');assert.equal(recovered.words[0].text,'hello');assert.equal(calls,1);
  assert.equal(await readFile(firstLedger,'utf8'),frozenFailure,'local raw recovery preserves the original failure');
  await assert.rejects(transcribeClipMentorSource({ ...first, language: 'vi' }, deps), /another source or configuration/);
  assert.equal(calls, 1);
  const vi = await transcribeClipMentorSource({ ...args(), language: 'vi' }, deps);
  assert.equal(vi.requested_language, 'vi');
  assert.deepEqual((submitted.at(-1)!.parameters as Record<string, unknown>).language_hints, ['vi']);

  duration = 601; const beforeLong = calls;
  const long = await transcribeClipMentorSource(args(), deps);
  assert.equal(calls - beforeLong, 3); assert.equal(long.requests_attempted, 3);
  assert.deepEqual(long.chunks.map((c) => c.offset_seconds), [0, 238, 476]);
  assert.equal(long.chunks[1].words[0].start_seconds, 238.64);
  assert(long.conflicts.length > 0, 'disagreeing overlap is explicit, never fuzzy-merged');
  const beforeBudget = calls;
  const budget = await transcribeClipMentorSource({ ...args(), maxRequests: 1 }, deps);
  assert.equal(budget.requests_attempted, 0); assert.equal(calls, beforeBudget);
  assert.equal(budget.status, 'failed');

  const reuseCount=calls;await transcribeClipMentorSource(args(),deps);assert.equal(calls,reuseCount,'same complete source/chunks with a new operation reuse raw results');
  deps.directory=join(directory,'partial-case');
  failAt = calls + 2;
  const partialArgs = args(); const partial = await transcribeClipMentorSource(partialArgs, deps);
  assert.equal(partial.status, 'partial'); assert.equal(partial.requests_attempted, 2);
  assert.deepEqual(partial.chunks.map((c) => c.status), ['completed', 'failed', 'not_requested']);
  assert(!JSON.stringify(partial).includes(secret));
  const afterPartial = calls;
  await transcribeClipMentorSource(partialArgs, deps); assert.equal(calls, afterPartial);
  failAt = -1; duration = 240; oversized = true;deps.directory=join(directory,'split-case');
  const split = await transcribeClipMentorSource(args(), deps);
  assert.equal(split.chunks.length, 2); assert(split.chunks.every((c) => c.audio_bytes <= 8_000_000));
  assert.equal(split.chunks[1].offset_seconds, 119); oversized = false;

  duration = 100; missingTimes = true;deps.directory=join(directory,'missing-times-case');
  const missing = await transcribeClipMentorSource(args(), deps);
  assert.equal(missing.status, 'failed'); assert.equal(missing.requests_attempted, 1);
  assert.equal(missing.words.length, 0, 'never fabricate timing from plain text'); missingTimes = false;
  await assert.rejects(transcribeClipMentorSource({ ...args(), src: '/media/uploads/master.normalized.mp4' }, deps), /Original uploaded master/);
  await assert.rejects(transcribeClipMentorSource({ ...args(), expectedSourceHash: 'b'.repeat(64) }, deps), /identity mismatch/);
  const unhashed = await transcribeClipMentorSource({ ...args(), expectedSourceHash: undefined, sourceSize: 123 }, deps);
  assert.equal(unhashed.source_hash, hash);
  await assert.rejects(transcribeClipMentorSource({ ...args(), expectedSourceHash: undefined, sourceSize: undefined }, deps), /identity mismatch/);
  assert.throws(() => parseFunAsrResponse({ output: { sentence: { words: [{ text: 'bad', begin_time: 10, end_time: 2 }] } } }, 0));
  const chunk = (id: string, start: number, end: number, text: string): AsrChunk => ({ chunk_id: id, offset_seconds: start, end_seconds: end,
    status: 'completed', audio_bytes: 3, audio_sha256: hash, detected_language: null,
    words: [{ text, start_seconds: 239, end_seconds: 239.2 }] });
  const same = stitchAsrChunks([chunk('a', 0, 240, 'same'), chunk('b', 238, 300, 'same')]);
  assert.equal(same.words.length, 1); assert.equal(same.conflicts.length, 0);
  const conflict = stitchAsrChunks([chunk('a', 0, 240, 'left'), chunk('b', 238, 300, 'right')]);
  assert.equal(conflict.words.length, 0); assert.equal(conflict.conflicts.length, 1);

  seedKeystore({ CLIPMENTOR_FUNASR_API_KEY: secret, CLIPMENTOR_FUNASR_ENDPOINT: endpoint });
  assert.equal(keyStatus().keys.CLIPMENTOR_FUNASR_API_KEY.configured, true);
  assert(!JSON.stringify(keyStatus()).includes(secret), 'key status exposes presence only');
  const saved = await readFile(join(directory,'partial-case', `${partialArgs.operationId}.json`), 'utf8');
  assert(!saved.includes(secret));

  let handler: ((req: IncomingMessage, res: ServerResponse) => void) | undefined;
  const configure = clipMentorFunAsrPlugin(deps).configureServer;
  assert.equal(typeof configure, 'function');
  if (typeof configure !== 'function') throw new Error('Missing route');
  configure.call({} as never, { middlewares: { use: (_path: string, fn: typeof handler) => { handler = fn; } } } as never);
  const server = createServer((req, res) => handler!(req, res));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const noOrigin = await fetch(origin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args()) });
    assert.equal(noOrigin.status, 401);
    const configured = await fetch(origin, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(args()) });
    assert.equal(configured.status, 200); assert(isSourceTranscription(await configured.json()));
    const invalid = await fetch(origin, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...args(), src: `https://${secret}.test` }) });
    assert.equal(invalid.status, 400); assert(!(await invalid.text()).includes(secret));
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
  console.log('ClipMentor Fun-ASR: long audio, byte subdivision, overlap, timestamps, budgets, no replay, provenance, auth and secret redaction passed');
} finally { await rm(directory, { recursive: true, force: true }); }
