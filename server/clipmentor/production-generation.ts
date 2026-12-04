import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

export interface ProductionGeneration {
 qualityRules:'v1';
 referenceRules?:'registered-v1';
 creatorRules?:'creator-teaching-v1'|'creator-teaching-v2'|'creator-teaching-v3';
 spokenReview?:'blind-v1'|'three-layers-v1'|'three-layers-v2'|'three-layers-v3'|'three-layers-v4'|'three-layers-v5';
 visualReview?:'candidate-frames-v1';
 claimReview?:'source-claims-v1';
 authorEvidence?:'scoped-source-v1';
 analysisRegistration?:'source-breakdown-v1';
 revisitPolicy?:'picture-phases-v1';
 commit?:string;
 trackedChanges?:boolean;
}

declare const __CLIPMENTOR_PRODUCTION_BUILD__: ProductionGeneration | undefined;

/** Capture the service's source/build identity once, when this module loads. */
export const loadedProductionGeneration:Promise<ProductionGeneration>=(async()=>{
 const rules={claimReview:'source-claims-v1',authorEvidence:'scoped-source-v1',spokenReview:'three-layers-v5',qualityRules:'v1',referenceRules:'registered-v1',creatorRules:'creator-teaching-v3',visualReview:'candidate-frames-v1',
  analysisRegistration:'source-breakdown-v1',revisitPolicy:'picture-phases-v1'} as const;
 if(typeof __CLIPMENTOR_PRODUCTION_BUILD__!=='undefined')return {...__CLIPMENTOR_PRODUCTION_BUILD__,...rules};
 const built=process.env.OPENCHATCUT_BUILD_COMMIT;
 if(built&&/^[a-f0-9]{40}$/u.test(built))return {...rules,commit:built};
 try{
  const git=promisify(execFile);
  const cwd=fileURLToPath(new URL('../../',import.meta.url));
  const [revision,changes]=await Promise.all([
   git('git',['rev-parse','HEAD'],{cwd,timeout:2000}),
   git('git',['--no-optional-locks','status','--porcelain','--untracked-files=no'],{cwd,timeout:2000}),
  ]);
  const commit=revision.stdout.trim();
  if(/^[a-f0-9]{40}$/u.test(commit))return {...rules,commit,trackedChanges:!!changes.stdout.trim()};
 }catch{/* Packaged installs can lack Git and a build stamp. */}
 return rules;
})();

export function requiresTeachingLine(input:{panelDelivery?:{creatorQuality?:'v1'}}) {
 return input.panelDelivery?.creatorQuality==='v1';
}

/** A paused task retains the contract frozen at admission. */
export function usesCreatorRubric(input: {blueprintGeneration?: ProductionGeneration; panelDelivery?: {creatorQuality?: 'v1'}}) {
 return input.panelDelivery?.creatorQuality === 'v1' && input.blueprintGeneration?.creatorRules === 'creator-teaching-v3';
}

export function usesThreeTeachingLayers(rule:ProductionGeneration['spokenReview']){
 return rule==='three-layers-v1'||usesBoundTeachingWindows(rule);
}

export function usesBoundTeachingWindows(rule:ProductionGeneration['spokenReview']){
 return rule==='three-layers-v2'||rule==='three-layers-v3'||usesReplayEditing(rule);
}

export function usesReplayEditing(rule:ProductionGeneration['spokenReview']){
 return rule==='three-layers-v4'||rule==='three-layers-v5';
}
