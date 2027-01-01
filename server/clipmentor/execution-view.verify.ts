import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {digestValue} from '../agent-runs/store-values';
import saved from '../../src/clipmentor/fixtures/production-saved-projects-20261028.json';
import type {ProjectDoc} from '../../src/editor/types';
import {confirmedCopyReviewScopeConflict,currentExecutionView,currentReviewRepair,replayConfirmedCopySuggestion} from './execution-view';
import {matchMeasuredNarration,registeredAudioBindings} from './production-readiness';
import phased from '../../src/agent/tools/fixtures/barely-there-mg-replacement-20261030.json';
import {deliveryAudio,deliverySectionsFromDoc,deliveryPictureBindings} from '../../src/clipmentor/delivery-sections';
import {resolveFrozenEditParameters,frozenParameterEdits} from '../../src/clipmentor/execution-parameters';
import {productionPreviewFacts,previewFactsDigest} from './production-preview-facts';
import {revisionOf} from '../../src/agent/external-edit-session';
import {productionFeedbackAnchor,bindProductionFeedback,assertLocalFeedbackPreservation,feedbackProjectDigest} from './production-feedback';
import {productionFeedback,type ProductionTask} from './production-task';
import {reusableVoiceForRequest} from './audio-reuse';
import {copyTeachingPacketFromDoc,buildCopyTeachingReviewRequest,checkCopyProduction} from '../../src/clipmentor/production-gate';
import {executeCoreEditItem} from './headless-edit-item';
import {makeDraft} from '../../src/editor/store';
import {reviewMessages} from '../../shared/clipmentor-review-feedback';
const project=structuredClone(saved.cases[0].doc) as unknown as ProjectDoc;
const before=JSON.stringify(project);
let networkCalls=0;const priorFetch=globalThis.fetch;globalThis.fetch=async()=>{networkCalls++;throw Error('Network forbidden');};
const view=await currentExecutionView(project);
assert.equal(view.subject.digest,project.clipMentorAnalysis!.production_copy_review!.content_digest);
assert.equal(view.packet.units.length,(await copyTeachingPacketFromDoc(project)).units.length);
assert(view.audio.every(a=>a.status==='reusable'));
const historical=structuredClone(project);
historical.clipMentorAnalysis!.audit.push({text:'HISTORY_NOT_EXECUTION_'.repeat(20000)} as never);
const ir=historical.clipMentorAnalysis!.blueprint[0].internal_review as Record<string,unknown>;
ir.obsolete_copy={lines:[{narration_ms:'OLD_COPY_NEVER_USE'}]};ir.author_self_check={answer:'AUTHOR_ANSWER_NOT_REVIEW'};
const current=await currentExecutionView(historical);
assert(!JSON.stringify(current).includes('OLD_COPY_NEVER_USE'));
assert(!JSON.stringify(current).includes('HISTORY_NOT_EXECUTION_'));
assert(!JSON.stringify(current).includes('AUTHOR_ANSWER_NOT_REVIEW'));
assert.deepEqual(current.packet,view.packet,'historical candidates are not execution content; existing conservative subject binding is retained');
assert.deepEqual(current.packet.units[0].picture_plan, (await copyTeachingPacketFromDoc(project)).units[0].picture_plan);
assert(current.packet.units[0].intent_zh);
assert.equal(JSON.stringify(project),before,'view is read only');
const task={stage:'edit',input:{brief:'frozen',sourceAssetId:project.clipMentorAnalysis!.source.asset_id}} as ProductionTask;
const wrong=structuredClone(project);(wrong.clipMentorAnalysis!.blueprint[0].internal_review as Record<string,unknown>).current_picture_plan='missing';
await assert.rejects(currentExecutionView(wrong),/pointer|plan|incomplete/);
// Same reviewer projection before/after author-side repair data. No criteria or reviewer answers changed.
const reviewBefore=buildCopyTeachingReviewRequest([{case_id:'same',packet:await copyTeachingPacketFromDoc(project)}]);
const reviewProject=structuredClone(project);const receipt=reviewProject.clipMentorAnalysis!.production_copy_review!;
receipt.verdict='needs_revision';receipt.units[0].verdict='needs_revision';receipt.units[0].findings=[{severity:'blocking',quote:view.packet.units[0].lines[0].narration_ms,reason:'FIXTURE specific gap'}];
const repair=await currentReviewRepair(reviewProject);
assert.equal(repair.status,'bound');assert.equal(repair.original_receipt!.content_digest,receipt.content_digest);assert.equal(repair.original_receipt!.verdict,receipt.verdict);assert.equal(repair.units![0].context!.unit_id,receipt.units[0].unit_id);
assert.equal(repair.review_approved,false);
const scopedUnit=view.packet.units[0],scopedPoint=scopedUnit.points.find(point=>point.treatment!=='omit')!;
const scopedEvidence=(scopedPoint.teaching_basis?.evidence_ids??scopedPoint.evidence_ids)[0];
const unselected={relation:'Another source teaching choice',evidence_ids:['other-source-evidence'],point_ids:[],line_ids:[],
 assessment:'optional_depth' as const,reason:'Different choice beyond the confirmed group'};
