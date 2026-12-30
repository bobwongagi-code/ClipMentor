import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {enterGeminiChannel,geminiPacingDelayMs,getGeminiChannelHealth,enterStageCircuit,resetCircuitBreakerForTests} from './v2-circuit-breaker';
import {getKey,keyStatus,seedKeystore} from '../keystore';
import {normalizeAstra,readAstraResponse,strictResponseSchema} from './v2-astra-responses';
import {generateV2Blueprint,type V2Blueprint} from './v2-blueprint-generator';
import {v2GroupErrors} from './v2-copy-validation';
import {readViewingNotes} from './v2-viewing-notes';
import type {StageCheckpoints} from './v2-stage-checkpoints';
import {streamMetrics} from './v2-model-response';
import {streamReply} from './v2-model-stream.verify-suite';
import {requestV2Draft,requestV2Polish,requestV2Review,requestV2Structured,runStageStructuredCall,V2PayloadError,V2TransportError} from './v2-model-request';
import type {V2SourceDossier} from './v2-source-dossier';
import {exchangeBoundary,sameMeaningEnd,windowBudget} from './v2-viewing-evidence';

const sse=(event:unknown)=>'data: '+JSON.stringify(event)+'\n\n';
function responses(text:string,status='completed',final=text) {
  return new Response(sse({type:'response.output_text.delta',delta:text,sequence_number:0})+
    sse({type:'response.completed',sequence_number:1,response:{model:'gpt-6.3-astra',status,
      output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:final}]}]}}));
}

async function verifyResponses() {
  const schema={type:'OBJECT',required:['rows'],properties:{rows:{type:'ARRAY',items:{type:'OBJECT',required:['id'],
    properties:{id:{type:'INTEGER'},hint:{type:'STRING',enum:['yes']}}}},flag:{type:'BOOLEAN'}}};
  const format=strictResponseSchema(schema);
  assert.equal(format.additionalProperties,false);
  assert.deepEqual(format.required,['rows','flag']);
  assert.deepEqual((format.properties as Record<string,unknown>).rows,{type:'array',items:{type:'object',
    additionalProperties:false,required:['id','hint'],properties:{id:{type:'integer'},hint:{type:['string','null'],enum:['yes',null]}}}});
  const valid={rows:[{id:1,hint:null},{id:2,hint:'yes'}],flag:null};
  const parse=(response:Response)=>readAstraResponse(response,new AbortController().signal,()=>{},()=>{},()=>{},schema,streamMetrics());
  const text=JSON.stringify(valid);
  assert.deepEqual(await parse(responses(' \n'+text)),{rows:[{id:1},{id:2,hint:'yes'}]});
  for (const value of [{rows:null,flag:null},{rows:[]},{rows:[{id:null,hint:null}],flag:null},{...valid,extra:null}]) {
    assert.throws(()=>normalizeAstra(value,schema),/schema_invalid/);
  }
  await assert.rejects(parse(responses('```json\n'+text+'\n```')), (error:unknown) =>
    error instanceof V2PayloadError && error.message==='blueprint_response_invalid_json' && error.diagnostic.firstCharCode===96);
  await assert.rejects(parse(responses(text,'incomplete')),/incomplete/);
  await assert.rejects(parse(responses(text,'completed',text+' ')),/incomplete/);
  await assert.rejects(parse(new Response(sse({type:'response.output_text.delta',delta:text}))),/incomplete/);
  await assert.rejects(parse(new Response('data: {\n\n')),/invalid_json/);
}

