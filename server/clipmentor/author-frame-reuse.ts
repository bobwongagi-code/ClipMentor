import {createHash} from 'node:crypto';
import type {ModelMessage} from 'ai';

interface SourceFrame {
 frame: number;
 jpeg: Uint8Array | ArrayBuffer | string;
}

function jpegBytes(jpeg: SourceFrame['jpeg']): Buffer {
 if(typeof jpeg==='string')return Buffer.from(jpeg.replace(/^data:image\/jpeg;base64,/,''),'base64');
 if(jpeg instanceof ArrayBuffer)return Buffer.from(jpeg);
 return Buffer.from(jpeg.buffer,jpeg.byteOffset,jpeg.byteLength);
}

/** Always resolve against pictures retained in this request, never a cache from an earlier request. */
export function pairedFrameReference(pictures:readonly SourceFrame[]) {
 const initial=new Map(pictures.map(({frame,jpeg})=>[frame,jpegBytes(jpeg)]));
 return ({frame,jpeg}:SourceFrame) => {
  const prior=initial.get(frame);
  if(!prior?.length||!prior.equals(jpegBytes(jpeg)))return;
  return '此图与本请求前面的配对帧完全相同，查看首轮配对帧 source_frame='+frame
   +'（SHA-256 '+createHash('sha256').update(prior).digest('hex')+'）。';
 };
}

function readLabel(part:unknown):Record<string,unknown>|undefined {
 if(!part||typeof part!=='object'||!('type' in part)||part.type!=='text'||!('text' in part)||typeof part.text!=='string')return;
 try{return JSON.parse(part.text)??undefined;}catch{return;}
}

/** Change only the outbound tool-image parts. Keep the first prompt and full stored history intact. */
export function reusePairedToolFrames(messages:ModelMessage[]):ModelMessage[] {
 const pairIndex=messages.findIndex(message=>message.role==='user'&&Array.isArray(message.content)
  &&!!readLabel(message.content[0])?.picturePairing);
 if(pairIndex<0||pairIndex===messages.length-1)return messages;
 const pair=messages[pairIndex];
 if(pair.role!=='user'||!Array.isArray(pair.content))return messages;
 const pictures:SourceFrame[]=pair.content.flatMap((part,index)=>{
  const frame=readLabel(pair.content[index-1])?.source_frame;
  if(part.type!=='image'||part.mediaType!=='image/jpeg'||typeof frame!=='number'||!Number.isInteger(frame))return [];
  const jpeg=part.image;
  return typeof jpeg==='string'||jpeg instanceof Uint8Array||jpeg instanceof ArrayBuffer?[{frame,jpeg}]:[];
 });
 if(!pictures.length)return messages;
 const reference=pairedFrameReference(pictures);
 return messages.map((message,index)=>{
  if(index<=pairIndex||message.role!=='tool')return message;
  const content=message.content.map(result=>{
   if(result.type!=='tool-result'||!['view_asset_frames','observe_clipmentor_source'].includes(result.toolName)
    ||result.output.type!=='content')return result;
   const value=result.output.value.map(part=>{
    if(part.type!=='file'||part.mediaType!=='image/jpeg'||part.data.type!=='data')return part;
    const match=part.filename?.match(/^timeline-frame-(\d+)\.jpg$/);
    const jpeg=part.data.data;
    if(!match||!(typeof jpeg==='string'||jpeg instanceof Uint8Array||jpeg instanceof ArrayBuffer))return part;
    const text=reference({frame:Number(match[1]),jpeg});
    return text?{type:'text' as const,text}:part;
   });
   return {...result,output:{...result.output,value}};
  });
  return {...message,content};
 });
}
