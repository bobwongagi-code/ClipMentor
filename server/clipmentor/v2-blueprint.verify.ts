import {verifyStageCheckpoints} from './v2-stage-checkpoints.verify-suite';
import {verifyStageRouting} from './v2-stage-routing.verify-suite';
import {modelReply, streamReply, verifyModelStream} from './v2-model-stream.verify-suite';
import {teachingChecks,verifyActiveSelection,verifyValueDecisions} from './v2-value-decisions.verify-suite';
import {assertProductionEditAudio} from './stage-audio-edit-export';
import {createPanelMediaStore} from './production-panel-media';
import {verifyDraftBudget} from './v2-draft-budget.verify-suite';
import {withViewingTrace} from './v2-viewing-trace';
import type {ProjectDoc} from '../../src/editor/types';
import {assertHandoffCopy} from '../../src/clipmentor/handoff-copy';
import type {AgentContext} from '../../src/agent/context';
import {openingPerformanceHeadlines} from '../../src/clipmentor/delivery-bindings';
import assert from 'node:assert/strict';
import {MemoryPersistence, projectDoc, projectId} from '../external-agent/offline-runtime.verify-fixtures';
import {openHeadlessEditor} from './headless-editor';
import {prepareTeachingEdit, teachingCaptionLines} from './production-teaching-edits';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {sha256File} from '../../shared/node-content-hash';
import {revisionOf} from '../../src/agent/external-edit-session';
import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import {digestValue} from '../agent-runs/store-values';
import {uploadDir} from '../media-dir';
import {ASR_AUDIO, FUNASR_MODEL} from '../../shared/clipmentor-asr';
import {checkCopyProduction, copyTeachingPacketFromDoc} from '../../src/clipmentor/production-gate';
import {generateV2Blueprint as generate, type V2Blueprint} from './v2-blueprint-generator';
import {readStreamResponse} from './v2-model-response';
import {requestV2Draft, requestV2Structured, V2PayloadError, V2TransportError} from './v2-model-request';
import type {WindowFrameRef} from './director-plan-types';
import {adaptV2Blueprint, bindV2CopyReceipt, prepareV2Delivery, readV2Blueprint} from './v2-doc-adapter';
import {motionPeaks,type V2SourceDossier} from './v2-source-dossier';
import {applyStoryboardReview, StoryboardReviewError, storyboardShotMaxLength} from './v2-storyboard-review';
import {createProductionStageEffects} from './production-stage-effects';
import {matchReviewedStoryboard} from './v2-storyboard-effect';
import {reviewedReplayEnd, sentenceThrough} from './v2-replay-end';
import {locateExchangePayoff, modelReplayCut, modelReplayStartCut, narrationWords, reviewReplayContext, valueCoverage, valueGaps, unreadExchange, viewingWords} from './v2-viewing-evidence';
import {requireViewingNotes, readViewingNotes} from './v2-viewing-notes';
import {prepareViewingMedia} from './v2-viewing-media';
import {v2SourceSentences} from './v2-source-sentences';
import type {ProductionTask} from './production-types';
import {assertLocalFeedbackPreservation, bindProductionFeedback, feedbackProjectDigest} from './production-feedback';
import {checkV2ProjectRevision, isSavedV2StageResult, v2CopyAttempt, v2RevisionForTask} from './stage-v2-blueprint';
import {visualCriteriaPlanApproved} from './visual-done-criteria';
import {createProductionPreparation} from './production-readiness';
import {prepareV2VisualPlanReview} from './v2-visual-plan';
import {getKey, seedKeystore} from '../keystore';
import {astraKeychain} from '../astra-credentials';
import {planReviewBoards} from './blueprint-review-board';
import {panelOpeningComparison} from './production-panel-delivery';
import {teachingMotionPlan} from './v2-teaching-motion';
import {safeMaxNarrationWords} from '../../shared/clipmentor-picture-capacity';
import {
  isAnomalousOpeningFrame, selectCleanOpeningStart, v2OpeningQuestion,
} from './v2-opening';
import {ffmpegBin} from '../media-binaries';

function buildFakeSourceTranscript(): V2SourceDossier {
  const words = [{text:'Tengok sini.',start_seconds:.4,end_seconds:1.4},
    {text:'Saya cuba sekali.',start_seconds:4.1,end_seconds:6.6}];
  const duration = 6.9666666667;
  return {transcription:{schema_version:1,operation_id:randomUUID(),provider:'fun-asr',model:FUNASR_MODEL,requested_language:'auto',
    detected_language:'ms',source_hash:'a'.repeat(64),duration_seconds:duration,fps:30,audio:ASR_AUDIO,status:'completed',
    requests_attempted:1,chunks:[],words,conflicts:[],issues:[]},sentences:v2SourceSentences(words,duration),
    frames:[{id:'F001',seconds:1,frame:30},{id:'F002',seconds:5,frame:150},{id:'F003',seconds:6,frame:180}],sheets:[],metrics:null};
}

// This standalone process hosts the Gemini SSE, budget and routing fixtures. Only fixtures supply routes and keys.
for (const key of Object.keys(process.env)) {
  if (/^CLIPMENTOR_(ASTRA_|STAGE_MODEL_|STAGE_FALLBACK_)/.test(key)) delete process.env[key];
}
astraKeychain.supported = false;
// Legacy copy fixtures exercise downstream gates without a video observation request.
function generateV2Blueprint(input:Parameters<typeof generate>[0]) {
  return generate({...input,copyOnly:!input.dossier.viewingMedia});
}
const dossier = buildFakeSourceTranscript();
const execFileAsync = promisify(execFile);
const delta = (point:string) => ({essentials:[point],before:'未看过',limit:'不代表所有人都能做到',contribution:'attribute',equivalent_to:0,loss:'distinction'});

{
  const sample = (seconds:number,tone:number) => ({seconds,grey:Buffer.from([tone])});
  const ends = [sample(0,20),sample(1,100)];
  const transient = sample(0.5,200);
  assert.deepEqual(motionPeaks(ends,[sample(.1,255),sample(.3,24),transient,sample(.7,99)]),[transient]);
  assert.deepEqual(motionPeaks(ends,[sample(.3,20),sample(.7,100)]),[]);
  const many = Array.from({length:32},(_,i)=>sample(i,0));
  assert.equal(motionPeaks(many,many.map((_,i)=>sample(i+.5,50))).length,24);
}
{
  const width=64,height=36;
  const frame=(paint:(x:number,y:number)=>[number,number,number])=>{
    const rgb=new Uint8Array(width*height*3);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const offset=(y*width+x)*3,[r,g,b]=paint(x,y);rgb[offset]=r;rgb[offset+1]=g;rgb[offset+2]=b;
    }
    return rgb;
  };
  const bars=[ [255,255,255],[255,255,0],[0,255,255],[0,255,0],[255,0,255],[255,0,0],[0,0,255] ] as const;
  assert.equal(isAnomalousOpeningFrame(frame(x=>bars[Math.floor(x*bars.length/width)]!)),true);
  assert.equal(isAnomalousOpeningFrame(frame(()=>[0,0,0])),true);
  assert.equal(isAnomalousOpeningFrame(frame(()=>[255,255,255])),true);
  assert.equal(isAnomalousOpeningFrame(frame((x,y)=>{const v=30+Math.round(100*x/(width-1)+110*y/(height-1));return [v,v,v];})),false);
  const select=(flags:boolean[],duration=99.87,baseStart=0)=>selectCleanOpeningStart({
    baseStart,durationSeconds:duration,fps:4,anomalousFlags:flags,
  });
  const teashell=Array(120).fill(false);for(let i=24;i<=28;i++)teashell[i]=true;
  assert.equal(select(teashell),7.5);
  assert.equal(select(Array(120).fill(false)),0);
  const sugar=Array(120).fill(false);sugar[54]=true;assert.equal(select(sugar),0);
  const insufficient=Array(112).fill(false);for(let i=24;i<=28;i++)insufficient[i]=true;
  assert.equal(select(insufficient,28),0);
  const truncated=Array(80).fill(false);truncated[36]=true;assert.equal(select(truncated,99.87),0);
}
const draft: V2Blueprint = {
  mainline_zh:'先拍杯缘作参照，喝水后再拍同一处让买家核对唇印。',
  opening: {hook: {ms:'Jom tengok beza cara dia tunjuk barang ini.', zh:'看看原作者怎么让差异看得见。'}},
  endings: {existing_partner:{ms:'Kongsi cara sendiri dengan kami.',zh:'和我们分享你的版本。'},
    new_contact:{ms:'Hubungi kami untuk bincang kerjasama.',zh:'联系我们聊聊合作。'}},
  groups: [
    {stage:'hook', mainline_role:'先标清要核对的杯缘', replay_window:[0,2], sentence_ids:['S01'], quote_zh:'看这里。', frame_id:'F001',
      visible_action:'手拿着透明杯。', design_why_zh:'她用杯口留住想看痕迹的人。', claim_boundary:'只描述这只杯。',
      callout_labels:['Fokus tepi gelas'], visual_emphasis:{technique:'closeup_focus',detail:'定格透明杯边缘。'},
      narration_ms:'Dia angkat gelas supaya orang tahu bahagian mana nak diperiksa.', narration_zh:'她举起杯子，让大家知道可以看哪里。'},
    {stage:'core_proof', mainline_role:'喝水后对照同一处杯缘', replay_window:[4,7.1], sentence_ids:['S02'], quote_zh:'我试一次。', frame_id:'F002',
      visible_action:'杯子靠近嘴边。', design_why_zh:'她用日常动作回应沾杯顾虑。', claim_boundary:'只比较杯缘这一处。',
      callout_labels:['Tepi gelas jernih'], visual_emphasis:{technique:'freeze_overlay',detail:'停留在杯缘可辨的画面。'},
      narration_ms:'Dia minum dan biar penonton nampak tepi gelas dengan jelas.', narration_zh:'她喝水，让观众看清杯缘。'},
  ],
};
const teaching_checks = teachingChecks(draft);
verifyValueDecisions(draft);
await verifyActiveSelection(dossier,draft);
// A timed-out review must never reinstate an explicitly overlong continuous demonstration.
{
  const candidate = structuredClone(draft);
  candidate.groups[0].visual_emphasis = {technique:'action_steps',detail:'连播 0–6.1 秒：回看手部动作。'};
  const attempt = (detail:string) => {
    candidate.groups[0].visual_emphasis.detail=detail;
    return generateV2Blueprint({dossier,product:{name:'',category:''},brief:'',signal:new AbortController().signal,
      request:async (_instruction,_input,_schema,_frames,phase)=>{
        if (phase === 'draft') return candidate;
        throw new V2TransportError('timeout','review timed out');
      }});
  };
  await assert.rejects(attempt('连播 0–6.1 秒：回看手部动作。'),/6 秒/u);
  await assert.rejects(attempt('连播 0–3 秒：回看手部动作。'),/本组/u);
  assert.equal((await attempt('连播 0–1.5 秒：回看手部动作。')).review.status,'unavailable');
}
{
  const frames = [{id:'F001',seconds:0,frame:0},{id:'F002',seconds:6,frame:180},{id:'F003',seconds:8,frame:240}];
  const group:V2Blueprint['groups'][number] = {...draft.groups[0],replay_window:[0,10],
    visual_emphasis:{technique:'action_steps',detail:''}};
  const plan = (detail:string) => teachingMotionPlan({...group,visual_emphasis:{technique:'action_steps',detail}},frames);
  assert.ok(plan('连看F001发问、F003接话，讲态度变化。')?.error);
  assert.equal(plan('定格：并排 F001 和 F003，不做连续回看。'),undefined);
  assert.match(plan('连播 F001–F003：听清两句原话。')?.error ?? '',/6 秒/u);
  assert.match(plan('用F001至F003的连续问答过程。')?.error ?? '',/6 秒/u);
  assert.equal(plan('连播 F001–F002：留住回答。')?.error,null);
  assert.equal(plan('连播 0–6 秒：从原声 0–10 秒中挑能听清的问答。')?.error,null);
  assert.ok(plan('定格：看两手；连播 0–8 秒。')?.error);
  assert.equal(plan('并排定格 F001 和 F003，对照两种状态。'),undefined);
  assert.match(plan('连播 0–3 秒，再连播 4–5 秒。')?.error ?? '',/一段/u);

  const three = structuredClone(draft);
  three.groups.push({...structuredClone(three.groups[1]),mainline_role:'回看杯缘核对痕迹'});
  for (const g of three.groups) g.visual_emphasis={technique:'action_steps',
    detail:g===three.groups[0]?'连播 0–1 秒：手的动作。':'连播 5–6 秒：手的动作。'};
  await assert.rejects(generateV2Blueprint({dossier,product:{name:'',category:''},brief:'',signal:new AbortController().signal,
    request:async (_i,_s,_schema,_frames,phase)=>phase==='draft'?three:{teaching_checks:teachingChecks(three),verdict:'retain',note:'保留',blueprint:three}}),/最多两组/u);
  const existing = structuredClone(three);
  for (const g of existing.groups) g.visual_emphasis.detail='沿用已审画面说明';
  const revise = (locked:number[]) => generateV2Blueprint({dossier,product:{name:'',category:''},brief:'',
    signal:new AbortController().signal,revision:{current:existing,feedback:'仅调整未锁定组',locked},
    request:async (_i,_s,_schema,_frames,phase)=>phase==='draft'?three:{teaching_checks:teachingChecks(three),verdict:'retain',note:'保留',blueprint:three}});
  assert.deepEqual((await revise([0,1,2])).blueprint.groups.map(g=>g.visual_emphasis),
    existing.groups.map(g=>g.visual_emphasis));
  await assert.rejects(revise([0,1]),/最多两组/u);

}
const bad = structuredClone(draft);
bad.groups[1].narration_ms = 'Dia terus buktikan semua penggunaan akan menjamin hasil yang sama.';
{
  const wrong = structuredClone(draft);
  wrong.groups[0].visual_emphasis.detail = '定格 F002。';
  wrong.groups[0].callout_labels = ['Fokus tepi gelas','Fokus tepi gelas'];
  const repaired = await generateV2Blueprint({
    dossier,product:{name:'Test',category:'fixture'},brief:'测试',signal:AbortSignal.timeout(5000),
    request:async (_instruction,input)=>{
      if(!('首稿代码校验问题' in (input as object)))return wrong;
      const errors=(input as {首稿代码校验问题:string[]}).首稿代码校验问题;
      assert(errors.some(error=>error.includes('已审回放窗')));
      assert.deepEqual((input as {blueprint:V2Blueprint}).blueprint.groups[0].callout_labels,['Fokus tepi gelas']);
      return {teaching_checks,verdict:'revise',note:'把画面和短标签留在本组。',blueprint:draft};
    },
  });
  assert.equal(repaired.review.status,'revised');
}
{
  const generate = (label: string, visible: string, speech: string, reviewed: boolean) => {
    const blueprint = structuredClone(draft);
    blueprint.groups[0].callout_labels = [label];
    blueprint.groups[0].visible_action = visible;
    const source = structuredClone(dossier);
    source.sentences[0].text = speech;
    return generateV2Blueprint({dossier:source, product:{name:'',category:''}, brief:'', signal:AbortSignal.timeout(5000),
      request:async (_instruction,_input,_schema,_images,phase) => {
        if (phase === 'draft') return blueprint;
        if (!reviewed) throw Error('review unavailable');
        return {teaching_checks,verdict:'retain',note:'checked',blueprint};
      }});
  };
  for (const id of ['Kod 01','Shade 03','3 warna','2 lapisan','Model X02']) {
    assert.equal((await generate(id, '帧中标有 '+id, '', true)).review.status, 'retained');
    assert.equal((await generate(id, '手持样品。', 'Ini '+id+'.', false)).review.status, 'unavailable');
    await assert.rejects(generate(id, '帧中标有 '+id, '', false), /visual_review_required/);
    await assert.rejects(generate(id, '手持样品。', 'Ini kod 013.', true), /客观标识/);
  }
  for (const [label, observation] of [
    ['Kod 01 · Uji cawan', '杯身印有 Code 01。'], ['Model T7', '外壳写着型号 T7。'],
    ['3 warna', '同框可点出 3 种颜色。'], ['2 lapisan', '可见 2 层。'],
  ]) assert.equal((await generate(label, observation, '', true)).review.status, 'retained');
  assert.equal((await generate('Shade 03', '标有色号 03。', '', true)).review.status, 'retained');
  await assert.rejects(generate('3 unit', '手持样品。', 'Jumlahnya 1.3 unit.', false), /客观标识/);
  await assert.rejects(generate('Model X2', '手持样品。', 'Ini model X2.5.', false), /客观标识/);
  for (const speech of ['Kod kosong satu.', 'Kod kos ong sa tu.']) {
    assert.equal((await generate('Kod 01', '手持样品。', speech, false)).review.status, 'unavailable');
  }
  for (const speech of ['Kod satu.', 'Kod kosong satu dua.']) {
    await assert.rejects(generate('Kod 01', '手持样品。', speech, false), /客观标识/);
  }
  await assert.rejects(generate('Kod 2', '手持样品。', 'Kod dua puluh.', false), /客观标识/);
  assert.equal((await generate('3 warna', '手持样品。', 'Ada tiga warna.', false)).review.status, 'unavailable');
  await assert.rejects(generate('3 warna', '手持样品。', 'Ada dua puluh tiga warna.', false), /客观标识/);
  assert.equal((await generate('Tiga warna', '手持样品。', 'Ada 3 warna.', false)).review.status, 'unavailable');
  await assert.rejects(generate('Tiga warna', '手持样品。', 'Ada dua warna.', false), /客观标识/);
  await assert.rejects(generate('Dua belas warna', '手持样品。', 'Ada dua warna.', false), /客观标识/);
  assert.equal((await generate('12 warna', '手持样品。', 'Ada du a be las warna.', false)).review.status, 'unavailable');
  assert.equal((await generate('Dua belas warna', '手持样品。', 'Ada 12 warna.', false)).review.status, 'unavailable');
  for (const sales of ['Sudah terjual dua belas unit.', '12 unit sudah terjual.', 'Dua belas unit su dah ter ju al.']) {
    await assert.rejects(generate('12 unit', '手持样品。', sales, false), /客观标识/);
  }
  assert.equal((await generate('2 unit', '手持样品。', 'Ada dua unit satu pek, sudah terjual 12 unit.', false)).review.status,
    'unavailable');
  for (const label of ['RM19','2.6M tontonan','50% off','1000 terjual','12 unit ter jual','01 02','Dua belas','1 juta','Kod 01 harga','2 ribu']) {
    await assert.rejects(generate(label, label, label, true), /业绩、价格、折扣/);
  }
}
const originalFetch = globalThis.fetch;
const originalGatewayKey = getKey('ROOTIFY_GATEWAY_API_KEY');
const requestedModels: string[] = [];
const modelInputs: unknown[] = [];
const originalTimeout = AbortSignal.timeout;
const requestTimeouts: number[] = [];
const storyboardShots = [{id:'R1', frame_ids:['F001'], shot_ms:'Dia mengangkat gelas.'}];
const storyboardPlan = [{id:'R1', range:[0, dossier.transcription.duration_seconds] as [number, number],
  frames:[{...dossier.frames[0], sample:{pts:30, seconds:1, sha256:'a'.repeat(64)}}], sentences:[], uncertain:false}];
const retained = {teaching_checks,verdict:'retain', note:'Retained.', blueprint:draft};
const unchanged = {groups:draft.groups.map(({design_why_zh,narration_ms,narration_zh,callout_labels},i)=>
  ({group:i+1,diagnosis:'ok',angle:i%2?'result_lead':'question_first',design_why_zh,narration_ms,narration_zh,callout_labels}))};
const polishReply = {groups:draft.groups.map((_,i)=>({group:i+1,diagnosis:'改成可照拍的一步',angle:i?'contrast_first':'pain_first',
  narration_ms:'Rakam tepi gelas sebelum dan selepas dia minum.',narration_zh:'喝前喝后拍同一处杯沿。',
  design_why_zh:'镜头对准同一处，方便对照痕迹。',callout_labels:['Bibir gelas']}))};
