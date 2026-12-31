import {V2PayloadError,V2TransportError} from '../clipmentor/v2-model-request';
import {blueprintRetries} from '../clipmentor/v2-stage-checkpoints';
import {setKeys} from '../keystore';
import {missingAsrKey} from '../clipmentor/funasr-config';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import sharp from 'sharp';
import {ASR_AUDIO, FUNASR_MODEL} from '../../shared/clipmentor-asr';
import {sha256File} from '../../shared/node-content-hash';
import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import {projectDoc} from '../external-agent/offline-runtime.verify-fixtures';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {ffmpegBin} from '../media-binaries';
import {resolveUploadFile, uploadDir} from '../media-dir';
import {assertCreatorDocumentPdf} from '../clipmentor/creator-storyboard-pdf';
import {verifyCreatorStoryboardEvidence} from '../clipmentor/creator-storyboard';
import {creatorDocumentFromSourceAsset} from '../clipmentor/creator-storyboard-document';
import {renderDeliveryLayoutFrames} from '../clipmentor/delivery-layout-frames';
import {productionAttachmentSlots, productionDeliverables} from '../clipmentor/production-deliverables';
import {createProductionPanel} from '../clipmentor/production-panel';
import {panelDeliveryIssues, verifyPanelPartnerCard} from '../clipmentor/production-panel-delivery';
import {panelBlueprintRequirementsDigest} from '../clipmentor/production-review-requirements';
import {advanceProductionTask, createProductionTask} from '../clipmentor/production-task';
import {productionTaskStore} from '../clipmentor/production-task-store';
import type {BlueprintRequest, ProductionTask, StageWorker} from '../clipmentor/production-types';
import {runV2BlueprintStage,v2RevisionForTask} from '../clipmentor/stage-v2-blueprint';
import {generateV2Blueprint, type V2Blueprint, type V2Generation, type V2Group} from '../clipmentor/v2-blueprint-generator';
import {adaptV2Blueprint, bindV2CopyReceipt} from '../clipmentor/v2-doc-adapter';
import type {V2SourceDossier} from '../clipmentor/v2-source-dossier';
import {v2SourceSentences} from '../clipmentor/v2-source-sentences';
import {planV2Storyboard} from '../clipmentor/v2-storyboard-plan';
import {extractStoryboardSamples,storyboardSampleFile,storyboardSampleHash} from '../clipmentor/storyboard-frame-samples';
import {currentDraftRetry, draftEffectKey, blueprintRecovery, retryDraftName} from '../clipmentor/blueprint-draft-retry';
import {runV2StoryboardEffect} from '../clipmentor/v2-storyboard-effect';
import {verifyV2StoryboardBoundaries} from '../clipmentor/v2-storyboard-boundaries.verify-suite';
import {setStoredEntry} from './project-store';

