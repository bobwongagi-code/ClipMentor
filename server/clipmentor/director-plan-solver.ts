import {reviewWords} from '../../shared/voice-word-timing';
import type {ProjectDoc} from '../../src/editor/types';
import {digestValue} from '../agent-runs/store-values';
import type {currentExecutionView} from './execution-view';
import {emphasis} from './production-teaching-checks';
import {teachingMotionPlan} from './v2-teaching-motion';
import {DIRECTOR_PLAN_VERSION,MAX_STATIC_BEAT_SECONDS,TAIL_STATIC_BEAT_SECONDS,MIN_FOCUS_ROI_AREA,
  type DirectorBeat,type DirectorPlan,type DirectorPlanSummary,type DirectorUnitPlan,type WindowFrameRef,
  type TextAvoidZone,type NormalizedBox,type TimingBasis} from './director-plan-types';

type View=Awaited<ReturnType<typeof currentExecutionView>>;
type Unit=View['packet']['units'][number];
type Voice=Extract<View['audio'][number],{status:'reusable'}>;
type V2={stateAnchors?:WindowFrameRef[];frame_id?:string;visual_emphasis:{detail:string};windowFrames?:WindowFrameRef[];teachingFrames?:WindowFrameRef[];
  visible_action?:string;stage?:string;design_why_zh?:string;mainline_role?:string};
type Row=Record<string,unknown>;
export type DirectorProposal={status:'ready';units:Row[]}|{status:'unavailable';reason:'planner_unavailable'};
const rows=(value:unknown):Row[]=>Array.isArray(value)?value.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)):[];
const v2For=(doc:ProjectDoc,id:string)=>(doc.clipMentorAnalysis!.blueprint.find(b=>b.unit_id===id) as {v2?:V2})?.v2;
const zones:TextAvoidZone[]=['top','upper_mid','center','lower_mid','bottom'];
const bases:TimingBasis[]=['word_anchor','clause_ratio','uniform_fallback'];
const mismatch=():never=>{throw Error('director_plan_shared_digest_mismatch');};

export function bodyBlueprintDigest(doc:ProjectDoc,packet:View['packet']){
  const {asset_id,sourceContentHash,fps,duration_seconds}=doc.clipMentorAnalysis!.source;
  const {blueprintMode,protocolHash}=doc.clipMentorAnalysis!;
  return digestValue({...(blueprintMode==='v3'?{blueprintMode,protocolHash}:{}),source:{asset_id,sourceContentHash,fps,duration_seconds},units:packet.units.map(unit=>{
    const {frame_id,visual_emphasis,teachingFrames,windowFrames,stateAnchors}=v2For(doc,unit.unit_id)??{};
    const {original_source_ranges,line_source_ranges}=unit.picture_plan??{};
    return {unit_id:unit.unit_id,lines:unit.lines.map(({line_id,narration_ms,labels})=>({line_id,narration_ms,labels})),
      original_source_ranges,line_source_ranges,emphasis:emphasis(unit),frame_id,visual_emphasis,teachingFrames,windowFrames,...(stateAnchors?{stateAnchors}:{})};
  })});
}
export function bodyAudioDigest(packet:View['packet'],audio:View['audio']){
  return digestValue(packet.units.flatMap(u=>u.lines.map(({line_id})=>{
    const matches=audio.filter(a=>a.line_id===line_id),a=matches[0];
    if(matches.length!==1||a.status!=='reusable')return mismatch();
    return {line_id,assetId:a.assetId,audio_sha256:a.audio_sha256,durationSeconds:a.durationSeconds};
  })));
}

