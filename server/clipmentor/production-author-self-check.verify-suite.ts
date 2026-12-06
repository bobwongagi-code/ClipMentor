import {authorInvitationPicture} from './production-invitation-picture';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import type { ProjectDoc } from '../../src/editor/types';
import { createAgentRun, type AgentRunContext, type AgentRunRecord } from '../../src/persist/agentRuntimeStore';
import { runtimeEvent } from '../agent-runs/store-values';
import { authorSelfCheckMessage, blockingAuthorBlueprintChecks, checkProductionAuthorBlueprint, productionAuthorCheckMessage,
  readAuthorCheckAttachment, usesProductionAuthorCheck } from './production-author-self-check';
import { uploadDir } from '../media-dir';
import type { createProductionPreparation } from './production-readiness';
import type { EffectKind, ProductionTask, StageContext } from './production-task';

export async function verifyRegisteredRecruitmentPoster() {
  const root = await mkdtemp(join(tmpdir(), 'author-s7-poster-'));
  const previous = process.env.OPENCHATCUT_DATA_DIR;
  process.env.OPENCHATCUT_DATA_DIR = root;
  try {
    const filename = 'original-poster.png';
    const artwork = await sharp(Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"><rect width="120" height="180" fill="#805995"/>'
      + '<text x="8" y="40" fill="white">Antibakteria</text></svg>',
    )).png().toBuffer();
    const digest = createHash('sha256').update(artwork).digest('hex');
    const binding = { asset_id: 'registered-cta', src: '/media/uploads/' + filename, sha256: digest };
    const poster = { ...binding, description: 'Complete original artwork',
      layout: { kind: 'recruitment_card' as const, poster: binding } };
    await mkdir(uploadDir(), { recursive: true });
    await writeFile(join(uploadDir(), filename), artwork);
    const payload = 'Nak bekerjasama? Hubungi kami.';
    const packet={delivery_sections:[{section_id:'new_contact',picture:poster}]} as
      Parameters<typeof authorInvitationPicture>[0];
    const scope={ctaAssetId:binding.asset_id,ctaAssetHash:digest} as NonNullable<ProductionTask['input']['panelDelivery']>;
    assert.equal(authorInvitationPicture(packet,scope),poster);
    assert.throws(()=>authorInvitationPicture(packet,{...scope,ctaAssetId:'different'}),/registration_mismatch/);
    assert.throws(()=>authorInvitationPicture(packet,{...scope,ctaAssetHash:'0'.repeat(64)}),/registration_mismatch/);
    const independent = await authorSelfCheckMessage(payload, poster);
    assert(Array.isArray(independent.content), 'independent visual review can still inspect the full poster');
    assert.equal(independent.content[1].type, 'image');
    const author = await productionAuthorCheckMessage(payload, poster);
    assert(typeof author.content === 'string' && author.content === payload,
      'S7 receives authored text and registered terms without original poster pixels');
    const composed = { ...binding, description: 'A newly composed card', layout: {
      kind: 'product_commission' as const,
      product_crop: { left: 0, right: 0, top: 0, bottom: .5 },
      commission_crop: { left: 0, right: 0, top: .5, bottom: 0 },
    } };
    assert(Array.isArray((await productionAuthorCheckMessage(payload, composed)).content));
    await assert.rejects(productionAuthorCheckMessage(payload, { ...poster, crop: composed.layout.product_crop }), /delivery_original_poster_not_whole/);
    await assert.rejects(productionAuthorCheckMessage(payload, {
      ...poster, layout: { ...poster.layout, poster: { ...binding, asset_id: 'wrong' } },
    }), /delivery_original_poster_not_whole/);
    const source={panelTeachingReview:true,editorialPolicy:'exemplar-v1',narration:payload};
    const receipt=readAuthorCheckAttachment(JSON.stringify(['S2','S3','S4','S7'].map(id=>({
      id,reference:payload,reason:'Check only the authored words.',status:id==='S7'?'unresolved':'ok',
    }))),source);
    assert.equal(receipt.checks.find(check=>check.id==='S4')?.status,'ok');
    assert.deepEqual(blockingAuthorBlueprintChecks(receipt.checks,true,true),[]);
    assert.deepEqual(blockingAuthorBlueprintChecks(receipt.checks,true,false),[]);
    const unauthorized=receipt.checks.map(check=>check.id==='S4'?{...check,status:'fix' as const}:check);
    assert.deepEqual(blockingAuthorBlueprintChecks(unauthorized,true,false).map(check=>check.id),['S4']);
    await writeFile(join(uploadDir(), filename), Buffer.from('changed original artwork'));
    await assert.rejects(productionAuthorCheckMessage(payload, poster), /delivery_layout_media_changed/);
  } finally {
    if (previous === undefined) delete process.env.OPENCHATCUT_DATA_DIR;
    else process.env.OPENCHATCUT_DATA_DIR = previous;
    await rm(root, { recursive: true, force: true });
  }
}