// A 119-frame swatch demonstration can carry the order of all three codes, even with a longer explanation.
{
  const swatch=structuredClone(draft);
  const seconds=119/30;
  Object.assign(swatch.groups[0],{replay_window:[0,seconds],visible_action:'手背上有三道试色。',
    design_why_zh:'按顺序指给大家看色号',claim_boundary:'只比较这三道试色。',callout_labels:['Susunan warna'],
    visual_emphasis:{technique:'closeup_focus',detail:'定格手背试色。'},
    narration_ms:'Tunjuk warna pada tangan supaya senang nak banding.',narration_zh:'把颜色放在手背上方便比较。'});
  for(const [ms,zh,count] of [
    ['Senang padankan warna dengan kod. Dari kanan, tunjuk 05, 02, 04 satu-satu.',
      '颜色和色号很容易对上。从右边开始，依次指给大家看05、02、04。',12],
    ['Dari kanan, tunjuk 05, 02, 04 satu-satu supaya orang boleh padankan kod dengan warna di tangan.',
      '从右边逐个指给大家看05、02、04，让人能把色号和手背上的颜色对上。',16],
  ] as const){
    const reply=structuredClone(polishReply);
    Object.assign(reply.groups[0],{narration_ms:ms,narration_zh:zh,design_why_zh:swatch.groups[0].design_why_zh,
      callout_labels:swatch.groups[0].callout_labels});
    const inputs:Record<string,unknown>={};
    const result=await generateV2Blueprint({dossier,brief:'',product:{name:'',category:''},signal:AbortSignal.timeout(5000),
      request:async(_prompt,input,_schema,_frames,phase)=>{
        inputs[phase]=input;
        if(phase==='draft')return swatch;
        if(phase==='polish')return reply;
        return {...retained,blueprint:(input as {blueprint:V2Blueprint}).blueprint};
      }});
    assert.equal(narrationWords(ms),count);
    assert.ok(count===12||count>safeMaxNarrationWords(seconds));
    const group=(inputs.polish as {groups:Record<string,unknown>[]}).groups[0];
    assert.deepEqual([group.window_seconds,group.min_words],[seconds,7]);
    assert.doesNotMatch(JSON.stringify(inputs),/safe_max_words|needsPicturePlan/);
    const review=inputs.review as {blueprint:V2Blueprint;replay_context:ReturnType<typeof reviewReplayContext>};
    assert.equal(review.blueprint.groups[0].narration_ms,ms);
    assert.equal(review.replay_context.cuts[0].narration_words,count);
    assert.ok(!('unpolished' in review.replay_context.cuts[0]));
    assert.equal(result.review.status,'retained');
    assert.equal(result.blueprint.groups[0].narration_ms,ms);
    assert.equal(result.blueprint.groups[0].narration_zh,zh);
  }
}
{
  const identified=structuredClone(draft);
  identified.groups[0].visible_action='手拿着标有 Kod 01 的透明杯。';
  const run = async (reply:unknown,locked=[1],accept=true,unavailable=false)=>{
    const phases:string[]=[];
    const events:string[]=[];
    const info=console.info;
    console.info=(tag,line)=>{if(tag==='[clipmentor-viewing]')events.push(line);};
    try {
      const result=await generateV2Blueprint({dossier,brief:'',product:{name:'',category:''},signal:AbortSignal.timeout(5000),
        revision:{current:draft,feedback:'调整讲解',locked},
        visualReview:async()=>({stages:[],images:[],planDigest:'ok',accepts:async()=>accept}),
        request:async(_prompt,_input,_schema,_frames,phase)=>{
          phases.push(phase);
          if(phase==='draft')return identified;
          if(phase==='review'){
            if(unavailable)throw Error('unavailable');
            return {...retained,visual_checks:[]};
          }
          if(reply instanceof Error)throw reply;
          return reply;
        }});
      const logs=events.map(line=>JSON.parse(line)).filter(e=>e.stage==='polish_result');
      assert.equal(logs.length,1);
      return {result,phases,log:logs[0]};
    } finally {console.info=info;}
  };
  const original=await run(Error('polish unavailable'));
  assert.equal(original.log.outcome,'failed');
  const applied=await run(polishReply);
  assert.equal(applied.result.blueprint.mainline_zh,draft.mainline_zh);
  assert.deepEqual(applied.result.blueprint.groups.map(g=>g.mainline_role),draft.groups.map(g=>g.mainline_role));
  const maxTitle=structuredClone(polishReply);
  maxTitle.groups[0].design_why_zh=` ${'𠮷'.repeat(20)} `;
  assert.equal((await run(maxTitle)).log.outcome,'applied');
  const expected=structuredClone(original.result);
  const {group,diagnosis,angle,...fields}=polishReply.groups[0];
  Object.assign(expected.blueprint.groups[0],fields);
  assert.deepEqual(applied.result,expected,'only four copy fields on the unlocked group may change');
  assert.deepEqual(applied.log,{stage:'polish_result',outcome:'applied',msEdits:[group],zhEdits:[group],
    diagnoses:[diagnosis,diagnosis],angles:[angle,'contrast_first']});
  assert.ok(applied.result.blueprint.groups.every(g=>!('angle' in g)));
  for(const [change,reason] of [
    [{narration_ms:'cuba '.repeat(61).trim()},/马来语口播需为 4–60 词$/],
    [{narration_ms:'Cuba dulu.'},/马来语口播需为 4–60 词$/], [{narration_zh:'喝前—喝后。'},/dash:G1/],
    [{narration_ms:'Rakam tepi gelas — sebelum dan selepas minum.'},/dash:G1/],
    [{design_why_zh:'拍'.repeat(21)},/design_why_zh.*20 字/],
    [{angle:'unknown'},/^shape_failed$/], [{frame_id:'F003'},/shape/], [{group:2},/group_order/],
  ] as const){
    const broken=structuredClone(polishReply);
    Object.assign(broken.groups[0],change);
    const fallback=await run(broken);
    assert.equal(fallback.log.outcome,'kept_review');
    assert.match(fallback.log.reason,reason);
    assert.deepEqual(fallback.result,original.result);
  }
  for (const label of ['Kod 01','Code 01']) {
    const flawed=structuredClone(polishReply);
    flawed.groups[0].callout_labels=[label];
    const fixed=await run(flawed,[]);
    const target=structuredClone((await run(polishReply,[])).result);
    target.blueprint.groups[0].callout_labels=draft.groups[0].callout_labels;
    assert.deepEqual(fixed.result,target,'only G1 labels are restored, keeping both edits and G2 labels');
    assert.equal(fixed.log.outcome,'applied');
    assert.equal(fixed.log.reason,'label_fallback:G1');
    assert.deepEqual(fixed.log.msEdits,[1,2]);
    assert.deepEqual(fixed.phases,['draft','polish','review']);
  }
  const both=structuredClone(polishReply);
  both.groups[0].callout_labels=['Kod 01'];
  both.groups[1].callout_labels=['Harga RM19'];
  const repaired=await run(both,[]);
  assert.equal(repaired.log.outcome,'applied');
  assert.match(repaired.log.reason,/第 2 组.*价格/);
  assert.deepEqual(repaired.log.msEdits,[1]);
  assert.deepEqual(repaired.result.blueprint.groups[1],(await run(Error('offline'),[])).result.blueprint.groups[1]);
  assert.deepEqual(repaired.result.blueprint.groups.map(g=>g.callout_labels),draft.groups.map(g=>g.callout_labels));
  const lockedRepair=await run(both);
  assert.equal(lockedRepair.log.reason,'label_fallback:G1');
  assert.deepEqual(lockedRepair.result.blueprint.groups[1],draft.groups[1]);
  assert.deepEqual((await run(both,[1],false)).result,original.result);
  const collision=structuredClone(both);
  collision.groups[0].narration_ms='Rakam sebelum dan selepas minum. Fokus tepi gelas.';
  const rejected=await run(collision);
  assert.equal(rejected.log.outcome,'applied');
  assert.deepEqual(rejected.result.blueprint.groups[0].callout_labels,[]);
  assert.equal(rejected.result.blueprint.groups[0].narration_ms,collision.groups[0].narration_ms);
  const invalidTail=structuredClone(polishReply);
  invalidTail.groups[1].narration_zh+='—';
  const partial=await run(invalidTail,[]);
  assert.deepEqual(partial.log.msEdits,[1]);
  assert.deepEqual(partial.result.blueprint.groups[1],(await run(Error('offline'),[])).result.blueprint.groups[1]);
  const veto=await run(polishReply,[1],false);
  assert.equal(veto.log.reason,'visual_plan_rejected');
  assert.deepEqual(veto.result,original.result);
  const unavailable=await run(polishReply,[],true,true);
  assert.equal(unavailable.log.outcome,'applied');
  assert.deepEqual(unavailable.phases,['draft','polish','review']);
  assert.equal(unavailable.result.review.status,'unavailable');
  assert.deepEqual(unavailable.result.blueprint,(await run(polishReply,[])).result.blueprint);
  const skipped=await run(polishReply,[0,1]);
  assert.equal(skipped.log.outcome,'skipped');
  assert.deepEqual(skipped.phases,['draft','review']);
}
{
  // Only a pre-existing label error may accompany valid copy into the last review.
  const initial = structuredClone(draft);
  initial.groups[0].callout_labels = ['Kod 12'];
  initial.groups[1].visible_action = '杯身标有 Kod 01。';
  const fresh = structuredClone(polishReply);
  fresh.groups[0].callout_labels = ['Lihat kod 12'];
  fresh.groups[1].callout_labels = ['Kod 01'];
  const run = async (copy:typeof fresh, accept:boolean) => {
    let sent:V2Blueprint | undefined;
    const result = await generateV2Blueprint({dossier,brief:'',product:{name:'',category:''},signal:AbortSignal.timeout(5000),
      request:async (_p,input,_s,_f,phase)=>{
        if (phase==='draft') return initial;
        if (phase==='polish') return copy;
        const check = input as {blueprint:V2Blueprint;首稿代码校验问题:string[]};
        sent = check.blueprint;
        assert.equal(check.首稿代码校验问题.length,1);
        assert.match(check.首稿代码校验问题[0],/第 1 组.*客观标识/);
        if (!accept) return {...retained,blueprint:sent};
        const corrected = structuredClone(sent);
        corrected.groups[0].callout_labels = ['Tepi cawan'];
        return {...retained,verdict:'revise',blueprint:corrected};
      }});
    assert.ok(sent);
    assert.deepEqual(sent.groups.map(g=>g.callout_labels),initial.groups.map(g=>g.callout_labels));
    assert.equal(result.review.status,'revised');
    assert.deepEqual(result.blueprint.groups[0].callout_labels,['Tepi cawan']);
    return sent.groups.map(g=>g.narration_zh);
  };
  assert.deepEqual(await run(fresh,true),fresh.groups.map(g=>g.narration_zh));
  await assert.rejects(run(fresh,false),/blueprint_v2_validation:第 1 组.*客观标识/);
  for (const change of [{callout_labels:['RM 19']},{design_why_zh:'拍'.repeat(21)},
    {narration_ms:'Rakam tepi gelas — sebelum dan selepas dia minum.'},{narration_ms:'Rakam '.repeat(61)}]) {
    const broken=structuredClone(fresh);
    Object.assign(broken.groups[1],change);
    assert.deepEqual(await run(broken,true),[fresh.groups[0].narration_zh,initial.groups[1].narration_zh]);
  }
  initial.groups[0].visible_action='杯身标有 Kod 01。';
  initial.groups[0].callout_labels=['Kod 01'];
  fresh.groups[0].callout_labels=['Kod 01'];
  const reviewed = await generateV2Blueprint({dossier,brief:'',product:{name:'',category:''},signal:AbortSignal.timeout(5000),
    request:async (_p,_i,_s,_f,phase)=>phase==='draft'?initial:phase==='polish'?fresh:retained});
  assert.deepEqual(reviewed.blueprint.groups.map(g=>g.callout_labels),initial.groups.map(g=>g.callout_labels));
  assert.deepEqual(reviewed.blueprint.groups.map(g=>g.narration_zh),fresh.groups.map(g=>g.narration_zh));
}
const modelResponses = [
  {blueprint:draft, storyboard_shots:storyboardShots},
  polishReply, {...retained, storyboard_checks:[{id:'R1', frame_ids:['F001'], verdict:'visible', replacement_ms:[]}]},
  draft, polishReply, retained,
];
try {
  seedKeystore({ROOTIFY_GATEWAY_API_KEY:'storyboard-routing-test'});
  globalThis.fetch = async (url, request) => {
    const model = /\/models\/([^:]+):streamGenerateContent\?alt=sse$/u.exec(String(url))?.[1];
    assert.ok(model);
    assert.equal(new Headers(request?.headers).get('accept'),'text/event-stream');
    requestedModels.push(model);
    const body = JSON.parse(String(request?.body));
    assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'LOW');
    const polish=requestedModels.length%3===2;
    assert.equal(body.generationConfig.temperature,polish?0.40:0.25);
    if (polish) {
      const instruction = body.systemInstruction.parts[0].text;
      assert.ok(instruction.length <= 480);
      assert.match(instruction,/mainline_zh.*mainline_role.*收紧口播.*组数.*顺序/u);
      const polishInput = JSON.parse(body.contents[0].parts[0].text);
      assert.equal(polishInput.mainline_zh,draft.mainline_zh);
      assert.deepEqual(polishInput.groups.map((g:V2Blueprint['groups'][number])=>g.mainline_role),draft.groups.map(g=>g.mainline_role));
      assert.match(instruction,/大马同行口语.*保住卖点和具体拍法.*买家.*删繁就简.*流水账.*抒情.*禁破折号/);
      assert.doesNotMatch(instruction,/safe_max_words|needsPicturePlan|60/);
      assert.match(instruction, /先选 angle 再写口播.*相邻不得相同.*dont_do 全片最多一组/);
      assert.match(instruction, /design_why_zh.*卡片标题.*stage.*特色做法.*8–14 字.*20字.*不复述口播/);
      assert.match(instruction, /口播.*改哪一拍.*买家/);
      assert.match(instruction, /泛评换成.*不能只留动作/);
      const row = body.generationConfig.responseSchema.properties.groups.items;
      assert.deepEqual(row.propertyOrdering, ['group','diagnosis','angle','design_why_zh','narration_ms','narration_zh','callout_labels']);
      assert.deepEqual(row.required, row.propertyOrdering);
      const angles = ['pain_first','question_first','contrast_first','dont_do','result_lead'];
      assert.deepEqual(row.properties.angle.enum, angles);
      const {examples}: {examples:{angle:string; ms:string}[]} = JSON.parse(body.contents[0].parts[0].text);
      assert.equal(examples.length,6);
      assert.deepEqual(new Set(examples.map(e=>e.angle)),new Set(angles));
      assert.equal(examples.filter(e=>e.angle==='dont_do').length,1);
      assert.ok((examples.map(e=>e.ms).join(' ').match(/Baru nampak/gi)??[]).length<=1);
      for (const {ms} of examples) {
        const count=ms.split(/\s+/u).length;
        assert.ok(count>=16 && count<=23);
      }
    }
    if (!polish) {
      const schema = body.generationConfig.responseSchema;
      const copy = schema.properties.blueprint ?? schema;
      assert.ok(copy.required.includes('mainline_zh'));
      assert.ok(copy.properties.groups.items.required.includes('mainline_role'));
    }
    assert.equal(body.generationConfig.maxOutputTokens, polish?4096:12288);
    modelInputs.push(JSON.parse(body.contents[0].parts[0].text));
    const output = modelResponses.shift();
    assert.ok(output);
    return streamReply(output);
  };
  const input = {dossier, product:{name:'Test', category:'fixture'}, brief:'测试', signal:originalTimeout(5000)};
  AbortSignal.timeout = milliseconds => {
    requestTimeouts.push(milliseconds);
    return originalTimeout(milliseconds);
  };
  assert.deepEqual((await generateV2Blueprint({...input, storyboardPlan})).storyboard?.shots, storyboardShots);
  const read = astraKeychain.read;
  const warn = console.warn;
  const warnings: unknown[][] = [];
  try {
    astraKeychain.read = async () => { throw Error('astra_keychain_unavailable'); };
    astraKeychain.supported = true;
    console.warn = (...args) => warnings.push(args);
    const result = await generateV2Blueprint(input);
    assert.equal(result.review.status, 'retained');
    assert.equal(warnings.length, 1);
    for (const stage of ['DRAFT','POLISH','REVIEW']) {
      seedKeystore({ROOTIFY_GATEWAY_API_KEY:'storyboard-routing-test', [`CLIPMENTOR_STAGE_MODEL_${stage}`]:'astra'});
      await assert.rejects(generateV2Blueprint(input), /^Error: blueprint_astra_credential_required$/);
    }
  } finally {
    console.warn = warn;
    astraKeychain.supported = false;
    astraKeychain.read = read;
    seedKeystore({ROOTIFY_GATEWAY_API_KEY:'storyboard-routing-test'});
  }
  assert.deepEqual(requestedModels, Array(6).fill('gemini-3.8-flash'));
  assert.deepEqual(requestTimeouts,[260_000,120_000,240_000,260_000,120_000,240_000]);
  const scriptedFailure = async (statuses: number[]) => {
    const initial = statuses.length;
    globalThis.fetch = async (_url,init) => {
      const status = statuses.shift();
      assert.ok(status, 'transport retried beyond its budget');
      return status === 200
        ? streamReply(JSON.parse(String(init?.body)).generationConfig.responseSchema.properties.groups ? polishReply : modelResponsesForTest)
        : new Response(null,{status});
    };
    await assert.rejects(generateV2Blueprint({...input, storyboardPlan}), new RegExp('Blueprint (?:draft|review) HTTP'));
    assert.equal(statuses.length, 0, 'transport closed after ' + initial + ' expected requests');
  };
  const modelResponsesForTest = {blueprint:draft, storyboard_shots:storyboardShots};
  await scriptedFailure([408,503]);
  await scriptedFailure([401]);
  await scriptedFailure([200,200,503,503]);
  await scriptedFailure([200,200,401]);
  let sends = 0;
  const controller = new AbortController();
  globalThis.fetch = async () => {
    sends++;
    controller.abort(new Error('fixture cancelled'));
    return new Response(null,{status:503});
  };
  await assert.rejects(generateV2Blueprint({...input, signal:controller.signal}), /fixture cancelled/);
  assert.equal(sends, 1, 'cancellation never consumes the retry');

  const binding = [{id:'R1', source_range_seconds:storyboardPlan[0].range, frame_ids:['F001']}];
  for (const modelInput of [modelInputs[0],modelInputs[2]]) {
    assert.deepEqual((modelInput as {storyboard_frames:unknown}).storyboard_frames, binding);
  }
} finally {
  globalThis.fetch = originalFetch;
  AbortSignal.timeout = originalTimeout;
  if (originalGatewayKey) seedKeystore({ROOTIFY_GATEWAY_API_KEY:originalGatewayKey});
}
{
  // INTERSECTION FOREST G4: the sentence break splits "bias" and "a" inside one aligned word.
  const words = [{id:'W230',text:'biasa',window:[68.086,68.578]},
    {id:'W231',text:'okey',window:[68.685,68.884]}] satisfies V2SourceDossier['sentences'];
  const s09 = [59.740,68.471] as const;
  const s10 = [68.471,75.792] as const;
  assert.deepEqual(modelReplayCut(words,s10,68.578,30),{outcome:'word_hit',stop:68.578,deltaMs:0});
  assert.deepEqual(modelReplayStartCut(words,s09,68.086,30),{outcome:'word_hit',start:68.086,deltaMs:0});
  for (const end of [68.2,68.52]) assert.equal(modelReplayCut(words,s10,end,30).outcome,'word_miss');
  const lastSafeFrame = Math.floor(68.685*30)/30;
  assert.deepEqual(modelReplayCut(words,s10,68.68,30),{outcome:'word_hit',stop:lastSafeFrame,deltaMs:102});
  assert.deepEqual(modelReplayCut(words,s09,68.47,30),{outcome:'no_word_anchor',stop:s09[1]});
  assert.deepEqual(modelReplayStartCut([words[0]],s10,68.48,30),{outcome:'no_word_anchor',start:s10[0]});
  const gap = [68.578,68.685] as const;
  assert.equal(modelReplayCut(words,gap,68.58,30).outcome,'no_word_anchor');
  assert.equal(modelReplayStartCut(words,gap,68.68,30).outcome,'no_word_anchor');
}
{
  const tokens = [
    {text:'Be',start_seconds:1,end_seconds:1.2}, {text:'tul',start_seconds:1.2,end_seconds:1.6},
    {text:'ke',start_seconds:1.7,end_seconds:2}, {text:'Ya',start_seconds:3,end_seconds:3.5},
  ];
  const speech = {...dossier.transcription,words:tokens,chunks:[{
    chunk_id:'a',offset_seconds:0,end_seconds:4,status:'completed' as const,words:tokens,
    audio_bytes:200,audio_sha256:'a'.repeat(64),detected_language:'ms',
    display_sentences:[{text:'Betul ke? Ya.',start_seconds:1,end_seconds:3.5}]}]};
  assert.deepEqual(viewingWords(speech).map(({text,window})=>[text,window]), [
    ['Betul',[1,1.6]],['ke?',[1.7,2]],['Ya.',[3,3.5]],
  ]);
  assert.deepEqual(viewingWords({...speech,conflicts:[{range_seconds:[1,4],chunk_ids:['a','b']}]}),[]);
  const gapWords = [{id:'W100',text:'ada.',window:[59.66,60.02]},
    {id:'W101',text:'kuning',window:[60.7,61.38]}] satisfies V2SourceDossier['sentences'];
  assert.deepEqual(modelReplayCut(gapWords,[44.4,69.18],60.2,30),{outcome:'word_hit',stop:60.2,deltaMs:180});
  const continuous = [{id:'W1',text:'galuk',window:[57.662,58.181]},
    {id:'W2',text:'ni',window:[58.181,58.381]}] satisfies V2SourceDossier['sentences'];
  assert.deepEqual(modelReplayCut(continuous,[43,59.34],58.2,30),{outcome:'word_hit',stop:58.2,deltaMs:19});
  const anchors = viewingWords(speech).reverse();
  anchors[0].window[0] = 3.012;
  for (const end of [3.011,3.012]) {
    const cut = modelReplayCut(anchors,[1,3.5],end,30);
    assert.deepEqual(cut,{outcome:'word_hit',stop:3,deltaMs:Math.round((end-2)*1000)});
    assert.ok(Math.ceil(cut.stop*30)/30 <= 3.012);
  }
  assert.equal(modelReplayCut(anchors,[1,3.5],3.013,30).outcome,'word_miss');
  assert.equal(modelReplayCut(anchors,[1,2.9],2.62,30).outcome,'word_miss');
  const scopedDraft = structuredClone(draft);
  scopedDraft.groups[0].replay_window = [0,2];
  const listeningDossier = {...dossier,transcription:speech, sentences:[
    {id:'S01',text:'Betul ke? Ya.',window:[1,3.5] as [number,number]},dossier.sentences[1],
  ]};
  // Measure the real validation branches, including attempts that never produce a receipt.
  const logs:string[] = [];
  const info = console.info;
  console.info = (tag,line) => { if (tag === '[clipmentor-viewing]') logs.push(line); };
  const base = {dossier:listeningDossier,product:{name:'',category:''},brief:'',signal:new AbortController().signal};
  const events = (stage:string) => logs.map(line=>JSON.parse(line)).filter(event=>event.stage===stage);
  try {
    for (const [end,outcome,delta,stop] of [
      [1.999,'word_hit',-1,2], [1.997,'word_hit',-3,2], [1.995,'word_hit',-5,2],
      [1.4,'word_miss',-200,3.5], [1.994,'word_miss',-6,3.5], [3.2,'word_miss',-300,3.5],
      [2.05,'word_hit',50,62/30], [2.62,'word_hit',620,79/30],
      [2.01,'word_hit',10,61/30], [3.5,'excluded',0,3.5],
    ] as const) {
      logs.length = 0;
      const candidate = structuredClone(scopedDraft);
      candidate.groups[0].replay_window[1] = end;
      const generated = await generateV2Blueprint({...base,request:async (_p,_i,_s,_f,phase)=>phase==='draft'?candidate:
        {teaching_checks,verdict:'revise',note:'checked',blueprint:candidate}});
      assert.equal(generated.blueprint.groups[0].replay_window[1],stop);
      const cuts = events('replay_end');
      assert.deepEqual(cuts.map(e=>e.phase),outcome==='excluded'?[]:['draft','review']);
      assert.ok(cuts.every(e=>e.group===1 && e.outcome===outcome));
      if (outcome!=='excluded') assert.ok(cuts.every(e=>Math.abs(e.deltaMs-delta)<1e-6));
      assert.deepEqual(events('review_result').map(e=>[e.verdict,e.outcome]),[['revise','revised']]);
    }
    // A rounded proposal exactly on a video frame must still include the complete word on the next frame.
    const acrossFrame = structuredClone(listeningDossier);
    acrossFrame.transcription.words[2].end_seconds = 2.003;
    const aligned = await generateV2Blueprint({...base,dossier:acrossFrame,
      request:async (_p,_i,_s,_f,phase)=>phase==='draft'?scopedDraft:{teaching_checks,verdict:'retain',note:'checked',blueprint:scopedDraft}});
    const stop = aligned.blueprint.groups[0].replay_window[1];
    assert.equal(stop,61/30);
    assert.match(sentenceThrough(acrossFrame.sentences[0],stop,acrossFrame.transcription.words)!.text,/ke$/u);
    for (const [error,reason] of [
      [new V2PayloadError('blueprint_response_incomplete'),'invalid_response'],
      [new SyntaxError('Unexpected end of JSON input'),'invalid_response'],
      [new V2TransportError('http_5xx','HTTP 500'),'http_5xx'],
      [new V2TransportError('timeout','review deadline'),'timeout'],
    ] as const) {
      logs.length = 0;
      await generateV2Blueprint({...base,request:async (_p,_i,_s,_f,phase)=>{
        if (phase==='review') throw error;
        return scopedDraft;
      }});
      assert.deepEqual(events('review_result').map(e=>[e.verdict,e.outcome,e.reason]),
        [['unknown','kept_initial',reason]]);
    }
    for (const checks of [undefined,teaching_checks.slice(1),teaching_checks.toReversed(),
      [teaching_checks[0],{...teaching_checks[1],mainline_fit:undefined}],
      [teaching_checks[0],{...teaching_checks[1],mainline_fit:' '}],
      [teaching_checks[0],{...teaching_checks[1],copy_check:''}]]) {
      const malformed = await generateV2Blueprint({...base,request:async (_p,_i,_s,_f,phase)=>phase==='draft'?scopedDraft:
        {teaching_checks:checks,verdict:'retain',note:'checked',blueprint:scopedDraft}});
      assert.equal(malformed.review.issue,'invalid_response');
    }
    const cutReview = async (first:V2Blueprint,reply:V2Blueprint,visual=false) => {
      logs.length = 0;
      return generateV2Blueprint({...base,
        visualReview:visual?async()=>({images:[],planDigest:'test',stages:[],accepts:async()=>false}):undefined,
        request:async (_p,_i,_s,_f,phase)=>phase==='draft'?first:
          {teaching_checks,verdict:'revise',blueprint:reply,note:'checked',...(visual?{visual_checks:[]}:{})}});
    };
    const checkReview = (outcome:string,reason:string) => assert.deepEqual(
      events('review_result').map(e=>[e.verdict,e.outcome,e.reason]),[['revise',outcome,reason]]);
    const brokenLabels = structuredClone(draft);
    brokenLabels.groups[1].callout_labels = ['Gelas','Gelas'];
    assert.equal((await cutReview(draft,brokenLabels)).review.status,'revised');
    assert.deepEqual(events('review_field_recovery').map(e=>e.fields),[[{group:2,field:'callout_labels'}]]);
    assert.equal((await cutReview(draft,brokenLabels,true)).review.status,'unavailable');
    assert.deepEqual(events('review_field_recovery'),[]);
    assert.equal((await cutReview(draft,bad)).review.status,'unavailable');
    checkReview('kept_initial','validation_errors');
    assert.match((await cutReview(draft,draft,true)).review.note,/视觉计划/);
    checkReview('kept_initial','visual_plan_rejected');
    await assert.rejects(cutReview(bad,bad),/blueprint_v2_validation/);
    checkReview('failed','validation_errors');
    const numeric = structuredClone(draft);
    numeric.groups[0].callout_labels=['Kod 01'];
    numeric.groups[0].visible_action='帧中标有 Kod 01。';
    await assert.rejects(cutReview(numeric,bad),/numeric_callout_visual_review_required/);
    checkReview('failed','validation_errors');
    logs.length = 0;
    await generateV2Blueprint({...base,dossier:{...listeningDossier,transcription:{...speech,chunks:[]}},
      request:async (_p,_i,_s,_f,phase)=>phase==='draft'?scopedDraft:{teaching_checks,verdict:'retain',note:'checked',blueprint:scopedDraft}});
    assert.deepEqual(events('replay_end').map(e=>e.outcome),['no_word_anchor']);
    logs.length = 0;
    const bounded = structuredClone(scopedDraft);
    bounded.groups[1].replay_window[1]=6.2;
    await generateV2Blueprint({...base,revision:{current:bounded,feedback:'测试',locked:[1],replayEnds:[{group:0,seconds:2}]},
      request:async (_p,_i,_s,_f,phase)=>phase==='draft'?bounded:{teaching_checks,verdict:'retain',note:'checked',blueprint:bounded}});
    assert.deepEqual(events('replay_end'),[]);
  } finally {console.info = info;}
  const value = {setup_anchor:'F001',value_relation:'deepen'} as const;
  const longReply = Array.from({length:23},(_,i)=>({id:'W'+i,text:'ok',window:[i,i+1] as [number,number]}));
  const context = reviewReplayContext([{replay_window:[0,2],narration_ms:'satu dua',sentence_ids:['S01']},
    {replay_window:[1,4],narration_ms:'satu dua',sentence_ids:['S01']}],longReply,[
      {id:'S01',window:[0,2],text:'Soalan.'},{id:'S02',window:[2,23],text:'Jawapan.'},
    ],'satu dua',['satu','satu dua tiga empat'],[{...value,window:[0,22],turn_anchor:'W2',uses_scene:true,payoff_anchor:'W21'}]);
  assert.deepEqual(Object.keys(context.cuts[0]).sort(),['following_words','last_words','min_words','narration_words',
    'previous_overlap_seconds','shared_sentence_ids','window_seconds']);
  assert.equal(context.turn_coverage[0].coverage,'partial');
  assert.deepEqual(context.turn_coverage[0].partial_groups,[1,2]);
  assert.deepEqual(context.turn_coverage[0].reply_groups,[]);
  const split=reviewReplayContext([{replay_window:[0,4],narration_ms:'a',sentence_ids:['S01']},
    {replay_window:[2,9],narration_ms:'b',sentence_ids:['S02']}],[],[],'',[''],[
      {...value,window:[0,8],turn_anchor:'W2',uses_scene:false,payoff_anchor:'W8',quote_window:[6,8]}]);
  assert.equal(split.turn_coverage[0].coverage,'partial');
  assert.deepEqual(split.turn_coverage[0].partial_groups,[1,2]);
  assert.deepEqual(split.turn_coverage[0].reply_groups,[2]);
  assert.equal(split.cuts[1].previous_overlap_seconds,2);
  const late=reviewReplayContext([{replay_window:[7,9],narration_ms:'a',sentence_ids:['S01']}],[],[],'',[''],[
    {...value,window:[0,8],turn_anchor:'W2',uses_scene:false,payoff_anchor:'W8',quote_window:[6,8]}]);
  assert.deepEqual(late.turn_coverage[0].reply_groups,[]);
  const frameBoundary=reviewReplayContext([{replay_window:[0,2],narration_ms:'a',sentence_ids:['S01']},
    {replay_window:[2,3],narration_ms:'b',sentence_ids:['S02']}],[],[],'',[''],[{...value,window:[0,2],turn_anchor:'F001',uses_scene:true,payoff_anchor:'F002'}]);
  assert.deepEqual(frameBoundary.turn_coverage[0].reply_groups,[2]);
  assert.equal(context.cuts[0].following_words.at(-1)?.id,'W22');
  assert.equal(context.cuts[1].previous_overlap_seconds,1);
  assert.deepEqual(context.cuts[1].shared_sentence_ids,['S01']);
  assert.deepEqual(split.cuts[1].shared_sentence_ids,[]);
  assert.deepEqual(context.cuts[0].shared_sentence_ids,[]);
  assert.equal(context.longest_estimated_seconds,10);
  const uncited = reviewReplayContext([{replay_window:[0,4],narration_ms:'a',sentence_ids:['S01']}],
    [],[{id:'S01',window:[0,2],text:'Soalan.'},{id:'S02',window:[2,4],text:'Jawapan.'}],
    '',[''],[{...value,window:[0,4],turn_anchor:'W2',uses_scene:false,payoff_anchor:'W8',quote_window:[1.8,4]}]);
  assert.equal(uncited.turn_coverage[0].coverage,'partial');
  assert.deepEqual(uncited.turn_coverage[0].missing_quote_groups,[1]);
  assert.deepEqual(uncited.turn_coverage[0].reply_groups,[]);
  const splitAnchor = (sentence_ids:string[],end=57.633,quote_window?:[number,number]) => valueCoverage(
    [{replay_window:[51.866,end],narration_ms:'Tiga warna',sentence_ids}],
    [{id:'W173',window:[51.87,52.15],text:'Selain'},{id:'W192',window:[57.184,57.623],text:'cantik-cantik.'}],
    [{id:'S08',window:[50.752,57.344],text:'Selain ... cantik-'},{id:'S09',window:[57.344,64.895],text:'cantik.'}],
    [{...value,setup_anchor:'W173',turn_anchor:'F030',payoff_anchor:'W192',uses_scene:false,
      window:[51.87,57.623],quote_window}])[0];
  const swatches=splitAnchor(['S08']);
  assert.equal(swatches.coverage,'complete');
  assert.deepEqual(swatches.reply_groups,[1]);
  assert.deepEqual(swatches.missing_quote_groups,[]);
  assert.deepEqual(splitAnchor(['S09']).missing_quote_groups,[1],'W173 still needs S08');
  assert.deepEqual(splitAnchor(['S09']).reply_groups,[1]);
  assert.deepEqual(splitAnchor(['S08'],57.622).reply_groups,[],'split word must be fully covered');
  assert.deepEqual(splitAnchor(['S08'],57.633,[51.87,57.623]).missing_quote_groups,[1]);
  const sentenceAnchor=valueCoverage([{replay_window:[0,3],narration_ms:'a',sentence_ids:['S01']}],[],
    [{id:'S01',window:[0,2],text:'Satu'},{id:'S02',window:[1.9,3],text:'Dua'}],
    [{...value,setup_anchor:'F001',turn_anchor:'F001',payoff_anchor:'S01',uses_scene:false,window:[0,2]}])[0];
  assert.deepEqual(sentenceAnchor.missing_quote_groups,[1],'sentence anchors require every overlapping sentence');
  assert.deepEqual(sentenceAnchor.reply_groups,[]);
  const samples = [
    {...value,turn_anchor:'F001',payoff_anchor:'F002',window:[0,1],uses_scene:true},
    {...value,setup_anchor:'F002',turn_anchor:'F002',payoff_anchor:'F003',window:[1,2],uses_scene:true},
    {...value,setup_anchor:'F004',turn_anchor:'F004',payoff_anchor:'F004',window:[4,4],uses_scene:false},
  ] as const;
  const joined = {replay_window:[0,3] as [number,number],narration_ms:'a',sentence_ids:['S01']};
  assert.deepEqual(valueCoverage([joined],[],[],samples).map(c=>c.coverage),['complete','complete','missing']);
  const cutAtFrame = {...joined,replay_window:[0,2] as [number,number]};
  assert.equal(valueCoverage([cutAtFrame],[],[],samples)[1].coverage,'partial');
  const frameGap = (stop:number, seconds=2, locked:number[]=[], next=false, id='F003', fps=30) => {
    const turns = [{...samples[1],candidate_id:'T01',window:[1,seconds] as const}];
    const groups = [{...joined,replay_window:[0,stop] as [number,number]}];
    if (next) groups.push({...joined,replay_window:[stop,3]});
    return valueGaps(turns,valueCoverage(groups,[],[],turns),[],[],groups,locked,{frames:[{id,seconds}],fps});
  };
  assert.match(frameGap(2)[0].boundary_frame!,/F003 .*2.000s.*G1 .*2.000s.*右开不包含/u);
  assert.ok(frameGap(2,2+1/30)[0].boundary_frame);
  assert.deepEqual(frameGap(2+1/30),[]);
  assert.equal(frameGap(2,2.04)[0].boundary_frame,undefined);
  assert.ok(frameGap(2,2.04,[],false,'F003',25)[0].boundary_frame);
  assert.equal(frameGap(2,2,[0])[0].boundary_frame,undefined);
  assert.equal(frameGap(2,2,[],true)[0].boundary_frame,undefined);
  assert.equal(frameGap(2,2,[],false,'F004')[0].boundary_frame,undefined);
  const duplicate = valueCoverage([joined,joined],[],[],samples)[0];
  assert.equal(duplicate.coverage,'duplicate');
  assert.deepEqual(duplicate.complete_groups,[1,2]);
  const missing = [
    {...value,turn_anchor:'W1',payoff_anchor:'W2',window:[0,3],uses_scene:false,candidate_id:'T01'},
    {...value,turn_anchor:'W1',payoff_anchor:'W2',window:[0,3],uses_scene:false,candidate_id:'T02',value_relation:'repeat'},
  ] as const;
  const short = [{id:'S01',window:[0,5] as [number,number],text:'satu dua'}];
  const gaps = valueGaps(missing,valueCoverage([],longReply,short,missing),longReply,short,[],[]);
  assert.deepEqual(gaps,[{value_relation:'deepen',candidate_id:'T01',window:[0,3],
    payoff_anchor:'W2',sentence_ids:['S01'],quote:'ok ok ok',reply_groups:[]}]);
  const replyOnly = [{...joined,replay_window:[1,3] as [number,number]}];
  const withReply = valueCoverage(replyOnly,longReply,short,missing);
  assert.equal(withReply[0].coverage,'partial');
  assert.deepEqual(valueGaps(missing,withReply,longReply,short,replyOnly,[])[0].reply_groups,[1]);
  const followUp = [
    {...samples[0],value_relation:'new',candidate_id:'T00'},
    {...missing[0],setup_anchor:'W3',turn_anchor:'W4',payoff_anchor:'W5',window:[3,6]},
  ] as const;
  const adjacent = [...short,{id:'S02',window:[5,7] as [number,number],text:'tiga'}];
  const extension = (groups:typeof joined[], locked:number[]) => valueGaps(followUp,
    valueCoverage(groups,longReply,adjacent,followUp),longReply,adjacent,groups,locked)[0];
  assert.deepEqual(extension([joined],[]).merge_into_existing_group,
    {group:1,include_through:'W5',sentence_ids:['S01','S02']});
  assert.equal(extension([joined],[0]).merge_into_existing_group,undefined);
  assert.equal(extension([joined,{...joined,replay_window:[5,8]}],[]).merge_into_existing_group,undefined);
  for (const value_relation of ['new','deepen','substantiate'] as const) {
    const turns = [followUp[0],{...followUp[1],value_relation,payoff_anchor:'F009',
      through_word:'W5',quote_window:[5,6] as [number,number]}];
    const covered = valueCoverage([joined],longReply,adjacent,turns);
    const [gap] = valueGaps(turns,covered,longReply,adjacent,[joined],[]);
    assert.equal(gap.payoff_anchor,'F009');
    assert.equal(gap.merge_into_existing_group?.include_through,'W5');
    assert.equal(gap.quote,'ok ok ok');
  }
  const omitted = unreadExchange([{window:[0,1]},{window:[4,6]}],listeningDossier.sentences,viewingWords(speech));
  assert.deepEqual(omitted,{range:[1,3.5],words:viewingWords(speech),previous:[0,1]});
  const partial = unreadExchange([{window:[0,2]},{window:[4,6]}],listeningDossier.sentences,viewingWords(speech));
  assert.deepEqual(partial?.words.map(w=>w.text),['Ya.']);
  assert.equal(unreadExchange([{window:[0,4]},{window:[3,6]}],listeningDossier.sentences,viewingWords(speech)),undefined);
  const authored = await generateV2Blueprint({dossier:listeningDossier,product:{name:'Test',category:'fixture'},
    signal:new AbortController().signal,brief:'测试',request:async(_instruction,input,_schema,_frames,phase)=>{
      if (phase==='polish') return unchanged;
      if (phase==='draft') return scopedDraft;
      const review = input as {replay_context:{cuts:{following_words:{text:string}[]}[];longest_estimated_seconds:number}};
      assert.equal(review.replay_context.cuts[0].following_words[0].text,'Ya.');
      assert.ok(review.replay_context.longest_estimated_seconds > 6);
      const repaired=structuredClone(scopedDraft);
      repaired.groups[0].replay_window[1]=3.5;
      return {teaching_checks,verdict:'revise',note:'保留回答。',blueprint:repaired};
    }});
  assert.equal(authored.blueprint.groups[0].replay_window[1],3.5);
  const media = {video:Buffer.from('video'),audio:Buffer.from('audio')};
  const closing_cta = {kind:'none',setup_anchor:'',payoff_anchor:'',technique:'',limit:''};
  const notes = {closing_cta,format_hook:'',teaching_turns:[
    {setup_anchor:'F001',turn_anchor:'F002',payoff_anchor:'F002',buyer_delta:delta('能单手打开'),value_relation:'new',observation:'先提问，另一人接话时改口。',uses_scene:false},
    {setup_anchor:'F002',turn_anchor:'F003',payoff_anchor:'F003',buyer_delta:delta('并排看清大小差异'),value_relation:'new',observation:'先摆在一起，再分开比较。',uses_scene:false},
  ]};
  await verifyStageCheckpoints({...dossier,viewingMedia:media},{notes,draft,polish:polishReply,
    review:{...retained,visual_checks:[]}});
  const crafted = {kind:'crafted',setup_anchor:'F002',payoff_anchor:'F003',technique:'接过问话再指购物袋',limit:'不猜关系'};
  const withCta = (closing_cta:unknown) => readViewingNotes(dossier,async()=>({...notes,closing_cta}));
  for (const invalid of [undefined,{kind:'other'},{...crafted,setup_anchor:''},{...crafted,payoff_anchor:'F999'},
    {...crafted,setup_anchor:'S01'},{...crafted,payoff_anchor:'F002-F003'},{...crafted,payoff_anchor:'F001'},
    {...crafted,technique:' '},{...crafted,limit:''},{...crafted,technique:'制造强烈共鸣'}]) {
    await assert.rejects(withCta(invalid),/blueprint_viewing_cta_invalid/);
  }
  assert.deepEqual((await withCta({...crafted,kind:'none'})).closing_cta,{kind:'none'});
  const wordEnd = await readViewingNotes(listeningDossier,async()=>({...notes,
    closing_cta:{...crafted,setup_anchor:'W1',payoff_anchor:'F001'}}));
  assert.deepEqual(wordEnd.closing_cta,{...crafted,setup_anchor:'W1',payoff_anchor:'F001',window:[1,1.6]});
  const drinkTurn = {...notes.teaching_turns[0],setup_anchor:'F002',turn_anchor:'F002',payoff_anchor:'F002',
    uses_scene:false,observation:'她喝水后展示杯缘',buyer_delta:delta('喝水后看清杯缘')};
  const drinkDecision = {candidate_id:'T02',decision:'faithful',reason:'separate',target_group:2,
    evidence:['她喝水'],evidence_ms:['Dia minum'],explanation:'展示喝水后的杯缘'};
  // A separate closing hypothesis never becomes a required product claim, even when review rejects it.
  for (const kind of ['crafted','plain']) {
    const initial = structuredClone(draft);
    if (kind === 'crafted') initial.groups.push({...draft.groups[1],stage:'advanced_cta',frame_id:'F003',mainline_role:'承接对照引出购买入口'});
    const expected = kind === 'crafted' ? {...crafted,window:[5,6]} : {kind};
    const value_decisions = [{candidate_id:'T01',decision:'faithful',reason:'separate',target_group:1,
      evidence:['举起杯子'],evidence_ms:['angkat gelas'],explanation:'看清杯身'},drinkDecision];
    logs.length = 0;
    console.info = (tag,line) => { if (tag === '[clipmentor-viewing]') logs.push(line); };
    const result = await generateV2Blueprint({...base,dossier:{...dossier,viewingMedia:media},
      request:async (instruction,input,schema,_frames,phase)=>{
        if (phase === 'notes') {
          const spec = schema as {propertyOrdering:string[];required:string[];properties:{closing_cta:{required:string[];properties:{kind:{enum:string[]}}}}};
          assert.ok(spec.required.includes('closing_cta'));
          assert.deepEqual(spec.propertyOrdering,['format_hook','closing_cta','teaching_turns']);
          assert.deepEqual(spec.properties.closing_cta.required,Object.keys(crafted));
          assert.deepEqual(spec.properties.closing_cta.properties.kind.enum,['none','plain','crafted']);
          return {...notes,closing_cta:{...crafted,kind},teaching_turns:[{...notes.teaching_turns[0],
            turn_anchor:'F001',payoff_anchor:'F001',observation:'举起杯子',buyer_delta:delta('看清杯身')},drinkTurn]};
        }
        if (phase === 'polish') return unchanged;
        const data = input as {viewingNotes:{closing_cta:unknown};required_values:{ids:string[]}[];
          closing_cta_window?:unknown;首稿代码校验问题?:string[]};
        assert.deepEqual(data.viewingNotes.closing_cta,expected);
        if (phase === 'draft') {
          assert.deepEqual(data.required_values.flatMap(v=>v.ids),['T01','T02']);
          assert.equal('closing_cta_window' in data,kind === 'crafted');
          if (kind === 'crafted') assert.deepEqual(data.closing_cta_window,{window_seconds:1,min_words:4});
          return {...initial,value_decisions};
        }
        assert.deepEqual(data.首稿代码校验问题,[]);
        assert.match(instruction,/独立核验.*干喊.*删该组.*note/u);
        assert.match(instruction,/notes 听过完整原声.*review 只看原帧与转写/u);
        assert.match(instruction,/crafted 且片尾 ASR 空白或截断.*payoff_anchor 为帧或靠近片尾未转写区间.*不得仅因转写缺词删组/u);
        assert.match(instruction,/只查.*明显干喊.*编造未拍画面.*其余 crafted.*确无购买入口或承接证据才删组/u);
        assert.match(instruction,/仅适用于 teaching_turns 的卖点裁决.*事实只认同组原片帧拼图和转写原话/u);
        return {teaching_checks:teachingChecks(initial),verdict:'revise',note:'无购买入口，保留两组',blueprint:draft,value_decisions};
      }}).finally(()=>{ console.info = info; });
    assert.equal(events('notes_result')[0].closingCta,kind);
    assert.equal(result.review.status,'revised');
    assert.deepEqual(result.blueprint.groups.map(g=>g.stage),['hook','core_proof']);
    assert.deepEqual(result.review.values?.map(v=>v.result),['accepted','accepted']);
    assert.deepEqual(result.review.valueQuestions,[]);
  }
  const gapNotes = {closing_cta,format_hook:'当面借用让单手开合的需要具体可见。',teaching_turns:[
    {setup_anchor:'F001',turn_anchor:'W2',payoff_anchor:'W2',buyer_delta:delta('不用腾出双手'),value_relation:'new',observation:'同伴问她。',uses_scene:true},
    {setup_anchor:'F004',turn_anchor:'F004',payoff_anchor:'F004',buyer_delta:delta('接手验证开合'),value_relation:'substantiate',observation:'同伴接过实物查看开合处。',uses_scene:false},
    notes.teaching_turns[1],
  ]};
  const sameMeaning=async (repair:boolean)=>generateV2Blueprint({
    dossier:{...listeningDossier,viewingMedia:media,frames:[...listeningDossier.frames,{id:'F004',seconds:3.8,frame:114}]},
    product:{name:'Test',category:'fixture'},signal:AbortSignal.timeout(5000),brief:'测试',
    request:async (_prompt,input,_schema,_frames,phase)=>{
      if (phase==='notes') return gapNotes;
      if (phase==='polish') return polishReply;
      if (phase==='draft') {
        const copy=structuredClone(scopedDraft);
        copy.groups[0].replay_window=[0,3.5];
        return {blueprint:copy,exchange_read:{closing_quote:'Ya.',reading:'same_meaning',observation:'未增加依据'}};
      }
      const sent=input as {exchange_read:{closing_quote:string};blueprint:V2Blueprint;首稿代码校验问题:string[]};
      assert.equal(sent.exchange_read.closing_quote,'ke?');
      assert.equal(sent.blueprint.groups[0].replay_window[1],2);
      assert.ok(sent.首稿代码校验问题.some(issue=>issue.includes('同义回应')));
      return {...retained,verdict:repair?'revise':'retain',blueprint:sent.blueprint};
    }});
  assert.equal((await sameMeaning(true)).blueprint.groups[0].replay_window[1],2);
  await assert.rejects(sameMeaning(false),/同义回应/);
  // A silent result frame after the last word belongs to the candidate, not to the aside.
  const framed=async (end:number,frame:string)=>generateV2Blueprint({
    dossier:{...listeningDossier,viewingMedia:media,frames:[...listeningDossier.frames,
      {id:'F005',seconds:2.2,frame:66},{id:'F006',seconds:67/30,frame:67},{id:'F004',seconds:3.8,frame:114}]},
    product:{name:'Test',category:'fixture'},signal:AbortSignal.timeout(5000),brief:'测试',
    request:async (_p,input,_s,_f,phase)=>{
      if (phase==='notes') return {...gapNotes,teaching_turns:gapNotes.teaching_turns.map((t,i)=>
        i===0?{...t,payoff_anchor:'F005'}:t)};
      if (phase==='polish') return unchanged;
      if (phase==='draft') {
        const copy=structuredClone(scopedDraft);
        copy.groups[0].replay_window=[0,end];
        copy.groups[0].visual_emphasis.detail=`定格 ${frame} 的杯沿。`;
        return {blueprint:copy,exchange_read:{closing_quote:'ke?',reading:'same_meaning',observation:'只有感叹'}};
      }
      const sent=input as {blueprint:V2Blueprint;exchange_read:{stop:number};value_gaps:{candidate_id:string}[]};
      assert.equal(sent.exchange_read.stop,67/30);
      assert.ok(!sent.value_gaps.some(v=>v.candidate_id==='T01'));
      return {...retained,blueprint:sent.blueprint};
    }});
  const withFrame=await framed(2,'F005');
  assert.equal(withFrame.review.status,'retained');
  assert.equal(withFrame.blueprint.groups[0].replay_window[1],67/30);
  await assert.rejects(framed(2.8,'F005'),/同义回应不扩窗/);
  await assert.rejects(framed(67/30,'F006'),/关键帧必须来自该组已审回放窗/);
  type Anchors = Record<'setup_anchor'|'turn_anchor'|'payoff_anchor',{pattern:string}>;
  type NotesSchema = {properties:{teaching_turns:{items:{properties:Anchors & {uses_scene:unknown};required:string[]}}}};
  const reviewGap = (secondary=false) => generateV2Blueprint({
    dossier:{...listeningDossier,viewingMedia:media,frames:[...listeningDossier.frames,{id:'F004',seconds:3.8,frame:114}]},product:{name:'Test',category:'fixture'},
    signal:AbortSignal.timeout(5000),brief:'测试',storyboardPlan,
    request:async (instruction,input,schema,_frames,phase)=>{
      if (phase==='polish') return unchanged;
      if (phase==='notes') {
        const {items} = (schema as NotesSchema).properties.teaching_turns;
        assert.deepEqual(items.properties.uses_scene,{type:'BOOLEAN'});
        for (const field of ['uses_scene','value_relation','buyer_delta']) assert.ok(items.required.includes(field));
        assert.match(instruction,/接触部位.*遮挡、跳切.*最后清晰可见.*未实测.*limit.*沉默.*台词设想/u);
        assert.match(instruction,/format_hook 留空，全片 uses_scene=false.*单个夸张动作/u);
        assert.match(instruction,/解决哪1–2个直拍讲不清的难点.*不打包全片卖点.*最多再标一条/u);
        assert.match(instruction,/纯寒暄.*斗嘴打趣.*沉默.*单方形容词.*contribution 填 none.*loss 填 none/u);
        assert.match(instruction,/不可替代.*买家预期反差.*uses_scene=true.*纯打趣.*uses_scene=false/u);
        assert.match(instruction,/优先记推进购买理由的证据.*实物递交.*感官反馈/u);
        assert.match(instruction,/essentials 写清关键操作、参照、换谁怎样验证或选择依据/u);
        assert.match(instruction,/口型或画面能唯一确认.*observation 和 essentials.*中性.*不预设是同一个人改口/u);
        for (const key of ['setup_anchor','turn_anchor','payoff_anchor'] as const) {
          const pattern = new RegExp(items.properties[key].pattern);
          assert.ok(pattern.test('W12') && pattern.test('F003'));
          assert.ok(!pattern.test('W12-W15') && !pattern.test('F003, W12'));
        }
        assert.match(instruction,/同条件.*惯用款.*proof.*质疑者.*亲试.*substantiate/u);
        assert.match(instruction,/decision.*deepen.*同立场重复自试.*none/u);
        const optional = structuredClone(gapNotes);
        optional.teaching_turns.push(drinkTurn);
        if (secondary) optional.teaching_turns[1].buyer_delta.loss='detail';
        return optional;
      }
      assert.match(instruction,/只在 uses_scene 为真且场景改变购买判断/u);
      assert.match(instruction,/faithful\/corrected\/restored.*merge\/compact\/separate.*corrected 也不能用 unsupported 或 irrelevant/u);
      assert.match(instruction,/仅 decision 为 dropped.*duplicate\/unsupported\/irrelevant\/budget_tradeoff\/secondary/u);
      assert.match(instruction,/事实只认同组原片帧拼图和转写原话.*corrected/u);
      assert.match(instruction,/稀疏帧.*接触部位或完整过程.*退回直接可见.*visible_action/u);
      assert.match(instruction,/本组中马旁白各摘.*最短连续短语.*evidence 和 evidence_ms.*勿凑引文/u);
      assert.deepEqual((input as {viewingNotes:typeof gapNotes}).viewingNotes.teaching_turns.map(t=>t.uses_scene),[true,false,false,false]);
      const plan = (input as {required_values:{ids:string[]}[]}).required_values;
      if (phase==='draft') {
        assert.ok(plan.flatMap(span=>span.ids).includes('T01'));
        if (secondary) assert.ok(plan.flatMap(span=>span.ids).includes('T02'));
        assert.match(instruction,/非核心补充项.*dropped \+ secondary/u);
        assert.deepEqual(Object.keys(plan[0]).sort(),['ids','sentence_ids','uses_scene']);
        const data = input as {candidate_windows:unknown[];viewingNotes:{teaching_turns:{window:number[]}[]}};
        const [start,end] = data.viewingNotes.teaching_turns[0].window;
        assert.deepEqual(data.candidate_windows[0],{candidate_id:'T01',window_seconds:end-start,min_words:Math.min(7,Math.max(4,Math.floor((end-start)*1.8)))});
        assert.match(instruction,/required_values.*合组或压缩保留/u);
        assert.match(instruction,/essentials 只供核实事实和边界.*limit.*同行短句/u);
        assert.match(instruction,/仅有拼图和转写时.*不据此认定语气、笑声或重拍/u);
        assert.match(instruction,/只改变聊天气氛.*same_meaning/u);
      }
      if (phase==='draft') return {exchange_read:{closing_quote:'ya',reading:'reframes',observation:'她回答 Ya。'},
        blueprint:scopedDraft,storyboard_shots:storyboardShots};
      assert.equal(plan,undefined);
      assert.match(instruction,/value_gaps.*拉齐起止.*corrected.*restored.*faithful/u);
      assert.doesNotMatch(instruction,/unmarked|required_values|retained/u);
      const review = schema as {propertyOrdering:string[];required:string[];properties:{teaching_checks:{
        minItems:number;maxItems:number;items:{properties:{group:{type:string}};required:string[]}}}};
      assert.deepEqual(review.propertyOrdering,review.required);
      assert.equal(review.propertyOrdering[0],'teaching_checks');
      assert.ok(review.propertyOrdering.indexOf('blueprint')>0);
      const checks = review.properties.teaching_checks;
      assert.deepEqual([checks.minItems,checks.maxItems],[2,2]);
      assert.equal(checks.items.properties.group.type,'INTEGER');
      assert.deepEqual(checks.items.required,['group','filming_decision','preserves_contrast','copy_check','mainline_fit']);
      const decisions = (schema as {properties:{value_decisions:{minItems:number;maxItems:number;items:{properties:{decision:{enum:string[]}}}}}}).properties.value_decisions;
      assert.deepEqual(decisions.items.properties.decision.enum,['faithful','corrected','restored','dropped']);
      assert.deepEqual([decisions.minItems,decisions.maxItems],[4,4]);
      const checked=input as {value_gaps:ReturnType<typeof valueGaps>;exchange_read:{payoff:{id:string;window:number[]}};
        source:{frames:{id:string;seconds:number}[]}; viewingNotes:{teaching_turns:{observation:string}[]};
        replay_context:ReturnType<typeof reviewReplayContext>};
      const cut = checked.replay_context.cuts[0];
      assert.equal(cut.narration_words,scopedDraft.groups[0].narration_ms.split(/\s+/u).length);
      assert.equal(cut.min_words,4);
      assert.doesNotMatch(JSON.stringify(checked.replay_context.cuts),/safe_max_words|needsPicturePlan/);
      assert.equal(checked.value_gaps[0].payoff_anchor,'W3');
      assert.ok(checked.value_gaps[0].quote.endsWith('Ya.'));
      assert.equal(checked.value_gaps[1].candidate_id,'T02');
      const [first,handoff] = checked.replay_context.turn_coverage;
      assert.deepEqual(first,{setup_anchor:'F001',turn_anchor:'W2',uses_scene:true,payoff_anchor:'W3',
        value_relation:'new',coverage:'partial',complete_groups:[],partial_groups:[1],reply_groups:[],missing_quote_groups:[]});
      assert.deepEqual(checked.exchange_read.payoff.window,[3,3.5]);
      // The handoff is independent evidence, even in the same setting.
      assert.equal(checked.source.frames.find(frame=>frame.id==='F004')?.seconds,3.8);
      const fact = checked.viewingNotes.teaching_turns[1];
      assert.ok(!('priority' in fact) && !('buyer_delta' in fact));
      assert.ok('before' in fact && fact.before===gapNotes.teaching_turns[1].buyer_delta.before);
      assert.ok('essentials' in fact);
      assert.deepEqual(fact.essentials,gapNotes.teaching_turns[1].buyer_delta.essentials);
      assert.ok('limit' in fact && fact.limit===gapNotes.teaching_turns[1].buyer_delta.limit);
      assert.ok(!('reading' in checked.exchange_read));
      assert.equal(checked.viewingNotes.teaching_turns[1].observation,gapNotes.teaching_turns[1].observation);
      assert.deepEqual(handoff,{setup_anchor:'F004',turn_anchor:'F004',uses_scene:false,payoff_anchor:'F004',
        value_relation:'substantiate',coverage:'missing',complete_groups:[],partial_groups:[],reply_groups:[],missing_quote_groups:[]});
      const changed=structuredClone(scopedDraft);
      changed.groups[0].replay_window=[0,3.5];
      return {teaching_checks,verdict:'revise',note:'补回原声回答',blueprint:changed,
        value_decisions:[...gapNotes.teaching_turns.map((turn,i)=>({
          candidate_id:'T0'+(i+1),decision:i===0?'faithful':'dropped',target_group:i===0?1:0,
          reason:i===0?'separate':secondary?'secondary':'unsupported',evidence:[i===0?changed.groups[0].narration_zh:turn.payoff_anchor],
          evidence_ms:i===0?[changed.groups[0].narration_ms]:[],
          explanation:'请确认手部操作。',
        })),{...drinkDecision,candidate_id:'T04'}],
        storyboard_checks:[{id:'R1',frame_ids:['F001'],verdict:'visible',replacement_ms:[]}]};
    },
  });
  logs.length = 0;
  console.info = (tag,line) => { if (tag === '[clipmentor-viewing]') logs.push(line); };
  const repairedGap = await reviewGap().finally(() => { console.info = info; });
  assert.deepEqual(events('value_coverage').map(e=>[e.phase,e.candidates[0].coverage]),
    [['draft','partial'],['final','complete']]);
  assert.equal(events('notes_result')[0].candidates[1].value_relation,'substantiate');
  assert.ok(!('buyer_delta' in events('notes_result')[0].candidates[0]));
  assert.deepEqual(repairedGap.blueprint.groups[0].replay_window,[0,3.5]);
  assert.deepEqual(repairedGap.storyboard?.shots,storyboardShots);
  assert.deepEqual(repairedGap.review.values?.map(v=>v.result),['accepted','disputed_loss','disputed_loss','accepted']);
  assert.ok(!('value_decisions' in repairedGap.blueprint));
  assert.equal(repairedGap.review.valueQuestions?.length,2);
  assert.deepEqual(events('value_coverage')[0].teaching_checks,teaching_checks);
  assert.ok(!JSON.stringify(repairedGap).includes('teaching_checks'));
  const optional = await reviewGap(true);
  assert.deepEqual(optional.review.values?.map(v=>[v.priority,v.result]),[['A','accepted'],['B','accepted'],['A','disputed_loss'],['A','accepted']]);
  const logged = events('value_coverage')[1].decisions;
  assert.equal(logged[1].result,'disputed_loss');
  assert.ok(!('evidence' in logged[1]) && !('explanation' in logged[1]));
  assert.ok(!('exchange_read' in repairedGap.blueprint));
  assert.ok(!('buyer_delta' in repairedGap.blueprint.groups[0]));
  assert.ok(!('value_relation' in repairedGap.blueprint.groups[0]));
  assert.deepEqual(locateExchangePayoff(viewingWords(speech),'ke? Ya.'),{id:'W3',text:'ke? Ya.',window:[1.7,3.5]});
  assert.equal(locateExchangePayoff(viewingWords(speech),'Tak tahu'),undefined);
  assert.equal(locateExchangePayoff([...viewingWords(speech),...viewingWords(speech)],'ya'),undefined);
  const signal = AbortSignal.timeout(20_000);
  await assert.rejects(prepareViewingMedia('',181,'',async()=>{throw Error('unexpected encode');},signal),/duration_limit/);
  const scratch=await mkdtemp(join(tmpdir(),'no-viewing-media-'));
  try {
    await assert.rejects(prepareViewingMedia('',180,scratch,async()=>new Uint8Array(),signal),/viewing_no_media/);
  } finally {await rm(scratch,{recursive:true,force:true});}
  await assert.rejects(generate({dossier,signal,brief:'',product:{name:'',category:''},
    request:async()=>assert.fail('must not send')}),/viewing_no_media/);
  await assert.rejects(readViewingNotes(dossier,async()=>({...notes,teaching_turns:[
    {...notes.teaching_turns[0],turn_anchor:'absent'},notes.teaching_turns[1]]})),/viewing_anchor_invalid/);
  const candidates = ['new','deepen','substantiate','repeat','new','deepen','new','repeat']
    .map(value_relation=>({...notes.teaching_turns[0],value_relation,
      buyer_delta:{...delta('能单手打开'),equivalent_to:value_relation==='repeat'?1:0}}));
  const read = (teaching_turns:unknown[]) => readViewingNotes(dossier,async()=>({closing_cta,format_hook:'',teaching_turns}));
  assert.equal((await read(candidates.slice(0,1))).teaching_turns.length,1);
  assert.deepEqual((await read(candidates)).teaching_turns.map(t=>t.value_relation),candidates.map(t=>t.value_relation));
  await assert.rejects(read([...candidates,candidates[0]]),/viewing_notes_invalid/);
  for (const invalid of [{value_relation:'other'},{value_relation:'repeat'},{buyer_delta:delta(' ')},
    {buyer_delta:delta('制造强烈共鸣')}]) {
    await assert.rejects(read([{...candidates[0],...invalid}]),/viewing_value_invalid/);
  }
  const graded = await read([candidates[0],...['distinction','detail','none'].map(loss=>({
    ...candidates[1],buyer_delta:{...delta('新增体验'),loss},
  }))]);
  assert.deepEqual(graded.teaching_turns.map(t=>t.priority),['A','A','B','C']);
  for (const invalid of [{essentials:['另一个功能']},{contribution:'outcome'},{equivalent_to:2},{equivalent_to:0}]) {
    const repeat = candidates[3];
    await assert.rejects(read([candidates[0],{...repeat,buyer_delta:{...repeat.buyer_delta,...invalid}}]),
      /viewing_equivalence_invalid/);
  }
  const restatement = {...candidates[3],buyer_delta:{...candidates[3].buyer_delta,contribution:'none',loss:'none'}};
  const repeated = await read([candidates[0],restatement]);
  assert.deepEqual(repeated.teaching_turns.map(t=>t.priority),['A','C']);
  const proof = (fact:string) => ({...candidates[2],observation:fact,
    buyer_delta:{...delta(fact),before:'能单手打开',contribution:'proof',loss:'verification'}});
  const baseline = proof('与惯用款同条件对照单手打开');
  const witness = proof('刚才质疑的人接手亲自打开');
  const retry = {...restatement,observation:'展示者自己换角度又打开一次'};
  const test = await read([candidates[0],baseline,witness,retry]);
  assert.deepEqual(test.teaching_turns.map(t=>[t.buyer_delta.contribution,t.value_relation,t.priority]),[
    ['attribute','new','A'],['proof','substantiate','A'],['proof','substantiate','A'],['none','repeat','C'],
  ]);
  await assert.rejects(read([candidates[0],{...witness,value_relation:'repeat',
    buyer_delta:{...witness.buyer_delta,equivalent_to:1}}]),/viewing_equivalence_invalid/);
  const mood = await read([{...candidates[0],uses_scene:false,buyer_delta:{...delta('聊天愉快'),contribution:'none'}}]);
  assert.equal(mood.teaching_turns[0].priority,'C');
  for (const invalid of [{essentials:[' ']},{essentials:[]},{essentials:['甲',' 甲']},
    {essentials:['甲','乙','丙','丁']},{essentials:[12]},{contribution:'wrong'},{limit:'  '},{loss:'vague'},{before:' '}]) {
    await assert.rejects(read([{...candidates[0],buyer_delta:{...delta('信息'),...invalid}}]),/viewing_value_invalid/);
  }
  const frameInWord = await readViewingNotes(listeningDossier,async()=>({closing_cta,format_hook:'',teaching_turns:[
    {...notes.teaching_turns[0],setup_anchor:'F001',turn_anchor:'F001',payoff_anchor:'F001'},
  ]}),[{id:'W1',text:'abc',window:[0.9,1.2]}]);
  assert.equal(frameInWord.teaching_turns[0].through_word,'W1');
  assert.equal(frameInWord.teaching_turns[0].payoff_anchor,'F001');
  assert.equal(frameInWord.teaching_turns[0].window[1],1.2);
  const sceneNotes = (format_hook:string, lights:unknown[]) => readViewingNotes(dossier, async () => ({
    closing_cta,format_hook, teaching_turns:lights.map((uses_scene,i) => ({...notes.teaching_turns[Math.min(i,1)],uses_scene})),
  }));
  // A later lit demonstration listed first cannot stand in for the actual opening.
  await assert.rejects(readViewingNotes(dossier, async () => ({
    closing_cta,format_hook:gapNotes.format_hook, teaching_turns:[
      {...notes.teaching_turns[1],uses_scene:true},notes.teaching_turns[0],
    ],
  })),/viewing_scene_invalid/);
  const unlit = await sceneNotes('  ',[false,false]);
  assert.equal(unlit.format_hook,'');
  assert.deepEqual(unlit.teaching_turns.map(turn => turn.uses_scene),[false,false]);
  for (const lights of [[true,false],[true,false,true]]) {
    const lit = await sceneNotes(gapNotes.format_hook,lights);
    assert.deepEqual(lit.teaching_turns.map(turn => turn.uses_scene),lights);
  }
  for (const [hook,lights] of [
    ['', [false,true]], [gapNotes.format_hook,[false,true]], [gapNotes.format_hook,[true,true,false,true]],
    ['', [undefined,false]], ['', ['false',false]],
  ] as const) {
    await assert.rejects(sceneNotes(hook,[...lights]),/viewing_scene_invalid/);
  }
  const longSentence={...dossier,sentences:[{id:'S01',window:[0,6] as [number,number],text:'Satu soalan.'}]};
  await assert.rejects(readViewingNotes(longSentence,async()=>({...notes,teaching_turns:[
    {...notes.teaching_turns[0],setup_anchor:'F002',turn_anchor:'S01',payoff_anchor:'F001'},notes.teaching_turns[1]]})),
  /viewing_anchor_invalid/);
  await assert.rejects(readViewingNotes(dossier,async()=>({...notes,format_hook:'制造强烈共鸣'})),/viewing_notes_invalid/);
  await assert.rejects(readViewingNotes(dossier,async()=>({...notes,format_hook:'One shot. Another shot.'})),/viewing_notes_invalid/);
  const rejectInvalid = () => assert.rejects(requireViewingNotes({...dossier,viewingMedia:media},
    async()=>({}),signal,undefined,false),/blueprint_viewing_inputs_unavailable/);
  await rejectInvalid();
  await assert.rejects(requireViewingNotes({...dossier,viewingMedia:media},async()=>({}),
    AbortSignal.abort(Error('cancel notes'))),/cancel notes/);
  await assert.rejects(readViewingNotes(dossier,async()=>({...notes,teaching_turns:[
    {...notes.teaching_turns[0],observation:'这么讲观众更想点进去看看。'},notes.teaching_turns[1]]})),/viewing_turn_invalid/);
  let deadline:AbortController;
  const run = async (url:boolean, rejected:string[], expected:string[][], expire=false) => {
    const requests:string[][]=[];
    globalThis.fetch = async (_url,init) => {
      const body=JSON.parse(String(init?.body));
      const parts=body.contents[0].parts;
      const mediaTypes=parts.slice(1).map((p:{fileData?:unknown; inlineData?:{mimeType:string}})=>p.fileData ? 'r2' : p.inlineData?.mimeType);
      requests.push(mediaTypes);
      if (expire && mediaTypes.includes('r2')) {
        deadline.abort();
        throw Error('viewing budget expired');
      }
      if (mediaTypes.some((type:string)=>rejected.includes(type))) return new Response('cannot read media',{status:415});
      const fields=body.generationConfig.responseSchema.properties;
      const data=JSON.parse(parts[0].text);
      if (fields.groups) return modelReply(_url,polishReply);
      if (!fields.format_hook) {
        assert.match(body.systemInstruction.parts[0].text,/只讲商品证据与拍法/u);
        assert.equal(data.viewingNotes.teaching_turns[0].window[1],5);
      }
      const output=fields.format_hook?notes:fields.storyboard_shots?{blueprint:draft,storyboard_shots:storyboardShots}:
        {...retained,storyboard_checks:[{id:'R1',frame_ids:['F001'],verdict:'visible',replacement_ms:[]}]};
      assert.equal(new Headers(init?.headers).get('accept'), 'text/event-stream');
      assert.equal(body.generationConfig.maxOutputTokens, fields.format_hook ? 4096 : 12288);
      if (!fields.value_decisions) return modelReply(_url,output);
      const value_decisions = draft.groups.map((group,i)=>({
        candidate_id:`T0${i+1}`,decision:'faithful',reason:'separate',target_group:i+1,
        evidence:[group.narration_zh],evidence_ms:[group.narration_ms],explanation:'核对原声与画面',
      }));
      return modelReply(_url,{...output,value_decisions});
    };
    const pending=generate({dossier:{...dossier,viewingMedia:{...media,videoUrl:url?'https://media.invalid/example':undefined}},product:{name:'Test',category:'fixture'},
      brief:'测试',signal,storyboardPlan});
    if (expire || rejected.includes('audio/mp3')) {
      await assert.rejects(pending,/blueprint_viewing_inputs_unavailable/);
      assert.deepEqual(requests,[...expected,...expected]);
      return;
    }
    const result=await pending;
    assert.deepEqual(result.storyboard?.shots,storyboardShots);
    assert.equal(result.viewingNotesDegraded,undefined);
    assert.deepEqual(requests,[...expected,[]]);
  };
  try {
    seedKeystore({ROOTIFY_GATEWAY_API_KEY:'media-routing-test'});
    type SentPart = {text?:string; inlineData?:{mimeType:string;data:string}; fileData?:{fileUri:string};
      videoMetadata?:{startOffset:string;endOffset:string}};
    const sentParts:SentPart[][]=[];
    const temperatures:number[]=[];
    let systemInstruction = '';
    globalThis.fetch=async (_url,init)=>{
      const body = JSON.parse(String(init?.body));
      temperatures.push(body.generationConfig.temperature);
      sentParts.push(body.contents[0].parts);
      systemInstruction = body.systemInstruction.parts[0].text;
      return modelReply(_url,{});
    };
    const scopedRequest=requestV2Structured([Buffer.from('frame')],signal,{...media,videoUrl:'https://media.invalid/example'});
    await scopedRequest('',{}, {},undefined,'notes');
    await scopedRequest('',{}, {},undefined,'draft');
    await scopedRequest('',{}, {},undefined,'review');
    assert.equal(sentParts[0].find(p=>p.fileData)?.videoMetadata,undefined);
    assert.deepEqual(sentParts[1].slice(1).map(p=>p.inlineData?.mimeType),['image/jpeg']);
    assert.ok(sentParts[1].every(p=>!p.fileData && !p.videoMetadata), 'draft uses source frames after successful R2 notes');
    assert.ok(sentParts[2].every(p=>!p.fileData && !p.videoMetadata));
    const reference = Buffer.from('recognition-only');
    const withProduct = requestV2Structured([Buffer.from('frame')],signal,media,reference);
    for (const phase of ['notes','draft','polish','review'] as const) {
      await withProduct('instruction',{}, {},undefined,phase);
      assert.equal(temperatures.at(-1),phase==='polish'?0.40:0.25);
      const parts=sentParts.at(-1)!;
      const matches=parts.filter(p=>p.inlineData?.data===reference.toString('base64'));
      const referenceAllowed=phase==='notes'||phase==='draft';
      assert.equal(matches.length,referenceAllowed?1:0);
      if (!referenceAllowed) assert.deepEqual(parts.filter(p=>p.inlineData).map(p=>p.inlineData!.data),
        [Buffer.from('frame').toString('base64')]);
      if (referenceAllowed) {
        assert.match(parts[0].text!,/非原片帧/u);
        assert.equal(parts[1],matches[0]);
        assert.match(systemInstruction,/不可用作原片卖点、原话、帧证据或口播承诺/u);
      }
    }
    for (const input of [{video:media.video},{audio:media.audio}]) {
      const request = requestV2Structured([],signal,input);
      await request('',{}, {},undefined,'notes');
      await request('',{}, {},undefined,'draft');
      assert.equal(sentParts.at(-1)?.length,1, 'no second upload of inline audio or video');
    }
    await verifyDraftBudget();
    await verifyModelStream();
    const attempts:string[]=[];
    globalThis.fetch=async (_url,init)=>{
      const parts=JSON.parse(String(init?.body)).contents[0].parts;
      attempts.push(parts.some((p:{fileData?:object})=>p.fileData) ? 'url' : 'frames');
      return attempts.length===2 ? new Response('upstream unavailable',{status:503})
        : modelReply(_url,{});
    };
    const originalInfo=console.info;
    const traceLines:string[]=[];
    const requestIds:string[]=[];
    const respond=globalThis.fetch;
    globalThis.fetch=async (url,init)=>{
      requestIds.push(new Headers(init?.headers).get('x-request-id')!);
      const response=await respond(url,init);
      response.headers.set('x-oneapi-request-id','api-trace-42');
      response.headers.set('x-request-id','media-routing-test');
      return response;
    };
    try {
      console.info=(_tag,line)=>traceLines.push(line);
      await withViewingTrace('trace-test',async ()=>{
        const rejectedUrl=requestV2Structured([],signal,{videoUrl:'https://media.invalid/example'});
        await rejectedUrl('',{}, {},undefined,'notes');
        assert.equal((await requestV2Draft(rejectedUrl,'',{}, {},signal)).generationRetries,1);
        await rejectInvalid();
      });
    } finally {console.info=originalInfo;}
    assert.deepEqual(attempts,['url','frames','frames']);
    const events=traceLines.map(line=>JSON.parse(line));
    assert.ok(events.every(e=>e.taskId==='trace-test' && e.runId===events[0].runId));
    assert.deepEqual(events.slice(0,3).map(e=>[e.stage,e.route,e.attempt,e.status]),[
      ['notes','r2',1,200],['draft','frames',1,503],['draft','frames',2,200]]);
    assert.deepEqual(events.slice(0,3).map(e=>e.requestId),requestIds);
    assert.equal(new Set(requestIds).size,3);
    assert.deepEqual(events[1].responseIds,{'x-oneapi-request-id':'api-trace-42'});
    assert.equal(events[3].outcome,'validation_rejected');
    assert.ok(traceLines.every(s=>!s.includes('media.invalid') && !s.includes('media-routing-test')));
    await run(true,[],[['r2'],[],[]]);
    await run(false,[],[['video/mp4'],[],[]]);
    await run(true,['r2','video/mp4'],[['r2'],['video/mp4'],['audio/mp3'],[],[]]);
    await run(true,['r2','video/mp4','audio/mp3'],[['r2'],['video/mp4'],['audio/mp3']]);
    AbortSignal.timeout = ms => ms === 210_000 ? (deadline=new AbortController()).signal : originalTimeout(ms);
    await run(true,[],[['r2']],true);
  } finally {
    AbortSignal.timeout = originalTimeout;
    globalThis.fetch=originalFetch;
    if (originalGatewayKey) seedKeystore({ROOTIFY_GATEWAY_API_KEY:originalGatewayKey});
  }
}
const retainedShot = {id:'R1', frame_ids:['F001'], verdict:'visible', replacement_ms:[]};
const correctedShot = {...retainedShot, verdict:'corrected', replacement_ms:['Gelas diangkat ke paras dada.']};
const storyboardReviewInput = {
  dossier, storyboardPlan, product:{name:'Test', category:'fixture'}, brief:'测试',
  signal:AbortSignal.timeout(5000),
};
const reviewStoryboard = (check: unknown, changes: Partial<typeof storyboardReviewInput> = {}) => {
  let requests = 0;
  return generateV2Blueprint({...storyboardReviewInput, ...changes, request:async (_instruction, input,_schema,_frames,phase) => {
    if(phase==='polish')return polishReply;
    if ('storyboard_shots' in (input as object)) {
      assert.ok(_instruction.includes(`replacement_ms 建议不超过 140 字符，硬上限 ${storyboardShotMaxLength} 字符（含空格）`));
    }
    assert.ok(++requests <= 2, 'a correction must fit in the same visual review');
    return 'storyboard_shots' in (input as object)
      ? {...retained, storyboard_checks:[check]} : {blueprint:draft, storyboard_shots:storyboardShots};
  }});
};
assert.deepEqual((await reviewStoryboard(correctedShot)).storyboard?.shots,
  [{...storyboardShots[0], shot_ms:correctedShot.replacement_ms[0]}]);
{
  const mixed = {...storyboardShots[0],shot_ms:'Dia mengangkat gelas 白色.'};
  await assert.rejects(generateV2Blueprint({...storyboardReviewInput,
    request:async()=>({blueprint:draft,storyboard_shots:[mixed]})}),/blueprint_storyboard_shot_invalid:R1:shot_ms_contains_han/);
  await assert.rejects(reviewStoryboard({...correctedShot,replacement_ms:[mixed.shot_ms]}),
    /blueprint_storyboard_review_unverified:R1:shot_ms_contains_han/);
  assert.throws(()=>applyStoryboardReview({rows:storyboardPlan,shots:[mixed]},[{...retainedShot,verdict:'visible'}]),
    /blueprint_storyboard_review_unverified:R1:shot_ms_contains_han/);
  const malay = 'Dia mengangkat botol Dr.Lan (250 ml), kemudian menunjukkan 2 kotak.';
  assert.equal((await reviewStoryboard({...correctedShot,replacement_ms:[malay]})).storyboard?.shots[0].shot_ms,malay);
}
for (const check of [
  {...retainedShot, frame_ids:['F002']},
  {...correctedShot, frame_ids:['F002']},
  {...correctedShot, verdict:'unsupported'},
  {...correctedShot, replacement_ms:[]},
  {...correctedShot, replacement_ms:['a'.repeat(storyboardShotMaxLength+1)]},
  {...correctedShot, replacement_ms:[storyboardShots[0].shot_ms]},
  {...correctedShot, replacement_ms:['Produk ini dijamin menghilangkan kesan.']},
  {...retainedShot, replacement_ms:['Gelas diangkat ke paras dada.']},
]) await assert.rejects(reviewStoryboard(check), /blueprint_storyboard_review_unverified:R1/);