function verifyWindow() {
  for (const [duration,minimum] of [[0.01,4],[2.51,4],[2.8,5],[3.49,6],[3.5,7],[40,7]]) {
    const budget=windowBudget([0,duration]);
    assert.equal(budget.min_words,minimum);
    assert.ok(budget.min_words<=budget.safe_max_words && budget.safe_max_words<=60);
    const issues=(n:number)=>v2GroupErrors({replay_window:[0,duration],narration_ms:'cuba '.repeat(n),narration_zh:'试试。'});
    assert.deepEqual(issues(minimum),[]);
    assert.ok(issues(minimum-1).length);
    assert.deepEqual(issues(60),[]);
    assert.deepEqual(issues(61),[`马来语口播需为 ${minimum}–60 词`]);
  }
  assert.equal(windowBudget([0,30.03]).safe_max_words,60);
  const previous=[0,11.592] as const;
  const edge=exchangeBoundary({previous,words:[],range:[11.592,30]},[
    {id:'W1',text:'ni',window:[11.3,11.592]},{id:'W2',text:'sedap',window:[12,13]}],
    [{window:previous,payoff_anchor:'W1'},{window:[30.13,42],payoff_anchor:'W3'}],'sedap',
    {frames:[],transcription:{fps:30,words:[],conflicts:[]}});
  assert.equal(edge?.closing_quote,'ni');
  assert.equal(sameMeaningEnd(edge,[0,30.01],30),11.592);
  assert.equal(sameMeaningEnd(edge,[0,11.4],30),11.592);
  assert.equal(sameMeaningEnd(edge,[0,42],30),undefined);
  assert.equal(sameMeaningEnd(edge,[30.13,42],30),undefined);
  const visual=[0,7.7] as const;
  const boundary=(nextWord:number,seconds=7.7)=>exchangeBoundary({previous:visual,range:[7.7,12],words:[]},
    [{id:'W1',window:[0,1],text:'Bau'},{id:'W2',window:[6.197,7.476],text:'ini'}],
    [{window:visual,payoff_anchor:'F006'}],'ini',{frames:[{id:'F006',seconds}],transcription:{fps:30,conflicts:[],
      words:[{text:'ya',start_seconds:nextWord,end_seconds:9}]}});
  const result=boundary(8.236);
  assert.equal(sameMeaningEnd(result,[0,7.476],30),232/30);
  assert.equal(sameMeaningEnd(result,[0,232/30],30),232/30,'already aligned');
  assert.equal(sameMeaningEnd(result,[0,1],30),1,'intentional earlier cut');
  assert.equal(sameMeaningEnd(boundary(7.71),[0,7.7],30),7.476,'never include the next word');
  assert.equal(sameMeaningEnd(boundary(8.236,7.8),[0,7.7],30),7.476,'mismatched anchor');
}

