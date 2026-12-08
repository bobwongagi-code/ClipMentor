import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import sharp from 'sharp';
import type {OpeningComparisonCriterion} from '../../shared/clipmentor-handoff';

type Performance=NonNullable<OpeningComparisonCriterion['results']>;
type Metric=keyof Performance;
type Box={left:number;top:number;width:number;height:number};
type Word=Box&{text:string};
type Recognize=(image:Buffer,layout:'sparse'|'line')=>Promise<string>;
export type OpeningMetricsRead=
 |{status:'ready';results:Performance;images:Record<Metric,string>}
 |{status:'unreadable'|'unavailable'};

export const openingMetricImageLimit=12*1024*1024;
const run=promisify(execFile);
const fields=['views','units','revenue'] as const;
const digitCropBorder=10;
const smallDigitCropMaxHeight=24;
const bottom=(box:Box)=>box.top+box.height;
const right=(box:Box)=>box.left+box.width;
const sameRow=(a:Box,b:Box)=>Math.min(bottom(a),bottom(b))-Math.max(a.top,b.top)>Math.min(a.height,b.height)/2;
const sameWord=(word:Word,text:string)=>word.text.toLowerCase()===text;

const recognize:Recognize=async(image,layout)=>{
 const command=run('tesseract',['stdin','stdout','-l','eng','--psm',layout==='sparse'?'11':'7',...(layout==='sparse'?['tsv']:[])],
  {timeout:2000,maxBuffer:256*1024,env:{...process.env,OMP_THREAD_LIMIT:'1'}});
 command.child.stdin?.on('error',()=>{});
 command.child.stdin?.end(image);
 return (await command).stdout;
};

function readWords(tsv:string,width:number,height:number){
 return tsv.split('\n').flatMap(line=>{
  const parts=line.split('\t');
  if(parts.length!==12||parts[0]!=='5')return [];
  const [left,top,w,h]=parts.slice(6,10).map(Number),text=parts[11].trim();
  if(!text||![left,top,w,h].every(Number.isSafeInteger)||left<0||top<0||w<=0||h<=0||left+w>width||top+h>height)return [];
  return [{left,top,width:w,height:h,text}];
 });
}

function readMetric(text:string,metric:Metric){
 const match=/^(RM|MYR)?\s*([0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(\.[0-9]+)?\s*([kmb])?$/iu.exec(text.trim());
 if(!match)return;
 const [,currency,number,decimal='',suffix='']=match;
 if(metric!=='revenue'&&(currency||decimal&&!suffix))return;
 return (currency?.toUpperCase()??'')+number+decimal+suffix.toLowerCase();
}

function enclosingBox(words:readonly Word[],margin:number,width:number,height:number):Box{
 const left=Math.max(0,Math.min(...words.map(word=>word.left))-margin);
 const top=Math.max(0,Math.min(...words.map(word=>word.top))-margin);
 return {left,top,width:Math.min(width,Math.max(...words.map(right))+margin)-left,
  height:Math.min(height,Math.max(...words.map(bottom))+margin)-top};
}

function metricWindows(words:Word[],width:number,height:number){
 const views=words.filter(word=>sameWord(word,'views'));
 const items=words.filter(word=>sameWord(word,'item'));
 const sales=words.filter(word=>sameWord(word,'sold'));
 const revenue=words.filter(word=>sameWord(word,'revenue'));
 if([views,items,sales,revenue].some(found=>found.length!==1))return;
 const [v]=views,[i]=items,[s]=sales,[r]=revenue;
 if(![i,s,r].every(word=>sameRow(v,word))||right(v)>=i.left||right(i)>s.left||right(s)>=r.left)return;
 const markers=[[v],[i,s],[r]];
 const labelHeight=Math.max(v.height,i.height,s.height,r.height);
 const labelBottom=Math.max(...markers.flat().map(bottom));
 const boundaries=[0,(right(v)+i.left)/2,(right(s)+r.left)/2,width];
 const columns=fields.map((metric,index)=>{
  const values=words.filter(word=>word.left>=boundaries[index]&&right(word)<=boundaries[index+1]
   &&word.top>=labelBottom&&word.top<=labelBottom+labelHeight*2)
   .sort((a,b)=>a.left-b.left);
  const first=values[0];
  if(!first||values.some(word=>!sameRow(first,word)))return;
  const value=readMetric(values.map(word=>word.text).join(' '),metric);
  if(!value)return;
  // The second read sees only the selected total. The reviewer still sees its label and actual pixels.
  const margin=Math.max(3,Math.floor(labelHeight*.35));
  const number=enclosingBox(values,margin,width,height);
  const evidence=enclosingBox([...markers[index],...values],margin,width,height);
  return {metric,value,anchor:first,number,evidence:{...evidence,
   width:Math.floor(boundaries[index+1])-evidence.left,
   height:Math.min(height,bottom(number)+labelHeight*3)-evidence.top}};
 });
 const [a,b,c]=columns;
 if(!a||!b||!c||!sameRow(a.anchor,b.anchor)||!sameRow(a.anchor,c.anchor))return;
 return [a,b,c];
}

/** Read recognised Sales & Traffic totals from current screenshot bytes. No provider call. */
export async function readOpeningMetrics(bytes:Buffer,read:Recognize=recognize):Promise<OpeningMetricsRead>{
 if(!bytes.length||bytes.length>openingMetricImageLimit)return {status:'unreadable'};
 let prepared:{data:Buffer;info:{width:number;height:number}};
 try{
  prepared=await sharp(bytes,{limitInputPixels:12_000_000}).rotate()
   .resize({width:1300,height:950,fit:'inside',withoutEnlargement:true}).png().toBuffer({resolveWithObject:true});
 }catch{return {status:'unreadable'};}
 try{
  const {data:image,info:{width,height}}=prepared;
  const columns=metricWindows(readWords(await read(image,'sparse'),width,height),width,height);
  if(!columns)return {status:'unreadable'};
  const results={} as Performance,images={} as Record<Metric,string>;
  for(const column of columns){
   const crop=sharp(image).extract(column.number);
   // Give line recognition whitespace around short crops so it can retain small suffixes.
   if(column.number.height<=smallDigitCropMaxHeight)crop.extend({
    top:digitCropBorder,bottom:digitCropBorder,left:digitCropBorder,right:digitCropBorder,background:'#fff',
   });
   const digits=await crop.png().toBuffer();
   if(readMetric(await read(digits,'line'),column.metric)!==column.value)return {status:'unreadable'};
   const evidence=await sharp(image).extract(column.evidence).png().toBuffer();
   results[column.metric]=column.value;
   images[column.metric]='data:image/png;base64,'+evidence.toString('base64');
  }
  return {status:'ready',results,images};
 }catch{return {status:'unavailable'};}
}