export async function verifyV2PanelReview() {
  await verifyV2StoryboardBoundaries();
  const projectId = 'v2-ordinary-review';
  const directory = uploadDir();
  await mkdir(directory, {recursive:true});
  const sourceName = projectId + '.mp4', sourceFile = join(directory, sourceName);
  execFileSync(ffmpegBin(), ['-v','error','-f','lavfi','-i','color=c=red:s=96x160:r=30',
    '-t','9.1','-c:v','libx264','-threads','1',sourceFile]);
  const source = {id:'v2-orig',src:'/media/uploads/'+sourceName,name:sourceName,kind:'video' as const,
    width:96,height:160,durationInFrames:273,sourceContentHash:await sha256File(sourceFile)};
  const still = async (id: string, background: string) => {
    const file = join(directory,id+'.png');
    await sharp({create:{width:96,height:160,channels:3,background}}).png().toFile(file);
    return {id,name:id,src:'/media/uploads/'+id+'.png',kind:'image' as const,
      width:96,height:160,durationInFrames:1,sourceContentHash:await sha256File(file)};
  };
  const [product, poster] = await Promise.all([still('v2-product','#0066aa'),still('v2-poster','#114400')]);
  await setStoredEntry('project:'+projectId,{...projectDoc(720,1280),assets:[{...source,clipMentorIntakeSlot:'source'},{...product,clipMentorIntakeSlot:'product'},{...poster,clipMentorIntakeSlot:'cta'}]});
  const scope = {productAssetId:product.id,productAssetHash:product.sourceContentHash,
    ctaAssetId:poster.id,ctaAssetHash:poster.sourceContentHash,bookends:'layered-v1' as const,
    partnerEnding:'product_storyboard_pdf' as const};
  const words = [{text:'Tengok warna ini.',start_seconds:.3,end_seconds:1.5},
    {text:'Saya tunjuk sekali lagi.',start_seconds:4.2,end_seconds:5.9}];
  const duration = 9.1;
  const capture = await mkdtemp(join(directory,'v2-review-frames-'));
  const frames = await (async()=>{
    try {
      const times=[0,1,4,5,8,9];
      const captured=await extractStoryboardSamples(sourceFile,capture,
        times.map(seconds=>'eq(n,'+seconds*30+')').join('+'),AbortSignal.timeout(10000));
      return Promise.all(captured.map(async({pts,seconds},index)=>({id:'F0'+index,seconds,frame:seconds*30,
        sample:{pts,seconds,sha256:storyboardSampleHash(await readFile(storyboardSampleFile(capture,index)))}})));
    }finally{await rm(capture,{recursive:true,force:true});}
  })();
  const dossier:V2SourceDossier = {transcription:{schema_version:1,operation_id:randomUUID(),provider:'fun-asr',
    model:FUNASR_MODEL,requested_language:'auto',detected_language:'ms',source_hash:source.sourceContentHash,
    duration_seconds:duration,fps:30,audio:ASR_AUDIO,status:'completed',requests_attempted:1,
    chunks:[{chunk_id:'chunk-1',offset_seconds:0,end_seconds:duration,status:'completed',audio_bytes:100,
      audio_sha256:'a'.repeat(64),words,display_sentences:words,detected_language:'ms'}],words,conflicts:[],issues:[]},
  sentences:v2SourceSentences(words,duration),
  frames,sheets:[],metrics:null};
  const firstGroup:V2Group = {stage:'hook',mainline_role:'用布面占满画面展示颜色',replay_window:[0,2],sentence_ids:['S01'],quote_zh:'看这个颜色。',
    frame_id:'F01',visible_action:'红色布面充满画面。',design_why_zh:'先让观众看清颜色。',claim_boundary:'只讲这张画面。',
    callout_labels:['Fokus pada warna'],visual_emphasis:{technique:'closeup_focus',detail:'定格布面和颜色。'},
    narration_ms:'Dia tunjuk warna itu dulu supaya penonton nampak warnanya.',narration_zh:'她先让观众看清颜色。'};
  const blueprint:V2Blueprint = {
    mainline_zh:'先让布面占满画面展示颜色，再重复展示让买家核对。',
    opening:{hook:{ms:'Nampak macam mana dia tunjuk warna ini?',zh:'看她怎么把这个颜色亮出来。'}},
    groups:[firstGroup,{...firstGroup,stage:'core_proof',mainline_role:'再次展示供买家核对颜色',replay_window:[4,6],sentence_ids:['S02'],frame_id:'F03',
      quote_zh:'我再示范一次。',design_why_zh:'再示范一次，让观众自己确认颜色。',
      narration_ms:'Dia ulang tunjuk warna itu supaya penonton dapat tengok sendiri.',narration_zh:'她又展示了一次这个颜色。'}],
    endings:{existing_partner:{ms:'Kongsi versi sendiri dengan kami.',zh:'和我们分享你自己拍的版本。'},
      new_contact:{ms:'Mesej kami untuk bincang kerjasama.',zh:'欢迎联系我们聊聊合作。'}},
  };
  const storyboardPlan=planV2Storyboard(dossier);
  const storyboard_shots=storyboardPlan.map(({id,frames})=>({id,frame_ids:frames.map(frame=>frame.id),
    shot_ms:'Warna merah memenuhi bingkai.'}));
  const storyboard_checks=storyboard_shots.map(({id,frame_ids})=>({id,frame_ids,verdict:'visible',replacement_ms:[]}));
  const teaching_checks=blueprint.groups.map((g,i)=>({group:i+1,filming_decision:'展示颜色',preserves_contrast:'保留对照',
    copy_check:'ok',mainline_fit:`缺少这一步就无法${g.mainline_role}`}));
  const validReview={teaching_checks,verdict:'retain',note:'fixture',blueprint,storyboard_checks};
  const baseGeneration={copyOnly:true,storyboardPlan,dossier,signal:AbortSignal.timeout(10000),
    product:{name:'Fixture',category:'fixture'},brief:'fixture'};
  await assert.rejects(generateV2Blueprint({...baseGeneration,request:async()=>({blueprint,storyboard_shots:[
    {...storyboard_shots[0],shot_ms:'Produk ini menghilangkan bau selama 24 jam.'},...storyboard_shots.slice(1),
  ]})}),/blueprint_storyboard_shot_invalid:R1/);
  await assert.rejects(generateV2Blueprint({...baseGeneration,request:async instruction=>{
    assert.match(instruction,/硬上限 200 字符（含空格）/u);
    return {blueprint,storyboard_shots:[
      {...storyboard_shots[0],shot_ms:'a'.repeat(201)},...storyboard_shots.slice(1),
    ]};
  }}),/blueprint_storyboard_shot_invalid:R1/);
  await assert.rejects(generateV2Blueprint({...baseGeneration,request:async(_instruction,input)=>{
    if(!('storyboard_shots' in (input as object)))return {blueprint,storyboard_shots};
    assert.deepEqual((input as {storyboard_shots:unknown}).storyboard_shots,storyboard_shots);
    return {...validReview,storyboard_checks:[{...storyboard_checks[0],verdict:'unsupported'},...storyboard_checks.slice(1)]};
  }}),/blueprint_storyboard_review_unverified:R1/);
  const polish=(copy:V2Blueprint)=>({groups:copy.groups.map(({narration_zh,narration_ms,design_why_zh,callout_labels},i)=>
    ({group:i+1,diagnosis:'ok',angle:i%2?'result_lead':'question_first',narration_zh,narration_ms,design_why_zh,callout_labels}))});
  const savedResult=await generateV2Blueprint({...baseGeneration,request:async(_instruction,input)=>
    'groups' in (input as object)?polish(blueprint):'storyboard_shots' in (input as object)?validReview:{blueprint,storyboard_shots}});
  const journal=new Map<string,unknown>();
  const stage={
    hasEffect:(_kind:unknown,key:string)=>journal.has(key),
    async effect<T>(_kind:unknown,key:string,work:(id:string)=>Promise<T>):Promise<T>{
      if(!journal.has(key))journal.set(key,structuredClone(await work(key)));
      return structuredClone(journal.get(key)) as T;
    },
  };
  await runV2StoryboardEffect(stage,source.sourceContentHash,async()=>dossier,async()=>savedResult);
  const noReplay=async()=>{throw Error('unexpected replay after completed effect');};
  const resumed=await runV2StoryboardEffect(stage,source.sourceContentHash,noReplay,noReplay);
  assert.deepEqual(resumed.dossier.transcription,dossier.transcription);
  assert.equal('sheets' in resumed.dossier,false);
  const previous:V2Generation={blueprint,review:savedResult.review,generationRetries:0};
  journal.set('blueprint-v2',previous);
  const recoveryPhases:string[]=[];
  const recovered=await runV2StoryboardEffect(stage,source.sourceContentHash,async()=>dossier,async(_,frozen)=>{
    assert.deepEqual(frozen,previous);
    return generateV2Blueprint({...baseGeneration,frozenBlueprint:frozen,request:async(_instruction,input,schema,_images,phase)=>{
      recoveryPhases.push(phase);
      if('storyboard_shots' in (input as object)){
        assert.equal('blueprint' in (input as object),false,'the saved copy does not enter the storyboard-only review');
        assert.equal('blueprint' in (schema as {properties:object}).properties,false,'the reviewer has no copy field to rewrite');
        return {note:validReview.note,storyboard_checks:validReview.storyboard_checks};
      }
      assert.equal('source' in (input as object),false,'saved copy is not submitted for regeneration');
      return {storyboard_shots};
    }});
  });
  assert.deepEqual(recoveryPhases,['draft','review']);
  assert.deepEqual(recovered.generation.blueprint,blueprint);
  assert.deepEqual(await runV2StoryboardEffect(stage,source.sourceContentHash,noReplay,noReplay),recovered);
  let origin = '', pending: ProductionTask[] = [], requests = 0;
  let reading:'long'|'offline'|'normal'='long', auditions=0;
  const audition = async (text:string) => {
    auditions++;
    if(reading==='offline')throw Error('local voice offline');
    const seconds = reading==='long'||text.includes('terlalu panjang') ? 9 : 2;
    const bytes=Buffer.alloc(44+16000*seconds);
    bytes.write('RIFF'); bytes.write('WAVEfmt ',8); bytes.writeUInt32LE(16,16);
    bytes.writeUInt16LE(1,20); bytes.writeUInt32LE(16000,28); bytes.write('data',36); bytes.writeUInt32LE(bytes.length-44,40);
    return bytes;
  };
  const newPanel = () => createProductionPanel(task=>pending.push(task),()=>false,undefined,undefined,undefined,undefined,undefined,audition);
  let panel = newPanel();
  const server = createServer((req,res)=>{
    const query = new URL(req.url!,origin).searchParams;
    void panel(projectId,origin,query,req,res,async()=>{
      const chunks = [];
      for await(const chunk of req) chunks.push(chunk);
      return JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
    }).catch(error=>{res.statusCode=500;res.end(String(error));});
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  assert(address&&typeof address==='object');
  origin = 'http://127.0.0.1:'+address.port;
  const request = (query: Record<string,string>,body?: object) => fetch(origin+'/?'+new URLSearchParams(query),{
    method:body?'POST':'GET',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{}),
  });
  const state = async () => (await (await request({view:'panel'})).json()).task;
  async function verifyBlueprintProgress(probe:ProductionTask,hash:string){
    probe.stage='blueprint';
    probe.status='running';
    let active=true, deferred=false;
    panel=createProductionPanel(()=>assert.fail('GET must not dispatch'),()=>active,undefined,undefined,undefined,()=>deferred);
    const readProgress=async()=>{
      await productionTaskStore.save(probe);
      const view=await state();
      assert.equal(view.taskId,probe.taskId);
      return view.blueprintProgress;
    };
    const started=Date.now()-45_000;
    const first={phase:'notes',route:'r2',requestId:'first',attempt:1,outcome:'pending',startedAt:new Date(started).toISOString()} as const;
    const model={kind:'model',status:'reserved',operationId:'original'} as const;
    const originalKey=draftEffectKey(probe,'blueprint-v2');
    probe.effects[originalKey]={...model,requests:[first]};
    const initialProgress=await readProgress();
    assert.equal(initialProgress.currentPhase,'notes');
    assert.equal(initialProgress.phaseStartedAt,started);
    assert(initialProgress.serverNow>=started+45_000);
    probe.effects[originalKey].requests!.push({...first,route:'inline_video',requestId:'hedge',
      attempt:2,startedAt:new Date(started+40_000).toISOString()});
    const hedged=await readProgress();
    assert.equal(hedged.phaseStartedAt,started);
    assert.equal((await state()).blueprintProgress.phaseStartedAt,started,'refresh keeps first dispatch');
    assert.deepEqual(Object.keys(hedged).sort(),['completedPhases','currentPhase','phaseStartedAt','serverNow']);
    const saved:NonNullable<ProductionTask['blueprintCheckpoint']>={schemaVersion:1,source_sha256:hash,
      operationId:model.operationId,requestCount:2,trace:[]};
    probe.blueprintCheckpoint=saved;
    probe.effects[originalKey].requests!.forEach(row=>{row.outcome='response_parsed';});
    // Projections only inspect presence. Do not supply any real model text.
    Object.assign(saved,{notes:{}});
    assert.deepEqual(await readProgress(),{currentPhase:'draft',completedPhases:['notes']});
    Object.assign(saved,{draft:{},polish:{},review:{}});
    const all=['notes','draft','polish','review'];
    assert.deepEqual(await readProgress(),{completedPhases:all});
    probe.effects[originalKey]={...model,status:'failed'};
    probe.blueprintDraftRetry={originalName:'blueprint-v2',priorOperationId:model.operationId,effectName:retryDraftName,authorizedAt:Date.now()};
    assert.deepEqual(await readProgress(),{completedPhases:['notes'],currentPhase:'draft'},'retry not reserved yet');
    const retryKey=draftEffectKey(probe,retryDraftName);
    probe.effects[retryKey]={...model,operationId:'retry',requests:[{...first,phase:'draft',route:'frames'}]};
    const retried=await readProgress();
    assert.deepEqual(retried.completedPhases,['notes']);
    assert.equal(retried.currentPhase,'draft');
    assert.equal(retried.phaseStartedAt,started);
    saved.schemaVersion++;
    assert.deepEqual((await readProgress()).completedPhases,[]);
    saved.schemaVersion--;
    saved.source_sha256='wrong';
    assert.deepEqual((await readProgress()).completedPhases,[]);
    saved.source_sha256=hash;
    delete probe.blueprintDraftRetry;
    probe.feedbackUsed=true;
    probe.repairs++;
    assert.deepEqual(await readProgress(),{completedPhases:['notes'],currentPhase:'draft'},'previous epoch cannot own this repair');
    const revised=draftEffectKey(probe,'blueprint-v2-revise-copy');
    probe.effects[revised]={...model,operationId:'revision'};
    delete saved.notes;
    assert.deepEqual(await readProgress(),{completedPhases:[],currentPhase:'draft'},'copy-only skips notes');
    Object.assign(saved,{notes:{}});
    probe.effects[revised].requests=[{...first,phase:'polish',route:'frames'}];
    assert.equal((await readProgress()).currentPhase,'polish');
    saved.operationId='revision';
    delete saved.review;
    assert.deepEqual(await readProgress(),{currentPhase:'review',completedPhases:all.slice(0,3)});
    probe.effects[revised].requests!.push({...first,phase:'review',route:'frames'});
    assert.equal((await readProgress()).phaseStartedAt,started);
    active=false;
    assert.deepEqual(await readProgress(),{completedPhases:all.slice(0,3)},'stopped worker is not running');
    probe.status='queued';deferred=true;
    assert.deepEqual(await readProgress(),{completedPhases:all.slice(0,3)});
    probe.status='blocked';deferred=false;
    assert.deepEqual(await readProgress(),{completedPhases:all.slice(0,3)});
    probe.effects[revised].status='failed';
    assert.deepEqual(await readProgress(),{completedPhases:all.slice(0,3)});
    probe.stage='copy_review';
    assert.equal(await readProgress(),undefined);
    console.log('Batch 3 panel PASS · HTTP phase/status boundaries, source/version, retry/repair isolation, notes gap, hedge and refresh clock');
  }
  const artifact = async (current:ProductionTask, stageSignal:AbortSignal) => {
    const saved = (await loadOfflineStoredProject(projectId))!;
    let candidate = saved.doc;
    let review:'retained'|'revised'|'unavailable' = 'retained';
    if(current.stage==='blueprint'){
      const revision = await v2RevisionForTask(current,candidate);
      const draft = structuredClone(blueprint);
      if(revision)draft.groups[1].narration_zh='她又把颜色亮给大家看。';
      const result = await generateV2Blueprint({copyOnly:true,dossier,revision,product:current.input.product,brief:current.input.brief,
        storyboardPlan:planV2Storyboard(dossier),
        signal:stageSignal,request:async(_instruction,input)=>{
          requests++;
          if ('groups' in (input as object)) return polish(draft);
          if('storyboard_shots' in (input as object)){
            const {storyboard_shots}=input as {storyboard_shots:Array<{id:string;frame_ids:string[]}>};
            return {teaching_checks,verdict:'retain',note:'fixture',blueprint:draft,
              storyboard_checks:storyboard_shots.map(({id,frame_ids}) => id === 'R2'
                ? {id,frame_ids,verdict:'corrected',replacement_ms:['Latar merah kelihatan pada skrin.']}
                : {id,frame_ids,verdict:'visible',replacement_ms:[]})};
          }
          const {storyboard_frames}=input as {storyboard_frames:Array<{id:string;frame_ids:string[]}>};
          return {blueprint:draft,storyboard_shots:storyboard_frames.map(({id,frame_ids}) => ({
            id,frame_ids,shot_ms:id === 'R2' ? 'Tangan kanan muncul di skrin.' : 'Warna merah memenuhi bingkai.',
          }))};
        }});
      candidate = await adaptV2Blueprint({doc:candidate,task:current,source,dossier,result,revision,signal:stageSignal});
      review = result.review.status;
    }
    const bound = await bindV2CopyReceipt({doc:candidate,taskId:current.taskId,now:1,review});
    assert(bound.gate.allowed);
    await setStoredEntry('project:'+projectId,bound.doc);
    const revision = (await loadOfflineStoredProject(projectId))!.revision;
    const digest = bound.doc.clipMentorAnalysis!.production_copy_review!.content_digest;
    return {artifact:{revision,blueprint_digest:digest,requirementsDigest:panelBlueprintRequirementsDigest(null),
      gate:bound.gate,authorSelfCheck:'passed',panelDeliveryVerified:true,
      teaching_baseline_digest:digest,author_self_check_source_digest:source.sourceContentHash}};
  };
  const worker:StageWorker = (current,ctx) => artifact(current,ctx.signal);
  const openBoard = async (view: {blueprintRevision:string;boardIdentity:string;boardPresentation?:string}) => {
    const query = {view:'panel_board',revision:view.blueprintRevision,boardIdentity:view.boardIdentity,
      ...(view.boardPresentation?{boardPresentation:view.boardPresentation}:{})};
    const response = await request(query);
    const html = await response.text();
    assert.equal(response.status,200,html.slice(0,350));
    return html;
  };
  function verifyReviewRecovery(blocked:ProductionTask, originalName:'blueprint-v2'|'blueprint-v2-revise-copy') {
    const task = structuredClone(blocked);
    const key = draftEffectKey(task,originalName);
    const prior = task.effects[key];
    prior.error = task.error = 'Error: blueprint_v2_validation:开场钩子不可自行填业绩数字';
    const saved:NonNullable<ProductionTask['blueprintCheckpoint']> = {
      schemaVersion:1,source_sha256:source.sourceContentHash,operationId:prior.operationId,requestCount:3,trace:[],
      polish:{checkedBlueprint:blueprint,unpolished:[]},
    };
    Object.assign(saved,{notes:{},draft:{}});
    task.blueprintCheckpoint = saved;
    const review:BlueprintRequest = {phase:'review',route:'frames',requestId:'review',attempt:1,
      startedAt:new Date().toISOString(),outcome:'timeout'};
    const parsed:BlueprintRequest = {...review,requestId:'standby',attempt:2,outcome:'response_parsed'};
    const expected = {kind:'retry',originalName,priorOperationId:prior.operationId};
    const failures:BlueprintRequest[] = [review,{...review,outcome:'request_failed'},{...review,outcome:'invalid_payload'},
      ...[408,429,500,503].map(status=>({...review,outcome:'http_error' as const,status}))];
    for (const failure of failures) {
      prior.requests = [failure,parsed];
      assert.deepEqual(blueprintRecovery(task),expected);
    }
    const ineligible:Array<BlueprintRequest[] | undefined> = [undefined,[],[parsed],[{...review,phase:'draft'}],
      [{...review,outcome:'http_error',status:400}],[{...review,outcome:'http_error'}]];
    for (const requests of ineligible) {
      prior.requests = requests;
      assert.equal(blueprintRecovery(task),undefined);
    }
    prior.requests = [review,parsed];
    for (const change of [{operationId:'stale'},{source_sha256:'wrong'},{schemaVersion:2},
      {notes:undefined},{draft:undefined},{polish:undefined},{review:savedResult}]) {
      assert.equal(blueprintRecovery({...task,blueprintCheckpoint:{...saved,...change}}),undefined);
    }
    assert.equal(blueprintRecovery({...task,blueprintCheckpoint:undefined}),undefined);
    assert.equal(blueprintRecovery({...task,error:'Error: different failure'}),undefined);
    assert.equal(blueprintRecovery({...task,effects:{...task.effects,[draftEffectKey(task,retryDraftName)]:prior}}),undefined);
    assert.equal(blueprintRecovery(task,Infinity),undefined);
    task.attempts.model = task.input.budget.model;
    assert.equal(blueprintRecovery(task),undefined);
    console.log('Review recovery PASS',originalName,'· transient review, checkpoint binding and retry limits');
  }
  const exerciseManualRetry = async (batch: ProductionTask, originalName:'blueprint-v2'|'blueprint-v2-revise-copy') => {
    const message = originalName === 'blueprint-v2' ? 'Blueprint draft HTTP 408' : 'Blueprint review HTTP 408';
    const initialCount = batch.attempts.model;
    await advanceProductionTask(batch,(_task,ctx)=>ctx.effect('model',originalName,async()=>{throw Error(message);}));
    const blocked = await productionTaskStore.load(projectId,batch.taskId);
    const originalKey = draftEffectKey(blocked,originalName);
    const original = structuredClone(blocked.effects[originalKey]);
    assert.equal(original.status,'failed');
    verifyReviewRecovery(blocked,originalName);
    const snapshot = await state();
    assert.equal(snapshot.canRetryBlueprintDraft,true);
    for (const retryable of ['Error: Blueprint draft HTTP 408','Error: Blueprint review HTTP 408','Error: Blueprint review request timed out','Error: Blueprint review HTTP 503',
      'Error: Blueprint notes HTTP 408','Error: Blueprint notes HTTP 503','Error: Blueprint notes HTTP 429',
      'Error: Blueprint notes SSE 502','Error: Blueprint notes request timed out','Error: blueprint_viewing_inputs_unavailable']) {
      const accepted = structuredClone(blocked);
      accepted.error = accepted.effects[originalKey].error = retryable;
      assert.deepEqual(blueprintRecovery(accepted),{kind:'retry',originalName,priorOperationId:original.operationId});
    }
    for (const other of ['Error: blueprint_payload_invalid','Error: Blueprint draft HTTP 400','Error: Blueprint review HTTP 400','Error: Blueprint notes HTTP 401','Error: blueprint_viewing_no_media']) {
      const rejected = structuredClone(blocked);
      rejected.error = rejected.effects[originalKey].error = other;
      assert.equal(blueprintRecovery(rejected),undefined);
    }
    const capped = structuredClone(blocked);
    capped.attempts.model = capped.input.budget.model;
    assert.equal(blueprintRecovery(capped),undefined);
    assert.equal(blueprintRecovery(blocked,Infinity),undefined);
    const action = {action:'retry_blueprint_draft',taskId:blocked.taskId,sequence:blocked.sequence};
    const replies = await Promise.all([request({view:'panel'},action),request({view:'panel'},action)]);
    assert.equal(replies.filter(reply=>reply.ok).length,1,(await Promise.all(replies.map(reply=>reply.text()))).join(' / '));
    assert.equal(pending.length,1);
    const authorized = pending.pop()!;
    let persisted = await productionTaskStore.load(projectId,authorized.taskId);
    assert.deepEqual(persisted.blueprintDraftRetry,authorized.blueprintDraftRetry);
    assert.deepEqual(currentDraftRetry(persisted)?.priorOperationId,original.operationId);
    assert.deepEqual(authorized.effects[originalKey],original);
    assert.equal(authorized.repairs,blocked.repairs);
    assert.deepEqual(authorized.editorDecisions,blocked.editorDecisions);
    assert.deepEqual(authorized.blueprintOpinions,blocked.blueprintOpinions);
    const failedAgain = structuredClone(persisted);
    failedAgain.status = 'blocked';
    failedAgain.error = original.error;
    assert.equal(blueprintRecovery(failedAgain),undefined);
    await advanceProductionTask(persisted, async () => { throw Error(missingAsrKey); });
    const interrupted = await state();
    assert.equal(interrupted.canResumeSourcePreparation,true);
    assert.equal(interrupted.canRetryBlueprintDraft,undefined);
    const resume = {action:'resume_source_preparation',taskId:authorized.taskId,sequence:interrupted.sequence};
    assert.equal((await request({view:'panel'},resume)).ok,true);
    assert.equal((await request({view:'panel'},resume)).ok,false);
    persisted = pending.pop()!;
    assert.deepEqual(persisted.blueprintDraftRetry,authorized.blueprintDraftRetry);
    assert.equal(persisted.attempts.model,initialCount+1);
    await advanceProductionTask(persisted,async(current,ctx)=>{
      if(current.stage==='blueprint') {
        assert.equal(currentDraftRetry(current)?.effectName,retryDraftName);
        await ctx.effect('model',retryDraftName,async()=>({accepted:true}));
      }
      return worker(current,ctx);
    });
    assert.equal(persisted.status,'awaiting_blueprint',persisted.error);
    assert.equal(persisted.attempts.model,initialCount+2);
    assert.deepEqual(persisted.effects[originalKey],original);
    assert.equal(persisted.effects[draftEffectKey(authorized,retryDraftName)].status,'completed');
    assert.equal((await state()).canRetryBlueprintDraft,undefined);
  };
  try {
    const author = {provider:'openai' as const,model:'fixture',apiMode:'responses' as const,origin};
    const fixture = {projectId,sourceAssetId:source.id,product:{name:'Fixture',category:'fixture'},
      brief:'fixture',panelDelivery:scope,voice:{provider:'minimax',voiceId:'fixture'},author,reviewer:author,
      humanBlueprintReview:true as const,budget:{model:8,review:2,observation:0,tts:4,render:2,maxElapsedMs:120_000,maxRepairs:3}};
    const task = await createProductionTask(fixture);
    task.stage='blueprint';
    task.projectRevision=(await loadOfflineStoredProject(projectId))!.revision;
    task.completed.analysis = {at:Date.now(),artifact:{source_sha256:source.sourceContentHash,revision:task.projectRevision}};
    await productionTaskStore.save(task);
    await advanceProductionTask(task,async()=>{throw Error(missingAsrKey);});
    const stopped = await productionTaskStore.load(projectId,task.taskId);
    const resume = {action:'resume_source_preparation',taskId:task.taskId,sequence:stopped.sequence};
    await setKeys({CLIPMENTOR_FUNASR_API_KEY:''});
    assert.equal((await state()).canResumeSourcePreparation,undefined);
    assert.equal((await request({view:'panel'},resume)).ok,false);
    await setKeys({CLIPMENTOR_FUNASR_API_KEY:'fixture-only',CLIPMENTOR_FUNASR_ENDPOINT:'https://test-workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'});
    assert.equal((await state()).canResumeSourcePreparation,true);
    assert.equal((await request({view:'panel'},resume)).ok,true);
    assert.equal((await request({view:'panel'},resume)).ok,false);
    const resumedTask=pending.pop()!;
    assert.equal(resumedTask.attempts.model,0);
    assert.equal(resumedTask.blueprintDraftRetry,undefined);
    await exerciseManualRetry(resumedTask,'blueprint-v2');
    const beforeBoard = await state();
    assert.equal(beforeBoard.canConfirmBlueprint,false,'V2 waits for picture evidence');
    assert.equal((await request({view:'panel'},{action:'produce_versions',revision:beforeBoard.blueprintRevision,
      boardIdentity:beforeBoard.boardIdentity,boardPresentation:beforeBoard.boardPresentation,blueprintReview:{scope:'whole_blueprint'}})).ok,false);
    assert.equal(pending.length,0);
    const longBoard=await openBoard(beforeBoard);
    assert.doesNotMatch(longBoard,/9\.00 秒|参考试读|代码校验|可确认本组/);
    assert.doesNotMatch(longBoard,/<section class="group" [^>]*data-review-level="red"/);
    const ready = await state();
    assert.equal(ready.canConfirmBlueprint,true);
    assert.ok(ready.editorGroups.every((g:{blockedReason?:string})=>!g.blockedReason));
    assert.equal(auditions,0,'V2 hands narration timing to assembly');
    reading='offline';
    panel=newPanel();
    assert.doesNotMatch(await openBoard(beforeBoard),/请先核清本句的读音时长/);
    assert.ok((await state()).editorGroups.every((g:{blockedReason?:string})=>!g.blockedReason));
    assert.equal((await state()).canConfirmBlueprint,true);
    assert.equal(auditions,0,'offline speech does not block V2');
    reading='normal';
    const html = await openBoard(beforeBoard);
    const initial = await state();
    assert.equal(initial.status,'awaiting_blueprint',(await productionTaskStore.load(projectId,task.taskId)).error);
    assert.equal(initial.canConfirmBlueprint,true);
    assert.ok(initial.editorGroups.every((g:{blockedReason?:string})=>!g.blockedReason));
    assert.equal(initial.canSubmitBlueprintOpinions,true);
    assert.notEqual(initial.finalBlueprintReview,true);
    assert.equal((await state()).sequence,initial.sequence);
    assert.equal(initial.boardIdentity,beforeBoard.boardIdentity);
    for (const [index, group] of blueprint.groups.entries()) {
      const section = html.split(`data-card="group-${index+1}"`)[1].split('</section>')[0];
      const card = section.match(/<h2><span>(.*?)<\/span>(.*?)<\/h2>/u);
      assert.equal(card?.[1],`第${index+1}组 · ${index===0?'钩子':'产品/效果展示'}`);
      const heading = card?.[2];
      assert.equal(heading,group.design_why_zh);
      assert.notEqual(heading,group.narration_zh);
      assert.ok(section.includes(group.narration_zh));
      assert.ok(!section.includes('原定教学目标'));
    }
    const saved = (await loadOfflineStoredProject(projectId))!.doc;
    assert.deepEqual(deliverySectionsFromDoc(saved).map(section=>section.section_id),
      ['performance_opening','existing_partner','new_contact']);
    const context = creatorDocumentFromSourceAsset(saved)!;
    assert.equal(context.rows[0].source_range_seconds[0],0);
    assert.equal(context.rows.at(-1)?.source_range_seconds[1],duration);
    assert.equal(context.rows.length,2);
    assert.equal(context.rows[1].shot_ms,'Latar merah kelihatan pada skrin.');
    for (const originalName of ['blueprint-v2','blueprint-v2-revise-copy'] as const) {
      journal.clear();
      journal.set(originalName,{failed:true});
      const grant = {originalName,priorOperationId:randomUUID(),effectName:retryDraftName,authorizedAt:Date.now()};
      const revision = originalName === 'blueprint-v2-revise-copy' ? {document:context,rejectedStoryboard:false} : undefined;
      const receipt = await runV2StoryboardEffect(stage,source.sourceContentHash,async()=>({...dossier,storyboardPlan}),
        async(_dossier,_frozen,reviewed)=>{
          if (revision) assert.deepEqual(reviewed?.shots.map(shot=>shot.shot_ms),context.rows.map(row=>row.shot_ms));
          else assert.equal(reviewed,undefined);
          return savedResult;
        },revision,grant);
      assert.deepEqual(journal.get(originalName),{failed:true});
      assert.deepEqual([...journal.keys()],[originalName,retryDraftName]);
      assert.deepEqual(await runV2StoryboardEffect(stage,source.sourceContentHash,noReplay,noReplay,revision,grant),receipt);
    }
    assert.deepEqual(panelDeliveryIssues(saved,scope),[]);
    assert(await verifyPanelPartnerCard(saved,scope,context));
    const partner = deliverySectionsFromDoc(saved).find(section=>section.section_id==='existing_partner')!;
    assert(partner.picture.layout?.kind==='product_storyboard' && partner.picture.asset_id!==product.id);
    const pixels = await renderDeliveryLayoutFrames(partner.picture,{resolve:resolveUploadFile,hash:sha256File});
    assert(html.includes(pixels[0].toString('base64')),'actual human board embeds the composition pixels');
    const slots = await productionAttachmentSlots(saved,undefined,0,scope);
    assert.deepEqual(slots.map(slot=>slot.assetId),[partner.picture.layout.attachment.asset_id]);
    const [pdf] = await productionDeliverables(saved,undefined,0,scope);
    assert.equal(pdf.mimeType,'application/pdf');
    await assertCreatorDocumentPdf(pdf.bytes,
      ['Masa','Shot / aksi','Fixture','Warna merah memenuhi bingkai.','Latar merah kelihatan pada skrin.',
        'Petikan suara asal: “Tengok warna ini. Saya tunjuk sekali lagi.”','Tiada dialog dalam julat ini.'],1);
    assert.deepEqual(context.rows.flatMap(row=>row.claim_evidence_ids),['V2-storyboard-C1','V2-storyboard-C2']);
    const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdfReader=getDocument({data:new Uint8Array(pdf.bytes),verbosity:0});
    try {
      const page=await (await pdfReader.promise).getPage(1);
      const {items}=await page.getTextContent();
      const text=items.map(item=>'str'in item?item.str:'').join(' ');
      assert.doesNotMatch(text,/当前商品|Fun-ASR|Bingkai rakaman asal|Tangan kanan muncul/u);
    } finally {
      await pdfReader.destroy();
    }
    const mismatched = structuredClone(saved);
    mismatched.clipMentorAnalysis!.source_transcription!.source_hash='1'.repeat(64);
    await assert.rejects(verifyCreatorStoryboardEvidence(mismatched),/v2_transcript_binding_changed/);
    const badClaim = structuredClone(saved);
    badClaim.clipMentorAnalysis!.evidence.find(row=>row.evidence_id===context.rows[0].claim_evidence_ids[0])!.text='Unbound claim.';
    await assert.rejects(verifyCreatorStoryboardEvidence(badClaim),/storyboard_original_excerpt_changed/);
    for (const key of ['shot_ms','information_ms'] as const) {
      const changed = structuredClone(saved);
      const document = structuredClone(context);
      document.rows[0][key] = 'Unbound creator document copy.';
      changed.assets.find(asset=>asset.id===source.id)!.props!.clipmentorCreatorStoryboard = document;
      await assert.rejects(verifyCreatorStoryboardEvidence(changed),/storyboard_document_v2_copy_changed/);
    }
    const original = await readFile(sourceFile);
    try {
      await writeFile(sourceFile,Buffer.concat([original,Buffer.from('tampered')]));
      await assert.rejects(verifyCreatorStoryboardEvidence(saved),/storyboard_original_source_changed/);
    } finally {
      await writeFile(sourceFile,original);
    }
    // Replay a review interruption on a real saved draft without changing the good fixture.
    const validTask = await productionTaskStore.load(projectId,task.taskId);
    const held = structuredClone(validTask);
    const incomplete=await bindV2CopyReceipt({doc:saved,taskId:held.taskId,now:1,review:'unavailable',issue:'transport'});
    await setStoredEntry('project:'+projectId,incomplete.doc);
    held.projectRevision=(await loadOfflineStoredProject(projectId))!.revision;
    const heldRevision=held.projectRevision;
    Object.assign(held.completed.blueprint!.artifact,{revision:heldRevision,gate:incomplete.gate});
    delete held.completed.copy_review;
    held.status='queued';
    await productionTaskStore.save(held);
    await advanceProductionTask(held,runV2BlueprintStage);
    const heldView=await state();
    assert.equal(heldView.status,'blocked');
    assert.equal(heldView.blueprintRevision,heldRevision,held.error);
    assert.equal(heldView.canConfirmBlueprint,false);
    assert.equal(heldView.canSubmitBlueprintOpinions,true);
    assert.match(heldView.blueprintMessage,/复核服务暂时未返回结果/);
    assert.doesNotMatch(await openBoard(heldView),/复核服务暂时未返回结果/);
    assert.ok((await state()).editorGroups.every((group:{canReplace:boolean})=>!group.canReplace));
    const response=await request({view:'panel'},{action:'revise_blueprint',revision:heldView.blueprintRevision,
      boardIdentity:heldView.boardIdentity,boardPresentation:heldView.boardPresentation,
      text:'请核对第二组说明。',feedbackTarget:{scope:'group',unitId:'U02'}});
    assert.equal(response.status,200,await response.clone().text());
    assert.equal(pending.pop()?.stage,'blueprint');
    await setStoredEntry('project:'+projectId,saved);
    validTask.sequence=(await productionTaskStore.load(projectId,task.taskId)).sequence;
    await productionTaskStore.save(validTask);
    const prematurelyFinal = await productionTaskStore.load(projectId,task.taskId);
    prematurelyFinal.blueprintRequests = {final:{offeredAt:Date.now()}};
    delete prematurelyFinal.input.panelDelivery!.partnerEnding;
    const historic=structuredClone(prematurelyFinal);
    const salesHash='a'.repeat(64);
    Object.assign(historic.input.panelDelivery!,{salesAssetHash:salesHash,creatorReference:{
      originalSha256:source.sourceContentHash,salesSha256:salesHash,revision:'v3',groups:[],
    }});
    await productionTaskStore.save(historic);
    assert.equal((await state()).inheritedBlueprint,undefined,'V2 never claims to have imported archived copy');
    prematurelyFinal.sequence=historic.sequence;
    const productOnly = structuredClone(saved);
    const first = productOnly.clipMentorAnalysis!.blueprint[0];
    const plan = first.internal_review as {picture:{delivery_sections:ReturnType<typeof deliverySectionsFromDoc>}};
    const oldPartner = plan.picture.delivery_sections.find(section=>section.section_id==='existing_partner')!;
    oldPartner.picture = {asset_id:product.id,src:product.src,sha256:product.sourceContentHash,description:'整张商品图'};
    const oldReceipt = await bindV2CopyReceipt({doc:productOnly,taskId:task.taskId,now:1,review:'retained'});
    await setStoredEntry('project:'+projectId,oldReceipt.doc);
    prematurelyFinal.projectRevision = (await loadOfflineStoredProject(projectId))!.revision;
    for (const stage of ['blueprint','copy_review'] as const) {
      Object.assign(prematurelyFinal.completed[stage]!.artifact,{revision:prematurelyFinal.projectRevision,
        blueprint_digest:oldReceipt.digest,teaching_baseline_digest:oldReceipt.digest});
    }
    await productionTaskStore.save(prematurelyFinal);
    const reopened = await state();
    assert.notEqual(reopened.finalBlueprintReview,true);
    assert.equal(reopened.canSubmitBlueprintOpinions,true);
    assert.equal(reopened.canConfirmBlueprint,false);
    await assert.rejects(productionAttachmentSlots(oldReceipt.doc,undefined,0,prematurelyFinal.input.panelDelivery),
      /required_delivery_output_unbound/);
    await openBoard(reopened);
    const opinion = await request({view:'panel'},{action:'revise_blueprint',revision:reopened.blueprintRevision,
      boardIdentity:reopened.boardIdentity,boardPresentation:reopened.boardPresentation,
      text:'请把第二组的说明写得更短。',feedbackTarget:{scope:'group',unitId:'U02'}});
    assert.equal(opinion.status,200,await opinion.clone().text());
    const [queued] = pending;
    assert.equal(queued.status,'queued');
    assert.equal(queued.stage,'blueprint');
    assert.deepEqual(queued.blueprintFeedbackUnitIds,['U02']);
    pending = [];
    await exerciseManualRetry(queued,'blueprint-v2-revise-copy');
    const beforeRevised = await state();
    assert.equal(beforeRevised.canConfirmBlueprint,false);
    assert.match(await openBoard(beforeRevised),/她又把颜色亮给大家看/);
    const revised = await state();
    assert.equal(revised.status,'awaiting_blueprint');
    assert.equal(revised.canConfirmBlueprint,true);
    assert.notEqual(revised.blueprintRevision,initial.blueprintRevision);
    assert.match(await openBoard(revised),/她又把颜色亮给大家看/);
    const regenerated = (await loadOfflineStoredProject(projectId))!.doc;
    assert.equal(deliverySectionsFromDoc(regenerated).find(section=>section.section_id==='existing_partner')?.picture.layout?.kind,
      'product_storyboard');
    assert.deepEqual(await productionAttachmentSlots(regenerated,undefined,0,queued.input.panelDelivery),slots);
    const editLine = async (operation:string,text?:string) => {
      const current=await state();
      return request({view:'panel'},{action:'edit_blueprint_group',taskId:current.taskId,sequence:current.sequence,
        revision:current.blueprintRevision,boardIdentity:current.boardIdentity,boardPresentation:current.boardPresentation,
        operation,unitId:'U02',lineId:'U02-narration',text});
    };
    const confirm = async () => {
      const current=await state();
      return request({view:'panel'},{action:'produce_versions',revision:current.blueprintRevision,
        boardIdentity:current.boardIdentity,boardPresentation:current.boardPresentation,blueprintReview:{scope:'whole_blueprint'}});
    };
    // Time passes during human review. The settled draft stays eligible, external work stays closed.
    const expired=await productionTaskStore.load(projectId,task.taskId);
    expired.createdAt-=86400000;
    expired.completed.blueprint!.at-=86400000;
    await productionTaskStore.save(expired);
    assert.equal((await state()).canConfirmBlueprint,true);
    assert.equal((await editLine('replace','Ayat terlalu panjang untuk gambar ini.')).status,200);
    assert.equal((await editLine('review')).ok,false,'picture evidence must be ready after an edit');
    const tooLong=await openBoard(await state());
    assert.doesNotMatch(tooLong,/9\.00 秒|参考试读/);
    assert.match(tooLong,/Ayat terlalu panjang untuk gambar ini\./);
    assert.equal(auditions,0);
    assert.equal((await state()).editorGroups.find((g:{id:string})=>g.id==='U02').canReview,true);
    assert.equal((await state()).canConfirmBlueprint,false);
    assert.equal((await confirm()).ok,false);
    const undo=await editLine('undo');
    assert.equal(undo.status,200,await undo.clone().text());
    assert.equal((await state()).blueprintRevision,revised.blueprintRevision);
    await openBoard(await state());
    assert.equal((await state()).canConfirmBlueprint,true);
    assert.equal((await editLine('replace','Dia tunjuk kereta merah supaya penonton nampak pintunya.')).status,200);
    await openBoard(await state());
    assert.equal((await editLine('review')).status,200);
    const checking=pending.pop()!;
    await advanceProductionTask(checking,runV2BlueprintStage);
    assert.equal(checking.status,'awaiting_blueprint',checking.error);
    assert.deepEqual(checking.attempts,expired.attempts);
    const receipt=(await loadOfflineStoredProject(projectId))!.doc.clipMentorAnalysis!.production_copy_review!;
    assert.equal(receipt.blueprint_validation?.light_review,'editor_checked');
    assert.deepEqual(receipt.blueprint_validation?.editor_units,['U02']);
    assert.doesNotMatch(await openBoard(await state()),/请确认讲解与画面相符/);
    assert.match((await state()).blueprintMessage,/请逐组确认讲解与画面相符/);
    assert.equal((await state()).canConfirmBlueprint,true);
    const confirmation = await confirm();
    assert.equal(confirmation.status,200,await confirmation.clone().text());
    const confirmed = await productionTaskStore.load(projectId,task.taskId);
    assert.deepEqual(confirmed.productionChildren?.map(item=>item.audience),['existing_partner','new_contact']);
    for (const {projectId:childId,audience} of confirmed.productionChildren!) {
      const child = (await loadOfflineStoredProject(childId))!.doc;
      assert.deepEqual(deliverySectionsFromDoc(child).map(section=>section.section_id),['performance_opening',audience]);
    }
    assert(confirmed.blueprintRequests?.final);
    assert.equal(requests,6,'one draft, review and polish on each of two rounds');
    assert.equal(pdf.sha256,createHash('sha256').update(pdf.bytes).digest('hex'));
    console.log('V2 panel: first opinions, scoped regeneration, human confirmation, both outputs and native storyboard PDF passed.');

    // Add newer blocked tasks only after the original task has passed its age and identity checks.
    for (const failure of [new V2TransportError('timeout','Blueprint notes request timed out'),
      new V2PayloadError('blueprint_response_invalid_json')]) {
      const failing=await createProductionTask({...fixture,gatewayRecovery:'bounded'});
      failing.stage='blueprint';
      failing.projectRevision=(await loadOfflineStoredProject(projectId))!.revision;
      failing.completed.analysis={at:Date.now(),artifact:{source_sha256:source.sourceContentHash,revision:failing.projectRevision}};
      await productionTaskStore.save(failing);
      const calls:string[]=[];
      await advanceProductionTask(failing,(current,ctx)=>ctx.effect('model','blueprint-v2',async()=>{
        await generateV2Blueprint({dossier:{...dossier,viewingMedia:{video:Buffer.from('fixture')}},
          product:current.input.product,brief:'',signal:ctx.signal,policy:{allowRetry:blueprintRetries(current.input)},
          request:async(_prompt,_input,_schema,_frames,phase)=>{calls.push(phase);throw failure;}});
        throw Error('unexpected downstream generation');
      }));
      const blocked=await productionTaskStore.load(projectId,failing.taskId);
      assert.deepEqual(calls,['notes','notes']);
      assert.equal(blocked.status,'blocked');
      assert.equal(blocked.completed.blueprint,undefined);
      assert.equal(blocked.effects[draftEffectKey(blocked,'blueprint-v2')].status,'failed');
      assert.doesNotMatch(JSON.stringify(blocked),/"viewingNotesDegraded":true/);
      assert.equal((await state()).canRetryBlueprintDraft,true,blocked.error);
    }
    console.log('Batch 1 panel PASS · notes timeout and invalid JSON each block after two rounds, no blueprint, recovery enabled');

    const probe=await createProductionTask(fixture);
    probe.completed.analysis=task.completed.analysis;
    await verifyBlueprintProgress(probe,source.sourceContentHash);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
  }
}
