import {type ProductionGeneration,usesReplayEditing,usesThreeTeachingLayers} from './production-generation';
import type {AgentRunRecord} from '../../src/persist/agentRuntimeTypes';
import {hasReaderDecision} from '../../src/clipmentor/teaching-layers';
import {creatorSpokenParts,creatorSpokenSentences,spokenEditRange,type CreatorConfirmedReference} from './production-creator-quality';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';
import {loadAgentRuntimeSidecar} from '../../src/persist/agentRuntimeStore';
import {executeRun} from '../agent-runs/executor';
import {createRun,flushRunPersistence} from '../agent-runs/store';
import {digestValue} from '../agent-runs/store-values';
import {authorSelfCheckReceiptText,authorSelfCheckText,selectAuthorSelfCheckReceipt} from './production-author-self-check';
import {productionWorkDeadline} from './production-shared-clock';
import type {ProductionTask,StageContext} from './production-task';

type SpokenGroup={unit_id:string;lines:readonly {narration:string}[]};
export type ProtectedSpokenSpan={line:number;sentence:number;start:number;end:number};
type SpokenReading={unit_id:string;heard:string;protectedSpans?:ProtectedSpokenSpan[]};
const previousReaderInstruction='你是第一次接触这些口播的达人。每组只根据听到的马来语，用中文复述你学到了什么，下一条会据此作哪个具体拍摄选择。区分原句明确说的、你自己推测的。若听到的是片头或片尾，只复述听到的事实或邀请。听不出选镜依据时直说；保留说话人是在描述原作者、指导听众还是介绍产品的区别。只返回 JSON 数组，每组一项 {group:序号,heard:"复述"}。';