const groupChecks={...receipt.units[0].group_checks!,source_relations:[unselected]};
receipt.units[0].group_checks=groupChecks;
assert.equal(confirmedCopyReviewScopeConflict(reviewProject,view.packet),false,'optional source suggestions do not trigger repairs');
groupChecks.source_relations=[{...unselected,assessment:'material_gap'} as never];
assert.equal(confirmedCopyReviewScopeConflict(reviewProject,view.packet),true,'the same extra lesson cannot trigger a blueprint rework');
groupChecks.source_relations=[{...unselected,assessment:'material_gap',point_ids:[scopedPoint.point_id]} as never];
assert.equal(confirmedCopyReviewScopeConflict(reviewProject,view.packet),true,'a selected point ID alone cannot authorize a proposed new topic');
groupChecks.source_relations=[{...unselected,assessment:'material_gap',point_ids:[scopedPoint.point_id],evidence_ids:[scopedEvidence]} as never];
assert.equal(confirmedCopyReviewScopeConflict(reviewProject,view.packet),false,'a real, bound omission still follows the existing review gate');
// The real historical receipt is optional in CI and never copied into git.
const archived=process.env.CLIPMENTOR_SWATCH_REVIEW;
if(archived){
 const before=await readFile(archived,'utf8'),receipt=JSON.parse(before).result.receipt as NonNullable<ProjectDoc['clipMentorAnalysis']>['production_copy_review'];
 assert(receipt);
 const proof=digestValue(receipt);
 const projection=replayConfirmedCopySuggestion(receipt,proof,'U-cheek','G1',1,0);
 assert.equal(projection.suggestion.disposition,'not_adopted');
 assert.match(projection.suggestion.originalFinding.reason,/手背试色/);
 assert.equal(projection.originalVerdict,'needs_revision');
 assert.equal(projection.remaining.find(unit=>unit.unit_id==='U-cheek')?.findings.length,0);
 for(const group of ['U-hook','U-use']){
  const item=projection.remaining.find(unit=>unit.unit_id===group)!;
  assert.deepEqual(item.findings,receipt.units.find(unit=>unit.unit_id===group)?.findings);
  assert.equal(item.groupValidation.verdict,'insufficient_evidence');
  assert.deepEqual('issues' in item.groupValidation?item.groupValidation.issues:[],['G1:l1_evidence_does_not_match_group']);
 }
 assert.throws(()=>replayConfirmedCopySuggestion(receipt,proof,'U-cheek','G1',0,0),/scope_invalid/);
 assert.throws(()=>replayConfirmedCopySuggestion({...receipt,verdict:'pass'},proof,'U-cheek','G1',1,0),/receipt_changed/);
 assert.equal(await readFile(archived,'utf8'),before);
 console.log('Historical swatch review: one proposal removed, both independent L1 failures and original receipt retained.');
}
const approvedCopy=structuredClone(project);
const approvedGroup=approvedCopy.clipMentorAnalysis!.production_copy_review!.units[0].group_checks!;
approvedGroup.source_relations!.push({...unselected,evidence_ids:[view.packet.units[0].source_context!.evidence_ids[0]]});
assert.equal((await checkCopyProduction(approvedCopy,'clipmentor')).allowed,true,'a saved optional suggestion preserves a valid release');
approvedGroup.source_relations!.push({...unselected,assessment:'material_gap',point_ids:[scopedPoint.point_id],evidence_ids:[scopedEvidence]});
assert.equal((await checkCopyProduction(approvedCopy,'clipmentor')).allowed,false,'a passing overall verdict cannot clear a bound missing decision');
assert.deepEqual(buildCopyTeachingReviewRequest([{case_id:'same',packet:await copyTeachingPacketFromDoc(reviewProject)}]),reviewBefore);
const stale=structuredClone(reviewProject);stale.clipMentorAnalysis!.production_copy_review!.content_digest='f'.repeat(64);assert.equal((await currentReviewRepair(stale)).status,'receipt_stale');
// Actual shared edit engine: resolved frozen style, not just a helper return value.
const caption=view.packet.units[0].lines[0].caption_lines[0];
const engine=makeDraft(project);
const ctx={...engine,templates:[],audio:[],getAgentRunId:()=> 'fixture-run',getCreativeMode:()=> 'clipmentor'} as never;
const add={adds:[{type:'text',text:caption,track:'V1',fromFrame:10000,durationInFrames:30}]};
const resolved=resolveFrozenEditParameters(project,add);
assert.equal((resolved.adds as Array<Record<string,unknown>>)[0].fontSize,28);
assert.equal((resolved.adds as Array<Record<string,unknown>>)[0].color,'#FFFFFF');
const added=executeCoreEditItem(add,ctx);assert(!added.error,JSON.stringify(added));
assert(engine.getState().items.some(i=>i.kind==='text'&&i.props?.text===caption&&i.props.fontSize===28));
const afterAdd=JSON.stringify(engine.getDoc());
const bad=executeCoreEditItem({adds:[{...add.adds[0],color:'#ff0000'}]},ctx);
assert.match(String(bad.error),/frozen_parameter_conflict/);assert.equal(JSON.stringify(engine.getDoc()),afterAdd);
const stage=JSON.parse((view.packet.units[0].picture_plan!.execution_plan!.content.composition as {detail:string}).detail).production_rows[1].stage_label;
const stageResult=executeCoreEditItem({adds:[{type:'text',text:stage,fromFrame:12000,durationInFrames:30}]},ctx);assert(!stageResult.error,'exact declared stage labels remain permitted, without admitting author notes');
const audio=view.audio[0];assert.equal(audio.status,'reusable');
const audioAdd=resolveFrozenEditParameters(project,{adds:[{type:'audio',assetId:audio.assetId,fromFrame:10000}]});
assert.equal((audioAdd.adds as Array<Record<string,unknown>>)[0].durationInFrames,project.assets.find(a=>a.id===audio.assetId)!.durationInFrames);
assert.throws(()=>resolveFrozenEditParameters(project,{updates:[{type:'audio',assetId:audio.assetId,durationInFrames:2}]}),/conflict/);
// Synthetic crop variant of the saved phased fixture; not a new production plan/approval.
// Original-source crop -> exact tool pixels; object key order must not matter.
const phasedDoc=structuredClone(phased.before) as unknown as ProjectDoc;
const phasedInternal=phasedDoc.clipMentorAnalysis!.blueprint[0].internal_review as any;
phasedInternal[phasedInternal.current_picture_plan].delivery_sections[0].picture.crop={left:0.1,top:0.1,right:0.1,bottom:0.1};
const crop=deliveryPictureBindings(phasedDoc).find(b=>b.status==='ready'&&'tool_crop_px' in b)!;
assert(crop&&'asset_id' in crop&&'tool_crop_px' in crop);
if('asset_id' in crop&&'tool_crop_px' in crop){
 const item=phasedDoc.timelines[0].items.find(i=>i.kind==='image'&&i.sourceAssetId===crop.asset_id)!;
 if('display' in crop&&crop.display){item.startFrame=crop.display.ranges[0][0];item.durationInFrames=crop.display.ranges[0][1]-item.startFrame;}
 const px=crop.tool_crop_px!,reordered={bottom:px.bottom,right:px.right,top:px.top,left:px.left};
 assert.doesNotThrow(()=>resolveFrozenEditParameters(phasedDoc,{updates:[{type:'image',itemId:item.id,transform:{crop:reordered}}]}));
 const wrongCrop={...px,left:px.left+10};assert.throws(()=>resolveFrozenEditParameters(phasedDoc,{updates:[{type:'image',itemId:item.id,transform:{crop:wrongCrop}}]}),/conflict/);
 const fixes=frozenParameterEdits(phasedDoc);assert(Array.isArray(fixes.updates));
 const rawSections=phasedInternal[phasedInternal.current_picture_plan].delivery_sections;
 const closing=rawSections[1];closing.picture={...rawSections[0].picture,crop:{left:0.2,top:0.1,right:0.2,bottom:0.1}};delete closing.picture.display;
 closing.evidence_ids=[...rawSections[0].evidence_ids];delete closing.evidence;
 const closingSection=deliverySectionsFromDoc(phasedDoc)[1],sound=deliveryAudio(phasedDoc,closingSection),anchor=phasedDoc.timelines[0].items.find(i=>i.kind==='audio'&&i.sourceAssetId===sound.asset.id)!;
 const second={...structuredClone(item),id:'synthetic-closing-image',startFrame:anchor.startFrame,durationInFrames:1};phasedDoc.timelines[0].items.push(second);
 const both=resolveFrozenEditParameters(phasedDoc,{updates:[{type:'image',itemId:item.id},{type:'image',itemId:second.id}]}).updates as any[];
 assert.deepEqual(both[0].transform.crop,px,'first phase uses its own crop even when the asset is shared');
 assert.notDeepEqual(both[1].transform.crop,px,'the closing phase must not reuse the first crop');
 const outside={...structuredClone(item),id:'synthetic-unrelated-image',startFrame:99999,durationInFrames:1};phasedDoc.timelines[0].items.push(outside);
 assert.equal(((resolveFrozenEditParameters(phasedDoc,{updates:[{type:'image',itemId:outside.id}]}).updates as any[])[0]).transform,undefined,'same image outside either phase is not silently recropped');
}
const config={provider:'minimax',voiceId:'voice',speed:1,pitch:0,volume:1,languageBoost:'Malay',sampleRate:32000,channel:1,audioFormat:'mp3'};
const request={text:caption,...config};
const reusable=structuredClone(project);reusable.assets.push({id:'reuse-audio',kind:'audio',name:'test',src:'/media/uploads/test.mp3',durationInFrames:90,props:{generation:{...request,durationSeconds:3}}});
const reuse=reusableVoiceForRequest(reusable,request);assert.equal(reuse.status,'reusable');assert(reuse.status==='reusable'&&reuse.asset.id==='reuse-audio');
for(const patch of [{text:'changed'},{voiceId:'different'},{pitch:1},{sampleRate:16000},{speed:1.1}])assert.notEqual(reusableVoiceForRequest(reusable,{...request,...patch}).status,'reusable');
delete (reusable.assets.at(-1)!.props!.generation as Record<string,unknown>).pitch;assert.equal(reusableVoiceForRequest(reusable,request).status,'unverified','unknown config cannot claim exact reuse or permission to synthesize');
// Actual preview / native object binding and persisted task transition.
const t=project.timelines.find(t=>t.id===project.activeTimelineId)!;
const facts=productionPreviewFacts(project,t,await copyTeachingPacketFromDoc(project));
const finished={...task,projectId:'fixture',taskId:'fixture-task',status:'awaiting_review',feedbackUsed:false,stage:'self_check',
 completed:{export:{at:1,artifact:{renderId:'render-frozen',revision:revisionOf(project),facts_digest:previewFactsDigest(facts)}}}} as unknown as ProductionTask;
