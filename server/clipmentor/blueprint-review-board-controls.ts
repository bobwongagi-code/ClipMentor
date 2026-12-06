import type {ReviewBoardRow} from './blueprint-review-board';

export function reviewPositionLabels(rows:readonly ReviewBoardRow[],unitIds:readonly string[],currentUnit?:string){
  const labels=new Map<string,string>();
  unitIds.forEach((id,index)=>{
    const group=`第 ${index+1} 组`;
    labels.set(id,group);
    if(currentUnit!==undefined && currentUnit!==id)return;
    const lines=new Set(rows.filter(row=>row.unit_id===id).flatMap(row=>row.line_ids));
    [...lines].forEach((line,i)=>labels.set(line,`${currentUnit===undefined?group:""}第 ${i+1} 句`));
  });
  return labels;
}

// Review receipts retain their source paths. Only translate them when projecting copy for people.
const fieldPath = /(?<![\w-])(?:\$\.\w+|\.\w+|\w+(?=\.|\[))(?:\.\w+|\[(?:\d+|"(?:[^"\\]|\\.)*")\])*/gu;
const positionNames:Readonly<Record<string,string>> = {
  blueprint:'组',units:'组',groups:'组',lines:'句口播',phases:'段画面',detail:'处示范',delivery_sections:'个交付片段',
};
const fieldNames:Readonly<Record<string,string>> = {
  narration_ms:'马来语口播',picture:'画面',picture_plan:'画面安排',current_picture_plan:'现行画面安排',
  source_range_seconds:'原片时间段',window_choice:'画面窗',line_id:'口播位置',current_candidate:'现行口播',
};
function displayPosition(path:string) {
  const leaf=path.split('.').at(-1)??'';
  if (!path.includes('[') && !path.startsWith('$.')) return Object.hasOwn(fieldNames,leaf) ? fieldNames[leaf] : path;
  const positions:string[]=[];
  for (const token of path.matchAll(/(\w+)\[(\d+)\]|\["(?:[^"\\]|\\.)*"\]/gu)) {
    if (Object.hasOwn(positionNames,token[1]))
      positions.push(`第 ${Number(token[2])+1} ${positionNames[token[1]]}`);
  }
  return positions.join('的') || '这处内容';
}

export function displayCopy(value:unknown,labels?:ReadonlyMap<string,string>){
  const copy=typeof value==='string'?value.trim():'';
  const readable=copy.replace(fieldPath,displayPosition).replace(/(?<![\w-])[\w]+(?:-[\w]+)*(?![\w-])/gu,(id,offset:number,text:string)=>{
    const label=labels?.get(id);
    if (!label) return id;
    return text.slice(0,offset).trimEnd().endsWith(label) ? '' : label;
  }).replace(/(第 \d+ [组句]) {2,}/gu,'$1 ');
  if(/^[{\[]|\{\s*"[^"]+"\s*:|(?:creator-teaching|picture-phases|blind-spoken|three-layers)-v\d+|(?:调用|返修)(?:预算|额度|上限)|规则版本|维护日志|```|(?:^|\W)(?:[a-z]+_[a-z_]+|selection-v\d+|author-evidence-[\w-]+|[a-f0-9]{16,})(?![\w-])|\/(?:Users|home|var)\//iu.test(readable))return '';
  return /\b(?:[UPLSVE](?:-\w+)+|(?:source|asset|point|segment|frame|line|group|evidence)-[\w-]+|v\d+-[a-f\d]{8,}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})\b/iu.test(readable)?'':readable;
}

export function endingLabel(variant:string,index=0){
 if(variant==='new_contact')return'新建联达人';
 if(variant==='existing_partner')return'已合作达人';
 return `达人结尾${index+1}`;
}
export const replayScript=`<script>{
 for(const gallery of document.querySelectorAll('.replay-gallery')){
  const buttons=[...gallery.querySelectorAll('[data-show]')];
  const frames=[...gallery.querySelectorAll('[data-replay-frame]')];
  let selected=frames[0];
  for(const button of buttons)button.addEventListener('click',()=>{
   const choice=button.dataset.show,recap=choice==='recap';
   if(!recap)selected=frames.find(frame=>frame.dataset.replayFrame===choice);
   const representative=new Map();
   if(recap)for(const frame of frames){
    const area=frame.dataset.recapFrame;
    if(area!==undefined&&(!representative.has(area)||frame===selected))representative.set(area,frame);
   }
   gallery.classList.toggle('is-recap',recap);
   for(const item of buttons)item.setAttribute('aria-pressed',String(item===button));
   for(const frame of frames){
    frame.hidden=recap?representative.get(frame.dataset.recapFrame)!==frame:frame!==selected;
    frame.toggleAttribute('data-recap-current',recap&&!frame.hidden&&frame===selected);
   }
  });
 }
 }</script>`;
export const embeddedOpinionsScript=`<script>{
 const origin=new URL(document.baseURI).origin;
 const body=document.querySelector('main');
 const sendHeight=()=>{
  const height=Math.ceil(body.getBoundingClientRect().height);
  if(height>0)parent.postMessage({type:'clipmentor:blueprint-height',height},origin);
 };
 new ResizeObserver(sendHeight).observe(body);
 addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==origin||event.data?.type!=='clipmentor:blueprint-viewport')return;
  const {height}=event.data;
  if(Number.isFinite(height)&&height>=200&&height<=10000)document.documentElement.style.setProperty('--review-viewport',height+'px');
  sendHeight();
 });
 const dialog=document.getElementById('zoom');
 body.addEventListener('click',event=>{
  const button=event.target.closest('[data-zoom]');
  if(!button||!dialog.open)return;
  const top=Math.min(button.getBoundingClientRect().top+scrollY,body.offsetHeight-dialog.offsetHeight);
  dialog.style.top=Math.max(0,top)+'px';
  dialog.scrollIntoView({block:'center'});
 });
 const fields=[...document.querySelectorAll('[data-blueprint-opinion]')];
 const groupEditors=[...document.querySelectorAll('[data-edit-blueprint-group]')];
 let groupStates=new Map();
 for(const button of groupEditors)button.addEventListener('click',()=>{
  if(!button.hidden&&!button.disabled)parent.postMessage({type:'clipmentor:edit-blueprint-group',unitId:button.dataset.editBlueprintGroup},origin);
 });
 for(const field of fields)field.addEventListener('input',()=>{
  parent.postMessage({type:'clipmentor:blueprint-opinion',unitId:field.dataset.blueprintOpinion,text:field.value},origin);
 });
 addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==origin)return;
  if(event.data?.type==='clipmentor:show-editor-group'){
   const field=fields.find(field=>field.dataset.blueprintOpinion===event.data.unitId);
   const editor=groupEditors.find(button=>button.dataset.editBlueprintGroup===event.data.unitId);
   const card=(editor??field)?.closest('section.group');
   if(card)parent.postMessage({type:'clipmentor:editor-group-position',unitId:event.data.unitId,top:card.offsetTop},origin);
   return;
  }
  if(event.data?.type==='clipmentor:open-blueprint-opinion'){
   const field=fields.find(field=>field.dataset.blueprintOpinion===event.data.unitId);
   if(field){field.closest('details').open=true;field.focus({preventScroll:true});field.scrollIntoView({block:'center'});}
   return;
  }
  if(event.data?.type!=='clipmentor:blueprint-opinion-draft')return;
  if(Array.isArray(event.data.editorGroups))groupStates=new Map(event.data.editorGroups.map(group=>[group.id,group.locked]));
  for(const button of groupEditors){
   const unitId=button.dataset.editBlueprintGroup;
   button.hidden=!groupStates.has(unitId);
   button.disabled=event.data.pending===true;
   const locked=groupStates.get(unitId)===true;
   button.textContent=locked?'已锁定 · 查看本组':'编辑本组';
   const disposition=button.closest('section.group')?.querySelector('.review-disposition.green,.review-disposition.yellow');
   if(disposition)disposition.hidden=locked;
  }
  const drafts=Array.isArray(event.data.entries)?new Map(event.data.entries.map(entry=>[entry.unitId,entry.text])):null;
  for(const field of fields){
   if(typeof event.data.opinionsEnabled==='boolean')field.closest('details').hidden=!event.data.opinionsEnabled;
   if(drafts){
    const value=drafts.get(field.dataset.blueprintOpinion)??'';
    if(field.value!==value){field.value=value;if(value)field.closest('details').open=true;}
   }
   field.disabled=event.data.pending===true||groupStates.get(field.dataset.blueprintOpinion)===true;
  }
 });
 }</script>`;
export const excerptHtml='<div class="teaching-excerpt"><button type="button">播放回看片段</button><span role="status"></span><video hidden controls playsinline preload="none" tabindex="0" aria-label="本组回看片段"></video><p class="sampling-note">回看尚未配音。</p></div>';
export const excerptScript=`<script>
 const excerpt=document.querySelector('.teaching-excerpt');
 const button=excerpt.querySelector('button'),video=excerpt.querySelector('video'),status=excerpt.querySelector('[role=status]');
 const parentOrigin=new URL(document.baseURI).origin;
 let waiting=false,timer;
 const unavailable=()=>{
  waiting=false;button.disabled=false;status.textContent='暂时无法播放，可稍后再试。';
 };
 button.addEventListener('click',()=>{
  waiting=true;button.disabled=true;status.textContent='正在生成…';
  timer=setTimeout(unavailable,55000);
  parent.postMessage({type:'clipmentor:request-teaching-excerpt'},parentOrigin);
 });
 addEventListener('message',event=>{
  if(!waiting||event.source!==parent||event.origin!==parentOrigin||event.data?.type!=='clipmentor:teaching-excerpt')return;
  waiting=false;clearTimeout(timer);
  if(!(event.data.bytes instanceof ArrayBuffer)){unavailable();return;}
  const url=URL.createObjectURL(new Blob([event.data.bytes],{type:'video/mp4'}));
  video.addEventListener('error',()=>{
   URL.revokeObjectURL(url);video.hidden=true;button.hidden=false;unavailable();button.focus();
  },{once:true});
  addEventListener('pagehide',()=>URL.revokeObjectURL(url),{once:true});
  video.src=url;video.hidden=false;button.hidden=true;status.textContent='';video.focus();
 });
 </script>`;
