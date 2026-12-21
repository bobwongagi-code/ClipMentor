import type {ProductionTask,StageContext} from './production-types';
import type {CreatorStoryboardDocument} from './creator-storyboard-document';
import type {V2Storyboard,V2StoryboardPlan} from './v2-storyboard-plan';
import type {V2Generation} from './v2-blueprint-generator';
import type {V2DossierFacts,V2SourceDossier} from './v2-source-dossier';

type StoryboardReceipt = {dossier:V2DossierFacts; generation:V2Generation};

export function matchReviewedStoryboard(sourceHash:string, plan:V2StoryboardPlan, document:CreatorStoryboardDocument) {
  if (sourceHash !== document.source_sha256 || plan.length !== document.rows.length) return;
  for (const [i, row] of plan.entries()) {
    const saved = document.rows[i];
    if (row.range.some((n,index) => n !== saved.source_range_seconds[index]) ||
      row.frames.length !== saved.source_samples?.length || row.frames.some(({frame,sample},index) => {
        const signed = saved.source_samples![index];
        return frame !== saved.source_frames[index] || sample.sha256 !== signed.sha256 ||
          sample.pts !== signed.pts || sample.seconds !== signed.seconds;
      })) return;
  }
  return {rows:plan, shots:plan.map(({id,frames},i) => ({
    id, frame_ids:frames.map(frame => frame.id), shot_ms:document.rows[i].shot_ms,
  }))};
}

/** Save the exact model inputs needed for adaptation in the same checkpoint as its result. */
export async function runV2StoryboardEffect(
  stage:Pick<StageContext,'effect'|'hasEffect'>,sourceHash:string,prepare:()=>Promise<V2SourceDossier>,
  generate:(dossier:V2SourceDossier,frozen?:V2Generation,reviewed?:V2Storyboard,operationId?:string)=>Promise<V2Generation>,
  revision?:{document:CreatorStoryboardDocument; rejectedStoryboard:boolean},
  retry?:ProductionTask['blueprintDraftRetry'],
):Promise<StoryboardReceipt>{
  const copyOnly = 'blueprint-v2-revise-copy';
  let prepared:V2SourceDossier | undefined;
  let reviewed:V2Storyboard | undefined;
  const bindReviewed=(dossier:V2SourceDossier)=>{
    const match=revision && matchReviewedStoryboard(sourceHash,dossier.storyboardPlan!,revision.document);
    if (!match) throw Error('storyboard_document_v2_effect_binding_changed');
    return match;
  };
  const reserve=async(name:string,frozen?:V2Generation)=>{
    if (!prepared && !stage.hasEffect?.('model',name)) prepared=await prepare();
    return stage.effect<StoryboardReceipt|V2Generation>('model',name,async operationId=>{
      const dossier=prepared??await prepare();
      // Cold resume of an already reserved copy-only effect skipped the preparation above.
      if (!reviewed && !frozen && (name===copyOnly || retry?.originalName===copyOnly)) reviewed=bindReviewed(dossier);
      const generation=await generate(dossier,frozen,reviewed,operationId);
      const {transcription,sentences,frames,metrics}=dossier;
      return {dossier:{transcription,sentences,frames,metrics},generation};
    });
  };
  let name = 'blueprint-v2';
  if (retry) {
    name = retry.effectName;
    if (retry.originalName === copyOnly && !stage.hasEffect?.('model',name)) {
      prepared = await prepare();
      reviewed=bindReviewed(prepared);
    }
  } else if (revision && stage.hasEffect?.('model',copyOnly)) name=copyOnly;
  else if (revision && (!stage.hasEffect?.('model',name) || revision.rejectedStoryboard)) {
    prepared=await prepare();
    reviewed=matchReviewedStoryboard(sourceHash,prepared.storyboardPlan!,revision.document);
    if (reviewed) name=copyOnly;
  }
  const prior=await reserve(name);
  // Old in-flight results contain the approved copy but do not carry a reproducible storyboard.
  const receipt='dossier' in prior?prior:await reserve('blueprint-v2-storyboard-recovery',prior);
  if(!('dossier' in receipt)||receipt.dossier.transcription.source_hash!==sourceHash||!receipt.generation.storyboard)
    throw Error('storyboard_document_v2_effect_binding_changed');
  return receipt;
}