const spokenReaderEditingTask='若只听出分镜顺序，就说还没听懂什么。组里有哪句拿掉也不影响理解，可以指出；必要的指路、过渡和选镜条件要保留。把本次听到的教学组连起来听。若连续几组都在报镜头，指出听起来重复的那两句。保留确有用处的先后和细节。不猜画面。分清原句、你自己的推测和对听众的指令。只报成绩或联络邀请的段落复述事实或邀请；讲解原片开场拍法的组仍按教学来读。';
const spokenReaderTask='你是第一次接触这些口播的达人。只根据马来语，用中文说哪句让你留意到容易错过的东西，下一条会据此作什么拍摄选择。'+spokenReaderEditingTask;
export const spokenReaderInstruction=spokenReaderTask+'只返回 JSON 数组，每组一项 {group:序号,heard:"复述"}。';
export const spokenComparisonInstruction='对照每组的 heard（封存复述）、current（这次实际听到的原句）和 confirmed（如有，同源人审原句）。先读本组当前登记的教学决定。附有确认稿原句时，逐条核对仍适用的示范、选镜或比较办法。只有参考画面时，不得从旧画面反推本组仍要教旧拍法。用当前口播原句核对各项是否仍能学到。听者自己补的做法、在附图中猜到的动作不能给口播加分。一个选择讲清不能替另一个选择得分。在 teaching_readback 的理由写明保住和丢掉的具体选择。遗漏影响下一条怎么拍时判 fix；有证据的等价表达可通过。画面另核，单帧能证明构图，运动要有过程证据。';
export const editorialComparisonInstruction='结合本组完整口播和实际画面，检查去掉某句会少学什么。只剩动作顺序、听者仍不知道为什么这样选镜，点名缺少的判断和原句，判 fix。能听懂具体取舍时保留必要的指路、过渡和关系句；有重复或听起来像念分镜，在本组 teaching_readback.answer 指出具体措辞及原因，作为表达建议，不改变已听懂的拍法判定。通读本次所审的教学组开头。若连续几组都在报镜头再补用途，把听起来重复的原句举在对应组，说明其中哪处拍法仍值得保留。只送一组就只评本组。片级 suggestions 如有，整份最多三条。';
const editMarkFormat='每处写 {line:本组第几行,sentence:本行第几句,part:该句第几小句（只在选小句时填）,kind:"notice"或"repeat",reason:具体中文理由}，序号从 1 开始，以 lineSources.sentences 分句为准。lineSources.clauses 给出有多个小句的句子编号和小句清单。repeat 只选理由覆盖的文字。有多个小句时用 part。若同一小句还有须保留的判断，可改用 words:[全句第一个要改的词序号,最后一个要改的词序号]，按空格分词，从 1 开始，两种选法择一。无法精确指出就保留。无图的组交空数组。只选本行有实际配图的位置。表达重复用 repeat 单独点名，教学、选题和事实仍按各自依据判。';
export const replayEditingInstruction='封存复述只判教会了什么。你另担当随画面听稿的编辑，在各教学组的 creator_checks.groups 项返回 spoken_edits 数组。对着 lineSources 本行的实际附图与马来语边看边读，只标两种位置：notice 是点醒了容易忽略的参照、区别或归属；repeat 是删去或压掉这句话仍知道看哪里、怎么判断，只重念眼前动作或上一句。先把疑似多余的半句静音，连读前后两句并看图：如果下一句已讲清认什么、怎么认，前一句只是报同框，就单独点出前一句。要在该帧出现时仍知道看哪里。后文会解释，不能替代当下的指路。去掉后只剩半个对照、会误认对象、顺序或判断依据时，保留原话。若两句在说同件事，先对照首次听者在 noticed 选出的原话。保住当时的提醒，再看相邻那句是否仍有独立作用。组内可以同时有点睛句和重复句。保留解释为什么要看、所能判断的买家疑问和无法证实的边界。两个定格只证明各自时点的构图，把中间全程说成一样要另核连续画面。两种都可空，没把握不要求改。'+editMarkFormat;
export const groupReplayEditingInstruction='合读封存复述里的拍法和观众要判断的事，对照本组登记要教的选择。听者用自己的话说清了这个选择，就保留这个判断。只有复述遗漏或改变关键选择时，再试想两种都符合这句话的拍法，指出哪几个词没把它们区分开。filming_conditions 和 must_capture 逐项看片，这些条件无需逐项念出；画面缺项归画面，别拿假想的操作失误退口播。原片支持的选择可以直接说给同行听。选镜和用途各有价值，仍可说得绕。若有更省的说法能让同行拍出同样的演示、粉丝作同样的判断，在 creator_checks.suggestions 引用原词并指出可以压短的部分。遇到歧义，把马来语原句放回当时的画面。若只是中文复述的选词不同，把疑处留给编辑听审；口播实际改变了拍法或观众判断的对象，才据此退回。'
  +'现在随图听本组完整口播，从第一句连到最后一句，判断哪半句在它响起时有用。在 creator_checks.groups 的 spoken_edits 标 notice（点醒了容易遗漏的参照、区别或归属）或 repeat。'
  +'发现两处用不同说法回答同一个问题时，把可疑的半句静音，按原顺序再听整组。对象或动作可由当时清楚的画面交代。若本组选题要教一种关系或观察用途，只有余下的马来语口播仍讲清同一层意思，才可把它标为 repeat。理由写明余下哪句话仍讲清了它；看见对象、听到结果尚未证实，都未必听懂为什么要看。'
  +'首次认出对象、第一次解开买家疑问、反应发生的先后、事实的限度，以及理解下一句所需的提示，都可能值得留下。后文才揭晓的答案不能代替此刻的指路；提出疑问和真正答出它各有作用。'
  +'首读复述和 noticed 保留听者用到的原话，另一半是否多余须结合这段画面另判。'
  +'单帧只证明该时点，连续过程须有连续证据。遣词若另加了说话时机、语气或确定程度，在 evidence_boundary 核该行的画面、屏字或已听核的声音，指出证据能支持到哪一层。每组可同时有点醒处和重复处，也可以都空。'+editMarkFormat;
export const spokenEndingInstruction='只核两种受众实际听到的片尾邀请。新增口播内容必须有任务明确授权及材料依据；海报只核口播所引用的内容。原海报自带的其他文字不在本项里判定。只要求展示就额外念出，ending_speech 判 fix。';