{
  const ledger = {stage:'blueprint',repairs:0,feedbackUsed:false,effects:{},attempts:{model:0},
    input:{humanBlueprintReview:true,budget:{model:1,preview_review:1}}} as unknown as ProductionTask;
  const noop = async () => {};
  const stage = createProductionStageEffects(ledger,{check:()=>{},checkPause:noop,published:noop,save:noop});
  const wrongFrame = {...retainedShot,frame_ids:['F099']};
  await assert.rejects(stage.effect('model','test',()=>reviewStoryboard(wrongFrame)), StoryboardReviewError);
  assert.deepEqual(Object.values(ledger.effects)[0].storyboardReviewFailures,[{
    row:'R1',reason:'frame_ids',expected_frame_ids:['F001'],shot_ms:storyboardShots[0].shot_ms,checks:[wrongFrame],
  }]);
}

let checkedFinalPicture = false;
await assert.rejects(generateV2Blueprint({...storyboardReviewInput,
  request:async (_instruction, input) => 'storyboard_shots' in (input as object)
    ? {...retained, storyboard_checks:[correctedShot],
      visual_checks:[{id:'partner',picture_stage:'start',answer:'yes',observation:'Fixture.'}]}
    : {blueprint:draft, storyboard_shots:storyboardShots},
  visualReview:async () => ({images:[],planDigest:'fixture',stages:[{id:'partner',pictureStage:'start',question:'Fixture?'}],
    accepts:async candidate => {
      checkedFinalPicture = true;
      assert.equal(candidate.storyboard?.shots[0].shot_ms,correctedShot.replacement_ms[0]);
      return false;
    }}),
}), /blueprint_storyboard_visual_plan_changed/);
assert(checkedFinalPicture, 'an approved picture digest cannot be transferred to a changed storyboard');
const secondFrame = {...dossier.frames[1], sample:{pts:150, seconds:5, sha256:'b'.repeat(64)}};
const twoFramePlan = [{...storyboardPlan[0], frames:[...storyboardPlan[0].frames, secondFrame]}];
const mergedIds = {...storyboardShots[0], frame_ids:['F001,F002']};
for (const fromReviewer of [false, true]) {
  await assert.rejects(generateV2Blueprint({...storyboardReviewInput, storyboardPlan:twoFramePlan,
    request:async (_instruction, input) => 'storyboard_shots' in (input as object)
      ? {...retained, storyboard_checks:[{...retainedShot, frame_ids:mergedIds.frame_ids}]}
      : {blueprint:draft, storyboard_shots:[fromReviewer ? {...mergedIds, frame_ids:['F001','F002']} : mergedIds]},
  }), fromReviewer ? /blueprint_storyboard_review_unverified:R1/ : /blueprint_storyboard_shot_invalid:R1/);
}
const audit: unknown[] = [];
let call = 0;
const result = await generateV2Blueprint({dossier, product:{name:'Test',category:'fixture'}, brief:'测试',
  signal: new AbortController().signal, request: async(_instruction, input) => {
    if ('groups' in (input as object)) {
      const invalid=structuredClone(unchanged);
      invalid.groups[1].narration_ms=bad.groups[1].narration_ms;
      return invalid;
    }
    audit.push(input);
    call++;
    if (call === 1) throw new V2TransportError('timeout','fixture deadline');
    if (call === 2) return bad;
    assert.ok((input as {首稿代码校验问题:string[]}).首稿代码校验问题[0].includes('未经证实'));
    return {teaching_checks,verdict:'revise',note:'归因已核对。',blueprint:draft};
  }});
