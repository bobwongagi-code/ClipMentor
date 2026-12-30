import {directorFrames,verifySharedDirectorPlan} from './director-plan-solver';
import type {DirectorPlan,DirectorUnitPlan} from './director-plan-types';
import {randomUUID} from 'node:crypto';
import {deliveryPictureRanges} from '../../src/clipmentor/delivery-bindings';
import {teachingLabelStyle} from './production-caption-cards';
import {measuredGain,type MeasureLevels} from './production-audio-loudness';
import {teachingMotionPlan} from './v2-teaching-motion';
import {emphasis,motionLabelCoverage} from './production-teaching-checks';
import type {AgentToolSchema} from '../../src/agent/tool-schema';
import type {MediaAsset, ProjectDoc, TimelineItem} from '../../src/editor/types';
import type {currentExecutionView} from './execution-view';

type View = Awaited<ReturnType<typeof currentExecutionView>>;
type Edit = {itemId:string; from:number; to:number; source?:[number,number]};

/** Reduce only well-formed sampling lists before the host validates the full invocation. */
export function normalizeFrameSamplingArgs(name:string, args:Record<string,unknown>):Record<string,unknown> {
  if(name!=='view_timeline_frames' && name!=='view_asset_frames')return args;
  if(!args || typeof args!=='object' || Array.isArray(args))return args;
  let result=args;
  for(const key of ['frames','seconds','sourceTimesMs']){
    if(!Object.hasOwn(args,key))continue;
    const values=args[key];
    if(!Array.isArray(values))return args;
    for(const value of values)if(!Number.isFinite(value))return args;
    if(values.length<=8)continue;
    const samples=Array.from({length:8},(_,i)=>values[Math.round(i*(values.length-1)/7)]);
    result={...result,[key]:[...new Set(samples)]};
  }
  return result;
}