export function spokenTeachingComparison(groups:readonly (SpokenGroup & {decision?:string})[],
  readback:readonly {unit_id:string;heard:string}[],
  references:readonly {confirmedDecisionId:string;comparison?:CreatorConfirmedReference['groups'][number]['comparison'];claimLimits?:readonly string[];phases:readonly {narration?:{text:string};picture?:string;source_range_seconds?:[number,number]}[]}[]=[],
  includePictures=false, decisions:readonly {confirmedDecisionId?:string;text:string}[]=[]){
  return groups.map(group=>{
    const reference=references.find(item=>group.decision&&item.confirmedDecisionId===group.decision);
    const confirmed=[...new Set(reference?.phases.flatMap(phase=>phase.narration?[phase.narration.text]:[])??[])];
    const registeredDecision=group.decision && decisions.find(item=>item.confirmedDecisionId===group.decision)?.text;
    const {decision:historicalDecision,...comparison}=reference?.comparison??{};
    return {unit_id:group.unit_id,current:group.lines.map(line=>line.narration),
      ...(includePictures&&(reference||registeredDecision)?{confirmedTeaching:{...comparison,
        ...(registeredDecision?{registeredDecision}:historicalDecision?{decision:historicalDecision}:{}),
        ...(reference?{windows:reference.phases,claimLimits:reference.claimLimits}:{})}}:{}),
      heard:readback.find(item=>item.unit_id===group.unit_id)?.heard,...(confirmed.length?{confirmed}:{})};
  });
}

function readerPhrases(group:SpokenGroup){
  return group.lines.map((line,lineIndex)=>creatorSpokenSentences(line.narration).map((sentence,sentenceIndex)=>
    creatorSpokenParts(sentence).map((text,index)=>{
      const [start,end]=spokenEditRange(sentence,{part:index+1});
      return {text,span:{line:lineIndex+1,sentence:sentenceIndex+1,start,end}};
    })));
}

export function spokenReaderMessage(groups:readonly SpokenGroup[],rule?:ProductionGeneration['spokenReview']) {
  if(rule==='three-layers-v5')return groups.map((group,index)=>{
    let choice=0;
    const choices=readerPhrases(group).map(line=>line.map(sentence=>sentence.map(()=>++choice)));
    return {group:index+1,transcript:group.lines.map(line=>line.narration).join('\n'),choices};
  });
  if(rule==='three-layers-v4')return groups.map((group,index)=>({group:index+1,
    phrases:readerPhrases(group).flat(2).map(({text,span},i)=>({line:span.line,choice:i+1,text}))}));
  return groups.map((group,index)=>({group:index+1,lines:group.lines.map(line=>line.narration)}));
}

export type SpokenReadingSource={unit_id:string; effectKey:string; ordinal:number; cues?:Array<{lineId:string;sentence:number;start:number;end:number}>};

export function spokenReaderDigest(groups:readonly SpokenGroup[],rule?:ProductionGeneration['spokenReview']){
  return digestValue({instruction:readerInstruction(rule),message:spokenReaderMessage(groups,rule),units:groups.map(group=>group.unit_id),
    ...(usesReplayEditing(rule)?{lines:groups.map(group=>group.lines.map(line=>line.narration))}:{})});
}

function readerInstruction(rule:ProductionGeneration['spokenReview']){
  if(rule==='three-layers-v5')return '你是第一次接触这些口播的达人。只凭听到的马来语用中文回答：你下次介绍产品时会怎样给自己的观众看？希望他们看过后能做什么、认出什么或判断什么？没听出来就直说。'+spokenReaderEditingTask+'先将每组 transcript 当作一段话连续读完，独立复述。把原话还让你多做的事也说出来。自己另外想到的拍法单独说明。若有让你留意到原本会错过的提示，读完再看 choices：按原稿每行、每句、每个小句的次序列出可选编号。在 notice_choices 选真正用到的编号；只有几个词起作用时可填 {choice:编号,words:[小句首词序号,末词序号]}，按空格从 1 数。没听出就留空。只返回 JSON 数组，每组一项 {group:序号,heard:"首次复述",notice_choices:[所选编号]}。';
  if(rule==='three-layers-v4')return spokenReaderTask+'按顺序读每组的马来语小句，先独立复述。如果某处确实让你留意到原本会错过的东西，在本组 notice_choices 选它的 choice 序号。只选亲自听出的提示。若只有其中几个词起作用，可以填 {choice:序号,words:[小句首词序号,末词序号]}，按空格从 1 数。没有就留空数组，毋须凑数。只返回 JSON 数组，每组一项 {group:序号,heard:"首次复述",notice_choices:[所选序号]}。';
  return rule==='three-layers-v3'?spokenReaderInstruction:previousReaderInstruction;
}

