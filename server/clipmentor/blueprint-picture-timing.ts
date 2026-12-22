import {needsPicturePlan} from '../../shared/clipmentor-picture-capacity';
import type {GroupReviewDisposition} from './blueprint-review-board-disposition';
import type {ProjectDoc} from '../../src/editor/types';
import {readBlueprint} from '../../src/clipmentor/blueprint-lint';
import {mergeSourceRanges} from '../../src/clipmentor/source-alignment';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {matchMeasuredNarration,registeredAudioBindings} from './production-readiness';

export type TimingFinding = {level:'red';reason:'capacity'|'unresolved';message:string};
const unknown:TimingFinding={level:'red',reason:'unresolved',message:'请先核清本句的读音时长和对应画面，再开始制作。'};

export function withPictureTiming(teaching:GroupReviewDisposition,issue:TimingFinding|undefined):GroupReviewDisposition{
  if(!issue)return teaching;
  return {...teaching,level:issue.level,
    message:teaching.level==='green'?issue.message:teaching.message+' '+issue.message};
}

export function pictureTimingDecision(speech:number,available:number,moving:number,readingCard:boolean,explicitOutput=true,localRead=false):TimingFinding|undefined {
  if (![speech,available,moving].every(Number.isFinite)||speech<=0||available<0||(!available&&!(readingCard&&!explicitOutput))||moving<0||moving>available+1e-6) return unknown;
  // A purposeful, source-bound reading hold has no fixed duration until the voice is cut.
  if(readingCard&&!explicitOutput)return;
  const supported=readingCard?available:moving;
  if(!needsPicturePlan(speech,supported))return;
  const timing=`${localRead?'参考试读':'口播'} ${speech.toFixed(2)} 秒，${readingCard?'已排读图':'按现有选段可用'} ${supported.toFixed(2)} 秒。`;
  return {level:'red',reason:'capacity',message:timing+'请补足能说明这句话的画面，或缩短口播。'};
}

// Read the actual local PCM audition, including pauses. RIFF may have extra chunks.
export function wavSeconds(bytes:Buffer){
  let rate=0;
  if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')throw Error('无有效试听');
  for(let i=12;i+8<=bytes.length;){
    const size=bytes.readUInt32LE(i+4),type=bytes.toString('ascii',i,i+4),start=i+8;
    if(start+size>bytes.length)break;
    if(type==='fmt '&&size>=16&&bytes.readUInt16LE(start)===1)rate=bytes.readUInt32LE(start+8);
    if(type==='data'&&rate&&size)return size/rate;
    i=start+size+(size%2);
  }
  throw Error('无有效试听');
}

