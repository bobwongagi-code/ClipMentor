import assert from 'node:assert/strict';
import {MemoryPersistence, projectDoc, projectId} from '../external-agent/offline-runtime.verify-fixtures';
import {openHeadlessEditor} from './headless-editor';
import {prepareTeachingEdit} from './production-teaching-edits';
import {randomUUID} from 'node:crypto';
import {ASR_AUDIO, FUNASR_MODEL} from '../../shared/clipmentor-asr';
import {checkCopyProduction, copyTeachingPacketFromDoc} from '../../src/clipmentor/production-gate';
import {generateV2Blueprint, V2PayloadError, V2TransportError, type V2Blueprint} from './v2-blueprint-generator';
import {adaptV2Blueprint, bindV2CopyReceipt} from './v2-doc-adapter';
import {v2SourceSentences, type V2SourceDossier} from './v2-source-dossier';
import type {ProductionTask} from './production-types';

function buildFakeSourceTranscript(): V2SourceDossier {
  const words = [{text:'Tengok sini.',start_seconds:.4,end_seconds:1.4},
    {text:'Saya cuba sekali.',start_seconds:4.1,end_seconds:6.6}];
  const duration = 6.9666666667;
  return {transcription:{schema_version:1,operation_id:randomUUID(),provider:'fun-asr',model:FUNASR_MODEL,requested_language:'auto',
    detected_language:'ms',source_hash:'a'.repeat(64),duration_seconds:duration,fps:30,audio:ASR_AUDIO,status:'completed',
    requests_attempted:1,chunks:[],words,conflicts:[],issues:[]},sentences:v2SourceSentences(words,duration),
    frames:[{id:'F001',seconds:1,frame:30},{id:'F002',seconds:5,frame:150}],sheets:[],metrics:null};
}

const dossier = buildFakeSourceTranscript();
const draft: V2Blueprint = {
  opening: {hook: {ms:'Jom tengok beza cara dia tunjuk barang ini.', zh:'看看原作者怎么让差异看得见。'}},
  endings: {existing_partner:{ms:'Kongsi cara sendiri dengan kami.',zh:'和我们分享你的版本。'},
    new_contact:{ms:'Hubungi kami untuk bincang kerjasama.',zh:'联系我们聊聊合作。'}},
  groups: [
    {stage:'hook', replay_window:[0,2], sentence_ids:['S01'], quote_zh:'看这里。', frame_id:'F001',
      visible_action:'手拿着透明杯。', design_why_zh:'她用杯口留住想看痕迹的人。', claim_boundary:'只描述这只杯。',
      narration_ms:'Dia angkat gelas supaya orang tahu bahagian mana nak diperiksa.', narration_zh:'她举起杯子，让大家知道可以看哪里。'},
    {stage:'core_proof', replay_window:[4,7.1], sentence_ids:['S02'], quote_zh:'我试一次。', frame_id:'F002',
      visible_action:'杯子靠近嘴边。', design_why_zh:'她用日常动作回应沾杯顾虑。', claim_boundary:'只比较杯缘这一处。',
      narration_ms:'Dia minum dan biar penonton nampak tepi gelas dengan jelas.', narration_zh:'她喝水，让观众看清杯缘。'},
  ],
};
const bad = structuredClone(draft);
bad.groups[1].narration_ms = 'Dia terus buktikan semua penggunaan akan menjamin hasil yang sama.';
const audit: unknown[] = [];
let call = 0;
const result = await generateV2Blueprint({dossier, product:{name:'Test',category:'fixture'}, brief:'测试',
  signal: new AbortController().signal, request: async(_instruction, input) => {
    audit.push(input);
    call++;
    if (call === 1) throw new V2TransportError('timeout','fixture deadline');
    if (call === 2) return bad;
    assert.ok((input as {首稿代码校验问题:string[]}).首稿代码校验问题[0].includes('未经证实'));
    return {verdict:'revise',note:'归因已核对。',blueprint:draft};
  }});
