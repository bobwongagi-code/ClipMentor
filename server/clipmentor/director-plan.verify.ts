import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {ProjectDoc,MediaAsset} from '../../src/editor/types';
import type {ProductionTask,StageContext} from './production-types';
import type {DirectorPlan} from './director-plan-types';
import {directorFrames,solveDirectorPlan,verifySharedDirectorPlan,bodyAudioDigest,summarizeDirectorPlan} from './director-plan-solver';
import {planDirectorForV2,type DirectorResult} from './director-planner';
import {assembleV2Timeline} from './production-v2-assembly';
import {applyProductionCaptionCards,mobileCaptionIssues} from './production-caption-cards';
import {motionLabelCoverage,teachingPictureIssues} from './production-teaching-checks';
import {commonProductionDigest} from './production-continuation';
import {withoutProductionStages} from './production-task-transition';
import {createProductionStageEffects} from './production-stage-effects';
import {feedbackProjectDigest} from './production-feedback';
import {editDirectorPlan,recoverEditPublication} from './stage-output-execution';
import {panelDirectorSummary} from './production-panel-get';

type View=Parameters<typeof solveDirectorPlan>[1];
const fps=30,text='Lihat Mata dan warna ini sekarang';
const author={provider:'openai',origin:'http://127.0.0.1',model:'offline',apiMode:'responses'} as const;
const signal=new AbortController().signal;
const unavailable={status:'unavailable',reason:'planner_unavailable'} as const;
const measure=async()=>({meanDb:-22,maxDb:-8});
const mismatch=/director_plan_shared_digest_mismatch/;
function fixture(techniques=['freeze_overlay'],duration=20){
  const source={asset_id:'source',sourceContentHash:'a'.repeat(64),duration_seconds:60,fps};
  const units=techniques.map((technique,i)=>{
    const line_id=`L${i}`;
    return {unit_id:`U${i}`,lines:[{line_id,narration_ms:text,labels:['Satu','Dua'],caption_lines:[text]}],picture_plan:{
      original_source_ranges:[[i*10,i*10+6]],line_source_ranges:[{line_id,source_range_seconds:[i*10,i*10+6]}],
      execution_plan:{content:{phases:[{mode:'explanation',picture:technique+' · test'}]}}}};
  });
  const blueprint=units.map(({unit_id},i)=>{
    const frames=[0,1,2,3,4,5,5.999,6].map((s,j)=>({id:`F${i}0${j}`,seconds:i*10+s}));
    return {unit_id,v2:{visual_emphasis:{technique:techniques[i],detail:`连播 ${i*10}–${i*10+6} 秒`},
      frame_id:frames[1].id,teachingFrames:frames.slice(1,3),windowFrames:frames}};
  });
  const audio=[...units.map(u=>u.lines[0].line_id),'intro','outro'].map(line_id=>({line_id,status:'reusable',text,
    audio_sha256:'b'.repeat(64),assetId:'voice-'+line_id,durationSeconds:line_id.startsWith('L')?duration:2}));
  const assets=[{kind:'video',id:'source',src:'source'},{kind:'image',id:'end',src:'end'},
    ...audio.map(a=>({kind:'audio',id:a.assetId,src:a.assetId,durationInFrames:Math.round(a.durationSeconds*fps)}))];
  const doc={activeTimelineId:'T',assets,timelines:[{id:'T',items:[],width:720,height:1280,fps}],
    clipMentorAnalysis:{import_origin:'blueprint_v2',source,blueprint,evidence:[]}} as unknown as ProjectDoc;
  const delivery_sections=[{kind:'performance_opening',line:{line_id:'intro'},picture:{layout:{kind:'original_underlay',
    range:[0,3],source:{asset_id:'source'},shade:.5,headline:[],transition:[]}}},
    {kind:'creator_invitation',line:{line_id:'outro'},picture:{asset_id:'end'}}];
  const view={source,packet:{units,delivery_sections},audio} as unknown as View;
  return {doc,view,blueprint,units,audio};
}
const proposal=(units:Record<string,unknown>[]):DirectorResult=>({status:'ready',units});
const save=async(seconds:number)=>({name:'frame',durationInFrames:1,id:'frame-'+seconds,src:'offline-'+seconds,kind:'image',props:{sourceSeconds:seconds}} satisfies MediaAsset);
async function assemble(doc:ProjectDoc,view:View,plan:DirectorPlan){
  const seen=new Set<number>();
  const result=await assembleV2Timeline(doc,view,async seconds=>{
    assert(!seen.has(seconds),'still frame cache');
    seen.add(seconds);
    return save(seconds);
  },undefined,measure,plan);
  const captions=view.packet.units.map(({lines:[line]})=>{
    const voice=view.audio.find(a=>a.line_id===line.line_id)!;
    assert(voice.status==='reusable');
    return {...voice,labels:line.labels,approvedCaptions:[text],caption_cards:[{text,start_seconds:0,end_seconds:voice.durationSeconds}]};
  });
  const painted=applyProductionCaptionCards(result.doc,captions),timeline=painted.timelines[0];
  const bindings=plan.units.flatMap(u=>{
    const [start,end]=result.placement[u.unit_id].explanation;
    return timeline.items.filter(i=>i.startFrame>=start&&i.startFrame<end&&['cm-source','cm-compare'].includes(i.track)).map(i=>{
      const seconds=i.kind==='image'?Number(painted.assets.find(a=>a.id===i.sourceAssetId)?.props?.sourceSeconds):i.srcInFrame!/fps;
      return {unit_id:u.unit_id,item_id:i.id,phase:'explanation' as const,source_range_seconds:[seconds,seconds] as [number,number],segment_ids:[]};
    });
  });
  assert.deepEqual(teachingPictureIssues(painted,view.packet,bindings,captions),[]);
  assert.deepEqual(mobileCaptionIssues(timeline,captions),[]);
  for(const [i,b] of plan.units.entries()){
    const voice=timeline.items.find(t=>t.sourceAssetId==='voice-L'+i)!;
    assert.equal(b.beats.at(-1)!.end_frame,voice.durationInFrames);
    for(const [j,beat] of b.beats.entries()){
      assert.equal(beat.start_frame,b.beats[j-1]?.end_frame??0);
      assert(beat.end_frame>beat.start_frame);
      if(!beat.motion_source_range)assert(beat.end_frame-beat.start_frame<=(j===b.beats.length-1?165:135));
    }
    for(const [j,label] of b.cue_labels.entries()){
      const item=timeline.items.find(i=>i.track==='cm-labels'&&i.startFrame===voice.startFrame+label.start_frame)!;
      const bound=b.beats.find(beat=>beat.beat_id===label.beat_id)!;
      assert(bound.start_frame<=label.start_frame&&label.start_frame<bound.end_frame);
      assert.equal(item.transform?.y,label.lane_y);
      assert.equal(item.props?.text,view.packet.units[i].lines[0].labels[j]);
      assert(label.start_frame>=(b.cue_labels[j-1]?.end_frame??0)&&label.end_frame<=voice.durationInFrames);
      assert(item.durationInFrames>=12&&item.durationInFrames<=120);
    }
  }
  return {...result,doc:painted,items:timeline.items};
}
{
  const {doc,view,blueprint,units}=fixture();
  const before=structuredClone({doc,view});
  const {pool}=directorFrames(doc,view.packet.units[0]);
  assert.deepEqual(pool.map(f=>f.seconds),[0,1,2,3,4,5]);
  for(const roi of [{x:0,y:0,w:.1,h:.1},{x:.7,y:.1,w:.6,h:.7}]){
    const plan=solveDirectorPlan(doc,view,proposal([{unit_id:'U0',labels:['edited'],narration_ms:'edited',beats:[{
      grammar:'spotlight_zoom',frame_ids:['F101','F007','F006'],focus_roi:roi}]}]));
    const u=plan.units[0];
    assert(u.beats.some(b=>b.role==='primary'&&b.frame_ids.includes('F001')));
    assert(u.beats.every(b=>!b.focus_roi&&b.frame_ids.every(id=>pool.some(f=>f.id===id))));
    assert.deepEqual(u.cue_labels.map(l=>l.text),units[0].lines[0].labels);
    assert.deepEqual({doc,view},before);
    u.beats[0].frame_ids=['F101'];
    await assert.rejects(assembleV2Timeline(doc,view,save,0,measure,plan),mismatch);
  }
  const v2=blueprint[0].v2;
  v2.windowFrames=[{id:'F001',seconds:1}];
  units[0].picture_plan.line_source_ranges[0].source_range_seconds=[1,1.01];
  const narrow=solveDirectorPlan(doc,view,unavailable);
  assert(narrow.units[0].static_frame_warn&&!narrow.summary.static_safe);
  assert(narrow.units[0].beats.every(b=>b.frame_ids[0]==='F001'));
  await assemble(doc,view,narrow);
  units[0].picture_plan.line_source_ranges[0].source_range_seconds=[0,1];
  assert.throws(()=>solveDirectorPlan(doc,view,unavailable),/primary_outside_window/);
  assert.equal(summarizeDirectorPlan([],false).label_alignment_pct,100);
  console.log('PASS 1 approved text, primary, ROI, foreign and quantized end frames, narrow window and frame cache');
}
{
  const {doc,view,audio}=fixture();
  const roi={x:.1,y:.1,w:.5,h:.4};
  const row={unit_id:'U0',beats:[{beat_id:'a',trigger_span:'Lihat',grammar:'spotlight_zoom',spotlight_mode:'card',focus_roi:roi},
    {beat_id:'b',trigger_span:'WARNA ini',frame_ids:['F004'],grammar:'spotlight_zoom',focus_roi:roi}],
    label_triggers:[{label_index:0,trigger_span:'MATA'},{label_index:1,trigger_span:'missing'}]};
  const plan=()=>solveDirectorPlan(doc,view,proposal([row]));
  assert.equal(plan().units[0].cue_labels[0].timing_basis,'clause_ratio');
  Object.assign(audio[0],{speech_anchors:{status:'conflict'}});
  assert.equal(plan().units[0].beats.find(b=>b.beat_id==='b')?.timing_basis,'clause_ratio');
  Object.assign(audio[0],{speech_anchors:{status:'ready',words:text.split(' ').map((text,i)=>({text,start_frame:i*36}))}});
  const aligned=plan(),unit=aligned.units[0];
  assert.deepEqual(unit.beats[0].focus_roi,roi);
  assert.equal(unit.beats[0].spotlight_mode,'card');
  assert.deepEqual(unit.beats[0].frame_ids,['F001']);
  assert.deepEqual(unit.beats[1].frame_ids,['F004']);
  assert.equal(unit.beats[1].grammar,'spotlight_zoom');
  assert.deepEqual(unit.beats[1].focus_roi,roi);
  assert.equal(unit.beats[1].start_frame,108);
  assert.equal(unit.beats[1].timing_basis,'word_anchor');
  assert.equal(unit.cue_labels[0].start_frame,36);
  assert.equal(unit.cue_labels[0].timing_basis,'word_anchor');
  assert.equal(unit.cue_labels[1].timing_basis,'uniform_fallback');
  assert.equal(aligned.summary.label_alignment_pct,50);
  const repeated=structuredClone(view);
  repeated.packet.units[0].lines[0].narration_ms+=' mata';
  Object.assign(repeated.audio[0],{speech_anchors:{status:'ready',words:(text+' mata').split(' ').map((text,i)=>({text,start_frame:i*36}))}});
  const local=solveDirectorPlan(doc,repeated,proposal([row])).units[0];
  assert.equal(local.cue_labels[0].timing_basis,'clause_ratio');
  assert.equal(local.beats[1].timing_basis,'word_anchor');
  const loadUnitSheets=async()=>[new Uint8Array([1])];
  const json=JSON.stringify({units:[row]});
  const parse=(text:string)=>planDirectorForV2(doc,view,author,signal,{loadUnitSheets,generate:async()=>({text})});
  for(const text of [json,'\uFEFF  ```json\n'+json+'\n```  ', '```\n'+json+'\n```',json.padEnd(1_000_000)]){
    const ready=await parse(text);
    assert.equal(ready.status,'ready');
    assert.equal(ready.detail,undefined);
  }
  const oversized=await parse(json.padEnd(1_000_001));
  assert.equal(oversized.status,'unavailable');
  assert.equal(oversized.detail,'invalid_json');
  assert.equal((await parse('null')).detail,'invalid_units');
  const reasons={sheet:'sheet_error',timeout:'timeout',HTTP:'http',json:'invalid_json',shape:'invalid_units'};
  for(const [failure,detail] of Object.entries(reasons)){
    const result=await planDirectorForV2(doc,view,author,signal,{
      loadUnitSheets:failure==='sheet'?async()=>{throw Error('missing');}:loadUnitSheets,timeoutMs:10,
      generate:async(_a,_content,s)=>{
        if(failure==='HTTP')throw Error('503');
        if(failure==='timeout')await new Promise((_,reject)=>s.addEventListener('abort',()=>reject(s.reason),{once:true}));
        return {text:failure==='json'?'{':'{}'};
      }});
    assert.equal(result.status,'unavailable');
    assert.equal(result.detail,detail);
    const fallback=solveDirectorPlan(doc,view,result);
    assert(!('detail' in fallback)&&!('detail' in fallback.summary));
    assert.deepEqual(fallback.units[0].beats[1].frame_ids,['F002']);
    assert.equal(fallback.degraded_reason,'planner_unavailable');
    const output=await assemble(doc,view,fallback);
    const stills=output.items.filter(i=>i.kind==='image'&&i.startFrame<output.endingStart);
    assert(stills.length>=4);
    for(const item of stills)assert.deepEqual(item.zoom,{shape:'slow-push',magnification:1.06});
  }
  const stop=new AbortController(),reason=Error('operator pause');
  await assert.rejects(planDirectorForV2(doc,view,author,stop.signal,{loadUnitSheets,generate:async()=>{
    stop.abort(reason);throw Error('provider cancelled');
  }}),error=>error===reason);
  console.log('PASS 2 word/ratio/uniform clocks, missing sheets, timeout, HTTP, invalid JSON/shape, cancellation');
}
{
  const {doc,view,blueprint}=fixture(['freeze_overlay','freeze_overlay']);
  const [narrow,many]=blueprint.map(u=>u.v2);
  narrow.windowFrames=narrow.teachingFrames=[narrow.windowFrames[1]];
  many.windowFrames=many.teachingFrames=Array.from({length:9},(_,i)=>({id:`F10${i}`,seconds:10+i/2})).reverse();
  let calls=0;
  const result=await planDirectorForV2(doc,view,author,signal,{
    loadUnitSheets:async(_doc,groups)=>{
      assert.deepEqual(groups[0].frames,[{id:'F001',seconds:1}]);
      assert.deepEqual(groups[1].frames.map(f=>f.id),['F100','F101','F103','F105','F106','F108']);
      assert.deepEqual(groups[1].frames.map(f=>f.seconds),[10,10.5,11.5,12.5,13,14]);
      return groups.map(()=>new Uint8Array([1]));
    },
    generate:async()=>{
      calls++;
      return {text:JSON.stringify({units:blueprint.map(({unit_id})=>({unit_id,beats:[{}]}))})};
    },
  });
  assert.equal(result.status,'ready');
  assert.equal(calls,1);
  console.log('PASS single-frame and oversubscribed teaching windows in one request');
}
{
  const {doc,view}=fixture(['split_compare','action_steps','action_steps','action_steps'],19);
  const plan=solveDirectorPlan(doc,view,proposal(view.packet.units.map(({unit_id},i)=>({unit_id,
    source_text_zones:i===1?['top']:i===2?['top','upper_mid']:[],beats:i===1?[{beat_id:'main'},{beat_id:'late',trigger_span:'sekarang'}]:[{beat_id:'main',split_reveal_frame:42}],
    label_triggers:[{label_index:0,trigger_span:'sekarang',beat_id:'late'}]}))));
  const {items}=await assemble(doc,view,plan);
  const [split,one,two,three]=plan.units;
  assert.equal(split.beats[0].split_reveal_frame,42);
  assert.equal(one.cue_labels[0].beat_id,one.beats[0].beat_id);
  const malformed=structuredClone(plan);
  Object.assign(malformed.units[1].beats[0],{motion_source_range:null});
  assert.throws(()=>verifySharedDirectorPlan(malformed,doc,view),mismatch);
  const right=items.filter(i=>i.track==='cm-compare');
  assert.equal(right.length,1);
  const pair=items.filter(i=>i.kind==='image'&&i.startFrame===right[0].startFrame);
  assert.equal(pair.length,2);
  assert.deepEqual(pair.map(i=>i.transform?.x),[-25,25]);
  assert(pair.every(i=>!i.zoom&&i.transform?.scale===.49&&i.durationInFrames===135));
  assert.equal(split.beats.at(-1)!.end_frame-split.beats.at(-1)!.start_frame,165);
  assert(one.beats[0].motion_source_range&&two.beats[0].motion_source_range);
  assert(three.beats.every(b=>!b.motion_source_range));
  assert(new Set(three.beats.flatMap(b=>b.frame_ids)).size>=2);
  console.log('PASS 3 long-group partition, 4.5/5.5 limits, split without zoom, dynamic cap and static action fallback');
  const labels=items.filter(i=>i.track==='cm-labels');
  assert.deepEqual(plan.units.map(u=>u.cue_labels[0].lane_y),[-30,-20,-14,-30]);
  assert(labels.every(l=>l.durationInFrames>=60&&l.durationInFrames<=120));
  const shots=items.filter(i=>i.kind==='video'&&i.volume===0&&i.startFrame>0);
  assert.equal(shots.length,2);
  for(const shot of shots)assert(motionLabelCoverage(shot,labels,fps));
  console.log('PASS 4 late triggers, motion coverage, safe lanes and captions');
}
function task():ProductionTask{
  return {projectId:'offline',taskId:'job',input:{author,budget:{model:1}},stage:'edit',effects:{},attempts:{model:0},
    completed:{},repairs:0,feedbackUsed:false} as unknown as ProductionTask;
}
const stageFor=(task:ProductionTask):StageContext=>({signal,...createProductionStageEffects(task,{
  check(){},async published(){},async checkPause(){},async save(){},
})});
{
  const {doc,view}=fixture();
  const producer=task(),stage=stageFor(producer);
  let calls=0;
  const plan=async()=>{
    calls++;
    return {...proposal([{unit_id:'U0',beats:[{}]}]),usage:{inputTokens:200,outputTokens:80},generated_at:'2026-12-26T00:00:00Z'};
  };
  const first=await editDirectorPlan(producer,stage,doc,view,plan);
  assert(first&&!first.degraded);
  assert.equal(producer.directorPlanSummary,undefined,'no task summary until publication readback');
  assert.deepEqual(await editDirectorPlan(producer,stage,doc,view,plan),first);
  assert.equal(calls,1);
  assert.equal(producer.attempts.model,1);
  assert.deepEqual(producer.editUsage,{inputTokens:200,outputTokens:80,usageEvents:1,turns:1,toolCalls:0,toolFailures:0});
  const interrupted=structuredClone(producer);
  interrupted.effects['edit:initial:0:director-plan']={status:'reserved',kind:'model',operationId:'interrupted'};
  assert((await editDirectorPlan(interrupted,stageFor(interrupted),doc,view,plan))?.degraded);
  const failed=task();
  const journaled=await editDirectorPlan(failed,stageFor(failed),doc,view,async()=>({...unavailable,detail:'http' as const}));
  assert.deepEqual(failed.effects['edit:initial:0:director-plan'].result,{...unavailable,detail:'http'});
  assert(journaled?.degraded&&!('detail' in journaled));
  assert.deepEqual(panelDirectorSummary({...failed,directorPlanSummary:journaled.summary}),journaled.summary);
  const exhausted=task();
  exhausted.input.budget.model=0;
  const fallback=await editDirectorPlan(exhausted,stageFor(exhausted),doc,view,plan);
  assert(fallback?.degraded);
  assert.equal(exhausted.attempts.model,0);
  const follower=task();
  follower.sharedProduction={projectId:'offline',taskId:'job',prepared:true,endFrame:720};
  const load=async()=>producer;
  const reuse=(v=view)=>editDirectorPlan(follower,stageFor(follower),doc,v,plan,{load,async save(){assert.fail('read only');}});
  for(const candidate of [first,fallback]){
    const artifact={directorPlan:candidate,directorPlanSummary:candidate.summary};
    producer.completed.edit={at:1,artifact};
    assert.deepEqual(await reuse(),candidate);
    const other=structuredClone(view);
    Object.assign(other.audio.at(-1)!,{assetId:'other-ending',audio_sha256:'c'.repeat(64)});
    assert.equal(bodyAudioDigest(other.packet,other.audio),candidate.body_audio_digest);
    assert.deepEqual(await reuse(other),candidate);
    const output=await assemble(doc,view,candidate);
    const prefix=structuredClone(output.doc);
    prefix.timelines[0].items=prefix.timelines[0].items.filter(i=>i.startFrame<output.endingStart);
    prefix.assets.push({...prefix.assets.find(a=>a.id==='voice-outro')!,id:'other-ending'});
    const next=await assembleV2Timeline(prefix,other,async()=>assert.fail('no body work'),output.endingStart,measure);
    assert.equal(commonProductionDigest(output.doc,output.endingStart),commonProductionDigest(next.doc,next.endingStart));
    other.packet.units[0].lines[0].narration_ms+=' edit';
    await assert.rejects(reuse(other),mismatch);
    other.packet.units[0].lines[0].narration_ms=text;
    Object.assign(other.audio[0],{audio_sha256:'d'.repeat(64)});
    await assert.rejects(reuse(other),mismatch);
    for(const invalid of [undefined,{}, {...candidate,version:2},{...candidate,units:[]},{...candidate,summary:{}},
      {...candidate,body_audio_digest:undefined},{...candidate,body_blueprint_digest:'x'}]){
      assert.throws(()=>verifySharedDirectorPlan(invalid,doc,view),mismatch);
    }
    const recovered=structuredClone(producer);
    recovered.editPublication={feedbackUsed:false,repairEpoch:0,baseRevision:'base',outputDigest:feedbackProjectDigest(output.doc),
      requirementsDigest:'approved',artifact:{...structuredClone(artifact),revision:'published'}};
    assert.throws(()=>recoverEditPublication(recovered,output.doc,'base','approved'),/publication_unconfirmed/);
    assert.throws(()=>recoverEditPublication(recovered,doc,'published','approved'),/publication_unconfirmed/);
    assert.equal(recovered.directorPlanSummary,undefined);
    recoverEditPublication(recovered,output.doc,'published','approved');
    assert.deepEqual(recovered.directorPlanSummary,candidate.summary);
    assert.equal(withoutProductionStages(recovered,'edit').directorPlanSummary,undefined);
    assert.equal(withoutProductionStages(recovered,'blueprint').completed.edit,undefined);
    assert.deepEqual(withoutProductionStages(recovered,'export').directorPlanSummary,candidate.summary);
  }
  producer.completed.edit={at:1,artifact:{directorPlanSummary:first.summary}};
  await assert.rejects(reuse(),mismatch);
  producer.completed.edit={at:1,artifact:{}};
  assert.equal(await reuse(),undefined);
  assert.equal(calls,1);
  assert.equal(follower.attempts.model,0);
  console.log('PASS 5 dual digests, shared prefix, zero follower calls, no double charge, publication recovery and rollback');
  assert.equal(panelDirectorSummary(producer),undefined);
  const internal={...first.summary,beats:[{}],source_text_zones:['top'],spotlight_mode:'push',focus_roi:{},directorPlan:first};
  producer.completed.edit.artifact.directorPlanSummary=internal;
  assert.deepEqual(panelDirectorSummary(producer),first.summary);
  assert.equal(Object.keys(panelDirectorSummary(producer)!).length,6);
  producer.directorPlanSummary={...internal,degraded:true};
  assert.deepEqual(panelDirectorSummary(producer),{...first.summary,degraded:true});
  Object.assign(producer.directorPlanSummary,{label_alignment_note:internal});
  assert.equal(panelDirectorSummary(producer),undefined);
  console.log('PASS 6 panel projection, six scalar fields, historical absence and nested field exclusion');
}

