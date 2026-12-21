import assert from 'node:assert/strict';
import {getKey,keyStatus,seedKeystore} from '../keystore';
import {normalizeAstra,readAstraResponse,strictResponseSchema} from './v2-astra-responses';
import {generateV2Blueprint,type V2Blueprint} from './v2-blueprint-generator';
import {v2GroupErrors} from './v2-copy-validation';
import {streamMetrics} from './v2-model-response';
import {streamReply} from './v2-model-stream.verify-suite';
import {requestV2Structured} from './v2-model-request';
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
  await assert.rejects(parse(responses('```json\n'+text+'\n```')),/invalid_json/);
  await assert.rejects(parse(responses(text,'incomplete')),/incomplete/);
  await assert.rejects(parse(responses(text,'completed',text+' ')),/incomplete/);
  await assert.rejects(parse(new Response(sse({type:'response.output_text.delta',delta:text}))),/incomplete/);
  await assert.rejects(parse(new Response('data: {\n\n')),/invalid_json/);
}

function verifyWindow() {
  for (const [duration,minimum] of [[0.01,4],[2.51,4],[2.8,5],[3.49,6],[3.5,7],[40,7]]) {
    const budget=windowBudget([0,duration]);
    assert.equal(budget.min_words,minimum);
    assert.ok(budget.min_words<=budget.safe_max_words && budget.safe_max_words<=45);
    const issues=(n:number)=>v2GroupErrors({replay_window:[0,duration],narration_ms:'cuba '.repeat(n),narration_zh:'试试。'});
    assert.deepEqual(issues(minimum),[]);
    assert.ok(issues(minimum-1).length);
    assert.ok(issues(46).length);
  }
  assert.equal(windowBudget([0,30.03]).safe_max_words,45);
  const previous=[0,11.592] as const;
  const edge=exchangeBoundary({previous,words:[],range:[11.592,30]},[
    {id:'W1',text:'ni',window:[11.3,11.592]},{id:'W2',text:'sedap',window:[12,13]}],
    [{window:previous},{window:[30.13,42]}],'sedap');
  assert.equal(edge?.closing_quote,'ni');
  assert.equal(sameMeaningEnd(edge,[0,30.01],30),11.592);
  assert.equal(sameMeaningEnd(edge,[0,11.4],30),11.592);
  assert.equal(sameMeaningEnd(edge,[0,42],30),undefined);
  assert.equal(sameMeaningEnd(edge,[30.13,42],30),undefined);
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
  const run=(queue:unknown[],allowRetry=true,locked:number[]=[])=>{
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
    return generateV2Blueprint({copyOnly:true,dossier:{...dossier,sheets:[Buffer.from('image')]},brief:'',product:{name:'',category:''},signal,
      policy:{allowRetry},...(locked.length?{revision:{current:draft,feedback:'text',locked}}:{})});
  };
  try {
    seedKeystore(config);
    assert.ok(!JSON.stringify(keyStatus()).includes('fixture-astra'));
    const badPolish=structuredClone(polish);
    badPolish.groups.forEach(row=>row.narration_zh+='—');
    const invalid=structuredClone(draft);
    invalid.groups[1].narration_ms='Dijamin sembuh selepas cuba dua kali sahaja.';
    const rejected={...review,verdict:'revise',blueprint:invalid};
    const result=await run([new Response(null,{status:429}),draft,badPolish,polish,rejected,review]);
    assert.deepEqual(sent,['gemini','astra','gemini','astra','gemini','astra']);
    assert.deepEqual(result.stage_trace?.filter(t=>t.fallback_triggered).map(t=>t.fallback_reason),
      ['http_429','low_adoption','validation_errors']);
    assert.ok(result.stage_trace?.every(t=>t.latency_ms>=0 && t.stage_model_used && t.validation_outcome));
    assert.equal(result.review.status,'retained');
    assert.equal(result.blueprint.groups[0].narration_ms,polish.groups[0].narration_ms);
    assert.ok(!JSON.stringify(result.blueprint).includes('unpolished'));
    for (const broken of [{...draft,groups:[]},new Response(null,{status:503}),new Response(null,{status:408}),
      new Response(sse({candidates:[{content:{parts:[{text:'**Intro'}]}}]}))]) {
      await run([broken,draft,polish,review]);
      assert.deepEqual(sent,['gemini','astra','gemini','gemini']);
    }
    await run([invalid,polish,review]);
    assert.deepEqual(sent,['gemini','gemini','gemini'],'repairable draft errors stay on route');
    const oneBad=structuredClone(polish);
    oneBad.groups[0].narration_ms+=' lagi';
    const partial=await run([draft,oneBad,review]);
    assert.deepEqual(sent,['gemini','gemini','gemini']);
    assert.equal(partial.blueprint.groups[0].narration_ms,draft.groups[0].narration_ms);
    assert.equal(partial.blueprint.groups[1].narration_ms,polish.groups[1].narration_ms);
    const cuts=(bodies[2].replay_context as {cuts:{unpolished?:boolean}[]}).cuts;
    assert.deepEqual(cuts.map(c=>c.unpolished),[true,undefined]);
    await run([draft,oneBad,review],true,[1]);
    assert.deepEqual(sent,['gemini','gemini','gemini'],'one short-window miss never reroutes');
    await run([draft,{groups:[badPolish.groups[0],polish.groups[1]]},review]);
    assert.deepEqual(sent,['gemini','gemini','gemini'],'exactly half accepted');
    const fallback=await run([draft,polish,rejected,rejected]);
    assert.equal(fallback.review.status,'unavailable');
    assert.equal(fallback.blueprint.groups[0].narration_ms,draft.groups[0].narration_ms);
    assert.deepEqual(sent,['gemini','gemini','gemini','astra']);
    const collision=structuredClone(draft);
    collision.groups[0].narration_ms='Rakam sebelum dan selepas minum. Fokus tepi gelas.';
    collision.groups[0].callout_labels=['FOKUS TEPI GELAS!','Bibir gelas'];
    const cleaned=await run([draft,polish,{...review,verdict:'revise',blueprint:collision}]);
    assert.deepEqual(cleaned.blueprint.groups[0].callout_labels,['Bibir gelas']);
    assert.equal(cleaned.review.status,'revised');
    assert.deepEqual(sent,['gemini','gemini','gemini']);
    await assert.rejects(run([new Response(null,{status:403})]),/HTTP 403/);
    assert.deepEqual(sent,['gemini']);
    await assert.rejects(run([new Response(null,{status:503})],false),/HTTP 503/);
    assert.deepEqual(sent,['gemini']);
    await assert.rejects(run([{},responses('```')]),/invalid_json/);
    assert.deepEqual(sent,['gemini','astra']);
    seedKeystore({...config,CLIPMENTOR_STAGE_MODEL_DRAFT:'astra',CLIPMENTOR_STAGE_FALLBACK_DRAFT:'gemini'});
    await run([new Response(null,{status:503}),draft,polish,review]);
    assert.deepEqual(sent,['astra','gemini','gemini','gemini']);
    seedKeystore({...config,CLIPMENTOR_ASTRA_BASE_URL:'http://astra.invalid'});
    assert.throws(()=>requestV2Structured([],signal),/astra_config_invalid/);
    seedKeystore({...config,CLIPMENTOR_ASTRA_API_KEY:''});
    assert.throws(()=>requestV2Structured([],signal),/astra_config_incomplete/);
    seedKeystore({...config,CLIPMENTOR_STAGE_MODEL_NOTES:'astra'});
    assert.throws(()=>requestV2Structured([],signal),/notes_requires_gemini/);
  } finally {
    seedKeystore({ROOTIFY_GATEWAY_API_KEY:saved});
    globalThis.fetch=oldFetch;
  }
}
