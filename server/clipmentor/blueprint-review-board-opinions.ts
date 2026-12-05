import {createHash} from 'node:crypto';
import {BLUEPRINT_OPINION_MAX_LENGTH} from '../../shared/clipmentor-blueprint-opinions';

export function groupOpinionField(unitId:string,index:number,embedded:boolean){
 const label=`第 ${index+1} 组意见`;
 const escapedId=unitId.replace(/[&"<>]/gu,c=>({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]!));
 const key=embedded?`data-blueprint-opinion="${escapedId}"`:`data-review-note="group-${index+1}"`;
 const editor=embedded?`<button type="button" hidden data-edit-blueprint-group="${escapedId}">编辑本组</button>`:'';
 return `${editor}<details class="group-opinion"><summary>${label}</summary><textarea rows="3" maxlength="${BLUEPRINT_OPINION_MAX_LENGTH}" ${key} aria-label="${label}" placeholder="没意见可不填"></textarea></details>`;
}

export function standaloneOpinionsFooter(){
 return `<section class="delivery" aria-labelledby="opinion-heading"><h2 id="opinion-heading">审核意见</h2>
<div class="group-opinion"><label for="overall-opinion">整体意见</label><textarea rows="3" id="overall-opinion" data-review-note="overall" aria-label="整体意见" maxlength="${BLUEPRINT_OPINION_MAX_LENGTH}" placeholder="可填写片头、片尾或整支视频的意见"></textarea></div>
<p><button type="button" id="download-opinions" disabled>下载审核意见</button> <span role="status" id="opinion-status"></span></p></section>`;
}

export function standaloneOpinionsScript(candidateFingerprint:string){
 // The same output filename can be reused for another revision. Only the opaque draft key leaves here.
 const draftKey=createHash('sha256').update('review-notes\0'+candidateFingerprint).digest('base64url').slice(0,22);
 return `<script>{
const fields=[...document.querySelectorAll('[data-review-note]')];
const download=document.getElementById('download-opinions');
const status=document.getElementById('opinion-status');
const key=field=>'clipmentor:review-note:'+location.pathname+':${draftKey}:'+field.dataset.reviewNote;
const updateDownload=()=>{download.disabled=!fields.some(field=>field.value.trim());};
const unavailable='此浏览器未能保存草稿，请下载审核意见留存。';
const unsaved=new Set();
const restore=(field,value)=>{
 field.value=value||'';
 const group=field.closest('details');
 if(group&&field.value)group.open=true;
};
for(const field of fields){
 try{restore(field,localStorage.getItem(key(field)));}
 catch{status.textContent=unavailable;}
 field.addEventListener('input',()=>{
  updateDownload();
  try{
   if(field.value)localStorage.setItem(key(field),field.value);
   else localStorage.removeItem(key(field));
   unsaved.delete(field);
  }catch{unsaved.add(field);}
  status.textContent=unsaved.size?unavailable:'草稿已保存在此浏览器。';
 });
}
updateDownload();
addEventListener('storage',event=>{
 const field=fields.find(item=>key(item)===event.key);
 if(field&&!unsaved.has(field)){restore(field,event.newValue);updateDownload();}
});
download.addEventListener('click',()=>{
 const title=document.querySelector('h1').textContent.trim();
 const sections=fields.filter(field=>field.value.trim()).map(field=>field.getAttribute('aria-label')+'\\n'+field.value.trim());
 if(!sections.length)return;
 const file=new Blob([title+' · 审核意见\\n\\n'+sections.join('\\n\\n')+'\\n'],{type:'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(file);
 const link=document.createElement('a');
 link.href=url;link.download=title.replace(/[\\\\/:*?"<>|]/g,'_')+'-审核意见.txt';
 document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
});
}</script>`;
}
