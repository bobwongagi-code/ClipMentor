import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';
import {setStoredEntry} from '../plugins/project-store';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {productionStageWorker} from './production-worker';
import {alignUnstartedSharedBlueprint,sharedProductionDocument} from './production-continuation';
import {verifyV2StoryboardRows} from './creator-storyboard-document';
import {storyboardRows} from './v2-storyboard';
import {planV2Storyboard} from './v2-storyboard-plan';
import {encodeMovie, finalBody, prepareClips, sheetIndices, strips, unsuitableForDirector} from './v3-media';
import {planReviewBoards} from './blueprint-review-board';
import {v3ReviewFrames} from './blueprint-review-board-human-context';
import {ffmpegBin,ffprobeBin} from '../media-binaries';
import {uploadDir} from '../media-dir';
import {sha256File} from '../../shared/node-content-hash';
import {ASR_AUDIO,FUNASR_MODEL,type SourceTranscription} from '../../shared/clipmentor-asr';
import {requestedBlueprintMode,V3_PROTOCOL_HASH} from '../../shared/clipmentor-blueprint-mode';
import {currentExecutionView} from './execution-view';
import {checkCopyProduction} from '../../src/clipmentor/production-gate';
import {deliverySectionsFromDoc,isFixedRecruitmentPoster} from '../../src/clipmentor/delivery-bindings';
import {projectDoc,projectId,MemoryPersistence} from '../external-agent/offline-runtime.verify-fixtures';
import {prepareTeachingEdit} from './production-teaching-edits';
import {openHeadlessEditor} from './headless-editor';
import {editorGroupFingerprint,assertEditorLocks} from './production-editor-locks';
import {freezeProductionInput} from './production-task';
import type {ProductionTask,BlueprintRequest} from './production-types';
import {blueprintProgress} from './production-panel-get';
import {panelProductionBudget} from './production-budget';
import {createProductionStageEffects} from './production-stage-effects';
import {productionAttachmentSlots,productionDeliverables} from './production-deliverables';
import {selectProductionAudience} from './production-output-authority';
import {assertPanelStoryboardReady} from './production-panel-delivery';
import {blueprintTimingFindings} from './blueprint-picture-timing';
import {bodyBlueprintDigest,directorFrames} from './director-plan-solver';
import {prepareV2SourceDossier} from './v2-source-dossier';
import {isSavedV2StageResult,v2CopyAttempt,blueprintStageWith} from './stage-v2-blueprint';
import {blueprintRetries,sourceBlueprintCheckpoint,resumableBlueprint} from './v2-stage-checkpoints';
import {adaptV2Blueprint,bindV2CopyReceipt,checkedV2CopySubject,editedV3Ending} from './v2-doc-adapter';
import {v2GroupErrors,validateV3Ending} from './v2-copy-validation';
import {checkCalloutEvidence} from './v2-callout-evidence';
import {teachingMotionPlan} from './v2-teaching-motion';
import {getGeminiChannelHealth} from './v2-circuit-breaker';
import {runSingleTrack} from './v3-blueprint';
import {GatewayFailure,serialTransport} from './v3-transport';
import {detectCuts} from './v3-cut-sensor';
import {checkPlan,checkMentor,checkFinal,type Mentor,type Final,protocolHash,hashBody} from './v3-protocol';
import {anchorFrames, directorPool, compileBlueprint, hostStoryboard, standardEndings, translateQuotes, requireSource} from './v3-adapter';

const signal=new AbortController().signal;
const ok=(value:unknown)=>new Response('data: '+JSON.stringify({modelVersion:'fixture-model',usageMetadata:{thoughtsTokenCount:14},
  candidates:[{content:{parts:[{text:JSON.stringify(value)}]},finishReason:'STOP'}]})+'\n\n');
async function transportChecks() {
  const health=getGeminiChannelHealth();
  for(const kind of ['slow','missing','twice','none','cancel','timeout','limit','error','bad','emptyPacket','nonSse','brokenCandidate','emptyPart','badText','badUsage','explicitMissing','http','translation']) {
    const rows:BlueprintRequest[]=[],waits:number[]=[],calls:string[]=[];
    const parent=new AbortController(),clock=new AbortController();
    let now=0;
    const send=serialTransport(parent.signal,kind!=='none',async r=>{rows.push({...r});},{
      timeout:ms=>{assert.equal(ms,300000);return clock.signal;},now:()=>now,
      sleep:async ms=>{waits.push(ms);now+=ms;},send:async body=>{
        calls.push(body);
        if(kind==='slow'||kind==='missing'&&calls.length===2){now+=167000;return ok({accepted:true});}
        if(kind==='timeout'){now+=300000;clock.abort();}
        if(kind==='cancel')parent.abort();
        if(kind==='http')return new Response('',{status:503});
        if(kind==='nonSse')return new Response('<html>busy</html>');
        if(kind==='brokenCandidate')return new Response('data: {"candidates":[{}]}\n\n');
        if(kind==='emptyPart')return new Response('data: {"candidates":[{"content":{"parts":[{}]}}]}\n\n');
        if(kind==='badText')return new Response('data: {"candidates":[{"content":{"parts":[{"text":false}]}}]}\n\n');
        if(kind==='badUsage')return new Response('data: {"usageMetadata":"bad"}\n\n');
        if(kind==='explicitMissing')return new Response('data: {"candidates":[{"finishReason":"MISSING"}]}\n\n');
        if(kind==='emptyPacket')return new Response('data: {}\n\n');
        if(kind==='bad')return new Response('data: {bad}\n\n');
        if(kind==='error')return new Response('data: {"error":{"code":503}}\n\n');
        if(kind==='limit')return new Response('data: {"candidates":[{"finishReason":"MAX_TOKENS"}]}\n\n');
        return new Response('data: {"candidates":[{"content":{"parts":[{"text":"{"}]}}]}\n\n');
      },
    });
    const job=send(kind==='translation'?'translation':'mentor','same body');
    if(kind==='slow'||kind==='missing') {
      assert.deepEqual(await job,{accepted:true});
      const row=rows.at(-1)!;
      assert.deepEqual([row.ttftMs,row.modelVersion,row.usage?.thoughtsTokenCount,row.requestedModel],
        [167000,'fixture-model',14,'gemini-3.8-flash']);
    }else await assert.rejects(job);
    const twice=['missing','twice'].includes(kind);
    assert.equal(calls.length,twice?2:1,kind);
    if(twice)assert.deepEqual(waits,[15000,3000,3000]);
    assert.equal(rows.length,calls.length*2);
    assert(rows.every(r=>r.bodySha256===hashBody('same body')));
    if(kind==='timeout')assert.equal(rows.at(-1)?.outcome,'timeout');
  }
  assert.equal(getGeminiChannelHealth(),health);
}
const plan=checkPlan({conventional_trap:'只展示成品',core_move:'把两个状态放到相同大小的画面里，让人一眼看出区别。'.repeat(3),
  closing_cta_kind:'plain',
  selected_clips:[{id:'P1',stage:'pain_or_hook',window:[0,4],cut_intent:'让人看见对照依据'},{id:'P2',stage:'reassurance',window:[6,10],cut_intent:'回看差异'}],
  dropped_clips:[{window:[4,6],topic:'过渡',drop_reason:'不影响判断'}]},12);
const ms='Biar dua gambar sama besar supaya orang boleh banding sendiri. '.repeat(7).trim();
const draft:Mentor={segments:plan.selected_clips.map(({id},i)=>({segment_id:id,filming_shift:'别只拍结果，把两边都拍清。',
  viewer_doubt_cleared:'差异能否看清',narration_ms:i?ms+' Cuba pula.':ms,frame_id:i?'F006':'F001',
  secondary_frame_id:i?'F007':'F005',
  visual_emphasis:{technique:'action_steps',focus_note:'留意两边变化'},callout_labels:['Sebelum perubahan','Selepas perubahan']}))};
