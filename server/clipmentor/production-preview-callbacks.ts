import type {Scene} from '../../src/clipmentor/transition-check';

type Callback={source_unit:string;source_hash:string;source_frame:number};
type Unit={unit_id:string;output_range_seconds:readonly [number,number]};
type VoiceSlot={channel:string;text:string;start_seconds:number;end_seconds:number};
type Schedule={status:'scheduled';output_frame:number;output_seconds:number;slot_index:number}|{status:'unresolved'};
const pending:Schedule={status:'unresolved'};
const tolerance=(n:number)=>Number.EPSILON*Math.max(1,Math.abs(n))*8;
const firstFrame=(n:number)=>Math.ceil(n-tolerance(n));
const nativeFrame=(n:number)=>Math.floor(n+tolerance(n));

/** Map a frozen source frame to an actual scheduled composition frame before the line's complete voice slot.
 * Occlusion, crop and object identity still require inspection of the rendered pixels. */
export function scheduledPreviewCallback(ref:Callback,current:{unit_id:string;narration:string},scenes:readonly Scene[],
 fps:number,sourceFps:number,units:readonly Unit[],slots:readonly VoiceSlot[]):Schedule {
 if(!(Number.isFinite(fps)&&fps>0&&Number.isFinite(sourceFps)&&sourceFps>0)||!ref.source_unit||!ref.source_hash
  ||!Number.isSafeInteger(ref.source_frame)||ref.source_frame<0||!current.narration.trim())return pending;
 const original=units.filter(u=>u.unit_id===ref.source_unit),destination=units.filter(u=>u.unit_id===current.unit_id);
 if(original.length!==1||destination.length!==1)return pending;
 const [start,end]=original[0].output_range_seconds,[currentStart,currentEnd]=destination[0].output_range_seconds;
 if(![start,end,currentStart,currentEnd].every(Number.isFinite)||end<=start||currentEnd<=currentStart)return pending;
 const matching=slots.flatMap((slot,index)=>slot.channel==='narration'&&slot.text===current.narration
  &&slot.end_seconds>slot.start_seconds&&slot.start_seconds>=currentStart&&slot.end_seconds<=currentEnd?[index]:[]);
 if(matching.length!==1)return pending;
 const slotIndex=matching[0];
 const first=firstFrame(start*fps),limit=Math.min(firstFrame(end*fps),nativeFrame(slots[slotIndex].start_seconds*fps));
 let earliest=Infinity;
 for(const scene of scenes){
  const from=Math.max(first,scene.start_frame),until=Math.min(limit,scene.end_frame);
  if(scene.kind!=='composition'||until<=from)continue;
  for(const layer of scene.layers){
   if(layer.parent_source_hash!==ref.source_hash||layer.parent_fps!==sourceFps||layer.source_start_seconds===undefined
    ||!Number.isFinite(layer.source_start_seconds)||layer.source_start_seconds<0)continue;
   const startNative=layer.source_start_seconds*sourceFps;
   let at=from,last=until;
   if(layer.origin==='original_video'){
    const step=(layer.playback_rate??1)*sourceFps/fps;
    if(!Number.isFinite(step)||step<=0)continue;
    at=Math.max(from,firstFrame(scene.start_frame+(ref.source_frame-startNative)/step));
    last=Math.min(until,firstFrame(scene.start_frame+(ref.source_frame+1-startNative)/step));
    // A fast clip can skip this source frame entirely.
    if(at>=last||nativeFrame(startNative+(at-scene.start_frame)*step)!==ref.source_frame)continue;
   }else if(layer.origin!=='source_frame'||nativeFrame(startNative)!==ref.source_frame)continue;
   // A placement shared by two units does not identify the original teaching group.
   if(units.some(u=>u!==original[0]&&firstFrame(u.output_range_seconds[0]*fps)<last&&firstFrame(u.output_range_seconds[1]*fps)>at))return pending;
   earliest=Math.min(earliest,at);
  }
 }
 return Number.isFinite(earliest)?{status:'scheduled',output_frame:earliest,output_seconds:earliest/fps,slot_index:slotIndex}:pending;
}
