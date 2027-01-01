import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {ProjectDoc,MediaAsset} from '../../src/editor/types';
import type {ProductionTask,StageContext} from './production-types';
import type {DirectorPlan} from './director-plan-types';
import {directorFrames,solveDirectorPlan,verifySharedDirectorPlan,bodyAudioDigest,summarizeDirectorPlan} from './director-plan-solver';
import {planDirectorForV2,type DirectorLogEntry,type DirectorResult} from './director-planner';
import {assembleV2Timeline} from './production-v2-assembly';
import {applyProductionCaptionCards,mobileCaptionIssues} from './production-caption-cards';
import {motionLabelCoverage,teachingPictureIssues} from './production-teaching-checks';
import {commonProductionDigest} from './production-continuation';
import {withoutProductionStages} from './production-task-transition';
import {createProductionStageEffects} from './production-stage-effects';
import {feedbackProjectDigest} from './production-feedback';
import {editDirectorPlan,productionVoiceArgs,recoverEditPublication} from './stage-output-execution';
import {panelDirectorSummary} from './production-panel-get';

type View=Parameters<typeof solveDirectorPlan>[1];
const fps=30,text='Lihat Mata dan warna ini sekarang';
const author={provider:'openai',origin:'http://127.0.0.1',model:'offline',apiMode:'responses'} as const;
const signal=new AbortController().signal;
const unavailable={status:'unavailable',reason:'planner_unavailable'} as const;
const offline={astra:()=>({key:'',base:'',model:''}),log:()=>{}};
function sse(...packets:unknown[]){
  const chunks=packets.map(packet=>Buffer.from(`data: ${JSON.stringify(packet)}\r\n\r\n`));
  return new Response(new ReadableStream({start(controller){
    for(const chunk of chunks){
      controller.enqueue(chunk.subarray(0,7));
      controller.enqueue(chunk.subarray(7));
    }
    controller.close();
  }}),{headers:{'Content-Type':'text/event-stream'}});
}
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
{
  const {doc,view,blueprint}=fixture(['split_compare'],28);
  const {v2}=blueprint[0];
  v2.visual_emphasis.detail='定格对照';
  v2.teachingFrames[0].id='F022';
  v2.teachingFrames[1].id='F032';
  v2.frame_id='F032';
  v2.windowFrames=v2.teachingFrames;
  const planFor=(ids:string[])=>solveDirectorPlan(doc,view,proposal([{unit_id:'U0',beats:[
    {beat_id:'b1',frame_ids:['F022']},{beat_id:'b2',frame_ids:ids,trigger_span:'warna'}],
    label_triggers:[{label_index:0,beat_id:'b1'},{label_index:1,beat_id:'b2',trigger_span:'warna'}]}]));
  const pair=['F022','F032'];
  assert.deepEqual(planFor(pair).units[0].beats[3].frame_ids,['F022']); // V2
  doc.clipMentorAnalysis!.blueprintMode='v3';
  const plan=planFor(pair);
  verifySharedDirectorPlan(plan,doc,view);
  const {beats,cue_labels}=plan.units[0];
  assert.deepEqual(beats.map(b=>b.frame_ids),[pair,['F022'],['F022'],...Array(4).fill(['F032'])]);
  assert.equal(cue_labels[1].beat_id,'b2');
  assert(cue_labels[1].start_frame>=beats[3].start_frame&&cue_labels[1].end_frame<=beats[3].end_frame);
  v2.windowFrames=[...v2.teachingFrames,{id:'F033',seconds:3}];
  const switched=planFor(['F033','F032']);
  verifySharedDirectorPlan(switched,doc,view);
  const unit=switched.units[0];
  assert.deepEqual(unit.beats[3].frame_ids,['F033']);
  assert.equal(unit.cue_labels[1].beat_id,unit.beats[4].beat_id);
  assert.deepEqual(unit.beats[4].frame_ids,['F032']);
  console.log('PASS V3 split family stays on fresh frame and later cue follows internal change');
}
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
  const {doc,view,blueprint,units}=fixture(),before=structuredClone({doc,view});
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
  const {doc,view,audio}=fixture(),roi={x:.1,y:.1,w:.5,h:.4};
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
  const [first,second]=unit.beats;
  assert.deepEqual([first.spotlight_mode,first.frame_ids],['card',['F001']]);
  assert.deepEqual([second.frame_ids,second.grammar,second.focus_roi],[['F004'],'spotlight_zoom',roi]);
  const cardOutput=await assembleV2Timeline(doc,view,save,0,measure,aligned);
  const cardStart=cardOutput.placement.U0.explanation[0];
  const cardItems=cardOutput.doc.timelines[0].items.filter(item=>item.track==='cm-card'
    &&item.startFrame>=cardStart);
  const shadeItems=cardOutput.doc.timelines[0].items.filter(item=>item.track==='cm-shade'
    &&item.name==='Spotlight shade'&&item.startFrame>=cardStart);
  assert(cardItems.length>0);
  assert.equal(shadeItems.length,cardItems.length);
  const sourceItems=cardOutput.doc.timelines[0].items.filter(item=>item.track==='cm-source'
    &&item.kind==='image'&&cardItems.some(card=>card.startFrame===item.startFrame
      &&card.durationInFrames===item.durationInFrames));
  assert.equal(sourceItems.length,cardItems.length);
  assert(sourceItems.every(item=>item.zoom===undefined));
  assert.deepEqual(cardItems[0].transform?.crop,{left:.1,top:.1,right:.4,bottom:.5});
  assert.equal(cardItems[0].transform?.borderRadius,16);
  assert(Math.abs((cardItems[0].transform?.scale??0)-1.4)<1e-10);
  assert(Math.abs((cardItems[0].transform?.x??0)-21)<1e-10);
  assert(Math.abs((cardItems[0].transform?.y??0)-12)<1e-10);
  async function cardGeometry(roi:{x:number;y:number;w:number;h:number}){
    const sample=fixture(['freeze_overlay']);
    const candidate=solveDirectorPlan(sample.doc,sample.view,proposal([{
      unit_id:'U0',beats:[{beat_id:'card',grammar:'spotlight_zoom',spotlight_mode:'card',focus_roi:roi}],
    }]));
    const assembled=await assembleV2Timeline(sample.doc,sample.view,save,0,measure,candidate);
    const start=assembled.placement.U0.explanation[0];
    return {
      plan:candidate,
      card:assembled.doc.timelines[0].items.find(item=>item.track==='cm-card'&&item.startFrame>=start),
      shade:assembled.doc.timelines[0].items.find(item=>item.track==='cm-shade'
        &&item.name==='Spotlight shade'&&item.startFrame>=start),
      source:assembled.doc.timelines[0].items.find(item=>item.track==='cm-source'
        &&item.kind==='image'&&item.startFrame>=start),
    };
  }
  for(const roiCase of [
    {name:'upper left',roi:{x:.05,y:.08,w:.4,h:.35}},
    {name:'lower right',roi:{x:.55,y:.6,w:.4,h:.3}},
    {name:'large fit clamp',roi:{x:.2,y:.2,w:.42,h:.4}},
  ]){
    const result=await cardGeometry(roiCase.roi);
    assert(result.card&&result.shade,roiCase.name);
    const transform=result.card.transform!;
    const scale=transform.scale!;
    const centerX=.5+(transform.x??0)/100+scale*((roiCase.roi.x+roiCase.roi.w/2)-.5);
    const centerY=.5+(transform.y??0)/100+scale*((roiCase.roi.y+roiCase.roi.h/2)-.5);
    const left=centerX-scale*roiCase.roi.w/2,right=centerX+scale*roiCase.roi.w/2;
    const top=centerY-scale*roiCase.roi.h/2,bottom=centerY+scale*roiCase.roi.h/2;
    assert(Math.abs(centerX-.5)<1e-9,`${roiCase.name} horizontal center`);
    assert(left>=.05&&right<=.95,`${roiCase.name} horizontal bounds`);
    assert(top>=.06-1e-9&&bottom<=.62+1e-9,`${roiCase.name} vertical bounds`);
    const maxFitScale=Math.min(.90/roiCase.roi.w,.56/roiCase.roi.h);
    const area=roiCase.roi.w*roiCase.roi.h;
    const requested=area<=.15?1.55:area<=.2?1.45:1.35;
    assert(Math.abs(scale-Math.min(requested,maxFitScale))<1e-9);
  }
  const oversizedRoi={x:.05,y:.12,w:.9,h:.7};
  const fallback=await cardGeometry(oversizedRoi);
  assert.equal(fallback.card,undefined);
  assert.equal(fallback.shade,undefined);
  assert.equal(fallback.plan.units[0].beats[0].grammar,'spotlight_zoom');
  assert.equal(fallback.source?.zoom?.shape,'slow-push');
  assert.equal(fallback.source?.zoom?.magnification,1.06);
  const pushFixture=fixture(['closeup_focus']);
  const pushPlan=solveDirectorPlan(pushFixture.doc,pushFixture.view,proposal([{
    unit_id:'U0',beats:[{beat_id:'push',grammar:'spotlight_zoom',spotlight_mode:'push',focus_roi:roi}],
  }]));
  const pushOutput=await assembleV2Timeline(pushFixture.doc,pushFixture.view,save,0,measure,pushPlan);
  const pushItem=pushOutput.doc.timelines[0].items.find(item=>item.track==='cm-source'
    &&item.kind==='image'&&item.zoom?.shape==='ease-in');
  assert(pushItem);
  assert.equal(pushItem.zoom?.shape,'ease-in');
  assert.equal(pushItem.zoom?.focalPointX,.35);
  assert(Math.abs((pushItem.zoom?.focalPointY??0)-.3)<1e-12);
  assert.equal(pushItem.zoom?.magnification,1.45);
  assert.deepEqual([second.start_frame,second.timing_basis],[108,'word_anchor']);
  assert.equal(unit.cue_labels[0].start_frame,36);
  assert.deepEqual(unit.cue_labels.map(l=>l.timing_basis),['word_anchor','uniform_fallback']);
  assert.equal(aligned.summary.label_alignment_pct,50);
  const repeated=structuredClone(view);
  repeated.packet.units[0].lines[0].narration_ms+=' mata';
  Object.assign(repeated.audio[0],{speech_anchors:{status:'ready',words:(text+' mata').split(' ').map((text,i)=>({text,start_frame:i*36}))}});
  const local=solveDirectorPlan(doc,repeated,proposal([row])).units[0];
  assert.equal(local.cue_labels[0].timing_basis,'clause_ratio');
  assert.equal(local.beats[1].timing_basis,'word_anchor');
  const loadUnitSheets=async()=>[new Uint8Array([1])];
  const json=JSON.stringify({units:[row]});
  const parse=(text:string)=>planDirectorForV2(doc,view,author,signal,{...offline,loadUnitSheets,generate:async()=>({text})});
  for(const text of [json,'\uFEFF  ```json\n'+json+'\n```  ', '```\n'+json+'\n```',json.padEnd(1_000_000)]){
    const ready=await parse(text);
    assert.deepEqual([ready.status,ready.detail],['ready',undefined]);
  }
  const oversized=await parse(json.padEnd(1_000_001));
  assert.deepEqual([oversized.status,oversized.detail],['unavailable','invalid_json']);
  assert.equal((await parse('null')).detail,'invalid_units');
  const reasons={sheet:'sheet_error',timeout:'timeout',HTTP:'http',json:'invalid_json',shape:'invalid_units'};
  for(const [failure,detail] of Object.entries(reasons)){
    const result=await planDirectorForV2(doc,view,author,signal,{...offline,
      loadUnitSheets:failure==='sheet'?async()=>{throw Error('missing');}:loadUnitSheets,timeoutMs:10,
      generate:async(_a,_content,s)=>{
        if(failure==='HTTP')throw Error('503');
        if(failure==='timeout')await new Promise((_,reject)=>s.addEventListener('abort',()=>reject(s.reason),{once:true}));
        return {text:failure==='json'?'{':'{}'};
      }});
    assert.deepEqual([result.status,result.detail],['unavailable',detail]);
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
  await assert.rejects(planDirectorForV2(doc,view,author,stop.signal,{...offline,loadUnitSheets,generate:async()=>{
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
  const result=await planDirectorForV2(doc,view,author,signal,{...offline,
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
  assert.deepEqual([result.status,calls],['ready',1]);
  console.log('PASS single-frame and oversubscribed teaching windows in one request');
}
for(const [moving,seconds,firstLength] of [[149,8,60],[160,14,80]]){
  const {doc,view,blueprint}=fixture(['action_steps'],seconds);
  blueprint[0].v2.visual_emphasis.detail=`连播 0–${moving/fps} 秒`;
  const plan=solveDirectorPlan(doc,view,proposal([{unit_id:'U0',beats:[{beat_id:'still'}]}]));
  const [first,second]=plan.units[0].cue_labels;
  assert.equal(plan.units[0].beats[0].end_frame,moving);
  assert.equal(first.end_frame-first.start_frame,firstLength);
  assert.equal(second.start_frame<moving,moving===149);
  verifySharedDirectorPlan(plan,doc,view);
  const {items}=await assemble(doc,view,plan);
  const shot=items.find(i=>i.kind==='video'&&i.volume===0&&i.startFrame>0);
  assert(shot&&shot.durationInFrames===moving);
  const labels=items.filter(i=>i.track==='cm-labels');
  assert(motionLabelCoverage(shot,labels,fps));
  assert(!motionLabelCoverage(shot,[{...labels[0],durationInFrames:60}],fps));
  console.log(`PASS ${moving} motion frames, first cue ${firstLength} frames, cumulative coverage verified`);
}
{
  const {doc,view}=fixture();
  for(const [source_text_zones,y] of [
    [['center','lower_mid'],35],[['top','lower_mid','bottom'],16],[['lower_mid','bottom'],16],
  ] as const){
    const plan=solveDirectorPlan(doc,view,proposal([{unit_id:'U0',source_text_zones}]));
    assert.deepEqual(plan.units[0].cue_labels.map(l=>l.lane_y),[y,y]);
    verifySharedDirectorPlan(plan,doc,view);
  }
}
{
  const {doc,view}=fixture(['split_compare','action_steps','action_steps','action_steps'],19);
  const zones=[[],['top'],['top','upper_mid'],['lower_mid']];
  const plan=solveDirectorPlan(doc,view,proposal(view.packet.units.map(({unit_id},i)=>({unit_id,
    source_text_zones:zones[i],beats:i===1?[{beat_id:'main'},{beat_id:'late',trigger_span:'sekarang'}]:[{beat_id:'main',split_reveal_frame:42}],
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
  assert.deepEqual(plan.units.map(u=>u.cue_labels[0].lane_y),[16,16,16,35]);
  assert.deepEqual(new Set(labels.map(l=>l.transform?.y)),new Set([16,35]));
  verifySharedDirectorPlan(plan,doc,view);
  const wrongLane=structuredClone(plan);
  wrongLane.units[3].cue_labels[0].lane_y=16;
  assert.throws(()=>verifySharedDirectorPlan(wrongLane,doc,view),mismatch);
  assert(labels.every(l=>l.durationInFrames>=60&&l.durationInFrames<=120));
  const shots=items.filter(i=>i.kind==='video'&&i.volume===0&&i.startFrame>0);
  assert.equal(shots.length,2);
  for(const shot of shots)assert(motionLabelCoverage(shot,labels,fps));
  console.log('PASS 4 late triggers, motion coverage, safe lanes and captions');
}
{
  const {doc,view,blueprint}=fixture(['action_steps'],6),v2=blueprint[0].v2;
  v2.visual_emphasis.detail='定格两步';
  v2.frame_id='F004';
  v2.teachingFrames=[v2.windowFrames[4],v2.windowFrames[2]];
  const ordered=solveDirectorPlan(doc,view,proposal([{unit_id:'U0',beats:[
    {frame_ids:['F002']},{frame_ids:['F004'],role:'secondary'},
  ]}]));
  for(const plan of [ordered,solveDirectorPlan(doc,view,unavailable)]){
    verifySharedDirectorPlan(plan,doc,view);
    const beats=plan.units[0].beats;
    assert.deepEqual(beats.map(b=>b.frame_ids),[['F002'],['F004']]);
    assert.equal(beats[1].role,'primary');
  }
  // With more teaching frames than beats, the longer first beat must stay chronological.
  const short=fixture(['action_steps'],181/fps),narrow=short.blueprint[0].v2;
  narrow.visual_emphasis.detail='定格两步';
  narrow.frame_id='F004';
  narrow.teachingFrames=[narrow.windowFrames[4],narrow.windowFrames[2],narrow.windowFrames[1]];
  const limited=solveDirectorPlan(short.doc,short.view,unavailable);
  assert.deepEqual(limited.units[0].beats.map(b=>b.frame_ids),[['F001'],['F004']]);
  verifySharedDirectorPlan(limited,short.doc,short.view);
  const roi={x:0,y:0,w:.5,h:.5};
  const missing=solveDirectorPlan(doc,view,proposal([{unit_id:'U0',beats:[
    {frame_ids:['F003'],role:'secondary'},
    {frame_ids:['F002'],grammar:'spotlight_zoom',focus_roi:roi,spotlight_mode:'card',role:'primary'},
  ]}]));
  const rescued=missing.units[0].beats[1];
  assert.deepEqual(rescued.frame_ids,['F004']);
  assert.deepEqual([rescued.role,rescued.grammar],['primary','still_push']);
  assert(!('focus_roi' in rescued||'spotlight_mode' in rescued));
  verifySharedDirectorPlan(missing,doc,view);
  rescued.frame_ids=['F002'];
  assert.throws(()=>verifySharedDirectorPlan(missing,doc,view),mismatch);
  const split=fixture(['split_compare'],3);
  const pair=solveDirectorPlan(split.doc,split.view,proposal([{unit_id:'U0',beats:[{frame_ids:['F004','F003']}]}]));
  assert.deepEqual(pair.units[0].beats[0].frame_ids,['F001','F003']);
  verifySharedDirectorPlan(pair,split.doc,split.view);
  console.log('PASS explicit first beat, chronological action fallback, primary recovery, split and ROI integrity');
}
{
  const line={narration_ms:text,line_id:'L1'};
  const args={text,name:'L1',voiceId:'v',speed:1,languageBoost:'Malay'};
  const mini={provider:'minimax',voiceId:'v'};
  assert.deepEqual(productionVoiceArgs(mini,line),{...args,provider:'minimax',subtitleEnable:true,subtitleType:'word'});
  for(const options of [{...mini,provider:'another'},{...mini,stream:true},{...mini,subtitleEnable:false}]){
    assert.deepEqual(productionVoiceArgs(options,line),{...args,...options});
  }
  console.log('PASS production voice arguments request word timing only for non-streaming MiniMax');
}
function task():ProductionTask{
  return {projectId:'offline',taskId:'job',input:{author,budget:{model:1}},stage:'edit',effects:{},attempts:{model:0},
    completed:{},repairs:0,feedbackUsed:false} as unknown as ProductionTask;
}
const stageFor=(task:ProductionTask):StageContext=>({signal,...createProductionStageEffects(task,{
  check(){},async published(){},async checkPause(){},async save(){},
})});
{
  const {doc,view}=fixture(),producer=task(),stage=stageFor(producer);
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
  const {doc,view}=fixture(),key=randomUUID();
  const jpeg=Uint8Array.of(0xff,0xd8,0xff,0xd9);
  const loadUnitSheets=async()=>[jpeg];
  const text=JSON.stringify({units:[{unit_id:'U0',beats:[{frame_ids:['F001']}]}]});
  const candidate={finishReason:'STOP',content:{parts:[{thought:true,text:'{invalid thought'},
    {text:text.slice(0,10)},{thoughtSignature:'ignored'},{text:text.slice(10)}]}};
  const envelope={candidates:[candidate],usageMetadata:{promptTokenCount:321,candidatesTokenCount:123}};
  const run=(fetch:typeof globalThis.fetch,abort=signal,timeoutMs?:number)=>planDirectorForV2(doc,view,author,abort,{...offline,
    loadUnitSheets,credential:()=>key,fetch,timeoutMs,
  });
  const requests:Array<{url:string;init?:RequestInit}>=[];
  const ready=await run(async(url,init)=>{
    requests.push({url:String(url),init});
    return sse({candidates:[{content:{parts:[{thought:true,text:'invalid thought'},{text:text.slice(0,3)},{text:12}]}}],
      usageMetadata:{promptTokenCount:5,candidatesTokenCount:1}},
      {candidates:[{finishReason:'STOP',content:{parts:[{text:text.slice(3)}]}}]},
      {usageMetadata:envelope.usageMetadata},{usageMetadata:{promptTokenCount:-1}});
  });
  assert.equal(requests.length,1);
  const [{url,init}]=requests;
  assert.equal(url,'https://rootifyaiapi.rootifyglobal.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse');
  assert.equal(init?.method,'POST');
  assert.equal(init.redirect,'error');
  assert(init.signal instanceof AbortSignal);
  const headers=new Headers(init.headers);
  assert.equal(headers.get('accept'),'text/event-stream');
  assert(headers.get('x-goog-api-key')===key);
  assert.equal(headers.get('content-type'),'application/json');
  assert(typeof init.body==='string'&&!init.body.includes(key));
  const body=JSON.parse(init.body);
  assert(body.systemInstruction.parts[0].text.length>0);
  assert(!body.systemInstruction.parts[0].text.includes('按口播顺序切换'));
  doc.clipMentorAnalysis!.blueprintMode='v3';
  let prompt='';
  await run(async(_,init)=>{
    prompt=JSON.parse(String(init?.body)).systemInstruction.parts[0].text;
    return sse(envelope);
  });
  assert(prompt.includes('按口播顺序切换不同 frame_ids'));
  delete doc.clipMentorAnalysis!.blueprintMode;
  assert.deepEqual(body.contents.map((c:{role:string})=>c.role),['user']);
  const parts=body.contents[0].parts;
  assert.equal(parts.length,2);
  assert.equal(JSON.parse(parts[0].text).unit_id,'U0');
  assert(!Object.hasOwn(JSON.parse(parts[0].text),'mainline_role'));
  const focused=fixture(['closeup_focus','freeze_overlay']);
  const mainline='先拍杯缘作参照，喝水后再对照同一处。';
  const roles=['标明杯缘参照位置','喝水后对照杯缘'];
  Object.assign(focused.blueprint[0],{v2MainlineZh:mainline});
  focused.blueprint.forEach((unit,i)=>Object.assign(unit.v2,{mainline_role:roles[i]}));
  const inputs:string[]=[];
  const planned=await planDirectorForV2(focused.doc,focused.view,author,signal,{...offline,loadUnitSheets:async()=>[jpeg,jpeg],
    generate:async(_,content)=>{
      for(const part of content)inputs.push(part.type==='text'?part.text:part.type);
      const units=focused.blueprint.map(({unit_id,v2})=>({unit_id,beats:[{frame_ids:[v2.frame_id]}]}));
      return {text:JSON.stringify({units})};
    }});
  assert.equal(planned.status,'ready');
  assert.equal(inputs.length,5);
  assert.deepEqual(JSON.parse(inputs[0]),{blueprint_mainline_zh:mainline});
  for(const [i,role] of roles.entries()){
    const group=JSON.parse(inputs[1+i*2]);
    assert.deepEqual([group.unit_id,group.mainline_role,inputs[2+i*2]],[`U${i}`,role,'image']);
  }
  assert.deepEqual(parts[1],{inlineData:{mimeType:'image/jpeg',data:Buffer.from(jpeg).toString('base64')}});
  assert.deepEqual(body.generationConfig,{responseMimeType:'application/json',temperature:0,maxOutputTokens:8192,
    thinkingConfig:{thinkingLevel:'LOW'}});
  assert.equal(ready.status,'ready');
  assert.deepEqual(ready.usage,{inputTokens:321,outputTokens:123});
  assert(!JSON.stringify(ready).includes('invalid thought'));
  const rejectUpstream=async(response:Response)=>{
    const result=await run(async()=>response);
    assert(!JSON.stringify(result).includes(key));
    assert.deepEqual([result.status,result.detail],['unavailable','http']);
  };
  for(const status of [201,401,500]){
    let cancelled=false;
    await rejectUpstream(new Response(new ReadableStream({cancel(){cancelled=true;}}),{status}));
    assert(cancelled);
  }
  for(const candidates of [[],[candidate,candidate],[{...candidate,finishReason:'MAX_TOKENS'}]]){
    await rejectUpstream(sse({candidates}));
  }
  await rejectUpstream(sse({...envelope,echo:key}));
  await rejectUpstream(new Response(JSON.stringify(envelope).padEnd(1_000_001)));
  await rejectUpstream(new Response('not json'));
  await rejectUpstream(sse({candidates:[{content:candidate.content}]}));
  await rejectUpstream(sse({error:{code:503}},envelope));
  await rejectUpstream(sse({candidates:[{...candidate,index:1}]}));
  await rejectUpstream(sse({candidates:[{content:{parts:[{text:key.slice(0,5)},{text:key.slice(5)}]}}]},envelope));
  await rejectUpstream(sse({candidates:[{content:{parts:[{text:'a'.repeat(1_000_000)}]}}]},envelope));
  for(const field of ['functionCall','functionResponse','executableCode','codeExecutionResult']){
    await rejectUpstream(sse({candidates:[{content:{parts:[{[field]:{}}]}}]},envelope));
  }
  for(const metadata of ['',',"usageMetadata":{"promptTokenCount":1e999,"candidatesTokenCount":-1}',
    ',"usageMetadata":{"promptTokenCount":"321","candidatesTokenCount":1e999}']){
    const result=await run(async()=>new Response(`data: {"candidates":[${JSON.stringify(candidate)}]${metadata}}\n\n`));
    assert.equal(result.status,'ready');
    assert.deepEqual([result.usage?.inputTokens,result.usage?.outputTokens],[undefined,undefined]);
  }
  const partial=await run(async()=>sse({...envelope,usageMetadata:{promptTokenCount:0,candidatesTokenCount:null}}));
  assert.equal(partial.usage?.inputTokens,0);
  assert.equal(partial.usage?.outputTokens,undefined);
  const stop=new AbortController(),reason=Error('cancel director');
  await assert.rejects(run(async(_url,init)=>{
    stop.abort(reason);
    init!.signal!.throwIfAborted();
    throw Error('not cancelled');
  },stop.signal),error=>error===reason);
  const timeout=await run(async(_url,init)=>new Promise<Response>((_resolve,reject)=>{
    init!.signal!.addEventListener('abort',()=>reject(init!.signal!.reason),{once:true});
  }),signal,10);
  assert.equal(timeout.detail,'timeout');
  const overridden=await planDirectorForV2(doc,view,author,signal,{...offline,loadUnitSheets,
    credential:()=>assert.fail('generate override must not access credentials'),generate:async()=>({text})});
  assert.equal(overridden.status,'ready');
  console.log('PASS Gemini wire format, thought filtering, usage, response guards, cancellation and override');

  const config={base:'https://astra.invalid/v1/',model:'gpt-6.3-astra',key:randomUUID()};
  const delta=(delta:string)=>({type:'response.output_text.delta',delta});
  const completed={type:'response.completed',response:{status:'completed',usage:{input_tokens:91,output_tokens:47},
    output:[{type:'message',content:[{type:'output_text',text}]}]}};
  const success=()=>sse(delta(text.slice(0,4)),delta(text.slice(4)),{type:'response.output_text.done',text},completed);
  const output=(text:string)=>sse({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
  const waiting=()=>new Promise<Response>(()=>{});
  type Options=NonNullable<Parameters<typeof planDirectorForV2>[4]>;
  const logs:DirectorLogEntry[]=[],log=(entry:DirectorLogEntry)=>logs.push(entry);
  const launch=(fetch:typeof globalThis.fetch,options:Options={},abort=signal)=>planDirectorForV2(doc,view,author,abort,{
    loadUnitSheets,credential:()=>key,astra:async()=>config,log,fetch,...options,
  });
  for(const primary of [waiting,()=>new Response(null,{status:500}),()=>output('{'),()=>output('{}'),
    ()=>sse({candidates:[{content:candidate.content}]})]){
    const calls:Array<{url:string;init?:RequestInit}>=[];
    const result=await launch(async(url,init)=>{
      calls.push({url:String(url),init});
      return calls.length===1?primary():success();
    },{timeoutMs:20});
    assert.equal(calls.length,2);
    const backup=calls[1];
    assert.equal(backup.url,'https://astra.invalid/v1/responses');
    assert.equal(backup.init?.method,'POST');
    assert.equal(backup.init.redirect,'error');
    assert.notEqual(calls[0].init?.signal,backup.init.signal);
    const headers=new Headers(backup.init.headers);
    assert(headers.get('authorization')===`Bearer ${config.key}`);
    assert(!headers.has('x-goog-api-key'));
    assert.equal(headers.get('accept'),'text/event-stream');
    const bodyB=JSON.parse(String(backup.init.body));
    assert.deepEqual(bodyB,{model:config.model,instructions:body.systemInstruction.parts[0].text,stream:true,store:false,
      input:[{role:'user',content:[{type:'input_text',text:parts[0].text},
        {type:'input_image',image_url:`data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`}]}],
      text:{format:{type:'json_object'}}});
    assert.deepEqual([result.status,result.requested],['ready',true]);
    assert.deepEqual(result.usage,{inputTokens:91,outputTokens:47});
    assert.equal(logs.length,1);
    const record=logs.pop()!;
    assert.deepEqual([record.provider,record.fallbackTriggered,record.httpStatus,record.status,record.unitsCount,
      record.inputTokens,record.outputTokens],['astra',true,200,'ready',1,91,47]);
    assert(record.sheetMs>=0&&record.primaryMs>=0&&record.standbyMs!>=0);
    assert(![key,config.key,text,parts[0].text].some(value=>JSON.stringify(record).includes(value)));
  }
  for(const bad of [{key:''},{model:config.key},{key:config.key+'\ninvalid'},...['','not a url','http://astra.invalid/v1',
    'https://user@astra.invalid/v1','https://astra.invalid/v1?','https://astra.invalid/v1#','https://astra.invalid/v2',
    'https://astra.invalid/o/../v1'].map(base=>({base}))]){
    let calls=0;
    const result=await launch(async()=>{
      calls++;
      return output('{}');
    },{astra:()=>({...config,...bad})});
    assert.equal(calls,1);
    assert.deepEqual([result.status,result.detail],['unavailable','invalid_units']);
    assert.equal(logs.pop()?.fallbackTriggered,false);
  }
  const failed=async(backup:()=>Response|Promise<Response>,detail='http')=>{
    let calls=0;
    const result=await launch(async()=>++calls===1?new Response(null,{status:503}):backup(),{standbyTimeoutMs:30});
    assert.equal(calls,2);
    assert.deepEqual([result.status,result.detail],['unavailable',detail]);
    assert.equal(result.requested,true);
    const record=logs.pop()!;
    assert.equal(record.provider,'astra');
    assert.equal(record.detail,detail);
    assert(!JSON.stringify([result,record]).includes(config.key));
  };
  for(const type of ['error','response.failed','response.incomplete','response.cancelled','response.refusal.delta',
    'response.function_call_arguments.delta'])await failed(()=>sse(delta(text),{type},completed));
  await failed(()=>sse({type:'response.output_item.added',item:{type:'function_call'}},delta(text),completed));
  await failed(()=>sse(delta(text),{type:'response.output_text.done',text:'wrong'},completed));
  await failed(()=>sse(delta(text)));
  await failed(()=>sse(delta(config.key.slice(0,9)),delta(config.key.slice(9)),completed));
  await failed(()=>sse(delta('x'.repeat(1_000_001)),completed));
  await failed(()=>sse(delta('{}'),{type:'response.completed',response:{status:'completed'}}),'invalid_units');
  await failed(waiting,'timeout');
  assert.equal(logs.length,0);
  console.log('PASS Astra Responses SSE standby, token accounting, config guards, malformed streams and safe diagnostics');

  let standbyReads=0;
  const astra=()=>{standbyReads++;return config;};
  const sheet=await launch(waiting,{astra,sheetTimeoutMs:10,loadUnitSheets:()=>new Promise(()=>{})});
  assert.deepEqual([sheet.requested,sheet.detail],[false,'timeout']);
  assert.equal(logs.pop()?.provider,'none');
  const independent=await launch(async()=>sse(envelope),{astra,sheetTimeoutMs:500,timeoutMs:10,loadUnitSheets:async()=>{
    await new Promise(resolve=>setTimeout(resolve,25));
    return [jpeg];
  }});
  assert.equal(independent.status,'ready');
  assert.equal(logs.pop()?.provider,'gemini');
  const outer=new AbortController();
  let cancelled=false;
  const stream=new ReadableStream({cancel(){cancelled=true;}});
  await assert.rejects(launch(async()=>{
    setTimeout(()=>outer.abort(reason),5);
    return new Response(stream);
  },{astra},outer.signal),error=>error===reason);
  assert(cancelled&&!stream.locked);
  assert.equal(standbyReads,0);
  const duringLookup=new AbortController();
  await assert.rejects(launch(async()=>new Response(null,{status:500}),{astra:()=>{
    duringLookup.abort(reason);
    return new Promise(()=>{});
  }},duringLookup.signal),error=>error===reason);
  assert.equal(logs.length,0);
  console.log('PASS isolated sheet, primary and standby deadlines, cancellation propagation and reader cleanup');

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
    const fallback=await planDirectorForV2(doc,view,{...author,origin},signal,{...offline,loadUnitSheets,credential:()=>'',
      fetch:async()=>{fetchCalls++;throw Error('unexpected Gemini request');}});
    assert.deepEqual([fetchCalls,local.length],[0,1]);
    assert.deepEqual([local[0].path,local[0].method,local[0].provider,local[0].identity],
      ['/llm/responses','POST',author.provider,true]);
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
{
  function solve(seconds:number,ids:string[][],labels:number[]=[],technique='freeze_overlay'){
    const {doc,view,blueprint,units}=fixture([technique],seconds);
    blueprint[0].v2.visual_emphasis.detail='定格两步';
    units[0].lines[0].labels=labels.map(String);
    const beats=ids.map((frame_ids,i)=>({beat_id:`b${i+1}`,frame_ids,grammar:'spotlight_zoom',
      focus_roi:{x:0,y:0,w:.5,h:.5},spotlight_mode:'card'}));
    const label_triggers=labels.map((b,label_index)=>({label_index,beat_id:`b${b}`,trigger_span:'warna'}));
    const plan=solveDirectorPlan(doc,view,proposal([{unit_id:'U0',beats,label_triggers}]));
    verifySharedDirectorPlan(plan,doc,view);
    return plan.units[0];
  }
  const repeat=solve(4,[['F001','F002'],['F001']],[2]);
  assert.deepEqual(repeat.beats[1].frame_ids,['F001']);
  assert.deepEqual(repeat.cue_labels.map(l=>[l.start_frame,l.end_frame]),[[60,120]]);
  const long=solve(18,[['F001'],['F002','F003'],['F004']],[3]);
  assert.deepEqual(long.beats.map(b=>b.frame_ids[0]),['F001','F001','F002','F003','F004','F004']);
  const same=solve(8,[['F001']],[1]).cue_labels[0];
  assert(same.start_frame<120&&same.end_frame>120&&same.end_frame-same.start_frame===60);
  const changed=solve(8,[['F001','F002']],[1]).cue_labels[0];
  assert.deepEqual([changed.start_frame,changed.end_frame],[60,120]);
  const split=solve(4,[['F001'],['F002']],[],'split_compare');
  assert(!split.beats[0].frame_ids.includes('F002'));
  const reserved=solve(12,[[],['F002']]);
  assert(!reserved.beats[1].frame_ids.includes('F002'));
  const tight=solve(4,[['F001'],['F002'],['F003']],[2,2]);
  assert(tight.cue_labels.every(l=>l.beat_id==='b2'&&l.end_frame<=80&&l.end_frame-l.start_frame>=12));
  assert(tight.cue_labels[1].start_frame>=tight.cue_labels[0].end_frame+2);
  const steps=solve(4,[['F001'],['F001']],[],'action_steps');
  assert.equal(new Set(steps.beats.flatMap(b=>b.frame_ids)).size,2);
  assert(steps.beats.some(b=>b.grammar==='still_push'&&!b.focus_roi&&!b.spotlight_mode));
  console.log('PASS explicit frame reuse, reserved frames, split beats, cue limits and static action diversity');
}