const final:Final={...structuredClone(draft),uncertainties:[],fact_edits:[{segment_id:'P1',field:'callout_labels[0]',
  before:'Sebelum',after:'Awal',reason:'画面可见'}],segment_audit:draft.segments.map(s=>({segment_id:s.segment_id,
    main_frame_check:'画面中是纯色背景。',secondary_frame_check:'备帧为纯色。',continuity_and_cuts_check:'背景有变化。',p0_action_and_occlusion_check:'颜色可辨。',
    has_conflict:false,conflict_note:''}))};
final.segments[0].callout_labels[0]='Awal perubahan';
const speechNote = {segment_id:'P1', field:'narration_ms', claim:'口述词组', reason:'转写断词待核'};
function windowChecks() {
  const duration = 12.033333;
  const tail = (b: number, a = 6) => ({...plan, selected_clips:[plan.selected_clips[0],
    {...plan.selected_clips[1], window:[a, b]}]});
  const raw = tail(12.034);
  const normalized = checkPlan(raw, duration);
  assert.equal(raw.selected_clips[1].window[1], 12.034);
  assert.equal(normalized.selected_clips[1].window[1], duration);
  assert.deepEqual(checkPlan(normalized, duration), normalized);
  assert.deepEqual(checkPlan(tail(duration), duration), normalized);
  assert.deepEqual(checkPlan(tail(duration + 0.0000005), duration), normalized);
  for (const invalid of [tail(12.036), tail(11.1234), tail(12.034, 6.1234), tail(12.034, -1)])
    assert.throws(() => checkPlan(invalid, duration), /v3_window_bounds/);
  assert.throws(() => checkPlan(tail(12.034, 12.033), 12.033), /v3_window_bounds/);
  const dropped = {...plan.dropped_clips[0], window:[10, 12.034]};
  const withTail = checkPlan({...plan, dropped_clips:[dropped]}, duration);
  assert.equal(withTail.dropped_clips[0].window[1], duration);
  assert.throws(() => checkPlan({...raw, dropped_clips:[dropped]}, duration), /v3_window_overlap/);
}
function protocolChecks() {
  windowChecks();
  assert.deepEqual(standardEndings, {
    existing_partner:{
      ms:'Jom cuba rentak ni untuk rakaman seterusnya, rujuk gambar produk dan susunan shot video asal terus mula rakam.',
      zh:'下一条就按这个节奏来拍，对照商品图和原片分镜直接开拍就行。',
    },
    new_contact:{ms:'Jom bekerjasama dengan kami, tengok poster rekrut di skrin dan terus hubungi kami.',
      zh:'欢迎一起合作，直接看画面里的招募海报联系我们。'},
  });
  Object.values(standardEndings).forEach(validateV3Ending);
  const clips=plan.selected_clips.map(({id,window},i)=>({id,window,coordinates:[0,1,2,3,4].map(j=>({id:`F00${i*5+j+1}`,seconds:window[0]+j*.8,clip_s:j*.8}))}));
  assert.equal(protocolHash,V3_PROTOCOL_HASH);
  assert.equal(requestedBlueprintMode(undefined),'v3');
  assert.equal(requestedBlueprintMode('v2'),'v2');
  assert.equal(requestedBlueprintMode('v3'),'v3');
  assert.throws(()=>requestedBlueprintMode('v4'));
  assert.throws(()=>checkPlan({...plan,dropped_clips:[{...plan.dropped_clips[0],window:[3.9,5]}]},12));
  assert.throws(()=>checkPlan({...plan,core_move:'固定机位'},12));
  assert.throws(()=>checkPlan({...plan,selected_clips:[{...plan.selected_clips[0],cut_intent:'长'.repeat(36)},plan.selected_clips[1]]},12));
  assert.throws(()=>checkPlan({...plan,selected_clips:[{...plan.selected_clips[0],cut_intent:'固定机位'},plan.selected_clips[1]]},12));
  assert.throws(()=>checkPlan({...plan,dropped_clips:[...plan.dropped_clips,...plan.dropped_clips]},12));
  const selection=(stages:string[],closing_cta_kind='none')=>checkPlan({...plan,closing_cta_kind,
    selected_clips:stages.map((stage,i)=>({id:`P${i+1}`,stage,window:[i,i+1],cut_intent:'对比'})),
    dropped_clips:[{...plan.dropped_clips[0],window:[6,7]}]},7);
  for(let n=2;n<=5;n++){
    const middle=Array<string>(n-2).fill('core_proof');
    assert.equal(selection(['hook',...middle,'reassurance']).selected_clips.length,n);
    assert.equal(selection(['pain_or_hook',...middle,'advanced_cta'],'crafted').selected_clips.length,n);
  }
  assert.throws(()=>selection(['hook']),/schema_invalid/);
  assert.throws(()=>selection(['hook',...Array<string>(5).fill('core_proof')]),/schema_invalid/);
  assert.throws(()=>selection(['core_proof','reassurance']),/opening_stage/);
  assert.throws(()=>selection(['hook','advanced_cta','core_proof'],'crafted'),/closing_cta/);
  assert.throws(()=>selection(['hook','advanced_cta','advanced_cta'],'crafted'),/closing_cta/);
  for(const kind of ['plain','none'])assert.throws(()=>selection(['hook','advanced_cta'],kind),/closing_cta/);
  assert.throws(()=>selection(['hook','core_proof'],'crafted'),/closing_cta/);
  checkMentor(draft,clips);
  checkFinal(final,draft,clips);
  const extra={...draft.segments[0],narration_zh:'多余译文'};
  assert.throws(()=>checkMentor({segments:[extra,draft.segments[1]]},clips),/schema_invalid/);
  assert.throws(()=>checkFinal({...final,segments:[extra,draft.segments[1]]},draft,clips),/schema_invalid/);
  assert.throws(()=>checkFinal({...final,fact_edits:[{...final.fact_edits[0],field:'narration_zh'}]},draft,clips),/schema_invalid/);
  for(const patch of [{frame_id:'F006'},{secondary_frame_id:'F006'},{secondary_frame_id:'F001'},{secondary_frame_id:undefined},{narration_zh:'看三秒'},{narration_ms:'kamera tetap'},
    {callout_labels:['one']},{callout_labels:['a b c d e f']},{visual_emphasis:{technique:'x',focus_note:'错'}}])
    assert.throws(()=>checkMentor({segments:[{...draft.segments[0],...patch},draft.segments[1]]},clips));
  for(const patch of [{frame_id:'F002'},{secondary_frame_id:'F002'},{visual_emphasis:{technique:'split_compare',focus_note:'留意两边变化'}},{narration_ms:'Baru'}])
    assert.throws(()=>checkFinal({...final,segments:[{...final.segments[0],...patch},final.segments[1]]},draft,clips),/undeclared/);
  for(const secondary_frame_check of ['',undefined,'字'.repeat(51)])
    assert.throws(()=>checkFinal({...final,segment_audit:[{...final.segment_audit[0],secondary_frame_check},final.segment_audit[1]]},draft,clips));
  assert.throws(()=>checkFinal({...final,fact_edits:[{...final.fact_edits[0],field:'secondary_frame_id'}]},draft,clips),/schema_invalid/);
  assert.throws(()=>checkFinal({...final,segment_audit:[{...final.segment_audit[0],has_conflict:'no'},final.segment_audit[1]]},draft,clips));
  assert.throws(()=>checkFinal({...final,fact_edits:[{...final.fact_edits[0],field:'narration_ms',before:'Biar'}]},draft,clips),/not_unique/);
  assert.throws(()=>checkFinal({...final,uncertainties:[{segment_id:'P1',field:'frame_id',claim:'遮挡',reason:'无法确认'}]},draft,clips));
  for (const bad of [{segment_id:'P9'}, {claim:'画面看不清'}, {reason:'镜头有硬切'},
    ...['frame_id','secondary_frame_id','visual_emphasis','visual_emphasis.focus_note','technique','focus_note','callout_labels[0]']
      .map(field => ({field}))]) {
    assert.throws(() => checkFinal({...final, uncertainties:[{...speechNote, ...bad}]}, draft, clips), /v3_audit_invalid/);
  }
  const state={window:clips[0].window,frames:[{seconds:2,observation:'型号 A1'}]};
  for(const label of ['Dua orang soal harga','Cerita harga','Tanya pasal harga','Dua botol semak harga',
    'Orang bincang harga','Toleh kiri dengar harga','Belek botol semak harga','Tanya harga','Tengok harga',
    'Baca harga','Tunjuk harga','Cek harga'])assert.equal(checkCalloutEvidence(label,['dua botol'],'').kind,'supported',label);
  assert.equal(checkCalloutEvidence('Dua orang soal harga',[],'',undefined,'v2').kind,'invalid');
  assert.equal(checkCalloutEvidence('Dua botol semak harga',[],'').kind,'invalid');
  for(const label of ['Harga murah gila','Harga promosi','Harga RM19','Diskaun 20%','100 jualan','Tontonan 1M',
    'harga','Semak harga harga','Dengar harga dua','Harga murah','Dengar harga RM19','Semak harga murah',
    'Harga dua puluh','Tanya harga 19','Tawar harga diskaun','Kod 01 harga','Harga sekitar d u a','Dua sen harga',
    'Kod 05 semak harga','Baca harga RM','Promo dengar harga','Tengok harga murah','Tanya harga tinggi',
    'Semak harga d u a','Tunjuk harga jualan','Cek harga tontonan','Dengar harga $']){
    assert.deepEqual(checkCalloutEvidence(label,['kod 05'],''),{kind:'invalid',
      message:'画面短标签不可含业绩、价格、折扣或无对象的数字'},label);
  }
  assert.equal(checkCalloutEvidence('Banding Code 03 dan 07',[], '',state).kind,'invalid');
  assert.equal(checkCalloutEvidence('Banding tona kiri kanan',[], '',state).kind,'supported');
  assert.equal(checkCalloutEvidence('model A1',[],'',state).kind,'review_frame');
  assert.equal(checkCalloutEvidence('model A1',[],'',{...state,window:clips[1].window}).kind,'invalid');
  assert.equal(checkCalloutEvidence('model A1',[],'型号 A1',{...state,window:clips[1].window}).kind,'invalid');
  const clip={...clips[0],sourcePTS:clips[0].coordinates.map(f=>f.seconds)};
  const first=draft.segments[0];
  assert.deepEqual(anchorFrames(clip,first,30),[{id:'F001',seconds:0},{id:'F005',seconds:3.2}]);
  for(const id of ['F001','F006','',undefined])
    assert.throws(()=>anchorFrames(clip,{...first,secondary_frame_id:id!},30),/v3_secondary_outside/);
  for(const seconds of [-.1,.001,3.999,4]){
    const coordinates=clip.coordinates.map(f=>f.id==='F005'?{...f,seconds}:f);
    assert.throws(()=>anchorFrames({...clip,coordinates,sourcePTS:coordinates.map(f=>f.seconds)},first,30),/v3_secondary_outside/);
  }
  assert.throws(()=>anchorFrames({...clip,window:[.001,2],coordinates:[{id:'F001',seconds:.002,clip_s:0}],sourcePTS:[.002]},first,30),/v3_primary_outside/);
  const poolAt=(end:number,times:number[])=>{
    const coordinates=times.map((seconds,i)=>({id:`F${i}`,seconds,clip_s:seconds}));
    const pair=coordinates.slice(0,2);
    return directorPool({...clip,window:[0,end],coordinates,directorExclude:['F0','F1','F2']},pair,30).map(f=>f.seconds);
  };
  assert.deepEqual(poolAt(4,[0,3.9,1,.2,.25,3.75,3.8]),[0,3.9,.25,3.75]);
  assert.deepEqual(poolAt(4,[0,3.9,1,.2,.3,3.8]),[0,3.9,.3]);
  assert.deepEqual(poolAt(.4,[0,.1,.2,.3]),[0,.1,.3]);
  const grid=Array.from({length:40},(_,i)=>i/5);
  const indices=sheetIndices(grid,[0,8],[7.77,3.8,3,3].map(original_s=>({original_s})));
  assert(indices.includes(17)&&indices.includes(39));
  assert.deepEqual(indices,[...new Set(indices)].sort((a,b)=>a-b));
  assert.deepEqual(sheetIndices([0,.2],[0,.3],[]),[0,1]);
  assert.throws(()=>validateV3Ending({ms:'Kalau anda dah bekerjasama',zh:'合作'}));
}
async function integrationChecks(root:string) {
  const dir=uploadDir();
  assert(dir.startsWith(root+'/'));
  await mkdir(dir,{recursive:true});
  const path=join(dir,'v3-fixture.mp4');
  const ff=(args:string[])=>execFileSync(ffmpegBin(),['-nostdin','-v','error',...args]);
  ff(['-f','lavfi','-i','color=gray:s=180x320:r=30:d=12','-f','lavfi','-i','sine=duration=12',
    '-vf',"drawbox=c=white:t=fill:enable='gte(t,2)',drawgrid=w=48:h=48:t=2:c=black@0.5",'-c:v','libx264','-c:a','aac',path]);
  for(const fps of [3,5] as const){
    const movie=await encodeMovie(path,[.103,2.613],fps,signal);
    const repeat=await encodeMovie(path,[.103,2.613],fps,signal);
    assert.equal(hashBody(movie.bytes), hashBody(repeat.bytes));
    assert.deepEqual(movie.pts, repeat.pts);
    const {streams}=JSON.parse(execFileSync(ffprobeBin(),['-v','error','-show_streams','-of','json','pipe:0'],
      {input:movie.bytes,encoding:'utf8'}));
    assert.equal(Number(streams[0].nb_frames),movie.pts.length);
    assert(Math.abs(Number(streams[0].duration)-2.51)<.001);
    assert(Math.abs(Number(streams[1].duration)-2.51)<.002);
  }
  // A short clip cannot expose early mux flushes during the encoder's lookahead.
  const longPath = join(dir, 'long.mp4');
  ff(['-f','lavfi','-i','testsrc2=s=90x160:r=30:d=32','-f','lavfi','-i','sine=duration=32',
    '-c:v','libx264','-c:a','aac',longPath]);
  const longMovie = () => encodeMovie(longPath, [0,32], 3, signal);
  assert.equal(hashBody((await longMovie()).bytes), hashBody((await longMovie()).bytes));
  const wide=join(dir,'wide.mp4');
  ff(['-f','lavfi','-i','color=s=320x180:r=30:d=1','-c:v','libx264',wide]);
  const rotated=join(dir,'rot.mp4');
  ff(['-display_rotation','90','-i',wide,'-c','copy',rotated]);
  assert.equal((await detectCuts(wide,[0,1],signal)).degraded,'unsupported_aspect');
  assert.equal((await detectCuts(rotated,[0,1],signal)).degraded,undefined);
  assert.equal((await detectCuts(path,[0,4],signal,1)).degraded,'timeout');
  assert.equal((await detectCuts(path,[0,4],signal)).kept[0]?.original_s,2);
  assert.deepEqual(await detectCuts(path,[6,10],signal),{kept:[],candidates:[]});
  const hash=await sha256File(path);
  const source={id:'source',kind:'video' as const,src:'/media/uploads/v3-fixture.mp4',name:'v3-fixture.mp4',
    width:180,height:320,durationInFrames:360,sourceContentHash:hash};
  const images=await Promise.all(['product','cta'].map(async(id,i)=>{
    const file=join(dir,id+'.png');
    await sharp({create:{width:180,height:320,channels:3,background:i?'#fff':'#333'}}).png().toFile(file);
    return {id,kind:'image' as const,src:`/media/uploads/${id}.png`,name:id,width:180,height:320,durationInFrames:1,sourceContentHash:await sha256File(file)};
  }));
  const doc={...projectDoc(720,1280),assets:[source,...images]};
  const sentences=Array.from({length:6},(_,i)=>({text:`Ayat ${i} benar.`,start_seconds:.1+i*.6,end_seconds:.5+i*.6}));
  sentences.push({text:'Dibuang.',start_seconds:4.5,end_seconds:5});
  const words=sentences.flatMap(s=>s.text.split(' ').map((text,j)=>({text,start_seconds:s.start_seconds+j*.1,end_seconds:s.start_seconds+(j+1)*.1})));
  const previous:SourceTranscription={schema_version:1,operation_id:'00000000-0000-4000-8000-000000000000',provider:'fun-asr',model:FUNASR_MODEL,requested_language:'auto',
    detected_language:'ms',source_hash:hash,duration_seconds:12,fps:30,audio:ASR_AUDIO,status:'completed',requests_attempted:1,
    chunks:[{chunk_id:'one',offset_seconds:0,end_seconds:12,status:'completed',audio_bytes:10,audio_sha256:'a'.repeat(64),words,
      display_sentences:sentences,detected_language:'ms'}],words,conflicts:[],issues:[]};
  const d=await prepareV2SourceDossier({taskId:'fixture',projectId,previous,source,metrics:null,signal,needsStoryboard:true,singleTrack:true});
  const shortPath=join(dir,'short-shots.mp4');
  ff(['-f','lavfi','-i','color=black:s=180x320:r=30:d=8','-f','lavfi','-i','sine=duration=8',
    '-vf',"drawbox=c=white:t=fill:enable='between(t,3,3.799)+gte(t,7.766)'",'-c:v','libx264','-c:a','aac',shortPath]);
  const [short]=await prepareClips(shortPath,{...plan,selected_clips:[{...plan.selected_clips[0],window:[0,8]}]},d,signal);
  assert.equal(short.cuts.length,3);
  assert(short.coordinates.some(f=>f.seconds===3.4)&&short.coordinates.some(f=>f.seconds===7.8));
  assert.equal(short.coordinates.length,9);
  assert.deepEqual(short.directorExclude,short.coordinates.map(f=>f.id));
  const nearEnd=await prepareClips(shortPath,{...plan,selected_clips:[{...plan.selected_clips[0],window:[0,7.833]}]},d,signal);
  assert.deepEqual(nearEnd[0].cuts.map(c=>c.cut_id),['P1_C1','P1_C2','P1_C3']);
  assert.equal(nearEnd[0].detection.degraded,undefined);
  const mixed=[7.766667,.001,3,7.833,.005].map(original_s=>({...short.detection.kept[0],original_s}));
  const isolated=await strips(shortPath,'P1',[.001,7.833],signal,{candidates:mixed,kept:mixed});
  assert.deepEqual(isolated.cuts.map(c=>[c.cut_id,c.original_s]),[['P1_C1',3],['P1_C2',7.766667]]);
  assert.deepEqual(isolated.detection.kept,[mixed[2],mixed[0]]);
  assert.equal(isolated.detection.degraded,undefined);
  assert.equal((await sharp(isolated.grids[0]).metadata()).height,1024);
  const none=await strips(shortPath,'P1',[.001,7.833],signal,{candidates:mixed,kept:[mixed[1],mixed[3]]});
  assert.equal(none.detection.degraded,'cut_grid');
  const cards=join(dir,'cards.mp4');
  const stripes=['white','yellow','cyan','green','magenta','red','blue','black'].map((color,i)=>
    `drawbox=x=${i*22}:w=22:c=${color}:t=fill:enable='lt(t,2)'`);
  ff(['-f','lavfi','-i','color=black:s=180x320:r=30:d=4','-f','lavfi','-i','sine=duration=4',
    '-vf',[...stripes,"hue=s=0:enable='gte(t,1)'"].join(','),'-c:v','libx264','-c:a','aac',cards]);
  const [bars]=await prepareClips(cards,{...plan,selected_clips:plan.selected_clips.slice(0,1)},d,signal);
  assert(bars.coordinates.some(f=>f.seconds<1));
  assert(bars.coordinates.some(f=>f.seconds>=1&&f.seconds<2));
  assert(bars.coordinates.some(f=>f.seconds>=2));
  assert.deepEqual(bars.directorExclude,bars.coordinates.map(f=>f.id));
  const wideBars=join(dir,'wide-bars.mp4');
  const blocks=['green','magenta','red','blue'].map((color,i)=>`drawbox=x=${i*46}:w=46:c=${color}:t=fill`);
  ff(['-f','lavfi','-i','color=black:s=184x320:r=30:d=4','-f','lavfi','-i','sine=duration=4',
    '-vf',blocks.join(','),'-c:v','libx264','-c:a','aac',wideBars]);
  const [wideCard]=await prepareClips(wideBars,{...plan,selected_clips:plan.selected_clips.slice(0,1)},d,signal);
  assert(wideCard.coordinates.length>0);
  assert.deepEqual(wideCard.directorExclude,wideCard.coordinates.map(f=>f.id));
  const card=Buffer.from('<svg width="300" height="450"><path fill="red" d="M0 0h300v450H0z"/>'+
    '<path fill="blue" d="M100 0h100v450H100z"/></svg>');
  assert(await unsuitableForDirector(await sharp(card).png().toBuffer()));
  assert(await unsuitableForDirector(await sharp(card).jpeg().toBuffer()));
  const bright=Buffer.from('<svg width="240" height="400"><rect width="240" height="400" fill="white"/>'+
    '<circle cx="120" cy="160" r="48" fill="orange"/></svg>');
  assert(!await unsuitableForDirector(await sharp(bright).jpeg().toBuffer()));
  // Shaded vertical stripes have strong edges but are not a flat test card.
  const shaded=Buffer.from(`<svg width="171" height="304"><linearGradient id="g" x2="0" y2="1">
    <stop stop-color="white"/><stop offset="1" stop-color="#444"/></linearGradient>
    <rect width="171" height="304" fill="url(#g)"/>
    ${Array.from({length:6},(_,i)=>`<rect x="${30+20*i}" width="9" height="304" opacity="0.4"/>`).join('')}</svg>`);
  assert(!await unsuitableForDirector(await sharp(shaded).png().toBuffer()));
  const reversed=structuredClone(draft.segments[0]);
  reversed.frame_id=short.coordinates.at(-1)!.id;
  reversed.secondary_frame_id=short.coordinates[0].id;
  const body=JSON.parse(await finalBody(shortPath,[short],{segments:[reversed]},signal));
  const parts=body.contents[0].parts.slice(-4);
  assert(parts[0].text.includes('主帧 '+reversed.frame_id)&&parts[2].text.includes('备帧 '+reversed.secondary_frame_id));
  const brightness=async(i:number)=>(await sharp(Buffer.from(parts[i].inlineData.data,'base64')).stats()).channels[0].mean;
  assert(await brightness(1)>240&&await brightness(3)<15);
  const long={...previous,chunks:[{...previous.chunks[0],display_sentences:[{start_seconds:2,end_seconds:9,text:'Ayat panjang.'}]}]};
  const longRows=planV2Storyboard({transcription:long,frames:d.frames},5);
  assert.equal(longRows.length,5);
  const available=d.frames.filter(f=>f.seconds<longRows[0].range[1]);
  const last=available.at(-1)!;
  assert(!longRows[0].frames.some(f=>f.id===last.id));
  const excluded=new Set(d.frames.filter(f=>f!==last).map(f=>f.id));
  const cleanRows=planV2Storyboard({transcription:long,frames:d.frames},5,excluded);
  assert.deepEqual(cleanRows[0].frames,[last]);
  assert.deepEqual(cleanRows.slice(1),longRows.slice(1));
  assert.deepEqual(cleanRows.map(r=>r.range),longRows.map(r=>r.range));
  assert.deepEqual(longRows.flatMap(r=>r.sentences.map(s=>s.text)),d.sentences.map(s=>s.text));
  for(const pauses of [true,false]){
    const timed=Array.from({length:30},(_,i)=>{
      const start=pauses?Math.floor(i/6)*2.4+i%6*.2:i*.4;
      return {text:`w${i}`,start_seconds:start,end_seconds:start+(pauses ? .2 : .4)};
    });
    ['dis','chase','lem','bab'].forEach((word,i)=>{timed[i].text=word;});
    const raw=timed.map(w=>w.text).join(' ');
    const display_sentences=[{start_seconds:0,end_seconds:12,text:raw.replace('dis chase lem bab','dischase lembab')}];
    const asr:SourceTranscription={...previous,words:timed,chunks:[{...previous.chunks[0],words:timed,display_sentences}]};
    const makeRows=()=>planV2Storyboard({transcription:asr,frames:d.frames},5);
    const rows=makeRows();
    assert.deepEqual(rows.map(r=>r.id),['S1','S2','S3','S4','S5']);
    assert.equal(rows.flatMap(r=>r.sentences.map(s=>s.text)).join(' '),display_sentences[0].text);
    assert(rows.every(r=>r.frames.length&&r.sentences.length));
    const original=display_sentences[0].text;
    display_sentences[0].text=original.replace('lembab','lembap');
    const unmatched=makeRows();
    assert.equal(unmatched.flatMap(r=>r.sentences.map(s=>s.text)).join(' '),raw);
    assert.deepEqual(unmatched.map(r=>r.range),rows.map(r=>r.range));
    display_sentences[0].text=original;
    const sourceInfo={asset_id:'source',sourceContentHash:hash,duration_seconds:12,fps:30} as Parameters<typeof storyboardRows>[0];
    for(const disputed of [false,true]){
      if(disputed)asr.conflicts=[{range_seconds:[0,.1],chunk_ids:['one','two']}];
      const current=makeRows();
      assert.equal(current[0].uncertain,disputed);
      assert(current.slice(1).every(r=>!r.uncertain));
      const result=storyboardRows(sourceInfo,hostStoryboard(current));
      const analysis={source:sourceInfo,blueprintMode:'v3',source_transcription:asr,evidence:result.evidence} as Parameters<typeof verifyV2StoryboardRows>[0];
      const document={title:'Produk',source_sha256:hash,rows:result.rows};
      verifyV2StoryboardRows(analysis,document);
      const wrong=structuredClone(document);
      wrong.rows[0].claim_evidence_ids=wrong.rows[1].claim_evidence_ids;
      assert.throws(()=>verifyV2StoryboardRows(analysis,wrong),/sentence_binding_changed/);
      const claim=analysis.evidence.find(e=>e.evidence_id===document.rows[1].claim_evidence_ids[0])!;
      claim.source_range_seconds=rows[0].range;
      assert.throws(()=>verifyV2StoryboardRows(analysis,document),/original_excerpt_changed/);
    }
  }
  assert(!d.viewingMedia&&!d.sheets.length);
  assert.deepEqual(hostStoryboard(d.storyboardPlan).shots.map(s=>s.id),['S1','S2','S3','S4','S5']);
  assert.deepEqual(hostStoryboard(d.storyboardPlan),hostStoryboard(structuredClone(d.storyboardPlan)));
  assert.throws(()=>requireSource({...d,sentences:[]},hash));
  assert.throws(()=>requireSource({...d,transcription:{...previous,status:'failed'}},hash));
  const failed=await translateQuotes(plan,final,d,doc,async()=>{throw new GatewayFailure();});
  assert(failed.degraded&&failed.values['P1-S01'].endsWith('（译义待核）'));
  assert.equal(failed.values['P1-narration'],ms+'（译义待核）');
  const translated=['用同样的构图让人一眼看见区别。','再试一次，用一样大的画面对比。'];
  const translations=[...sentences.slice(0,6).map(w=>'译文 '+w.text),...translated];
  const api={provider:'openai',model:'fixture',apiMode:'responses',origin:'http://127.0.0.1:5173'} as const;
  const input=freezeProductionInput({projectId,sourceAssetId:source.id,product:{name:'Fixture',category:'uji'},brief:'离线测试',
    author:api,reviewer:api,blueprintMode:'v3',humanBlueprintReview:true,budget:panelProductionBudget(),voice:{provider:'minimax',voiceId:'test'},
    panelDelivery:{productAssetId:'product',ctaAssetId:'cta',productAssetHash:images[0].sourceContentHash,ctaAssetHash:images[1].sourceContentHash,
      bookends:'layered-v1',partnerEnding:'product_storyboard_pdf'}});
  assert.equal(input.protocolHash,protocolHash);
  assert.throws(()=>freezeProductionInput({...input,protocolHash:'other'}));
  assert(!blueprintRetries({...input,gatewayRecovery:'none'}));
  const task:ProductionTask={version:1,createdAt:1,updatedAt:1,sequence:0,taskId:'fixture',stage:'blueprint',input,projectId,status:'running',repairs:0,feedbackUsed:false,
    attempts:{model:0,tts:0,observation:0,review:0,render:0},effects:{},completed:{analysis:{at:1,artifact:{source_sha256:hash}}}};
  const noop=async()=>{};
  const stage={signal,...createProductionStageEffects(task,{save:noop,check:()=>{},published:noop,checkPause:noop})};
  let calls=0;
  const fake:typeof serialTransport=(s,allow,record)=>serialTransport(s,allow,record,{
    sleep:noop,now:Date.now,timeout:()=>signal,send:async text=>{
      const body=JSON.parse(text),parts=body.contents[0].parts;
      const payload=JSON.parse(parts[0].text);
      const {thinkingConfig,temperature,maxOutputTokens}=body.generationConfig;
      assert.equal(thinkingConfig.thinkingLevel,'LOW');
      const i=calls++;
      assert.equal(temperature,[.1,.55,.1,.1][i]);
      assert.equal(maxOutputTokens,[8192,12288,20480,6144][i]);
      if(!i)assert.equal(parts[1].inlineData.mimeType,'video/mp4');
      if(i===1||i===2){
        assert(!parts[0].text.includes('Dibuang'));
        assert.match(body.systemInstruction.parts[0].text,/callout_labels 禁止数字/u);
        const labels=body.generationConfig.responseSchema.properties.segments.items.properties.callout_labels;
        assert.match(labels.description,/只放在 narration_ms/u);
      }
      if(i===1)assert(!/window|original_s|clip_s|dropped_clips/u.test(parts[0].text));
      if(i===2){
        assert.deepEqual(payload.mentor,draft);
        assert.equal(payload.hires.length,4);
        for(const part of parts.slice(-8).filter((p:{inlineData?:unknown})=>p.inlineData)){
          const m=await sharp(Buffer.from(part.inlineData.data,'base64')).metadata();
          assert.deepEqual([m.width,m.height,m.chromaSubsampling],[576,1024,'4:4:4']);
        }
      }
      if(i===1)assert.deepEqual(payload.selected_clips,plan.selected_clips.map(({id,stage,cut_intent})=>({id,stage,cut_intent})));
      if(i===3){
        assert.equal(parts.length,1);
        assert.deepEqual(payload.slice(-2),final.segments.map(s=>({id:s.segment_id+'-narration',text:s.narration_ms})));
      }
      return ok([plan,draft,final,{translations}][i]);
    }});
  const {generation,dossier}=await runSingleTrack(task,stage,doc,path,hash,async()=>d,fake);
  assert.equal(calls,4);
  const noReplay=await runSingleTrack(task,stage,doc,path,hash,async()=>d,fake);
  assert.deepEqual(noReplay.generation,generation);
  assert.equal(calls,4);
  assert.deepEqual(task.blueprintCheckpoint?.final,final);
  assert(task.blueprintCheckpoint?.cutplan&&task.blueprintCheckpoint.mentor);
  // Reopen a durable S2 reservation through the real journal, not the completed-effect cache.
  const interrupted = structuredClone(task);
  const checkpoint = interrupted.blueprintCheckpoint!;
  delete checkpoint.final;
  delete checkpoint.translations;
  delete checkpoint.bodies!.final;
  delete checkpoint.bodies!.translation;
  const reservation = Object.values(interrupted.effects)[0];
  reservation.status = 'reserved';
  delete reservation.result;
  reservation.requests = reservation.requests!.slice(0, 2);
  checkpoint.requestCount = reservation.requests.length;
  const resume = (job: ProductionTask) => runSingleTrack(job, {
    signal, ...createProductionStageEffects(job, {save:noop, check:()=>{}, published:noop, checkPause:noop}),
  }, doc, path, hash, async()=>d, fake);
  const drifted = structuredClone(interrupted);
  drifted.blueprintCheckpoint!.bodies!.cutplan = '0'.repeat(64);
  await assert.rejects(resume(drifted), /v3_request_binding_changed/);
  assert.equal(calls, 4);
  calls = 2;
  const restored = await resume(interrupted);
  assert.equal(calls, 4);
  assert.deepEqual(restored.generation, generation);
  assert.deepEqual(Object.values(interrupted.effects)[0].requests?.map(r=>r.phase),
    ['cutplan','mentor','final','translation']);
  const unauthorized=structuredClone(task);
  unauthorized.input.gatewayRecovery='none';
  const owner=Object.values(unauthorized.effects)[0];
  owner.status='reserved';
  const initialRequest=owner.requests![0];
  owner.requests=[{...initialRequest,incompleteFirstAttempt:true,outcome:'invalid_payload',finishReason:'MISSING',elapsedMs:1}];
  const denied=createProductionStageEffects(unauthorized,{save:noop,check:()=>{},published:noop,checkPause:noop});
  await assert.rejects(denied.recordBlueprintRequest(owner.operationId,{...initialRequest,outcome:'pending',requestId:'again',attempt:2}),/retry_unauthorized/);
  assert.equal(owner.requests.length,1);
  unauthorized.input.gatewayRecovery='bounded';
  await assert.rejects(denied.recordBlueprintRequest(owner.operationId,{...initialRequest,outcome:'pending',bodySha256:'x',requestId:'other',attempt:2}),/retry_unauthorized/);
  await denied.recordBlueprintRequest(owner.operationId,{...initialRequest,outcome:'pending',requestId:'granted',attempt:2});
  assert.equal(owner.requests.length,2);
  const effect=Object.values(task.effects)[0];
  assert.deepEqual(blueprintProgress(task,false).completedPhases,['notes','draft','review']);
  const partial=structuredClone(task);
  delete partial.blueprintCheckpoint!.final;
  Object.values(partial.effects)[0].status='reserved';
  const progress=blueprintProgress(partial,true);
  assert('currentPhase' in progress&&progress.currentPhase==='review');
  assert.deepEqual(effect.requests?.map(r=>r.phase),['cutplan','mentor','final','translation']);
  assert(resumableBlueprint(task,{...effect,status:'reserved'}));
  assert(!sourceBlueprintCheckpoint({...task,input:{...input,blueprintMode:'v2',protocolHash:undefined}}));
  assert(!sourceBlueprintCheckpoint({...task,blueprintCheckpoint:{...task.blueprintCheckpoint!,schemaVersion:1}}));
  const [g,h]=generation.blueprint.groups;
  assert.deepEqual([g.stage,h.stage],['pain_or_hook','reassurance']);
  assert.deepEqual([g.narration_zh,h.narration_zh],translated);
  assert.equal(g.sentence_ids.length,6);
  assert.deepEqual(h.sentence_ids,[]);
  assert(g.quote_zh.startsWith('译文'));
  assert(generation.blueprint.mainline_zh!.length>50);
  assert(v2GroupErrors(g).length&&!v2GroupErrors(g,'v3').length);
  assert.equal(teachingMotionPlan(g,dossier.frames),undefined);
  assert(g.stateAnchors![1].seconds>2);
  // Keep the original 30 fps path and independently exercise a real 24 fps source on the same timeline.
  const path24 = join(dir, 'source24.mp4');
  ff(['-i',path,'-vf','fps=24','-c:v','libx264','-c:a','copy',path24]);
  const rate = execFileSync(ffprobeBin(), ['-v','error','-select_streams','v:0','-show_entries','stream=r_frame_rate',
    '-of','csv=p=0',path24], {encoding:'utf8'});
  assert.equal(rate.trim(), '24/1');
  const source24 = {...source, src:'/media/uploads/source24.mp4', name:'source24.mp4', sourceContentHash:await sha256File(path24)};
  const doc24 = {...doc, assets:[source24,...images]};
  const fps = doc24.timelines.find(t=>t.id===doc24.activeTimelineId)!.fps;
  assert.equal(fps, 30);
  const d24 = await prepareV2SourceDossier({taskId:task.taskId, projectId, source:source24, metrics:null, signal,
    previous:{...previous, fps:24, source_hash:source24.sourceContentHash}, needsStoryboard:true, singleTrack:true});
  const plan24 = structuredClone(plan);
  plan24.selected_clips[1].window[0] = 6.1;
  const clips24 = await prepareClips(path24, plan24, d24, signal);
  const quotes = await translateQuotes(plan24, final, d24, doc24, async()=>({translations}));
  function compile(note: string, labels = ['model A1','kod 05']) {
    const initial = structuredClone(draft);
    initial.segments[0].callout_labels = labels;
    const raw = {...structuredClone(final), segments:initial.segments, fact_edits:[], uncertainties:[speechNote]};
    raw.segment_audit[0].secondary_frame_check = note;
    raw.segment_audit[0].p0_action_and_occlusion_check = '型号 A1，色号 05'; // No fallback to action notes.
    raw.segment_audit[1].secondary_frame_check = '型号 A1，色号 05'; // Never borrow from P2.
    const checked = checkFinal(raw, checkMentor(initial, clips24), clips24);
    return compileBlueprint(plan24, clips24, checked, quotes, d24, fps, input.product);
  }
  const polluted=structuredClone(quotes);
  polluted.values['P1-narration']='固定机位拍三秒。';
  assert.throws(()=>compileBlueprint(plan24,clips24,final,polluted,d24,fps,input.product),/v3_invalid_group:P1/);
  const clear = '型号 A1 无明显遮挡，色号 05 未见冲突';
  const blocked=compile('无明显遮挡，型号 A1 被遮挡',['Lihat botol']).generation.blueprint.groups[0];
  assert.match(blocked.claim_boundary,/型号 A1 被遮挡/);
  assert(!blocked.stateAnchors![1].observation.includes('A1'));
  const adapted = compile(clear);
  const group24 = adapted.generation.blueprint.groups[0];
  assert.equal(group24.claim_boundary, speechNote.reason);
  assert.equal(adapted.generation.blueprint.groups[1].claim_boundary, '');
  assert.equal(group24.stateAnchors![1].observation, '型号 A1 无明显遮挡。色号 05 未见冲突');
  for (const note of ['型号 A1 被遮挡，色号 05 不可辨', '无明显遮挡但型号 A1 无法确认，色号 05 误写', '只有背景'])
    assert.throws(() => compile(note), /v3_invalid_group:P1:短标签的客观标识/);
  assert.throws(() => compile(clear, ['中文 label']), /不可含中文/);
  assert.throws(() => compile(clear, ['dua\nwarna']), /换行/);
  assert.throws(() => compile(clear, ['Dijamin cantik']), /保证/);
  const candidate24 = await adaptV2Blueprint({task, doc:doc24, source:source24, dossier:adapted.dossier,
    result:adapted.generation, signal});
  const {analysis, subject} = await checkedV2CopySubject(candidate24);
  assert.equal(analysis.source.fps, 24);
  assert.deepEqual(subject.units[0].lines[0].labels, ['model A1','kod 05']);
  const primary = analysis.evidence.find(e=>e.evidence_id==='U02-frame')!;
  assert.equal(primary.source_frame, 147);
  assert.equal(primary.time_seconds, 147 / 24);
  const view24 = await currentExecutionView(candidate24);
  const directed = directorFrames(candidate24, view24.packet.units[1]);
  assert.equal(directed.pool.find(f=>f.id===directed.main)?.seconds, 184 / 30);
  const reverse=structuredClone(final);
  Object.assign(reverse.segments[0],{frame_id:'F005',secondary_frame_id:'F001'});
  const filtered=[bars,clips24[1]];
  const flipped=compileBlueprint(plan24,filtered,reverse,quotes,d24,fps,input.product);
  const reverseDoc=await adaptV2Blueprint({task,doc:doc24,source:source24,...flipped,result:flipped.generation,signal});
  await checkedV2CopySubject(reverseDoc);
  const locked=directorFrames(reverseDoc,(await currentExecutionView(reverseDoc)).packet.units[0]).v2;
  assert.deepEqual(locked.teachingFrames?.map(f=>f.id),['F005','F001']);
  assert.deepEqual(locked.stateAnchors?.map(f=>f.id),['F005','F001']);
  assert.deepEqual(locked.windowFrames?.map(f=>f.id).sort(),['F001','F005']);
  const candidate=await adaptV2Blueprint({task,doc,source,dossier,result:generation,signal});
  const attempt=v2CopyAttempt(task);
  const bound=await bindV2CopyReceipt({doc:candidate,taskId:task.taskId,attempt,now:Date.now(),review:'revised'});
  assert(bound.gate.allowed);
  const missingSpeech=structuredClone(bound.doc);
  missingSpeech.clipMentorAnalysis.source_transcription!.words=[];
  await assert.rejects(checkedV2CopySubject(missingSpeech),/formal_asr/);
  assert(!await isSavedV2StageResult({...task,input:{...task.input,blueprintMode:'v2',protocolHash:undefined}},bound.doc,hash));
  assert(await isSavedV2StageResult(task,bound.doc,hash));
  assert(!(await translateQuotes(plan,final,d,bound.doc,async()=>assert.fail('cache missed'))).degraded);
  const edited=structuredClone(final);
  edited.segments[0].narration_ms+='!';
  let refreshes=0;
  const refreshed=await translateQuotes(plan,edited,d,bound.doc,async body=>{
    refreshes++;
    assert.deepEqual(JSON.parse(JSON.parse(body).contents[0].parts[0].text),[{id:'P1-narration',text:ms+'!'}]);
    return {translations:['用同样大小的画面对比！']};
  });
  assert.equal(refreshes,1);
  assert.equal(refreshed.values['P1-narration'],'用同样大小的画面对比！');
  assert.equal(refreshed.values['P2-narration'],translated[1]);
  for(const field of ['source','protocol','pending']){
    const stale=structuredClone(bound.doc);
    const a=stale.clipMentorAnalysis;
    if(field==='source')a.source.sourceContentHash='0'.repeat(64);
    if(field==='protocol')a.protocolHash='0'.repeat(64);
    if(field==='pending')Object.assign(a.blueprint[0],{internal_review:{current_script_candidate:'copy',
      copy:{lines:[{narration_ms:ms,zh:'译义待核'}]}}});
    const miss=await translateQuotes(plan,final,d,stale,async()=>{throw new GatewayFailure();});
    assert(miss.degraded&&miss.values['P1-narration'].endsWith('（译义待核）'));
  }
  const otherMode=structuredClone(bound.doc);
  delete otherMode.clipMentorAnalysis.blueprintMode;
  delete otherMode.clipMentorAnalysis.protocolHash;
  await assert.rejects(sharedProductionDocument(otherMode,bound.doc),/mode_mismatch/);
  await assert.rejects(alignUnstartedSharedBlueprint(otherMode,bound.doc),/mode_mismatch/);
  assert((await translateQuotes(plan,final,d,otherMode,async()=>{throw new GatewayFailure();})).degraded);
  const {packet}=await currentExecutionView(bound.doc);
  assert.notEqual(bodyBlueprintDigest(otherMode,packet),bodyBlueprintDigest(bound.doc,packet));
  const pair=g.stateAnchors!.map(({id,seconds})=>({id,seconds}));
  const extras=Array.from({length:5},(_,i)=>({id:`F10${i}`,seconds:.2+i*.4}));
  for(let count=2;count<=6;count++){
    const valid=structuredClone(bound.doc);
    const windowFrames=[...pair,...extras.slice(0,count-2)].sort((a,b)=>a.seconds-b.seconds);
    Object.assign((valid.clipMentorAnalysis.blueprint[0] as unknown as {v2:object}).v2,{windowFrames});
    await checkedV2CopySubject(valid);
  }
  for(const windowFrames of [pair.slice(0,1),[...pair,...extras],[...pair,{...pair[0],seconds:.4}],
    [...pair,{id:'F200',seconds:pair[0].seconds+.001}],extras,[...pair,{id:'F201',seconds:4}],
    [...pair,{id:'F202',seconds:3.999}],[...pair,{id:'F203',seconds:-.1}]]){
    const invalid=structuredClone(bound.doc);
    Object.assign((invalid.clipMentorAnalysis.blueprint[0] as unknown as {v2:object}).v2,{windowFrames});
    await assert.rejects(checkedV2CopySubject(invalid),/状态帧未绑定/);
  }
  for(const patch of [{secondary_frame_id:g.frame_id},{teachingFrames:[...pair].reverse()},{teachingFrames:extras},{sentence_ids:[]},{mainline_role:''},{quote_zh:''},{windowFrames:[]}]){
    const inconsistent=structuredClone(bound.doc);
    Object.assign((inconsistent.clipMentorAnalysis.blueprint[0] as unknown as {v2:object}).v2,patch);
    await assert.rejects(checkedV2CopySubject(inconsistent),/copy_validation/);
  }
  assert(v2GroupErrors({...g,narration_ms:'Tunggu 3 saat.'},'v3').length);
  const unbound=structuredClone(bound.doc);
  unbound.clipMentorAnalysis.source_transcription!.provider='fake' as 'fun-asr';
  await assert.rejects(checkedV2CopySubject(unbound),/formal_asr/);
  for(const unit of packet.units){
    const {pool,range,v2}=directorFrames(bound.doc,unit);
    assert(pool.length>=2&&pool.length<=5&&pool.every(f=>f.seconds>=range[0]&&f.seconds<range[1]));
    const anchors=v2.stateAnchors!;
    assert(anchors.every(a=>pool.some(f=>f.id===a.id)));
    assert(pool.filter(f=>!anchors.some(a=>a.id===f.id)).every(f=>f.seconds>=range[0]+.25&&f.seconds<=range[1]-.25));
  }
  const reviewDoc=structuredClone(bound.doc);
  const meta=(reviewDoc.clipMentorAnalysis.blueprint[0] as unknown as {v2:object}).v2;
  const points=[.301,.502,1.103,2.104,3.005,3.985];
  const windowFrames=points.map((seconds,i)=>({id:`F${i}`,seconds})).reverse();
  Object.assign(meta,{frame_id:'F4',secondary_frame_id:'F2',windowFrames});
  const expected=[.301,1.103,3.005,3.985];
  const board=planReviewBoards({value:reviewDoc,sha256:hash,hashMode:'project',assertUnchanged:async()=>{}});
  const rows=board.plans[0].rows.filter(r=>r.unit_id==='U01');
  assert.deepEqual(rows.map(r=>r.stage),['original','explanation']);
  for(const row of rows){
    assert.equal(row.replayFrames,undefined);
    assert.deepEqual(row.frames.map(f=>f.seconds),expected);
    for(const {key,seconds,frame} of row.frames){
      assert.equal(frame,Math.round(seconds*30));
      assert.equal(key,hashBody(`${hash}:${frame}:${seconds}`));
    }
  }
  assert.equal(v3ReviewFrames(otherMode.clipMentorAnalysis,'U01',[0,4],30,12),undefined);
  const altered=structuredClone(bound.doc);
  const first=altered.clipMentorAnalysis.blueprint[0] as unknown as {v2:{stateAnchors:{seconds:number}[]}};
  first.v2.stateAnchors[1].seconds+=.1;
  assert.notEqual(editorGroupFingerprint(altered,'U01'),editorGroupFingerprint(bound.doc,'U01'));
  assert.notEqual(bodyBlueprintDigest(altered,packet),bodyBlueprintDigest(bound.doc,packet));
  assert(!(await checkCopyProduction(altered,'clipmentor')).allowed);
  assert.equal((await blueprintTimingFindings(bound.doc,undefined)).size,0);
  for(const audience of ['existing_partner','new_contact'] as const){
    const changed=editedV3Ending(bound.doc,{audience,ms:'Cuba rakam versi anda.',zh:'请试拍自己的版本。',revision:'x',localCheckAt:1});
    await checkedV2CopySubject(changed);
    const copy=selectProductionAudience(changed,audience);
    const ending=deliverySectionsFromDoc(copy).find(x=>x.section_id===audience)!;
    assert.equal(ending.line.meaning_zh,'请试拍自己的版本。');
    if(audience==='new_contact')assert(isFixedRecruitmentPoster(ending));
    else assert.equal(ending.picture.layout?.kind,'product_storyboard');
    const scope={...input.panelDelivery!,audience};
    await assertPanelStoryboardReady(copy,scope,signal);
    assert.equal((await productionAttachmentSlots(copy,undefined,Date.now(),scope)).length,1);
    const pdf=await productionDeliverables(copy,undefined,Date.now(),scope);
    assert.equal(pdf.length,1);
    assert.equal(pdf[0].bytes.subarray(0,5).toString('ascii'),'%PDF-');
  }
  // Exercise the real project lease, persisted stage receipt, locked local edit and reload.
  await setStoredEntry('project:'+projectId,doc);
  const persisted=structuredClone(task);
  const initial=await blueprintStageWith(async()=>noReplay)(persisted,stage);
  assert(!initial.pause);
  persisted.projectRevision=String(initial.artifact.revision);
  persisted.stage='copy_review';
  const signed=await productionStageWorker(persisted,stage);
  const base=await loadOfflineStoredProject(projectId);
  assert(base&&base.revision===signed.artifact.revision);
  persisted.projectRevision=base.revision;
  persisted.editorDecisions={locks:{U01:editorGroupFingerprint(base.doc,'U01')!}};
  persisted.endingEdit={audience:'new_contact',ms:'Cuba rakam versi anda.',zh:'请试拍自己的版本。',revision:base.revision,localCheckAt:1};
  const local=await productionStageWorker(persisted,stage);
  const reread=await loadOfflineStoredProject(projectId);
  assert(reread&&reread.revision===local.artifact.revision&&reread.revision!==base.revision);
  assert.equal(deliverySectionsFromDoc(reread.doc).find(e=>e.section_id==='new_contact')?.line.meaning_zh,'请试拍自己的版本。');
  assert((await checkCopyProduction(reread.doc,'clipmentor')).allowed);
  const validation=reread.doc.clipMentorAnalysis!.production_copy_review!.blueprint_validation!;
  assert.deepEqual(validation.editor_endings,['new_contact']);
  assert.equal(validation.editor_units,undefined);
  assertEditorLocks(reread.doc,persisted);
  assert.equal(calls,4);
  const editor=await openHeadlessEditor({projectId,runId:'fixture',origin:api.origin,review:api,stageEditWrites:true,
    persistence:new MemoryPersistence(bound.doc),browserConnected:()=>false,effect:async()=>assert.fail('unexpected effect')});
  try {
    const locked=editorGroupFingerprint(bound.doc,'U01')!;
    assert(locked);
    const line={id:'U02',action:'set_copy_candidate',expectedRevision:bound.doc.clipMentorAnalysis.revision,
      reason:'采用原句',actor:{operator:'operator',executor:'host',instruction:'原句',identity:'local_declared_not_authenticated'},
      record:{line_id:'U02-narration',narration_ms:ms+' Cuba lagi.',zh:'本句中文大意待核对。'}};
    const edit=prepareTeachingEdit(editor.getDoc(),line,[{unitId:'U02',lineId:line.record.line_id,action:'set_copy_candidate',location:'本组口播'}]);
    assert(!('failure' in edit));
    const saved=await editor.execute('revise_clipmentor_analysis',edit.write,'literal');
    assert(saved&&typeof saved==='object'&&'ok' in saved&&saved.ok===true,JSON.stringify(saved));
    edit.assertWrite(editor.getDoc());
    assertEditorLocks(editor.getDoc(),{...task,editorDecisions:{locks:{U01:locked}}});
    const reviewed=await bindV2CopyReceipt({doc:editor.getDoc(),taskId:task.taskId,attempt:{...attempt,stage:'copy_review'},
      now:Date.now(),review:'editor_checked',editorUnits:['U02']});
    assert(reviewed.gate.allowed);
  }finally{await editor.close();}
}
export async function verifyV3(scratch:string) {
  assert.equal(hashBody(await readFile(new URL('./protocol-v3.8.json',import.meta.url))),protocolHash);
  protocolChecks();
  await transportChecks();
  await integrationChecks(scratch);
  console.log('V3 contracts passed · sensor, media, frozen protocol, transport, checkpoint, ASR, two audiences, local review');
}