/** Both the proposed instant and the physical frame we actually extract must be in the approved window. */
export function directorFrames(doc:ProjectDoc,unit:Unit){
  const fps=doc.timelines.find(t=>t.id===doc.activeTimelineId)!.fps;
  const v2=v2For(doc,unit.unit_id),line=unit.lines[0];
  const range=unit.picture_plan?.line_source_ranges.find(r=>r.line_id===line.line_id)?.source_range_seconds;
  if(!range||!v2||!emphasis(unit))throw Error('director_plan_unbound:'+unit.unit_id);
  const [lo,hi]=range,teaching=v2.teachingFrames??[],saved=v2.windowFrames;
  const evidence=doc.clipMentorAnalysis!.evidence.find(e=>e.evidence_id===unit.unit_id+'-frame')?.time_seconds;
  const main=v2.frame_id??[...teaching,...(saved??[])].find(f=>f.seconds===evidence)?.id??unit.unit_id+'-frame';
  const key=saved?.find(f=>f.id===main)??teaching.find(f=>f.id===main)??{id:main,seconds:evidence!};
  if(evidence!==undefined&&Math.round(key.seconds*fps)!==Math.round(evidence*fps))throw Error('director_plan_primary_conflict');
  const pool:WindowFrameRef[]=[];
  function add({id,seconds}:WindowFrameRef){
    const q=Math.round(seconds*fps)/fps;
    if(typeof id==='string'&&id&&Number.isFinite(seconds)&&seconds>=lo&&seconds<hi&&q>=lo&&q<hi&&!pool.some(f=>f.id===id||f.seconds===q))pool.push({id,seconds:q});
  }
  add(key);
  if(!pool.length)throw Error('director_plan_primary_outside_window:'+unit.unit_id);
  (saved??teaching).forEach(add);
  if(!saved){
    const first=Math.ceil(lo*fps),last=Math.ceil(hi*fps)-1;
    for(let i=0;i<6;i++)add({id:`${unit.unit_id}-sample-${i}`,seconds:Math.round(first+(last-first)*i/5)/fps});
  }
  pool.sort((a,b)=>a.seconds-b.seconds);
  const priority=[...new Set([main,...teaching.map(f=>f.id),...pool.map(f=>f.id)])].filter(id=>pool.some(f=>f.id===id));
  return {fps,v2,range,main,pool,priority};
}