finished.completed.export!.artifact.feedback_project_digest=feedbackProjectDigest(project);
const anchor=await productionFeedbackAnchor(finished,project),target=t.items[0].id;
const legacyProjection=structuredClone(finished);legacyProjection.completed.export!.artifact.facts_digest='a'.repeat(64);
assert.equal((await productionFeedbackAnchor(legacyProjection,project)).preview.facts_digest,'a'.repeat(64),'a new projection algorithm does not stale an identical frozen project');
const changedLegacy=structuredClone(project);changedLegacy.timelines[0].items[0].transform={x:8};await assert.rejects(productionFeedbackAnchor(legacyProjection,changedLegacy),/stale/,'the frozen project digest cannot authorize changed native content');
const selection=structuredClone(project);selection.timelines[0].selectedId=t.items[0].id;selection.timelines[0].selectedIds=[t.items[0].id];
assert.deepEqual((await productionFeedbackAnchor(finished,selection)).preview,anchor.preview,'selection-only changes are not new rendered content');
const changed=structuredClone(project);changed.timelines[0].items[0].transform={x:9};await assert.rejects(productionFeedbackAnchor(finished,changed),/stale/);
const feedback={text:'Move this one object',kind:'execution',preview:anchor.preview,unit_ids:[],item_ids:[target]};
const {panelReviewIssue,panelFeedbackTarget,blueprintReviewGroups,bindBlueprintReview}=await import('./production-panel-review');
const v3=structuredClone(finished);
v3.input.blueprintMode='v3';
const beforeFeedback=structuredClone(v3);
const group={id:'U01',label:'第 1 组'};
for(const selection of [{scope:'whole',confirmed:true},{scope:'group',unitId:'U01'},{scope:'group',unitId:'U01',kind:'content'}]){
 const normalized=panelFeedbackTarget(selection,[group],true);
 assert.equal(normalized.kind,'content');
 await assert.rejects(productionFeedback(v3,{...feedback,kind:normalized.kind,unit_ids:normalized.unitIds??[],item_ids:[]},
  {save:async()=>assert.fail('must not persist rejected feedback'),load:async()=>v3},project),/V3 暂未开放成片内容返修/);
 assert.deepEqual(v3,beforeFeedback);
}
assert.deepEqual((await bindProductionFeedback(v3,project,feedback)).item_ids,[target]);
const bound=await bindProductionFeedback(finished,project,feedback);assert.deepEqual(bound.item_ids,[target]);
for(const patch of [{preview:{...anchor.preview,revision:'stale'}},{preview:{...anchor.preview,renderId:'other'}},{item_ids:['missing']},{unit_ids:['missing']},{item_ids:[]}])await assert.rejects(bindProductionFeedback(finished,project,{...feedback,...patch}));
let persisted:ProductionTask|undefined;
await productionFeedback(finished,feedback,{save:async t=>{persisted=structuredClone(t);},load:async()=>persisted!},project);
assert.equal(persisted!.stage,'edit');assert(persisted!.completed.export===undefined);assert.equal(finished.repairContext!.activeRepair?.final_feedback!==undefined,true);
const local=structuredClone(project);local.timelines[0].items[0].transform={x:2};assert.doesNotThrow(()=>assertLocalFeedbackPreservation(project,local,bound));
local.timelines[0].items[1].transform={x:3};assert.throws(()=>assertLocalFeedbackPreservation(project,local,bound),/unaffected/);
const finishForRange=structuredClone(finished);
finishForRange.status='awaiting_review';finishForRange.completed.export={at:1,artifact:{renderId:anchor.preview.renderId,revision:anchor.preview.revision,
 facts_digest:anchor.preview.facts_digest,feedback_project_digest:feedbackProjectDigest(project)}};