type Polish={groups:Array<{narration_ms:string;narration_zh:string}>};
export async function verifyStageRouting(dossier:V2SourceDossier,draft:V2Blueprint,polish:Polish,review:object) {
  await verifyResponses();
  verifyWindow();
  const oldFetch=globalThis.fetch;
  const config={ROOTIFY_GATEWAY_API_KEY:'fixture-gemini',CLIPMENTOR_ASTRA_API_KEY:'fixture-astra',
    CLIPMENTOR_ASTRA_BASE_URL:'https://astra.invalid/v1/'};
  const saved=getKey('ROOTIFY_GATEWAY_API_KEY');
  const signal=new AbortController().signal;
  const sent:string[]=[];
  let bodies:Record<string,unknown>[]=[];
  const run=(queue:unknown[],allowRetry=true,locked:number[]=[],checkpoints?:StageCheckpoints)=>{
    resetCircuitBreakerForTests();
    sent.length=0;
    bodies=[];
    globalThis.fetch=async (url,init)=>{
      const astra=String(url)==='https://astra.invalid/v1/responses';
      sent.push(astra?'astra':'gemini');
      const headers=new Headers(init?.headers);
      assert.equal(headers.get('authorization'),astra?'Bearer fixture-astra':null);
      assert.equal(headers.get('x-goog-api-key'),astra?null:'fixture-gemini');
      const body=JSON.parse(String(init?.body));
      if (astra) {
        assert.equal(body.model,'gpt-6.3-astra');
        assert.equal(body.text.format.strict,true);
        assert.equal(body.input[0].content.at(-1).type,'input_image');
      }
      bodies.push(astra?body:JSON.parse(body.contents[0].parts[0].text));
      assert.ok(queue.length,'unexpected retry');
      const next=queue.shift();
      if (next instanceof Response) return next;
      return astra?responses(JSON.stringify(next)):streamReply(next);
    };
    return generateV2Blueprint({copyOnly:true,checkpoints,dossier:{...dossier,sheets:[Buffer.from('image')]},brief:'',product:{name:'',category:''},signal,
      policy:{allowRetry},...(locked.length?{revision:{current:draft,feedback:'text',locked}}:{})});
  };
  try {
    seedKeystore(config);
    await verifyCircuits(config);
    await verifyGeminiChannel();
    await verifyPrimaryCaps(config);
    await verifyPolishTimeout();
    assert.ok(!JSON.stringify(keyStatus()).includes('fixture-astra'));
    const notes=await readViewingNotes(dossier,async()=>({format_hook:'',
      closing_cta:{kind:'crafted',setup_anchor:'F002',payoff_anchor:'F003',technique:'举杯后指向购物袋',limit:'不猜关系'},
      teaching_turns:[{setup_anchor:'F001',turn_anchor:'F001',payoff_anchor:'F001',observation:'举起杯子',
        uses_scene:false,value_relation:'new',buyer_delta:{before:'没看清杯身',essentials:['看清杯身'],
          limit:'只看外形',contribution:'attribute',equivalent_to:0,loss:'distinction'}},
        {setup_anchor:'F002',turn_anchor:'F002',payoff_anchor:'F002',observation:'喝水后展示杯缘',uses_scene:false,
          value_relation:'new',buyer_delta:{before:'没看清杯缘',essentials:['看清杯缘'],limit:'只看本次',
            contribution:'attribute',equivalent_to:0,loss:'distinction'}}]}));
    const original=structuredClone(draft);
    original.groups[1].stage='advanced_cta';
    const checkpoints:StageCheckpoints={bindCopy(){},async save(){},saved:{schemaVersion:1,operationId:'test',
      source_sha256:'fixture',requestCount:0,trace:[],notes,
      draft:{raw:original,hearing:undefined,storyboard:undefined,decisions:[],generationRetries:0},
      polish:{checkedBlueprint:null,unpolished:[]}}};
    const revision=(note:string,target_group=1)=>({...review,verdict:'revise',note,blueprint:draft,
      value_decisions:[{candidate_id:'T01',decision:'faithful',target_group,reason:'separate',explanation:'看清杯身',
        evidence:['举起杯子'],evidence_ms:['angkat gelas']},
        {candidate_id:'T02',decision:'faithful',target_group:2,reason:'separate',explanation:'看清杯缘',
          evidence:['她喝水'],evidence_ms:['Dia minum']}]});
    for (const [invalid,issue] of [
      [revision('无购买入口，保留两组',6),/target_group=6/],
      [revision('保留原片优惠承接小黄车的拍法'),/促单末组/],
      [revision('明显干喊已删末组，但保留原片优惠承接小黄车的拍法'),/促单末组/],
    ] as const) {
      const rejected=await run([invalid,invalid],true,[],checkpoints);
      assert.deepEqual(sent,['gemini','astra']);
      assert.equal(rejected.stage_trace?.[1].fallback_reason,'validation_errors');
      assert.equal(rejected.review.status,'unavailable');
      assert.equal(rejected.review.issue,'revision_rejected');
      assert.match(rejected.review.note,issue);
      assert.equal(rejected.blueprint.groups.at(-1)?.stage,'advanced_cta');
    }
    for (const note of ['无购买入口，保留两组','明显干喊已删末组']) {
      assert.equal((await run([revision(note)],true,[],checkpoints)).review.status,'revised');
      assert.deepEqual(sent,['gemini']);
    }
    // With 2A + 1B, a B-only G2 must trigger fallback for both retain and revise.
    const supplement=structuredClone(notes);
    supplement.teaching_turns[1].priority='B';
    supplement.teaching_turns.push({...structuredClone(notes.teaching_turns[0]),candidate_id:'T03',priority:'A'});
    const focused:StageCheckpoints={...checkpoints,saved:{...checkpoints.saved,notes:supplement,
      draft:{...checkpoints.saved.draft!,raw:draft}}};
    const detached=structuredClone(revision('保留两组'));
    detached.value_decisions.push({candidate_id:'T03',decision:'faithful',target_group:1,reason:'merge',
      explanation:'举杯引导观众看哪里',evidence:['举起杯子'],evidence_ms:['angkat gelas']});
    const merged=structuredClone(detached);
    merged.note='保留促单末组';
    merged.blueprint=original;
    merged.value_decisions[1].target_group=1;
    for(const verdict of ['retain','revise']){
      const recovered=await run([{...detached,verdict},merged],true,[],focused);
      assert.deepEqual(sent,['gemini','astra']);
      assert.equal(recovered.stage_trace?.[1].fallback_reason,'validation_errors');
      assert.equal(recovered.review.status,'revised');
    }
    const badPolish=structuredClone(polish);
    badPolish.groups.forEach(row=>row.narration_zh+='—');
    const invalid=structuredClone(draft);
    invalid.groups[1].narration_ms='Dijamin sembuh selepas cuba dua kali sahaja.';
    const rejected={...review,verdict:'revise',blueprint:invalid};
    const result=await run([new Response(null,{status:429}),draft,badPolish,polish,rejected,review]);
    assert.deepEqual(sent,['gemini','astra','astra','gemini','gemini','astra']);
    assert.deepEqual(result.stage_trace?.filter(t=>t.fallback_triggered).map(t=>t.fallback_reason),
      ['http_429','low_adoption','validation_errors']);
    assert.ok(result.stage_trace?.every(t=>t.latency_ms>=0 && t.stage_model_used && t.validation_outcome));
    assert.equal(result.review.status,'retained');
    assert.equal(result.blueprint.groups[0].narration_ms,polish.groups[0].narration_ms);
    assert.ok(!JSON.stringify(result.blueprint).includes('unpolished'));
    for (const broken of [{...draft,groups:[]},new Response(null,{status:503}),new Response(null,{status:408}),
      new Response(sse({modelVersion:'gemini-3.8-flash',candidates:[{content:{parts:[{text:'**Intro'}]}}]}))]) {
      await run([broken,draft,polish,review]);
      assert.deepEqual(sent,['gemini','astra','astra','gemini']);
    }
    await run([invalid,polish,review]);
    assert.deepEqual(sent,['gemini','astra','gemini'],'repairable draft errors stay on route');
    const oneBad=structuredClone(polish);
    oneBad.groups[0].narration_ms='cuba '.repeat(61).trim();
    const partial=await run([draft,oneBad,review]);
    assert.deepEqual(sent,['gemini','astra','gemini']);
    assert.equal(partial.blueprint.groups[0].narration_ms,draft.groups[0].narration_ms);
    assert.equal(partial.blueprint.groups[1].narration_ms,polish.groups[1].narration_ms);
    const cuts=(bodies[2].replay_context as {cuts:{unpolished?:boolean}[]}).cuts;
    assert.deepEqual(cuts.map(c=>c.unpolished),[true,undefined]);
    const rerouted=await run([draft,oneBad,polish,review],true,[1]);
    assert.deepEqual(sent,['gemini','astra','gemini','gemini'],'the only unlocked group exceeded the absolute limit');
    assert.equal(rerouted.stage_trace?.find(t=>t.fallback_triggered)?.fallback_reason,'low_adoption');
    const longer=structuredClone(polish);
    longer.groups[0].narration_ms+=' lagi';
    const accepted=await run([draft,longer,review],true,[1]);
    assert.deepEqual(sent,['gemini','astra','gemini'],'a short window does not cause a reroute');
    assert.equal(accepted.blueprint.groups[0].narration_ms,longer.groups[0].narration_ms);
    await run([draft,{groups:[badPolish.groups[0],polish.groups[1]]},review]);
    assert.deepEqual(sent,['gemini','astra','gemini'],'exactly half accepted');
    const fallback=await run([draft,polish,rejected,rejected]);
    assert.equal(fallback.review.status,'unavailable');
    assert.equal(fallback.blueprint.groups[0].narration_ms,polish.groups[0].narration_ms);
    assert.deepEqual(sent,['gemini','astra','gemini','astra']);
    const long=structuredClone(draft);
    long.groups[1].narration_ms='cuba '.repeat(64).trim();
    const repaired=await run([long,polish,rejected,rejected]);
    assert.equal(repaired.review.status,'unavailable');
    assert.equal(repaired.blueprint.groups[1].narration_ms,polish.groups[1].narration_ms);
    const checkedBlueprint=structuredClone(repaired.blueprint);
    const saved:StageCheckpoints={...checkpoints,saved:{...checkpoints.saved,
      draft:{...checkpoints.saved.draft!,raw:long,decisions:[{candidate_id:'T01',target_group:1,
        decision:'faithful',reason:'separate',explanation:'看清杯身',evidence:['举起杯子'],evidence_ms:['angkat gelas']},
        {candidate_id:'T02',target_group:2,decision:'faithful',reason:'separate',explanation:'看清杯缘',
          evidence:['喝前喝后'],evidence_ms:['dia minum']}]},
      polish:{checkedBlueprint,unpolished:[]}}};
    const resumed=await run([rejected,rejected],true,[],saved);
    assert.deepEqual(sent,['gemini','astra']);
    assert.equal(resumed.review.status,'unavailable');
    assert.deepEqual(resumed.blueprint,checkedBlueprint);
    assert.equal(resumed.review.values?.[0].result,'evidence_missing','draft quotations cannot certify rewritten lines');
    assert.equal(resumed.review.valueQuestions?.length,1);
    const partialFailure=structuredClone(polish);
    partialFailure.groups[1].narration_ms='cuba '.repeat(72).trim();
    long.groups[0].narration_ms='cuba '.repeat(67).trim();
    await assert.rejects(run([long,partialFailure,rejected,rejected]),
      /^Error: blueprint_v2_validation:第 2 组 马来语口播需为 5–60 词$/u);
    assert.deepEqual(sent,['gemini','astra','gemini','astra']);
    const collision=structuredClone(draft);
    collision.groups[0].narration_ms='Rakam sebelum dan selepas minum. Fokus tepi gelas.';
    collision.groups[0].callout_labels=['FOKUS TEPI GELAS!','Bibir gelas'];
    const cleaned=await run([draft,polish,{...review,verdict:'revise',blueprint:collision}]);
    assert.deepEqual(cleaned.blueprint.groups[0].callout_labels,['Bibir gelas']);
    assert.equal(cleaned.review.status,'revised');
    assert.deepEqual(sent,['gemini','astra','gemini']);
    await assert.rejects(run([new Response(null,{status:403})]),/HTTP 403/);
    assert.deepEqual(sent,['gemini']);
    await assert.rejects(run([new Response(null,{status:503})],false),/HTTP 503/);
    assert.deepEqual(sent,['gemini']);
    await assert.rejects(run([{},responses('```')]),/invalid_json/);
    assert.deepEqual(sent,['gemini','astra']);
    seedKeystore({...config,CLIPMENTOR_STAGE_MODEL_DRAFT:'astra'});
    assert.equal(requestV2Structured([],signal).routing!.route('draft').standby?.provider,'gemini');
    await run([new Response(null,{status:503}),draft,polish,review]);
    assert.deepEqual(sent,['astra','gemini','astra','gemini']);
    seedKeystore({...config,CLIPMENTOR_STAGE_FALLBACK_POLISH:'invalid'});
    assert.throws(()=>requestV2Structured([],signal),/blueprint_stage_provider_invalid/);
    seedKeystore({ROOTIFY_GATEWAY_API_KEY:'fixture-gemini'});
    const route=requestV2Structured([],signal).routing!.route('polish');
    assert.equal(route.primary.provider,'gemini');
    assert.equal(route.standby,undefined);
    seedKeystore({ROOTIFY_GATEWAY_API_KEY:'fixture-gemini',CLIPMENTOR_STAGE_MODEL_POLISH:'astra'});
    assert.throws(()=>requestV2Structured([],signal),/blueprint_astra_credential_required/);
    seedKeystore({...config,CLIPMENTOR_ASTRA_BASE_URL:'http://astra.invalid'});
    assert.throws(()=>requestV2Structured([],signal),/astra_config_invalid/);
    seedKeystore({...config,CLIPMENTOR_ASTRA_API_KEY:''});
    assert.throws(()=>requestV2Structured([],signal),/astra_config_incomplete/);
    seedKeystore({...config,CLIPMENTOR_STAGE_MODEL_NOTES:'astra'});
    assert.throws(()=>requestV2Structured([],signal),/notes_requires_gemini/);
  } finally {
    resetCircuitBreakerForTests();
    seedKeystore({ROOTIFY_GATEWAY_API_KEY:saved});
    globalThis.fetch=oldFetch;
  }
}