assert.equal(call,3);
assert.equal(result.generationRetries,1);
assert.equal(result.review.status,'revised');
assert.deepEqual(result.blueprint.groups[1].replay_window,[4,dossier.transcription.duration_seconds]);
assert.equal(audit[0],audit[1]);
for (const failure of [new V2TransportError('http_5xx','503'), new V2PayloadError('bad shape')]) {
  let requests = 0;
  await assert.rejects(generateV2Blueprint({dossier, product:{name:'Test',category:'fixture'}, brief:'测试',
    signal:new AbortController().signal, request:async()=>{requests++;throw failure;}}), error=>error===failure);
  assert.equal(requests,failure instanceof V2TransportError ? 2 : 1);
}
const amended = structuredClone(draft);
amended.groups[0].narration_ms = 'Dia angkat gelas supaya pembeli terus nampak apa yang sedang diuji.';
const revised = await generateV2Blueprint({dossier, product:{name:'Test',category:'fixture'}, brief:'测试',
  signal:new AbortController().signal, revision:{current:draft,feedback:'保留第一组',locked:[0]},
  request:async(_prompt,input)=>'首稿代码校验问题' in (input as object)
    ?{verdict:'retain', note:'原稿可读。', blueprint:amended}:amended});
assert.equal(revised.blueprint.groups[0].narration_ms,draft.groups[0].narration_ms);

const source = {id:'source', kind:'video' as const, name:'Fixture', src:'/media/uploads/source.mp4', durationInFrames:210,
  sourceContentHash:dossier.transcription.source_hash};
const project = {...projectDoc(), assets:[source]};
const task = {taskId:'fixture',input:{brief:'测试', product:{name:'Test',category:'fixture'}}} as ProductionTask;
const mapped = await adaptV2Blueprint({doc:project,task,source:project.assets[0],dossier,result});
const bound = await bindV2CopyReceipt({doc:mapped,taskId:'fixture',now:0,review:'revised'});
assert.equal(bound.gate.allowed,true);
const packet = await copyTeachingPacketFromDoc(bound.doc);
assert.equal(packet.units.length,2);
assert.deepEqual(packet.units[1].picture_plan?.original_source_ranges,[[4,dossier.transcription.duration_seconds]]);
const changed = structuredClone(bound.doc);
changed.clipMentorAnalysis!.blueprint[0].intent_zh = '编辑改变了教学说明。';
assert.equal((await checkCopyProduction(changed,'clipmentor')).code,'copy_review_stale');
assert.throws(()=>v2SourceSentences([],7),/speech_missing/);
const editor = await openHeadlessEditor({projectId, runId:'blueprint-literal-edit', origin:'http://127.0.0.1:5173',
  review:{provider:'openai',model:'fixture',apiMode:'responses',origin:'http://127.0.0.1:5173'},
  stageEditWrites:true,persistence:new MemoryPersistence(bound.doc),browserConnected:()=>false,
  effect:async()=>{throw Error('A literal blueprint edit cannot call the model');}});
try {
  const line = {id:'U02',action:'set_copy_candidate',expectedRevision:bound.doc.clipMentorAnalysis!.revision,
    reason:'替换点名口播',actor:{operator:'operator',executor:'host',instruction:'保留画面',identity:'local_declared_not_authenticated'},
    record:{line_id:'U02-narration',narration_ms:'Dia minum supaya penonton boleh periksa sendiri bahagian tepi gelas.',
      zh:'她喝水，让观众能自己检查杯缘。'}};
  const edit = prepareTeachingEdit(editor.getDoc(),line,[{unitId:'U02',action:'set_copy_candidate',lineId:'U02-narration',location:'本组口播'}]);
  assert(!('failure' in edit));
  const saved = await editor.execute('revise_clipmentor_analysis',edit.write,'literal');
  assert(saved && typeof saved==='object' && 'ok' in saved && saved.ok===true);
  edit.assertWrite(editor.getDoc());
} finally {
  await editor.close();
}
console.log('Blueprint V2 · bounded requests, targeted repair, locked groups, tail window, native picture packet, stale receipt and literal editor write');