function validBox(value:unknown):value is NormalizedBox{
  if(!value||typeof value!=='object')return false;
  const {x,y,w,h}=value as NormalizedBox;
  return [x,y,w,h].every(Number.isFinite)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=1&&y+h<=1&&w*h>=MIN_FOCUS_ROI_AREA;
}
function trigger(voice:Voice,span:unknown,n:number,fallback:number):{frame:number;timing_basis:TimingBasis;trigger_span:string}{
  const text=voice.text.normalize('NFC'),phrase=typeof span==='string'?span.trim().normalize('NFC'):'';
  const at=text.toLowerCase().indexOf(phrase.toLowerCase());
  if(!phrase||at<0)return {frame:fallback,timing_basis:'uniform_fallback',trigger_span:''};
  const trigger_span=text.slice(at,at+phrase.length),tokens=reviewWords(trigger_span);
  const words=voice.speech_anchors?.status==='ready'?voice.speech_anchors.words:[];
  const sequence=words.map(w=>reviewWords(w.text)[0]);
  const hits=words.filter((_,i)=>tokens.length&&tokens.every((token,j)=>sequence[i+j]===token));
  if(hits.length===1&&hits[0].start_frame>=0&&hits[0].start_frame<n)
    return {frame:hits[0].start_frame,timing_basis:'word_anchor',trigger_span};
  return {frame:Math.min(n-1,Math.round(n*at/text.length)),timing_basis:'clause_ratio',trigger_span};
}
function laneFor(zones:TextAvoidZone[]){
  return zones.includes('lower_mid') && !zones.includes('bottom') ? 35 : 16;
}
type BeatFamily={start:number;end:number};
// A split at the start of a family can show both states. Look for the actual change inside it.
function laterState(beats:DirectorBeat[],family:BeatFamily,start:number,end:number,min:number,reserve:number){
  const previous=beats.find(b=>b.end_frame===family.start)?.frame_ids;
  for(const [i,beat] of beats.entries()){
    if(beat.start_frame<=family.start||beat.start_frame>=end||beat.frame_ids.length!==1)continue;
    const id=beat.frame_ids[0],prior=beats[i-1].frame_ids;
    if((previous?.length===1&&previous[0]===id)||(prior.length===1&&prior[0]===id))continue;
    const lo=Math.max(start,beat.start_frame);
    const hi=Math.min(beat.end_frame,end-reserve);
    if(hi-lo>=min)return {lo,hi};
  }
}
function cueLabels(labels:string[],requests:Row[],voice:Voice,beats:DirectorBeat[],fps:number,lane_y:number,
  families:Map<string,BeatFamily>,singleTrack:boolean){
  const min=Math.max(1,Math.round(fps*.4)),n=beats.at(-1)!.end_frame,count=labels.length;
  const moving=beats[0].motion_source_range?beats[0].end_frame:0;
  const cover=Math.min(moving,Math.max(min,Math.round(moving/2)));
  const required=Math.max(cover,min)+(count-1)*min;
  if(required>n)throw Error('director_plan_label_capacity');
  const gap=n>=required+2*(count-1)?2:0,target=Math.round(2*fps);
  const slots=labels.map((text,label_index)=>{
    const req=requests.find(r=>r.label_index===label_index);
    const family=typeof req?.beat_id==='string'?families.get(req.beat_id):undefined;
    return {text,label_index,family,t:trigger(voice,req?.trigger_span,n,Math.round(n*label_index/count))};
  });
  function place(forceFirstCover:boolean){
    let earliest=0;
    return slots.map(({text,label_index,family,t})=>{
      const motion=label_index===0&&moving>0;
      const latest=n-(count-label_index-1)*(min+gap);
      let lo=earliest,hi=latest,length=Math.min(hi-lo,motion&&forceFirstCover?Math.max(target,cover):target);
      // Reserve room for all remaining cues in the requested source beat, including its cuts.
      if(family&&!motion){
        const start=Math.max(lo,family.start);
        let remaining=1;
        while(slots[label_index+remaining]?.family===family)remaining++;
        const after=count-label_index-remaining;
        const end=Math.min(family.end,n-after*(min+gap));
        const state=singleTrack&&label_index>=1?laterState(beats,family,start,end,min,(remaining-1)*(min+gap)):undefined;
        const share=Math.floor((end-start+gap)/remaining)-gap;
        if(state){
          lo=state.lo;
          hi=state.hi;
          length=Math.min(target,hi-lo);
        }else if(share>=min){
          lo=start;
          length=Math.min(target,share);
          hi=end-(remaining-1)*(length+gap);
        }
        else if(Math.min(hi,end)-start>=min){
          lo=start;
          hi=Math.min(hi,end);
          length=min;
        }
      }
      let start_frame=Math.max(lo,Math.min(t.frame,hi-length,motion?moving-(forceFirstCover?cover:min):n));
      const index=beats.findIndex(b=>b.end_frame>start_frame),beat=beats[index];
      let spanEnd=beat.end_frame;
      for(let j=index+1;j<beats.length;j++){
        const ids=beats[j].frame_ids;
        if(ids.length!==beat.frame_ids.length||ids.some((id,k)=>id!==beat.frame_ids[k]))break;
        spanEnd=beats[j].end_frame;
      }
      const lower=Math.max(lo,beat.start_frame),upper=Math.min(hi,spanEnd);
      if(upper-lower>=min){
        length=Math.min(length,upper-lower);
        start_frame=Math.min(start_frame,upper-length);
      }
      const end_frame=start_frame+length;
      earliest=end_frame+gap;
      return {label_index,text,beat_id:beat.beat_id,trigger_span:t.trigger_span,timing_basis:t.timing_basis,
        start_frame,end_frame,lane_y,offset_frames_from_beat:start_frame-beat.start_frame};
    });
  }
  // Later cues can satisfy the motion coverage floor without stretching the first cue.
  if(moving>0&&cover>target&&count>1){
    const attempt=place(false);
    const covered=attempt.reduce((sum,l)=>sum+Math.max(0,Math.min(l.end_frame,moving)-l.start_frame),0);
    if(covered>=cover)return attempt;
  }
  return place(true);
}
function clock(doc:ProjectDoc,view:View,unit:Unit){
  const voice=view.audio.find(a=>a.line_id===unit.lines[0].line_id);
  if(voice?.status!=='reusable')return mismatch();
  const n=doc.assets.find(a=>a.id===voice.assetId)?.durationInFrames;
  if(!n||!Number.isSafeInteger(n)||n<1)throw Error('director_plan_voice_missing');
  return {voice:{...voice,text:unit.lines[0].narration_ms},n,...directorFrames(doc,unit)};
}
function ensurePrimaryFrame(beats:DirectorBeat[],main:string){
  const bound=beats.filter(b=>b.frame_ids.includes(main));
  if(bound.some(b=>b.role==='primary'))return;
  if(bound.length){
    bound[0].role='primary';
    return;
  }
  const stills=beats.filter(b=>b.grammar!=='motion_to_freeze');
  const primary=stills.filter(b=>b.role==='primary');
  const duration=(beat:DirectorBeat)=>beat.end_frame-beat.start_frame;
  const target=(primary.length?primary:stills).reduce((a,b)=>duration(a)>duration(b)?a:b);
  target.role='primary';
  replaceFrame(target,main);
}
function replaceFrame(target:DirectorBeat,id:string){
  target.frame_ids[0]=id;
  if(target.grammar==='spotlight_zoom'){
    target.grammar='still_push';
    delete target.focus_roi;
    delete target.spotlight_mode;
  }
}
function solveUnit(doc:ProjectDoc,view:View,unit:Unit,proposal:Row|undefined,allowMotion:boolean):DirectorUnitPlan{
  const {voice,n,fps,v2,range,main,pool,priority}=clock(doc,view,unit);
  const singleTrack=doc.clipMentorAnalysis?.blueprintMode==='v3';
  const primary_technique=emphasis(unit)!,split=primary_technique==='split_compare';
  const motion=teachingMotionPlan({visual_emphasis:{technique:primary_technique,detail:v2.visual_emphasis.detail},
    replay_window:range},v2.teachingFrames??pool);
  const min=Math.max(1,Math.round(fps*.4)),cap=Math.round(MAX_STATIC_BEAT_SECONDS*fps),tail=Math.round(TAIL_STATIC_BEAT_SECONDS*fps);
  const beats:DirectorBeat[]=[];
  let moving=0;
  if(allowMotion&&motion?.from!==undefined&&motion.to!==undefined&&unit.lines[0].labels.length){
    const from=Math.ceil(motion.from*fps),length=Math.min(n,Math.floor(motion.to*fps)-from,Math.floor(fps*6));
    if(length>=min){
      moving=length;
      beats.push({beat_id:'motion',role:'primary',grammar:'motion_to_freeze',trigger_span:'',timing_basis:'uniform_fallback',
        start_frame:0,end_frame:moving,frame_ids:[main],motion_source_range:[from/fps,(from+moving)/fps]});
    }
  }
  const steps=primary_technique==='action_steps'&&!moving;
  if((steps||split)&&(pool.length<2||n<(steps?2:1)*min))throw Error('production_assembly_stills_missing:'+unit.unit_id);
  const raw=rows(proposal?.beats).slice(0,Math.max(1,Math.floor((n-moving)/min)));
  const count=Math.max(steps?2:1,raw.length),starts=[moving];
  const cues=Array.from({length:count},(_,i)=>trigger(voice,raw[i]?.trigger_span,n,moving+Math.round((n-moving)*i/count)));
  for(let i=1;i<count;i++)starts.push(Math.min(n-(count-i)*min,Math.max(starts[i-1]+min,cues[i].frame)));
  // Honor explicit in-window choices, then fall back to reviewed teaching frames.
  const chronological=!proposal&&primary_technique==='action_steps';
  const candidates=chronological?pool.map(f=>f.id):priority;
  const approved=candidates.filter(id=>id===main||v2.teachingFrames?.some(f=>f.id===id));
  const fallback=[...new Set([...approved,...candidates])];
  const choices=raw.map(row=>Array.isArray(row.frame_ids)?row.frame_ids.filter((f):f is string=>priority.includes(f)):[]);
  const lastRequest=new Map<string,number>();
  choices.forEach((ids,i)=>ids.forEach(id=>lastRequest.set(id,i)));
  const families=new Map<string,BeatFamily>(),used=new Set<string>();
  let last:string[]=[];
  function choose(wanted:string[],i:number,exclude?:string){
    const explicit=wanted.filter(id=>id!==exclude);
    const pick=(ids:string[])=>ids.find(id=>!used.has(id)&&!last.includes(id))??ids.find(id=>!last.includes(id))??ids[0];
    if(explicit.length)return pick(explicit);
    const available=fallback.filter(id=>id!==exclude);
    return pick(available.filter(id=>(lastRequest.get(id)??-1)<=i))??pick(available);
  }
  for(let i=0;i<count&&moving<n;i++){
    const start=starts[i],end=starts[i+1]??n,span=end-start;
    const cuts=1+Math.max(0,Math.ceil((span-(end===n?tail:cap))/cap));
    const boundary=(k:number)=>k===cuts?end:start+Math.min(cap*k,Math.round(span*k/cuts));
    const row:Row=raw[i]??{},cue=cues[i];
    let wanted=choices[i]??[];
    // Compare once against the preceding family, before sub-beats mutate last.
    if(singleTrack&&cuts>1&&wanted.length>1&&last.includes(wanted[0])){
      const fresh=wanted.filter(id=>!last.includes(id));
      if(fresh.length)wanted=fresh;
    }
    const originBeatId=typeof row.beat_id==='string'&&/^[\w-]{1,50}$/.test(row.beat_id)?row.beat_id:'';
    if(originBeatId&&!families.has(originBeatId))families.set(originBeatId,{start,end});
    for(let k=0;k<cuts;k++){
      const first=i===0&&k===0,start_frame=boundary(k),end_frame=boundary(k+1);
      // Reserve the final slot if a narrow action sequence would otherwise omit a late main frame.
      const reserveMain=chronological&&!moving&&end_frame===n&&!used.has(main);
      const preferred=cuts>1&&wanted.length?[wanted[Math.min(k,wanted.length-1)]]:wanted;
      const ids=[choose(reserveMain?[main]:preferred,i)];
      if(first&&split)ids.push(choose(wanted,i,ids[0]));
      ids.forEach(f=>used.add(f));
      last=ids;
      let beat_id=k?'':originBeatId;
      while(!beat_id||beats.some(b=>b.beat_id===beat_id))beat_id=`${beat_id}_b${beats.length}`;
      const zoom=!k&&(!wanted.length||wanted.includes(ids[0]))&&row.grammar==='spotlight_zoom'&&validBox(row.focus_roi);
      const beat:DirectorBeat={beat_id,role:row.role==='secondary'?'secondary':'primary',
        grammar:ids.length===2?'progressive_split':zoom?'spotlight_zoom':'still_push',
        start_frame,end_frame,frame_ids:ids,timing_basis:k?'uniform_fallback':cue.timing_basis,trigger_span:k?'':cue.trigger_span};
      if(beat.grammar==='spotlight_zoom'&&validBox(row.focus_roi)){
        const {x,y,w,h}=row.focus_roi;
        beat.focus_roi={x,y,w,h};
        if(row.spotlight_mode==='push'||row.spotlight_mode==='card')beat.spotlight_mode=row.spotlight_mode;
      }
      if(ids.length===2&&typeof row.split_reveal_frame==='number'&&Number.isInteger(row.split_reveal_frame)
        &&row.split_reveal_frame>=start_frame&&row.split_reveal_frame<=end_frame-min)beat.split_reveal_frame=row.split_reveal_frame;
      beats.push(beat);
    }
  }
  ensurePrimaryFrame(beats,main);
  if(steps){
    const visible=beats.filter(b=>b.end_frame-b.start_frame>=min);
    if(new Set(visible.flatMap(b=>b.frame_ids)).size<2){
      const target=visible.findLast(b=>b.role!=='primary')??visible.at(-1)!;
      replaceFrame(target,priority.find(id=>id!==target.frame_ids[0])!);
    }
  }
  // Only approved primary treatment may dominate. Drop conflicting secondary intent locally.
  const primaryFrames=beats.reduce((sum,b)=>sum+(b.role==='primary'?b.end_frame-b.start_frame:0),0);
  if(primaryFrames*2<=n){
    for(const beat of beats)if(beat.role==='secondary'){
      beat.role='primary';
    }
  }
  const source_text_zones=zones.filter(z=>Array.isArray(proposal?.source_text_zones)&&proposal.source_text_zones.includes(z));
  const lane=laneFor(source_text_zones);
  const cue_labels=cueLabels(unit.lines[0].labels,rows(proposal?.label_triggers),voice,beats,fps,lane,families,singleTrack);
  const longest=Math.max(0,...beats.filter(b=>!b.motion_source_range).map(b=>b.end_frame-b.start_frame));
  return {unit_id:unit.unit_id,primary_technique,beats,cue_labels,source_text_zones,max_static_seconds:longest/fps,
    static_frame_warn:pool.length<2&&beats.filter(b=>!b.motion_source_range).length>1,degraded:!proposal,...(!proposal?{degraded_reason:'planner_unavailable'}:{})};
}

