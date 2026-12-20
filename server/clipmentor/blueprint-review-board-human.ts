import {publicEndingSpeechPending} from './blueprint-review-board-ending';
import {stageCuePalette,originalPhaseLabel} from '../../src/clipmentor/blueprint-picture-notices';
import {teachingCopyKey} from '../../src/clipmentor/teaching-selection';
import {inspectReviewReplay,reviewFrameLabelConflicts} from './blueprint-review-board-human-context';
import {reviewPositionLabels,displayCopy,endingLabel,replayScript,embeddedOpinionsScript,excerptHtml,excerptScript} from './blueprint-review-board-controls';
import {groupOpinionField,standaloneOpinionsFooter,standaloneOpinionsScript} from './blueprint-review-board-opinions';
import type {readBlueprint} from '../../src/clipmentor/blueprint-lint';
import type {GroupReviewDisposition} from './blueprint-review-board-disposition';
import type {ReviewTeachingGoal} from './source-viewer-lesson';
import type {ReviewBoardPlan,ReviewBoardRow} from './blueprint-review-board';
import {humanBoardDocumentStart} from './blueprint-review-board-artifacts';

type HumanBoardData=Pick<ReturnType<typeof readBlueprint>,'analysis'|'selectedPlans'>;
export interface HumanReviewBoardOptions {
 embedded?:boolean;
 readOnly?:boolean;
 teachingExcerptUnit?:string;
 teachingGoals?:ReadonlyMap<string,ReviewTeachingGoal>;
 groupReview?:(unitId:string,lineIds:readonly string[],picturesVisible:boolean)=>Pick<GroupReviewDisposition,'level'|'takeaway'>;
 publicEndingSpeech?:readonly string[];
}

export function humanBoardGroupVisibility(plan:ReviewBoardPlan){
 const body=plan.rows.filter(row=>row.stage==='original'||row.stage==='explanation');
 const grouped=Map.groupBy(body,row=>row.unit_id);
 const groups=Array.from(grouped,([id,rows])=>{
  const explanations=rows.filter(row=>row.stage==='explanation');
  const hasConflicts=reviewFrameLabelConflicts(explanations.flatMap(row=>row.replayFrames??row.frames)).length>0;
  const picturesVisible=!hasConflicts&&rows.every(row=>!row.replayIncomplete&&row.frames.length&&row.frames.every(frame=>frame.jpeg));
  return {id,rows,explanations,hasConflicts,picturesVisible};
 });
 const shown=new Set(grouped.keys());
 const unreadableGroups=new Set(groups.filter(group=>!group.picturesVisible).map(group=>group.id));
 return {groups,shown,unreadableGroups};
}