assert.equal(call,3);
assert.equal(result.generationRetries,1);
assert.equal(result.review.status,'revised');
assert.deepEqual(result.blueprint.groups[1].replay_window,[4,dossier.transcription.duration_seconds]);
assert.ok(result.blueprint.groups[0].replay_window[1] < result.blueprint.groups[1].replay_window[0]);
assert.equal(audit[0],audit[1]);
for (const failure of [new V2TransportError('http_5xx','503'), new V2PayloadError('bad shape')]) {
  let requests = 0;
  await assert.rejects(generateV2Blueprint({dossier, product:{name:'Test',category:'fixture'}, brief:'测试',
    signal:new AbortController().signal, request:async()=>{requests++;throw failure;}}), error=>error===failure);
  assert.equal(requests,failure instanceof V2TransportError ? 2 : 1);
}
// Transient 5xx during storyboard review retries once in budget without discarding the completed draft.
{
  let draftCalls = 0;
  let reviewCalls = 0;
  const recovered = await generateV2Blueprint({...storyboardReviewInput,
    request:async (_instruction, _input, _schema, _frames, phase) => {
      if (phase === 'draft') { draftCalls++; return {blueprint:draft, storyboard_shots:storyboardShots}; }
      if(phase==='polish')return polishReply;
      reviewCalls++;
      if (reviewCalls === 1) throw new V2TransportError('http_5xx', 'Blueprint review HTTP 503');
      return {...retained, storyboard_checks:[retainedShot]};
    },
  });
  assert.equal(draftCalls, 1);
  assert.equal(reviewCalls, 2);
  assert.equal(recovered.review.status, 'retained');
  let payloadReviewCalls = 0;
  await assert.rejects(generateV2Blueprint({...storyboardReviewInput,
    request:async (_instruction, _input, _schema, _frames, phase) => {
      if (phase === 'draft') return {blueprint:draft, storyboard_shots:storyboardShots};
      if (phase==='polish') return polishReply;
      payloadReviewCalls++;
      throw new V2PayloadError('blueprint_response_incomplete');
    },
  }), /blueprint_response_incomplete/);
  assert.equal(payloadReviewCalls, 1);
}
const amended = structuredClone(draft);
amended.groups[0].narration_ms = 'Dia angkat gelas supaya pembeli terus nampak apa yang sedang diuji.';
const revised = await generateV2Blueprint({dossier, product:{name:'Test',category:'fixture'}, brief:'测试',
  signal:new AbortController().signal, revision:{current:draft,feedback:'保留第一组',locked:[0]},
  request:async(_prompt,input)=>'首稿代码校验问题' in (input as object)
    ?{teaching_checks,verdict:'retain', note:'原稿可读。', blueprint:amended}:amended});
