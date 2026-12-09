import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import sharp from 'sharp';
import {readOpeningAmount,type OpeningPerformanceResults as Performance,type OpeningMetric as Metric,
 type OpeningElapsed,type OpeningEvidenceImages} from '../../shared/clipmentor-opening-metrics';
type Box={left:number;top:number;width:number;height:number};
type Word=Box&{text:string};
type Recognize=(image:Buffer,layout:'sparse'|'line')=>Promise<string>;
export type OpeningMetricsRead=
 |{status:'ready';results:Performance;images:OpeningEvidenceImages}
 |{status:'unreadable'|'unavailable'};

export const openingMetricImageLimit=12*1024*1024;
const run=promisify(execFile);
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
 const match=/^(RM|MYR)?\s*([0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(\.[0-9]+)?\s*([kmb])?\s*(RM|MYR)?$/iu.exec(text.trim());
 if(!match)return;
 const [,currency,number,decimal='',suffix='',trailingCurrency]=match;
 if(currency&&trailingCurrency)return;
 const value=((currency??trailingCurrency)?.toUpperCase()??'')+number+decimal+suffix.toLowerCase();
 return readOpeningAmount(value,metric)?value:undefined;
}

function enclosingBox(words:readonly Word[],margin:number,width:number,height:number):Box{
 const left=Math.max(0,Math.min(...words.map(word=>word.left))-margin);
 const top=Math.max(0,Math.min(...words.map(word=>word.top))-margin);
 return {left,top,width:Math.min(width,Math.max(...words.map(right))+margin)-left,
  height:Math.min(height,Math.max(...words.map(bottom))+margin)-top};
}

const metricLabels: Array<{metric:Metric; tokens:string[]}> = [
 {metric:'views',tokens:['views']}, {metric:'orders',tokens:['orders']},
 {metric:'units',tokens:['item','sold']}, {metric:'units',tokens:['items','sold']}, {metric:'revenue',tokens:['revenue']},
];
function rowText(words:Word[],anchor:Word) {
 return words.filter(word=>sameRow(word,anchor)).sort((a,b)=>a.left-b.left);
}
const wordsText=(words:Word[])=>words.map(word=>word.text).join(' ');
const nonVideoScope=/\b(?:(?:shop|store|account|catalog|product|affiliate)\s+(?:total|cumulative|lifetime|overview|performance|analytics|revenue|sales|orders|views|gmv|metrics|summary)|(?:total|all)\s+(?:shop|store|products?|videos)|commission|ad(?:s|vertising)?\s+(?:budget|spend))\b/iu;
function metricWindows(words:Word[],width:number,height:number){
 if(words.some(word=>nonVideoScope.test(wordsText(rowText(words,word)))))return;
 const markers=metricLabels.flatMap(({metric,tokens})=>words.filter(word=>sameWord(word,tokens[0])).flatMap(anchor=>{
  const row=rowText(words,anchor), group=row.slice(row.indexOf(anchor),row.indexOf(anchor)+tokens.length);
  return group.length===tokens.length&&group.every((word,index)=>sameWord(word,tokens[index]))?[{metric,group}]:[];
 })).sort((a,b)=>a.group[0].left-b.group[0].left);
 if(!markers.length||new Set(markers.map(marker=>marker.metric)).size!==markers.length)return;
 const anchors=markers.flatMap(marker=>marker.group);
 if(!anchors.every(word=>sameRow(anchors[0],word)))return;
 const labelHeight=Math.max(...anchors.map(word=>word.height));
 const labelBottom=Math.max(...anchors.map(bottom));
 const boundaries=[0,...markers.slice(1).map((marker,index)=>
  (right(markers[index].group.at(-1)!)+marker.group[0].left)/2),width];
 if(markers.slice(1).some((marker,index)=>right(markers[index].group.at(-1)!)>=marker.group[0].left))return;
 const columns=markers.flatMap(({metric,group},index)=>{
  const values=words.filter(word=>word.left>=boundaries[index]&&right(word)<=boundaries[index+1]
   &&word.top>=labelBottom&&word.top<=labelBottom+labelHeight*2)
   .sort((a,b)=>a.left-b.left);
  const first=values[0];
  if(!first||values.some(word=>!sameRow(first,word)))return [];
  const value=readMetric(wordsText(values),metric);
  if(!value)return [];
  const margin=Math.max(3,Math.floor(labelHeight*.35));
  const number=enclosingBox(values,margin,width,height);
  const evidence=enclosingBox([...group,...values],margin,width,height);
  return [{metric,value,anchor:first,number,evidence:{...evidence,
   width:Math.floor(boundaries[index+1])-evidence.left,
   height:Math.min(height,bottom(number)+labelHeight*3)-evidence.top}}];
 });
 if(columns.length!==markers.length||!columns.every(column=>sameRow(columns[0].anchor,column.anchor)))return;
 return columns;
}

function readElapsed(text:string):OpeningElapsed|undefined{
 const match=/^(within|less than) (\d{1,4}) days? (?:of|after) (?:posting|publication)\.?$/iu.exec(text.trim());
 const days=Number(match?.[2]);
 if(match&&days>0&&days<=3650)return {days,relation:match[1].toLowerCase()==='within'?'within':'less_than'};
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
  const words=readWords(await read(image,'sparse'),width,height);
  const columns=metricWindows(words,width,height);
  if(!columns)return {status:'unreadable'};
  const results:Performance={},images:OpeningEvidenceImages={};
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
  const periods=words.filter(word=>/^(within|less)$/iu.test(word.text)).flatMap(anchor=>{
   const row=rowText(words,anchor);
   const elapsed=readElapsed(wordsText(row));
   return elapsed?[{row,elapsed}]:[];
  });
  const hasRollingRange=words.some(word=>/^(last|past|previous|rolling|recent)$/iu.test(word.text)
   && /\b(last|past|previous|rolling|recent) \d+ (days?|weeks?|months?)\b/iu.test(wordsText(rowText(words,word))));
  if(periods.length===1&&!hasRollingRange){
   const [{row,elapsed}]=periods;
   const crop=await sharp(image).extract(enclosingBox(row,5,width,height)).png().toBuffer();
   // Period is independent of the two confirmed reads for each metric.
   const confirmed=readElapsed(await read(crop,'line').catch(()=>''));
   if(confirmed?.days===elapsed.days&&confirmed.relation===elapsed.relation){
    results.elapsed=elapsed;
    images.elapsed='data:image/png;base64,'+crop.toString('base64');
   }
  }
  return {status:'ready',results,images};
 }catch{return {status:'unavailable'};}
}
