import {voiceWordMatches,voiceWords as tokens} from './voice-word-timing';
type Row=Record<string,unknown>;
const row=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const same=(a:string[],b:string[])=>a.length===b.length&&a.every((s,i)=>s===b[i]);
type Word={index:number;text:string;start_seconds:number;end_seconds:number;start_frame:number;end_frame:number};
const fail=(reason:string):never=>{throw Error(reason);};
function boundary(value:unknown,limit:number):number{
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>limit)fail('word_time_outside_audio');
 return value as number;
}
function checkOffsets(value:Row,begin:string,end:string,text:string,expected:string,precedingWords:number,insideToken:ReadonlySet<number>){
 if(value[begin]===undefined&&value[end]===undefined)return;
 const a=value[begin],b=value[end];
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||Number(a)<0||Number(b)<=Number(a)||Number(b)>text.length
  ||insideToken.has(Number(a))||insideToken.has(Number(b))
  ||tokens(text.slice(0,Number(a))).length!==precedingWords
  ||!same(tokens(text.slice(Number(a),Number(b))),tokens(expected)))fail('subtitle_character_offset_conflict');
}
/** Some MiniMax responses label subword/space fragments as timestamped_words.
 * Merge only exact original-text spans with observed endpoints; never interpolate. */
function normalizeProviderFragments(raw:unknown,text:string,durationMs:number):unknown{
 if(!Array.isArray(raw)||!raw.some(e=>row(e)&&'pronounce_text' in e))return raw;
 let lastOffset=0;
 return raw.map((entry,si)=>{
  if(!row(entry)||Object.keys(entry).some(k=>!['text','pronounce_text','text_begin','text_end','pronounce_text_begin','pronounce_text_end','is_final_segment','time_begin','time_end','timestamped_words'].includes(k))
   ||typeof entry.text!=='string'||!Array.isArray(entry.timestamped_words))fail('word_subtitle_shape_unknown');
  // Provider offsets can drift across segments when the segment text drops whitespace.
  // Consume the original exactly once, checking provider gaps within each segment.
  let previousEnd=Number(entry.time_begin),segLastWordStart=0,segLastWordEnd=0,segLastWord='';
  const segEnd=entry.time_end,rawFragments=entry.timestamped_words as Row[];
  if(typeof segEnd!=='number'||!Number.isFinite(segEnd))return fail('word_order_or_window_invalid');
  const fragments=rawFragments.flatMap((f,fi)=>{
   if(!row(f)||Object.keys(f).some(k=>!['word','word_begin','word_end','pronounce_word','pronounce_word_begin','pronounce_word_end','time_begin','time_end'].includes(k))
    ||typeof f.word!=='string'||!f.word.length||!Number.isSafeInteger(f.word_begin)||!Number.isSafeInteger(f.word_end))
    return fail('subtitle_character_offset_conflict');
   const start=Number(f.word_begin),end=Number(f.word_end),provGap=start-segLastWordEnd;
   // A pronunciation space can repeat the preceding punctuation span without consuming more text.
   const repeatedNonWord=fi>0&&start===segLastWordStart&&end===segLastWordEnd&&f.word===segLastWord
    &&!tokens(f.word).length&&(f.pronounce_word===undefined||
     (typeof f.pronounce_word==='string'&&!tokens(f.pronounce_word).length));
   if(start<0||end-start!==f.word.length||(provGap<0&&!repeatedNonWord))fail('subtitle_character_offset_conflict');
   if(typeof f.time_begin!=='number'||typeof f.time_end!=='number'||!Number.isFinite(f.time_begin)||!Number.isFinite(f.time_end))
    return fail('word_order_or_window_invalid');
   let fragEnd=f.time_end;
   // Only a trailing non-word can overhang its segment due to provider quantization.
   if(fragEnd>segEnd&&fragEnd-segEnd<=100&&fi===rawFragments.length-1&&!tokens(f.word).length&&fragEnd<=durationMs){
    const next=raw[si+1];
    if(si+1===raw.length||(row(next)&&typeof next.time_begin==='number'&&Number.isFinite(next.time_begin)&&fragEnd<=next.time_begin))
     fragEnd=segEnd;
   }
   if(f.time_begin<previousEnd||fragEnd<=f.time_begin||fragEnd>segEnd)fail('word_order_or_window_invalid');
   previousEnd=fragEnd;
   if(repeatedNonWord)return [];
   let begin=lastOffset;
   if(!text.startsWith(f.word,begin)&&f.word.trim()){
    while(begin<text.length&&/\s/.test(text[begin]))begin++;
   }
   if(!text.startsWith(f.word,begin)||(fi===0&&si>0?start>begin:provGap!==0&&provGap!==begin-lastOffset))
    fail('subtitle_character_offset_conflict');
   segLastWordStart=start;
   segLastWordEnd=end;
   segLastWord=f.word;
   lastOffset=begin+f.word.length;
   return {...f,word_begin:begin,word_end:lastOffset,time_end:fragEnd};
  });
  if(!fragments.length)fail('word_timestamps_missing');
  const begin=fragments[0].word_begin,segment=text.slice(begin,lastOffset);
  if(!same(tokens(segment),tokens(entry.text)))fail('subtitle_segment_text_conflict');
  let fragmentIndex=0;
  const words=Array.from(voiceWordMatches(segment)).map(match=>{
   const a=begin+match.index,b=a+match[0].length;
   while(fragmentIndex<fragments.length&&Number(fragments[fragmentIndex].word_end)<=a)fragmentIndex++;
   const parts:Row[]=[];
   while(fragmentIndex<fragments.length&&Number(fragments[fragmentIndex].word_begin)<b)parts.push(fragments[fragmentIndex++]);
   if(!parts.length||Number(parts[0].word_begin)!==a||Number(parts.at(-1)!.word_end)!==b)fail('word_granularity_invalid');
   let cursor=a;for(const f of parts){if(Number(f.word_begin)!==cursor)fail('subtitle_character_offset_conflict');cursor=Number(f.word_end);}
   return{word:match[0],word_begin:a,word_end:b,time_begin:parts[0].time_begin,time_end:parts.at(-1)!.time_end};
  });
  return{text:segment,time_begin:entry.time_begin,time_end:entry.time_end,timestamped_words:words};
 });
}
/** No ASR, fuzzy alignment, missing-word interpolation or invented point times. */
export function wordTimes(raw:unknown,text:string,duration:number,fps:number):Word[]{
 raw=normalizeProviderFragments(raw,text,duration*1000);
 if(!Array.isArray(raw)||!raw.length)fail('word_subtitle_shape_unknown');
 const expected=tokens(text),actual:string[]=[],segmentText:string[]=[],words:Word[]=[];
 // Character offsets must fall between complete tokens. Merely counting a prefix's
 // tokens accepts e.g. the last 'a' of 'lama' as the next word 'a'. Punctuation may
 // still be included in the supplier's span, so do not require exact lexical ends.
 const insideToken=new Set<number>();
 for(const match of voiceWordMatches(text))for(let i=match.index+1;i<match.index+match[0].length;i++)insideToken.add(i);
 let lastSegmentEnd=0,lastWordEnd=0;
 for(const entry of raw as unknown[]){
  if(!row(entry)||Object.keys(entry).some(k=>!['text','text_begin','text_end','time_begin','time_end','timestamped_words'].includes(k))
   ||typeof entry.text!=='string')fail('word_subtitle_shape_unknown');
  const segment=entry as Row,segmentStart=boundary(segment.time_begin,duration*1000),segmentEnd=boundary(segment.time_end,duration*1000);
  if(segmentStart<lastSegmentEnd||segmentEnd<=segmentStart)fail('subtitle_segment_order_invalid');
  checkOffsets(segment,'text_begin','text_end',text,String(segment.text),actual.length,insideToken);
  if(!Array.isArray(segment.timestamped_words)||!segment.timestamped_words.length)fail('word_timestamps_missing');
  const thisText:string[]=[];
  for(const value of segment.timestamped_words as unknown[]){
   if(!row(value)||Object.keys(value).some(k=>!['word','word_begin','word_end','time_begin','time_end'].includes(k))
    ||typeof value.word!=='string')fail('word_subtitle_shape_unknown');
   const w=value as Row,lexical=tokens(String(w.word));
   if(lexical.length!==1)fail('word_granularity_invalid');
   const start=boundary(w.time_begin,duration*1000),end=boundary(w.time_end,duration*1000);
   if(start<segmentStart||end>segmentEnd||start<lastWordEnd||end<=start)fail('word_order_or_window_invalid');
   checkOffsets(w,'word_begin','word_end',text,String(w.word),actual.length,insideToken);
   actual.push(lexical[0]!);thisText.push(lexical[0]!);
   const startFrame=Math.floor(start*fps/1000),endFrame=Math.ceil(end*fps/1000);
   if(!Number.isSafeInteger(startFrame)||!Number.isSafeInteger(endFrame)||endFrame<=startFrame)fail('word_frame_domain_invalid');
   words.push({index:words.length,text:String(w.word),start_seconds:start/1000,end_seconds:end/1000,
    start_frame:startFrame,end_frame:endFrame});
   lastWordEnd=end;
  }
  if(!same(thisText,tokens(String(segment.text))))fail('subtitle_segment_text_conflict');
  segmentText.push(...tokens(String(segment.text)));lastSegmentEnd=segmentEnd;
 }
 if(!expected.length||!same(expected,actual)||!same(expected,segmentText))fail('subtitle_current_text_conflict');
 return words;
}