assert.equal(revised.blueprint.groups[0].narration_ms,draft.groups[0].narration_ms);

const source = {id:'source', kind:'video' as const, name:'Fixture', src:'/media/uploads/source.mp4', durationInFrames:210,
  sourceContentHash:dossier.transcription.source_hash};
const project = {...projectDoc(), assets:[source]};
const task = {taskId:'fixture',input:{brief:'测试', product:{name:'Test',category:'fixture'}}} as ProductionTask;
{
  const seconds = reviewedReplayEnd('原片回放从 0–1.1 秒延长至 0–1.8 秒。补入 1.1–1.6 秒的回答。')!;
  assert.equal(seconds, 1.8);
  assert.equal(reviewedReplayEnd('回放窗 0–1 秒，延到 1.8 秒。'),1.8);
  assert.equal(reviewedReplayEnd('00:00–01:02.5'),62.5);
  assert.equal(reviewedReplayEnd('终点设为 5.25 秒'),5.25);
  assert.equal(reviewedReplayEnd('回放 3 秒的动作'),undefined);
  assert.equal(reviewedReplayEnd('1.2–2.8 秒出现道具。'), undefined);
  const words = [{text:'Tengok',start_seconds:0.4,end_seconds:1.2},
    {text:'sini',start_seconds:1.2,end_seconds:1.6}, {text:'nanti',start_seconds:1.6,end_seconds:2.1}];
  const first = {id:'S01',text:'Tengok sini nanti',window:[0.4,2.1] as [number,number]};
  const timed = {...dossier, sentences:[first,dossier.sentences[1]],
    transcription:{...dossier.transcription,words:[...words,dossier.transcription.words[1]]}};
  assert.equal(sentenceThrough(first,0.5,words),undefined);
  const sample = storyboardPlan[0].frames[0].sample;
  const document = {source_sha256:source.sourceContentHash,rows:[{source_range_seconds:storyboardPlan[0].range,
    source_frames:[30],source_samples:[sample],shot_ms:storyboardShots[0].shot_ms,
    information_ms:'',claim_evidence_ids:[],visible_evidence_ids:[]}]};
  const reviewed = matchReviewedStoryboard(source.sourceContentHash,storyboardPlan,document)!;
  assert.deepEqual(reviewed.shots,storyboardShots);
  assert.equal(matchReviewedStoryboard('different',storyboardPlan,document),undefined);
  const changedFrame = {...document.rows[0],source_samples:[{...sample,sha256:'b'.repeat(64)}]};
  assert.equal(matchReviewedStoryboard(source.sourceContentHash,storyboardPlan,{...document,rows:[changedFrame]}),undefined);
  const revision = {feedback:'延至 1.8 秒',current:draft,locked:[1],replayEnds:[{group:0,seconds}]};
  const clipped = await generateV2Blueprint({...storyboardReviewInput,dossier:timed,storyboardPlan:undefined,
    reviewedStoryboard:reviewed,revision,request:async (_prompt,input,schema,_pictures,phase)=>{
      if(phase==='polish')return unchanged;
      const properties = (schema as {properties:object}).properties;
      assert(!('storyboard_frames' in (input as object)));
      assert(!('storyboard_checks' in properties || 'storyboard_shots' in properties));
      return phase==='draft'?draft:retained;
    }});
  assert.deepEqual(clipped.blueprint.groups[0].replay_window,[0,seconds]);
  const adapted = await adaptV2Blueprint({doc:project,task,source,dossier:timed,result:{blueprint:clipped.blueprint}});
  const quote = adapted.clipMentorAnalysis!.evidence.find(e => e.evidence_id==='U01-S01')!;
  assert.equal(quote.text,'Tengok sini');
  assert.deepEqual(quote.source_range_seconds,[0.4,1.6]);
  assert.equal(timed.sentences[0].text,'Tengok sini nanti');
}
const mapped = await adaptV2Blueprint({doc:project,task,source:project.assets[0],dossier,result});
{
  const framesOf = (doc:ProjectDoc) => doc.clipMentorAnalysis!.blueprint.map(unit =>
    (unit as typeof unit & {v2:{windowFrames?:WindowFrameRef[]; teachingFrames?:WindowFrameRef[]}}).v2);
  const frame = (id:string, seconds:number) => ({id, seconds, frame:Math.round(seconds*30)});
  const extra = frame('F004',0);
  const frames = [...dossier.frames, frame('F005',2), frame('F006',4), extra, dossier.frames[2],
    frame('F007',result.blueprint.groups[1].replay_window[1])];
  const named = structuredClone(result.blueprint);
  named.groups[0].visual_emphasis.detail = '对照 F004 和 F006。';
  const pooled = await adaptV2Blueprint({doc:project,task,source,dossier:{...dossier,frames},result:{blueprint:named}});
  const [first,second] = framesOf(pooled);
  assert.deepEqual(first.windowFrames,[{id:'F004',seconds:0},{id:'F001',seconds:1}]);
  assert.deepEqual(second.windowFrames,[{id:'F006',seconds:4},{id:'F002',seconds:5},{id:'F003',seconds:6}]);
  assert.deepEqual(first.teachingFrames,[{id:'F001',seconds:1},{id:'F004',seconds:0}]);
  assert.deepEqual(second.teachingFrames,[{id:'F002',seconds:5}]);
  const current = await readV2Blueprint(pooled);
  assert.equal(current.mainline_zh,named.mainline_zh);
  assert(!Object.hasOwn(pooled.clipMentorAnalysis!.blueprint[1],'v2MainlineZh'));
  assert.deepEqual(current.groups.map(g=>g.mainline_role),named.groups.map(g=>g.mainline_role));
  const oldCopy = structuredClone(named);
  delete oldCopy.mainline_zh;
  for (const g of oldCopy.groups) delete g.mainline_role;
  const oldDoc = await adaptV2Blueprint({doc:project,task,source,dossier,result:{blueprint:oldCopy}});
  const oldRead = await readV2Blueprint(oldDoc);
  assert.equal(oldRead.mainline_zh,undefined);
  assert(oldRead.groups.every(g=>g.mainline_role===undefined));
  assert(current.groups.every(group => !Object.hasOwn(group,'windowFrames')));
  const legacy = structuredClone(pooled);
  for(const unit of framesOf(legacy))delete unit.windowFrames;
  assert.deepEqual(await readV2Blueprint(legacy),current);
  assert((await bindV2CopyReceipt({doc:legacy,taskId:'fixture',now:0,review:'revised'})).gate.allowed);
  for(const preserveDelivery of [true,undefined] as const){
    const revision = {feedback:'只改第二组',current,locked:[0],preserveDelivery};
    const changed = structuredClone(result.blueprint);
    changed.mainline_zh = '改成单独展示杯子外形的拍法。';
    changed.groups[0].mainline_role = '尝试改写锁定组内容';
    changed.groups[1].mainline_role = '对照杯口核实水迹';
    const revised = await adaptV2Blueprint({doc:pooled,task,source,dossier,result:{blueprint:changed},revision});
    const roundTrip = await readV2Blueprint(revised);
    assert.equal(roundTrip.mainline_zh,current.mainline_zh);
    assert.equal(roundTrip.groups[0].mainline_role,current.groups[0].mainline_role);
    assert.equal(roundTrip.groups[1].mainline_role,changed.groups[1].mainline_role);
    const [locked,updated] = framesOf(revised);
    assert.deepEqual(locked.windowFrames,first.windowFrames);
    assert.notEqual(locked.windowFrames,first.windowFrames);
    assert.deepEqual(updated.windowFrames,[{id:'F002',seconds:5},{id:'F003',seconds:6}]);
  }
}
const bound = await bindV2CopyReceipt({doc:mapped,taskId:'fixture',now:0,review:'revised'});
assert.equal(bound.gate.allowed,true);
{
  const ledger = {stage:'blueprint',repairs:0,effects:{},attempts:{model:0},
    input:{humanBlueprintReview:true,budget:{model:1,preview_review:1}}} as unknown as ProductionTask;
  const noop=async()=>{};
  const stage=createProductionStageEffects(ledger,{check:()=>{},checkPause:noop,published:noop,save:noop});
  await assert.rejects(stage.effect('model','blueprint-v2',()=>generateV2Blueprint({...storyboardReviewInput,
    signal:new AbortController().signal,policy:{allowRetry:false},request:async (_i,_p,_s,_f,phase)=>{
      if(phase==='draft')return {blueprint:draft,storyboard_shots:storyboardShots};
      throw new V2TransportError('http_5xx','Blueprint review HTTP 503');
    }})),/Blueprint review HTTP 503/);
  const stopped=Object.values(ledger.effects)[0];
  assert.equal(stopped.status,'failed');
  assert.equal(stopped.result,undefined);
  assert.equal(stopped.unreviewedDraft?.groups[0].narration_ms,draft.groups[0].narration_ms);
  const rejected = await generateV2Blueprint({...storyboardReviewInput, signal:new AbortController().signal,
    request:async (_i,_p,_s,_f,phase)=>phase==='draft'?{blueprint:draft,storyboard_shots:storyboardShots}
      :{teaching_checks,verdict:'revise',note:'需修订',blueprint:bad,storyboard_checks:[retainedShot]}});
  const interrupted = await generateV2Blueprint({...storyboardReviewInput,storyboardPlan:undefined,
    signal:new AbortController().signal,request:async (_i,_p,_s,_f,phase)=>{
      if(phase==='draft')return draft;
      throw new V2TransportError('timeout','review timed out');
    }});
  for(const [generated,issue,verdict] of [[rejected,'revision_rejected','needs_revision'],
    [interrupted,'transport','insufficient_evidence']] as const){
    assert.equal(generated.review.status,'unavailable');
    assert.equal(generated.review.issue,issue);
    assert.equal(generated.blueprint.groups[1].narration_ms,draft.groups[1].narration_ms);
    const held=await bindV2CopyReceipt({doc:mapped,taskId:'fixture',now:0,review:generated.review.status,issue});
    assert.equal(held.gate.allowed,false);
    assert.equal(held.gate.code,'copy_review_incomplete');
    const review=held.doc.clipMentorAnalysis.production_copy_review;
    assert.equal(review.verdict,verdict);
    assert.ok(review.units.every(unit=>unit.verdict===verdict));
    review.verdict='pass';
    for(const unit of review.units)unit.verdict='pass';
    assert.equal((await checkCopyProduction(held.doc,'clipmentor')).code,'copy_review_incomplete');
  }
  const panelTask={...task,input:{...task.input,humanBlueprintReview:true,blueprintGeneration:undefined}};
  await assert.rejects(assertProductionEditAudio(panelTask,bound.doc),/audio|narration|配音/i);
}
const editContext = (doc:ProjectDoc) => ({getDoc:()=>doc}) as AgentContext;
const stageText = (doc:ProjectDoc,text:string) =>
  assertHandoffCopy('edit_item',{adds:[{type:'text',props:{text,placement:'top_strip'}}]},editContext(doc));