const selectedItem=t.items[0];
const selectedOutput=[selectedItem.startFrame/t.fps,(selectedItem.startFrame+selectedItem.durationInFrames)/t.fps];
assert((await bindProductionFeedback(v3,project,{...feedback,item_ids:[],output_range_seconds:selectedOutput})).item_ids.includes(target));
const boundedRange=await bindProductionFeedback(finishForRange,project,{...feedback,item_ids:[],output_range_seconds:selectedOutput});
assert(boundedRange.item_ids.includes(target),'output-time feedback binds items in the actual preview timeline');
await assert.rejects(bindProductionFeedback(finishForRange,project,{...feedback,item_ids:[],output_range_seconds:[0,999999]}),/range_binding/);
const escapedRange=structuredClone(project);escapedRange.timelines[0].items[0].startFrame=selectedItem.startFrame+1;
assert.throws(()=>assertLocalFeedbackPreservation(project,escapedRange,boundedRange),/feedback_scope_item_moved_outside/);
for(const [reason,kind] of [['suspected_gate_defect','gate'],['feedback_unit_placement_missing','binding'],['teaching_final_narration_repair_no_progress','content']])
 assert.equal(panelReviewIssue(reason)?.kind,kind);
const fixtureGroup={id:'fixture-group',label:'第 1 组'};
const weakClosing=structuredClone(project);
const breakdown=weakClosing.clipMentorAnalysis!.source_breakdown!;
breakdown.source_closing={status:'weak_candidate',segment_id:breakdown.segments.at(-1)!.segment_id,note:'无已确认促单组，仅有弱促单待核'};
assert.deepEqual(blueprintReviewGroups(weakClosing),blueprintReviewGroups(project),'a weak closing note adds no review obligation');
const reviewScope={revision:'fixture',boardIdentity:'fixture-board',groups:[fixtureGroup],endings:[]};
assert.deepEqual(bindBlueprintReview({scope:'whole_blueprint'},reviewScope),{
 revision:'fixture',boardIdentity:'fixture-board',scope:'whole_blueprint',groups:[],endings:[],
});
for(const input of [undefined,{scope:'whole_blueprint',groups:[]},{scope:'whole_blueprint',endingIds:['new_contact']}])
 assert.throws(()=>bindBlueprintReview(input,reviewScope),{kind:'binding',message:reviewMessages.refreshBoard});
