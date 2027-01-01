import {sha256File} from '../../shared/node-content-hash';
import {digestValue} from '../agent-runs/store-values';
import type {ProjectDoc} from '../../src/editor/types';
import type {ProductionTask,StageContext} from './production-types';
import type {V2SourceDossier} from './v2-source-dossier';
import {v3Checkpoints,blueprintRetries} from './v2-stage-checkpoints';
import {checkFinal,checkMentor,checkPlan,hashBody,protocolHash} from './v3-protocol';
import {cutplanBody,encodeMovie,finalBody,mentorBody,prepareClips} from './v3-media';
import {compileBlueprint,requireSource,translateQuotes} from './v3-adapter';
import {serialTransport,type Phase} from './v3-transport';

export async function runSingleTrack(task:ProductionTask,stage:StageContext,doc:ProjectDoc,path:string,hash:string,
  prepare:()=>Promise<V2SourceDossier>,transport=serialTransport) {
  const {signal,saveBlueprintCheckpoint,recordBlueprintRequest}=stage;
  if(task.input.protocolHash!==protocolHash||task.input.blueprintMode!=='v3')throw Error('v3_protocol_changed');
  if(!recordBlueprintRequest||!saveBlueprintCheckpoint)throw Error('v3_journal_required');
  const d=await prepare();
  requireSource(d,hash);
  const fps=doc.timelines.find(t=>t.id===doc.activeTimelineId)?.fps;
  if(!fps||fps<=0)throw Error('v3_timeline_invalid');
  const binding=digestValue({hash,fps,asr:d.transcription,sentences:d.sentences,metrics:d.metrics,plan:d.storyboardPlan,
    protocolHash,product:task.input.product,scope:task.input.panelDelivery,brief:task.input.brief,
    source:task.input.sourceAssetId,feedback:task.feedbackUsed,epoch:task.repairs});
  const receipt=await stage.effect('model','blueprint-v3-'+protocolHash,async operationId=>{
    const {saved,save}=v3Checkpoints(task,operationId,hash,binding,saveBlueprintCheckpoint);
    const bodies=saved.bodies!;
    const send=transport(signal,blueprintRetries(task.input),r=>recordBlueprintRequest(operationId,r));
    async function request(phase:Phase,body:string,prior?:unknown) {
      const sha=hashBody(body);
      if(prior!==undefined) {
        if(bodies[phase]!==sha)throw Error('v3_request_binding_changed');
        return prior;
      }
      bodies[phase]=sha;
      return send(phase,body);
    }
    const duration=d.transcription.duration_seconds;
    const movie=await encodeMovie(path,[0,duration],3,signal);
    const plan=checkPlan(await request('cutplan',cutplanBody(movie.bytes,duration,d.sentences),saved.cutplan),duration);
    if(!saved.cutplan)await save({cutplan:plan});
    const clips=await prepareClips(path,plan,d,signal);
    const mentor=checkMentor(await request('mentor',mentorBody(plan,clips),saved.mentor),clips);
    if(!saved.mentor)await save({mentor});
    const final=checkFinal(await request('final',await finalBody(path,clips,mentor,signal),saved.final),mentor,clips);
    if(!saved.final)await save({final});
    const translations=saved.translations??await translateQuotes(plan,final,d,doc,body=>request('translation',body));
    if(!saved.translations)await save({translations});
    const result=compileBlueprint(plan,clips,final,translations,d,fps,task.input.product);
    result.generation.v3Evidence={operationId,bodies,translationDegraded:translations.degraded,
      sensors:clips.map(c=>({id:c.id,degraded:c.detection.degraded,cuts:c.cuts.map(p=>p.original_s)}))};
    return {...result,binding};
  });
  if(receipt.binding!==binding||await sha256File(path)!==hash)throw Error('v3_source_binding_changed');
  return receipt;
}