assert.doesNotThrow(()=>stageText(bound.doc,'Video asal'));
assert.doesNotThrow(()=>stageText(bound.doc,'Lihat semula'));
const customCues=structuredClone(bound.doc);
for(const unit of customCues.clipMentorAnalysis!.blueprint){
  const plan=unit.internal_review as {picture:{viewer_stage_cues?:unknown}};
  plan.picture.viewer_stage_cues={original:{text:'Rakaman rujukan'},revisit:[]};
}
assert.doesNotThrow(()=>stageText(customCues,'Rakaman rujukan'));
assert.throws(()=>stageText(customCues,'Lihat semula'),/handoff_caption_text_not_frozen/);
const packet = await copyTeachingPacketFromDoc(bound.doc);
assert.equal(packet.units.length,2);
assert.deepEqual(packet.units[0].lines[0].labels,draft.groups[0].callout_labels);
const firstPhases=packet.units[0].picture_plan!.execution_plan!.content.phases as Array<{picture:string}>;
assert.match(firstPhases[1].picture,/^closeup_focus/);
assert.deepEqual(packet.units[1].picture_plan?.original_source_ranges,[[4,dossier.transcription.duration_seconds]]);
const preparation = await createProductionPreparation(bound.doc);
assert.equal(preparation.reviewed.subject.digest,bound.digest);
for (const unit of preparation.reviewed.packet.units) {
  assert.deepEqual(unit.picture_plan?.execution_plan?.content.viewer_stage_cues,{
    layout:{placement:'top_strip',variant:'badge'},
    original:{text:'Video asal',zh:'原片',enter:'start',exit:'end'},
    revisit:[{line_ids:unit.lines.map(line=>line.line_id),text:'Lihat semula',zh:'回看',enter:'start',exit:'end'}],
  });
}
{
  const withSavedCues = structuredClone(mapped);
  const unit = withSavedCues.clipMentorAnalysis!.blueprint[0];
  const {picture} = unit.internal_review as {picture: Record<string, unknown>};
  const savedCues = {
    layout:{placement:'top_strip',height_fraction:.03,original:{color:'#334455',text_color:'#FFFFFF'}},
    original:{text:'Rakaman asal',zh:'原始画面',enter:'start',exit:'end'},
    revisit:[{line_ids:[packet.units[0].lines[0].line_id],text:'Ulang tayang',zh:'再看一遍',enter:'start',exit:'end'}],
  };
  picture.viewer_stage_cues = savedCues;
  const approved = await bindV2CopyReceipt({doc:withSavedCues,taskId:'fixture',now:0,review:'retained'});
  const prepared = await createProductionPreparation(approved.doc);
  assert.equal(prepared.reviewed.subject.digest,approved.digest);
  assert.deepEqual(prepared.reviewed.packet.units[0].picture_plan?.execution_plan?.content.viewer_stage_cues,savedCues);
  assert.deepEqual(prepared.reviewed.packet.units[1].picture_plan?.execution_plan?.content.viewer_stage_cues,
    preparation.reviewed.packet.units[1].picture_plan?.execution_plan?.content.viewer_stage_cues);
}
const unsafeBookends = structuredClone(draft);
unsafeBookends.opening.hook = {ms:'Dijamin.',zh:'保证有效。'};
unsafeBookends.endings.existing_partner = {ms:'Membuang toksin.',zh:'排出毒素。'};
unsafeBookends.endings.new_contact = {ms:'Terus buktikan.',zh:'直接证明。'};
const checks = await generateV2Blueprint({dossier, product:task.input.product, brief:task.input.brief,
  signal:AbortSignal.timeout(5000), request:async (_prompt, input) => {
    if (!('首稿代码校验问题' in (input as object))) return unsafeBookends;
    const issues = (input as {首稿代码校验问题:string[]}).首稿代码校验问题;
    for (const field of ['opening','existing_partner','new_contact']) assert(issues.some(issue => issue.startsWith(field)));
    assert(!issues.some(issue => issue.includes('7–45')));
    return {teaching_checks,verdict:'revise', note:'仅修正片头和片尾。', blueprint:draft};
  }});
assert.equal(checks.review.status,'revised');