type SpokenWorksheet={opening?:{narration:string};copy?:readonly (SpokenGroup&{narrated:boolean})[];endings?:readonly {section_id:string;narration:string}[]};
export function spokenReviewGroups(sheet:SpokenWorksheet|undefined,whole:boolean){
  return [...(whole&&sheet?.opening?[{unit_id:'opening',lines:[sheet.opening]}]:[]),
    ...(sheet?.copy??[]).filter(group=>group.narrated&&group.lines.length),
    ...(whole?(sheet?.endings??[]).map(ending=>({unit_id:ending.section_id,lines:[ending]})):[])];
}

export function readingSources(groups:readonly SpokenGroup[],effectKey:string){
  return groups.map(({unit_id},ordinal)=>({unit_id,effectKey,ordinal}));
}

/** A historical review has no links. Recover only its one exact request, including the order and text of every group. */
export function recoverReadingSources(task:ProductionTask,reviewKey:string|undefined,transcript:readonly SpokenGroup[]){
  if(!reviewKey?.includes(':teaching-baseline:'))return [];
  const prefix=reviewKey.slice(0,reviewKey.indexOf(':teaching-baseline:'))+':blind-spoken:';
  const keys=Object.keys(task.effects).filter(key=>key.startsWith(prefix));
  const rule=task.input.blueprintGeneration?.spokenReview;
  if(keys.length!==1||!(keys[0]===prefix+spokenReaderDigest(transcript,rule)
    ||rule==='three-layers-v4'&&keys[0]===prefix+spokenReaderDigest(transcript,'three-layers-v3')))return [];
  return readingSources(transcript,keys[0]);
}

/** Project only the signed reader's answer, with the group ordering used in that request. */
export function panelSpokenReadings(task:ProductionTask,runs:readonly AgentRunRecord[],sources:readonly SpokenReadingSource[],reviewStartedAt:number){
  const readings=new Map<string,string>();
  for(const key of new Set(sources.map(source=>source.effectKey))){
    const match=/^copy_review:(?:initial|feedback):\d+:blind-spoken:([a-f0-9]{64})$/u.exec(key);
    const effect=task.effects[key];
    if(!match||effect?.kind!=='model'||effect.status!=='completed'||!Array.isArray(effect.result))continue;
    const groups=effect.result;
    if(!groups.every(group=>group&&typeof group.unit_id==='string'&&typeof group.heard==='string')
      ||new Set(groups.map(group=>group.unit_id)).size!==groups.length)continue;
    const run=selectAuthorSelfCheckReceipt(runs,task,effect.operationId,match[1],task.createdAt,false)?.run;
    // Every recorded event, including the verified terminal event, must already be sealed.
    if(!run||!Number.isFinite(reviewStartedAt)||!run.events.every(event=>
      Number.isFinite(event.createdAt)&&event.createdAt>=run.createdAt&&event.createdAt<reviewStartedAt))continue;
    try{
      const original=authorSelfCheckReceiptText(run);
      if(!original.verified)continue;
      const answers=readSpokenAnswers(original.text,groups,false);
      if(!answers.every((item,i)=>item.heard===groups[i].heard))continue;
      for(const source of sources.filter(source=>source.effectKey===key)){
        const answer=answers[source.ordinal];
        if(answer?.unit_id===source.unit_id)readings.set(source.unit_id,answer.heard);
      }
    }catch{/* An unavailable blind reading leaves the independent verdict readable. */}
  }
  return readings;
}

function selectedReaderSpans(group:SpokenGroup,selections:unknown):ProtectedSpokenSpan[] {
  if(!Array.isArray(selections))return [];
  const phrases=readerPhrases(group).flat(2);
  const spans:ProtectedSpokenSpan[]=[];
  for(const selection of selections){
    const choice=typeof selection==='number'?selection:selection?.choice;
    if(!Number.isSafeInteger(choice)||choice<1||choice>phrases.length)continue;
    const {span,text}=phrases[choice-1];
    let {start,end}=span;
    if(typeof selection==='object'&&selection.words!==undefined){
      try{
        const [a,b]=spokenEditRange(text,{words:selection.words});
        start=span.start+a;end=span.start+b;
      }catch{/* The reader selected this phrase even if its narrower word range cannot be bound. */}
    }
    if(!spans.some(s=>s.line===span.line&&s.sentence===span.sentence&&s.start===start&&s.end===end))
      spans.push({...span,start,end});
  }
  return spans;
}

