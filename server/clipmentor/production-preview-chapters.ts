import type {ProjectDoc} from '../../src/editor/types';
import {sourceFrameAt} from '../../src/editor/sourceLimit';
import {deliveryAudio,deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import {nativeExecutionMapping} from '../../src/clipmentor/source-breakdown';
import {productionTeachingPresentation} from './production-teaching-presentation';

/** Use output frames on the verified edit. Source-video seconds do not locate
 * a chapter after cutting. Partial or ambiguous plans simply have fewer links. */
export function productionPreviewChapters(doc:ProjectDoc,duration:number|undefined){
 const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId);
 if(!timeline||!Number.isFinite(timeline.fps)||timeline.fps<=0)return [];
 const chapters:Array<{id:string;label:string;seconds:number}>=[];
 const frames=timeline.items.reduce((end,item)=>Math.max(end,item.startFrame+item.durationInFrames),0);
 const limit=Math.min(frames/timeline.fps,duration??Infinity);
 const add=(id:string,label:string,frame:number)=>{
  const seconds=frame/timeline.fps;
  if(Number.isSafeInteger(frame)&&frame>=0&&seconds<limit&&!chapters.some(c=>c.seconds===seconds))chapters.push({id,label,seconds});
 };
 const units=doc.clipMentorAnalysis?.source_breakdown?.units??[];
 const mapping=units.some(unit=>!unit.placement)?nativeExecutionMapping(doc):undefined;
 const groupPlacements=units.map(unit=>unit.placement??(mapping?.issues.some(issue=>issue.id===unit.unit_id||issue.id==='analysis')?undefined:mapping?.placements[unit.unit_id]));
 for(const section of deliverySectionsFromDoc(doc)){
  try{
   const {asset}=deliveryAudio(doc,section);
   const matches=timeline.items.filter(item=>item.kind==='audio'&&item.sourceAssetId===asset.id&&item.src===asset.src
    &&!timeline.tracks?.[item.track]?.muted&&!timeline.tracks?.[item.track]?.hidden&&(item.volume??1)>0
    &&(item.srcInFrame??0)===0&&(item.playbackRate??1)===1&&item.durationInFrames===asset.durationInFrames);
   if(matches.length===1)add('delivery/'+section.section_id,section.kind==='performance_opening'?'片头':'片尾',matches[0].startFrame);
  }catch{/* Older bookends may lack a scheduled audio binding. */}
 }
 groupPlacements.forEach((placement,index)=>{
  if(!placement||placement.timeline_id!==timeline.id)return;
  const start=placement.original_frames[0],previous=groupPlacements[index-1];
  // Early groups may share original playback. Use the group's own explanation
  // when the original is also scheduled inside the preceding group.
  const frame=previous?.timeline_id===timeline.id&&start<previous.original_frames[1]?placement.explanation_frames[0]:start;
  add(units[index].unit_id,`第 ${index+1} 组`,frame);
 });
 return chapters.sort((a,b)=>a.seconds-b.seconds);
}

/** Locators from the verified output project. Appearance still comes from the video. */
export function productionPreviewCues(doc:ProjectDoc,duration:number|undefined){
 const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId);
 if(!timeline||!Number.isFinite(timeline.fps)||timeline.fps<=0||!duration||!Number.isFinite(duration))return;
 const {units}=productionTeachingPresentation(doc,{previewReadback:true});
 const teachingUnits=doc.clipMentorAnalysis?.source_breakdown?.units??[];
 const source=doc.clipMentorAnalysis?.source;
 const assets=new Map(doc.assets.map(asset=>[asset.id,asset]));
 const pictureClips=timeline.items.filter(item=>(item.kind==='video'||item.kind==='image')
  &&!timeline.tracks?.[item.track]?.hidden&&item.transform?.opacity!==0).sort((a,b)=>a.startFrame-b.startFrame);
 // Report only output time covered by an unambiguous sequence of source clips.
 // Concurrent pictures may be an inset or an overlay. An absent clip does not prove a freeze.
 const fps=timeline.fps;
 function pictureTiming(from:number,to:number){
  if(!source?.sourceContentHash)return;
  const start=Math.round(from*fps),end=Math.round(to*fps);
  const clips=pictureClips.filter(item=>item.startFrame<end&&item.startFrame+item.durationInFrames>start);
  let cursor=start,replay=0,still=0;
  for(const item of clips){
   const left=Math.max(start,item.startFrame),right=Math.min(end,item.startFrame+item.durationInFrames);
   if(left!==cursor)return;
   const asset=item.sourceAssetId&&assets.get(item.sourceAssetId);
   if(!asset||asset.src!==item.src)return;
   if(item.kind==='video'&&asset.id===source.asset_id&&asset.sourceContentHash===source.sourceContentHash){
    if(!(asset.durationInFrames&&asset.durationInFrames>=sourceFrameAt(item,right-item.startFrame)))return;
    replay+=right-left;
   }
   else if(item.kind==='image'&&asset.props?.sourceAssetId===source.asset_id&&asset.props?.sourceHash===source.sourceContentHash
    &&typeof asset.props?.sourceSeconds==='number'&&asset.props.sourceSeconds>=0&&asset.props.sourceSeconds<source.duration_seconds)still+=right-left;
   else return;
   cursor=right;
  }
  if(cursor===end&&end>start)return {replaySeconds:replay/fps,stillSeconds:still/fps};
 }
 const groups=units.flatMap(unit=>{
  const index=teachingUnits.findIndex(row=>row.unit_id===unit.unitId);
  const lines=(unit.lineReadback??[]).flatMap(({lineId,narration,window:[seconds,end]})=>{
   if(!Number.isFinite(seconds)||seconds<0||seconds>=duration||end<=seconds||end>duration+1e-3)return [];
   const locations=unit.labelReadback.flatMap(label=>label.lineId===lineId
    ?label.textWindows.filter(([start])=>start>=0&&start<duration).map(([seconds])=>({text:label.text,seconds})):[]
   );
   const cues=[...new Map(locations.map(item=>[JSON.stringify([item.text,item.seconds]),item])).values()];
   const picture=pictureTiming(seconds,end);
   return [{id:lineId,narration,seconds,end:Math.min(end,duration),cues,...(picture?{picture}:{})}];
  });
  return lines.length?[{id:unit.unitId,label:`第 ${index+1} 组`,lines}]:[];
 });
 const listed=new Set(groups.flatMap(group=>group.lines.flatMap(line=>line.cues.map(cue=>JSON.stringify([cue.text,cue.seconds])))));
 const overlayLocations=timeline.items.flatMap(item=>{
  const seconds=item.startFrame/timeline.fps;
  if(item.kind!=='motion-graphic'||item.transform?.opacity===0||timeline.tracks?.[item.track]?.hidden
    ||typeof item.name!=='string'||!item.name.trim()||seconds<0||seconds>=duration
    ||listed.has(JSON.stringify([item.props?.text??item.name,seconds])))return [];
  return [{id:item.id,text:item.name,seconds}];
 });
 const overlays=[...new Map(overlayLocations.map(item=>[JSON.stringify([item.text,item.seconds]),item])).values()]
  .sort((a,b)=>a.seconds-b.seconds);
 return {fps:timeline.fps,groups,overlays};
}