assert.throws(()=>bindBlueprintReview({scope:'whole_blueprint'},{...reviewScope,groups:[]}),{kind:'binding',message:reviewMessages.emptyBoard});
assert.deepEqual(panelFeedbackTarget({scope:'group',unitId:fixtureGroup.id},[fixtureGroup],false).unitIds,[fixtureGroup.id]);
for(const invalidTarget of [{scope:'group',unitId:'wrong-group'},{scope:'whole'}])
 assert.throws(()=>panelFeedbackTarget(invalidTarget,[fixtureGroup],true),{kind:'binding',message:reviewMessages.feedbackTarget});
const unchanged=structuredClone(finished);unchanged.status='awaiting_review';unchanged.feedbackUsed=false;const snapshot=JSON.stringify(unchanged);
await assert.rejects(productionFeedback(unchanged,feedback,{save:async()=>{throw Error('write failed');},load:async()=>unchanged},project));
assert.equal(JSON.stringify(unchanged),snapshot,'failed feedback persistence cannot mutate the task');
const bindingRows=registeredAudioBindings(project),frozenLine=(await copyTeachingPacketFromDoc(project)).units[0].lines[0],selected=bindingRows.find(b=>b.lineId===frozenLine.line_id)!;
const alternative={...structuredClone(project.assets.find(a=>a.id===selected.assetId)!),id:'alternative',props:{generation:{text:frozenLine.narration_ms,speed:1,durationSeconds:3}}};
assert.equal(matchMeasuredNarration([frozenLine],[alternative,...project.assets],undefined,bindingRows)[0].assetId,selected.assetId,'explicit frozen choice precedes another matching generated clip');
const changedHash=structuredClone(project.assets);changedHash.find(a=>a.id===selected.assetId)!.sourceContentHash='f'.repeat(64);assert.throws(()=>matchMeasuredNarration([frozenLine],changedHash,undefined,bindingRows),/no matching/);
assert.equal(networkCalls,0);globalThis.fetch=priorFetch;
const size={full_analysis_bytes:Buffer.byteLength(JSON.stringify(historical.clipMentorAnalysis)),current_view_bytes:Buffer.byteLength(JSON.stringify(current))};
assert(size.current_view_bytes<size.full_analysis_bytes);
for(const entry of saved.cases){const doc=entry.doc as unknown as ProjectDoc;console.log('saved-case-bytes',entry.case_id,{analysis:Buffer.byteLength(JSON.stringify(doc.clipMentorAnalysis)),execution_view:Buffer.byteLength(JSON.stringify(await currentExecutionView(doc)))});}
console.log('execution view / constants / audio / repair / feedback: zero-provider positive and adversarial checks passed',size);

const previewFailures=['preview_review_receipt_unavailable','preview_review_timeout_unconfirmed',
 'preview_review_incomplete_generation','preview_review_invalid_judgment_schema',
 'preview_review_evidence_unverified','preview_retry_original_outcome_unavailable'];
const guidance=previewFailures.map(code=>panelReviewIssue('Error: '+code)?.message);
assert(guidance.every(Boolean));
assert.equal(new Set(guidance).size,previewFailures.length,'each stalled review explains its next action');
