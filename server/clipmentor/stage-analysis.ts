import type {HandoffPolicy} from '../../shared/clipmentor-handoff';
import {revisionOf} from '../../src/agent/external-edit-session';
import {isClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {copyPreparationReady} from '../../src/clipmentor/source-breakdown';
import type {ProjectDoc} from '../../src/editor/types';
import {digestValue} from '../agent-runs/store-values';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import type {openHeadlessEditor} from './headless-editor';
import {intactAsset} from './material-intake';
import {restoreTeachingAnalysis,teachingAnalysisAuthority,type recoveredAnalysisWrite} from './production-analysis-recovery';
import {assertReferenceRepairTeaching,type retainedReferenceRepairTeaching} from './production-source-policy';
import {panelBlueprintRequirementsDigest,productionReviewRequirements} from './production-review-requirements';
import {retireTeachingDrafts,teachingDraftPointersDigest,teachingPointGaps,type BaselineSource} from './teaching-baseline-source';
import {pendingSelectionRepair,type TeachingRepairScope} from './production-teaching-repair-scope';
import type {ProductionTask,StageContext,StageResult,TeachingAnalysisPublication} from './production-types';

type StageEditor=Awaited<ReturnType<typeof openHeadlessEditor>>;

export async function resumeTeachingAnalysis(
 task:ProductionTask,stage:StageContext,editor:StageEditor,publication:TeachingAnalysisPublication,
 setCopyDigest:(digest:string)=>void,
):Promise<StageResult>{
 const stored=editor.getDoc();
 const restored=restoreTeachingAnalysis(task,stored,editor.revision);
 if(!restored)throw Error('production_teaching_analysis_publication_unconfirmed');
 const source=restored.assets.find(asset=>asset.id===task.input.sourceAssetId);
 if(!source||!await intactAsset(source))throw Error('Original source changed');
 if(publication.inputDigest!==teachingAnalysisAuthority(task,await productionReviewRequirements(task.projectId)))
  throw Error('production_teaching_analysis_requirements_changed');
 await stage.assertCurrent?.();
 if(editor.revision===publication.baseRevision&&editor.revision!==publication.revision){
  setCopyDigest(teachingDraftPointersDigest(restored));
  editor.context.commands.applyDoc(restored);
  await editor.commit();
  if((await loadOfflineStoredProject(task.projectId))?.revision!==publication.revision)
   throw Error('production_saved_readback_mismatch');
 }
 return {artifact:publication.artifact};
}

export function createTeachingAnalysisStage({
 task,stage,editor,policy,requirementsDigest,selectionRepair,baselineSource,frozenCopyDigest,setCopyDigest,
 retainedReferenceTeaching,runId,exemplarRead,
}:{
 task:ProductionTask;
 stage:StageContext;
 editor:StageEditor;
 policy:HandoffPolicy|null;
 requirementsDigest:string;
 selectionRepair?:TeachingRepairScope;
 baselineSource:(doc:ProjectDoc)=>BaselineSource;
 frozenCopyDigest:string|undefined;
 setCopyDigest:(digest:string)=>void;
 retainedReferenceTeaching:ReturnType<typeof retainedReferenceRepairTeaching>;
 runId:string;
 exemplarRead?:{file:string;sha256:string};
}){
 const requirementsCurrent=async()=>
  panelBlueprintRequirementsDigest(await productionReviewRequirements(task.projectId))===requirementsDigest;
 const checkpoint=async(next:ProjectDoc,recoveredWrite?:ReturnType<typeof recoveredAnalysisWrite>)=>{
  if(teachingDraftPointersDigest(next)!==frozenCopyDigest)throw Error('teaching_baseline_analysis_cannot_write_copy');
  assertReferenceRepairTeaching(retainedReferenceTeaching,next);
  const publicationDoc=retireTeachingDrafts(next);
  const analysis=publicationDoc.clipMentorAnalysis!;
  const revision=revisionOf(publicationDoc);
  const artifact={revision,analysisRevision:analysis.revision,runId,exemplarRead,
   ...(recoveredWrite?{recoveredAnalysisWrite:recoveredWrite}:{}),semantic_quality:'not_certified_by_structure'};
  const publication={baseRevision:editor.revision,revision,repairEpoch:task.repairs,
   inputDigest:teachingAnalysisAuthority(task,policy),outputDigest:digestValue(publicationDoc),artifact,analysis};
  if(!task.teachingAnalysisPublication||digestValue(task.teachingAnalysisPublication)!==digestValue(publication))
   await stage.checkpointTeachingAnalysis?.(publication);
  return {publicationDoc,revision,artifact};
 };

 return {
  async checkpointWrite(draft:ProjectDoc,stop:AbortController):Promise<string[]|undefined>{
   const analysis=draft.clipMentorAnalysis;
   const pending=selectionRepair?pendingSelectionRepair(selectionRepair,draft):[];
   if(pending.length)return pending;
   if(isClipMentorAnalysis(analysis)&&analysis.source.asset_id===task.input.sourceAssetId
     &&analysis.points.length&&analysis.blueprint.length&&analysis.evidence.length
     &&analysis.source_breakdown?.review_scope?.kind==='full_source'&&copyPreparationReady(draft)
     &&!teachingPointGaps(baselineSource(draft),draft).length&&await requirementsCurrent()){
    try{await checkpoint(draft);}
    catch(error){stop.abort(error);throw error;}
   }
  },
  async publish(next:ProjectDoc,recoveredWrite:ReturnType<typeof recoveredAnalysisWrite>):Promise<StageResult>{
   const pending=selectionRepair?pendingSelectionRepair(selectionRepair,next):[];
   if(pending.length)throw Error('teaching_baseline_repair_no_progress: 尚未改动 '+pending.join('、'));
   if(!await requirementsCurrent())
    return {artifact:{revision:editor.revision,reason:'review_requirements_changed'},repair:'analysis'};
   const {publicationDoc,revision,artifact}=await checkpoint(next,recoveredWrite);
   if(!await requirementsCurrent())
    return {artifact:{revision:editor.revision,reason:'review_requirements_changed'},repair:'analysis'};
   editor.context.commands.applyDoc(publicationDoc);
   setCopyDigest(teachingDraftPointersDigest(publicationDoc));
   await editor.commit();
   if((await loadOfflineStoredProject(task.projectId))?.revision!==revision)
    throw Error('production_saved_readback_mismatch');
   return {artifact};
  },
 };
}