async function verifyCircuits(config:Record<string,string>) {
  const originalFetch=globalThis.fetch;
  const timeout=AbortSignal.timeout;
  const signal=new AbortController().signal;
  const limits:number[]=[];
  const calls:string[]=[];
  type Provider='gemini'|'astra';
  let primaryProvider:Provider='gemini';
  const success=(provider=primaryProvider)=>provider==='astra'?responses('{"ok":true}'):streamReply({ok:true});
  let primary:()=>Response|Promise<Response>=success;
  const schema={type:'OBJECT',required:['ok'],properties:{ok:{type:'BOOLEAN'}}};
  const budgets={draft:260_000,polish:120_000,review:240_000};
  type Stage=keyof typeof budgets;
  const call=async(stage:Stage,hasAstra=true,allowRetry=true)=>{
    const request=requestV2Structured([],signal,undefined,undefined,{allowRetry},hasAstra?undefined:{key:'',base:'',model:''});
    const result=await runStageStructuredCall(stage,request,signal,send=>{
      if (stage==='review') return requestV2Review(send,'',{},schema,undefined,signal);
      if (stage==='polish') return requestV2Polish(send,'',{},schema,signal);
      return requestV2Draft(send,'',{},schema,signal).then(reply=>reply.raw);
    });
    assert.deepEqual(result,{ok:true});
    return request.routing!.trace;
  };
  const fault=(status:number)=>()=>new Response(null,{status});
  mock.timers.enable({apis:['Date'],now:1_000_000});
  try {
    AbortSignal.timeout=ms=>{limits.push(ms);return timeout(ms);};
    globalThis.fetch=async url=>{
      const provider=String(url).includes('astra.invalid')?'astra':'gemini';
      calls.push(provider);
      return provider===primaryProvider ? primary() : success(provider);
    };
    for (const [stage,provider,standby,cap] of [
      ['draft','gemini','astra',180_000], ['polish','astra','gemini',60_000], ['review','gemini','astra',160_000],
    ] as const) {
      primaryProvider=provider;
      resetCircuitBreakerForTests();
      for (const [code,reason] of [[408,'timeout'],[503,'http_5xx']] as const) {
        primary=fault(code);
        const trace=await call(stage);
        assert.deepEqual(trace.map(row=>row.provider),[provider,standby]);
        assert.equal(trace[1].fallback_reason,reason);
        assert.deepEqual(limits.slice(-2),[budgets[stage],cap]);
      }
      primary=success;
      mock.timers.tick(899_999);
      calls.length=limits.length=0;
      const direct=await call(stage);
      assert.deepEqual(calls,[standby]);
      assert.deepEqual(limits,[budgets[stage]]);
      assert.equal(direct.length,1);
      assert.equal(direct[0].fallback_reason,'circuit_open');
      assert.equal(direct[0].fallback_triggered,true);
      assert.equal(direct[0].provider,standby);
      limits.length=0;
      assert.equal((await call(stage,false))[0].provider,'gemini');
      assert.equal((await call(stage,true,false))[0].provider,provider);
      assert.deepEqual(limits,[budgets[stage],budgets[stage]]);
      assert.equal((await call(stage==='draft'?'review':'draft'))[0].provider,'gemini');
      mock.timers.tick(1);
      const probe=Promise.withResolvers<Response>();
      primary=()=>probe.promise;
      calls.length=0;
      const first=call(stage);
      const second=call(stage);
      assert.deepEqual(calls,[provider,standby]);
      probe.resolve(success());
      const [a,b]=await Promise.all([first,second]);
      assert.equal(a[0].provider,provider);
      assert.equal(b[0].fallback_reason,'circuit_open');
      primary=success;
      assert.equal((await call(stage))[0].provider,provider);
    }
    resetCircuitBreakerForTests();
    seedKeystore({...config,CLIPMENTOR_STAGE_MODEL_POLISH:'gemini'});
    primaryProvider='gemini';
    primary=fault(503);
    calls.length=limits.length=0;
    assert.equal((await call('polish'))[1].fallback_reason,'http_5xx');
    assert.deepEqual(calls,['gemini','astra']);
    assert.deepEqual(limits,[120_000,72_000]);
    primaryProvider='astra';
    primary=success;
    for (const fallback of ['none','astra']) {
      seedKeystore({...config,CLIPMENTOR_STAGE_FALLBACK_POLISH:fallback});
      calls.length=limits.length=0;
      assert.equal(requestV2Structured([],signal).routing!.route('polish').standby,undefined);
      await call('polish');
      assert.deepEqual(calls,['astra']);
      assert.deepEqual(limits,[120_000]);
    }
    seedKeystore(config);
    primaryProvider='gemini';
    primary=fault(429);
    await call('draft');
    mock.timers.tick(600_001);
    assert.equal((await call('draft'))[0].provider,'gemini','first failure expired');
    primary=success;
    await call('draft');
    primary=fault(429);
    await call('draft');
    const malformed=()=>{throw new V2PayloadError('blueprint_response_invalid_json');};
    const request=requestV2Structured([],signal);
    await assert.rejects(runStageStructuredCall('draft',request,signal,malformed),/invalid_json/);
    primary=fault(429);
    for (let i=0;i<2;i++) assert.equal((await call('draft'))[1].fallback_reason,'http_429');
    assert.equal((await call('draft'))[0].fallback_reason,'circuit_open');
    mock.timers.tick(900_000);
    assert.equal((await call('draft'))[1].fallback_reason,'http_429');
    assert.equal((await call('draft'))[0].fallback_reason,'circuit_open','failed probe restarts cooldown');
    for (let i=0;i<3;i++) {
      assert.equal(enterStageCircuit('notes','gemini',true),undefined);
      const notes=requestV2Structured([],signal,{video:Buffer.from('fixture')},undefined,{allowRetry:false});
      await assert.rejects(runStageStructuredCall('notes',notes,signal,
        send=>send('',{},schema,undefined,'notes')),/notes HTTP 429/);
      assert.deepEqual(notes.routing!.trace.map(entry=>entry.provider),['gemini']);
    }
    assert.equal(enterStageCircuit('draft','astra',true)?.skip,false,'providers are independent');
    resetCircuitBreakerForTests();
    primary=fault(503);
    for (let i=0;i<3;i++) await assert.rejects(call('draft',false),/HTTP 503/);
    primary=success;
    assert.equal((await call('draft'))[0].provider,'gemini');
    const stale=enterStageCircuit('review','gemini',true);
    assert.ok(stale && !stale.skip);
    for (let i=0;i<2;i++) {
      const pending=enterStageCircuit('review','gemini',true);
      assert.ok(pending && !pending.skip);
      pending.finish('timeout');
    }
    stale.finish();
    assert.equal(enterStageCircuit('review','gemini',true)?.skip,true);
    mock.timers.tick(900_000);
    const cancelled=enterStageCircuit('review','gemini',true);
    assert.ok(cancelled && !cancelled.skip);
    cancelled.finish('cancelled');
    assert.equal(enterStageCircuit('review','gemini',true)?.skip,false,'cancelled probes release the lock');
    console.log('Batch 2 circuit PASS · 3 stages, 10min window, 15min cooldown, 100% standby budget, single probe, reopen, isolation');
  } finally {
    mock.timers.reset();
    resetCircuitBreakerForTests();
    AbortSignal.timeout=timeout;
    globalThis.fetch=originalFetch;
  }
}