export async function verifyAuthorSelfCheckRecovery(
  doc: ProjectDoc, prepared: Awaited<ReturnType<typeof createProductionPreparation>>,
) {
  const brief='Fixture self-check guide';
  const task={
    taskId:'fixture-task',projectId:'author-check-exact-recovery',stage:'copy_review',
    projectRevision:'saved-revision',repairs:0,feedbackUsed:false,updatedAt:150,createdAt:10,
    completed:{blueprint:{at:100,artifact:{revision:'saved-revision'}}},effects:{},
    input:{brief,author:{provider:'fixture-provider',model:'fixture-model'},panelDelivery:{editorialPolicy:'exemplar-v1'}},
  } as unknown as ProductionTask;
  const names:string[]=[];
  const prefix='copy_review:initial:0:';
  const stage:StageContext={
    signal:new AbortController().signal,
    async effect<T>(_kind:EffectKind,name:string,_work:(id:string)=>Promise<T>,recover?:(id:string)=>Promise<T>){
      names.push(name);
      const effect=task.effects[prefix+name];
      if(!effect)throw Error('capture operation binding');
      if(effect.status==='completed')return structuredClone(effect.result) as T;
      assert.ok(recover);
      return recover(effect.operationId);
    },
  };
  const check=()=>checkProductionAuthorBlueprint(task,stage,doc,prepared,brief,[],undefined,true);
  for(const audience of ['new_contact','existing_partner'] as const){
    const child={...task,input:{...task.input,humanBlueprintReview:true,
      panelDelivery:{...task.input.panelDelivery!,audience}}};
    assert.equal(usesProductionAuthorCheck(child,false),false,`${audience} production must proceed to copy review`);
  }
  for(const remaining of [0,1]){
    const deferred=await checkProductionAuthorBlueprint(task,{...stage,remaining:()=>remaining},doc,prepared,brief,[],undefined,true);
    assert.equal(deferred.referenceIssues?.[0].value,'author_check_budget_reserved_for_production');
  }
  assert.deepEqual(names,[],'an optional diagnostic never consumes the last model slot');
  await assert.rejects(check(),/capture operation binding/);
  const operation=names.pop()!;
  const sourceDigest=operation.split(':')[1];
  const key=prefix+operation;
  const receipt=(runId:string,text:string,digest=sourceDigest):AgentRunRecord=>{
    const events:[string,unknown][]=[['text-delta',{text}],['done',{status:'completed'}]];
    return {version:1,runId,projectId:task.projectId,status:'completed',askOnly:true,userInputPreview:'',
      userInputDigest:digest,createdAt:105,updatedAt:140,backend:'api',provider:task.input.author.provider,
      modelId:task.input.author.model,context:{requestShapeHash:'d'.repeat(64),transportStatus:'completed'} as AgentRunContext,
      artifactIds:[],checkpointIds:[],proposalIds:[],events:events.map(([type,data],i)=>({
        ...runtimeEvent({id:i+1,type,data,at:105+i}),eventId:`${runId}:${i}`,projectId:task.projectId,runId,
        sequence:i+1,createdAt:105+i,
      }))};
  };
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async()=>{throw Error('Unexpected network in self-check recovery fixture');};
  try {
    const checks=['S2','S3','S4','S7'].map(id=>({id,status:'ok',reference:brief,reason:'Current input'}));
    const oldFinding=checks.map(row=>row.id==='S7'?{...row,status:'unresolved',reason:'Merchant artwork'}:row);
    const latest=receipt('fresh-complete',JSON.stringify(checks));
    await createAgentRun(receipt('obsolete-approval',JSON.stringify(oldFinding)));
    await createAgentRun(latest);
    task.effects[key]={kind:'model',operationId:latest.runId,status:'reserved'};
    assert.deepEqual((await check()).checks,checks,'an older S7 disagreement cannot rewrite the exact current receipt');
    const unreadable=receipt('damaged-format',JSON.stringify(checks.map(row=>row.id==='S3'?{...row,reference:999}:row)));
    await createAgentRun(unreadable);
    task.effects[key]={kind:'model',operationId:unreadable.runId,status:'reserved'};
    const partial=await check();
    assert.equal(partial.referenceIssues?.[0].field,'S3.reference[0]');
    assert.deepEqual(partial.checks.map(row=>row.id),['S2','S4','S7']);
    task.effects[key]={kind:'model',operationId:unreadable.runId,status:'completed',result:partial};
    assert.deepEqual(await check(),partial,'cold read keeps the diagnostic without promoting it to an approval');
    const wrong=receipt('wrong-digest',JSON.stringify(checks),'e'.repeat(64));
    await createAgentRun(wrong);
    task.effects[key]={kind:'model',operationId:wrong.runId,status:'reserved'};
    assert.equal((await check()).referenceIssues?.[0].value,'blueprint_author_self_check_recovery_run_unverified');
    task.effects[key]={kind:'model',operationId:'provider-502',status:'failed',error:'Error: provider 502'};
    assert.equal((await check()).referenceIssues?.[0].value,'blueprint_author_self_check_recovery_run_unverified');

    const truncated=receipt('truncated-run',JSON.stringify(checks));
    await createAgentRun({...truncated,events:truncated.events.slice(1)});
    task.effects[key]={kind:'model',operationId:truncated.runId,status:'reserved'};
    assert.equal((await check()).referenceIssues?.[0].value,'blueprint_author_self_check_recovery_incomplete');
    const projected=receipt('redacted-run','password: synthetic-short-value');
    await createAgentRun(projected);
    task.effects[key]={kind:'model',operationId:projected.runId,status:'reserved'};
    assert.equal((await check()).referenceIssues?.[0].value,'blueprint_author_self_check_recovery_text_changed');
    task.effects[key]={kind:'model',operationId:'mismatch',status:'completed',result:partial};
    await assert.rejects(check(),/recovery_binding_mismatch/);
    assert(names.every(name=>name===operation),'one operation identity, no format retries');
  } finally { globalThis.fetch=oldFetch; }
}