export function readSpokenAnswers(text:string,groups:readonly SpokenGroup[],threeLayers:boolean,rule?:ProductionGeneration['spokenReview']):SpokenReading[] {
  const rows:unknown=JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/u,'$1'));
  if(!Array.isArray(rows)||rows.length!==groups.length)throw Error('spoken_readback_groups_incomplete');
  return groups.map((group,i)=>{
    const item=rows.find(row=>row?.group===i+1);
    if(typeof item?.heard!=='string'||!item.heard.trim())throw Error('spoken_readback_group_missing');
    if(threeLayers&&!hasReaderDecision(item.heard))throw Error('spoken_readback_decision_missing');
    return {unit_id:group.unit_id,heard:item.heard.trim(),...(usesReplayEditing(rule)?{protectedSpans:selectedReaderSpans(group,item.notice_choices)}:{})};
  });
}

export function editorSpokenReadback(reading:SpokenReading,lines:readonly {sentences:readonly string[]}[]|undefined,rule:ProductionGeneration['spokenReview']){
  const {unit_id,heard,protectedSpans}=reading;
  const noticed=[];
  for(const span of protectedSpans??[]){
    const sentence=lines?.[span.line-1]?.sentences[span.sentence-1];
    if(!sentence)continue;
    const quote=sentence.slice(span.start,span.end);
    if(rule==='three-layers-v5'){
      // The same words can occur twice, even within one sentence. Pass the position the reader chose.
      const first=(sentence.slice(0,span.start).match(/\S+/gu)?.length??0)+1;
      const last=first+(quote.match(/\S+/gu)?.length??0)-1;
      noticed.push({line:span.line,sentence:span.sentence,words:[first,last],quote});
    }else noticed.push(quote);
  }
  return {unit_id,heard,...(noticed.length?{noticed}:{})};
}

/** A fresh, text-only reader. The later comparison can cite this receipt but cannot rewrite it. */
export async function readSpokenGroups(task:ProductionTask,stage:StageContext,groups:readonly SpokenGroup[]){
  const rule=task.input.blueprintGeneration?.spokenReview;
  const message=spokenReaderMessage(groups,rule);
  const threeLayers=usesThreeTeachingLayers(rule);
  const instructions=readerInstruction(rule);
  const digest=spokenReaderDigest(groups,rule);
  const backend=task.input.authorBackend??'api',author=task.input.author;
  return stage.effect('model','blind-spoken:'+digest,async operationId=>{
    const run=createRun({id:operationId,userInputDigest:digest,projectId:task.projectId,sessionGeneration:await currentAgentSessionGeneration(task.projectId),
      backend,provider:author.provider,model:author.model,askOnly:true,context:{productionTaskId:task.taskId,stage:'blind_spoken_readback'}});
    await flushRunPersistence(run);
    let submitted=false;
    await executeRun(run,{backend,provider:author.provider,model:author.model,origin:author.origin,openAiApiMode:author.apiMode,tools:[],cacheMode:'short',
      ...(backend==='codex'?{localProductionCodex:true as const}:{}),instructions,
      messages:[{role:'user',content:JSON.stringify(message)}],maxOutputTokens:2000,autonomousAcceptance:false,maxAcceptanceIterations:1,
      host:{signal:stage.signal,maxTurns:1,deadlineAt:productionWorkDeadline(task),
        async beforeRequest(){if(submitted)throw Error('spoken_readback_already_submitted');submitted=true;},
        async execute(){throw Error('spoken_readback_has_no_tools');}}});
    if(run.status!=='completed')throw Error(run.error??'spoken_readback_incomplete');
    return readSpokenAnswers(authorSelfCheckText(run.events),groups,threeLayers,rule);
  },async operationId=>{
    const {runs}=await loadAgentRuntimeSidecar(task.projectId);
    const saved=selectAuthorSelfCheckReceipt(runs,task,operationId,digest,task.createdAt,false)?.run;
    if(!saved)throw Error('spoken_readback_receipt_missing');
    const receipt=authorSelfCheckReceiptText(saved);
    if(!receipt.verified)throw Error('spoken_readback_receipt_unverified');
    return readSpokenAnswers(receipt.text,groups,threeLayers,rule);
  });
}
