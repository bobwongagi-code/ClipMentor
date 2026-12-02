import {hasReaderDecision} from '../../src/clipmentor/teaching-layers';
import type {CreatorConfirmedReference} from './production-creator-quality';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';
import {loadAgentRuntimeSidecar} from '../../src/persist/agentRuntimeStore';
import {executeRun} from '../agent-runs/executor';
import {createRun,flushRunPersistence} from '../agent-runs/store';
import {digestValue} from '../agent-runs/store-values';
import {authorSelfCheckReceiptText,authorSelfCheckText,selectAuthorSelfCheckReceipt} from './production-author-self-check';
import {productionWorkDeadline} from './production-shared-clock';
import type {ProductionTask,StageContext} from './production-task';

type SpokenGroup={unit_id:string;lines:readonly {narration:string}[]};
export const spokenReaderInstruction='你是第一次接触这些口播的达人。每组只根据听到的马来语，用中文复述你学到了什么，下一条会据此作哪个具体拍摄选择。区分原句明确说的、你自己推测的。若听到的是片头或片尾，只复述听到的事实或邀请。听不出选镜依据时直说；保留说话人是在描述原作者、指导听众还是介绍产品的区别。只返回 JSON 数组，每组一项 {group:序号,heard:"复述"}。';

export const spokenComparisonInstruction='对照每组的 heard（封存复述）、current（这次实际听到的原句）和 confirmed（如有，同源人审原句）。逐条找出确认稿教过的拍摄选择，例如按什么条件选镜、镜头怎样组织、构图能让人判断什么。用当前口播原句核对各项是否仍能学到。听者自己补的做法、在附图中猜到的动作不能给口播加分。一个选择讲清不能替另一个选择得分。在 teaching_readback 的理由写明保住和丢掉的具体选择。遗漏影响下一条怎么拍时判 fix；有证据的等价表达可通过。画面另核，单帧能证明构图，运动要有过程证据。';
export const spokenEndingInstruction='分别核对两种受众的实际邀请。海报能证明条件真实。新增口播商业条件还须能指到本任务明确要求念出的原话。只要求展示就额外念出，ending_speech 判 fix；明确要求口播且有材料支持，允许报出。';

export function spokenTeachingComparison(groups:readonly (SpokenGroup & {decision?:string})[],
  readback:readonly {unit_id:string;heard:string}[],
  references:readonly {confirmedDecisionId:string;comparison?:CreatorConfirmedReference['groups'][number]['comparison'];claimLimits?:readonly string[];phases:readonly {narration?:{text:string};picture?:string;source_range_seconds?:[number,number]}[]}[]=[],
  includePictures=false, decisions:readonly {confirmedDecisionId?:string;text:string}[]=[]){
  return groups.map(group=>{
    const reference=references.find(item=>group.decision&&item.confirmedDecisionId===group.decision);
    const confirmed=[...new Set(reference?.phases.flatMap(phase=>phase.narration?[phase.narration.text]:[])??[])];
    return {unit_id:group.unit_id,current:group.lines.map(line=>line.narration),
      ...(includePictures&&reference?{confirmedTeaching:{...reference.comparison,
        registeredDecision:decisions.find(item=>item.confirmedDecisionId===group.decision)?.text,
        windows:reference.phases,claimLimits:reference.claimLimits}}:{}),
      heard:readback.find(item=>item.unit_id===group.unit_id)?.heard,...(confirmed.length?{confirmed}:{})};
  });
}

export function spokenReaderMessage(groups:readonly SpokenGroup[]) {
  return groups.map((group,index)=>({group:index+1,lines:group.lines.map(line=>line.narration)}));
}

function readAnswers(text:string,groups:readonly SpokenGroup[],threeLayers:boolean) {
  const rows:unknown=JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/u,'$1'));
  if(!Array.isArray(rows)||rows.length!==groups.length)throw Error('spoken_readback_groups_incomplete');
  return groups.map(({unit_id},i)=>{
    const item=rows.find(row=>row?.group===i+1);
    if(typeof item?.heard!=='string'||!item.heard.trim())throw Error('spoken_readback_group_missing');
    if(threeLayers&&!hasReaderDecision(item.heard))throw Error('spoken_readback_decision_missing');
    return {unit_id,heard:item.heard.trim()};
  });
}

/** A fresh, text-only reader. The later comparison can cite this receipt but cannot rewrite it. */
export async function readSpokenGroups(task:ProductionTask,stage:StageContext,groups:readonly SpokenGroup[]){
  const message=spokenReaderMessage(groups);
  const threeLayers=task.input.blueprintGeneration?.spokenReview==='three-layers-v1';
  const digest=digestValue({instruction:spokenReaderInstruction,message,units:groups.map(group=>group.unit_id)});
  const backend=task.input.authorBackend??'api',author=task.input.author;
  return stage.effect('model','blind-spoken:'+digest,async operationId=>{
    const run=createRun({id:operationId,userInputDigest:digest,projectId:task.projectId,sessionGeneration:await currentAgentSessionGeneration(task.projectId),
      backend,provider:author.provider,model:author.model,askOnly:true,context:{productionTaskId:task.taskId,stage:'blind_spoken_readback'}});
    await flushRunPersistence(run);
    let submitted=false;
    await executeRun(run,{backend,provider:author.provider,model:author.model,origin:author.origin,openAiApiMode:author.apiMode,tools:[],cacheMode:'short',
      ...(backend==='codex'?{localProductionCodex:true as const}:{}),instructions:spokenReaderInstruction,
      messages:[{role:'user',content:JSON.stringify(message)}],maxOutputTokens:2000,autonomousAcceptance:false,maxAcceptanceIterations:1,
      host:{signal:stage.signal,maxTurns:1,deadlineAt:productionWorkDeadline(task),
        async beforeRequest(){if(submitted)throw Error('spoken_readback_already_submitted');submitted=true;},
        async execute(){throw Error('spoken_readback_has_no_tools');}}});
    if(run.status!=='completed')throw Error(run.error??'spoken_readback_incomplete');
    return readAnswers(authorSelfCheckText(run.events),groups,threeLayers);
  },async operationId=>{
    const {runs}=await loadAgentRuntimeSidecar(task.projectId);
    const saved=selectAuthorSelfCheckReceipt(runs,task,operationId,digest,task.createdAt,false)?.run;
    if(!saved)throw Error('spoken_readback_receipt_missing');
    const receipt=authorSelfCheckReceiptText(saved);
    if(!receipt.verified)throw Error('spoken_readback_receipt_unverified');
    return readAnswers(receipt.text,groups,threeLayers);
  });
}