async function verifyPrimaryCaps(config:Record<string,string>) {
  const timeout=AbortSignal.timeout;
  const signal=new AbortController().signal;
  mock.timers.enable({apis:['setTimeout']});
  try {
    AbortSignal.timeout=ms=>{
      const clock=new AbortController();
      setTimeout(()=>clock.abort(),ms);
      return clock.signal;
    };
    for (const [stage,provider,cap,total] of [
      ['draft','gemini',180_000,260_000],['draft','astra',80_000,260_000],
      ['review','gemini',160_000,240_000],['review','astra',75_000,240_000],
      ['polish','astra',60_000,120_000],['polish','gemini',72_000,120_000],
    ] as const) {
      const standby=provider==='astra'?'gemini':'astra';
      seedKeystore({...config,['CLIPMENTOR_STAGE_MODEL_'+stage.toUpperCase()]:provider,
        ['CLIPMENTOR_STAGE_FALLBACK_'+stage.toUpperCase()]:standby});
      const request=requestV2Structured([],signal);
      let primary=true;
      await runStageStructuredCall(stage,request,signal,async send=>{
        const deadline=send.deadline!;
        mock.timers.tick((primary ? cap : total-cap)-1);
        assert.equal(deadline.aborted,false);
        mock.timers.tick(1);
        assert.equal(deadline.aborted,true);
        if (primary) {
          primary=false;
          throw new V2TransportError('timeout','primary cap');
        }
      });
      assert.deepEqual(request.routing!.trace.map(t=>[t.provider,t.fallback_reason]),[[provider,undefined],[standby,'timeout']]);
    }
  } finally {
    seedKeystore(config);
    mock.timers.reset();
    resetCircuitBreakerForTests();
    AbortSignal.timeout=timeout;
  }
}