/** Compute half-open frame spans once. A prepared follower owns only its ending. */
export async function assembleV2Timeline(before:ProjectDoc, view:View,
  saveFrame:(seconds:number)=>Promise<MediaAsset>, sharedEnd=0, measure?:MeasureLevels, directorPlan?:DirectorPlan) {
  if(directorPlan)verifySharedDirectorPlan(directorPlan,before,view);
  const doc=structuredClone(before);
  const t=doc.timelines.find(t=>t.id===doc.activeTimelineId)!;
  const {fps,width,height}=t;
  const frames=(seconds:number)=>Math.round(seconds*fps);
  const sections=view.packet.delivery_sections??[];
  const opening=sections.find(s=>s.kind==='performance_opening');
  const endings=sections.filter(s=>s.kind==='creator_invitation');
  if(!opening || endings.length!==1 || doc.clipMentorAnalysis?.import_origin!=='blueprint_v2')
    throw Error('production_assembly_sections_invalid');
  if(t.items.some(i=>i.startFrame+i.durationInFrames>sharedEnd))throw Error('production_assembly_target_not_empty');
  // Measure the exact frame cuts used below. A follower inherits all existing body gains.
  const assets=new Map(doc.assets.map(a=>[a.id,a.src]));
  const cuts=new Map<[number,number],{start:number; duration:number; volume:number}>();
  const voiceVolumes=new Map<string,number>();
  const ranges=sharedEnd?[]:view.packet.units.flatMap(u=>u.picture_plan?.original_source_ranges??[]);
  const voices=new Set(view.audio.flatMap(a=>a.status==='reusable' && (!sharedEnd || a.line_id===endings[0].line.line_id)
    ? [a.assetId] : []));
  await Promise.all([
    ...ranges.map(async range=>{
      const start=frames(range[0]),duration=frames(range[1])-start;
      const slice={start:start/fps,duration:duration/fps};
      const volume=await measuredGain(assets.get(view.source.asset_id),slice,measure);
      cuts.set(range,{start,duration,volume});
    }),
    ...Array.from(voices,async id=>{
      voiceVolumes.set(id,await measuredGain(assets.get(id),undefined,measure));
    }),
  ]);
  let cursor=sharedEnd;
  const editable:Edit[]=[];
  const placement:Record<string,{original:[number,number];explanation:[number,number]}>={};
  const tracks=['cm-labels','cm-title','cm-card','cm-shade','cm-compare','cm-source','cm-voice'];
  t.tracks??={};
  t.trackOrder??=Object.keys(t.tracks);
  for(const key of [...tracks].reverse()){
    if(t.tracks[key])continue;
    t.tracks[key]={kind:key==='cm-voice'?'audio':'video'};
    t.trackOrder.unshift(key);
  }
  const add=(kind:TimelineItem['kind'],name:string,track:string,startFrame:number,durationInFrames:number,
    extra:Partial<TimelineItem>)=>{
    if(!Number.isSafeInteger(startFrame)||startFrame<sharedEnd||!Number.isSafeInteger(durationInFrames)||durationInFrames<=0)
      throw Error('production_assembly_invalid_span:'+name);
    const id=randomUUID();
    t.items.push({id,name,kind,track,startFrame,durationInFrames,width,height,...extra});
    return id;
  };
  function media(id:string,track:string,start:number,n:number,extra:Partial<TimelineItem>={}){
    const a=doc.assets.find(asset=>asset.id===id);
    if(!a||!['audio','video','image'].includes(a.kind))throw Error('production_assembly_asset_missing:'+id);
    return add(a.kind as TimelineItem['kind'],a.name,track,start,n,{sourceAssetId:id,src:a.src,
      sourceContentHash:a.sourceContentHash,width:a.width,height:a.height,...extra});
  }
  function voice(id:string){
    const m=view.audio.find(x=>x.line_id===id);
    if(m?.status!=='reusable')throw Error('production_assembly_voice_missing:'+id);
    const n=doc.assets.find(a=>a.id===m.assetId&&a.kind==='audio')?.durationInFrames;
    if(!n||![frames(m.durationSeconds),Math.ceil(m.durationSeconds*fps)].includes(n))
      throw Error('production_assembly_voice_duration:'+id);
    media(m.assetId,'cm-voice',cursor,n,{volume:voiceVolumes.get(m.assetId)!,srcInFrame:0});
    return n;
  }
  function spotlightMagnification(roi:NonNullable<DirectorUnitPlan['beats'][number]['focus_roi']>){
    const area=roi.w*roi.h;
    return area<=.15?1.55:area<=.2?1.45:1.35;
  }
  function spotlightCrop(roi:NonNullable<DirectorUnitPlan['beats'][number]['focus_roi']>){
    return {
      left:roi.x,
      top:roi.y,
      right:Math.max(0,1-roi.x-roi.w),
      bottom:Math.max(0,1-roi.y-roi.h),
    };
  }
  function title(text:string,start:number,n:number,label=false){
    if(!text)return;
    const style=label?teachingLabelStyle(width/720):{
      fontSize:Math.round(39*width/720),fontWeight:700,color:'#FFFFFF',align:'center',
      paddingX:Math.round(48*width/720),backgroundOpacity:0,
      textShadow:'0 4px 18px rgba(0,0,0,0.78), 0 1px 4px rgba(0,0,0,0.9)',
    };
    const itemId=add('text',text,label?'cm-labels':'cm-title',start,n,{
      props:{text,...style},transform:{y:label?16:-24}});
    if(label)editable.push({itemId,from:start,to:start+n});
  }
  const cache=new Map<number,MediaAsset>();
  async function directed(unit:View['packet']['units'][number],plan:DirectorUnitPlan){
    const {pool}=directorFrames(doc,unit);
    for(const beat of plan.beats){
      const start=cursor+beat.start_frame,duration=beat.end_frame-beat.start_frame;
      if(beat.motion_source_range){
        media(view.source.asset_id,'cm-source',start,duration,{volume:0,srcInFrame:frames(beat.motion_source_range[0])});
        continue;
      }
      for(const [i,id] of beat.frame_ids.entries()){
        const seconds=pool.find(f=>f.id===id)!.seconds;
        const asset=cache.get(seconds)??await saveFrame(seconds);
        cache.set(seconds,asset);
        if(!doc.assets.some(a=>a.id===asset.id))doc.assets.push(asset);
        const split=beat.frame_ids.length===2;
        const roi=beat.focus_roi;
        if(beat.grammar==='spotlight_zoom'&&roi&&!split){
          const focalPointX=roi.x+roi.w/2;
          const focalPointY=roi.y+roi.h/2;
          const magnification=spotlightMagnification(roi);
          const mode=beat.spotlight_mode??(plan.primary_technique==='closeup_focus'?'push':'card');
          if(mode==='push'){
            media(asset.id,'cm-source',start,duration,{
              zoom:{shape:'ease-in',focalPointX,focalPointY,magnification},
            });
          }else{
            const maxFitScale=Math.min(.90/roi.w,.56/roi.h);
            if(maxFitScale<1.05){
              media(asset.id,'cm-source',start,duration,{
                zoom:{shape:'slow-push',magnification:1.06},
              });
              continue;
            }
            const scale=Math.min(magnification,maxFitScale);
            const loY=.06+(scale*roi.h)/2;
            const hiY=.62-(scale*roi.h)/2;
            const targetY=Math.max(loY,Math.min(hiY,.34));
            const tx=scale*(.5-focalPointX);
            const ty=(targetY-.5)+scale*(.5-focalPointY);
            media(asset.id,'cm-source',start,duration);
            add('solid','Spotlight shade','cm-shade',start,duration,{
              props:{color:'#000000'},
              transform:{opacity:.55},
            });
            media(asset.id,'cm-card',start,duration,{
              transform:{
                scale,
                x:100*tx,
                y:100*ty,
                borderRadius:16,
                crop:spotlightCrop(roi),
              },
            });
          }
        }else{
          media(asset.id,i?'cm-compare':'cm-source',start,duration,split
            ?{transform:{x:i?25:-25,scale:.49}}:{zoom:{shape:'slow-push',magnification:1.06}});
        }
      }
    }
    for(const label of plan.cue_labels){
      add('text',label.text,'cm-labels',cursor+label.start_frame,label.end_frame-label.start_frame,{
        props:{text:label.text,...teachingLabelStyle(width/720)},transform:{y:label.lane_y},
      });
    }
  }
  async function replay(unit:View['packet']['units'][number],range:[number,number],n:number){
    const start=frames(range[0]),stop=frames(range[1]);
    const technique=emphasis(unit);
    const registered=doc.clipMentorAnalysis!.blueprint.find(u=>u.unit_id===unit.unit_id);
    const v2=(registered as {v2?:{visual_emphasis:{detail:string};teachingFrames?:Array<{id:string;seconds:number}>}})?.v2;
    if(!technique||!v2)throw Error('production_assembly_missing_plan:'+unit.unit_id);
    const detail=v2.visual_emphasis.detail;
    const named=v2.teachingFrames??[];
    const motion=teachingMotionPlan({visual_emphasis:{technique,detail},replay_window:range},named);
    if(motion?.error)throw Error('production_assembly_motion:'+motion.error);
    const moving=motion?.from!==undefined && motion.to!==undefined ?
      Math.min(n,frames(motion.to)-frames(motion.from)):0;
    if(moving&&motion?.from!==undefined){
      const source:[number,number]=[frames(motion.from),frames(motion.to!)];
      const itemId=media(view.source.asset_id,'cm-source',cursor,moving,{srcInFrame:source[0],volume:0});
      editable.push({itemId,from:cursor,to:cursor+moving,source});
    }
    if(moving===n)return;
    const key=doc.clipMentorAnalysis!.evidence.find(x=>x.evidence_id===unit.unit_id+'-frame')?.time_seconds;
    const namedTimes=named.filter(f=>detail.match(/F\d+/gu)?.includes(f.id)).map(f=>f.seconds);
    const choices=[...new Set([...namedTimes,...(typeof key==='number'?[key]:[])].map(frames))]
      .filter(f=>f>=start&&f<stop).sort((a,b)=>a-b);
    const split=technique==='split_compare';
    const minCount=split||(!moving&&technique==='action_steps')?2:1;
    // A long static explanation benefits from a second view, but a single-frame window is still valid.
    const desiredCount=!moving&&(technique==='closeup_focus'||technique==='freeze_overlay')&&n>8*fps
      ? Math.max(minCount,2) : minCount;
    for(const ratio of [.25,.75]){
      if(choices.length>=desiredCount)break;
      const f=start+Math.floor((stop-start)*ratio);
      if(f>=start&&f<stop&&!choices.includes(f))choices.push(f);
    }
    const stills=choices.sort((a,b)=>a-b).slice(0,moving?1:split?2:3);
    if(stills.length<minCount)throw Error('production_assembly_stills_missing:'+unit.unit_id);
    const boundary=(i:number)=>moving+Math.round((n-moving)*i/stills.length);
    for(const [i,f] of stills.entries()){
      const asset=await saveFrame(f/fps);
      if(!doc.assets.some(entry=>entry.id===asset.id))doc.assets.push(asset);
      if(split)media(asset.id,i?'cm-compare':'cm-source',cursor,n,{transform:{scale:.49,x:i?25:-25}});
      else media(asset.id,'cm-source',cursor+boundary(i),boundary(i+1)-boundary(i));
    }
  }
  if(!sharedEnd){
    const n=voice(opening.line.line_id),layout=opening.picture.layout;
    if(layout?.kind!=='original_underlay'||frames(layout.range[0])+n>frames(layout.range[1]))
      throw Error('production_opening_underlay_shortfall');
    media(layout.source.asset_id,'cm-source',0,n,{srcInFrame:frames(layout.range[0]),volume:0});
    const ranges=opening.picture.display?deliveryPictureRanges(opening,n,fps):[[0,n-fps]];
    const fade=ranges.at(-1)![1];
    add('solid','Shade','cm-shade',0,fade,{props:{color:'#000000'},transform:{opacity:layout.shade}});
    if(layout.show_sales||layout.show_product)for(const [a,b] of ranges)
      media(opening.picture.asset_id,'cm-card',a,b-a,{transform:{scale:layout.show_product ? .65 : .88,y:-2}});
    title(layout.headline.join('\n'),0,fade);
    if(fade<n)title(layout.transition.join('\n'),fade,n-fade);
    cursor=n;
    for(const unit of view.packet.units){
      if(!unit.picture_plan)throw Error('production_assembly_plan_missing:'+unit.unit_id);
      const first=cursor;
      for(const range of unit.picture_plan.original_source_ranges){
        const {start,duration,volume}=cuts.get(range)!;
        media(view.source.asset_id,'cm-source',cursor,duration,{srcInFrame:start,volume});
        cursor+=duration;
      }
      const split=cursor;
      for(const line of unit.lines){
        const n=voice(line.line_id);
        const range=unit.picture_plan.line_source_ranges.find(r=>r.line_id===line.line_id)?.source_range_seconds;
        if(!range)throw Error('production_assembly_replay_missing:'+line.line_id);
        const plan=unit.lines.length===1&&directorPlan?.units.find(p=>p.unit_id===unit.unit_id);
        if(plan){
          await directed(unit,plan);
          cursor+=n;
          continue;
        }
        await replay(unit,range,n);
        const boundary=(i:number)=>Math.round(n*i/line.labels.length);
        line.labels.forEach((s,i)=>title(s,cursor+boundary(i),boundary(i+1)-boundary(i),true));
        cursor+=n;
      }
      placement[unit.unit_id]={original:[first,split],explanation:[split,cursor]};
    }
  }
  const ending=endings[0],duration=voice(ending.line.line_id);
  media(ending.picture.asset_id,'cm-source',cursor,duration);
  return {doc,editable,placement,endingStart:cursor};
}

