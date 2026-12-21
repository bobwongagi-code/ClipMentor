import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {createProductionStageEffects} from './production-stage-effects';
import type {ProductionTask, BlueprintRequest} from './production-types';
import {draftEffectKey,retryDraftName} from './blueprint-draft-retry';
import {generateV2Blueprint} from './v2-blueprint-generator';
import {V2JournalError} from './v2-model-request';
import {blueprintRetries,stageCheckpoints} from './v2-stage-checkpoints';
import type {V2SourceDossier} from './v2-source-dossier';
import {requireViewingNotes} from './v2-viewing-notes';

const phases=['notes','draft','polish','review'] as const;
type Phase = BlueprintRequest['phase'];
const noop=async()=>{};
const primary='blueprint-v2';
function task(source_sha256:string) {
  return {stage:'blueprint',feedbackUsed:false,repairs:0,effects:{},completed:{analysis:{artifact:{source_sha256}}},
    attempts:{model:0},input:{gatewayRecovery:'bounded',budget:{model:6}}} as unknown as ProductionTask;
}

async function verifyConcurrentJournal() {
  const current=task('fixture');
  const recorded:string[][]=[];
  let active=0;
  const stage=createProductionStageEffects(current,{check:()=>{},checkPause:noop,published:noop,save:async()=>{
    const owner=current.effects[draftEffectKey(current,primary)];
    if (!owner.requests || owner.status!=='reserved') return;
    assert.equal(++active,1,'only one task store write can be in progress');
    await settle();
    recorded.push(owner.requests.map(r=>r.outcome));
    active--;
  }});
  await stage.effect('model',primary,async id=>{
    const entries=(['r2','inline_video'] as const).map((route,i):BlueprintRequest=>({
      phase:'notes',route,requestId:'fixture-'+i,attempt:i+1,startedAt:new Date().toISOString(),outcome:'pending',
    }));
    await Promise.all(entries.map(row=>stage.recordBlueprintRequest(id,row)));
    await assert.rejects(stage.recordBlueprintRequest(id,entries[0]),/duplicate_request/);
    await Promise.all(entries.map((row,i)=>stage.recordBlueprintRequest(id,{
      ...row,outcome:i?'response_parsed':'cancelled',
    })));
    return {ok:true};
  });
  assert.deepEqual(recorded,[['pending'],['pending','pending'],['cancelled','pending'],['cancelled','response_parsed']]);
  assert.equal(current.attempts.model,1);
  console.log('Batch 1 journal PASS · 2 parallel lanes, 4 ordered writes, 1 model reservation');
}

async function verifyNotesRounds(dossier:V2SourceDossier, valid:unknown) {
  const signal = new AbortController().signal;
  const {input}=task('fixture');
  for (const firstPassOnly of [true,undefined] as const) {
    input.budget.firstPassOnly=firstPassOnly;
    input.gatewayRecovery=firstPassOnly?'bounded':'none';
    let calls=0;
    await assert.rejects(generateV2Blueprint({dossier,product:{name:'',category:''},brief:'',signal,
      policy:{allowRetry:blueprintRetries(input)},request:async()=>{calls++;return {};}}),/viewing_inputs_unavailable/);
    assert.equal(calls,1);
  }
  mock.timers.enable({apis:['setTimeout']});
  try {
    let attempts=0;
    const result=requireViewingNotes(dossier,async()=>++attempts===1?{}:valid,signal);
    await settle();
    mock.timers.tick(2999);
    await settle();
    assert.equal(attempts,1);
    mock.timers.tick(2001);
    assert.ok((await result).teaching_turns.length);
    assert.equal(attempts,2);
    const stop=new AbortController();
    const abort=assert.rejects(requireViewingNotes(dossier,async()=>{attempts++;return {};},stop.signal),/stop notes/);
    await settle();
    stop.abort(Error('stop notes'));
    await abort;
    assert.equal(attempts,3);
  } finally {mock.timers.reset();}
}