{
  const {doc,view}=fixture();
  const key=randomUUID();
  const jpeg=Uint8Array.of(0xff,0xd8,0xff,0xd9);
  const loadUnitSheets=async()=>[jpeg];
  const text=JSON.stringify({units:[{unit_id:'U0',beats:[{frame_ids:['F001']}]}]});
  const candidate={finishReason:'STOP',content:{parts:[{thought:true,text:'{invalid thought'},
    {text:text.slice(0,10)},{thoughtSignature:'ignored'},{text:text.slice(10)}]}};
  const envelope={candidates:[candidate],usageMetadata:{promptTokenCount:321,candidatesTokenCount:123}};
  const run=(fetch:typeof globalThis.fetch,abort=signal,timeoutMs?:number)=>planDirectorForV2(doc,view,author,abort,{
    loadUnitSheets,credential:()=>key,fetch,timeoutMs,
  });
  const requests:Array<{url:string;init?:RequestInit}>=[];
  const ready=await run(async(url,init)=>{
    requests.push({url:String(url),init});
    return Response.json(envelope);
  });
  assert.equal(requests.length,1);
  const [{url,init}]=requests;
  assert.equal(url,'https://rootifyaiapi.rootifyglobal.com/v1beta/models/gemini-3.8-flash:generateContent');
  assert.equal(init?.method,'POST');
  assert.equal(init.redirect,'error');
  assert(init.signal instanceof AbortSignal);
  const headers=new Headers(init.headers);
  assert(headers.get('x-goog-api-key')===key);
  assert.equal(headers.get('content-type'),'application/json');
  assert(typeof init.body==='string'&&!init.body.includes(key));
  const body=JSON.parse(init.body);
  assert(body.systemInstruction.parts[0].text.length>0);
  assert.equal(body.contents.length,1);
  assert.equal(body.contents[0].role,'user');
  const parts=body.contents[0].parts;
  assert.equal(parts.length,2);
  assert.equal(JSON.parse(parts[0].text).unit_id,'U0');
  assert.deepEqual(parts[1],{inlineData:{mimeType:'image/jpeg',data:Buffer.from(jpeg).toString('base64')}});
  assert.deepEqual(body.generationConfig,{responseMimeType:'application/json',temperature:0,maxOutputTokens:8192,
    thinkingConfig:{thinkingLevel:'LOW'}});
  assert.equal(ready.status,'ready');
  assert.deepEqual(ready.usage,{inputTokens:321,outputTokens:123});
  assert(!JSON.stringify(ready).includes('invalid thought'));
  const rejectUpstream=async(response:Response)=>{
    const result=await run(async()=>response);
    assert(!JSON.stringify(result).includes(key));
    assert.equal(result.status,'unavailable');
    assert.equal(result.detail,'http');
  };
  for(const status of [201,401,500]){
    let cancelled=false;
    await rejectUpstream(new Response(new ReadableStream({cancel(){cancelled=true;}}),{status}));
    assert(cancelled);
  }
  for(const candidates of [[],[candidate,candidate],[{...candidate,finishReason:'MAX_TOKENS'}]]){
    await rejectUpstream(Response.json({candidates}));
  }
  await rejectUpstream(Response.json({...envelope,echo:key}));
  await rejectUpstream(new Response(JSON.stringify(envelope).padEnd(1_000_001)));
  await rejectUpstream(new Response('not json'));
  for(const metadata of ['',',"usageMetadata":{"promptTokenCount":1e999,"candidatesTokenCount":-1}',
    ',"usageMetadata":{"promptTokenCount":"321","candidatesTokenCount":1e999}']){
    const result=await run(async()=>new Response(`{"candidates":[${JSON.stringify(candidate)}]${metadata}}`));
    assert.equal(result.status,'ready');
    assert.equal(result.usage?.inputTokens,undefined);
    assert.equal(result.usage?.outputTokens,undefined);
  }
  const partial=await run(async()=>Response.json({...envelope,usageMetadata:{promptTokenCount:0,candidatesTokenCount:null}}));
  assert.equal(partial.usage?.inputTokens,0);
  assert.equal(partial.usage?.outputTokens,undefined);
  const stop=new AbortController(),reason=Error('cancel director');
  await assert.rejects(run(async(_url,init)=>{
    stop.abort(reason);
    init!.signal!.throwIfAborted();
    throw Error('not cancelled');
  },stop.signal),error=>error===reason);
  const timeout=await run(async(_url,init)=>new Promise((_resolve,reject)=>{
    init!.signal!.addEventListener('abort',()=>reject(init!.signal!.reason),{once:true});
  }),signal,10);
  assert.equal(timeout.detail,'timeout');
  const overridden=await planDirectorForV2(doc,view,author,signal,{loadUnitSheets,
    credential:()=>assert.fail('generate override must not access credentials'),generate:async()=>({text})});
  assert.equal(overridden.status,'ready');
  console.log('PASS Gemini wire format, thought filtering, usage, response guards, cancellation and override');

  let fetchCalls=0;
  const local:Array<{path?:string;method?:string;provider?:string|string[];identity:boolean;body:string}>=[];
  const server=createServer(async(req,res)=>{
    let body='';
    for await(const chunk of req)body+=chunk;
    local.push({path:req.url,method:req.method,provider:req.headers['x-openchatcut-provider'],
      identity:!!req.headers['x-openchatcut-preparation-identity'],body});
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({id:'offline',model:author.model,output:[{id:'m1',type:'message',role:'assistant',
      content:[{type:'output_text',text,annotations:[]}]}],usage:{input_tokens:7,output_tokens:3}}));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const address=server.address();
    assert(address&&typeof address==='object');
    const origin=`http://127.0.0.1:${address.port}`;
    const fallback=await planDirectorForV2(doc,view,{...author,origin},signal,{loadUnitSheets,credential:()=>'',
      fetch:async()=>{fetchCalls++;throw Error('unexpected Gemini request');}});
    assert.equal(fetchCalls,0);
    assert.equal(local.length,1);
    assert.equal(local[0].path,'/llm/responses');
    assert.equal(local[0].method,'POST');
    assert.equal(local[0].provider,author.provider);
    assert(local[0].identity);
    const request=JSON.parse(local[0].body);
    assert.equal(request.store,false);
    const user=request.input.find((item:{role:string})=>item.role==='user');
    assert.equal(user.content[1].image_url,`data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`);
    assert.equal(fallback.status,'ready');
    assert.deepEqual(fallback.usage,{inputTokens:7,outputTokens:3});
  }finally{
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
  assert(!server.listening);
  console.log('PASS API-only fallback via loopback /llm/responses, zero Gemini requests');
}