type Slot={ids:string[];available:number;moving:number;hasReadingDetail:boolean;allHoldsSupported:boolean;flexibleReading:boolean;ranges:[number,number][]};
export async function blueprintTimingFindings(doc:ProjectDoc,audition:((text:string)=>Promise<Buffer>)|undefined,voice?:{provider:string;voiceId:string},measured?:ReadonlyMap<string,number>){
  const result=new Map<string,TimingFinding>();
  const v2=doc.clipMentorAnalysis?.import_origin==='blueprint_v2';
  const board=readBlueprint(doc),bindings=v2?[]:registeredAudioBindings(doc);
  const fps=doc.clipMentorAnalysis?.source.fps;
  for(const unitId of board.missingPictureUnits)result.set(unitId,unknown);
  for(const {unit,plan,resolved} of board.selectedPlans){
    if(!resolved||resolved.legacy){result.set(String(unit.unit_id),unknown);continue;}
    const slots:Slot[]=[];
    let slot:Slot|undefined;
    const id=String(unit.unit_id);
    try{
      const frame=v2?doc.clipMentorAnalysis?.evidence.find(e=>e.evidence_id===id+'-frame'):undefined;
      const key=frame?.time_seconds;
      if(v2&&!resolved.phases.some(p=>p.mode==='original'))throw Error();
      for(const phase of resolved.phases){
        if(phase.mode==='original'){
          if(v2){
            const range=phase.source_range_seconds??phase.source_seconds;
            if(!Array.isArray(range)||range[0]>=range[1])throw Error();
          }
          slot=undefined;
          continue;
        }
        const ids=picturePhaseLineIds(phase);
        if(!ids.length)throw Error();
        if(!slot||slot.ids.length!==ids.length||!ids.every(x=>slot!.ids.includes(x))){
          if(slots.some(prev=>prev.ids.some(x=>ids.includes(x))))throw Error(); // A shared line needs an explicit allocation.
          slot={ids,available:0,moving:0,hasReadingDetail:false,allHoldsSupported:true,flexibleReading:false,ranges:[]};slots.push(slot);
        }
        const range=phase.source_range_seconds??phase.source_seconds;
        if(!Array.isArray(range)||range.length!==2||!range.every(Number.isFinite))throw Error();
        const [start,end]=range;
        const span=end-start;
        const assigned=phase.output_duration_seconds??phase.duration_seconds??(typeof phase.duration_frames==='number'&&fps?phase.duration_frames/fps:undefined);
        const duration=assigned??span;
        if(typeof duration!=='number'||!Number.isFinite(duration)||duration<0||assigned!==undefined&&duration===0||span<0)throw Error();
        if(v2){
          if(phase.mode!=='explanation'||typeof phase.picture!=='string'
            ||!/^(freeze_overlay|action_steps|closeup_focus|split_compare) · /u.test(phase.picture))throw Error();
          if(frame?.kind!=='visible_action'||typeof key!=='number'||!Number.isFinite(key)||key<start||key>=end)throw Error();
          continue;
        }
        slot.ranges.push([start,end]);
        slot.available+=duration;slot.moving+=Math.min(duration,span);
        const detail=Array.isArray(phase.detail_source_ranges)&&phase.detail_source_ranges.some(d=>{
            const window=d?.source_range_seconds;
            return d?.short_label?.ms?.trim()&&d?.purpose?.trim()&&Array.isArray(window)&&window.length===2
              &&window[0]===window[1]&&window[0]>=start&&window[0]<=end;
          });
        if(detail){
          slot.hasReadingDetail=true;
          if(assigned===undefined)slot.flexibleReading=true;
        }
        if((duration>span||span===0)&&!detail)slot.allHoldsSupported=false;
      }
      const candidate=unit.internal_review as Record<string,any>;
      const lines=candidate[candidate.current_script_candidate]?.lines;
      if(!Array.isArray(lines)||!slots.length)throw Error();
      if(v2){
        // The assembler fits the approved pictures to the final voice, without a blocking audition here.
        const ids=new Set(slots.flatMap(block=>block.ids));
        for(const line of lines){
          if(!line.narration_ms?.trim()||!ids.delete(line.id??line.line_id))throw Error();
        }
        if(ids.size)throw Error();
        continue;
      }
      const readings=Array.isArray(plan.timing_dispositions)?plan.timing_dispositions:[];
      for(const block of slots){
        const card=block.hasReadingDetail&&block.allHoldsSupported&&block.ids.every(l=>
          readings.some(r=>r?.line_id===l&&r.action==='reference_reading'&&r.reason?.trim()));
        if(!block.available&&!card)throw Error();
        if(card&&block.flexibleReading&&block.ids.every(id=>lines.some(l=>(l.id??l.line_id)===id&&l.narration_ms?.trim())))continue;
        let speech=0,localRead=false;
        for(const lineId of block.ids){
          const line=lines.find(l=>(l.id??l.line_id)===lineId);
          if(!line?.narration_ms)throw Error();
          if(measured){
            const duration=measured.get(lineId);
            if(typeof duration!=='number'||!Number.isFinite(duration)||duration<=0)throw Error();
            speech+=duration;
            continue;
          }
          const args={line_id:lineId,narration_ms:line.narration_ms};
          if(bindings.some(b=>b.lineId===lineId&&b.text===line.narration_ms)||doc.assets.some(asset=>{
            const generation=asset.props?.generation as {text?:string;voiceId?:string;provider?:string}|undefined;
            return asset.kind==='audio'&&generation?.text===args.narration_ms&&(!voice||generation?.voiceId===voice.voiceId&&generation?.provider===voice.provider);
          })){
            speech+=matchMeasuredNarration([args],doc.assets,voice,bindings)[0].durationSeconds;
          }else{
            if(!audition)throw Error();
            localRead=true;
            speech+=wavSeconds(await audition(line.narration_ms));
          }
        }
        const uniqueSeconds=mergeSourceRanges(block.ranges).reduce((total,[a,b])=>total+b-a,0);
        const moving=Math.min(block.moving,uniqueSeconds);
        const supportedOutput=moving+(block.available-block.moving);
        const finding=pictureTimingDecision(speech,supportedOutput,moving,card,!block.flexibleReading,localRead);
        if(finding&&result.get(id)?.level!=='red')result.set(id,finding);
        if(finding?.level==='red')break;
      }
    }catch{result.set(id,unknown);}
  }
  return result;
}