export async function verifyStageCheckpoints(dossier:V2SourceDossier, replies:Record<Phase,unknown>) {
  await verifyConcurrentJournal();
  await verifyNotesRounds(dossier,replies.notes);
  const hash=dossier.transcription.source_hash;
  const signal=new AbortController().signal;
  const calls:Phase[]=[];
  const boundaries=new Map<Phase,string>();
  let visualCalls=0;
  function run(current:ProductionTask,name=primary,failure?:Phase) {
    const stage=createProductionStageEffects(current,{check:()=>{},checkPause:noop,published:noop,save:async()=>{
      const cp=current.blueprintCheckpoint;
      const phase=phases.findLast(p=>cp?.[p]);
      const owner=current.effects[draftEffectKey(current,name)];
      if (phase && cp?.operationId===owner.operationId && owner.status==='reserved' &&
          cp.requestCount===owner.requests?.length) boundaries.set(phase,JSON.stringify(current));
    }});
    return stage.effect('model',name,async id=>generateV2Blueprint({dossier,signal,brief:'',product:{name:'Test',category:'fixture'},
      checkpoints:stageCheckpoints(current,stage.saveBlueprintCheckpoint,id,hash,()=> 'fixture'),
      visualReview:async()=>{
        visualCalls++;
        return {stages:[],images:[Buffer.from('private')],planDigest:'plan',accepts:async()=>true};
      },
      request:async(_prompt,_body,_schema,_images,phase)=>{
        calls.push(phase);
        const row:BlueprintRequest={phase,route:phase==='notes'?'inline_video':'frames',attempt:1,
          requestId:id+phase,startedAt:new Date().toISOString(),outcome:'pending'};
        await stage.recordBlueprintRequest(id,row);
        await stage.recordBlueprintRequest(id,{...row,outcome:failure===phase?'request_failed':'response_parsed'});
        if (phase===failure) throw new V2JournalError('injected_stage_interruption');
        return structuredClone(replies[phase]);
      },
    }));
  }
  for (const failure of ['draft','polish','review'] as const) {
    const current=task(hash);
    calls.length=0;
    await assert.rejects(run(current,primary,failure),/injected_stage_interruption/);
    const index=phases.indexOf(failure);
    assert.deepEqual(calls,phases.slice(0,index+1));
    assert.deepEqual(phases.filter(k=>current.blueprintCheckpoint?.[k]),phases.slice(0,index));
    const restored=JSON.parse(JSON.stringify(current)) as ProductionTask;
    calls.length=0;
    await assert.rejects(run(restored),/effect_outcome_failed/);
    const result=await run(restored,retryDraftName);
    assert.equal(result.review.status,'retained');
    assert.deepEqual(calls,phases.slice(index));
    assert.equal(restored.attempts.model,2);
    assert.equal(restored.effects[draftEffectKey(restored,primary)].status,'failed');
    assert.equal(restored.blueprintCheckpoint?.review?.review.status,'retained');
    const cp=restored.blueprintCheckpoint!;
    assert.ok(cp.polish?.checkedBlueprint);
    assert.deepEqual(Object.keys(cp.polish).sort(),['checkedBlueprint','unpolished']);
    assert.doesNotMatch(JSON.stringify(cp),/Buffer|private|copyErrors|labelReviewGroups|accepts|videoUrl/);
  }
  const initial=task(hash);
  const expected=await run(initial);
  const cold=new Map(boundaries);
  const previous=initial.blueprintCheckpoint!;
  assert.equal(JSON.parse(cold.get('notes')!).blueprintCheckpoint.scope,undefined);
  const changed=stageCheckpoints(initial,noop,previous.operationId,hash,()=>({plan:'different'}))!;
  assert.deepEqual(changed.saved.notes,previous.notes);
  assert.equal(changed.saved.draft,undefined);
  assert.throws(()=>changed.bindCopy(),/checkpoint_binding_changed/);
  const next=stageCheckpoints(initial,noop,'new-operation',hash,()=>({plan:'different'}))!;
  next.bindCopy();
  assert.deepEqual(next.saved.notes,previous.notes);
  assert.equal(next.saved.draft,undefined);
  assert.equal(next.saved.review,undefined);
  const fresh=stageCheckpoints(task(hash),noop,'trace',hash,()=>({plan:'fixture'}))!;
  const trace=[{stage:'notes',provider:'gemini',stage_model_used:'fixture',fallback_triggered:false,
    validation_outcome:'accepted',latency_ms:1} as const];
  await fresh.save('notes',previous.notes!,trace);
  fresh.bindCopy();
  assert.deepEqual(fresh.saved.trace,trace);
  console.log('Batch 2 binding PASS · source-only notes, changed plan rejects stale copy, trace retained');
  assert.equal(cold.size,4);
  for (const [phase,serialized] of cold) {
    const current=JSON.parse(serialized) as ProductionTask;
    calls.length=visualCalls=0;
    const result=await run(current);
    assert.deepEqual(JSON.parse(JSON.stringify(result)),JSON.parse(JSON.stringify(expected)));
    assert.deepEqual(calls,phases.slice(phases.indexOf(phase)+1));
    assert.equal(visualCalls,phase==='review'?0:1);
    assert.equal(current.attempts.model,1);
  }
  for (const outcome of ['pending','response_parsed'] as const) {
    const current=JSON.parse(cold.get('draft')!) as ProductionTask;
    const rows=current.effects[draftEffectKey(current,primary)].requests!;
    rows.push({...rows[0],requestId:'unknown',phase:'polish',outcome});
    calls.length=0;
    await assert.rejects(run(current),/effect_outcome_reserved/);
    assert.deepEqual(calls,[]);
  }
  for (const change of ['feedback','repair','source','version'] as const) {
    const current=structuredClone(initial);
    if (change==='feedback') current.feedbackUsed=true;
    else current.repairs++;
    if (change==='source') current.blueprintCheckpoint!.source_sha256='another';
    if (change==='version') current.blueprintCheckpoint!.schemaVersion++;
    calls.length=0;
    await run(current);
    assert.deepEqual(calls,change==='feedback'||change==='repair'?phases.slice(1):phases);
  }
  console.log('Batch 1 checkpoints PASS · 3 failure recoveries, 4 cold boundaries, zero prior calls, source/version isolation, single pass and semantic retry');
}
