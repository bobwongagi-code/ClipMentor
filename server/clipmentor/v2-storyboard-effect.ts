import type {StageContext} from './production-types';
import type {V2Generation} from './v2-blueprint-generator';
import type {V2DossierFacts,V2SourceDossier} from './v2-source-dossier';

type StoryboardReceipt = {dossier:V2DossierFacts; generation:V2Generation};

/** Save the exact model inputs needed for adaptation in the same checkpoint as its result. */
export async function runV2StoryboardEffect(
  stage:Pick<StageContext,'effect'|'hasEffect'>,sourceHash:string,prepare:()=>Promise<V2SourceDossier>,
  generate:(dossier:V2SourceDossier,frozen?:V2Generation)=>Promise<V2Generation>,
):Promise<StoryboardReceipt>{
  const reserve=async(name:string,frozen?:V2Generation)=>{
    const prepared=stage.hasEffect?.('model',name)?undefined:await prepare();
    return stage.effect<StoryboardReceipt|V2Generation>('model',name,async()=>{
      const dossier=prepared??await prepare();
      const generation=await generate(dossier,frozen);
      const {transcription,sentences,frames,metrics}=dossier;
      return {dossier:{transcription,sentences,frames,metrics},generation};
    });
  };
  const prior=await reserve('blueprint-v2');
  // Old in-flight results contain the approved copy but do not carry a reproducible storyboard.
  const receipt='dossier' in prior?prior:await reserve('blueprint-v2-storyboard-recovery',prior);
  if(!('dossier' in receipt)||receipt.dossier.transcription.source_hash!==sourceHash||!receipt.generation.storyboard)
    throw Error('storyboard_document_v2_effect_binding_changed');
  return receipt;
}