export function summarizeDirectorPlan(units:DirectorUnitPlan[],degraded:boolean,reason?:string):DirectorPlanSummary{
  const labels=units.flatMap(u=>u.cue_labels),exact=labels.filter(l=>l.timing_basis==='word_anchor').length;
  const ratio=labels.filter(l=>l.timing_basis==='clause_ratio').length;
  return {degraded,degraded_reason:reason??null,max_static_seconds:Math.max(0,...units.map(u=>u.max_static_seconds)),
    static_safe:units.every(u=>!u.static_frame_warn&&u.max_static_seconds<=TAIL_STATIC_BEAT_SECONDS),
    label_alignment_pct:labels.length?Math.round(100*exact/labels.length):100,
    label_alignment_note:labels.length?`${exact} 条词锚点，${ratio} 条按句估算，${labels.length-exact-ratio} 条均分`:'无短标'};
}
export function solveDirectorPlan(doc:ProjectDoc,view:View,proposal:DirectorProposal,generated_at=new Date().toISOString()):DirectorPlan{
  let dynamic=0;
  const units=view.packet.units.filter(u=>u.lines.length===1).map(unit=>{
    const row=proposal.status==='ready'?proposal.units.find(r=>r.unit_id===unit.unit_id):undefined;
    const plan=solveUnit(doc,view,unit,row,dynamic<2);
    if(plan.beats[0].motion_source_range)dynamic++;
    return plan;
  });
  const degraded=units.some(u=>u.degraded)||units.length!==view.packet.units.length;
  const degraded_reason=degraded?'planner_unavailable':undefined;
  return {version:DIRECTOR_PLAN_VERSION,generated_at,body_blueprint_digest:bodyBlueprintDigest(doc,view.packet),
    body_audio_digest:bodyAudioDigest(view.packet,view.audio),units,degraded,degraded_reason,
    summary:summarizeDirectorPlan(units,degraded,degraded_reason)};
}

