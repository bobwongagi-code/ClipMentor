import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {MemoryPersistence, projectDoc, projectId} from '../external-agent/offline-runtime.verify-fixtures';
import type {ProjectDoc} from '../../src/editor/types';
import type {ClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {openHeadlessEditor} from './headless-editor';
import {productionAuthorToolExecutor} from './stage-author-tools';
import {analogyEvidenceWriteFailure} from './production-teaching-baseline';
import type {ProductionTask} from './production-task';
import baseline from './fixtures/judydoll-teaching-baseline-r9.json';

const fixture = process.env.CLIPMENTOR_OFFLINE_REFERENCE_REPLAY;
const saved: {doc:ProjectDoc;frameArgs:{assetId:string;seconds:number[]}} = fixture
 ? JSON.parse(await readFile(resolve(fixture),'utf8'))
 : {doc:{...projectDoc(),assets:[
  {id:baseline.source.asset_id,name:'Original',kind:'video',src:'/media/uploads/judydoll-fixture.mp4',durationInFrames:2020,
   sourceContentHash:baseline.source.sourceContentHash},
 ],clipMentorAnalysis:{...structuredClone(baseline),schema_version:1,analysis_id:'isolated-fixture',revision:9,
  import_origin:'isolated_fixture',audit:[],reviews:[]} as unknown as ClipMentorAnalysis},
 frameArgs:{assetId:'sour',seconds:[8.5,16.6,18,47.5,59.1,63,65,67.1]}};
const source = saved.doc.assets.find(asset=>asset.id.startsWith(saved.frameArgs.assetId))!;
let frameReads=0;
const persistence=new MemoryPersistence(saved.doc);
const opts={projectId,runId:'reference-replay',origin:'http://127.0.0.1:5199',
 review:{provider:'openai' as const,model:'fixture',origin:'http://127.0.0.1:5199',apiMode:'responses' as const},
 persistence,browserConnected:()=>false,stageEditWrites:true,
 effect:async<T>():Promise<T>=>{throw new Error('Offline replay must not dispatch effects');},
 fetch:async(url:URL|RequestInfo,init?:RequestInit)=>{
  assert.equal(new URL(String(url)).pathname,'/api/extract-frames');
  const body=JSON.parse(String(init?.body)) as {src:string;sourceTimesMs:number[]};
  assert.equal(body.src,source.src);
  frameReads++;
  return Response.json({frames:body.sourceTimesMs.map(sourceTimeMs=>({sourceTimeMs,base64:'AA=='}))});
 }};
const editor=await openHeadlessEditor(opts);
try{
 const actual=await editor.execute('view_asset_frames',saved.frameArgs,'recorded-shortened-call') as {assetId?:string;error?:string};
 assert.equal(actual.error,undefined,'saved shortened frame request must resolve the registered asset');
 assert.equal(actual.assetId,source.id);
 assert.equal(frameReads,1);
}finally{await editor.close();}

if(!fixture){
 const initial=structuredClone(saved.doc);
 const analysis=initial.clipMentorAnalysis!;
 const baseline=analysis.source_breakdown!;
 delete analysis.source_breakdown;
 analysis.points=[];
 analysis.blueprint=[];
 const {registerInitialBreakdown,ownsDraftBreakdownIndexes}=await import('../../src/clipmentor/initial-breakdown');
 const repeated=structuredClone(baseline);
 const shared=repeated.units[0].coverage[0];
 repeated.units[1].coverage.push({...shared,treatment:'visual_only',reason:'The second clip reuses the first comparison as context'});
 const projection=registerInitialBreakdown(analysis,repeated);
 assert(!('error' in projection));
 assert.equal(projection.points.filter(point=>point.point_id===shared.point_id).length,1);
 assert.deepEqual(projection.units.filter(unit=>unit.point_ids.includes(shared.point_id)).map(unit=>unit.unit_id),
  [repeated.units[0].unit_id]);
 assert(repeated.units[1].coverage.some(entry=>entry.point_id===shared.point_id),'preserve the repeated modern coverage');
 const store=new MemoryPersistence(initial);
 const session=await openHeadlessEditor({...opts,persistence:store,registerInitialBreakdown:true});
 try{
  const call={action:'set_source_breakdown',expectedRevision:analysis.revision,record:baseline,
   actor:{operator:'fixture',executor:'fixture',instruction:'Register the selected teaching once',identity:'local_declared_not_authenticated'},
   reason:'First source breakdown'};
  const invalid=structuredClone(call);
  invalid.record.segments[0].visible_evidence_ids=['unregistered-source-evidence'];
  assert((await session.execute('revise_clipmentor_analysis',invalid,'invalid-breakdown') as {error?:string}).error);
  assert.deepEqual(session.getDoc().clipMentorAnalysis,analysis);
  const unknownField=structuredClone(call);
  Object.assign(unknownField.record.units[0],{line_guidance:'belongs to the copy tool'});
  const unknownResult=await session.execute('revise_clipmentor_analysis',unknownField,'unknown-unit-field') as {
   error?:string;blocking_issues?:Array<{code:string;id:string}>;
  };
  assert.equal(unknownResult.error,'Resolve breakdown source/reference issues before saving');
  assert(unknownResult.blocking_issues?.some(issue=>issue.code==='unrecognized_unit_field'
   &&issue.id===baseline.units[0].unit_id+':line_guidance'));
  assert.deepEqual(session.getDoc().clipMentorAnalysis,analysis);
  const unrelated=structuredClone(call);
  const point=unrelated.record.points[0];
  const pointEvidence=unrelated.record.segments.filter(segment=>point.segment_ids.includes(segment.segment_id))
   .flatMap(segment=>[...segment.visible_evidence_ids,...segment.claim_evidence_ids,...segment.interpretation_evidence_ids]);
  const other=analysis.evidence.find(evidence=>!pointEvidence.includes(evidence.evidence_id))!;
  const partialScope=structuredClone(call);
  const first=partialScope.record.units[0];
  first.teaching_selection={decision:'拍清工具和位置',omission_loss:'看不出示范在哪一带',buyer_roles:['interest'],basis:'observed',
   creator_quality:{next_decision:'先选位置',narration_why:'看清落点',still_focus:'看工具边缘',
    analogy:{entry:'JD-application',evidence_ids:[other.evidence_id],application:'对比取景',difference:'仅描述本片可见区域'}}};
  const executeAuthor=productionAuthorToolExecutor({task:{stage:'analysis',input:{brief:'Review the complete source'}} as ProductionTask,
   editor:session,panelDraft:true,panelScope:undefined,pictureOnlyRepair:false,sourceObservationAllowed:false,
   source:analysis.source,hasQualifiedTeaching:()=>false,executeWithRecovery:session.execute,
   requestObservation:async()=>assert.fail('offline'),preparePanelAssets:async()=>assert.fail('offline'),
   checkAnalysisEvidence:record=>analogyEvidenceWriteFailure(session.getDoc(),record,false,ids=>[...ids])});
  const crossedScope=await executeAuthor('revise_clipmentor_analysis',{...partialScope,
   record:{...partialScope.record,review_scope:{kind:'full_source'}}},'host-owned-scope') as {blocking_issues?:Array<{code:string;id:string}>};
  assert(crossedScope.blocking_issues?.some(issue=>issue.code==='analogy_evidence_outside_unit'&&issue.id===first.unit_id));
  assert.deepEqual(session.getDoc().clipMentorAnalysis,analysis);
  point.teaching_basis={selling_point:'Visible choice',evidence_ids:[other.evidence_id],method:'Keep the product in frame',
   connection:'The buyer can recognize the product',must_capture:'Product',claim_limit:'Visible only',exemplar:'buyer-first',difference:'Same framing task'};
  assert.equal((await session.execute('revise_clipmentor_analysis',unrelated,'unrelated-breakdown') as {error?:string}).error,
   'breakdown_point_evidence_unbound');
  assert.deepEqual(session.getDoc().clipMentorAnalysis,analysis);
  const saved=await session.execute('revise_clipmentor_analysis',call,'single-breakdown') as {ok?:boolean;error?:string};
  assert.equal(saved.ok,true,saved.error);
  const next=session.getDoc().clipMentorAnalysis!;
  assert.deepEqual(next.source_breakdown,baseline);
  assert.deepEqual(next.evidence,analysis.evidence);
  assert.deepEqual(next.reviews,[]);
  assert.equal(next.revision,analysis.revision+1);
  assert.deepEqual(next.blueprint.map(unit=>unit.unit_id),baseline.units.map(unit=>unit.unit_id));
  assert(!next.blueprint.some(unit=>'internal_review' in unit),'teaching registration cannot author copy');
  assert(next.points.every(point=>point.status==='candidate'&&point.review_status==='pending'));
  await session.commit();
  const reread=await session.execute('read_clipmentor_analysis',{view:'source_breakdown'},'single-breakdown-read') as {revision:number};
  assert.equal(reread.revision,next.revision);
  // An editor can keep the last point on screen without assigning a third voice-over.
  const updated=structuredClone(baseline), auxiliary=updated.units.pop()!, host=updated.units.at(-1)!;
  host.coverage.push(...auxiliary.coverage.map(item=>({...item,treatment:'visual_only' as const,reason:'Show the item without an extra commentary'})));
  const refresh=await session.execute('revise_clipmentor_analysis',{...call,record:updated,expectedRevision:next.revision},'move-visual-only') as {ok?:boolean;error?:string};
  assert.equal(refresh.ok,true,refresh.error);
  await session.commit();
  const refreshed=session.getDoc().clipMentorAnalysis!;
  assert.deepEqual(refreshed.blueprint.map(unit=>unit.unit_id),updated.units.map(unit=>unit.unit_id));
  assert(refreshed.points.every(point=>point.unit_id!==auxiliary.unit_id));
  assert.deepEqual(refreshed.source_breakdown!.units.at(-1)!.coverage,host.coverage);
  const authored=structuredClone(refreshed);
  authored.blueprint[0].narration_budget_seconds=[2,4];
  assert.equal(ownsDraftBreakdownIndexes(authored),false);
  assert.equal(ownsDraftBreakdownIndexes({...refreshed,blueprint:refreshed.blueprint.map(u=>({...u,internal_review:{current_script_candidate:'saved'}}))}),false);
  assert.equal(ownsDraftBreakdownIndexes({...refreshed,audit:[...refreshed.audit,{...refreshed.audit.at(-1)!,action:'revise',target_id:refreshed.points[0].point_id}]}),false);
  assert.equal(ownsDraftBreakdownIndexes({...refreshed,points:refreshed.points.map(p=>({...p,review_status:'confirmed'}))}),false);
  const explicit=await session.execute('revise_clipmentor_analysis',{...call,action:'revise',collection:'blueprint',
   id:authored.blueprint[0].unit_id,record:authored.blueprint[0],expectedRevision:refreshed.revision},'author-budget') as {ok?:boolean;error?:string};
  assert.equal(explicit.ok,true,explicit.error);
  const protectedUpdate=await session.execute('revise_clipmentor_analysis',{...call,record:updated,
   expectedRevision:session.getDoc().clipMentorAnalysis!.revision},'keep-author-budget') as {ok?:boolean;error?:string};
  assert.equal(protectedUpdate.ok,true,protectedUpdate.error);
  assert.deepEqual(session.getDoc().clipMentorAnalysis!.blueprint,authored.blueprint);
 }finally{await session.close();}
}

// Exercise the actual server-tool bridge. Fetch is closed except for local
// frame extraction injected above. Production task and project stay isolated.
const {mkdtemp,rm,writeFile}=await import('node:fs/promises');
const {tmpdir}=await import('node:os');
const {join}=await import('node:path');
const {execFileSync}=await import('node:child_process');
const isolated=await mkdtemp(join(tmpdir(),'cm-reference-replay-'));
const oldProfile=process.env.OPENCHATCUT_DATA_DIR;
const oldFetch=globalThis.fetch;
process.env.OPENCHATCUT_DATA_DIR=isolated;
let providerRequests=0;
globalThis.fetch=async()=>{providerRequests++;throw new Error('No network in reference replay');};
try{
 const {executeBrowserTool}=await import('../agent-runs/browser-tool');
 const {createRun,flushRunPersistence}=await import('../agent-runs/store');
 const {canonicalServerRunToolCatalog}=await import('../agent-runs/tool-policy');
 const {ToolActivation}=await import('../../src/agent/tool-activation');
 const {ToolFailureTracker}=await import('../../src/agent/toolFailure');
 const {createAcceptanceLoop}=await import('../agent-runs/acceptance-loop');
 const {productionReferenceSelection,productionReferenceStop}=await import('./production-references');
 const {blueprintRepairStopped}=await import('./production-decisions');
 const {checkProductionAuthorBlueprint,readAuthorCheckAttachment}=await import('./production-author-self-check');
 const {isFailedToolResult}=await import('../../src/agent/toolFailure');
 const {advanceProductionTask}=await import('./production-task');
 const {loadedProductionGeneration}=await import('./production-generation');
 const {digestValue}=await import('../agent-runs/store-values');
 const {assertReferenceRepairTeaching,retainedReferenceRepairTeaching}=await import('./production-source-policy');
 const {revisionOf}=await import('../../src/agent/external-edit-session');
 const {validateAgentToolInvocation}=await import('../../src/agent/execution-policy');
 const {loadAgentRuntimeSidecar}=await import('../../src/persist/agentRuntimeStore');

 const full=source.id;
 const savedTask=(saved as {task?:import('./production-task').ProductionTask}).task;
 const teachingLock=savedTask?retainedReferenceRepairTeaching(saved.doc,savedTask):undefined;
 if(fixture)assert(teachingLock,'the official task must qualify for the technical editorial lock');
 const referenceDoc=structuredClone(saved.doc);
 const observationId='imported-source-receipt';
 const native=referenceDoc.clipMentorAnalysis!;
 native.evidence.push({evidence_id:'fixture-imported-claim',kind:'original_claim',text:'Exact received claim.',
  source_ids:[observationId],supporting_evidence_ids:[],status:'candidate_unverified_speech',source_range_seconds:[0,1],
  observation_method:'saved_source_video_model_receipt'});
 native.audit.push({revision:native.revision,action:'import_source_video_evidence',target_id:observationId,
  actor:{operator:'fixture',executor:'production_host',instruction:'loaded source receipt',identity:'local_declared_not_authenticated'},
  at:0,reason:'fixture'});
 const typed=productionReferenceSelection(()=>referenceDoc,full,new AbortController());
 {
  const observed=structuredClone(referenceDoc);
  const a=observed.clipMentorAnalysis!;
  a.observations=['window-a','window-b'].map((id,index)=>({observation_id:id,source_hash:a.source.sourceContentHash!,
   requested_times_seconds:[index+1],frame_evidence_ids:[id+'-frame'],status:'images_returned',method:'source_frames_for_main_agent',at:0}));
  a.evidence=a.observations.map(o=>({evidence_id:o.frame_evidence_ids[0],kind:'source_frame',
   text:'Observed frame',status:'candidate',time_seconds:o.requested_times_seconds[0],supporting_evidence_ids:[],source_ids:[]}));
  const refs=productionReferenceSelection(()=>observed,full,new AbortController());
  const frames=refs.list('frame').choices;
  const [matching,foreign]=a.observations.map(o=>frames.find(frame=>frame.id===o.frame_evidence_ids[0])!.selection);
  const append=(parent:string|number,frame:number)=>({action:'append',records:{evidence:[{
   kind:'visible_action',observation_id:parent,supporting_evidence_ids:[frame],text:'Source action.'}]}});
  const tool='revise_clipmentor_analysis';
  const first=refs.resolveReferences(tool,append('window-a',matching),'initial');
  assert.equal(first.failure?.field,'records.evidence.0.observation_id');
  assert.equal(first.failure?.otherFields,undefined,'an exact parent ID leaves valid frame selections intact');
  const observation=first.failure?.candidates.find(choice=>choice.id==='window-a')!.selection!;
  const accepted=refs.resolveReferences(tool,{...append(observation,matching),referenceRetry:first.failure?.referenceRetry},'retry');
  assert.equal(accepted.failure,undefined);
  assert.deepEqual((accepted.args.records as {evidence:Array<{supporting_evidence_ids:string[]}>}).evidence[0].supporting_evidence_ids,['window-a-frame']);
  const rejected=refs.resolveReferences(tool,append(observation,foreign),'foreign-frame');
  assert.equal(rejected.failure?.field,'records.evidence.0.supporting_evidence_ids.0');
 }
 const analysisSchema=canonicalServerRunToolCatalog(false,true).find(schema=>schema.name==='revise_clipmentor_analysis')!;
 const initialSelection=productionReferenceSelection(()=>referenceDoc,full,new AbortController(),true,true);
 const appendProperties=(initialSelection.modelSchema(analysisSchema).input_schema.properties.records as {properties:Record<string,unknown>}).properties;
 assert.deepEqual(Object.keys(appendProperties).sort(),['evidence','product','transcripts']);
 assert.deepEqual(initialSelection.modelSchema(analysisSchema).input_schema.properties.collection,{type:'string',enum:['evidence','transcripts']});
 assert.match(initialSelection.modelSchema(analysisSchema).description,/agent_observed_candidate/,'retain evidence status instructions');
 const legacyAppend=(typed.modelSchema(analysisSchema).input_schema.properties.records as {properties:Record<string,unknown>}).properties;
 assert(legacyAppend.points&&legacyAppend.blueprint,'legacy runs retain the original tools');
 const modelSchema=initialSelection.modelSchema(analysisSchema);
 const {codexModelInputSchema}=await import('../codex/turn-manager');
 const codexSchema={...modelSchema,input_schema:codexModelInputSchema(modelSchema.input_schema) as typeof modelSchema.input_schema};
 const closingWrite={action:'set_source_breakdown',expectedRevision:9,reason:'replay',
  actor:{operator:'fixture',executor:'fixture',instruction:'fixture',identity:'local_declared_not_authenticated'}};
 const acceptsSelection=(selection:Record<string,unknown>)=>validateAgentToolInvocation(codexSchema,
  {...closingWrite,record:{units:[{teaching_selection:selection}]}},[codexSchema]).ok;
 const choice={decision:'Show the difference',omission_loss:'The comparison would be lost',buyer_roles:['interest'],basis:'observed'};
 const {buyer_roles,basis,...decisionText}=choice;
 assert(!acceptsSelection({...decisionText,basis}));
 assert(!acceptsSelection({...decisionText,buyer_roles}));
 assert(acceptsSelection(choice));
 assert(acceptsSelection({...choice,buyer_roles:['interest','reassurance'],basis:'inferred'}));
 for(const buyer_roles of [[],['want_to_try'],['interest','interest']])assert(!acceptsSelection({...choice,buyer_roles}));
 assert(!acceptsSelection({...choice,basis:'guessed'}));
 assert(acceptsSelection({...choice,sequence_segment_ids:['first','second']}));
 assert(!acceptsSelection({...choice,sequence_segment_ids:['first']}));
 assert(!acceptsSelection({...choice,sequence_segment_ids:['first','first']}));
 const closing={segment_id:'closing',note:'Keep the result unconfirmed.'};
 const teachingBasis={selling_point:'Visible choice',method:'Keep the product in frame',connection:'Recognize the product',
  must_capture:'Product and number',claim_limit:'Visible only',difference:'Two products are compared',
  exemplar:'buyer-first',evidence_ids:[1]};
 const authorCanSubmit=(basis:unknown)=>validateAgentToolInvocation(modelSchema,
  {...closingWrite,record:{points:[{teaching_basis:basis}]}},[modelSchema]).ok;
 assert(authorCanSubmit(teachingBasis));
 assert(authorCanSubmit({...teachingBasis,must_capture:'👁'.repeat(500)}));
 assert(!authorCanSubmit({...teachingBasis,must_capture:'👁'.repeat(501)}));
 for(const must_capture of [[], ['Product', 'Number'], ' ', 'X'.repeat(501)])assert(!authorCanSubmit({...teachingBasis,must_capture}));
 assert(!authorCanSubmit({...teachingBasis,exemplar:'unknown'}));
 assert(!authorCanSubmit({...teachingBasis,evidence_ids:[1,1]}));
 assert(!authorCanSubmit({...teachingBasis,buying_concern:'belongs to the point'}));
 assert(!authorCanSubmit({...teachingBasis,method:undefined}));
 assert(!validateAgentToolInvocation(modelSchema,{...closingWrite,record:{source_closing:{...closing,decision:'weak_candidate'}}},[modelSchema]).ok);
 assert(validateAgentToolInvocation(modelSchema,{...closingWrite,record:{source_closing:{...closing,status:'weak_candidate'}}},[modelSchema]).ok);
 const findOption=(kind:'evidence'|'frame'|'source',id:string)=>{
  for(let offset=0;;){
   const page=typed.list(kind,offset);
   const result=page.choices.find(c=>c.id===id);
   if(result)return result.selection;
   assert.notEqual(page.nextOffset,null,'registered choice must be present: '+id);
   offset=page.nextOffset!;
  }
 };
 const imported=native.evidence.at(-1)!;
 const importedId=findOption('evidence',imported.evidence_id);
 const cited=typed.assetChoices().find(c=>c.id===full)!.selection;
 const storyboardArgs=(ids:number[])=>({action:'update',assetId:cited,props:{clipmentorCreatorStoryboard:{
  rows:[{source_range_seconds:[0,1],shot_ms:'Text on screen.',claim_evidence_ids:ids}],
 }}});
 const failedStoryboard=typed.resolveReferences('edit_asset',storyboardArgs([10001,10002]),'saved-document-write');
 assert.equal(failedStoryboard.failure?.error,'reference_not_registered');
 const shortenedStoryboard=typed.resolveReferences('edit_asset',{
  ...storyboardArgs([importedId]),referenceRetry:failedStoryboard.failure!.referenceRetry,
 },'retry-removed-a-slot');
 assert.equal(shortenedStoryboard.failure?.error,'reference_retry_binding_changed');
 const correctedStoryboard=typed.resolveReferences('edit_asset',{
  ...storyboardArgs([importedId,importedId]),referenceRetry:failedStoryboard.failure!.referenceRetry,
 },'retry-same-operation');
 assert(!correctedStoryboard.failure);
 assert.equal(correctedStoryboard.operation,'saved-document-write');
 assert.deepEqual(correctedStoryboard.args.props,{clipmentorCreatorStoryboard:{
  rows:[{source_range_seconds:[0,1],shot_ms:'Text on screen.',claim_evidence_ids:[imported.evidence_id]}],
 }});
 const importedReceipt=findOption('source',observationId);
 const revisionArgs={action:'revise',collection:'evidence',id:importedId,
  record:{...imported,evidence_id:importedId,source_ids:[importedReceipt],meaning_zh:'保留原始出典'}};
 const importedEdit=typed.resolveReferences('revise_clipmentor_analysis',revisionArgs,'registered-import');
 assert(!importedEdit.failure);
 assert.deepEqual((importedEdit.args.record as {source_ids:string[]}).source_ids,[observationId]);
 const append=typed.resolveReferences('revise_clipmentor_analysis',{action:'append',records:{evidence:[
  {kind:'original_claim',source_ids:[importedReceipt]}]}},'try-borrowed-provenance');
 assert.equal(append.failure?.error,'reference_not_registered','a new claim cannot borrow the original host receipt');
 const image={...source,id:'operator-image',kind:'image' as const,name:'Operator image'};
 referenceDoc.assets.push(image);
 const typedEvidence=productionReferenceSelection(()=>referenceDoc,full,new AbortController());
 const unscoped=typedEvidence.list('source');
 const offeredVideo=unscoped.choices.find(choice=>choice.id===full)!;
 const scoped=typedEvidence.list('source',0,undefined,undefined,'operator_supplied');
 assert.deepEqual(scoped.choices.map(choice=>choice.id),[image.id,...native.transcripts.map(transcript=>transcript.source_id)]);
 const initial={action:'append',records:{evidence:[{kind:'operator_supplied',source_ids:[offeredVideo.selection]}]}};
 const refused=typedEvidence.resolveReferences('revise_clipmentor_analysis',initial,'evidence-original');
 assert.equal(refused.failure?.error,'reference_not_registered');
 const changed={action:'append',records:{evidence:[{kind:'operator_supplied',source_ids:[]}]},
  referenceRetry:refused.failure!.referenceRetry};
 const rejected=typedEvidence.resolveReferences('revise_clipmentor_analysis',changed,'evidence-changed');
 assert(rejected.failure);
 assert.equal(rejected.operation,'evidence-original');
 assert('original_args' in rejected.failure);
 assert.deepEqual(rejected.failure.original_args,initial);
 assert.equal(rejected.failure.candidates[0].id,image.id);
 assert('message' in rejected.failure);
 assert.equal(rejected.failure.message,'补调不能改变参数结构');
 const recovered=typedEvidence.resolveReferences('revise_clipmentor_analysis',{...initial,
  records:{evidence:[{kind:'operator_supplied',source_ids:[scoped.choices[0].selection]}]},referenceRetry:refused.failure!.referenceRetry},
  'evidence-corrected');
 assert(!recovered.failure);
 assert.equal(recovered.operation,'evidence-original');
 assert.deepEqual((recovered.args.records as typeof initial.records).evidence[0].source_ids,[image.id]);
 const {appendAnalysisFindings}=await import('../../src/clipmentor/append-findings');
 const imageFact={evidence_id:'observed-upload',kind:'operator_supplied',text:'Registered uploaded image.',
  status:'operator_provided_not_independently_verified',source_ids:[image.id]};
 const imageActor={...closingWrite.actor,identity:'local_declared_not_authenticated' as const};
 const savedImage=await appendAnalysisFindings(native,{evidence:[imageFact]},imageActor,'Registered image only',[image.id]);
 assert.deepEqual(savedImage.evidence.at(-1),{...imageFact,supporting_evidence_ids:[]});
 await assert.rejects(appendAnalysisFindings(native,{evidence:[{...imageFact,source_ids:[full]}]},imageActor,'Wrong source',[image.id]),
  /Invalid evidence reference/);
 const noProgress=new AbortController();
 const repeated=productionReferenceSelection(()=>referenceDoc,full,noProgress);
 const primary=repeated.list('source').choices.find(choice=>choice.id===full)!;
 const original=structuredClone(initial);
 original.records.evidence[0].source_ids=[primary.selection];
 const failed=repeated.resolveReferences('revise_clipmentor_analysis',original,'repeat-evidence-original');
 const malformed={...changed,referenceRetry:failed.failure!.referenceRetry};
 const firstMalformed=repeated.resolveReferences('revise_clipmentor_analysis',malformed,'repeat-evidence-1');
 assert.equal(firstMalformed.operation,'repeat-evidence-original');
 assert.equal(firstMalformed.stop,undefined);
 const secondMalformed=repeated.resolveReferences('revise_clipmentor_analysis',malformed,'repeat-evidence-2');
 assert.equal(secondMalformed.operation,'repeat-evidence-original');
 assert(secondMalformed.stop);
 secondMalformed.stop();
 assert.equal(noProgress.signal.reason.message,productionReferenceStop);
 const readOnly=productionReferenceSelection(()=>referenceDoc,full,new AbortController(),false);
 assert.deepEqual(readOnly.list('source',0,undefined,undefined,'operator_supplied').choices,[]);
 const imageChoice=readOnly.list('source').choices.find(choice=>choice.id===image.id)!;
 const duplicate=readOnly.resolveReferences('revise_clipmentor_analysis',{action:'append',records:{evidence:[
  {kind:'operator_supplied',source_ids:[99999]}]}},'duplicate-declaration');
 assert.equal(duplicate.failure?.error,'operator_evidence_requires_new_feedback');
 assert.equal(duplicate.failure?.referenceRetry,undefined);
 const duplicateAgain=readOnly.resolveReferences('revise_clipmentor_analysis',{action:'append',records:{evidence:[
  {kind:'operator_supplied',source_ids:[imageChoice.selection]}]}},'duplicate-again');
 assert.equal(duplicateAgain.operation,'duplicate-declaration');
 assert(duplicateAgain.stop);
 const frozenFacts=readOnly.readOnlyUploadFacts();
 const existingFacts=referenceDoc.clipMentorAnalysis!.evidence.filter(e=>e.kind==='operator_supplied'&&e.call_status!=='failed');
 assert(existingFacts.length>0);
 assert.deepEqual(frozenFacts.map(f=>f.text),existingFacts.map(e=>e.text));
 assert.equal(readOnly.resolveReferences('revise_clipmentor_analysis',{action:'set_source_breakdown',record:{evidence_ids:[frozenFacts[0].selection]}},'frozen-fact-selection').failure,undefined);
 const readOnlyWrite=readOnly.modelSchema(analysisSchema);
 const readOnlyMenu=readOnly.modelSchema(canonicalServerRunToolCatalog(false,true).find(s=>s.name==='read_clipmentor_references')!);
 assert(!JSON.stringify(readOnlyMenu).includes('operator_supplied'));
 assert(!readOnlyWrite.description?.includes('operator_supplied='));
 const observed={kind:'visible_action',text:'Brush beside cheek'};
 const inherited={kind:'operator_supplied',text:'Unconfirmed price'};
 const mixed={...closingWrite,action:'append',records:{evidence:[observed,inherited]}};
 assert(!validateAgentToolInvocation(readOnlyWrite,mixed,[readOnlyWrite]).ok);
 const {records:originalBatch,...header}=mixed;
 assert(!validateAgentToolInvocation(readOnlyWrite,{...header,record:originalBatch},[readOnlyWrite]).ok);
 for(const submitted of [mixed,{...header,record:originalBatch}]){
  const scoped=productionReferenceSelection(()=>referenceDoc,full,new AbortController(),false);
  const denied=scoped.resolveReferences('revise_clipmentor_analysis',submitted,'mixed');
  assert.equal(denied.failure?.error,'inherited_upload_rows_read_only');
  const corrected={...header,records:{evidence:[observed]},referenceRetry:denied.failure!.referenceRetry};
  assert.equal(scoped.resolveReferences('revise_clipmentor_analysis',{...corrected,reason:'different reason'},'tamper').failure?.error,'reference_retry_binding_changed');
  const result=scoped.resolveReferences('revise_clipmentor_analysis',corrected,'retry');
  assert.equal(result.failure,undefined);
  assert.equal(result.operation,'mixed');
  assert.deepEqual((result.args.records as {evidence:{kind:string;status:string}[]}).evidence.map(e=>[e.kind,e.status]),[['visible_action','agent_observed_candidate']]);
  assert(scoped.resolveReferences('revise_clipmentor_analysis',corrected,'again').stop);
 }
 const both=readOnly.resolveReferences('revise_clipmentor_analysis',{...mixed,record:{evidence:[observed]}},'ambiguous-container');
 assert.equal(both.failure?.unexpected_field,'record');
 assert.equal(both.operation,'ambiguous-container');
 const singular=readOnly.resolveReferences('revise_clipmentor_analysis',{...header,record:{evidence:[observed]}},'singular');
 assert.equal(singular.failure?.error,'append_records_required');
 const renamed=readOnly.resolveReferences('revise_clipmentor_analysis',{...header,records:{evidence:[observed]},referenceRetry:singular.failure!.referenceRetry},'plural');
 assert.equal(renamed.failure,undefined);
 assert.equal(renamed.operation,'singular');
 const unregistered=typedEvidence.resolveReferences('revise_clipmentor_analysis',{action:'append',records:{evidence:[
  {kind:'operator_supplied',source_ids:[99999]}]}},'options-before-image');
 const newerImage={...image,id:'later-operator-image'};
 referenceDoc.assets.push(newerImage);
 const laterChoice=typedEvidence.list('source',0,undefined,undefined,'operator_supplied').choices.find(choice=>choice.id===newerImage.id)!;
 const badReplacement=typedEvidence.resolveReferences('revise_clipmentor_analysis',{action:'append',records:{evidence:[
  {kind:'operator_supplied',source_ids:[laterChoice.selection]}]},referenceRetry:unregistered.failure!.referenceRetry},'options-after-image');
 assert.equal(badReplacement.failure?.error,'reference_retry_binding_changed','a valid but newly registered choice was not in the saved options');
 assert.equal(badReplacement.operation,'options-before-image');
 const withoutTranscripts=structuredClone(referenceDoc);
 withoutTranscripts.clipMentorAnalysis!.transcripts=[];
 const emptyOptions=productionReferenceSelection(()=>withoutTranscripts,full,new AbortController());
 const claim={action:'append',records:{evidence:[{kind:'original_claim',source_ids:[99999]}]}};
 const rejectedClaim=emptyOptions.resolveReferences('revise_clipmentor_analysis',claim,'empty-options');
 assert.deepEqual(rejectedClaim.failure?.candidates,[]);
 withoutTranscripts.clipMentorAnalysis!.transcripts=native.transcripts;
 const lateTranscript=emptyOptions.list('source',0,undefined,undefined,'original_claim').choices[0];
 const newOption=emptyOptions.resolveReferences('revise_clipmentor_analysis',{...claim,
  records:{evidence:[{kind:'original_claim',source_ids:[lateTranscript.selection]}]},
  referenceRetry:rejectedClaim.failure!.referenceRetry},'later-transcript');
 assert.equal(newOption.failure?.error,'reference_retry_binding_changed');
 assert.equal(newOption.operation,'empty-options');
 const frame=native.evidence.find(e=>e.kind==='source_frame'&&e.source_frame!==undefined&&e.call_status!=='failed')!;
 const frameSelection=findOption('frame',frame.evidence_id);
 const evidenceSelection=findOption('evidence',frame.evidence_id);
 const wrongKind=typed.resolveReferences('revise_clipmentor_analysis',{action:'set_source_breakdown',record:{segments:[
  {source_range_seconds:[0,native.source.duration_seconds],claim_evidence_ids:[evidenceSelection]}]}},'claim-with-frame');
 assert.equal(wrongKind.failure?.error,'reference_not_registered');
 assert(wrongKind.failure?.candidates.every(c=>native.evidence.find(e=>e.evidence_id===c.id)?.kind==='original_claim'));
 const storyboard=typed.resolveReferences('edit_asset',{props:{clipmentorCreatorStoryboard:{rows:[
  {shot_ms:'fixture',source_range_seconds:[0,native.source.duration_seconds],source_frames:[frameSelection]}]}}},'selected-storyboard-frame');
 assert(!storyboard.failure);
 assert.deepEqual((storyboard.args.props as {clipmentorCreatorStoryboard:{rows:Array<{source_frames:number[]}>}})
  .clipmentorCreatorStoryboard.rows[0].source_frames,[frame.source_frame]);
 const placed={id:'known-placed-item',sourceAssetId:full} as ProjectDoc['timelines'][number]['items'][number];
 const placementDoc={...saved.doc,timelines:saved.doc.timelines.map(t=>({...t,items:[...t.items,placed]}))};
 for(const tamper of ['drop','add','replace'] as const){
  const controller=new AbortController();
  const refs=productionReferenceSelection(()=>placementDoc,full,controller);
  const assetId=refs.assetChoices().find(c=>c.id===full)!.selection;
  const itemId=refs.list('item').choices.find(c=>c.id===placed.id)!.selection;
  const first=tamper==='drop'?{assetId,itemId:99999,seconds:[1]}:{assetId:99999,seconds:[1]};
  const wrong=refs.resolveReferences('view_asset_frames',first,'bad-'+tamper);
  assert(wrong.failure);
  const second=tamper==='drop'?{assetId,seconds:[1]}:tamper==='add'?{assetId,itemId,seconds:[1]}:{itemId,seconds:[1]};
  const retry=refs.resolveReferences('view_asset_frames',{...second,referenceRetry:wrong.failure.referenceRetry},'tamper-'+tamper);
  assert.equal(retry.failure?.error,'reference_retry_binding_changed','a retry must preserve reference paths and cardinality');
 }
 const collisionId=saved.frameArgs.assetId+'-second-registered-image';
 const second={...source,id:collisionId,kind:'image' as const,name:'Similar prefix in this task'};
 const testAudio={...source,id:saved.frameArgs.assetId+'-audio',kind:'audio' as const,name:'Not a frame source'};
 const withCollision={...saved.doc,assets:[...saved.doc.assets,second,testAudio]};
 const sourcePath=(saved as {sourcePath?:string}).sourcePath;
 class FilePersistence extends MemoryPersistence {
  override async commitProject(input:Parameters<MemoryPersistence['commitProject']>[0]){
   const committed=await super.commitProject(input);
   if(committed.status==='applied')await writeFile(join(isolated,'analysis-readback.json'),JSON.stringify(this.current));
   return committed;
  }
 }
 const isolatedStore=new FilePersistence(saved.doc);
 const hostEditor=await openHeadlessEditor({...opts,persistence:isolatedStore,
  assertCanvas:doc=>assertReferenceRepairTeaching(teachingLock,doc),fetch:async(url,init)=>{
  assert.equal(new URL(String(url)).pathname,'/api/extract-frames');
  const body=JSON.parse(String(init?.body)) as {src:string;sourceTimesMs:number[]};
  assert.equal(body.src,source.src);
  frameReads++;
  return Response.json({frames:body.sourceTimesMs.map(sourceTimeMs=>({sourceTimeMs,base64:sourcePath?
   execFileSync('ffmpeg',['-nostdin','-v','error','-ss',String(sourceTimeMs/1000),'-i',sourcePath,
    '-frames:v','1','-vf','scale=150:-2','-f','image2','-vcodec','mjpeg','pipe:1']).toString('base64'):'AA=='}))});
 }});
 try{
  const slots=canonicalServerRunToolCatalog(false,true).filter(s=>['view_asset_frames','edit_item','read_clipmentor_analysis',
   'read_clipmentor_references','revise_clipmentor_analysis'].includes(s.name));
  function bridge(execute=hostEditor.execute){
   const controller=new AbortController();
   const refs=productionReferenceSelection(hostEditor.getDoc,full,controller);
   const run=createRun({projectId,backend:'codex',provider:'openai',model:'fixture'});
   const activation={current:new ToolActivation(slots,[],slots.map(s=>s.name)),tail:Promise.resolve(),
    followupText:null,toolFailures:new ToolFailureTracker(),acceptance:createAcceptanceLoop(false,1),
    host:{...refs,signal:controller.signal,maxTurns:1,deadlineAt:Infinity,async beforeRequest(){throw Error('No model allowed');},
     execute:async(name:string,args:Record<string,unknown>,id:string)=>name==='read_clipmentor_references'
      ?refs.list(args.kind as 'evidence',Number(args.offset??0),undefined,args.referenceRetry as number|undefined,
       args.evidenceKind as Parameters<typeof refs.list>[4]):execute(name,args,id)}};
   const invoke=async(name:string,args:Record<string,unknown>,id:string)=>
    await executeBrowserTool(run,slots.find(s=>s.name===name)!,args,id,activation) as Record<string,any>;
   return {refs,controller,activation,invoke,run};
  }
  const main=bridge();
  const chosen=main.refs.assetChoices().find(c=>c.id===full)!;
  const schema=main.refs.modelSchema(slots.find(s=>s.name==='view_asset_frames')!);
  assert(!validateAgentToolInvocation(schema,{assetId:saved.frameArgs.assetId},[schema]).ok);
  assert(validateAgentToolInvocation(schema,{assetId:chosen.selection},[schema]).ok);
  const revisionSchema=main.refs.modelSchema(slots.find(s=>s.name==='revise_clipmentor_analysis')!);
  const revise={action:'revise',collection:'evidence',expectedRevision:1,reason:'fixture',
   actor:{operator:'fixture',executor:'fixture',instruction:'fixture',identity:'local_declared_not_authenticated'}};
  assert(!validateAgentToolInvocation(revisionSchema,{...revise,id:'handwritten'},[revisionSchema]).ok);
  assert(validateAgentToolInvocation(revisionSchema,{...revise,id:1},[revisionSchema]).ok);
  const rawAuthor=await main.invoke('view_asset_frames',saved.frameArgs,'raw-author-id');
  assert.equal(rawAuthor.error,'reference_selection_required');
  assert.deepEqual(rawAuthor.candidates.map((c:{id:string})=>c.id),[full]);
  const correctedDirect=await main.invoke('view_asset_frames',{...saved.frameArgs,assetId:chosen.selection,
   referenceRetry:rawAuthor.referenceRetry},'selected-actual');
  assert.equal(correctedDirect.assetId,full);
  assert(!main.activation.toolFailures.hasUnresolved);

  const captionRejected='Unapproved title';
  const batch={adds:[{type:'video',track:'V1',assetId:full,fromFrame:0,sourceDurationInFrames:30},
   {type:'text',track:'V2',text:captionRejected,fromFrame:0,durationInFrames:30}]};
  const editing=bridge(async(name,args)=>{
   assert.equal(name,'edit_item');
   const [video,title]=args.adds as [{assetId:string},{text:string}];
   assert.equal(video.assetId,full);
   return title.text===captionRejected?{error:'handoff_caption_text_not_frozen'}:{ok:true};
  });
  const refused=await editing.invoke('edit_item',batch,'raw-edit-reference');
  assert.equal(refused.error,'reference_selection_required');
  const correctAsset=editing.refs.assetChoices().find(c=>c.id===full)!.selection;
  const numberedBatch={adds:[{...batch.adds[0],assetId:correctAsset},batch.adds[1]]};
  const rejectedEdit=await editing.invoke('edit_item',{...numberedBatch,referenceRetry:refused.referenceRetry},'bound-edit-rejected');
  assert.equal(rejectedEdit.error,'handoff_caption_text_not_frozen');
  assert.deepEqual(editing.activation.toolFailures.snapshot(),[{name:'edit_item',reason:'handoff_caption_text_not_frozen'}]);
  const correctedEdit=await editing.invoke('edit_item',{adds:[numberedBatch.adds[0],{...batch.adds[1],text:'Frozen title'}]},'corrected-edit');
  assert.equal(correctedEdit.ok,true);
  assert(!editing.activation.toolFailures.hasUnresolved);
  await flushRunPersistence(editing.run);
  const editReceipts=editing.run.events.filter(event=>event.type==='server-tool-result');
  assert.deepEqual(editReceipts.map(({data})=>{
   const {success,referenceOperation,referenceResolved}=data as Record<string,unknown>;
   return [success,referenceOperation,referenceResolved];
  }),[[false,'raw-edit-reference',undefined],[false,'raw-edit-reference',true],[true,undefined,undefined]]);
  hostEditor.context.commands.applyDoc(withCollision);

  const frameCountBeforeRefusals=frameReads;
  const ambiguous=await main.invoke('view_asset_frames',saved.frameArgs,'ambiguous');
  assert.equal(ambiguous.error,'reference_ambiguous');
  assert.deepEqual(ambiguous.candidates.map((c:{id:string})=>c.id).sort(),[full,collisionId].sort());
  const missing=await main.invoke('view_asset_frames',{assetId:'does-not-exist',count:1},'unknown');
  assert.equal(missing.error,'reference_not_registered');
  assert(missing.candidates.some((c:{id:string})=>c.id===full));
  assert(!missing.candidates.some((c:{id:string})=>c.id===testAudio.id));
  assert.equal(frameReads,frameCountBeforeRefusals);
  const unrelated=await main.invoke('view_asset_frames',{assetId:chosen.selection,count:1},'unrelated');
  assert.equal(unrelated.assetId,full);
  assert.equal(main.activation.toolFailures.snapshot().length,2,'same-tool unrelated success leaves both failures open');
  const retry=await main.invoke('view_asset_frames',{...saved.frameArgs,assetId:chosen.selection,referenceRetry:ambiguous.referenceRetry},'corrected-full-id');
  assert.equal(retry.assetId,full);
  assert.deepEqual(main.activation.toolFailures.snapshot().map(f=>f.operation),['unknown']);
  const retryUnknown=await main.invoke('view_asset_frames',{assetId:chosen.selection,count:1,referenceRetry:missing.referenceRetry},'corrected-registered-choice');
  assert.equal(retryUnknown.assetId,full);
  assert(!main.activation.toolFailures.hasUnresolved);
  await flushRunPersistence(main.run);
  const recoveryEvents=main.run.events.filter(event=>event.type==='server-tool-result').map(event=>event.data as Record<string,unknown>);
  assert.deepEqual(recoveryEvents.filter(e=>e.referenceOperation==='ambiguous').map(e=>[e.toolCallId,e.success]),
   [['ambiguous',false],['corrected-full-id',true]]);
  const runtime=await loadAgentRuntimeSidecar(projectId);
  const recorded=runtime.runs.find(r=>r.runId===main.run.id);
  assert(recorded);
  assert.deepEqual(recorded.events.filter(e=>e.type==='tool_outcome').flatMap(e=>{
   const data=JSON.parse(e.summary??'{}').serverEvent?.data;
   return data?.referenceOperation==='ambiguous'?[[data.toolCallId,data.success]]:[];
  }),[['ambiguous',false],['corrected-full-id',true]]);

  const stopped=bridge();
  const repeated={assetId:'unregistered-reference',seconds:[1]};
  assert.equal((await stopped.invoke('view_asset_frames',repeated,'repeat-first')).error,'reference_not_registered');
  assert(!stopped.controller.signal.aborted);
  assert.equal((await stopped.invoke('view_asset_frames',repeated,'repeat-second')).error,'reference_not_registered');
  assert.equal(stopped.controller.signal.reason?.message,productionReferenceStop);
  assert(blueprintRepairStopped({status:'blocked',error:'Error: '+productionReferenceStop}));
  await flushRunPersistence(stopped.run);
  assert.equal(isolatedStore.commitCount,0,'repeated reference failure cannot write analysis');

  hostEditor.context.commands.applyDoc(structuredClone(saved.doc));
  const original=hostEditor.getDoc().clipMentorAnalysis;
  if(original?.source_breakdown){
   const offered=(saved as {rejectedPublicationArgs?:Record<string,any>;frameRejection?:{candidates?:Array<{assetId:string}>}}).rejectedPublicationArgs;
   const audited=(saved as {frameRejection?:{candidates?:Array<{assetId:string}>}}).frameRejection;
   if(fixture)assert.equal(audited?.candidates?.[0].assetId,full);
   const decision=(analysis:typeof original)=>analysis.source_breakdown?.units.map(u=>[u.unit_id,u.teaching_selection?.decision]);
   assert.equal(decision(original)?.length,3);
   if(offered){
    assert.notDeepEqual(offered.record.units.map((u:{unit_id:string;teaching_selection:{decision:string}})=>[u.unit_id,u.teaching_selection.decision]),decision(original));
    assert(offered.record.points.some((p:{point_id:string})=>p.point_id==='P-hand-swatch'));
   }
   const exactBaseline=structuredClone(original.source_breakdown);
   const frameChoices=await main.invoke('read_clipmentor_references',{kind:'frame'},'frame-choice-list');
   assert(frameChoices.choices.length>0);
   const firstFrame=frameChoices.choices[0];
   const sourceRead=await main.invoke('read_clipmentor_analysis',{view:'evidence',evidenceIds:[firstFrame.selection]},'wrong-reference-kind');
   assert.equal(sourceRead.error,'reference_not_registered','a frame selector is not an evidence selector');
   const catalog=new Map<string,number>();
   for(let offset=0;;){
    const page=await main.invoke('read_clipmentor_references',{kind:'evidence',offset},'evidence-page-'+offset);
    for(const c of page.choices)catalog.set(c.id,c.selection);
    if(page.nextOffset===null)break;
    offset=page.nextOffset;
   }
   // Replay the saved write operation against the last published editorial
   // decision. The rejected candidate's third-group swatch rewrite stays a
   // suggestion and is never included in this write.
   const select=(v:unknown):unknown=>{
    if(Array.isArray(v))return v.map(select);
    if(!v||typeof v!=='object')return v;
    return Object.fromEntries(Object.entries(v).map(([key,val])=>[key,/_evidence_ids$|^evidence_ids$/.test(key)
     ?(val as string[]).map(id=>{assert(catalog.has(id));return catalog.get(id);})
     :select(val)]));
   };
   const evidenceChoice=catalog.get(firstFrame.id)!;
   assert(evidenceChoice);
   assert(!isFailedToolResult(await main.invoke('read_clipmentor_analysis',{view:'evidence',evidenceIds:[evidenceChoice],
    referenceRetry:sourceRead.referenceRetry},'correct-reference-kind')));
   const args={action:'set_source_breakdown',actor:{operator:'offline reference replay',executor:'fixture',
    instruction:'No change to confirmed decisions',identity:'local_declared_not_authenticated'},reason:'Register the same analysis locally',
    ...offered,expectedRevision:original.revision,record:select(exactBaseline)};
   if(offered){
    const variant=await main.invoke('revise_clipmentor_analysis',{...args,record:select(offered.record)},'reject-swatch-group-change');
    assert.equal(variant.ok,true,'the replay exercises a structurally valid but editorially forbidden edit');
    await assert.rejects(hostEditor.commit(),/production_reference_repair_confirmed_teaching_changed/);
    assert.equal(isolatedStore.commitCount,0);
    hostEditor.context.commands.applyDoc(structuredClone(saved.doc));
   }
   const write=await main.invoke('revise_clipmentor_analysis',args,'save-isolated-analysis');
   assert(!isFailedToolResult(write),JSON.stringify(write));
   assert.equal(write.revision,original.revision+1);
   await flushRunPersistence(main.run);
   assert(!main.activation.toolFailures.hasUnresolved);
   await hostEditor.commit();
   const cold=JSON.parse(await readFile(join(isolated,'analysis-readback.json'),'utf8')) as ProjectDoc;
   assert.equal(cold.clipMentorAnalysis?.revision,original.revision+1);
   assert.deepEqual(decision(cold.clipMentorAnalysis!),decision(original));
   assert.deepEqual(cold.clipMentorAnalysis?.source_breakdown,exactBaseline);
   assert.deepEqual(cold.clipMentorAnalysis?.blueprint,original.blueprint);
   assert.equal(revisionOf(cold),hostEditor.revision);
   if(process.env.CLIPMENTOR_OFFLINE_REFERENCE_REPORT)
    await writeFile(process.env.CLIPMENTOR_OFFLINE_REFERENCE_REPORT,JSON.stringify({
     oldRejection:audited,result:'saved_and_cold_read',revisionBefore:original.revision,revisionAfter:cold.clipMentorAnalysis?.revision,
     isolatedProjectRevision:hostEditor.revision,confirmedGroups:decision(original),suggestion:{sourceEvidence:'V-end',text:'手背试色只供第 1 组回看或选题参考，逐条色号未确认。'},
     sameOperation:recoveryEvents.filter(e=>e.referenceOperation==='ambiguous').map(e=>({callId:e.toolCallId,success:e.success})),
     extractedRealFrames:!!sourcePath,providerRequests,negativeCases:['ambiguous','unknown','repeated','swatch_group_change'],originalChanged:false,
    },null,2)+'\n');
  }
 }finally{await hostEditor.close();}

 const refs=['S2','S3','S4','S7'];
 const authorInput={panelTeachingReview:true,editorialPolicy:'exemplar-v1',
  blueprint:{units:[],source_evidence:[]},sourceEvidence:[{text:'Only this exact quote is registered.'}]};
 const checks=refs.map(id=>({id,status:'ok' as const,reference:'Only this exact quote is registered.',reason:'Read the registered material.'}));
 const badReferences=checks.map(row=>row.id==='S3'?{...row,reference:undefined,reference_ids:[999]}:row);
 const attachment=readAuthorCheckAttachment(JSON.stringify([
  {id:'S1',teaching_units:'Missing group details'},...badReferences,
  {id:'S5',status:'fix',reason:'A window looks odd.'},{id:'S6',status:'fix',reason:'Repeat the report.'},
 ]),authorInput);
 assert.deepEqual(attachment.checks.map(row=>row.id),['S2','S4','S7']);
 assert.deepEqual(attachment.referenceIssues?.map(issue=>issue.field),['S3.reference[0]']);
 const stages:string[]=[];
 const reviewTask={input:{brief:'same guide text',panelDelivery:{blueprintQuality:'v1',editorialPolicy:'exemplar-v1'},
  budget:{model:2,maxElapsedMs:60000}},effects:{},createdAt:Date.now(),repairs:0,attempts:{model:0}} as import('./production-task').ProductionTask;
 const context={signal:new AbortController().signal,remaining:()=>2,async effect<T>(_kind:unknown,name:string):Promise<T>{
  stages.push(name);
  return {digest:'same-packet',sourceDigest:name.split(':')[1],runId:'receipt',...attachment} as T;
 }};
 const prep={reviewed:{subject:{digest:'same-packet'}},rawPacket:{units:[],source_evidence:[]}} as unknown as
  Awaited<ReturnType<typeof import('./production-readiness').createProductionPreparation>>;
 const reported=await checkProductionAuthorBlueprint(reviewTask,context,projectDoc(),prep,'guide',[],undefined,true);
 assert.equal(stages.length,1,'a damaged reference records the diagnostic without purchasing a format retry');
 assert.deepEqual(reported.referenceIssues,attachment.referenceIssues);

 const generation=await loadedProductionGeneration;
 assert.equal(generation.revisitPolicy,'picture-phases-v1');
 const start={qualityRules:'v1' as const,creatorRules:'creator-teaching-v2' as const,commit:'1'.repeat(40),trackedChanges:false};
 const now=Date.now();
 const task={version:1,projectId,taskId:'generation-fixture',input:{panelDelivery:{blueprintQuality:'v1',creatorQuality:'v1'},blueprintGeneration:start,
  budget:{model:0,review:0,observation:0,tts:0,render:0,maxElapsedMs:120000,maxRepairs:2}},stage:'analysis',status:'queued',
  createdAt:now,updatedAt:now,sequence:1,repairs:0,feedbackUsed:false,completed:{},effects:{},attempts:{model:0,review:0,observation:0,tts:0,render:0}} as import('./production-task').ProductionTask;
 let current=structuredClone(task);
 const checkpoints:typeof task[]=[];
 const tasks={async load(){return structuredClone(current);},async save(t:typeof task){t.sequence++;t.updatedAt++;current=structuredClone(t);checkpoints.push(current);}};
 const paused=async()=>{throw Error('Fixture pauses before any effect');};
 await advanceProductionTask(task,paused,tasks);
 assert.equal(task.executionGenerations?.[0].kind,'start');
 assert.equal(task.executionGenerations?.[0].referenceRules,'registered-v1');
 assert.equal(task.executionGenerations?.[0].analysisRegistration,undefined,'loading new code keeps an older task on its frozen registration contract');
 assert.equal(task.executionGenerations?.[0].revisitPolicy,undefined,'legacy tasks keep their frozen replay contract');
 assert.equal(checkpoints[0].executionGenerations?.[0].checkpoint,checkpoints[0].sequence);
 task.repairs=1;
 current=structuredClone(task);
 await advanceProductionTask(task,paused,tasks);
 assert.deepEqual(task.input.blueprintGeneration,start);
 assert.deepEqual(task.executionGenerations?.map(g=>[g.kind,g.commit,g.qualityRules,g.repairEpoch]),
  [['start',generation.commit,'v1',0],['resume',generation.commit,'v1',1]]);
 assert.deepEqual(task.executionGenerations?.map(g=>[g.creatorRules,g.loadedCreatorRules]),
  [['creator-teaching-v2',generation.creatorRules],['creator-teaching-v2',generation.creatorRules]]);
 const modern={...task,input:{...task.input,blueprintGeneration:generation},repairs:0,status:'queued' as const,executionGenerations:undefined};
 current=structuredClone(modern);
 await advanceProductionTask(modern,paused,tasks);
 assert.equal(current.executionGenerations?.[0].revisitPolicy,'picture-phases-v1');
 assert.equal(providerRequests,0);
 console.log('ClipMentor reference replay: structured selection, unique prefix, ambiguous/unknown choices, one operation retry, fail closed, durable generation, zero provider calls'
  +(fixture?', actual JUDYDOLL saved analysis/cold read verified':''));
}finally{
 globalThis.fetch=oldFetch;
 if(oldProfile===undefined)delete process.env.OPENCHATCUT_DATA_DIR;
 else process.env.OPENCHATCUT_DATA_DIR=oldProfile;
 await rm(isolated,{recursive:true,force:true});
}