const reportVoice = structuredClone(draft);
reportVoice.opening.hook = {ms:'Jom bedah rentak dia.',zh:'我们一起拆解原作者的表达节奏。'};
reportVoice.groups[1].narration_zh = '现在我们一起拆解她的表达节奏。';
const peerVoice = await generateV2Blueprint({dossier,product:task.input.product,brief:task.input.brief,
  signal:AbortSignal.timeout(5000),request:async(instruction,input)=>{
    if ('groups' in (input as object)) {
      const uncorrected=structuredClone(unchanged);
      uncorrected.groups[1].narration_zh=reportVoice.groups[1].narration_zh;
      return uncorrected;
    }
    assert.match(instruction,/稀疏帧.*接触部位或完整过程.*试用.*退回直接可见.*visible_action/u);
    assert.match(instruction,/visible_action 只写 frame_id 单张绑定帧.*不串写跨帧动作链/u);
    assert.doesNotMatch(instruction,/14–34|直接动作提示.*一句|体验、价差、实物结构或使用场景|外化无形体验|用画面反差、动作结果/u);
    assert.match(instruction,/只讲商品证据与拍法/u);
    if(!('首稿代码校验问题' in (input as object))) {
      assert.match(instruction,/mainline_zh.*mainline_role.*抓大放小.*2–3组.*相邻 A.*第4组.*第5组/u);
      assert.match(instruction,/句式随拍法自然变化.*流水账.*空洞效果标签.*旁白与片尾禁用破折号.*断句/u);
      assert.match(instruction,/大马口语.*垫高预期.*一下就立住了.*biar satu pihak/u);
      assert.match(instruction,/design_why_zh.*审稿卡片标题.*stage.*8–14 字.*本片的特色做法.*具体拍法.*不复述口播.*泛空标签.*套壳长句/u);
      assert.match(instruction,/刚看完原片.*别按时间轴复述.*buyer_delta.*前后变化.*换人上手.*具体顾虑.*地道大马同行口语/u);
      assert.match(instruction,/同行少学什么.*本组卖点.*达人学哪个具体拍法.*粉丝看什么做判断.*短窗.*长窗.*visual_emphasis\.detail.*同窗.*2–3.*Fxxx/);
      assert.doesNotMatch(instruction,/每秒2词|safe_max_words|needsPicturePlan|不超窗|60 词/);
      assert.match(instruction,/不把回话或夸奖归给画面焦点人物/u);
      assert.match(instruction,/选 action_steps 连续动态回看/u);
      assert.match(instruction,/按 frames 的秒数核算.*6 秒/u);
      assert.match(instruction,/没有可核实的原声时.*语调/u);
      assert.match(instruction,/静态实物或局部差异用定格、closeup_focus/u);
      assert.match(instruction,/仅当亮灯转折记下了重拍.*中马旁白各用半句指出哪一拍切了什么/u);
      assert.match(instruction,/卖点的新增理解.*主观体验.*保留判断变化的收句/u);
      assert.match(instruction,/讲回应或改口就选当事人/u);
      assert.match(instruction,/开场 hook 双语各用一句短句/);
      assert.match(instruction,/画中画、贴图、截图/u);
      assert.match(instruction,/消费者口碑、评价反馈、资质或检测认证图/u);
      assert.match(instruction,/核对图出现时原作者在说什么、做什么/u);
      assert.match(instruction,/装饰性或脱节的图直接跳过/u);
      assert.match(instruction,/禁止把图当成真实性、普遍效果或因果的实证/u);
      const {examples} = input as {examples:{avoid:string;zh:string;ms:string}[]};
      assert.equal(examples.length,6);
      assert.doesNotMatch(JSON.stringify(examples),/才不突兀|tak rasa mengejut|—|terus terasa bezanya/u);
      assert.ok(examples.some(e=>e.zh.includes('小风扇') && e.ms.includes('kawan sebelah') && e.ms.includes('kuatkan suara')));
      examples.forEach(({ms},i)=>{
        const count=ms.split(/\s+/u).length;
        assert.ok(i<3 ? count>=16 && count<=19 : count>=21 && count<=26);
      });
      assert.ok(examples.some(e=>e.zh.includes('单手') && e.ms.includes('sebelah tangan')));
      return reportVoice;
    }
    assert.doesNotMatch(instruction,/value_decisions/u);
    assert.match(instruction,/mainline_fit.*删掉这一组.*断在哪一环.*并入相邻组或舍弃/u);
    assert.match(instruction,/teaching_checks.*filming_decision.*报幕.*preserves_contrast.*before.*essentials.*copy_check.*单帧画面位置、持物和事实边界偏差.*材质.*blueprint.*revise/u);
    assert.doesNotMatch(instruction,/句式随拍法自然变化|垫高预期|一下就立住了/u);
    assert.match(instruction,/终审.*保留自然大马口语.*达人下一条少学.*同组原帧原话.*删丢关键拍法或前后对照.*事实偏差.*残留空话.*不因口播长于原片窗而削词/u);
    assert.doesNotMatch(instruction,/每秒2词|safe_max_words|needsPicturePlan|60 词/);
    assert.match(instruction,/双语原意偏差.*明显直译腔.*字词重复.*泛评.*无据人群外推.*局部修正.*保留原句式角度.*灭灯组/u);
    assert.match(instruction,/action_steps.*定格.*连播 起点–终点 秒.*连播 F起–F止.*回放窗内且≤6秒/u);
    assert.match(instruction,/callout_labels.*2–5.*36字符.*已合规.*保持不动/u);
    assert.doesNotMatch(instruction,/开场 hook 双语|画中画、贴图、截图|unmarked|required_values|retained/u);
    const {首稿代码校验问题:issues}=input as {首稿代码校验问题:string[]};
    assert(issues.some(issue=>issue.startsWith('opening:')&&issue.includes('元分析')));
    assert(issues.some(issue=>issue.startsWith('第 2 组')&&issue.includes('元分析')));
    return {teaching_checks,verdict:'revise',note:'改成指着画面讲。',blueprint:draft};
  }});
assert.equal(peerVoice.review.status,'revised');
assert.deepEqual(peerVoice.blueprint.opening.hook,{
  ms:'Sama-sama rakam video fixture, kenapa video ni lebih buat orang berhenti skrol dan rasa nak beli?',
  zh:'同样都是拍fixture，为什么这支视频更能让人停下来看，还愿意下单？',
});
const localOpening = v2OpeningQuestion({name:'桌面支架',category:'aksesori meja'});
assert.match(localOpening.ms,/^Sama-sama rakam video aksesori meja,/u);
assert.match(localOpening.zh,/^同样都是拍aksesori meja，/u);
const openingProduct={name:'An excessively long listing title',category:'待核实'};
{
  const hook = {ms:'Sama-sama rakam gelas, kenapa video ni buat orang berhenti skrol dan nak beli?',
    zh:'同样拍杯子，为什么这条视频让人停下来看、想下单？'};
  const performance = {views:'5.77m',units:'8.59k',revenue:'RM115.91k'};
  const generate = async (opening:typeof hook,metrics:V2SourceDossier['metrics']=null) => {
    const sources = new Map<string,Record<string,unknown>>();
    const result = await generateV2Blueprint({dossier:{...dossier,metrics},product:openingProduct,brief:'',
      signal:AbortSignal.timeout(5000),request:async (_prompt,input,_schema,_frames,phase)=>{
        if (phase==='polish') return unchanged;
        sources.set(phase,structuredClone((input as {source:Record<string,unknown>}).source));
        if (phase==='draft') return {...draft,opening:{hook:opening}};
        return {teaching_checks,verdict:'revise',note:'核对片头',blueprint:(input as {blueprint:V2Blueprint}).blueprint};
      }});
    for (const phase of ['draft','review']) {
      const source = sources.get(phase);
      assert.ok(source,phase);
      assert.equal('metrics' in source,false,phase);
      assert.equal(source.has_opening_metrics,Boolean(metrics),phase);
      const payload = JSON.stringify(source);
      for (const raw of Object.values(metrics ?? {})) {
        if (typeof raw === 'string') assert(!payload.includes(raw),phase);
      }
    }
    assert.equal(result.review.status,'revised');
    return result.blueprint.opening.hook;
  };
  assert.deepEqual(await generate(hook,performance),v2OpeningQuestion(openingProduct,performance,hook));
  assert.deepEqual(await generate(hook),hook);
  assert.deepEqual(await generate(draft.opening.hook),v2OpeningQuestion(openingProduct,null));
  assert.deepEqual(await generate({...hook,ms:hook.ms.replace('gelas',openingProduct.name)}),v2OpeningQuestion(openingProduct,null));
  assert.deepEqual(await generate({...hook,zh:'同样拍杯子，为什么这条视频卖了999单？'}),v2OpeningQuestion(openingProduct,null));
  const metrics = {views:'1.2m',revenue:'RM56,700'};
  const scored = {
    ms:'Sama-sama rakam gelas, kenapa video ni boleh capai 1.2 juta tontonan dan hasil jualan 56,700 Ringgit?',
    zh:'同样拍杯子，为什么这条视频能拿到 1,200,000 次播放，做到 56,700 林吉特的销售额？',
  };
  assert.deepEqual(await generate(hook,metrics),scored);
  assert.deepEqual(await generate(scored,metrics),scored);
  const reviewOpening = (ms:string) => generateV2Blueprint({dossier:{...dossier,metrics},product:openingProduct,brief:'',
    signal:AbortSignal.timeout(5000),request:async (_prompt,input,_schema,_frames,phase)=>{
      if (phase==='draft') return {...draft,opening:{hook}};
      if (phase==='polish') return unchanged;
      const {blueprint} = input as {blueprint:V2Blueprint};
      assert.deepEqual(blueprint.opening.hook,scored);
      return {teaching_checks,verdict:'revise',note:'核对片头',blueprint:{...blueprint,opening:{hook:{...scored,ms}}}};
    }});
  const lower = await reviewOpening(scored.ms.replace('Ringgit','ringgit'));
  assert.equal(lower.review.status,'revised');
  assert.deepEqual(lower.blueprint.opening.hook,scored);
  for (const altered of [scored.ms.replace('56,700','56,800'),scored.ms.replace('Ringgit','Dollar')]) {
    const rejected = await reviewOpening(altered);
    assert.equal(rejected.review.status,'unavailable');
    assert.match(rejected.review.note,/开场钩子不可自行填业绩数字/);
    assert.deepEqual(rejected.blueprint.opening.hook,scored);
  }
  assert.deepEqual(await generate(draft.opening.hook,metrics),v2OpeningQuestion(openingProduct,metrics));
  assert.deepEqual(await generate({...hook,ms:hook.ms.replace('gelas',openingProduct.name)},metrics),v2OpeningQuestion(openingProduct,metrics));
  assert.deepEqual(await generate({...hook,zh:'同样拍杯子，为什么这条视频卖了999单？'},metrics),v2OpeningQuestion(openingProduct,metrics));
  const perfumeHook = {
    ms:'Sama-sama rakam minyak wangi, kenapa video ni boleh dapat sambutan dan jualan tinggi macam ni?',
    zh:'同样拍香水，为什么这条视频能拿到这么高的播放和销量？',
  };
  assert.deepEqual(v2OpeningQuestion(openingProduct,{views:'1.62m',units:'1.51k',revenue:'RM16.27k'},perfumeHook),{
    ms:'Sama-sama rakam minyak wangi, kenapa video ni boleh capai 1.62 juta tontonan dan hasil jualan 16,200 Ringgit?',
    zh:'同样拍香水，为什么这条视频能拿到 1,620,000 次播放，做到 16,200 林吉特的销售额？',
  });
}
for(const [metrics,headlines] of [
  [{views:'2.6m',units:'4.87k',revenue:'RM71.18k'},['2.6 juta tontonan','71,100 Ringgit']],
  [{views:'1.2m',orders:'1,023',revenue:'RM8,400'},['1.2 juta tontonan','lebih daripada 1,000 pesanan']],
  [{views:'450k',units:'1,200',revenue:'RM35,000'},['1,200 unit terjual','35,000 Ringgit']],
  [{views:'300k',orders:'180',revenue:'RM28,000'},['28,000 Ringgit']],
  [{views:'350k',units:'1,100',revenue:'RM8,628'},['1,100 unit terjual']],
  [{revenue:'MYR9,600'},['hampir 10,000 Ringgit']],
  [{revenue:'RM9,500'},['hampir 10,000 Ringgit']],
  [{revenue:'RM9,499'},['9,490 Ringgit']],
  [{revenue:'RM8,600'},['8,600 Ringgit']],
  [{revenue:'RM9.95'},['9.95 Ringgit']],
  [{revenue:'RM0.57'},['0.57 Ringgit']],
  [{revenue:'RM0.579'},['0.57 Ringgit']],
  [{revenue:'4,200 MYR'},['4,200 Ringgit']],
  [{orders:'1,000'},['1,000 pesanan']],
  [{orders:'1,050'},['lebih daripada 1,000 pesanan']],
  [{orders:'1,051'},['1,050 pesanan']],
  [{units:'455'},['455 unit terjual']],
  [{revenue:'4,200'},['hasil jualan 4,200']],
  [{views:'450k'},[]],
] as const){
  assert.deepEqual(openingPerformanceHeadlines(metrics),headlines);
  const spoken=v2OpeningQuestion(openingProduct,metrics).ms;
  assert.match(spoken,/^Sama-sama rakam video produk sejenis, kenapa video ni .+\?$/u);
  assert(headlines.every(headline=>spoken.includes(headline)));
  if(!headlines.length)assert.match(spoken,/rasa nak beli/u);
}
assert.equal(v2OpeningQuestion(openingProduct,null).ms,
  'Sama-sama rakam video produk sejenis, kenapa video ni lebih buat orang berhenti skrol dan rasa nak beli?');
const elapsedOpening=v2OpeningQuestion(openingProduct,{orders:'455',elapsed:{days:7,relation:'less_than'}});
assert.match(elapsedOpening.ms,/455 pesanan dalam masa kurang daripada 7 hari\?$/u);
assert.match(elapsedOpening.zh,/不到7天/u);
const promotionalTitle = v2OpeningQuestion({name:'Dijamin berkesan',category:'aksesori meja'});
assert.match(promotionalTitle.ms,/^Sama-sama rakam video aksesori meja,/u);
assert.doesNotMatch(promotionalTitle.zh,/Dijamin/u);
const visualCopyDefects = structuredClone(draft);
visualCopyDefects.groups[0].narration_zh = '然后，她举起杯子，让大家知道可以看哪里。';
visualCopyDefects.groups[0].design_why_zh = '然后她举起杯子让大家知道可以看哪里';
visualCopyDefects.groups[0].visible_action = '她举起一个未使用的杯子。';
const fixedVisualCopy = structuredClone(draft);
fixedVisualCopy.groups[0].visible_action = '她举起杯子，包装标签上写着“未使用”。';
const reviewedVisualCopy = await generateV2Blueprint({dossier,product:task.input.product,brief:task.input.brief,
  signal:AbortSignal.timeout(5000),request:async (_instruction,input)=>{
    if(!('首稿代码校验问题' in (input as object)))return visualCopyDefects;
    const {首稿代码校验问题:issues}=input as {首稿代码校验问题:string[]};
    for(const expected of [/接续填充/u,/教学要点.*复述/u,/使用状态/u]) {
      assert.ok(issues.some(issue=>expected.test(issue)),JSON.stringify(issues));
    }
    return {teaching_checks,verdict:'revise',note:'改为教学要点与画面可见信息。',blueprint:fixedVisualCopy};
  }});
assert.equal(reviewedVisualCopy.review.status,'revised');
const framed = structuredClone(reviewedVisualCopy);
framed.blueprint.groups[0].replay_window=[0,2.8];
const frameTime=1.015;
const framedDossier={...dossier,frames:dossier.frames.map(frame=>frame.id==='F001'?{...frame,seconds:frameTime}:frame)};
const framedDoc = await adaptV2Blueprint({doc:project,task,source,dossier:framedDossier,result:framed});
const {plans}=planReviewBoards({value:framedDoc,sha256:digestValue(framedDoc),hashMode:'file',assertUnchanged:async()=>{}});
const gallery=plans[0].rows.find(row=>row.unit_id==='U01'&&row.stage==='explanation')!;
assert.deepEqual(gallery.range,[0,2.8]);
assert.ok((gallery.replayFrames??gallery.frames).some(sample=>sample.frame===30&&sample.seconds===frameTime),
  'review must show the selected evidence frame at its registered source time');
assert.equal((gallery.replayFrames??gallery.frames).length,3);
assert.doesNotMatch(panelOpeningComparison().quote,/一起看看|一起拆解/u);

const leadingFrameTime = 3.98;
const timingDossier = {...dossier, frames:dossier.frames.map(frame => frame.id === 'F002'
  ? {...frame, seconds:leadingFrameTime, frame:119} : frame)};
const edgeDraft = await generateV2Blueprint({
  dossier:timingDossier, product:task.input.product, brief:task.input.brief, signal:AbortSignal.timeout(5000),
  request:async (_instruction, input) => '首稿代码校验问题' in (input as object) ? retained : draft,
});
const recheckedEdge = await generateV2Blueprint({
  dossier:timingDossier, product:task.input.product, brief:task.input.brief, signal:AbortSignal.timeout(5000),
  request:async (_instruction, input) => '首稿代码校验问题' in (input as object)
    ? {...retained, verdict:'revise', blueprint:edgeDraft.blueprint} : draft,
});
assert.equal(recheckedEdge.review.status,'revised');
assert.deepEqual(recheckedEdge.blueprint.groups[1].replay_window,edgeDraft.blueprint.groups[1].replay_window,
  'normalizing a reviewed window again must preserve the snapped bounds');
const snappedLeadingStart = 119 / 30;
assert.equal(edgeDraft.blueprint.groups[1].replay_window[0],snappedLeadingStart);
const edgeDoc = await adaptV2Blueprint({doc:project,task,source,dossier:timingDossier,result:edgeDraft});
const edgeBoard = planReviewBoards({value:edgeDoc,sha256:digestValue(edgeDoc),hashMode:'file',assertUnchanged:async()=>{}});
const edgeGallery = edgeBoard.plans[0].rows.find(row => row.unit_id === 'U02' && row.stage === 'explanation')!;
assert.equal(edgeGallery.range?.[0],snappedLeadingStart);
assert.ok((edgeGallery.replayFrames ?? edgeGallery.frames).some(sample => sample.seconds === leadingFrameTime),
  'a teaching frame accepted at the start edge must also appear in the human gallery');

{
  const words = [dossier.transcription.words[0],
    {text:'Kod',start_seconds:2.2,end_seconds:2.7}, {text:'99',start_seconds:2.8,end_seconds:3.4},
    {text:'tadi',start_seconds:3.5,end_seconds:4}, {text:'ya,',start_seconds:4.09,end_seconds:4.12},
    {text:'Saya',start_seconds:4.123,end_seconds:4.7},
    {text:'cuba',start_seconds:4.8,end_seconds:5.5}, {text:'sekali.',start_seconds:5.6,end_seconds:6.6}];
  const sentences = v2SourceSentences(words,dossier.transcription.duration_seconds);
  const merged = {...dossier,sentences,transcription:{...dossier.transcription,words,chunks:[{
    chunk_id:'a',offset_seconds:0,end_seconds:6.6,status:'completed' as const,words,
    audio_bytes:200,audio_sha256:'a'.repeat(64),detected_language:'ms',
    display_sentences:[{text:sentences[1].text,start_seconds:2.2,end_seconds:6.6}]}]}};
  const replay = (start:number, expected:number, inputDossier:V2SourceDossier=merged, label='Tepi gelas jernih') => {
    const candidate = structuredClone(draft);
    candidate.groups[1].replay_window[0] = start;
    candidate.groups[1].callout_labels = [label];
    return generateV2Blueprint({dossier:inputDossier,product:task.input.product,brief:task.input.brief,
      signal:AbortSignal.timeout(5000),request:async (_instruction,input,_schema,_frames,phase)=>{
        if (phase==='polish') return {groups:unchanged.groups.map((g,i)=>({...g,callout_labels:candidate.groups[i].callout_labels}))};
        if (phase==='draft') return candidate;
        const {blueprint} = input as {blueprint:V2Blueprint};
        assert.equal(blueprint.groups[1].replay_window[0],expected);
        const reviewed = structuredClone(blueprint);
        reviewed.groups[1].replay_window[0] = Number(expected.toFixed(2));
        return {...retained,verdict:'revise',blueprint:reviewed};
      }});
  };
  // Review rounds frame 122 to 4.07, closer to the preceding 4.06 word than the intended 4.09 word.
  const adjacent = structuredClone(merged);
  Object.assign(adjacent.transcription.words[4],{start_seconds:4.06,end_seconds:4.09});
  adjacent.transcription.words[5].start_seconds = 4.09;
  const rounded = await replay(4.09,122/30,adjacent);
  assert.equal(rounded.review.status,'revised');
  assert.equal(rounded.blueprint.groups[1].replay_window[0],122/30);
  const cut = await replay(4.12,123/30);
  assert.equal(cut.review.status,'revised');
  assert.equal(cut.blueprint.groups[1].replay_window[0],123/30);
  const doc = await adaptV2Blueprint({doc:project,task,source,dossier:merged,result:cut});
  const quote = doc.clipMentorAnalysis!.evidence.find(e=>e.evidence_id==='U02-S02')!;
  assert.equal(quote.text,'Saya cuba sekali.');
  assert.deepEqual(quote.source_range_seconds,[4.123,6.6]);
  assert.equal(sentenceThrough(sentences[1],5.5,words,4.1)?.text,'Saya cuba');
  await assert.rejects(replay(4.12,123/30,merged,'Kod 99'),/短标签的客观标识/u);
  for (const result of [await replay(3.7,2.2),await replay(4.12,2.2,{...merged,transcription:{...merged.transcription,chunks:[]}})]) {
    assert.equal(result.review.status,'revised');
    assert.equal(result.blueprint.groups[1].replay_window[0],2.2);
  }
}

const numericSpoiler = structuredClone(draft);
numericSpoiler.opening.hook = {ms:'Kenapa dia angkat gelas sebelum catat RM999?',zh:'为什么她先举杯才有 RM999 营收？'};
await assert.rejects(generateV2Blueprint({dossier,product:task.input.product,brief:task.input.brief,
  signal:AbortSignal.timeout(5000),request:async (_instruction,input)=>'首稿代码校验问题' in (input as object)
    ? {teaching_checks,verdict:'retain',note:'测试非法业绩仍被拒绝。',blueprint:numericSpoiler} : numericSpoiler}),/开场钩子不可自行填业绩数字/);