/** Offer only the update shape the host can actually apply to locked V2 items. */
export function assemblyToolSchema(tool:AgentToolSchema):AgentToolSchema {
  if(tool.name!=='edit_item')return tool;
  return {
    name:tool.name,
    description:'Adjust only listed editable items. Use srcInFrame for a source slip, or startFrame and durationInFrames for a label. Stay inside the supplied bounds.',
    input_schema:{type:'object',additionalProperties:false,required:['updates'],properties:{
      updates:{type:'array',minItems:1,items:{type:'object',additionalProperties:false,required:['itemId'],properties:{
        itemId:{type:'string'},srcInFrame:{type:'integer',minimum:0},
        startFrame:{type:'integer',minimum:0},durationInFrames:{type:'integer',minimum:1},
      }}},
    }},
  };
}

/** No arbitrary editor commands on a locked assembly. Only source slips and shorter label spans. */
export function refineV2Timeline(doc:ProjectDoc, editable:Edit[], args:Record<string,unknown>){
  if(!Array.isArray(args.updates)||!args.updates.length||Object.keys(args).some(k=>k!=='updates'))
    throw Error('production_assembly_locked: only updates are supported');
  const next=structuredClone(doc);
  const timeline=next.timelines.find(t=>t.id===next.activeTimelineId)!;
  for(const update of args.updates){
    const slot=editable.find(e=>e.itemId===update?.itemId);
    const item=timeline.items.find(i=>i.id===slot?.itemId);
    if(!slot||!item)throw Error('production_assembly_locked: item');
    const allowed=slot.source?['itemId','srcInFrame']:['itemId','startFrame','durationInFrames'];
    const fields=Object.keys(update);
    if(fields.length<2||fields.some(k=>!allowed.includes(k)||update[k]===null))
      throw Error('production_assembly_locked: fields');
    if(slot.source){
      const offset=update.srcInFrame;
      if(!Number.isSafeInteger(offset)||offset<slot.source[0]||offset+item.durationInFrames>slot.source[1])
        throw Error('production_assembly_locked: source range');
      item.srcInFrame=offset;
    }else{
      const start=update.startFrame??item.startFrame, n=update.durationInFrames??item.durationInFrames;
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(n)||n<Math.max(1,Math.round(timeline.fps*.4))||start<slot.from||start+n>slot.to)
        throw Error('production_assembly_locked: label range');
      item.startFrame=start;
      item.durationInFrames=n;
    }
  }
  // Check the final batch, so two coordinated edits may redistribute coverage atomically.
  const byId=new Map(timeline.items.map(item=>[item.id,item]));
  const labels=editable.flatMap(slot=>slot.source?[]:[byId.get(slot.itemId)!]);
  for(const slot of editable){
    if(slot.source&&!motionLabelCoverage(byId.get(slot.itemId)!,labels,timeline.fps))
      throw Error('production_assembly_locked: motion label coverage');
  }
  return next;
}