const stageLabels = new Map([
 ['hook','钩子'], ['pain_or_hook','痛点钩子'], ['core_proof','产品/效果展示'],
 ['reassurance','信任背书'], ['advanced_cta','特色促单'],
]);
const esc=(value:string)=>value.replace(/[&<>"']/gu,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
const stamp=(seconds:number)=>`原片 ${Number(seconds.toFixed(2))} 秒`;

function picture(frame:ReviewBoardRow['frames'][number],name:string){
 if(!frame.jpeg)return '';
 return `<button type="button" class="image-button" data-zoom aria-label="放大${esc(name)}"><img src="data:image/jpeg;base64,${frame.jpeg}" alt="${esc(name)}" decoding="async"></button>`;
}

function publicFrameLabel(frame:ReviewBoardRow['frames'][number]){
 const label=frame.selection?.shortLabel;
 if(!label)return;
 const zh=displayCopy(label.zh), ms=displayCopy(label.ms);
 return zh||ms?{zh,ms}:undefined;
}

function gallery(views:ReturnType<typeof inspectReviewReplay>['views'],showOverview:boolean){
 const names=views.map(({frame})=>publicFrameLabel(frame));
 const areas=[...new Set(names.flatMap(label=>label?[JSON.stringify(label)]:[]))];
 const controls=views.map(({frame},i)=>{
  const name=names[i]?.zh||names[i]?.ms;
  const repeated=name&&names.filter(label=>(label?.zh||label?.ms)===name).length>1;
  return `<button type="button" data-show="${i}" aria-pressed="${i===0}">${esc(name?(repeated?name+' · '+stamp(frame.seconds):name):stamp(frame.seconds))}</button>`;
 }).join('');
 const frames=views.map(({frame},i)=>{
  const label=names[i],name=label?.zh||label?.ms||stamp(frame.seconds);
  return `<figure data-replay-frame="${i}"${label?` data-recap-frame="${areas.indexOf(JSON.stringify(label))}"`:''}${i?' hidden':''}>${picture(frame,name)}<figcaption>${label?`<strong>${esc(label.zh)}</strong> <span lang="ms">${esc(label.ms)}</span> · `:''}${stamp(frame.seconds)}${frame.selection?.end!==undefined&&frame.selection.start===frame.selection.end?'（定格）':''}</figcaption></figure>`;
 }).join('');
 return `<div class="replay-gallery"><div class="replay-navigation" role="group" aria-label="回看画面">${controls}${showOverview&&areas.length>1?'<button type="button" data-show="recap" aria-pressed="false">总览</button>':''}</div><div class="replay-frames">${frames}</div></div>`;
}

function narration(rows:ReviewBoardRow[]){
 const lines=new Map(rows.flatMap(row=>row.lines.map(line=>[line.id,line] as const)));
 return [...lines.values()].map(line=>{
  const ms=displayCopy(line.ms),zh=displayCopy(line.zh);
  const cards=line.cards.map(card=>card.map(display=>displayCopy(display)).filter(Boolean)).filter(card=>card.length);
  const displayCards=cards.length>1||cards.flat().join(' ').trim()!==ms;
  const subtitles=displayCards&&cards.length?`<details class="subtitles"><summary>画面字幕</summary>${cards.map(card=>`<p lang="ms">${card.map(esc).join('<br>')}</p>`).join('')}</details>`:'';
  return `<div class="line-copy"><p class="meaning">${esc(zh)}</p><p class="narration" lang="ms">${esc(ms)}</p>${subtitles}</div>`;
 }).join('');
}

function playback(rows:ReviewBoardRow[],hasConflicts:boolean){
 const runs:ReviewBoardRow[][]=[];
 for(const row of rows){
  const run=runs.at(-1);
  if(run?.[0].stage===row.stage)run.push(row);
  else runs.push([row]);
 }
 return runs.map(run=>{
  const original=run[0].stage==='original';
  const phase=original?'原片':'讲解';
  const palette=stageCuePalette(run[0].colors.join(' '),original?'original':'explanation');
  const views=original||hasConflicts?[]:inspectReviewReplay(run).views;
  const strip=(items:ReviewBoardRow[])=>{
   const images=items.flatMap(row=>row.frames.filter(frame=>frame.jpeg).map(frame=>{
    const name=phase+'画面 · '+stamp(frame.seconds);
    const label=hasConflicts?undefined:publicFrameLabel(frame);
    const still=frame.selection?.end!==undefined&&frame.selection.start===frame.selection.end;
    return `<figure>${picture(frame,label?.zh||name)}<figcaption>${label?`<strong>${esc(label.zh||label.ms)}</strong> · `:''}原片 ${Number(frame.seconds.toFixed(2))}秒${still?'（定格）':''}</figcaption></figure>`;
   })).join('');
   return images?`<div class="thumb-strip ${original?'source-strip':'explanation-strip'}">${images}</div>`:'<p>这段画面暂时无法显示。</p>';
  };
  const paired:ReviewBoardRow[][]=[];
  for(const row of run){
   const previous=paired.at(-1);
   if(previous&&previous[0].stage_text===row.stage_text&&JSON.stringify(previous[0].line_ids)===JSON.stringify(row.line_ids))previous.push(row);
   else paired.push([row]);
  }
  const bindings=paired.map(items=>({items,views:original||hasConflicts?[]:inspectReviewReplay(items).views}));
  const labelCount=(list:typeof views)=>new Set(list.map(({frame})=>publicFrameLabel(frame)).filter(Boolean).map(label=>JSON.stringify(label))).size;
  const allAreas=labelCount(views);
  const combinedOverview=allAreas>1 && !bindings.some(binding=>labelCount(binding.views)===allAreas);
  const blocks=bindings.map(({items,views:boundViews},index)=>{
   const label=items[0].stage_text;
   const stage=original?originalPhaseLabel.text:label==='未登记阶段标识'?'':displayCopy(label);
   const showStage=stage&&(index===0||!original&&label!==bindings[index-1].items[0].stage_text);
   const cue=showStage?`<span class="stage-cue" style="background:${palette.backgroundColor};color:${palette.color}">${esc(stage)}</span>`:'';
   const savedLabel=original&&label!=='未登记阶段标识'&&label!==stage&&label!==originalPhaseLabel.zh?displayCopy(label):'';
   const subtitle=savedLabel?`<details class="subtitles"><summary>画面字幕</summary><p lang="ms">${esc(savedLabel)}</p></details>`:'';
   return `${cue}${boundViews.length?gallery(boundViews,!combinedOverview):strip(items)}${subtitle}${original?'':narration(items)}`;
  }).join('');
  // The group overview spans sentences; each individual picture stays with the line that uses it.
  const overview=combinedOverview?'<details class="group-overview"><summary>总览</summary><div class="overview-frames"></div></details>':'';
  return `<div class="phase-block"><h3>${phase}</h3>${blocks}${overview}</div>`;
 }).join('');
}

const styles=`
*{box-sizing:border-box}body{margin:0;background:#f5f3ee;color:#25231f;font:16px/1.6 system-ui,"PingFang SC",sans-serif}
header,main{max-width:1120px;margin:auto;padding:18px clamp(14px,4vw,40px)}header{padding-top:32px;padding-bottom:0}
h1,h2,h3,p,figure{margin:0}h1{font-size:clamp(23px,3vw,34px)}h2{font-size:22px;line-height:1.4}h2 span,.overview,figcaption{color:#686155}
h2 span{display:block;font-size:14px;margin-bottom:6px}h3{font-size:18px}.gain,.overview{margin-top:6px}
section{padding:clamp(14px,3vw,28px);background:white;border:1px solid #ded8cb;border-radius:16px;margin-bottom:18px}
.group[data-review-level="red"]{border-color:#b34a27;box-shadow:inset 4px 0 #b34a27}
.phase-block,.group-opinion{margin-top:18px;padding-top:12px;border-top:1px solid #ece6da}.stage-cue{display:inline-block;font-size:13px;font-weight:650;padding:2px 9px;border-radius:5px;margin:5px 0}
.thumb-strip,.replay-navigation{display:flex;gap:8px;overflow-x:auto;padding:4px 0}.thumb-strip figure{flex:0 0 clamp(104px,16vw,170px)}
figcaption{font-size:13px}.image-button{border:0;background:transparent;padding:0;cursor:zoom-in;display:block;max-width:100%}img{display:block;max-width:100%;height:auto;border-radius:8px}
.replay-navigation{flex-wrap:wrap}.replay-navigation button,button:not(.image-button){font:inherit;color:inherit;border:1px solid #d8cdb4;border-radius:7px;background:#faf7ef;padding:4px 10px;cursor:pointer}
.replay-navigation button[aria-pressed=true]{background:#604d29;color:white}
.replay-frames{margin:8px 0}.replay-frames img,.provided img{max-height:440px;max-width:100%;object-fit:contain}
.overview-frames,.replay-gallery.is-recap .replay-frames{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(145px,45%),1fr));gap:10px}
.explanation-strip figure:has(strong){flex-basis:clamp(180px,28vw,310px)}.line-copy{padding:9px 0}.meaning{font-weight:600}.narration{color:#544b40}.provided,.ending-grid{display:flex;gap:14px;align-items:flex-start}.provided{overflow-x:auto}.provided figure{flex:1;min-width:110px}.ending-grid>article{flex:1;min-width:0}
textarea{font:inherit;padding:9px;width:100%;border:1px solid #c9c4b8;border-radius:6px;margin:6px 0}summary{cursor:pointer}dialog{padding:12px;max-width:94vw;border:0;border-radius:12px}dialog img{max-height:78vh;object-fit:contain}dialog::backdrop{background:#0009}
.teaching-excerpt video{max-width:100%;max-height:65vh}.group-opinion label{display:block}
@media(max-width:600px){header,main{padding-inline:10px}.ending-grid{display:grid}section{padding:15px}.thumb-strip figure{flex-basis:112px}}
`;
const zoomScript=`<script>{
for(const details of document.querySelectorAll('.group-overview')){
 details.addEventListener('toggle',()=>{
  const collection=details.querySelector('.overview-frames');if(!details.open||collection.childElementCount)return;
  const seen=new Set();
  for(const figure of details.parentElement.querySelectorAll('figure')){
   const label=figure.querySelector('figcaption strong')?.textContent;
   if(!label||seen.has(label))continue;
   seen.add(label);const copy=figure.cloneNode(true);copy.hidden=false;collection.append(copy);
  }
 });
}
const zoom=document.getElementById('zoom'),large=zoom.querySelector('img');
document.querySelector('main').addEventListener('click',event=>{
 const img=event.target.closest('[data-zoom]')?.querySelector('img');if(!img)return;
 large.src=img.currentSrc||img.src;large.alt=img.alt;zoom.showModal();
});
zoom.querySelector('button').onclick=()=>zoom.close();
zoom.addEventListener('close',()=>large.removeAttribute('src'));
}</script>`;

export function humanReviewBoardPage(board:ReviewBoardPlan,data:HumanBoardData,options:HumanReviewBoardOptions={},
 visibility=humanBoardGroupVisibility(board)){
 const {embedded=false,teachingExcerptUnit,teachingGoals,groupReview,publicEndingSpeech,readOnly}=options;
 const groups=[...visibility.shown];
 const saved=data.analysis.source_breakdown as {units?:{unit_id:string;teaching_selection?:{decision?:string;first_glance?:string}}[]}|undefined;
 const product=data.analysis.product;
 const name=displayCopy(product && typeof product==='object' && 'name' in product ? product.name : '');
 const productName=name && !/内部名称|待核|^当前商品$/u.test(name) ? name : '';
 const title=productName ? `${productName} · 剪辑蓝图` : '剪辑蓝图';
 const header=`<header><h1>${esc(title)}</h1><p class="overview">${groups.length}组教学</p></header>`;
 const embeddedHeader=productName?'header{padding:0 0 12px}header h1{font-size:22px}header .overview{display:none}':'header{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);padding:0}';
 const excerpt=embedded&&groups.includes(teachingExcerptUnit??'')?teachingExcerptUnit:undefined;
 const sections=visibility.groups.map(({id,rows,explanations,picturesVisible,hasConflicts},index)=>{
  const selection=saved?.units?.find(unit=>unit.unit_id===id)?.teaching_selection;
  const goal=teachingGoals?.get(id);
  const labels=reviewPositionLabels(rows,groups,id);
  const lesson=displayCopy(goal?.takeaway??selection?.first_glance,labels);
  const unit=data.selectedPlans.find(item=>item.unit.unit_id===id)?.unit;
  const stage=(unit?.v2 as {stage?:string}|undefined)?.stage;
  const stageLabel=stageLabels.get(stage??'')??'教什么';
  const decision=displayCopy(goal?.decision??selection?.decision,labels)||displayCopy(unit?.intent_zh,labels);
  const lines=new Map(explanations.flatMap(row=>row.lines.map(line=>[line.id,line] as const)));
  const disposition=groupReview?.(id,[...lines.keys()],picturesVisible);
  const spokenLines=[...lines.values()];
  const changedMeaning=spokenLines.some(line=>line.zh==='本句中文大意待核对。');
  const spoken=spokenLines.map(line=>displayCopy(line.zh||line.ms,labels)).filter(Boolean);
  const spokenKeys=new Set([...spoken,spoken.join(' ')].map(teachingCopyKey));
  const isTeachingCopy=(copy:string)=>!!copy&&!spokenKeys.has(teachingCopyKey(copy));
  const takeaway=displayCopy(disposition?.takeaway,labels);
  const goals=[decision,teachingCopyKey(lesson)!==teachingCopyKey(decision)?lesson:''].filter(Boolean);
  const registered=goals.filter(isTeachingCopy).join(' ');
  const summary=(isTeachingCopy(takeaway)?takeaway:'')||(changedMeaning?'口播已改，请对照画面确认本组教法。':
    registered||(goals.length||takeaway?'':spoken.join(' ')));
  const level=disposition?.level;
  const target=registered&&teachingCopyKey(registered)!==teachingCopyKey(summary)
    ?`<details class="subtitles"><summary>原定教学目标</summary><p>${esc(registered)}</p></details>`:'';
  return `<section class="group" data-card="group-${index+1}"${level?` data-review-level="${level}"`:''}><h2><span>第${index+1}组 · ${stageLabel}</span>${esc(summary||'请结合本组画面看片')}</h2>${target}${id===excerpt?excerptHtml:''}${playback(rows,hasConflicts)}${readOnly?'':groupOpinionField(id,index,embedded)}</section>`;
 }).join('');
 const frames=(row:ReviewBoardRow,label:string)=>`<div class="provided">${row.frames.map((frame,index)=>{
  const name=row.stage==='opening'&&row.deliveryLayout?displayCopy(frame.label)||label:label;
  return `<figure>${picture(frame,name)}${row.frames.length>1?`<figcaption>${esc(name||label+' '+(index+1))}</figcaption>`:''}</figure>`;
 }).join('')}</div>`;
 const opening=board.rows.find(row=>row.stage==='opening');
 const openingHtml=opening?`<section class="delivery opening" data-card="opening"><h2>片头</h2>${frames(opening,'片头画面')}${narration([opening])}</section>`:'';
 const endings=board.rows.filter(row=>row.stage==='closing');
 const endingHtml=endings.map((row,index)=>{
  const kind=row.deliveryLayout?.layout?.kind;
  const audience=kind==='product_storyboard'?'existing_partner':kind==='recruitment_card'||kind==='product_commission'?'new_contact':row.unit_id;
  const label=endingLabel(audience,index);
  return `<article class="ending"><h3>${label}</h3>${frames(row,label)}${publicEndingSpeechPending(row,publicEndingSpeech)?'<p>这段片尾口播需要修改。</p>':narration([row])}</article>`;
 }).join('');
 return `${humanBoardDocumentStart}<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src blob:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${esc(title)}</title><style>${styles}${embedded?embeddedHeader+'main{padding:0}dialog{position:absolute;inset:auto 0;margin:0 auto;max-height:var(--review-viewport,600px)}dialog img{max-height:calc(var(--review-viewport,600px) - 80px)}':''}</style></head><body>${embedded?'':header}<main>${embedded?header:''}${openingHtml}${sections}${endingHtml?`<section class="delivery" data-card="endings"><h2>片尾</h2><div class="ending-grid">${endingHtml}</div></section>`:''}${embedded||readOnly?'':standaloneOpinionsFooter()}</main><dialog id="zoom"><button type="button">关闭</button><img alt=""></dialog>${zoomScript}${replayScript}${excerpt?excerptScript:''}${readOnly?'':embedded?embeddedOpinionsScript:standaloneOpinionsScript(board.candidate_sha256)}</body></html>`;
}