/** Recheck persisted plans before reuse. A valid input digest alone does not authenticate beat contents. */
export function verifySharedDirectorPlan(value:unknown,doc:ProjectDoc,view:View):asserts value is DirectorPlan{
  const plan=value as DirectorPlan;
  try{
    const body=view.packet.units.filter(u=>u.lines.length===1);
    if(plan.version!==DIRECTOR_PLAN_VERSION||typeof plan.generated_at!=='string'||!Number.isFinite(Date.parse(plan.generated_at))
      ||typeof plan.degraded!=='boolean'||!Array.isArray(plan.units)||plan.units.length!==body.length
      ||plan.body_blueprint_digest!==bodyBlueprintDigest(doc,view.packet)||plan.body_audio_digest!==bodyAudioDigest(view.packet,view.audio)
      ||digestValue(plan.summary)!==digestValue(summarizeDirectorPlan(plan.units,plan.degraded,plan.degraded_reason)))mismatch();
    if(plan.degraded!==(body.length!==view.packet.units.length||plan.units.some(u=>u.degraded))
      ||plan.degraded_reason!==(plan.degraded?'planner_unavailable':undefined))mismatch();
    let dynamic=0;
    for(const [index,u] of plan.units.entries()){
      const unit=body[index],{n,fps,main,priority,range,v2,pool}=clock(doc,view,unit);
      const line=unit.lines[0],min=Math.max(1,Math.round(fps*.4)),technique=emphasis(unit)!;
      const beats=u.beats,labels=u.cue_labels;
      if(u.unit_id!==unit.unit_id||u.primary_technique!==technique||typeof u.degraded!=='boolean'
        ||u.degraded_reason!==(u.degraded?'planner_unavailable':undefined)
        ||!Array.isArray(u.source_text_zones)||!u.source_text_zones.every(z=>zones.includes(z))
        ||!Array.isArray(beats)||!beats.some(b=>b.role==='primary'&&b.frame_ids.includes(main))
        ||!Array.isArray(labels)||labels.length!==line.labels.length||beats.at(-1)?.end_frame!==n)mismatch();
      const ids=new Set<string>();
      const lane=laneFor(u.source_text_zones);
      let moving=0,longest=0,primary=0;
      for(const [i,b] of beats.entries()){
        const length=b.end_frame-b.start_frame;
        if(!b.beat_id||typeof b.beat_id!=='string'||ids.has(b.beat_id)||!['primary','secondary'].includes(b.role)
          ||!['motion_to_freeze','progressive_split','still_push','spotlight_zoom'].includes(b.grammar)
          ||!bases.includes(b.timing_basis)||typeof b.trigger_span!=='string'||!line.narration_ms.normalize('NFC').includes(b.trigger_span)
          ||b.start_frame!==(beats[i-1]?.end_frame??0)||!Number.isSafeInteger(b.end_frame)||length<1
          ||!Array.isArray(b.frame_ids)||!b.frame_ids.length||!b.frame_ids.every(id=>priority.includes(id))
          ||b.focus_roi!==undefined&&!validBox(b.focus_roi)||b.spotlight_mode!==undefined&&!['card','push'].includes(b.spotlight_mode))mismatch();
        ids.add(b.beat_id);
        if(b.role==='primary')primary+=length;
        if((b.grammar==='motion_to_freeze')!==(b.motion_source_range!==undefined)
          ||b.focus_roi!==undefined&&b.grammar!=='spotlight_zoom'||b.spotlight_mode!==undefined&&!b.focus_roi)mismatch();
        const split=technique==='split_compare'&&i===0;
        if(split!==(b.grammar==='progressive_split')||split&&(length<min||new Set(b.frame_ids).size!==2)||b.frame_ids.length!==(split?2:1)
          ||b.split_reveal_frame!==undefined&&(!split||!Number.isInteger(b.split_reveal_frame)||b.split_reveal_frame<0||b.split_reveal_frame>length-min))mismatch();
        if(b.motion_source_range!==undefined){
          const motion=teachingMotionPlan({visual_emphasis:{technique,detail:v2.visual_emphasis.detail},replay_window:range},v2.teachingFrames??pool);
          const [from,to]=b.motion_source_range;
          if(!Array.isArray(b.motion_source_range)||b.motion_source_range.length!==2||i||++dynamic>2
            ||!motion||motion.error||length<min||length>6*fps||from!==Math.round(from*fps)/fps||to!==Math.round(to*fps)/fps
            ||!Number.isFinite(from)||!Number.isFinite(to)||from<motion.from!||to>motion.to!||Math.round((to-from)*fps)!==length)mismatch();
          moving=length;
        }else{
          if(length>Math.round((i===beats.length-1?TAIL_STATIC_BEAT_SECONDS:MAX_STATIC_BEAT_SECONDS)*fps))mismatch();
          longest=Math.max(longest,length);
        }
      }
      if(primary*2<=n||longest/fps!==u.max_static_seconds||u.static_frame_warn!==(pool.length<2&&beats.length-Number(!!moving)>1)
        ||technique==='action_steps'&&!moving&&new Set(beats.filter(b=>b.end_frame-b.start_frame>=min).flatMap(b=>b.frame_ids)).size<2)mismatch();
      let covered=0;
      for(const [i,l] of labels.entries()){
        const beat=beats.find(b=>b.beat_id===l.beat_id);
        if(!beat||l.start_frame<beat.start_frame||l.start_frame>=beat.end_frame
          ||l.text!==line.labels[i]||l.label_index!==i||!bases.includes(l.timing_basis)||l.lane_y!==lane
          ||l.offset_frames_from_beat!==l.start_frame-beat.start_frame||typeof l.trigger_span!=='string'||!line.narration_ms.normalize('NFC').includes(l.trigger_span)
          ||!Number.isInteger(l.start_frame)||!Number.isInteger(l.end_frame)||l.start_frame<(labels[i-1]?.end_frame??0)
          ||l.end_frame>n||l.end_frame-l.start_frame<min||l.end_frame-l.start_frame>Math.round(4*fps))mismatch();
        covered+=Math.max(0,Math.min(l.end_frame,moving)-l.start_frame);
      }
      if(covered<Math.min(moving,Math.max(min,Math.round(moving/2))))mismatch();
    }
  }catch{mismatch();}
}