const directPartnerEnding = {
  ms:'Lihat gambar produk dan storyboard untuk mula rakam. Kalau nak cuba dulu, ikut rentak video asal.',
  zh:'参考商品图和分镜开拍。如果想先试一遍，就沿用原片节奏。',
};
for (const [audience, condition] of [
  ['existing_partner',{ms:directPartnerEnding.ms, zh:'如果你已经和我们合作过，就参考分镜开拍。'}],
  ['existing_partner',{ms:'Kalau anda sudah pernah bekerjasama dengan kami, ikut storyboard ini.', zh:directPartnerEnding.zh}],
  ['new_contact',{ms:draft.endings.new_contact.ms, zh:'如果你还没和我们合作过，请看招募海报。'}],
  ['new_contact',{ms:'Kalau belum pernah bekerjasama, hubungi kami.', zh:draft.endings.new_contact.zh}],
] as const) {
  const firstDraft = {...draft, endings:{...draft.endings, [audience]:condition}};
  const endings = {...draft.endings, existing_partner:directPartnerEnding};
  let requests = 0;
  const directed = await generateV2Blueprint({dossier, product:task.input.product, brief:task.input.brief,
    signal:AbortSignal.timeout(5000), request:async(instruction,input)=>{
      requests++;
      if ('groups' in (input as object)) return polishReply;
      if (!('首稿代码校验问题' in (input as object))) {
        assert.match(instruction,/分别进入两支独立成片/);
        assert.match(instruction,/existing_partner.*商品图和原片分镜/);
        assert.match(instruction,/new_contact.*一句简短自然的口语.*邀约.*招募海报联系我们.*不编造海报之外的政策或数字/u);
        assert.match(instruction,/new_contact 只用一句.*不要拆成问答或多句说明/u);
        assert.match(instruction,/new_contact.*开头和收尾.*想……的话.*kalau nak mula.*kalau berminat nak mula/u);
        assert.doesNotMatch(instruction,/了解合作方式/u);
        return firstDraft;
      }
      const {首稿代码校验问题:issues} = input as {首稿代码校验问题:string[]};
      assert.equal(issues.length,1);
      assert.match(issues[0],new RegExp('^'+audience+':.*条件句'));
      assert.match(instruction,/核对片尾对象.*修好首稿代码校验问题.*改动返回 revise/);
      return {teaching_checks,verdict:'revise', note:'直接对定向受众开口。', blueprint:{...firstDraft,endings}};
    }});
  assert.equal(requests,3);
  assert.equal(directed.review.status,'revised');
  assert.deepEqual(directed.blueprint.endings,endings);
}

const recoveryTask = {...task, stage:'blueprint' as const, repairs:0, feedbackUsed:false,
  projectRevision:revisionOf(project),input:{...task.input, sourceAssetId:source.id}};
const recovered = (await bindV2CopyReceipt({doc:mapped,taskId:task.taskId,now:0,review:'revised',
  attempt:v2CopyAttempt(recoveryTask)})).doc;
assert(await isSavedV2StageResult(recoveryTask,recovered,source.sourceContentHash));
assert.equal(await checkV2ProjectRevision(recoveryTask,revisionOf(recovered),recovered,source.sourceContentHash),true);
assert(!await isSavedV2StageResult({...recoveryTask,stage:'copy_review'},recovered,source.sourceContentHash));
assert(!await isSavedV2StageResult({...recoveryTask,taskId:'other-run'},recovered,source.sourceContentHash));
assert(!await isSavedV2StageResult(recoveryTask,recovered,'b'.repeat(64)));
for (const change of [
  {projectRevision:'another-base'}, {feedbackUsed:true}, {repairs:1},
  {blueprintFeedback:'new intent'},
]) assert(!await isSavedV2StageResult({...recoveryTask,...change},recovered,source.sourceContentHash));
assert(!await isSavedV2StageResult(recoveryTask,bound.doc,source.sourceContentHash), 'a receipt without a saved attempt cannot recover');
const editedTimeline = structuredClone(recovered);
editedTimeline.timelines[0].name += ' · external edit';
const newFeedback = {...recoveryTask,projectRevision:revisionOf(recovered),repairs:1,blueprintFeedback:'修改第二组',
  blueprintFeedbackRepair:1};
assert.notEqual(revisionOf(editedTimeline),newFeedback.projectRevision);
assert.equal((await checkCopyProduction(editedTimeline,'clipmentor')).allowed,true);
await assert.rejects(checkV2ProjectRevision(newFeedback,revisionOf(editedTimeline),editedTimeline,source.sourceContentHash),
  /production_project_revision_conflict/);
const wrongSubject = structuredClone(recovered);
wrongSubject.clipMentorAnalysis!.blueprint[0].intent_zh += '外部变化。';
assert(!await isSavedV2StageResult(recoveryTask,wrongSubject,source.sourceContentHash));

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

const scratch = await mkdtemp(join(tmpdir(),'clipmentor-v2-contract-'));
const previousDataDir = process.env.OPENCHATCUT_DATA_DIR;
process.env.OPENCHATCUT_DATA_DIR = scratch;
try {
  const directory = uploadDir();
  await mkdir(directory,{recursive:true});
  const still = async (id: string, background: string) => {
    const file = join(directory,id + '.png');
    await sharp({create:{width:4,height:5,channels:3,background}}).png().toFile(file);
    return {id,name:id,kind:'image' as const,src:'/media/uploads/'+id+'.png',durationInFrames:1,
      sourceContentHash:await sha256File(file)};
  };
  const product = await still('product','#fefefe');
  const poster = await still('poster','#000000');
  const sales = await still('sales','#112244');
  {
    let reads=0;
    const store=createPanelMediaStore(async()=>{
      if(++reads===1)return {status:'unavailable'};
      if(reads===2)throw Error('temporary OCR failure');
      return {status:'unreadable'};
    });
    const read=(id:string)=>store.readPanelOpeningMetrics(id,'r1',source,sales);
    assert.equal((await read('a')).status,'unavailable');
    await assert.rejects(read('b'),/temporary OCR failure/);
    assert.equal((await read('c')).status,'unreadable');
    assert.equal((await read('d')).status,'unreadable');
    assert.equal(reads,3,'only stable OCR results may survive across tasks');
  }
  const media = {...project,assets:[source,product,poster,sales]};
  const panelDelivery = {productAssetId:product.id,productAssetHash:product.sourceContentHash,
    ctaAssetId:poster.id,ctaAssetHash:poster.sourceContentHash,audience:'new_contact' as const};
  const single: ProductionTask = {...recoveryTask,input:{...recoveryTask.input,panelDelivery,
    voice:{provider:'minimax',voiceId:'fixture'}}};
  {
    for(const [duration,first,expected] of [[51,2,2],[29,5,5],[25,5,1],[18,5,0]]){
      const blueprint=structuredClone(result.blueprint);
      blueprint.groups[0].replay_window=[first,first+2];
      const timed={...dossier,transcription:{...dossier.transcription,duration_seconds:duration}};
      const {sections}=await prepareV2Delivery(media,single,source,timed,{blueprint});
      const layout=sections[0].picture.layout;
      assert(layout?.kind==='original_underlay');
      assert.deepEqual(layout.range,[expected,duration]);
    }
    {
      const directory=uploadDir();
      await mkdir(directory,{recursive:true});
      const names=['opening-smpte-'+randomUUID()+'.mp4','opening-clean-'+randomUUID()+'.mp4'];
      const paths=names.map(name=>join(directory,name));
      try {
        await execFileAsync(ffmpegBin(),[
          '-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=96x160:rate=10:duration=6',
          '-f','lavfi','-i','smptebars=size=96x160:rate=10:duration=1',
          '-f','lavfi','-i','testsrc2=size=96x160:rate=10:duration=28','-filter_complex',
          '[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[out]','-map','[out]','-c:v','libx264',
          '-preset','ultrafast','-pix_fmt','yuv420p',paths[0]!,
        ],{timeout:30_000,maxBuffer:4*1024*1024});
        await execFileAsync(ffmpegBin(),[
          '-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=96x160:rate=10:duration=35',
          '-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p',paths[1]!,
        ],{timeout:30_000,maxBuffer:4*1024*1024});
        const testSources=await Promise.all(paths.map(async(path,pathIndex)=>({...source,name:names[pathIndex]!,
          src:'/media/uploads/'+encodeURIComponent(names[pathIndex]!),sourceContentHash:await sha256File(path)})));
        const timed={...dossier,transcription:{...dossier.transcription,duration_seconds:35}};
        const [smpte,clean]=await Promise.all([
          prepareV2Delivery(media,single,testSources[0]!,timed,{blueprint:result.blueprint}),
          prepareV2Delivery(media,single,testSources[1]!,timed,{blueprint:{...result.blueprint,
            groups:[{...result.blueprint.groups[0],replay_window:[2,4]},...result.blueprint.groups.slice(1)]}}),
        ]);
        const smpteLayout=smpte.sections[0]!.picture.layout;
        const cleanLayout=clean.sections[0]!.picture.layout;
        assert(smpteLayout?.kind==='original_underlay'&&smpteLayout.range[0]>=7.25&&smpteLayout.range[0]<=8);
        assert.equal(smpteLayout.range[1],35);
        assert(cleanLayout?.kind==='original_underlay'&&cleanLayout.range[0]===2);
        assert.equal(cleanLayout.range[1],35);
      } finally {
        await Promise.all(paths.map(path=>rm(path,{force:true})));
      }
    }
    const audience = panelDelivery.audience;
    const version = await adaptV2Blueprint({doc:media,task:single,source,dossier,result});
    const sections = deliverySectionsFromDoc(version);
    assert.deepEqual(sections.map(section => section.section_id),['performance_opening',audience]);
    assert.equal(sections[0].line.meaning_zh,'同样都是拍fixture，为什么这支视频更能让人停下来看，还愿意下单？');
    assert.match(sections[0].line.narration_ms,/^Sama-sama rakam video fixture, kenapa .* rasa nak beli\?$/u);
    assert(sections[0].picture.layout?.kind==='original_underlay'&&!sections[0].picture.layout.show_sales&&sections[0].picture.layout.show_product);
    assert.deepEqual(sections[0].picture.layout.headline,[]);
    assert.equal(sections[0].picture.asset_id,product.id);
    assert.match(sections[0].picture.description,/商品图/u);
    const metrics={views:'1.2m',units:'3.4k',revenue:'RM56.7k'};
    await assert.rejects(adaptV2Blueprint({doc:media,task:single,source,dossier:{...dossier,metrics},result}),
      /blueprint_opening_metrics_unbound/);

    const performanceTask={...single,input:{...single.input,panelDelivery:{...panelDelivery,
      salesAssetId:sales.id,salesAssetHash:sales.sourceContentHash}}};
    const performance=await adaptV2Blueprint({doc:media,task:performanceTask,source,dossier:{...dossier,metrics},result});
    const [scoredOpening]=deliverySectionsFromDoc(performance);
    assert.equal(scoredOpening.line.narration_ms,
      'Sama-sama rakam video fixture, kenapa video ni boleh capai 1.2 juta tontonan dan hasil jualan 56,700 Ringgit?');
    assert.equal(scoredOpening.line.meaning_zh,'同样都是拍fixture，为什么这支视频能拿到 1,200,000 次播放，做到 56,700 林吉特的销售额？');
    assert(scoredOpening.picture.layout?.kind==='original_underlay'&&scoredOpening.picture.layout.show_sales);
    assert.deepEqual(scoredOpening.picture.layout.headline,['1.2 juta tontonan','56,700 Ringgit']);
    const categoryTask={...performanceTask,input:{...performanceTask.input,product:openingProduct}};
    const categoryResult={...result,blueprint:{...result.blueprint,opening:{hook:{
      ms:'Sama-sama rakam minyak wangi, kenapa video ni boleh dapat sambutan dan jualan tinggi macam ni?',
      zh:'同样拍香水，为什么这条视频能拿到这么高的播放和销量？',
    }}}};
    const [categoryOpening]=deliverySectionsFromDoc(await adaptV2Blueprint({
      doc:media,task:categoryTask,source,dossier:{...dossier,metrics},result:categoryResult}));
    assert.equal(categoryOpening.line.narration_ms,
      'Sama-sama rakam minyak wangi, kenapa video ni boleh capai 1.2 juta tontonan dan hasil jualan 56,700 Ringgit?');
    assert.equal(categoryOpening.line.meaning_zh,
      '同样拍香水，为什么这条视频能拿到 1,200,000 次播放，做到 56,700 林吉特的销售额？');
    const unsafe = structuredClone(version);
    const first = unsafe.clipMentorAnalysis!.blueprint[0];
    const activePlan = first.internal_review as {picture:{delivery_sections:typeof sections}};
    const unsafeLine = activePlan.picture.delivery_sections[1].line;
    unsafeLine.narration_ms = unsafeBookends.endings[audience].ms;
    unsafeLine.caption_lines = teachingCaptionLines(unsafeLine.narration_ms);
    await assert.rejects(bindV2CopyReceipt({doc:unsafe,taskId:task.taskId,now:0,review:'retained'}),
      new RegExp('blueprint_v2_copy_validation:' + audience));
    const criterion = {id:'whole-poster',quote:'整张海报',question:'是否完整保留原海报？',sectionId:audience,
      pictureStage:'完整招商卡',layout:'recruitment_card' as const,pictureSha256:poster.sourceContentHash,
      reference:{assetId:product.id,fileName:'product.png',seconds:0}};
    const makeCriteria = (entries: Array<{criterion:typeof criterion;src:string;sha:string}>) =>
      ({entries,digest:digestValue(entries)});
    const criteria = makeCriteria([{criterion,src:product.src,sha:product.sourceContentHash}]);
    const binding = {assetId:poster.id,sha256:poster.sourceContentHash};
    assert.equal(await prepareV2VisualPlanReview(sections,criteria,AbortSignal.timeout(5000)),undefined);
    const accepted = await bindV2CopyReceipt({doc:version,taskId:task.taskId,now:0,review:'retained',
      visualPlan:{criteria,poster:binding}});
    assert(visualCriteriaPlanApproved(criteria,accepted.doc.clipMentorAnalysis!.production_copy_review));
    await assert.rejects(bindV2CopyReceipt({doc:version,taskId:task.taskId,now:0,review:'retained',
      visualPlan:{criteria,poster:{...binding,sha256:product.sourceContentHash}}}),/blueprint_visual_poster_not_bound/);
    const contentCriterion = {...criterion,question:'是否完整保留原海报，并且有两行白字？',
      reference:{assetId:poster.id,fileName:'poster.png',seconds:0}};
    const blackPosterCriteria = makeCriteria([{criterion:contentCriterion,src:poster.src,sha:poster.sourceContentHash}]);
    await assert.rejects(bindV2CopyReceipt({doc:version,taskId:task.taskId,now:0,review:'retained',
      visualPlan:{criteria:blackPosterCriteria,poster:binding}}),/blueprint_visual_poster_content_review_forbidden/);

    const final = {kind:'content' as const,unit_ids:['U02'],item_ids:[],output_frames:[[0,60] as [number,number]],
      preview:{timelineId:version.activeTimelineId,revision:'preview',renderId:'render',facts_digest:'preview'}};
    const preview = {...single, feedback:'只重写第二组口播和回放',repairContext:{activeRepair:{final_feedback:final}}};
    const revision = await v2RevisionForTask(preview,version);
    assert.deepEqual(revision?.locked,[0]);
    assert.equal(revision?.feedback,preview.feedback);
    const attempt = structuredClone(draft);
    attempt.groups[0].narration_ms = 'Dia nak ubah kumpulan pertama walaupun semuanya masih dikunci.';
    attempt.groups[1].narration_ms = 'Dia minum supaya penonton boleh semak sendiri tepi cawan itu.';
    attempt.groups[1].replay_window = [3,6.7];
    attempt.groups[1].frame_id = 'F003';
    attempt.groups[1].visible_action = '她把杯子放回桌面。';
    attempt.endings = unsafeBookends.endings;
    const repaired = await generateV2Blueprint({dossier,product:task.input.product,brief:task.input.brief,revision,
      signal:AbortSignal.timeout(5000),request:async (_prompt,input) => '首稿代码校验问题' in (input as object)
        ? {teaching_checks,verdict:'retain',note:'已按范围修订。',blueprint:attempt} : attempt});
    const revisedVersion = await adaptV2Blueprint({doc:version,task:preview,source,dossier,result:repaired,revision});
    assertLocalFeedbackPreservation(version,revisedVersion,final);
    const revisedPacket = await copyTeachingPacketFromDoc(revisedVersion);
    assert.equal(revisedPacket.units[1].lines[0].narration_ms,attempt.groups[1].narration_ms);
    assert.deepEqual(revisedPacket.units[1].picture_plan?.original_source_ranges,[[3,6.7]]);
    assert.equal(revisedVersion.clipMentorAnalysis!.evidence.find(row=>row.evidence_id==='U02-frame')?.source_frame,180);
    assert.deepEqual(revisedVersion.clipMentorAnalysis!.blueprint[0],version.clipMentorAnalysis!.blueprint[0]);
    assert.deepEqual(deliverySectionsFromDoc(revisedVersion),sections);
    const vandalized = structuredClone(revisedVersion);
    vandalized.clipMentorAnalysis!.evidence.find(row=>row.evidence_id==='U01-frame')!.text='改动未选组证据';
    assert.throws(()=>assertLocalFeedbackPreservation(version,vandalized,final),/feedback_changed_unaffected_blueprint/);

    const whole = {...preview,repairContext:{activeRepair:{final_feedback:{...final,unit_ids:[]}}}};
    const wholeRevision = await v2RevisionForTask(whole,version);
    assert.deepEqual(wholeRevision?.locked,[]);
    const wholeResult = await generateV2Blueprint({dossier,product:task.input.product,brief:task.input.brief,
      revision:wholeRevision,signal:AbortSignal.timeout(5000),request:async (_prompt,input) => '首稿代码校验问题' in (input as object)
        ? {teaching_checks,verdict:'retain',note:'按整片范围修订。',blueprint:attempt} : attempt});
    const wholeVersion = await adaptV2Blueprint({doc:version,task:whole,source,dossier,result:wholeResult,revision:wholeRevision});
    assert.equal((await readV2Blueprint(wholeVersion)).mainline_zh,wholeRevision?.current.mainline_zh);
    const wholePacket = await copyTeachingPacketFromDoc(wholeVersion);
    assert.equal(wholePacket.units[0].lines[0].narration_ms,attempt.groups[0].narration_ms);
    assert.deepEqual(wholePacket.units[1].picture_plan?.original_source_ranges,[[3,6.7]]);
    assert.deepEqual(deliverySectionsFromDoc(wholeVersion),sections);
    const wholeWithLock = {...whole,editorDecisions:{locks:{U01:'fixture'}}};
    assert.deepEqual((await v2RevisionForTask(wholeWithLock,version))?.locked,[0]);
    const edited = structuredClone(version);
    edited.clipMentorAnalysis!.source_breakdown!.units.forEach((unit,index)=>{
      unit.placement={timeline_id:edited.activeTimelineId,
        original_frames:[index*60,index*60+30],explanation_frames:[index*60+30,index*60+60]};
    });
    const exportRevision=revisionOf(edited);
    const previewFacts={revision:exportRevision,renderId:'fixture-render',facts_digest:'d'.repeat(64),timelineId:edited.activeTimelineId};
    const previewTask={...wholeWithLock,completed:{export:{at:0,
      artifact:{...previewFacts,feedback_project_digest:feedbackProjectDigest(edited)}}}};
    const normalized=await bindProductionFeedback(previewTask,edited,{
      kind:'content',text:'整片修改，遵守锁组',preview:previewFacts,unit_ids:[],item_ids:[],
    });
    assert.deepEqual(normalized.unit_ids,['U02']);
    assert.deepEqual(normalized.output_frames,[[60,120]]);

  }
} finally {
  if (previousDataDir === undefined) delete process.env.OPENCHATCUT_DATA_DIR;
  else process.env.OPENCHATCUT_DATA_DIR = previousDataDir;
  await rm(scratch,{recursive:true,force:true});
}
console.log('V2 production contracts · preview feedback scope, single-audience ends, visual receipt, bookend claims and recovery identity');

// Preserve only bounded failure categories from a response with no assistant text.
for (const [packet,diagnostic] of [
 [{error:{code:503,message:'private detail'}},{finishReason:'ERROR_PACKET',packetCode:503}],
 [{candidates:[{finishReason:'MAX_TOKENS'}]},{finishReason:'MAX_TOKENS'}],
] as const){
 const response=new Response('data: '+JSON.stringify(packet)+'\n\n');
 await assert.rejects(readStreamResponse(response,new AbortController().signal,()=>{},()=>assert.fail('no first text')),
  (error:unknown)=>{
   assert(error instanceof V2PayloadError);
   assert.deepEqual(error.diagnostic,{code:'blueprint_response_incomplete',...diagnostic});
   return true;
  });
}

await verifyStageRouting(dossier,draft,polishReply,retained);