async function verifyPolishTimeout() {
  const originalFetch=globalThis.fetch;
  const timeout=AbortSignal.timeout;
  const signal=new AbortController().signal;
  const request=requestV2Structured([],signal);
  const schema={type:'OBJECT',required:['ok'],properties:{ok:{type:'BOOLEAN'}}};
  const limits:number[]=[];
  const calls:AbortSignal[]=[];
  mock.timers.enable({apis:['setTimeout']});
  try {
    AbortSignal.timeout=ms=>{
      limits.push(ms);
      const controller=new AbortController();
      setTimeout(()=>controller.abort(),ms);
      return controller.signal;
    };
    globalThis.fetch=async (url,init)=>{
      const active=init!.signal!;
      calls.push(active);
      if (String(url).includes('astra.invalid')) {
        mock.timers.tick(59_999);
        assert.equal(active.aborted,false);
        mock.timers.tick(1);
        active.throwIfAborted();
        assert.fail('Astra must time out at 60s');
      }
      // Finish just before the original phase deadline, not 120s after switching.
      mock.timers.tick(59_999);
      active.throwIfAborted();
      return streamReply({ok:true});
    };
    const result=await runStageStructuredCall('polish',request,signal,send=>requestV2Polish(send,'',{},schema,signal));
    assert.deepEqual(result,{ok:true});
    assert.deepEqual(limits,[120_000,60_000]);
    assert.deepEqual(request.routing!.trace.map(t=>[t.provider,t.validation_outcome,t.fallback_reason]),
      [['astra','timeout',undefined],['gemini','accepted','timeout']]);
    assert.equal(calls.length,2);
    mock.timers.tick(1);
    assert.ok(calls[1].aborted,'Gemini shares the original deadline at 120s');
    console.log('Polish routing PASS · Astra 60s → Gemini, shared 120s, rollback 72s, no standby 120s');
  } finally {
    mock.timers.reset();
    resetCircuitBreakerForTests();
    AbortSignal.timeout=timeout;
    globalThis.fetch=originalFetch;
  }
}

async function verifyGeminiChannel() {
  const originalFetch=globalThis.fetch;
  const timeout=AbortSignal.timeout;
  const schema={type:'OBJECT',required:['ok'],properties:{ok:{type:'BOOLEAN'}}};
  const signal=new AbortController().signal;
  const calls:string[]=[];
  const clean=()=>new Response(sse({modelVersion:'gemini-4-neon'})+
    sse({candidates:[{content:{parts:[{text:'{"ok":true}'}]},finishReason:'STOP'}]}));
  const bad=()=>new Response(sse({candidates:[{content:{parts:[{text:'```json'}]}}]}));
  let gemini:()=>Response|Promise<Response>=bad;
  const call=async(stage:'draft'|'review',allowRetry=true,active=signal)=>{
    const request=requestV2Structured([],active,undefined,undefined,{allowRetry});
    const value=await runStageStructuredCall(stage,request,active,send=>stage==='draft'
      ? requestV2Draft(send,'',{},schema,active).then(reply=>reply.raw)
      : requestV2Review(send,'',{},schema,undefined,active));
    assert.deepEqual(value,{ok:true});
    return request.routing!.trace;
  };
  const admit=()=>{
    const entry=enterGeminiChannel(true);
    assert.ok(!entry.skip);
    return entry;
  };
  mock.timers.enable({apis:['Date','setTimeout'],now:1_000_000});
  resetCircuitBreakerForTests();
  try {
    AbortSignal.timeout=ms=>{
      const controller=new AbortController();
      setTimeout(()=>controller.abort(),ms);
      return controller.signal;
    };
    globalThis.fetch=async url=>{
      const astra=String(url).includes('astra.invalid');
      calls.push(astra?'astra':'gemini');
      return astra ? responses('{"ok":true}') : gemini();
    };
    assert.equal(admit().health,'green');
    admit().finish('buffered_ok');
    assert.equal(getGeminiChannelHealth(),'green');
    admit().finish('buffered_ok');
    assert.equal(getGeminiChannelHealth(),'yellow');
    const delay=geminiPacingDelayMs();
    assert.ok(delay>=3000 && delay<=5000);
    mock.timers.tick(5000);
    assert.equal(geminiPacingDelayMs(),0);
    mock.timers.tick(295_001);
    assert.equal(getGeminiChannelHealth(),'green');
    admit().finish('contaminated');
    mock.timers.tick(300_001);
    admit().finish('contaminated');
    assert.equal(getGeminiChannelHealth(),'yellow','old contamination expires');
    admit().finish('contaminated');
    assert.equal(getGeminiChannelHealth(),'red');
    assert.equal(enterGeminiChannel(false).skip,false);
    mock.timers.tick(89_999);
    for (const stage of ['draft','review'] as const) {
      const trace=await call(stage);
      assert.deepEqual(trace.map(t=>[t.provider,t.fallback_triggered,t.fallback_reason]),
        [['astra',true,'gemini_channel_contaminated']]);
    }
    assert.deepEqual(calls,['astra','astra']);
    mock.timers.tick(1);
    const probe=admit();
    assert.equal(enterGeminiChannel(true).skip,true);
    probe.finish('cancelled');
    admit().finish('contaminated');
    assert.equal(enterGeminiChannel(true).skip,true,'failed probe renews cooldown');
    mock.timers.tick(90_000);
    const pending=Promise.withResolvers<Response>();
    gemini=()=>pending.promise;
    calls.length=0;
    const first=call('review');
    assert.equal((await call('draft'))[0].fallback_reason,'gemini_channel_contaminated');
    assert.deepEqual(calls,['gemini','astra']);
    pending.resolve(clean());
    assert.equal((await first)[0].provider,'gemini');
    assert.equal(getGeminiChannelHealth(),'green');

    for (const stage of ['draft','review'] as const) {
      for (const recover of [true,false]) {
        resetCircuitBreakerForTests();
        calls.length=0;
        gemini=()=>calls.length===2 && recover ? clean() : bad();
        const operation=call(stage);
        await settle();
        mock.timers.tick(14_999);
        await settle();
        assert.deepEqual(calls,['gemini']);
        mock.timers.tick(10_001);
        const trace=await operation;
        assert.deepEqual(calls,recover?['gemini','gemini']:['gemini','gemini','astra']);
        assert.equal(trace.at(-1)?.fallback_triggered,!recover);
        assert.equal(getGeminiChannelHealth(),recover?'green':'red');
      }
      calls.length=0;
      await assert.rejects(call(stage,false),/invalid_json/);
      assert.deepEqual(calls,['gemini'],'single pass has neither pacing nor fallback');
    }
    resetCircuitBreakerForTests();
    calls.length=0;
    const late=Promise.withResolvers<Response>();
    gemini=()=>late.promise;
    const expiring=call('draft');
    mock.timers.tick(85_000);
    late.resolve(new Response(new ReadableStream({start(controller){
      setTimeout(()=>controller.enqueue(Buffer.from(': keep-alive\n\n')),45_000);
      setTimeout(()=>controller.enqueue(Buffer.from(sse({candidates:[{content:{parts:[{text:'bad'}]}}]}))),86_000);
    }})));
    await settle();
    mock.timers.tick(45_000);
    await settle();
    mock.timers.tick(41_000);
    await settle();
    assert.equal(getGeminiChannelHealth(),'yellow');
    mock.timers.tick(8999);
    await settle();
    assert.deepEqual(calls,['gemini']);
    mock.timers.tick(1);
    assert.equal((await expiring)[1].fallback_reason,'timeout');
    assert.deepEqual(calls,['gemini','astra'],'backoff must not extend the 180s primary deadline');
    resetCircuitBreakerForTests();
    calls.length=0;
    gemini=bad;
    const stop=new AbortController();
    const aborted=assert.rejects(call('review',true,stop.signal),/stop retry/);
    await settle();
    stop.abort(Error('stop retry'));
    await aborted;
    assert.deepEqual(calls,['gemini']);
    console.log('Gemini channel PASS · rolling 5min, red 90s, single probe, 15–25s retry, shared cap, cancellation');
  } finally {
    globalThis.fetch=originalFetch;
    AbortSignal.timeout=timeout;
    mock.timers.reset();
    resetCircuitBreakerForTests();
  }
}
