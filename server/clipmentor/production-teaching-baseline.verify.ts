import {readProductionRepairContext} from './production-repair-state';
import {creatorFilmQuestions,creatorGroupQuestions} from '../../src/clipmentor/creator-teaching-quality';
import assert from 'node:assert/strict';
import { mkdir,mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer,type RequestListener } from 'node:http';
import { execFileSync } from 'node:child_process';
import fixture from './fixtures/judydoll-teaching-baseline-r9.json';
import narrationCounterexample from './fixtures/judydoll-final-narration-v3-d00da4d8.json';
import selectionFixture from './fixtures/judydoll-teaching-selection.json';
import exemplars from './fixtures/exemplar-teaching-comparison-20261121.json';
import humanTeachingCalibration from './fixtures/human-teaching-calibration.json';
import greenMakesFirstCopy from './fixtures/green-makes-g3-first-copy.json';
import greenMakesReviewExcerpts from './fixtures/green-makes-g3-review-excerpts.json';
import teachingPurpose from '../../src/agent/skills/clipmentor/references/teaching-purpose.json';
import accepted from '../../src/clipmentor/fixtures/production-saved-projects-20261028.json';
import { projectDoc } from '../external-agent/offline-runtime.verify-fixtures';
import { digestValue } from '../agent-runs/store-values';
import type { ProjectDoc } from '../../src/editor/types';
import type { AnalysisEvidence,ClipMentorAnalysis } from '../../src/clipmentor/analysis';
import type { SourceBreakdown } from '../../src/clipmentor/source-breakdown';
import type { ProductionInput,ProductionTask } from './production-task';
import { confirmedOpeningResultsMatch,deliveryReview,type DeliverySection } from '../../src/clipmentor/delivery-sections';

// Use an independent saved project to check that options follow actual playback order.
{
 const {earlierPlayback,sameGroupPlayback}=await import('./production-review-evidence');
 const analysis=structuredClone(fixture);
 const groups=analysis.blueprint;
 for(const group of groups){
  const plan=group.internal_review[group.internal_review.current_picture_plan];
  for(const phase of plan.phases)if(phase.mode==='original'){
   phase.segment_ids=analysis.source_breakdown.units.find(unit=>unit.unit_id===group.unit_id)!.original_segment_ids;
  }
 }
 const doc={clipMentorAnalysis:{...analysis,audit:[]}} as unknown as ProjectDoc;
 const menus=earlierPlayback(doc);
 const opening=groups[0].unit_id, middle=groups[1].unit_id, last=groups[2].unit_id;
 assert(Object.values(menus[opening]).flat().every(option=>!option.source_unit));
 const lastLine=Object.keys(menus[last])[0];
 const choices=menus[last][lastLine];
 assert.deepEqual([...new Set(choices.flatMap(option=>option.source_unit?[option.source_unit]:[]))],[opening,middle]);
 const previous=sameGroupPlayback(menus)[last][lastLine];
 assert.deepEqual(choices.slice(0,previous.length),previous,'old choices retain their numbers');
 const first=groups[0].internal_review;
 const original=first[first.current_picture_plan].phases.find(phase=>phase.mode==='original')!;
 const mid=groups[1].internal_review;
 const midPlan=mid[mid.current_picture_plan],reg=analysis.source_breakdown.units.find(unit=>unit.unit_id===middle)!;
 const copiedSegments=[...reg.original_segment_ids,...original.segment_ids];
 const duplicateDoc=structuredClone(doc);
 const duplicate=duplicateDoc.clipMentorAnalysis!;
 duplicate.source_breakdown!.units.find(unit=>unit.unit_id===middle)!.original_segment_ids=copiedSegments;
 const duplicatePlan=duplicate.blueprint[1].internal_review as typeof mid;
 duplicatePlan[duplicatePlan.current_picture_plan].phases=[structuredClone(original),...midPlan.phases];
 const repeated=earlierPlayback(duplicateDoc)[last][lastLine].filter(ref=>ref.frame===15);
 assert.deepEqual(repeated.map(ref=>ref.source_unit),[opening,middle],'the same frame played twice retains both origins');
 const requested=new Set([15]);
 assert(earlierPlayback(doc,requested)[last][lastLine].some(ref=>ref.source_unit===opening&&ref.frame===15));
 original.source_asset_id='different-asset';
 assert(!earlierPlayback(doc,requested)[last][lastLine].some(ref=>ref.source_unit===opening));
 assert(!earlierPlayback(doc)[last][lastLine].some(option=>option.source_unit===opening),'a matching time in a different asset cannot be cited');
 original.source_asset_id=analysis.source.asset_id;
 original.source_range_seconds=[0,0.25];
 assert(!earlierPlayback(doc)[last][lastLine].some(option=>option.source_unit===opening&&option.seconds>=0.25),'a registered but unplayed frame cannot cross groups');
 assert(!earlierPlayback(doc,requested)[last][lastLine].some(ref=>ref.source_unit===opening),'a saved frame outside the cut stays out of the menu');
 groups.reverse();
 assert(!earlierPlayback(doc,requested)[last][lastLine].some(ref=>ref.source_unit),'the expanded lookup respects actual edit order');
 assert(Object.values(earlierPlayback(doc)[last]).flat().every(option=>!option.source_unit),'later playback cannot supply an earlier citation');
}

const path=await mkdtemp(join(tmpdir(),'teaching-baseline-'));
const prior=process.env.OPENCHATCUT_DATA_DIR,realFetch=globalThis.fetch;
process.env.OPENCHATCUT_DATA_DIR=path;
let calls:string[]=[];
let analysisCorrection:SourceBreakdown|undefined;
let failedAfterAnalysisReadback: { revision?:number }|undefined;
let resumeAnalysisTaskId:string|undefined;
let rejectSupplement:false|'small'|'archived'=false;
let supplementArchiveId:string|undefined;
let reviewAction:'repeat'|'reject-paraphrase'|undefined;
let narrationAction:'missing'|'wrong-quote'|'missing-basis'|'same-finding'|'missing-criterion'|'new-criterion'|'partial-criterion'|'no-claim-quote'|'bare-unit'|'cited-fact'|'cited-teaching'|undefined;
let relationshipMiss:{reason:string;paired:boolean}|undefined;
const unauthorizedScreenLabel='Jaminan RM1000 untuk setiap pencipta';
let wholeFilmAction:'missing'|'omission'|'selection-omission'|undefined;
let unexpectedInitialFeedbackScope=false;
let attachedPictureVerdict: 'fix'|'ok'|undefined;
let panelRequest:RequestListener|undefined;
const authorPrompts=new Map<string,string>();
const independentPrompts:string[]=[];
let captureFirstListening:string[]|undefined;
let captureFirstCopy:string[]|undefined;
const draftLine={id:'fixture-line',point_ids:['fixture-point'],narration_ms:'Berus ini menyentuh sisi hidung.',
 caption_lines:['Berus ini menyentuh sisi hidung.'],zh:'刷子碰到鼻侧。',source_seconds:[0,4.5],labels:[]};
const firstDraft={source_candidate_id:null,candidate_id:'script_candidate_first',plan_id:'picture_plan_first',
 line_guidance:'回看同组原片。',lines:[draftLine],plan:{
  phases:[
   {mode:'original',source_range_seconds:[0,4.5],picture:'保留原片',evidence_ids:['fixture-visual']},
   {mode:'explanation',line_id:draftLine.id,source_range_seconds:[0,4.5],picture:'回看本组',evidence_ids:['fixture-visual'],
    context_source_ranges:[{segment_id:'fixture-segment',source_range_seconds:[0,4.5],purpose:'本组证据'}]},
  ],
  viewer_stage_cues:{original:{text:'Video asal',enter:'原片开始时',exit:'原片结束时'},
   revisit:[{line_ids:[draftLine.id],text:'Ulasan',enter:'解说开始时',exit:'解说结束时'}]},
  selected_narration:[draftLine],
 }};
let draftAttempt:{
 creator?:boolean;
 projected?:'save'|'interrupted'|'superseded'|'repeat';
 concurrentSave?:()=>Promise<void>;
 change?:Record<string,unknown>;
 receipts:Array<{ok?:boolean;saved?:boolean;revision?:number;error?:string;code?:string;instruction?:string;
  rows?:Array<{state:string;shot_ms?:string}>;storyboardComplete?:boolean}>;
 skillText?:string;
}|undefined;
const host=createServer(async(req,res)=>{
 if(panelRequest&&req.url?.startsWith('/api/clipmentor/production-task?')){
  panelRequest(req,res);return;
 }
 const chunks:Buffer[]=[];
 for await(const chunk of req)chunks.push(Buffer.from(chunk));
 const body=JSON.parse(Buffer.concat(chunks).toString()) as {messages:Array<{role:string;content:string}>;
  tools?:Array<{function:{name:string;description:string}}>};
 const user=body.messages.find(message=>message.role==='user')!;
 const data=JSON.parse(typeof user.content==='string'?user.content:
  (user.content as Array<{type:string;text:string}>).filter(part=>part.type==='text').at(-1)!.text);
 const stream=()=>{
  res.writeHead(200,{'content-type':'text/event-stream'});
  return (delta:unknown,finish_reason:string|null)=>res.write('data: '+JSON.stringify({id:'teaching-check-fixture',
   object:'chat.completion.chunk',created:0,model:'baseline-fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n');
 };
 if(captureFirstListening){
  captureFirstListening.push(JSON.stringify(body));
  const send=stream();
  const response=Array.isArray(data)
   ?data.map(item=>({group:item.group,heard:'我只听出了先后，还没听出下一条怎么改。',notice_choices:[]}))
   :{capture:'finished'};
  send({role:'assistant',content:JSON.stringify(response)},null);send({},'stop');
  res.end('data: [DONE]\n\n');return;
 }
 if(!data.units||!data.purpose){
  if(data.stage==='blueprint')captureFirstCopy?.push(JSON.stringify(body));
  if(['analysis','blueprint'].includes(data.stage)&&!authorPrompts.has(data.stage)){
   authorPrompts.set(data.stage,JSON.stringify(body.messages));
  }
  if(data.stage==='blueprint'&&draftAttempt){
   calls.push('draft');
   const returned=body.messages.filter(message=>message.role==='tool');
   const previous=returned.at(-1);
   const interruption=draftAttempt.projected==='interrupted'||draftAttempt.projected==='superseded';
   if(interruption&&returned.length===4){
    draftAttempt.receipts.push(JSON.parse(previous!.content));
    await draftAttempt.concurrentSave?.();
    res.writeHead(400,{'content-type':'application/json'});
    res.end(JSON.stringify({error:{message:'Fixture interrupted after a durable first-copy write'}}));
    return;
   }
   const send=stream();
   const write={action:'set_copy_candidate',id:'fixture-group',record:firstDraft};
   let tool:{name:string;args:Record<string,unknown>}|undefined;
   if(draftAttempt.projected){
    assert.equal(data.firstCopyGroups[0].group,1);
    const system=body.messages.filter(m=>m.role==='system').map(m=>m.content).join('\n');
    if(draftAttempt.projected==='save'){
     assert.match(data.goal,/逐组保存口播和逐句画面/);
     assert.equal(data.narrationBrief.groups[0].registrationIssues,undefined);
     assert.deepEqual(data.narrationBrief.groups[0].buyerQuestions,[{point_id:'fixture-point',question:'观察修容位置',
      teachingQuestion:'为什么这一镜能让买家分辨刷子落在鼻侧哪一处？'}]);
     assert.equal(data.narrationBrief.groups[0].teachingDecision,undefined);
     assert.equal(data.narrationBrief.groups[0].picturePlan,undefined);
     assert.equal(data.teachingPresentation.groups[0].picturePlan.choice,'按鼻侧定位刷头');
     assert.equal(data.teachingPhasePalette,undefined);
     assert(!system.includes('## Editable execution'));
     assert.match(system,/Speak to a fellow creator/);
     assert.match(system,/有带货经验的同行看到这里，此刻你会提醒她什么/);
     assert.match(system,/需要称呼买家时用 pembeli/);
     assert.doesNotMatch(system,/do not turn the body into filming commands/);
     const expectedLesson={unit_id:'fixture-group',omission_loss:'少学怎样给刷头的位置留一个脸部参照',
      buyerQuestions:[{point_id:'fixture-point',question:'观察修容位置',teachingQuestion:'为什么这一镜能让买家分辨刷子落在鼻侧哪一处？'}]};
     const receivedLesson=data.narrationBrief.groups[0];
     assert.deepEqual(receivedLesson,expectedLesson);
     assert.throws(()=>assert.deepEqual({...receivedLesson,omission_loss:receivedLesson.omission_loss+data.teachingPresentation.groups[0].picturePlan.choice},expectedLesson),
      {name:'AssertionError'},'mixing picture instructions into an existing teaching field must fail even without an extra key');
     assert.match(system,/把执行镜头的说明放进画面安排/);
     assert.match(system,/主讲口播回应本点的 teachingQuestion/);
     assert.doesNotMatch(system,/按 narrationBrief 本组的拍摄选择写口播/);
    }else{
     assert.match(data.goal,/短镜头按什么选/);
     assert.match(system,/按 narrationBrief 本组的拍摄选择写口播/);
    }
    assert.match(data.deliveryRequirements.instructions,/只有制作任务明确要求口播报出时/);
    const saveTool=body.tools?.find(tool=>tool.function.name==='revise_clipmentor_analysis');
    assert.equal(saveTool?.function.description.includes('directions for the editor in phases[].picture'),draftAttempt.projected==='save');
    assert.match(saveTool?.function.description??'',/label_choice: For a named demonstration.*chosen sentence/);
    assert.doesNotMatch(JSON.stringify([data.goal,data.revisitPlanning,data.teachingPresentation,data.creatorEditRubric,
      data.sourceObservationPlan,data.narrationBrief?.instruction,data.selectionAdviceInstruction,
      data.creatorQuality?.instruction,data.creatorQuality?.narration_relationships?.instruction]),
    /viewer_stage_cues|context_source_ranges|creator_conclusion_line_id|source_candidate_id|script_candidate_|picture_plan_|observe_clipmentor_source_video/,
    'first-copy instructions use the current author contract');
    const group=data.firstCopyGroups[0];
    const cue={text:'Ulasan',enter:'切入时显示',exit:'讲解结束时收起'};
    const choice=group.windows.find((item:{original:boolean;explanation:boolean})=>item.original&&item.explanation).choice;
    const detail=group.windows.find((item:{seconds:number[]})=>item.seconds[0]===0&&item.seconds[1]===3.5).choice;
    const still=group.windows.find((item:{seconds:number[];detail_only?:string})=>item.detail_only==='still'&&item.seconds[0]===.5);
    if(draftAttempt.projected!=='repeat')assert(still,'offer the actual registered frame as a numbered still');
    const record={lines:[{narration_ms:draftLine.narration_ms,zh:draftLine.zh,point_choices:[1],cue,
     labels:['Sisi hidung','Pipi'],labels_zh:['鼻侧','脸颊']}],
     phases:[{window_choice:choice,picture:'保留原片'},
      {window_choice:choice,picture:'回看同框中的鼻侧和刷子',sentence:1,
       detail:[{window_choice:detail,purpose:'刷子和鼻侧同框，别提前覆盖脸颊',label_choice:1},
        ...(still?[{window_choice:still.choice,purpose:'定格看脸颊区域',label_choice:2}]:[])]}],
     original_cue:{...cue,text:'Video asal'},conclusion_sentence:1,line_guidance:firstDraft.line_guidance};
    if(previous)draftAttempt.receipts.push(JSON.parse(previous.content));
    if(draftAttempt.projected!=='repeat'&&returned.length===0){
     assert.match(data.deliveryRequirements.storyboardDocument.instruction,/storyboard_row.*最多 2 张.*assetId 由宿主填写/);
     tool={name:'read_clipmentor_analysis',args:{view:'storyboard',boardPart:'draft_rows'}};
    }else if(draftAttempt.projected!=='repeat'&&returned.length===1){
     assert.equal(draftAttempt.receipts[0].rows?.[0]?.state,'needs_copy');
     assert.match(draftAttempt.receipts[0].instruction??'',/最多 2 张/);
     tool={name:'edit_asset',args:{action:'update',assetId:1,storyboard_row:{row:1,frame_choices:[1,2,3]}}};
    }else if(draftAttempt.projected!=='repeat'&&returned.length===2){
     assert.equal(draftAttempt.receipts[1].code,'storyboard_row_frame_limit');
     assert.match(draftAttempt.receipts[1].error??'',/本次选了 3 张.*assetId 由宿主填写/);
     tool={name:'edit_asset',args:{action:'update',storyboard_row:{row:1,shot_ms:'Berus dekat hidung.'}}};
    }else if(draftAttempt.projected!=='repeat'&&returned.length===3||!previous||draftAttempt.projected==='repeat'&&returned.length===1){
     const alias=returned.length===0?'script_candidate_id':'picture_plan_id';
     tool={name:'revise_clipmentor_analysis',args:{action:'set_copy_candidate',group:1,
      record:draftAttempt.projected==='repeat'?{...record,[alias]:'untrusted'}:record}};
    }
   }else if(draftAttempt.creator){
    assert(data.creatorQuality);
    if(!previous)tool={name:'load_skill',args:{name:'clipmentor',file:'references/creator-teashell.json'}};
    else if(returned.length===1){
     draftAttempt.skillText=previous.content;
     tool={name:'read_clipmentor_references',args:{kind:'evidence'}};
    }else if(returned.length===2){
     const selection=JSON.parse(previous.content).choices.find((item:{id:string})=>item.id==='fixture-visual').selection;
     tool={name:'revise_clipmentor_analysis',args:{...write,actor:data.actor,expectedRevision:data.revision,reason:'验证计划与首稿绑定',
      record:{...firstDraft,plan:{...firstDraft.plan,creator_conclusion_line_id:draftLine.id,
       phases:firstDraft.plan.phases.map(phase=>({...phase,evidence_ids:[selection]}))}}}};
    }else draftAttempt.receipts.push(JSON.parse(previous.content));
   }else if(!previous){
    tool={name:'load_skill',args:{name:'clipmentor',file:'references/pre-edit-analysis.md',limit:48001}};
   }else{
    if(returned.length===1)draftAttempt.skillText=previous.content;
    else draftAttempt.receipts.push(JSON.parse(previous.content));
    const change=draftAttempt.change;
    if(returned.length===1||returned.length===2&&change){
     const expectedRevision=returned.length===1?data.revision:draftAttempt.receipts[0].revision??data.revision;
     tool={name:'revise_clipmentor_analysis',args:{...(returned.length===1&&change?change:write),
      actor:data.actor,expectedRevision,reason:'假服务检查基线与首稿保存'}};
    }
   }
   if(tool){
    send({role:'assistant',tool_calls:[{index:0,id:'call_draft_'+returned.length,type:'function',
     function:{name:tool.name,arguments:JSON.stringify(tool.args)}}]},null);
    send({},'tool_calls');
   }else{
    send({role:'assistant',content:'本地写稿夹具结束。'},null);send({},'stop');
   }
   res.end('data: [DONE]\n\n');return;
  }
  if(data.stage==='analysis'&&analysisCorrection){
   calls.push('analysis');
   const toolReplies=body.messages.filter(message=>message.role==='tool');
   if(failedAfterAnalysisReadback&&toolReplies.length===2){
    const readback=JSON.parse(toolReplies.at(-1)!.content);
    failedAfterAnalysisReadback.revision=readback.revision;
    res.writeHead(502,{'content-type':'application/json'});
    res.end(JSON.stringify({error:{message:'Fixture transport failed after the author read back the analysis'}}));
    return;
   }
   const send=stream();
   if(failedAfterAnalysisReadback&&toolReplies.length===1){
    assert.equal(JSON.parse(toolReplies[0].content).ok,true);
    send({role:'assistant',tool_calls:[{index:0,id:'call_readback',type:'function',function:{
     name:'read_clipmentor_analysis',arguments:JSON.stringify({view:'source_breakdown',unitId:'fixture-group'}),
    }}]},null);
    send({},'tool_calls');
   }else if(rejectSupplement&&toolReplies.length===1){
    const status='operator_provided_not_independently_verified';
    const evidence=rejectSupplement==='small'?[
     {kind:'operator_supplied',status,source_ids:[]},
    ]:Array.from({length:100},(_,i)=>({evidence_id:'image-row-'+i,kind:'operator_supplied',status,
     text:'Refers to a non-image asset',source_ids:['video-fixture-id'],supporting_evidence_ids:[]}));
    if(rejectSupplement==='archived')evidence[0]={...evidence[0],evidence_id:'api_key:fixture-standin'};
    const args={action:'append',expectedRevision:data.revision+1,reason:'补充已上传图片说明',
     actor:{operator:'fixture',executor:'builtin_api_agent',instruction:'核对素材',identity:'local_declared_not_authenticated'},
     records:{evidence}};
    send({role:'assistant',tool_calls:[{index:0,id:'call_supplement',type:'function',function:{name:'revise_clipmentor_analysis',arguments:JSON.stringify(args)}}]},null);
    send({},'tool_calls');
   }else if(rejectSupplement==='archived'&&toolReplies.length===2){
    const receipt=JSON.parse(toolReplies.at(-1)!.content);
    assert.equal(receipt.archived,true);
    assert.match(receipt.error,/source_ids:.*nothing changed/);
    assert(!receipt.error.includes('fixture-standin'));
    supplementArchiveId=receipt.artifactId;
    send({role:'assistant',tool_calls:[{index:0,id:'call_details',type:'function',function:{name:'read_agent_artifact',
     arguments:JSON.stringify({artifactId:supplementArchiveId,pointer:'/evidence_issues/99'})}}]},null);
    send({},'tool_calls');
   }else if(toolReplies.length){
    if(rejectSupplement==='archived')assert.equal(JSON.parse(JSON.parse(toolReplies.at(-1)!.content).content).evidence_id,'image-row-99');
    send({role:'assistant',content:'已保存教学选题。'},null);send({},'stop');
   }else{
    const args={action:'set_source_breakdown',expectedRevision:data.revision,record:analysisCorrection,reason:'按现场原片证据修订购买关注与作用',
     actor:{operator:'fixture',executor:'builtin_api_agent',instruction:'用户要求修正教学方向',identity:'local_declared_not_authenticated'}};
    send({role:'assistant',tool_calls:[{index:0,id:'call_baseline',type:'function',function:{name:'revise_clipmentor_analysis',arguments:JSON.stringify(args)}}]},null);
    send({},'tool_calls');
   }
   res.end('data: [DONE]\n\n');return;
  }
  calls.push('author');
  res.writeHead(400,{'content-type':'application/json'});
  res.end(JSON.stringify({error:{message:'author transport reached; fixture stops here'}}));
  return;
 }
 calls.push('baseline');
 independentPrompts.push(JSON.stringify(body.messages));
 const fail=data.units[0].points[0].teaching_question===fixture.source_breakdown.points[0].teaching_question.normalize('NFKC');
 const mainPoint=data.units.flatMap((unit:any)=>unit.points).find((point:any)=>point.role==='primary');
 const mainEvidence=data.evidence.find((entry:any)=>mainPoint?.teaching_basis?.evidence_ids.includes(entry.id));
 const missingEvidenceId=wholeFilmAction==='omission'?'fixture-unselected-result':wholeFilmAction==='selection-omission'?'V-hook':undefined;
 const wholeEvidence=missingEvidenceId?data.evidence.find((entry:any)=>entry.id===missingEvidenceId):mainEvidence;
 const criterion=(question:string)=>({question,status:'ok',answer:'用同框关系说明刷子落点。'});
 const allowed=(keys:readonly string[])=>keys.filter(key=>Object.hasOwn(data.creatorWorksheet.questions,key));
 const unsupportedLabel=(unitId:string)=>data.creatorWorksheet?.copy?.find((copy:any)=>copy.unit_id===unitId)
  ?.screenText?.find((line:any)=>line.labels.includes(unauthorizedScreenLabel));
 const verdict={
  ...(data.creatorWorksheet?{creator_checks:{
   film:allowed([...creatorFilmQuestions,'stage_visual']).map(criterion),
   groups:data.creatorWorksheet.groups.map((group:any)=>({unit_id:group.unit_id,checks:allowed([...creatorGroupQuestions,'evidence_boundary','copy_form','picture_support']).map(question=>
    question==='evidence_boundary'&&unsupportedLabel(group.unit_id)
     ?{question,status:'fix',line_id:unsupportedLabel(group.unit_id).line_id,answer:'新增画面承诺没有任务授权：'+unauthorizedScreenLabel}:
    question==='narration_why'&&relationshipMiss?{question,status:'fix',answer:relationshipMiss.reason}:
    question==='picture_support'&&attachedPictureVerdict?{...criterion(question),status:attachedPictureVerdict,frame_index:1}:criterion(question)),
    analogy:{status:'ok',answer:'同框给出当前落点的参照。',evidence_id:group.analogy.evidence_ids[0]},
    ...(data.creatorWorksheet.copy?.length&&attachedPictureVerdict!=='fix'
     ?{conclusion_line_id:data.creatorWorksheet.copy.find((copy:any)=>copy.unit_id===group.unit_id)?.conclusion}:{})})),
  }}:{}),
  ...(data.confirmedDecisions?{confirmed_teaching_checks:data.confirmedDecisions.map((decision:any)=>({
   id:decision.confirmedDecisionId,status:'covered',reason:'选题仍由原片证据支持。',
   unit_id:data.units.find((unit:any)=>unit.points.some((point:any)=>point.point_id===mainPoint.point_id)).unit_id,
   point_id:mainPoint.point_id,evidence_id:mainEvidence.id,
  }))}:{}),
  ...(unexpectedInitialFeedbackScope?{feedback_scope:'baseline'}:data.feedback?{feedback_requires_baseline:fail}:{}),summary:'ok',
  ...(data.pointReview&&wholeFilmAction!=='missing'?{whole_film:{
   status:missingEvidenceId?'fix':'ok',main_point_id:mainPoint.point_id,
   focus:'在相同参照下判断落点或关系',alternative:'单独解释包装和产品辨认',
   reason:missingEvidenceId?'原片另有买家需要的结果，逐个动作成立仍不能替代这段解释。':'该组选点比单独介绍产品更能回答具体购买疑问。',
   evidence_id:wholeEvidence.id,source_quote:wholeEvidence.text,
   affected_unit_ids:missingEvidenceId?[data.units[0].unit_id]:[],
  }}:{}),
  ...(data.narrationTargets?.length&&narrationAction!=='missing'?{narration_checks:data.narrationTargets.map((target:any)=>{
   const chosen=data.creatorWorksheet?.copy?.find((group:any)=>group.unit_id===target.unit_id&&group.required_relationship)?.conclusion;
   const line=target.lines.find((item:any)=>item.line_id===chosen)??target.lines[0];
   const point=data.units.find((unit:any)=>unit.unit_id===target.unit_id).points.find((item:any)=>item.point_id===target.point_id);
   const criterion=(field:'connection'|'claim_limit')=>narrationAction==='missing-criterion'?{}:{baseline_criterion:{
    field,quote:narrationAction==='new-criterion'?'必须在开场报出鼻侧颜色。':
     narrationAction==='partial-criterion'?point.teaching_basis[field].slice(0,5):point.teaching_basis[field]}};
   if(chosen&&relationshipMiss?.paired)return {unit_id:target.unit_id,point_id:target.point_id,status:'fix',
    reason:relationshipMiss.reason,...criterion('connection')};
   if(data.selection&&line?.narration===selectionFixture.inferenceDraft)return {unit_id:target.unit_id,point_id:target.point_id,
    status:'fix',line_id:line.line_id,quote:line.narration,reason:'把吸引观众的剪辑动机写成了已观察的事实。',...criterion('claim_limit')};
   if(narrationAction==='no-claim-quote')return {unit_id:target.unit_id,point_id:target.point_id,
    status:'fix',reason:'口播把结果归给具体色号。',...criterion('claim_limit')};
   if(narrationAction==='cited-fact'||narrationAction==='cited-teaching')return {
    unit_id:target.unit_id,point_id:target.point_id,status:'fix',line_id:line.line_id,quote:line.narration,
    reason:narrationAction==='cited-fact'?'越出了画面所能支持的说法。':'只描述了当时的画面。',
    ...criterion(narrationAction==='cited-fact'?'claim_limit':'connection')};
   const counterexample=narrationAction==='same-finding'?narrationCounterexample.items[1]
    :narrationCounterexample.items.find(item=>item.narration_ms===line?.narration);
   if(counterexample&&(!narrationAction||['same-finding','missing-criterion','new-criterion','partial-criterion'].includes(narrationAction))||!line)
    return {unit_id:target.unit_id,point_id:target.point_id,status:'fix',
     reason:'基线有、口播没有：'+(counterexample?.learner_gap??'未登记实际口播。'),...criterion('connection')};
   const palette=line.narration.includes('kod masing-masing');
   return {unit_id:target.unit_id,point_id:target.point_id,status:'ok',
    decision:palette?'达人在同一镜头摆两盘供看差别':'达人把刷头退开后的结果留在镜头中。',
    ...(narrationAction==='missing-basis'?{}:{viewer_basis:palette
     ?'观众可以把色差对回两个编号。':'观众能判断无遮挡时鼻侧色痕有多明显。'}),
    line_id:line.line_id,
    quote:narrationAction==='wrong-quote'?'这句只存在于策划备注里。':line.narration,
    reason:'口播已经交代何时收镜和买家届时能看到什么结果。'};
  })}:{}),
  units:data.units.map((unit:any)=>({
   unit_id:unit.unit_id,status:fail||narrationAction==='bare-unit'?'fix':'ok',source_role:fail?'展示动作未说明教学功能':'以相同参照让受众判断差异',
   takeaway:fail?'需要回到原片确认怎样呈现购买理由':'达人可学走把观察对象和比较结果放在一起的拍法',
   evidence_ids:[data.evidence.find((e:any)=>unit.source_ranges.some(([a,b]:number[])=>e.range[0]>=a&&e.range[0]<b))?.id].filter(Boolean),
   reason:fail?'教学基线遗漏了原片承接和观众要判断的问题。':'人工标注的符合样本',
   ...(data.pointReview?{point_checks:unit.points.map((point:any)=>{
    assert(!('exemplar' in point.teaching_basis||'difference' in point.teaching_basis),'reviewer cannot receive author exemplar labels');
    const evidence=data.evidence.find((item:any)=>point.teaching_basis.evidence_ids.includes(item.id))!;
    const connection=reviewAction==='repeat'?evidence.text:point.teaching_basis.connection;
    return {point_id:point.point_id,status:reviewAction==='reject-paraphrase'?'fix':'ok',learner_takeaway:connection,
     connection,question_quote:point.teaching_question,source_evidence_id:evidence.id,source_quote:evidence.text,
     visual_check:'Read the planned visible action',omission_loss:'Visual comparison remains observable'};
   })}:{}),
  })),
 };
 const send=stream();
 send({role:'assistant',content:'\x60\x60\x60json\n'+JSON.stringify(verdict)+'\n\x60\x60\x60'},null);
 send({},'stop');res.end('data: [DONE]\n\n');
});
try{
 await new Promise<void>((resolve,reject)=>{host.once('error',reject);host.listen(0,'127.0.0.1',resolve);});
 const address=host.address();assert(address&&typeof address!=='string');
 const origin='http://127.0.0.1:'+address.port;
 globalThis.fetch=async(input,options)=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  assert.equal(url.href,origin+'/llm/chat/completions','no real provider or other service permitted');
  return realFetch(input,options);
 };
 const {runtimeProfile}=await import('../runtime-profile');
 assert.equal(runtimeProfile().rootDir,path,'test must never initialize the project store against the operator profile');
 const {activateOfflineAgentRuntimeBackend}=await import('../external-agent/agent-runtime-persistence');
 activateOfflineAgentRuntimeBackend();
 const {panelOpeningComparison}=await import('./production-panel-delivery');
 const {setStoredEntry}=await import('../plugins/project-store');
 const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
 const {productionAuthorTaskData}=await import('./stage-author-brief');
 const {productionStageWorker}=await import('./production-worker');
 const {advanceProductionTask,createProductionTask,queueDraftBlueprintFeedback,panelBlueprintRequirementsDigest}=await import('./production-task');
 const {productionTaskStore}=await import('./production-task-store');
 const {revisionOf}=await import('../../src/agent/external-edit-session');
 const {digestValue}=await import('../agent-runs/store-values');
 const {checkTeachingBaseline,creatorPictureReview,panelNarrationPublication,validateTeachingBaselineReview,teachingRebuild,staleRebuiltTeaching,locatedBalanceFinding,mergeTargetReview,reviewTargetSource,unchangedRejectedTeaching,unchangedWholeFilmTeaching,teachingBaselineDigest,newlyChangedTeaching,baselineReviewInput,rejectsTeachingDirection}=await import('./production-teaching-baseline');
 const {teachingBaselineSource,teachingDraftPointersDigest,retireTeachingDrafts,teachingPointGaps,confirmedTeachingDigest,teachingDefinitionDigest,qualifiedTeachingDigest}=await import('./teaching-baseline-source');
 const {copyPreparationReady,checkSourceBreakdown,breakdownPointEvidence}=await import('../../src/clipmentor/source-breakdown');
 const old=projectDoc(1080,1920);
 old.assets=[{id:'source',kind:'video',src:'/media/uploads/judy-fixture.mp4',name:'fixture',durationInFrames:2020,width:1080,height:1920,sourceContentHash:'a'.repeat(64)}];
 old.clipMentorAnalysis={schema_version:1,analysis_id:'revision-9-fixture',revision:9,import_origin:'isolated_fixture',
  audit:[],reviews:[],...structuredClone(fixture)} as unknown as ClipMentorAnalysis;
 const {assertTeachingRepairProgress,assertTeachingRepairScope,copyTeachingRepairScope,createTeachingRepairScope,groupPlaybackRepairScope,mergeTeachingRepairBreakdown,
  pendingSelectionRepair,repairReflectionInput,selectionRepairSchema,selectionTeachingRepairScope,teachingSelectionReviewScope,unreviewedTeachingDependencies,upgradeTeachingRepairScope,writableTeachingUnits}=await import('./production-teaching-repair-scope');
 {
  const baseline=old.clipMentorAnalysis.source_breakdown!;
  const report:import('./production-teaching-baseline').BaselineReview={feedback_scope:'none',
   units:baseline.units.map(unit=>({unit_id:unit.unit_id,status:unit.unit_id==='U-03'?'fix':'ok',
    evidence_ids:[],source_role:'fixture',takeaway:'fixture',reason:'fixture reason'})),affected_unit_ids:['U-02']};
  const findings=[{unitId:'U-03',reason:'fixture reason'}];
  const scope=createTeachingRepairScope(old,'original','policy','copy_review',report,'prior-review',[],findings);
  const heldReport:typeof report={...report,whole_film:{status:'unresolved',focus:'尚无法确认第一组',reason:'第一组还需要原片佐证',main_point_id:null,
   alternative:'只完成第三组修稿',evidence_id:null,source_quote:null,affected_unit_ids:['U-01']}};
  const heldScope=createTeachingRepairScope(old,'original','policy','copy_review',heldReport,'pending-review',[],findings,undefined,false,false);
  assert.deepEqual(heldScope.editable,['U-03'],'an unresolved whole-film finding cannot thaw another group during local repair');
  assert.equal(heldScope.review.whole_film?.status,'unresolved','the archived reader verdict remains available');
  const analysisScope=selectionTeachingRepairScope(scope,{review:report,operationId:'prior-selection'});
  assert.equal(analysisScope.stage,'blueprint');
  assert.equal(teachingSelectionReviewScope(analysisScope)?.operationId,'prior-selection');
  assert.equal(copyTeachingRepairScope(analysisScope,old)?.operationId,'prior-review');
  const selectionHop=createTeachingRepairScope(old,'selection-edited','policy','blueprint',report,'review-selection',[],[],
   {...analysisScope,reviewUnits:['U-03']},true);
  assert.deepEqual(selectionHop.reviewUnits,['U-02']);
  assert.deepEqual(writableTeachingUnits(selectionHop),[]);
  assert.deepEqual(writableTeachingUnits(selectionHop,true),['U-03'],
   'reviewing the neighbor cannot discard the original selected group’s pending draft');
  assert.deepEqual(scope.reviewUnits,['U-02','U-03']);
  assert.deepEqual(writableTeachingUnits(scope),['U-03'],'adjacent review does not open a write');
  assert.throws(()=>assertTeachingRepairProgress(scope,old,'copy_review'),/返修内容未改变/u);
  const touched=structuredClone(old);
  const unit=touched.clipMentorAnalysis!.blueprint[0] as unknown as {internal_review:Record<string,any>};
  unit.internal_review[unit.internal_review.current_script_candidate].lines[0].narration_ms+=' changed';
  assert.throws(()=>assertTeachingRepairScope(scope,touched),/第 1 组 U-01 .*已冻结/u);
  assert.throws(()=>createTeachingRepairScope(old,'changed','policy','copy_review',report,'new-review',[],findings,scope),/同一讲解缺口重复出现/u);
  const repeatedWords={unitId:'U-03',reason:'「Orangnya sama.」这句重复可见动作。'};
  const firstOccurrence={...repeatedWords,spokenEditKey:'U-03:spoken_edit:U03-L1:2:0'};
  const secondOccurrence={...repeatedWords,spokenEditKey:'U-03:spoken_edit:U03-L1:3:0'};
  const editorialScope=createTeachingRepairScope(old,'original','policy','copy_review',report,'first-edit',[],[firstOccurrence]);
  const nextOccurrence=createTeachingRepairScope(old,'changed','policy','copy_review',report,'second-edit',[],[secondOccurrence],editorialScope);
  assert.deepEqual(nextOccurrence.seen,[firstOccurrence,secondOccurrence],'identical words at a different selected position can be edited');
  assert.throws(()=>createTeachingRepairScope(old,'changed-again','policy','copy_review',report,'same-edit',[],
   [{...secondOccurrence,reason:secondOccurrence.reason.slice(0,-1)}],nextOccurrence),/同一讲解缺口重复出现/u);
  const selected=structuredClone(baseline.units[2]);selected.revisit_purpose='只修第三组回看。';
  const part={units:[selected],points:[],segments:[]};
  const merged=mergeTeachingRepairBreakdown(scope,old,part);
  assert.deepEqual(merged.units,[...baseline.units.slice(0,2),selected]);
  assert.deepEqual(merged.points,baseline.points);
  assert.deepEqual(merged.segments,baseline.segments);
  assert.throws(()=>mergeTeachingRepairBreakdown(scope,old,{...part,units:[baseline.units[1],selected]}),/只能提交待修组/u);
  const beforeFirstCopy=structuredClone(old);
  for(const group of beforeFirstCopy.clipMentorAnalysis!.blueprint)delete (group as {internal_review?:unknown}).internal_review;
  const selectionScope=createTeachingRepairScope(beforeFirstCopy,'early','policy','blueprint',report,'selection-review',[],findings);
  const initialFinding={unitId:'U-03',reason:'选题用途和证据边界待修。',selectionChecks:['first_glance','narration_why']};
  const initialScope=createTeachingRepairScope(beforeFirstCopy,'early','policy','blueprint',report,'selection-review',[],[initialFinding]);
  const narrowed={...initialFinding,reason:'只剩开场用途待修。',selectionChecks:['first_glance']};
  const narrowedScope=createTeachingRepairScope(beforeFirstCopy,'next','policy','blueprint',report,'selection-review-2',[],[narrowed],initialScope);
  assert.throws(()=>createTeachingRepairScope(beforeFirstCopy,'latest','policy','blueprint',report,'selection-review-3',[],
   [{...narrowed,reason:'开场展示的实际用途依然没有解释。'}],narrowedScope),/teaching_baseline_repair_no_progress/);
  const {panelReviewIssue}=await import('./production-panel-review');
  const {blueprintRepairStopped}=await import('./production-decisions');
  const blocked={status:'blocked' as const,error:'Error: teaching_baseline_repair_no_progress: U-03 P-hook 原判内容'};
  assert(blueprintRepairStopped(blocked));
  assert.deepEqual(panelReviewIssue(blocked.error),{kind:'content',message:'选题复核已暂停。已通过的组保留，仅需处理仍未通过的选题。'});
  assert.doesNotThrow(()=>createTeachingRepairScope(beforeFirstCopy,'latest','policy','blueprint',report,'selection-review-3',[],
   [{...narrowed,reason:'开场已通过，另有证据边界问题。',selectionChecks:['evidence_boundary']}],narrowedScope));
  assert.deepEqual(pendingSelectionRepair(selectionScope,beforeFirstCopy),['U-03']);
  const partial=structuredClone(beforeFirstCopy);
  partial.clipMentorAnalysis!.source_breakdown=mergeTeachingRepairBreakdown(selectionScope,beforeFirstCopy,{units:[selected]});
  assert.deepEqual(pendingSelectionRepair(selectionScope,partial),[]);
  assertTeachingRepairScope(selectionScope,partial);
  const schema=selectionRepairSchema({name:'revise_clipmentor_analysis',description:'Submit complete breakdown.',
   input_schema:{type:'object',properties:{record:{type:'object'}}}},selectionScope);
  assert.match(schema.description!,/只交待修组 U-03/);
  assert.doesNotMatch(schema.description!,/complete breakdown/);
  assert.deepEqual(Object.keys((schema.input_schema.allOf as any[]).at(-1).then.properties.record.properties),['units','points','segments']);
  {
   const {panelSelectionReviewScope,panelSelectionReviewSummary}=await import('./production-panel-review');
   const doc=structuredClone(beforeFirstCopy);
   doc.clipMentorAnalysis!.source_breakdown!.units[2].teaching_selection={
    decision:'让标注与画面同框',omission_loss:'看不清指的是哪处。',buyer_roles:['interest'],basis:'observed',
   };
   const finding={...report.units[2],reason:'移到 .phases[1] 仍能看清部位。',point_checks:[{
    status:'fix' as const,point_id:'P-003',connection:'原片能看清部位。',learner_takeaway:'对着原片看部位。',
    question_quote:'教学问题',source_quote:'原片可见刷头。',source_evidence_id:'author-evidence-secret',
   }]};
   const review={...report,units:[...report.units.slice(0,2),finding]};
   const scope={...selectionScope,review};
   const task={status:'blocked',stage:'blueprint',projectRevision:'early',input:{humanBlueprintReview:true,panelDelivery:{}},
    repairContext:readProductionRepairContext({teaching_repair_scope:scope}),effects:{'blueprint:initial:2:teaching-baseline:receipt':{
     kind:'model',status:'completed',operationId:scope.operationId,result:{runId:scope.operationId,review},
    }}} as unknown as ProductionTask;
   assert.equal(panelSelectionReviewScope(task,'policy'),scope);
   const result=panelSelectionReviewSummary(scope,{doc,revision:'early'});
   assert.deepEqual(result?.groups.map(group=>group.passed),[true,true,false]);
   assert.equal(result?.groups[2].issue,'移到 第 2 段画面 仍能看清部位。');
   assert.equal(result?.groups[2].evidence,'原片可见刷头。');
   assert.doesNotMatch(JSON.stringify(result),/author-evidence|P-003|\.phases/);
   assert.equal(panelSelectionReviewSummary(scope,{doc,revision:'new-draft'}),undefined);
   assert.equal(panelSelectionReviewScope(task,'new-policy'),undefined);
   assert.equal(panelSelectionReviewScope({...task,effects:{}},'policy'),undefined);
   assert.equal(panelSelectionReviewScope({...task,status:'awaiting_blueprint',stage:'copy_review'},'policy'),undefined);
   const missing={...scope,review:{...review,confirmed_teaching_checks:[{
    id:'confirmed-first',status:'missing' as const,unit_id:'U-01',reason:'第一组还缺比较依据。',
   }]}};
   assert.equal(panelSelectionReviewSummary(missing,{doc,revision:'early'})?.groups[0].passed,false);
  }
  const firstCopy=structuredClone(beforeFirstCopy);
  (firstCopy.clipMentorAnalysis!.blueprint[0] as {internal_review?:unknown}).internal_review=
   (old.clipMentorAnalysis.blueprint[0] as {internal_review?:unknown}).internal_review;
  assert.doesNotThrow(()=>assertTeachingRepairScope(selectionScope,firstCopy),'a pre-copy approval freezes teaching without forbidding its first draft');
  assert.throws(()=>createTeachingRepairScope(old,'original','policy','copy_review',{...report,affected_unit_ids:[]},'unlocated',[],[]),/无法定位返修范围/u);
  const task={stage:'copy_review',input:{brief:'fixture'}} as import('./production-task').ProductionTask;
  const source=teachingBaselineSource(old,task,[]);
  for(const unit of source.units){
   unit.teaching_selection={...unit.teaching_selection,creator_quality:{confirmed_decision_id:unit.unit_id}} as typeof unit.teaching_selection;
  }
  source.approvedPictures={revision:'v3-12345678',sourceAssetId:'fixture-original',groups:source.units.map(unit=>({
   confirmedDecisionId:unit.unit_id,phases:[{stage:'explanation',source_range_seconds:[0,1],picture:'Fixture picture context'}],
  }))};
  const target=reviewTargetSource(source,scope);
  {
   const doc=structuredClone(old);
   const breakdown=doc.clipMentorAnalysis!.source_breakdown!;
   for(const point of breakdown.points){
    point.teaching_basis={evidence_ids:breakdownPointEvidence(breakdown,point.point_id),selling_point:'实物展示',
     method:'把要看的细节留在画面',connection:'观众看清使用方式',must_capture:'完整看到对象',
     claim_limit:'只说原片所见',exemplar:'buyer-first',difference:'通过实拍辨认产品'};
   }
   const input={...task,input:{...task.input,panelDelivery:{editorialPolicy:'exemplar-v1' as const}}} as ProductionTask;
   const reviewSource=(current:typeof doc)=>teachingBaselineSource(current,input,[]);
   const source=reviewSource(doc);
   const eligible=source.units.flatMap(unit=>unit.points.filter(point=>point.role==='primary'
    &&unit.coverage.some(coverage=>coverage.point_id===point.point_id&&coverage.treatment==='explain'))
    .map(point=>({unitId:unit.unit_id,point,evidence:source.evidence.find(item=>point.teaching_basis?.evidence_ids.includes(item.id))})))
    .filter((option):option is typeof option&{evidence:NonNullable<typeof option.evidence>}=>!!option.evidence);
   const first=eligible[0],second=eligible.find(option=>option.unitId!==first.unitId)!;
   const decision=({point,evidence}:typeof first)=>({status:'ok' as const,main_point_id:point.point_id,
    focus:'指出买家实际想看清的拍法',alternative:'原片还有另一个可用角度',reason:'现行画面能回答买家的一个具体问题',
    evidence_id:evidence.id,source_quote:evidence.text,affected_unit_ids:[]});
   const original=decision(first),proposal=decision(second),review={...report,affected_unit_ids:[],whole_film:original};
   const local=createTeachingRepairScope(doc,'original','policy','copy_review',review,'independent-old',[],[
    {unitId:second.unitId,reason:'重新安排本组证据'},
   ],undefined,false,false);
   for(const scoped of [local,groupPlaybackRepairScope(local,doc,original.main_point_id)]){
    const target=reviewTargetSource(source,scoped);
    const merged=mergeTargetReview({units:[],whole_film:proposal},source,target,scoped,0,false,doc);
    assert.deepEqual(merged.whole_film,original);
    assert.deepEqual(merged.whole_film_alternative,proposal,'the worker receives a separate film proposal to arbitrate');
    const deferred={...scoped,review:{...scoped.review,whole_film_alternative:proposal}};
    assert.deepEqual(mergeTargetReview({units:[]},source,target,deferred,0,false,doc).whole_film_alternative,proposal,
     'a later group-only review cannot silently discard an outstanding film proposal');
    const {source_quote:_quote,...referenceProposal}=proposal;
    assert.deepEqual(mergeTargetReview({units:[],reference_protocol:'selection-v1',whole_film_alternative:referenceProposal},
     source,target,scoped,0,false,doc).whole_film_alternative,proposal);
    assert.throws(()=>mergeTargetReview({units:[],whole_film_alternative:{...proposal,evidence_id:'unregistered'}},
     source,target,scoped,0,false,doc),/teaching_whole_film_review_invalid/u);
   }
   const mainRepair=groupPlaybackRepairScope(createTeachingRepairScope(doc,'original','policy','copy_review',review,'independent-old',[],[
    {unitId:first.unitId,reason:'主讲图缺少必要开头'},
   ],undefined,false,false),doc,original.main_point_id);
   const changed=structuredClone(doc);
   const current=changed.clipMentorAnalysis!.blueprint.find(unit=>unit.unit_id===first.unitId)! as {internal_review:Record<string,any>};
   const plan=current.internal_review[current.internal_review.current_picture_plan];
   const phase=plan.phases.find((phase:{mode:string})=>phase.mode==='original');
   phase.source_range_seconds=[phase.source_range_seconds[0],phase.source_range_seconds[1]-0.1];
   const refreshed=reviewSource(changed),target=reviewTargetSource(refreshed,mainRepair);
   assert.throws(()=>mergeTargetReview({units:[]},refreshed,target,mainRepair,0,false,changed),/无法定位返修范围/u,
    'the old film approval cannot certify a changed main picture even at the same point id');
   const scopedSelection=createTeachingRepairScope(doc,'original','policy','blueprint',review,'selection-old',[],[
    {unitId:second.unitId,reason:'重核辅助组选题'},
   ],undefined,false,false);
   assert.deepEqual(mergeTargetReview({units:[]},refreshed,reviewTargetSource(refreshed,scopedSelection),
    scopedSelection,0,false,changed).whole_film,original,'selection approval does not certify or track the draft picture itself');
   const alternativeOnly=mergeTargetReview({units:[],whole_film:proposal},refreshed,target,mainRepair,0,false,changed);
   assert.equal(alternativeOnly.whole_film,undefined,'an alternate is not an effective film approval');
   assert.deepEqual(alternativeOnly.whole_film_alternative,proposal);
   const sameMain={...original,reason:'重新看片后确认当前窗口承载了相同的主讲意图'};
   assert.deepEqual(mergeTargetReview({units:[],whole_film:sameMain},refreshed,target,mainRepair,0,false,changed).whole_film,sameMain);
  }
  {
   const panel=structuredClone(old);
   const breakdown=panel.clipMentorAnalysis!.source_breakdown!;
   breakdown.creator_quality={opening:'已核成绩片头',balance:'以实物为重'};
   const whole={...heldReport.whole_film!,status:'fix' as const,main_point_id:'P2',affected_unit_ids:['U-02','U-03']};
   const original={...report,affected_unit_ids:[],units:report.units.map(unit=>({...unit,status:'ok' as const})),whole_film:whole,
    creator_checks:{groups:[],film:[{question:'balance' as const,status:'fix' as const,answer:'顾虑应多讲，实物应简讲'}]}};
   const repair=createTeachingRepairScope(panel,'old','criteria','blueprint',original,'selection',[],[]);
   const {panelEndingEvidence}=await import('./production-panel-delivery');
   const expectedPartner=panelEndingEvidence('existing_partner',['generated-card','registered-product','verified-storyboard']);
   const withPartner=structuredClone(panel);
   withPartner.clipMentorAnalysis!.evidence.push(expectedPartner);
   assert.doesNotThrow(()=>assertTeachingRepairScope(repair,withPartner,true,expectedPartner));
   assert.throws(()=>assertTeachingRepairScope(repair,withPartner,true),/不可改写原片证据/);
   withPartner.clipMentorAnalysis!.evidence.splice(-1,1,panelEndingEvidence('existing_partner',['video','cta','metrics']));
   assert.throws(()=>assertTeachingRepairScope(repair,withPartner,true,expectedPartner),/不可改写原片证据/);
   assert.deepEqual(repair.editable,[]);assert.deepEqual(repair.reviewUnits,[]);
   assert.throws(()=>assertTeachingRepairProgress(repair,panel,'blueprint'),/主次未改变/);
   const patch={creator_quality:{balance:'以穿衣顾虑为重'}};
   assert.throws(()=>mergeTeachingRepairBreakdown(repair,panel,{...patch,units:[breakdown.units[0]]}),/不能写入 record\.units.*creator_quality/);
   const merged=mergeTeachingRepairBreakdown(repair,panel,patch);
   const mixedReview={...original,affected_unit_ids:[],units:original.units.map(unit=>unit.unit_id==='U-03'
    ?{...unit,status:'fix' as const}:unit)};
   const mixed=createTeachingRepairScope(panel,'old','criteria','blueprint',mixedReview,'selection',[],findings);
   assert.deepEqual(pendingSelectionRepair(mixed,panel),['U-03','整片主次']);
   const onlyFilm=structuredClone(panel);
   onlyFilm.clipMentorAnalysis!.source_breakdown=mergeTeachingRepairBreakdown(mixed,panel,patch);
   assert.deepEqual(pendingSelectionRepair(mixed,onlyFilm),['U-03'],'a partial film write cannot publish as a complete selection repair');
   onlyFilm.clipMentorAnalysis!.source_breakdown=mergeTeachingRepairBreakdown(mixed,onlyFilm,{units:[selected]});
   assert.deepEqual(pendingSelectionRepair(mixed,onlyFilm),[]);
   assertTeachingRepairScope(mixed,onlyFilm);
   assert.deepEqual(merged,{...breakdown,creator_quality:{...breakdown.creator_quality,...patch.creator_quality}});
   const fixed=structuredClone(panel);fixed.clipMentorAnalysis!.source_breakdown!.creator_quality!.balance=patch.creator_quality.balance;
   assertTeachingRepairScope(repair,fixed);assertTeachingRepairProgress(repair,fixed,'blueprint');
   const different=structuredClone(fixed);different.clipMentorAnalysis!.source_breakdown!.points.reverse();
   assert.throws(()=>assertTeachingRepairScope(repair,different));
   const returning=copyTeachingRepairScope({...repair,priorCopy:{operationId:'copy',review:report,frames:[],reviewUnits:['U-03']}},fixed);
   assert.equal(returning?.balance,undefined);
   const filmOnly={...original,whole_film:{...whole,status:'ok' as const,affected_unit_ids:[]}};
   const filmOnlyScope=createTeachingRepairScope(panel,'old','criteria','blueprint',filmOnly,'selection',[],[]);
   assert.ok(filmOnlyScope.balance);assert.deepEqual(filmOnlyScope.reviewUnits,[]);
   const selectionSource={...source,creatorWorksheet:{...source.creatorWorksheet!,groups:source.creatorWorksheet?.groups??[],questions:{balance:'主次'}}} as typeof source;
   const scopedSource=reviewTargetSource(selectionSource,repair);
   const answer={status:'ok',answer:'穿衣顾虑定位是主讲，辨认实物是简短辅助。'};
   const payload={units:[],whole_film:{...whole,status:'ok',affected_unit_ids:[]},creator_checks:{groups:[],film:{balance:answer}}};
   const read=(film:unknown)=>mergeTargetReview({...payload,creator_checks:{groups:[],film}},selectionSource,scopedSource,repair,0);
   assert.deepEqual(read({balance:answer}),read([{question:'balance',...answer}]));
   assert.throws(()=>read({balance:answer,opening:answer}));assert.throws(()=>read({balance:{...answer,question:'opening'}}));
  }
  {
   // A film-level observation may cite one specific line already rejected by the reader.
   const balance={question:'balance',status:'fix',answer:'U-03-L1 没讲清定位参照。'} as const;
   const opening={question:'opening',status:'ok',answer:'成绩可读。'} as const;
   const rejectedLine={unit_id:'U-03',point_id:'P3',line_id:'U-03-L1',quote:'nampak alat',
    reason:'缺定位参照',status:'fix',baseline_criterion:{field:'connection',quote:'脸部参照'}} as const;
   const review={...report,narration_checks:[rejectedLine],creator_checks:{groups:[],film:[opening,balance]}};
   assert.equal(locatedBalanceFinding(review)?.unitId,'U-03');
   for(const answer of ['全片前后失衡。','U-03-L10 是另一个句子。']){
    assert.equal(locatedBalanceFinding({...review,creator_checks:{groups:[],film:[{...balance,answer}]}}),undefined);
   }
   assert.equal(locatedBalanceFinding({...review,narration_checks:[{...rejectedLine,status:'ok'}]}),undefined);
   assert.equal(locatedBalanceFinding({...review,creator_checks:{groups:[],film:[{...balance,status:'unresolved'}]}}),undefined);
   const withWorksheet={...source,creatorWorksheet:{...source.creatorWorksheet,groups:source.creatorWorksheet?.groups??[],
    questions:{opening:'片头',balance:'分配'}}} as typeof source;
   const mergeFilm=(film:unknown)=>mergeTargetReview({units:[],creator_checks:{groups:[],film}},
    withWorksheet,target,{...scope,review},0);
   assert.throws(()=>mergeFilm(undefined),/creator_review_criteria_invalid/);
   assert.throws(()=>mergeFilm([opening,balance]),/creator_review_criteria_invalid/);
   for(const status of ['fix','ok','unresolved']){
    const fresh={...balance,status,answer:'复审对现行稿的判断'};
    const merged=mergeFilm([fresh]);
    assert.deepEqual((merged.creator_checks as typeof review.creator_checks).film,[opening,fresh]);
   }
   const filmFinding={...balance,answer:'全片漏了片头的疑问和后段回扣。'};
   const wholeFilm={...heldReport.whole_film!,status:'fix' as const,affected_unit_ids:['U-02','U-03']};
   const beforeReselection={...review,whole_film:wholeFilm,narration_checks:[],creator_checks:{groups:[],film:[opening,filmFinding]}};
   const afterReselection={...scope,review:beforeReselection,reviewUnits:['U-02','U-03'],
    priorCopy:{operationId:scope.operationId,review:beforeReselection,frames:[],reviewUnits:[]}};
   const freshBalance={...balance,status:'ok',answer:'现稿让人看出片头疑问和后段回扣的关系。'} as const;
   const freshWhole={...wholeFilm,status:'ok',affected_unit_ids:[]};
   const readReselection=(repair:typeof afterReselection,film?:unknown)=>mergeTargetReview({units:[],whole_film:freshWhole,
    creator_checks:{groups:[],film}},withWorksheet,reviewTargetSource(withWorksheet,repair),repair,0);
   assert.throws(()=>readReselection(afterReselection),/creator_review_criteria_invalid/);
   const refreshed=readReselection(afterReselection,[freshBalance]);
   assert.deepEqual(refreshed.whole_film,freshWhole);
   assert.deepEqual((refreshed.creator_checks as typeof review.creator_checks).film,[opening,freshBalance]);
   const elsewhere=readReselection({...afterReselection,reviewUnits:['U-03']});
   assert.deepEqual((elsewhere.creator_checks as typeof review.creator_checks).film,[opening,filmFinding]);
  }

  assert.deepEqual(target.approvedPictures?.groups.map(group=>group.confirmedDecisionId),['U-02','U-03'],
   'a scoped review never receives the frozen group’s comparison pictures, including with older verdicts');
  assert.throws(()=>mergeTargetReview({units:[],whole_film:{status:'fix',affected_unit_ids:['U-01']}},
   source,target,scope,0),/无法定位返修范围/u,'a scoped whole-film rejection cannot unlock an unreviewed group');
  const currentLayers={...source,creatorWorksheet:{...source.creatorWorksheet,groups:source.creatorWorksheet?.groups??[],layerVersion:'three-layers-v2'}} as typeof source;
  const localPass={units:[],whole_film:{status:'ok'}};
  const heldDecision={id:'U-01',status:'missing' as const,reason:'这个决定仍在范围外待核。'};
  heldScope.review.confirmed_teaching_checks=[heldDecision];
  const localSource=reviewTargetSource({...currentLayers,confirmedDecisions:[
   {category:'teaching_decision',text:'这项确认判断仍要核。',confirmedDecisionId:'U-01'},
  ]},heldScope);
  assert(!localSource.confirmedDecisions?.some(decision=>decision.confirmedDecisionId===heldDecision.id));
  const mergedHeld=mergeTargetReview(localPass,currentLayers,localSource,heldScope,0);
  assert.deepEqual(mergedHeld.confirmed_teaching_checks,[heldDecision]);
  assert.deepEqual(mergedHeld.whole_film,heldReport.whole_film,'a local pass cannot clear an unreviewed group’s whole-film uncertainty');
  const heldRejection=structuredClone(heldScope);
  heldRejection.review.whole_film!.status='fix';
  const localWithReminder={units:[],whole_film:{status:'fix',affected_unit_ids:[]},affected_unit_ids:['U-01','U-02']};
  const mergedReminder=mergeTargetReview(localWithReminder,currentLayers,localSource,heldRejection,0);
  assert.deepEqual(mergedReminder.whole_film,heldRejection.review.whole_film,'keep the original film rejection outside this review');
  assert.deepEqual(mergedReminder.affected_unit_ids,['U-02'],'an old film issue is not a new dependency of the edited group');
  assert.throws(()=>mergeTargetReview({...localWithReminder,affected_unit_ids:['U-missing']},currentLayers,localSource,heldRejection,0),
   /无法定位返修范围/u,'a genuine new dependency still needs a registered group');
  assert.deepEqual(heldScope.editable,['U-03']);
  assert.deepEqual(mergeTargetReview(localPass,source,{...target,confirmedDecisions:undefined},heldScope,0).whole_film,localPass.whole_film,
   'a frozen v1 receipt keeps its previous scoped merge contract');
  const firstHop=createTeachingRepairScope(old,'edited','policy','copy_review',
    {...report,affected_unit_ids:['U-02']},'review-third',[],[],
    {...scope,reviewUnits:['U-03']},true);
  assert.deepEqual(unreviewedTeachingDependencies(firstHop,'edited',['U-03']),[],
   'a reciprocal dependency must not re-review the same unchanged group');
  assert.deepEqual(unreviewedTeachingDependencies(firstHop,'edited-again',['U-03']),['U-03']);
  const mixed=structuredClone(report);
  mixed.narration_checks=[{unit_id:'U-01',status:'fix'}] as NonNullable<typeof mixed.narration_checks>;
  const mixedScope=createTeachingRepairScope(old,'original','policy','copy_review',mixed,'mixed-review',[],findings);
  assert.equal(repairReflectionInput(mixedScope,old).passedExample,undefined,
   'a rejected narration cannot represent the passed example even when its selection passed');
  const reviewedDoc=structuredClone(old);
  const reviewedAnalysis=reviewedDoc.clipMentorAnalysis!;
  reviewedAnalysis.evidence.push({...reviewedAnalysis.evidence[0],evidence_id:'receipt-only'});
  const citingReview=structuredClone(report);
  citingReview.units[0].evidence_ids=['receipt-only'];
  const citationScope=createTeachingRepairScope(reviewedDoc,'original','policy','copy_review',citingReview,'citing-review',[],findings);
  const modified=structuredClone(reviewedDoc);
  modified.clipMentorAnalysis!.evidence.at(-1)!.text+='改变独立审核看过的事实。';
  assert.throws(()=>assertTeachingRepairScope(citationScope,modified),/第 1 组 U-01 已冻结/u,
   'evidence cited only by a retained verdict stays frozen');
  const legacy=structuredClone(citationScope);
  delete legacy.blueprintUnits;
  for(const group of legacy.groups)delete (group as {reviewEvidence?:string}).reviewEvidence;
  assert.throws(()=>upgradeTeachingRepairScope(legacy,reviewedDoc,'new-or-unverified-revision'),/无法定位返修范围/u);
  assert.throws(()=>assertTeachingRepairScope(upgradeTeachingRepairScope(legacy,reviewedDoc,'original'),modified),/第 1 组 U-01 已冻结/u);
  const extraGroup=structuredClone(old);
  extraGroup.clipMentorAnalysis!.blueprint.push({...extraGroup.clipMentorAnalysis!.blueprint[0],unit_id:'U-unregistered'});
  assert.throws(()=>assertTeachingRepairScope(scope,extraGroup),/不可改变组数或顺序/u,
   'a new legacy blueprint row cannot bypass the frozen actual list');
  const {teachingEditTargets,teachingEditSchema,resolveTeachingEdit,prepareTeachingEdit,recordTeachingWriteFailure,stopTeachingWrite}
   =await import('./production-teaching-edits');
  const local=structuredClone(old);
  const current=local.clipMentorAnalysis!.blueprint[0] as unknown as {internal_review:Record<string,any>};
  const internal=current.internal_review;
  const currentPlan=internal[internal.current_picture_plan];
  const currentLines=internal[internal.current_script_candidate].lines;
  const [{id:firstLine},{id:siblingLine}]=currentLines;
  const {registerGroupedPlayback}=await import('../../src/clipmentor/source-breakdown');
  registerGroupedPlayback(local.clipMentorAnalysis!.source_breakdown!.units[0],currentPlan,{lines:currentLines});
  currentPlan.lines=currentLines.map((line:Record<string,unknown>)=>({...line,picture:'保留画面说明',source_range_seconds:[0,3]}));
  // Map the saved receipt excerpts onto a portable project's existing group and picture phase.
  // This exercises repair routing. The archived judgments about the pixels stay verbatim.
  const unitId=local.clipMentorAnalysis!.blueprint[0].unit_id;
  {
   const {blueprintEditorLines,editorGroupFingerprint,retainedEditorDisposition,assertEditorLocks,editorWriteUnpublished,editedGroupAwaitingReview}=await import('./production-editor-groups');
   assert(blueprintEditorLines(local,unitId).some(line=>line.id===firstLine));
   const fingerprint=editorGroupFingerprint(local,unitId);
   assert(fingerprint);
   const existing={editorDecisions:{locks:{[unitId]:fingerprint},staged:{
    beforeRevision:'prior',revision:'changed',retained:[{id:unitId,fingerprint,disposition:{level:'green',message:'已核准'}}]}}} as unknown as ProductionTask;
   assert.equal(editorWriteUnpublished(existing,'prior'),true);
   assert.equal(editedGroupAwaitingReview(existing,local,'prior'),undefined);
   assert.equal(editorWriteUnpublished(existing,'changed'),false);
   assert(editedGroupAwaitingReview(existing,local,'changed'));
   assert.equal(retainedEditorDisposition(existing,local,'changed',unitId)?.level,'green');
   assert.equal(retainedEditorDisposition(existing,local,'another',unitId),undefined);
   assert.doesNotThrow(()=>assertEditorLocks(local,existing));
   const altered=structuredClone(local);
   const records=(altered.clipMentorAnalysis!.blueprint[0] as unknown as typeof current).internal_review;
   records[records.current_script_candidate].lines[0].narration_ms+=' Sudah berubah.';
   assert.equal(retainedEditorDisposition(existing,altered,'changed',unitId),undefined);
   assert.throws(()=>assertEditorLocks(altered,existing),/已锁定组/u);
   const submitted=structuredClone(existing);
   submitted.editorDecisions!.locks={};
   Object.assign(submitted.editorDecisions!.staged!,{unitId,lineId:firstLine,text:currentLines[0].narration_ms,reviewSubmitted:true});
   assert.doesNotThrow(()=>assertEditorLocks(local,submitted));
   assert.throws(()=>assertEditorLocks(altered,submitted),/编辑采用的原句/u);
   const visualBinding={revision:'changed',baselineDigest:'group-recheck',frames:[{unit:unitId,seconds:0,lineIds:[firstLine]}]};
   const narrationSubject='candidate-copy';
   const digest=digestValue({baselineDigest:visualBinding.baselineDigest,narrationSubject,visualBinding});
   const review={whole_film:{status:'fix'},units:[{unit_id:unitId,status:'ok'}],creator_checks:{groups:[{unit_id:unitId,checks:[
    {question:'evidence_boundary',status:'ok',line_id:firstLine},
    {question:'teaching_readback',status:'ok',line_id:firstLine,answer:'保留产品与比较对象同框给观众判断。'},
    {question:'picture_support',status:'ok',line_id:firstLine,frame_index:1},
   ]}]}};
   const effect={kind:'model' as const,status:'completed' as const,operationId:'group-recheck',
    result:{digest,runId:'group-recheck',narrationSubject,visualBinding,review}};
   const key='copy_review:initial:1:teaching-baseline:'+digest;
   Object.assign(submitted,{status:'blocked',repairs:1,projectRevision:'changed',effects:{[key]:effect},
    completed:{blueprint:{at:1,artifact:{revision:'changed'}}}});
   assert.equal(editedGroupAwaitingReview(submitted,local,'changed'),undefined,'a group pass releases the edit even when the film is held');
   assert(editedGroupAwaitingReview(submitted,altered,'changed'),'the receipt cannot release a different edit');
   const interrupted={...submitted,repairs:2,repairContext:readProductionRepairContext({revision:'changed',teaching_baseline_digest:digest})};
   assert(editedGroupAwaitingReview(interrupted,local,'changed'),'the previous edit epoch cannot release an interrupted review');
   review.creator_checks.groups[0].checks[0].status='fix';
   assert(editedGroupAwaitingReview(submitted,local,'changed'),'a group rejection keeps the edit pending');
  }
  const phaseIndex=currentPlan.phases.findIndex((phase:{line_id?:string})=>phase.line_id===firstLine);
  assert(phaseIndex>=0);
  const replayWindow=currentPlan.phases[phaseIndex].source_range_seconds as [number,number];
  for(const excerpt of [greenMakesReviewExcerpts.initial,greenMakesReviewExcerpts.localReview]){
   const pictureFinding={unitId,reason:excerpt.picture.originalReason};
   const narrationFinding={unitId,reason:'这句缺少同时查看两处的用途。'};
   const narrationStatus=excerpt.narration.status==='fix'?'fix':'ok';
   const replayReport:typeof report={...report,affected_unit_ids:[],narration_checks:[{
    unit_id:unitId,point_id:currentLines[0].point_ids[0],status:narrationStatus,reason:narrationFinding.reason,line_id:firstLine,
   }],creator_checks:{film:[],groups:[{
    unit_id:unitId,analogy:{status:'unresolved',answer:'本次只回放画面归类。'},
    checks:[{question:'picture_support',status:'fix',answer:pictureFinding.reason,frame_index:excerpt.picture.frame}],
   }]}};
   const frame={index:excerpt.picture.frame,unit:unitId,lineIds:[firstLine],row:unitId+'/'+phaseIndex,
    window:replayWindow,seconds:replayWindow[0],sha256:excerpt.picture.sha256};
   const priorSlots=Array.from({length:frame.index-1},()=>({unit:'U-02'}));
   const reportGroups=[{unit_id:unitId}];
   assert.deepEqual(creatorPictureReview(reportGroups,replayReport.creator_checks,[...priorSlots,frame]),{
    pending:[],unlocatedFixes:[],
   });
   if(excerpt===greenMakesReviewExcerpts.initial){
    // Replay the documented conflicting physical observations as a reader's uncertainty.
    // Keep frame 16 and the original rejection intact; no image recognition is inferred in code.
    const disputed=structuredClone(replayReport.creator_checks!);
    const visual=disputed.groups[0].checks[0];
    visual.status='unresolved';
    visual.answer=excerpt.discrepancy;
    disputed.groups[0].checks.push({question:'teaching_readback',status:'ok',answer:'应同时看杯缘与唇面。',line_id:firstLine});
    (await import('./production-teaching-baseline')).verifyTeachingReadbackPictures(disputed,[...priorSlots,frame],true);
    assert.deepEqual(creatorPictureReview(reportGroups,disputed,[...priorSlots,frame]).pending,[unitId]);
    assert.equal(disputed.groups[0].checks[1].status,'unresolved');
    assert.equal(replayReport.creator_checks!.groups[0].checks[0].status,'fix');
   }
   const foreignFrame={...frame,unit:'U-02'};
   assert.deepEqual(creatorPictureReview(reportGroups,replayReport.creator_checks,[...priorSlots,foreignFrame]),{
    pending:[unitId],unlocatedFixes:[],
   });
   const findings=narrationStatus==='fix'?[pictureFinding,narrationFinding]:[pictureFinding];
   const replay=createTeachingRepairScope(local,'actual-version','policy','copy_review',replayReport,
    excerpt.revision,[frame],findings);
   const edits=teachingEditTargets(replay,local)!;
   assert.deepEqual(edits.map(({action})=>action),narrationStatus==='fix'?
    ['set_copy_candidate','set_picture_plan']:['set_picture_plan']);
   assert.equal(edits.find(edit=>edit.action==='set_picture_plan')?.phaseIndex,phaseIndex+1);
   if(narrationStatus==='ok'){
    const choices=()=>[2];
    const tool=teachingEditSchema({name:'revise_clipmentor_analysis',description:'fixture',input_schema:{type:'object'}},edits,choices);
    const perTarget=tool.input_schema.oneOf as Array<{properties:{record:{properties:Record<string,unknown>}}}>;
    const fields=Object.keys(perTarget[0].properties.record.properties).map(key=>'record.'+key);
    const canonical={action:'set_picture_plan',id:unitId,record:{phase_index:phaseIndex+1,source_range_seconds:replayWindow}};
    const malformed={...canonical,record:{...canonical.record,extra_field:true}};
    const rejected=resolveTeachingEdit(malformed,edits,local,'brief',choices).failure;
    assert.deepEqual(rejected?.fields,['record.extra_field']);
    assert.deepEqual(rejected?.allowed_fields?.filter(key=>key.startsWith('record.')),fields);
    assert(fields.includes('record.window_choice')&&!fields.includes('record.source_range_seconds'));
    assert(!resolveTeachingEdit(canonical,edits,local,'brief',choices).failure);
    const alias={...canonical,record:{phaseIndex:phaseIndex+1,window_choice:2,window_reason:'新入点有证据'}};
    const aliasFailure=resolveTeachingEdit(alias,edits,local,'brief',choices).failure;
    assert.deepEqual(aliasFailure?.fields,['record.phaseIndex']);
    assert.deepEqual(aliasFailure?.allowed_fields?.filter(key=>key.startsWith('record.')),fields);
    const manual=resolveTeachingEdit(malformed,edits,local,'brief').failure;
    assert(manual?.allowed_fields?.includes('record.source_range_seconds'));
    assert(!manual?.allowed_fields?.includes('record.window_choice'));
   }
   const crossed={...replay,frames:[foreignFrame]};
   assert.deepEqual(teachingEditTargets(crossed,local),[],'a frame from another group does not locate a repair');
   const otherWindow={...frame,window:[replayWindow[0],replayWindow[1]+1] as [number,number]};
   assert.deepEqual(teachingEditTargets({...replay,frames:[otherWindow]},local),[],
    'a different window in the same group does not locate a repair');
  }
  console.log('PASS Green Makes review excerpts preserve copy status and route picture repair to the cited window');
  const localFinding={unitId:'U-01',reason:'Explain the purpose in the named line.'};
  const localReport={...report,affected_unit_ids:[],narration_checks:[
   {unit_id:'U-01',point_id:'fixture-first',status:'fix' as const,reason:localFinding.reason,line_id:firstLine},
   {unit_id:'U-01',point_id:'fixture-other',status:'fix' as const,reason:'An unrelated historical finding.',line_id:siblingLine},
  ]};
  const localScope=createTeachingRepairScope(local,'actual-version','policy','copy_review',localReport,'local-review',[],[localFinding]);
  const targets=teachingEditTargets(localScope,local);
  assert.equal(targets?.length,1,'a second historical rejection does not open a sibling sentence');
  const allowed={action:'set_copy_candidate',id:'U-01',record:{line_id:firstLine,
   narration_ms:'Perhatikan kesan yang masih jelas pada pipi.',zh:'注意脸上仍能看清的色痕。'}};
  const sameGroup={...allowed,record:{...allowed.record,line_id:siblingLine}};
  assert.equal(resolveTeachingEdit(sameGroup,targets!,local,'brief').failure?.code,'frozen_location');
  const resolved=resolveTeachingEdit(allowed,targets!,local,'brief');
  assert(!resolved.failure);
  const edit=prepareTeachingEdit(local,resolved.args,targets!);
  assert('write'in edit&&edit.write);
  const expanded=edit.write.record as {lines:typeof currentLines;plan:typeof currentPlan};
  assert.deepEqual(expanded.lines[1],currentLines[1]);
  assert.deepEqual(expanded.plan.phases,currentPlan.phases);
  assert.deepEqual(expanded.plan.lines,expanded.lines.map((line:Record<string,unknown>)=>({...line,picture:'保留画面说明',source_range_seconds:[0,3]})),
   'legacy mirrors sync only the copy fields, preserving other data');
  assert.equal(expanded.lines[0].caption_lines.join(' '),allowed.record.narration_ms);
  // Both compared copies passed the old reader. Replay the edit against the actual Malay line,
  // keeping its existing picture and teaching bindings, with no extra author fields.
  const {creatorReviewIssues}=await import('./production-creator-quality');
  const applySpokenEdit=(original:string,position:{sentence:number;part?:number;words?:[number,number];quote:string},newText:string,
   alsoRejectBoundary=false,listenerCase?:{cue:string;factQuote:string;separateUnlocated?:boolean})=>{
   const candidate=structuredClone(local);
   const unit=candidate.clipMentorAnalysis!.blueprint[0] as unknown as typeof current;
   const review=unit.internal_review;
   review[review.current_script_candidate].lines[0].narration_ms=original;
   const note={line:1,line_id:firstLine,kind:'repeat' as const,reason:'重复眼前画面。',...position};
   const creator:NonNullable<typeof report.creator_checks>={film:[],groups:[{unit_id:unitId,
    analogy:{status:'ok',answer:'已审核。'},spoken_edits:[note],checks:alsoRejectBoundary?
     [{question:'evidence_boundary',status:'fix',answer:'本行还越过了原片证据。',line_id:firstLine}]:[]}]};
   const {reason,key}=creatorReviewIssues(creator).find(issue=>issue.key.includes(':spoken_edit:'))!;
   const findings=[{unitId,reason,spokenEditKey:key},...(alsoRejectBoundary?[{unitId,reason:creator.groups[0].checks[0].answer}]:[])];
   const factReason=listenerCase?.separateUnlocated?'另一项事实退回。':'本行还越过了原片证据。';
   if(listenerCase)findings.push({unitId,reason:factReason});
   const narration_checks=listenerCase?[{unit_id:unitId,point_id:'fixture-first',status:'fix' as const,
    reason:factReason,line_id:firstLine,quote:listenerCase.factQuote}]:[];
   const spokenReadingSources=listenerCase?[{unit_id:unitId,effectKey:'fixture',ordinal:0,cues:[
    {lineId:firstLine,sentence:1,start:0,end:listenerCase.cue.length}]}]:[];
   const repair=createTeachingRepairScope(candidate,'original','policy','copy_review',
    {...report,affected_unit_ids:[],narration_checks,spokenReadingSources,creator_checks:creator},'edit-readback',[],findings);
   const targets=teachingEditTargets(repair,candidate)!;
   assert.equal(targets.length,1);
   const submission={...allowed,record:{...allowed.record,narration_ms:newText}};
   const accepted=resolveTeachingEdit(submission,targets,candidate,'brief');
   if(accepted.failure)return accepted.failure.code;
   const edited=prepareTeachingEdit(candidate,accepted.args,targets);
   if(edited.failure)return edited.failure.code;
   const saved=edited.write.record as typeof expanded;
   assert.equal(saved.lines[0].caption_lines.join(' '),newText);
   assert.deepEqual(saved.lines[0].point_ids,currentLines[0].point_ids);
   assert.deepEqual(saved.lines.slice(1),currentLines.slice(1));
   assert.deepEqual(saved.plan.phases,currentPlan.phases);
   return saved.lines[0].narration_ms;
  };
  const reason='Kita tak boleh hidu dari skrin';
  const clause='tapi dah tahu botol mana yang dipuji.';
  const repeated='Orangnya sama.';
  const ordered='Botol muncul sebelum reaksi.';
  const line=reason+', '+clause;
  const secondClause={sentence:1,part:2,quote:clause};
  assert.equal(applySpokenEdit(line,secondClause,reason+'.'),reason+'.','dropping only the repeated clause may finish the retained clause');
  assert.equal(applySpokenEdit(line,secondClause,clause),'frozen_speech','the screen cannot convey scent remains part of the teaching');
  assert.equal(applySpokenEdit(line,secondClause,clause,true),clause,'a separate source rejection on the same line allows revising its teaching');
  const noComma='Bunga pada kotak menghubungkan botol dengan kotaknya dan kotak itu nampak.';
  const words={sentence:1,words:[8,11] as [number,number],quote:'dan kotak itu nampak.'};
  const onlyTeaching='Bunga pada kotak menghubungkan botol dengan kotaknya.';
  assert.equal(applySpokenEdit(noComma,words,onlyTeaching),onlyTeaching,'a repeat within an unpunctuated sentence is individually editable');
  assert.equal(applySpokenEdit(noComma,words,'Bunga pada kotak nampak.'),'frozen_speech');
  const middle={sentence:1,words:[2,4] as [number,number],quote:'dan masih jelas'};
  assert.equal(applySpokenEdit('Bunga dan masih jelas memadankan botol dengan kotak.',middle,
   'Bunga memadankan botol dengan kotak.'),'Bunga memadankan botol dengan kotak.');
  assert.equal(applySpokenEdit('Bunga dan masih jelas memadankan botol dengan kotak.',middle,
   'Bunga memadankan botol dengan kotak. Tengok.'),'frozen_speech');
  const opener={sentence:1,words:[1,2] as [number,number],quote:'Dalam gambar'};
  assert.equal(applySpokenEdit('Dalam gambar corak bunga membezakan botol.',opener,
   'Corak bunga membezakan botol.'),'Corak bunga membezakan botol.');
  assert.equal(applySpokenEdit('Dalam gambar Dr.Lan ditulis pada kotak.',opener,
   'Dr. Lan ditulis pada kotak.'),'frozen_speech','product name punctuation and spacing are preserved inside a retained span');
  const lastSentence={sentence:2,quote:repeated};
  const mixture=ordered+' '+repeated+' Mereka semua mencubanya.';
  const elsewhere={cue:ordered,factQuote:'Mereka semua mencubanya.'};
  assert.equal(applySpokenEdit(mixture,lastSentence,ordered+' Kata dia sahaja.',true,elsewhere),ordered+' Kata dia sahaja.');
  assert.equal(applySpokenEdit(mixture,lastSentence,'Kata dia sahaja.',true,elsewhere),'frozen_speech',
   'a separately located fact rejection cannot erase the clue the listener actually used');
  assert.equal(applySpokenEdit(mixture,lastSentence,'Kata dia sahaja.',true,{cue:ordered,factQuote:ordered}),'Kata dia sahaja.',
   'a fact error precisely at the cue can still be corrected');
  assert.equal(applySpokenEdit(mixture,lastSentence,'Kata dia sahaja.',true,{...elsewhere,separateUnlocated:true}),'Kata dia sahaja.',
   'a distinct, unlocated whole-line rejection cannot be narrowed by guessing which words it concerns');
  assert.equal(applySpokenEdit(ordered+' '+ordered+' '+repeated,{...lastSentence,sentence:3},repeated,false,
   {cue:ordered,factQuote:ordered}),repeated,'an ambiguous factual excerpt does not accidentally lock the wrong occurrence');
  assert.equal(applySpokenEdit(ordered+' '+repeated,lastSentence,ordered),ordered);
  assert.equal(applySpokenEdit(ordered+' '+repeated,lastSentence,'Muka orang itu.'),'frozen_speech');
  assert.equal(applySpokenEdit(ordered+' '+repeated,lastSentence,ordered.replace('.','?')),'frozen_speech');
  assert.equal(applySpokenEdit(repeated,{sentence:1,quote:repeated},ordered),ordered,'the only redundant sentence may be replaced in its bound row');
  assert.equal(applySpokenEdit(repeated,{sentence:1,quote:repeated},''),'copy_text','a bound row still needs narration and its picture binding');
  console.log('PASS repeat-only local edits retain unmarked Malay and bindings, with whole-line access for a separate evidence rejection');
  assert.equal(resolveTeachingEdit(null,targets!,local,'brief').failure?.code,'operation');
  const aliased={...allowed,record:{lineId:firstLine,extra:true}};
  const stillExtra={...allowed,record:{...allowed.record,other:true}};
  const one=recordTeachingWriteFailure(undefined,2,false,'analysis','actual-version',aliased,
   resolveTeachingEdit(aliased,targets!,local,'brief').failure);
  assert(one&&!stopTeachingWrite(one));
  const two=recordTeachingWriteFailure(structuredClone(one),2,false,'blueprint','actual-version',stillExtra,
   resolveTeachingEdit(stillExtra,targets!,local,'brief').failure);
  assert(two&&stopTeachingWrite(two));
  assert.equal(two.first[0].stage,'analysis');
  assert.equal(two.second?.stage,'blueprint');
  assert(two.second?.failure.allowed_fields?.includes('record.line_id'));
  const anotherLocation={...sameGroup,record:{...sameGroup.record,extra:true}};
  const outsideOne=recordTeachingWriteFailure(undefined,2,false,'blueprint','actual-version',anotherLocation,
   resolveTeachingEdit(anotherLocation,targets!,local,'brief').failure);
  const multipleLocations=recordTeachingWriteFailure(outsideOne,2,false,'blueprint','actual-version',stillExtra,
   resolveTeachingEdit(stillExtra,targets!,local,'brief').failure);
  assert(multipleLocations&&!stopTeachingWrite(multipleLocations),'distinct explicit locations do not consume each other’s retries');
  const nextRound=recordTeachingWriteFailure(two,3,false,'blueprint','actual-version',stillExtra,
   resolveTeachingEdit(stillExtra,targets!,local,'brief').failure);
  assert(nextRound&&!stopTeachingWrite(nextRound),'a separate repair round has its own failure count');
  const mixedLocal={...localScope,editable:['U-01','U-02']};
  assert.deepEqual(teachingEditTargets(mixedLocal,local),[],'an unlocated group cannot reopen a broad write for a located sentence');
 }
 const {copyTeachingPacketFromDoc,copyReviewSubject}=await import('../../src/clipmentor/production-gate');
 const {productionRepairTargets,productionAuthorSelfCheckSource,validateAuthorSelfCheck}=await import('./production-author-self-check');
 const rawPacket=await copyTeachingPacketFromDoc(old);
 const subject=await copyReviewSubject(old);
 const repairReview=productionRepairTargets({repairContext:readProductionRepairContext({repair:{status:'bound',units:[{unit_id:'U-02',findings:[
  {finding_id:'original-U02',quote:'Old disputed copy',reason:'Explain what the picture supports'},
 ]}]}})},rawPacket);
 const repairSource={...productionAuthorSelfCheckSource(old,{rawPacket,reviewed:{subject}},[],true),repairReview};
 const [group1,group2]=rawPacket.units;
 assert.deepEqual(group1.source_context!.evidence_ids,group2.source_context!.evidence_ids,'real full-source packets share context');
 const own=group2.lines[0].narration_ms;
 const firstGroupQuote=repairSource.sourceEvidence!.find(e=>e.evidence_id==='VIS-1-1')!.text;
 const secondGroupQuote=repairSource.sourceEvidence!.find(e=>e.evidence_id==='VIS-3-1')!.text;
 assert(group2.source_context!.evidence_ids.includes('VIS-1-1'),'G1 observation is readable as G2 context');
 const answers=Array.from({length:7},(_,i)=>({id:'S'+(i+1),status:'ok',reference:own,reason:'fixture'}));
 const answerWith=(quote:string)=>JSON.stringify(answers.map(answer=>answer.id==='S2'?{...answer,repair_resolutions:[
  {finding_id:'original-U02',status:'resolved',reference:[quote],reason:'fixture'},
 ]}:answer));
 assert.equal(validateAuthorSelfCheck(answerWith(own),repairSource)[1].status,'ok');
 assert.equal(validateAuthorSelfCheck(answerWith(secondGroupQuote),repairSource)[1].status,'ok');
 assert.throws(()=>validateAuthorSelfCheck(answerWith(firstGroupQuote),repairSource),/repair_reference/,
  'a G1 observation supplied as full context cannot resolve G2');
 console.log('PASS JUDYDOLL G2 can cite its original observation, but shared full-source context cannot close a finding with G1 evidence');
 const taskFor=async(projectId:string,doc:ProjectDoc,maxRepairs=0,editorialPolicy?:'exemplar-v1',creator=false)=>{
  await setStoredEntry('project:'+projectId,doc);
  const saved=(await loadOfflineStoredProject(projectId))!;
  const input:ProductionInput={projectId,sourceAssetId:doc.clipMentorAnalysis!.source.asset_id,product:doc.clipMentorAnalysis!.product,
   brief:doc.clipMentorAnalysis!.source_breakdown!.review_scope!.instruction!,author:{provider:'openai',model:'baseline-fixture',origin,apiMode:'chat'},
   reviewer:{provider:'openai',model:'independent-must-not-run',origin,apiMode:'chat'},humanBlueprintReview:true,
   panelDelivery:{productAssetId:'product',productAssetHash:'b'.repeat(64),salesAssetId:'sales',ctaAssetId:'cta',ctaAssetHash:'c'.repeat(64),editorialPolicy,...(creator?{selectionPolicy:'v1',firstGlanceWriting:true,blueprintQuality:'v1',creatorQuality:'v1'}:{})},
   budget:{model:6,review:0,observation:0,tts:0,render:0,preview_review:0,maxRepairs,maxElapsedMs:120_000}};
  const task=await createProductionTask(input);
  task.projectRevision=saved.revision;task.stage='blueprint';
  task.completed.analysis={at:Date.now(),artifact:{revision:saved.revision}};
  await productionTaskStore.save(task);
  return task;
 };
 const firstCopyDoc=projectDoc(1080,1920);
 const visible:AnalysisEvidence={evidence_id:'fixture-visual',kind:'visible_action',text:'刷子与鼻侧同框。',
  status:'agent_observed_candidate',source_range_seconds:[0,3.5],supporting_evidence_ids:[],source_ids:[],
  call_status:'unknown',observation_method:'isolated_visible_excerpt_fixture'};
 const breakdown:SourceBreakdown={version:1,review_scope:{kind:'full_source',instruction:'核对鼻侧拍法。'},
  segments:[{segment_id:'fixture-segment',source_range_seconds:[0,4.5],visible_evidence_ids:[visible.evidence_id],
   claim_evidence_ids:[],interpretation_evidence_ids:[],unknowns:[]}],
  points:[{point_id:'fixture-point',segment_ids:['fixture-segment'],buying_concern:'观察修容位置',
   teaching_question:'为什么这一镜能让买家分辨刷子落在鼻侧哪一处？',filming_conditions:['刷子和鼻侧同框'],
   role:'primary',importance:'must_explain',teaching_basis:{selling_point:'刷子落点可见',evidence_ids:[visible.evidence_id],
    method:visible.text,connection:'买家能按鼻尖位置辨认落点。',must_capture:'刷子和面部的位置关系。',
    claim_limit:'仅描述可见落点。',exemplar:'buyer-first',difference:'证据取自本组。'}}],
  units:[{unit_id:'fixture-group',original_segment_ids:['fixture-segment'],original_source_ranges:[[0,4.5]],
   explanation_segment_ids:['fixture-segment'],coverage:[{point_id:'fixture-point',treatment:'explain',role:'primary'}],
   revisits:[{from_segment_id:'fixture-segment',to_segment_id:'fixture-segment',reason:'回看刷子位置。'}]}]};
 firstCopyDoc.assets=[{...old.assets[0],durationInFrames:135}];
 firstCopyDoc.clipMentorAnalysis={schema_version:1,analysis_id:'first-copy-fixture',revision:1,import_origin:'isolated_fixture',
  source:{asset_id:'source',sourceContentHash:'a'.repeat(64),fps:30,duration_seconds:4.5},product:{name:'Fixture palette',category:'修容盘'},
  evidence:[visible],transcripts:[],reviews:[],audit:[],source_breakdown:breakdown,
  points:[{point_id:'fixture-point',unit_id:'fixture-group',source_range_seconds:[0,4.5],buying_reason_or_function:'辨认落点',
   filming_conditions:['刷子和鼻侧同框'],evidence_ids:[visible.evidence_id],uncertainties:[],required:true,
   explanation_priority:'辅助于整片理解',status:'candidate',review_status:'pending',provenance:'fixture'}],
  blueprint:[{unit_id:'fixture-group',point_ids:['fixture-point'],intent_zh:'辨认落点',line_guidance:'本组原窗。'}]};
 // An approved continuous original can span several separately evidenced shots.
 {
  const {firstCopyAuthor}=await import('./production-first-copy');
  const doc=structuredClone(firstCopyDoc);
  const b=doc.clipMentorAnalysis!.source_breakdown!;
  const unit=b.units[0],head=b.segments[0];
  head.source_range_seconds=[0,2];
  b.segments.push({...structuredClone(head),segment_id:'second-shot',source_range_seconds:[2,4.5]});
  unit.original_segment_ids.push('second-shot');
  const menu=()=>firstCopyAuthor(()=>doc).choices[0].windows;
  const full=menu().find(w=>w.original&&w.seconds[0]===0&&w.seconds[1]===4.5);
  assert(full);
  assert(!full.explanation,'the combined original cannot bind a teaching sentence');
  assert(menu().some(w=>w.opening_underlay&&!w.original&&w.seconds[0]===0&&w.seconds[1]===2));
  const [originalCue,explanationCue]=[{text:'Video asal',enter:'原片开始',exit:'结束播放'},
   {text:'Ulasan',enter:'解释开始',exit:'解释结束'}];
  const explanation=menu().find(w=>w.explanation)!;
  const input={action:'set_copy_candidate',group:1,record:{
   lines:[{narration_ms:draftLine.narration_ms,zh:draftLine.zh,point_choices:[1],cue:explanationCue}],
   original_cue:originalCue,line_guidance:firstDraft.line_guidance,phases:[
    {window_choice:full.choice,picture:'保留连续示范'},
    {window_choice:explanation.choice,picture:'回看第一个镜头',sentence:1}]}};
  const resolved=firstCopyAuthor(()=>doc).resolve(input,'cross-segment-regression',{});
  assert(!resolved.failure);
  const lessonTask=await taskFor('one-decision-many-shots',doc,0);
  lessonTask.input.panelDelivery!.firstGlanceWriting=true;
  lessonTask.input.blueprintGeneration={...lessonTask.input.blueprintGeneration!,spokenReview:'three-layers-v5',visualReview:'candidate-frames-v1'};
  const pack=await productionAuthorTaskData(lessonTask,doc,{policy:null,references:[],firstCopy:true});
  const brief=pack.narrationBrief!.groups[0];
  const author=firstCopyAuthor(()=>doc,undefined,{},true,lessonTask);
  const writeCopy=(ms:string,sent:Record<string,unknown>=brief)=>author.resolve({...input,record:{...input.record,
   lines:[{...input.record.lines[0],narration_ms:ms}]}},'count-spoken-sentences',{},undefined,undefined,sent);
  assert.match(writeCopy(draftLine.narration_ms,{...brief,omission_loss:'用独立总览定位。'}).failure?.error??'',/教学取舍/);
  assert.match(writeCopy(draftLine.narration_ms,{...brief,teachingDecision:'用独立总览定位。'}).failure?.error??'',/教学取舍/);
  assert.equal(author.limits?.length,0,'no confirmed recording supplies a default word limit');
  assert(!writeCopy('Pilih klip ikut bahagian. Pembeli dapat lihat tempatnya.').failure);
  const fullFaceInstruction='Tunjuk muka penuh secara berasingan supaya pembeli boleh cam setiap bahagian.';
  const rejected=writeCopy(fullFaceInstruction).failure;
  assert.equal(rejected?.location,'组 fixture-group');
  assert(String(rejected?.error).includes('第 1 行「'+fullFaceInstruction+'」'));
  assert(!writeCopy('Tak perlu rakam semula. Pilih klip sedia ada yang menunjukkan muka penuh.').failure);
  assert(writeCopy('Pilih klip pendek dan rakam semula botol.').failure);
  const {unsupportedFilmingInstruction}=await import('./production-filming-action');
  const checkAction=(ms:string,...observations:string[])=>unsupportedFilmingInstruction(ms,()=>observations);
  assert.equal(checkAction(fullFaceInstruction,'原片中作者另拍全脸镜头。'),undefined);
  for(const fact of ['原片可见全脸。','原片中作者另拍手背。','原片中没有另拍全脸。','拆解应当补拍全脸。'])
   assert.equal(checkAction(fullFaceInstruction,fact),fullFaceInstruction);
  assert.equal(checkAction('Rakam semula botol.','Dia merakam semula botol.'),undefined);
  assert(checkAction('Rakam semula botol.','Dia merakam semula kotak.'));
  assert(checkAction('Jangan rakam semula kotak, tetapi rakam semula botol.'));
  assert(checkAction('Tambah rakam klip muka penuh.'));
  assert.equal(checkAction('Ambil semula berus sebelum menyapu pipi.'),undefined);
  assert.equal(checkAction('Tambah klip muka penuh daripada rakaman asal.'),undefined);
  assert.equal(checkAction('Simpan klip muka penuh yang dirakam sebelum ini.'),undefined);
  assert.equal(checkAction('Pilih klip sedia ada yang tunjuk muka penuh secara berasingan.'),undefined);
  assert.match(writeCopy('Lihat sini. Lihat sini!').failure?.error??'',/重复/);
  assert.match(writeCopy('Lihat sini. Pilih klip ini. Lihat juga di sana.').failure?.error??'',/3 句/);
  // Two valid tool rows can still contain three spoken sentences in the first submission.
  const twoRows=['Kalau baru nak guna palet ni, macam mana berus tu bergerak?',
   'Dia sapu berus kecil sepanjang sebelah batang hidung. Dari dekat, pembeli nampak laluan berus dan boleh cuba gerakan yang sama.'];
  const {canonicalServerRunToolCatalog,assertCanonicalToolInvocation}=await import('../agent-runs/tool-policy');
  const {firstCopySchemaForModel}=await import('./production-first-copy');
  const {validateAgentToolInvocation}=await import('../../src/agent/execution-policy');
  const reader=canonicalServerRunToolCatalog(false,true).find(s=>s.name==='read_clipmentor_analysis')!;
  const offered=firstCopySchemaForModel(reader,{},true);
  const readArgs={view:'draft_length',group:1,narration_ms:twoRows};
  assert(validateAgentToolInvocation(offered,readArgs,[offered]).ok);
  assert(!validateAgentToolInvocation(reader,readArgs,[reader]).ok);
  const preflight=author.prepareLengthRead(readArgs,'length');
  assert.equal(preflight.failure,undefined);
  assertCanonicalToolInvocation(reader,preflight.args,[reader]);
  const measured=author.takeLengthRead('length');
  assert.equal(measured?.sentenceCount,3);
  assert.equal(measured?.withinLength,false);
  assert.equal(author.takeLengthRead('length'),undefined);
  assert(author.prepareLengthRead({view:'draft_length',group:99,narration_ms:twoRows},'bad').failure);
  const tooLong=author.resolve({...input,record:{...input.record,
   lines:twoRows.map(narration_ms=>({...input.record.lines[0],narration_ms}))}},'two-rows-three-sentences',{},undefined,undefined,brief);
  assert.match(String(tooLong.failure?.error),/当前为 3 句/);
  const explicitPhases=(resolved.args.record as {plan:{phases:{segment_ids:string[];picture:string}[]}}).plan.phases;
  assert.deepEqual(explicitPhases[0].segment_ids,unit.original_segment_ids);
  const narrationOnly={...input,record:{...input.record,phases:input.record.phases.slice(1)}};
  const derive=()=>firstCopyAuthor(()=>doc).resolve(narrationOnly,'single-registered-original',{});
  const priorMenu=firstCopyAuthor(()=>doc);
  const inherited=derive();
  assert(!inherited.failure);
  assert.deepEqual((inherited.args.record as {plan:{phases:unknown[]}}).plan.phases,
   [{...explicitPhases[0],picture:originalCue.text},...explicitPhases.slice(1)]);
  const invalidExplicit={...input,record:{...input.record,phases:[
   {...input.record.phases[0],window_choice:explanation.choice},...narrationOnly.record.phases]}};
  const wrongOriginal=firstCopyAuthor(()=>doc).resolve(invalidExplicit,'explicit-wrong-original',{}).failure;
  assert.equal(wrongOriginal?.code,'first_copy_window');
  assert.match(String(wrongOriginal?.error),new RegExp('可选编号：'+full.choice+'$'));
  delete unit.original_source_ranges;
  const implicitOriginalMenu=firstCopyAuthor(()=>doc);
  assert.equal(derive().failure?.code,'first_copy_original');
  const unchangedChoices=implicitOriginalMenu.choices[0].original_playback_choices;
  unit.original_source_ranges=unchangedChoices.map(choice=>implicitOriginalMenu.choices[0].windows[choice-1].seconds);
  const explicitOriginals=unchangedChoices.map(window_choice=>({window_choice,picture:'原片示范'}));
  assert.equal(implicitOriginalMenu.resolve({...input,record:{...input.record,phases:[...explicitOriginals,
   ...narrationOnly.record.phases]}},'same-original-materialized',{}).failure,undefined);
  unit.original_source_ranges=[[0,3.5],[3.5,4.5]];
  // The second window fits the last segment and is offered before the combined window.
  const ordered=firstCopyAuthor(()=>doc).choices[0];
  assert(ordered.original_playback_choices[0]>ordered.original_playback_choices[1]);
  assert.deepEqual(ordered.original_playback_choices.map(choice=>ordered.windows[choice-1].seconds),unit.original_source_ranges);
  assert.equal(derive().failure?.code,'first_copy_original');
  assert.equal(priorMenu.resolve(narrationOnly,'replaced-registration',{}).failure?.code,'first_copy_choices_changed');
  const multiOriginal=(choices:number[])=>firstCopyAuthor(()=>doc).resolve({...input,record:{...input.record,
   phases:[...choices.map(window_choice=>({window_choice,picture:'原片示范'})),...narrationOnly.record.phases]}},'ordered-originals',{});
  assert(!multiOriginal(ordered.original_playback_choices).failure);
  assert.equal(multiOriginal(ordered.original_playback_choices.slice(0,1)).failure?.code,'first_copy_original');
  assert.equal(multiOriginal([...ordered.original_playback_choices].reverse()).failure?.code,'first_copy_original');
  unit.original_source_ranges=[[0,4.5]];
  b.segments[1].source_range_seconds[0]=2.01;
  assert(!menu().some(w=>w.original),'original cannot jump across an evidence gap');
  assert.equal(derive().failure?.code,'first_copy_original');
  b.segments[1].source_range_seconds=[2,4.5];
  unit.original_source_ranges=[[0,4.51]];
  assert(!menu().some(w=>w.original),'an original cannot extend past the source');
 }
 const revisedBreakdown=structuredClone(breakdown);
 revisedBreakdown.points[0].teaching_question='为什么同框能让买家区分落点和周围皮肤？';
 revisedBreakdown.points[0].change_reason='从原片补核落点和周围皮肤的关系。';
 const replayOnly=structuredClone(breakdown);
 replayOnly.units[0].original_source_ranges=[[0,4.48]];
 const wrongEvidence=structuredClone(breakdown);
 wrongEvidence.points[0].teaching_basis!.evidence_ids=['fixture-unrelated'];
 wrongEvidence.points[0].change_reason='替换该教学点引用的原片依据。';
 wrongEvidence.segments[0].visible_evidence_ids.push('fixture-unrelated');
 for(const scenario of [
  {label:'unchanged'},
  {label:'definition',change:{action:'set_source_breakdown',record:revisedBreakdown}},
  {label:'evidence',change:{action:'revise',collection:'evidence',id:visible.evidence_id,record:{...visible,text:'刷子与鼻翼边缘同框。'}}},
  {label:'evidence binding',change:{action:'set_source_breakdown',record:wrongEvidence}},
  {label:'replay window',change:{action:'set_source_breakdown',record:replayOnly}},
  {label:'unrelated evidence',change:{action:'revise',collection:'evidence',id:'fixture-unrelated',
   record:{...visible,evidence_id:'fixture-unrelated',text:'补充观察。'}}},
  {label:'legacy',legacy:true},
 ]){
  const doc=structuredClone(firstCopyDoc);
  doc.clipMentorAnalysis!.evidence.push({...visible,evidence_id:'fixture-unrelated',text:'未被教学点引用的记录。'});
  const task=await taskFor('teaching-first-copy-'+scenario.label.replace(' ','-'),doc,0,scenario.legacy?undefined:'exemplar-v1');
  const before=(await loadOfflineStoredProject(task.projectId))!;
  draftAttempt={change:scenario.change,receipts:[]};
  calls=[];
  await advanceProductionTask(task,productionStageWorker);
  const attempt=draftAttempt;
  draftAttempt=undefined;
  assert.deepEqual(calls,['baseline',...Array(scenario.change?4:3).fill('draft')],scenario.label);
  const after=(await loadOfflineStoredProject(task.projectId))!;
  const saved=after.doc.clipMentorAnalysis!.blueprint[0] as {internal_review?:Record<string,unknown>};
  if(scenario.change){
   assert.equal(attempt.receipts[0].ok,true,`the ${scenario.label} change must actually apply first: ${JSON.stringify(attempt.receipts[0])}`);
   assert.equal(after.doc.clipMentorAnalysis!.audit.some(entry=>entry.action===scenario.change!.action
    &&entry.revision===attempt.receipts[0].revision),true);
  }
  const copyReceipt=attempt.receipts.at(-1)!;
  if(['definition','evidence','evidence binding'].includes(scenario.label)){
   assert.equal(copyReceipt.error,'teaching_baseline_changed_before_copy');
   assert.equal(saved.internal_review?.current_script_candidate,undefined);
   assert.equal(saved.internal_review?.current_picture_plan,undefined);
   assert.notEqual(confirmedTeachingDigest(after.doc),confirmedTeachingDigest(before.doc));
   assert.equal(teachingDefinitionDigest(after.doc)===teachingDefinitionDigest(before.doc),scenario.label==='evidence');
  }else{
   assert.equal(copyReceipt.ok,true,JSON.stringify(copyReceipt));
   assert(attempt.skillText?.includes('为什么这样拍有助于买家判断这个购买关注点？'),
    'the production author receives the buyer-judgment question through load_skill');
   assert(!attempt.skillText.includes('这项拍法怎样把这个购买关注展示清楚'));
   assert.equal(saved.internal_review?.current_script_candidate,firstDraft.candidate_id);
   assert.equal(saved.internal_review?.current_picture_plan,firstDraft.plan_id);
   const candidate=saved.internal_review?.[firstDraft.candidate_id] as {lines:unknown}|undefined;
   assert.deepEqual(candidate?.lines,firstDraft.lines);
   assert.notEqual(after.revision,before.revision);
   assert.equal(qualifiedTeachingDigest(after.doc),qualifiedTeachingDigest(before.doc));
  }
  if(scenario.label==='replay window'){
   const next={...task,stage:'blueprint' as const,repairs:task.repairs+1};
   const sameApproval=await checkTeachingBaseline(next,{signal:new AbortController().signal,
    async effect(){throw Error('a replay-only edit must reuse the existing selection review');}},
   teachingBaselineSource(after.doc,next,[]),panelBlueprintRequirementsDigest(null),qualifiedTeachingDigest(after.doc));
   assert.equal(sameApproval.review.whole_film?.status,'ok');
   const scope=createTeachingRepairScope(after.doc,after.revision,panelBlueprintRequirementsDigest(null),'copy_review',
    sameApproval.review,'copy-review-fixture',[],[{unitId:'fixture-group',reason:'口播未讲清作用。'}]);
   const noReview={signal:new AbortController().signal,async effect(){throw Error('copy-only repair dispatched a new selection review');}};
   const reuse=await checkTeachingBaseline(next,noReview,teachingBaselineSource(after.doc,next,[]),
    panelBlueprintRequirementsDigest(null),qualifiedTeachingDigest(after.doc),undefined,scope);
   assert.equal(reuse.operationId,sameApproval.operationId);
   await assert.rejects(()=>checkTeachingBaseline({...next,effects:{}},noReview,teachingBaselineSource(after.doc,next,[]),
    panelBlueprintRequirementsDigest(null),qualifiedTeachingDigest(after.doc),undefined,scope),/teaching_selection_review_contract_changed/u);
   const authorData=await productionAuthorTaskData({...next,repairContext:readProductionRepairContext({teaching_repair_scope:scope,teaching_baseline_issue:'口播未讲清作用。'})},
    after.doc,{policy:null,references:[]});
   assert.equal(Object.hasOwn(authorData.repairContext!,'teaching_repair_scope'),false);
   assert.equal(authorData.repairContext?.teaching_baseline_issue,'口播未讲清作用。');
  }
 }
 {
  const creatorDoc=structuredClone(firstCopyDoc);
  const ledger=creatorDoc.clipMentorAnalysis!.source_breakdown!;
  ledger.creator_quality={opening:'从可核成绩提出问题，带达人看实际拍法。',balance:'保留同框示范，讲清为什么要给落点参照。'};
  ledger.segments[0].inventory={function:'给落点参照',tracks:{picture:'刷子和面部同框',speech:'unknown',captions:'unknown',sound:'unknown'},emphasis:['同框']};
  ledger.units[0].teaching_selection={
   decision:'刷头和鼻侧同框',first_glance:'一眼认清刷头落在哪里',omission_loss:'无法跟拍同一个部位',
   basis:'observed',buyer_roles:['reassurance','interest'],creator_quality:{
    next_decision:'下条片会把刷头和辨认落点的鼻侧留在同一镜。',narration_why:'共同参照帮助买家在脸上找准位置。',
    still_focus:'停下时看刷头与鼻尖的相对位置。',analogy:{entry:'TS-05',evidence_ids:[visible.evidence_id],
     application:'借用同画面参照把落点变得可定位。',difference:'这里只给同一张脸的位置，不能推出两次效果差。'}}};
  // Start at the actual author stage. A zero-repair task must retain both upstream findings on reopen.
  for(const [name,buyer,loss] of [['unfilled','待填写','放弃这一组会少学什么？'],['echo','买家想知道什么？','会少学一个拍摄决定']]){
   const incomplete=structuredClone(creatorDoc);
   const registered=incomplete.clipMentorAnalysis!.source_breakdown!;
   registered.points[0].buying_concern=buyer;
   registered.units[0].teaching_selection!.omission_loss=loss;
   const before=await taskFor('first-copy-registration-'+name,incomplete,0,'exemplar-v1',true);
   before.input.blueprintGeneration={qualityRules:'v1',spokenReview:'three-layers-v5',revisitPolicy:'picture-phases-v1',visualReview:'candidate-frames-v1'};
   const projected=await productionAuthorTaskData(before,incomplete,{policy:null,references:[],firstCopy:true});
   const group=projected.narrationBrief!.groups[0];
   assert('registrationIssues' in group&&group.registrationIssues?.length===2);
   calls=[];await productionTaskStore.save(before);
   await advanceProductionTask(before,productionStageWorker);
   const stopped=await productionTaskStore.load(before.projectId,before.taskId);
   const finding=String(stopped.repairContext?.diagnostics?.teaching_baseline_issue);
   assert.match(finding,/fixture-group \/ fixture-point 的买家问题/);
   assert.match(finding,/fixture-group 的“删掉少学什么”/);
   assert.equal(stopped.stage,'blueprint');
   assert.equal(stopped.repairs,0);
   assert.deepEqual(calls,[],'invalid registration is reported before a selection or author request');
   const afterAnalysisRepair={...stopped,repairs:1};
   await assert.rejects(()=>productionStageWorker(afterAnalysisRepair,{signal:new AbortController().signal,
    async effect(){throw Error('unchanged registration dispatched a request');}}),/teaching_baseline_repair_no_progress.*fixture-group/);
  }
  const task=await taskFor('creator-first-copy',creatorDoc,0,'exemplar-v1',true);
  draftAttempt={creator:true,receipts:[]};calls=[];
  await advanceProductionTask(task,productionStageWorker);
  const attempt=draftAttempt;
  draftAttempt=undefined;
  assert.deepEqual(calls,['baseline','draft','draft','draft','draft']);
  assert.match(attempt.skillText??'',/TS-05/);
  assert.equal(attempt.receipts[0]?.ok,true,JSON.stringify(attempt.receipts));
  const saved=await loadOfflineStoredProject(task.projectId);
  const unit=saved?.doc.clipMentorAnalysis?.blueprint[0] as {internal_review?:Record<string,unknown>};
  assert.equal(unit.internal_review?.current_script_candidate,firstDraft.candidate_id);
  assert.equal((unit.internal_review?.[firstDraft.plan_id] as {creator_conclusion_line_id?:string}).creator_conclusion_line_id,draftLine.id);
  assert.match(independentPrompts.at(-1)??'',/creatorWorksheet/);
  assert.doesNotMatch(independentPrompts.at(-1)??'',/TS-05|creator-teashell/);
  const request=JSON.parse(JSON.parse(independentPrompts.at(-1)!).find((message:{role:string})=>message.role==='user').content);
  assert.deepEqual(Object.keys(request.creatorWorksheet.questions).sort(),[...creatorFilmQuestions,...creatorGroupQuestions].sort());
  const analogy=request.creatorWorksheet.groups[0].analogy;
  assert.deepEqual(Object.keys(analogy).sort(),['application','difference','evidence_ids','limit','mistake','payoff','why']);
  assert.deepEqual(analogy.evidence_ids,[visible.evidence_id]);
  assert.equal(request.creatorWorksheet.copy,undefined,'the qualifying review gets the questionnaire before there is a candidate');
  console.log('PASS creator worksheet author projection, bounded evidence selection and first-copy write/readback on the actual production worker');
 }
 const {createProductionPanel}=await import('./production-panel');
 const readInterruptedPanel=createProductionPanel(()=>{throw Error('read-only panel fixture');},()=>false);
 for(const projected of ['save','interrupted','superseded','repeat'] as const){
  const doc=structuredClone(firstCopyDoc);
  if(projected!=='repeat'){
   const analysis=doc.clipMentorAnalysis!;
   const observationId='observation:source-preview';
   const frameId=observationId+':f15';
   analysis.observations=[{observation_id:observationId,source_hash:analysis.source.sourceContentHash!,requested_times_seconds:[.5],
    frame_evidence_ids:[frameId],status:'images_returned',method:'source_frames_for_main_agent',at:1}];
   Object.assign(analysis.evidence[0],{supporting_evidence_ids:[frameId],observation_id:observationId});
   analysis.evidence.push({evidence_id:frameId,kind:'source_frame',text:'Registered frame',
    status:'frame_extracted_not_interpreted',source_frame:15,time_seconds:.5,call_status:'succeeded',
    observation_id:observationId,observation_method:'local_frame_extraction_only',supporting_evidence_ids:[],source_ids:[]});
  }
  const unit=doc.clipMentorAnalysis!.source_breakdown!.units[0];
  unit.revisits=[];
  unit.revisit_purpose='让买家看清刷子在鼻侧的位置。';
  if(projected==='save')unit.teaching_selection={decision:'按鼻侧定位刷头',first_glance:'由鼻侧找到刷头落点',
   omission_loss:'少学怎样给刷头的位置留一个脸部参照',basis:'observed',buyer_roles:['reassurance']};
  const task=await taskFor('projected-first-copy-'+projected,doc,projected==='save'?1:0,'exemplar-v1');
  const originalRevision=task.projectRevision;
  task.input.blueprintGeneration={qualityRules:'v1',revisitPolicy:'picture-phases-v1',
   ...(projected==='save'?{spokenReview:'three-layers-v5',visualReview:'candidate-frames-v1'}:{})};
  if(projected==='save'){
   task.input.panelDelivery!.firstGlanceWriting=true;
   task.repairs=1;
   task.repairContext=readProductionRepairContext({teaching_baseline_issue:'本组的买家问题待补。'});
  }
  await productionTaskStore.save(task);
  draftAttempt={projected,receipts:[],...(projected==='superseded'?{async concurrentSave(){
   const stored=await loadOfflineStoredProject(task.projectId);
   assert(stored);
   const newer=structuredClone(stored.doc);
   newer.timelines[0].name='Newer editor save';
   await setStoredEntry('project:'+task.projectId,newer);
  }}:{})};calls=[];
  await advanceProductionTask(task,productionStageWorker);
  const attempt=draftAttempt;
  draftAttempt=undefined;
  assert.deepEqual(calls,['baseline',...Array(projected==='repeat'?2:5).fill('draft')]);
  const saved=await loadOfflineStoredProject(task.projectId);
  const internal=(saved?.doc.clipMentorAnalysis?.blueprint[0] as {internal_review?:Record<string,any>}).internal_review;
  if(projected!=='repeat'){
   assert.equal(attempt.receipts[2].saved,true,JSON.stringify(attempt.receipts));
   assert.equal(attempt.receipts[2].storyboardComplete,false);
   assert.equal(attempt.receipts[3].ok,true,JSON.stringify(attempt.receipts));
   const {storyboardRowMenu}=await import('./production-storyboard-rows');
   assert.equal(storyboardRowMenu(saved!.doc)?.choices[0].shot_ms,'Berus dekat hidung.');
   const candidate=internal?.[internal.current_script_candidate];
   const plan=internal?.[internal.current_picture_plan];
   assert.match(internal?.current_script_candidate??'',/^script_candidate_/);
   assert.equal(candidate.lines[0].narration_ms,draftLine.narration_ms);
   assert.equal(plan.creator_conclusion_line_id,candidate.lines[0].id);
   assert.equal(plan.phases[1].line_id,candidate.lines[0].id);
   assert.deepEqual(plan.phases[1].detail_source_ranges,
    [{segment_id:'fixture-segment',source_range_seconds:[0,3.5],purpose:'刷子和鼻侧同框，别提前覆盖脸颊',
     short_label:{ms:'Sisi hidung',zh:'鼻侧'}},
     {segment_id:'fixture-segment',source_range_seconds:[.5,.5],purpose:'定格看脸颊区域',short_label:{ms:'Pipi',zh:'脸颊'}}]);
   const projectedPlan=(await copyTeachingPacketFromDoc(saved!.doc)).units[0].picture_plan!;
   assert.deepEqual(projectedPlan.line_source_ranges[0].evidence_source_ranges,
    [{segment_id:'fixture-segment',source_range_seconds:[0,4.5]}]);
   assert.deepEqual(projectedPlan.line_source_ranges[0].context_source_ranges,plan.phases[1].detail_source_ranges);
   assert.notEqual(saved?.revision,task.completed.analysis?.artifact?.revision);
   if(projected!=='save'){
    const stopped=await productionTaskStore.load(task.projectId,task.taskId);
    assert.equal(stopped.status,'blocked');
    assert.match(stopped.error??'',/No output generated/);
    assert.equal(stopped.completed.blueprint,undefined);
    assert.equal(stopped.repairs,0);
    if(projected==='superseded')assert.equal(saved?.doc.timelines[0].name,'Newer editor save');
    assert.equal(stopped.projectRevision,projected==='interrupted'?saved?.revision:originalRevision,
     'an interrupted first draft keeps its own durable revision without adopting another write');
    panelRequest=async(req,res)=>{
     const query=new URL(req.url!,origin).searchParams;
     await readInterruptedPanel(task.projectId,origin,query,req,res,async()=>{throw Error('read-only panel fixture');},stopped);
    };
    try{
     const query=new URLSearchParams({view:'panel',projectId:task.projectId});
     const response=await realFetch(origin+'/api/clipmentor/production-task?'+query,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
     assert.equal(response.status,200);
     const {task:panel}=await response.json();
     assert.equal(panel.revision,stopped.projectRevision);
     assert.equal(panel.status,'blocked');
     assert.equal(panel.blueprintRevision,undefined,'a durable checkpoint is not a completed blueprint');
    }finally{panelRequest=undefined;}
   }
  }else{
   assert.equal(internal,undefined);
   assert.match(attempt.receipts[0].error??'',/script_candidate_id/);
   const stopped=await productionTaskStore.load(task.projectId,task.taskId);
   assert.equal(stopped.teachingWriteFailures?.first.length,1);
   assert.match(stopped.teachingWriteFailures?.second?.failure.error??'',/picture_plan_id/);
   assert.match(stopped.error??'',/production_teaching_write_no_progress/);
  }
 }
 console.log('PASS interrupted first draft keeps its durable revision on the workbench and refuses a concurrent replacement');
 console.log('PASS modern first copy writes through the worker and a repeated group write stops without a third author request');
 console.log('PASS qualified first copy saves on the unchanged project and rejects real definition or same-ID evidence changes');
 for(const [feedback,rewind] of [
  ['第1组教学方向是错的。',true],
  ['第1组教错了。',true],
  ['不是字幕的问题而是教学方向错了。',true],
  ['不是说，教学方向错了，只改字幕。',false],
  ['只把“第1组，教学方向错了。”这句字幕删掉。',false],
  ['字幕箭头方向错了，只把箭头改向右。',false],
  ['不用判断是方向错了还是字幕错了，只改字幕。',false],
  ['【教错了】四字删掉。',false],
  ['这组教学方向错了。',false],
  ['第1组教错了吗',false],
 ] as const)assert.equal(rejectsTeachingDirection(feedback),rewind,feedback);
 const {createMiniConnect}=await import('../../desktop/mini-connect');
 const {clipMentorProductionPlugin}=await import('../plugins/clipmentor-production');
 const {ffmpegBin}=await import('../media-binaries');
 const {uploadDir:fixtureMediaDir}=await import('../media-dir');
 const sourceName='qualification-fixture.mp4',sourcePath=join(fixtureMediaDir(),sourceName);
 await mkdir(fixtureMediaDir(),{recursive:true});
 execFileSync(ffmpegBin(),['-v','error','-y','-f','lavfi','-i','color=size=108x192:rate=30:duration=4.5','-c:v','libx264',sourcePath]);
 const {sha256File}=await import('../../shared/node-content-hash');
 const withCopy=(await loadOfflineStoredProject('teaching-first-copy-unchanged'))!.doc;
 // Replay the archived G3 teaching fields and first line on the suite's single-group transport fixture.
 {
  const {registration,spokenLine,originalFinding}=greenMakesFirstCopy;
  const doc=structuredClone(firstCopyDoc);
  const analysis=doc.clipMentorAnalysis!;
  const baseline=analysis.source_breakdown!;
  const unit=baseline.units[0],point=baseline.points[0];
  unit.unit_id=greenMakesFirstCopy.unit;
  point.point_id=registration.point_id;
  unit.coverage[0].point_id=point.point_id;
  Object.assign(analysis.points[0],{unit_id:unit.unit_id,point_id:point.point_id});
  analysis.blueprint[0].unit_id=unit.unit_id;
  analysis.blueprint[0].point_ids=[point.point_id];
  point.buying_concern=registration.buying_concern;
  point.teaching_question=registration.teaching_question;
  point.teaching_basis!.connection=registration.first_glance;
  point.teaching_basis!.claim_limit=registration.claim_limit;
  unit.teaching_selection={decision:registration.decision,first_glance:registration.first_glance,
   omission_loss:registration.omission_loss,basis:'observed',buyer_roles:['reassurance']};
  const task=await taskFor('green-makes-g3-purpose',doc,0);
  task.input.panelDelivery!.firstGlanceWriting=true;
  task.input.blueprintGeneration={qualityRules:'v1',revisitPolicy:'picture-phases-v1',authorEvidence:'scoped-source-v1',
   spokenReview:'three-layers-v5',visualReview:'candidate-frames-v1'};
  await productionTaskStore.save(task);
  captureFirstCopy=[];
  await advanceProductionTask(task,productionStageWorker);
  assert.equal(captureFirstCopy.length,1,task.error);
  const authorMessage=JSON.parse(captureFirstCopy[0]).messages.find((m:{role:string})=>m.role==='user').content;
  const author=JSON.parse(authorMessage);
  assert(author.firstCopyGroups.length,'capture the first-copy writer, not the selection review');
  assert.deepEqual(author.narrationBrief.groups[0].buyerQuestions,[{point_id:point.point_id,
   question:registration.buying_concern,teachingQuestion:registration.teaching_question}]);
  assert.equal(author.teachingPresentation.groups[0].first_glance,registration.first_glance);
  assert(!authorMessage.includes(originalFinding));
  // Keep the two surfaces, selection and evidence intact. They cannot replace a missing buyer question.
  point.buying_concern='待填写';
  const missing=await taskFor('green-makes-g3-purpose-missing',doc,0);
  missing.input.blueprintGeneration=task.input.blueprintGeneration;
  missing.input.panelDelivery!.firstGlanceWriting=true;
  await productionTaskStore.save(missing);
  await advanceProductionTask(missing,productionStageWorker);
  assert.match(String(missing.repairContext?.diagnostics?.teaching_baseline_issue),/买家问题为空/);
  assert.equal(captureFirstCopy.length,1,'the unregistered purpose must not dispatch another writer');
  captureFirstCopy=undefined;
  point.buying_concern=registration.buying_concern;

  // Supply an actual saved line to the independent review; leave the old verdict available only as editorial context.
  const saved=structuredClone(withCopy.clipMentorAnalysis!.blueprint[0]);
  saved.unit_id=unit.unit_id;
  saved.point_ids=[point.point_id];
  const review=(saved as {internal_review:Record<string,any>}).internal_review;
  const line=review[review.current_script_candidate].lines[0];
  const plan=review[review.current_picture_plan];
  for(const phase of plan.phases)if(phase.line_id===line.id)phase.line_id=spokenLine.id;
  if(plan.creator_conclusion_line_id===line.id)plan.creator_conclusion_line_id=spokenLine.id;
  for(const cue of plan.viewer_stage_cues.revisit)cue.line_ids=cue.line_ids.map((id:string)=>id===line.id?spokenLine.id:id);
  Object.assign(line,{id:spokenLine.id,point_ids:[point.point_id],narration_ms:spokenLine.narration_ms,caption_lines:[spokenLine.narration_ms]});
  plan.selected_narration=[structuredClone(line)];
  doc.clipMentorAnalysis!.blueprint=[saved];
  const reviewer={...task,stage:'copy_review' as const,effects:{},input:{...task.input,
   panelDelivery:{...task.input.panelDelivery!,editorialPolicy:'exemplar-v1' as const,creatorQuality:'v1' as const},
   blueprintGeneration:{...task.input.blueprintGeneration,creatorRules:'creator-teaching-v3' as const}}};
  const source=teachingBaselineSource(doc,reviewer,[],originalFinding);
  assert(source.blindSpoken);
  assert.equal(source.creatorWorksheet?.copy?.[0].lines[0]?.narration,spokenLine.narration_ms);
  assert.equal(source.objective,originalFinding);
  assert.equal(source.units[0].points[0].buying_concern,registration.buying_concern.normalize('NFKC'));
  // Hold the Malay fixed and change the editor's answer key. Even the reader's system text must stay identical.
  point.buying_concern='买家怎么比较两次展示？';
  const alternate=teachingBaselineSource(doc,reviewer,[],'这是一份不同的编辑意见。');
  assert.notEqual(alternate.units[0].points[0].buying_concern,source.units[0].points[0].buying_concern);
  captureFirstListening=[];
  for(const [index,editorSource] of [source,alternate].entries()){
   await assert.rejects(checkTeachingBaseline(reviewer,{signal:new AbortController().signal,
    async effect(_kind,key,work){
     if(!key.startsWith('blind-spoken:'))throw Error('fixture stopped before editorial review');
     return work('green-g3-'+index+'-'+key);
    }},editorSource),/fixture stopped before editorial review/);
  }
  assert.equal(captureFirstListening.length,2);
  const blind=JSON.parse(captureFirstListening[0]);
  assert.deepEqual(JSON.parse(captureFirstListening[1]).messages,blind.messages);
  assert.deepEqual(blind.messages.map((m:{role:string})=>m.role),['system','user']);
  assert(!blind.tools?.length);
  assert.deepEqual(JSON.parse(blind.messages[1].content),[{group:1,transcript:spokenLine.narration_ms,choices:[[[1,2]]]}]);
  for(const answer of [registration.buying_concern,registration.teaching_question,registration.first_glance,
   registration.omission_loss,registration.claim_limit,originalFinding]){
   assert(!captureFirstListening[0].normalize('NFKC').includes(answer.normalize('NFKC')),'blind request disclosed '+answer);
  }
  captureFirstListening=undefined;
  console.log('PASS Green Makes G3 registered buyer purpose reaches first copy; missing purpose stops dispatch; blind reader gets only the archived Malay line');
 }
 const sourceHash=await sha256File(sourcePath);
 const bindFixtureMedia=(doc:ProjectDoc)=>JSON.parse(JSON.stringify(doc)
  .replaceAll('a'.repeat(64),sourceHash).replaceAll('judy-fixture.mp4',sourceName)) as ProjectDoc;
 const boardDoc=bindFixtureMedia(withCopy);
 // The positive is a controlled rewrite of the same teaching point and source evidence.
 const descriptive=narrationCounterexample.items[1].narration_ms;
 const actionable='Jangan tamatkan syot masa berus masih menutup sisi hidung. Tahan syot sampai berus beralih supaya pembeli boleh nilai sendiri betapa ketaranya kesan coklat itu.';
 const narrationDoc=(spoken:string,palette=false)=>{
  const doc=structuredClone(boardDoc);
  doc.clipMentorAnalysis!.source_breakdown!.units[0].coverage[0].reason='提前切走会丢失刷头离开后的鼻侧色痕。';
  const candidate=(doc.clipMentorAnalysis!.blueprint[0] as {internal_review:Record<string,any>}).internal_review;
  const line={narration_ms:spoken,caption_lines:[spoken]};
  Object.assign(candidate[candidate.current_script_candidate].lines[0],line);
  for(const selected of candidate[candidate.current_picture_plan]?.selected_narration??[])Object.assign(selected,line);
  if(palette){
   const analysis=doc.clipMentorAnalysis!;
   analysis.source_breakdown!.units[0].coverage[0].reason='分别介绍两盘会让买家依赖上一镜的记忆来比。';
   analysis.evidence[0].text='两盘打开且编号和色格同框。';
   const point=analysis.source_breakdown!.points[0];
   point.teaching_question='为什么把编号和两盘色格留在同一镜头？';
   point.buying_concern='怎么把盘色和编号准确对上？';
   Object.assign(point.teaching_basis!,{selling_point:'两盘棕色格色调不同',method:'两盘打开并保留对应编号',
    connection:'买家可以在同一画面反复比较，无需跨镜头记颜色。'});
  }
  return doc;
 };
 const runNarration=(id:string)=>({
  signal:new AbortController().signal,
  effect:async<T>(_kind:unknown,_key:unknown,work:(id:string)=>Promise<T>)=>work(id),
 });
 {
  const draft=narrationDoc(actionable);
  const task=await taskFor('teaching-observation-handoff',draft,0,'exemplar-v1');
  task.stage='copy_review';
  task.completed.blueprint={at:Date.now(),artifact:{revision:task.projectRevision}};
  const beforeImport=structuredClone(task);
  const analysis=draft.clipMentorAnalysis!,subject={revision:analysis.revision,
   units:analysis.source_breakdown!.units.map(unit=>({unit_id:unit.unit_id}))};
  const operationId='1d1e028c-2a74-4720-a99c-5ac759b484bd';
  const receipt={status:'completed',projectId:task.projectId,subject,source_hash:sourceHash,result:{
   operationId,subject,source_hash:sourceHash,validation:{status:'valid'},actual_handoff_verified:false,complete_film_accepted:false,
   raw_observation:{windows:[{window_id:'fixture-group:0',evidence:[{start_seconds:0.5,end_seconds:0.7,
    visible:'原片回执记录刷头靠近鼻侧。',audible:''}]}]},
  }};
  const {sourceVideoDependencies}=await import('./source-video');
  const directory=sourceVideoDependencies().directory;
  await mkdir(directory,{recursive:true});
  await writeFile(join(directory,operationId+'.json'),JSON.stringify(receipt));
  task.effects['blueprint:initial:0:'+operationId]={kind:'observation',status:'completed',operationId,result:{status:200}};
  beforeImport.effects=structuredClone(task.effects);
  let submitted=0;
  const stop=Error('reached independent dispatch');
  const stage={signal:AbortSignal.timeout(10_000),async effect(kind:string,key:string){
   assert.equal(kind,'model');assert.match(key,/^teaching-baseline:/);submitted++;throw stop;
  }};
  await assert.rejects(productionStageWorker(task,stage),error=>error===stop);
  assert.equal(submitted,1);
  const imported=(await loadOfflineStoredProject(task.projectId))!;
  assert.equal(imported.revision,task.projectRevision);
  assert.equal(task.completed.blueprint?.artifact.revision,imported.revision);
  assert.deepEqual(imported.doc.clipMentorAnalysis!.blueprint,draft.clipMentorAnalysis!.blueprint);
  assert(imported.doc.clipMentorAnalysis!.evidence.some(e=>e.text==='原片回执记录刷头靠近鼻侧。'));
  assert.equal(task.repairs,0);
  await assert.rejects(productionStageWorker(beforeImport,stage),error=>error===stop);
  assert.equal(beforeImport.projectRevision,imported.revision,'recover exactly the host evidence commit after a checkpoint interruption');
  assert.equal((await loadOfflineStoredProject(task.projectId))!.revision,imported.revision,'replaying a receipt does not write again');
  await setStoredEntry('project:'+task.projectId,{...imported.doc,assets:imported.doc.assets.map(asset=>({...asset,name:'Changed elsewhere'}))});
  await assert.rejects(productionStageWorker(task,stage),/production_project_changed/);
  assert.equal(submitted,2,'a different project revision never gets submitted');
  console.log('PASS source observation continues to independent review, survives an uncheckpointed evidence commit, and refuses another project change');
 }
 const description=narrationDoc(descriptive);
 const badNarrationTask=await taskFor('teaching-final-narration-description',description,0,'exemplar-v1');
 badNarrationTask.stage='copy_review';
 calls=[];
 const narrationReject=await productionStageWorker(badNarrationTask,runNarration('fixture-narration-no'));
 assert.equal(narrationReject.repair,'blueprint');
 assert.match(String(narrationReject.artifact.teaching_baseline_issue),/基线有、口播没有/);
 assert.equal(narrationReject.artifact.teaching_rebuild,undefined,'a supported baseline is preserved');
 assert.deepEqual(calls,['baseline']);
 assert(independentPrompts.at(-1)!.includes(descriptive));
 assert(independentPrompts.at(-1)!.includes('提前切走会丢失刷头离开后的鼻侧色痕。'));
 assert.match(independentPrompts.at(-1)!,/baseline_criterion/);
 const returned=(narrationReject.artifact.narration_repair_findings as Array<{baseline_criterion?:{field:string;quote:string}}>)[0];
 assert.deepEqual(returned.baseline_criterion,{field:'connection',quote:description.clipMentorAnalysis!.source_breakdown!.points[0].teaching_basis!.connection});
 for(const [invalid,expected] of [
  ['missing-criterion','teaching_final_narration_baseline_criterion_invalid'],
  ['new-criterion','teaching_final_narration_baseline_criterion_invalid'],
  ['partial-criterion','teaching_final_narration_baseline_criterion_invalid'],
  ['no-claim-quote','teaching_final_narration_receipt_invalid'],
  ['bare-unit','teaching_final_narration_unit_finding_unbound'],
 ] as const){
  narrationAction=invalid;calls=[];
  const failed=await taskFor('teaching-final-narration-'+invalid,description,3,'exemplar-v1');
  failed.stage='copy_review';
  await advanceProductionTask(failed,productionStageWorker,productionTaskStore);
  assert.equal(failed.status,'blocked');
  assert.equal(failed.error,'Error: '+expected);
  assert.equal(failed.repairs,0,'invalid review cannot dispatch a new author repair');
  assert.deepEqual(calls,['baseline']);
 }
 narrationAction=undefined;
 const legacyRepair=await taskFor('teaching-final-narration-legacy-dispatch',description,3,'exemplar-v1');
 legacyRepair.stage='blueprint';
 const priorFinding=structuredClone(narrationReject.artifact.narration_repair_findings as Array<Record<string,unknown>>);
 delete priorFinding[0].baseline_criterion;
 legacyRepair.repairContext=readProductionRepairContext({...narrationReject.artifact,narration_repair_findings:priorFinding});
 await productionTaskStore.save(legacyRepair);
 const resumedLegacyRepair=await productionTaskStore.load(legacyRepair.projectId,legacyRepair.taskId);
 calls=[];
 await advanceProductionTask(resumedLegacyRepair,productionStageWorker,productionTaskStore);
 assert.equal(resumedLegacyRepair.status,'blocked');
 assert.match(resumedLegacyRepair.error??'',/teaching_final_narration_baseline_criterion_missing_in_saved_review/);
 assert.deepEqual(calls,[],'a stored unbound review cannot authorize any dispatch after upgrade');
 const staleRepair=await taskFor('teaching-final-narration-reselected-point',description,3,'exemplar-v1');
 staleRepair.stage='blueprint';
 const staleFinding=structuredClone(narrationReject.artifact.narration_repair_findings as Array<{baseline_criterion:{quote:string}}>);
 staleFinding[0].baseline_criterion.quote='旧选题里已经被替换的判断要求。';
 staleRepair.repairContext=readProductionRepairContext({...narrationReject.artifact,narration_repair_findings:staleFinding});
 await assert.rejects(productionStageWorker(staleRepair,runNarration('fixture-narration-stale-dispatch')),
  /teaching_final_narration_baseline_criterion_stale_in_saved_review/);
 assert.deepEqual(calls,[],'a changed criterion cannot dispatch with an obsolete repair');
 staleRepair.stage='analysis';
 delete staleRepair.completed.analysis;
 await advanceProductionTask(staleRepair,async current=>{
  if(current.stage==='analysis')return {artifact:{revision:current.projectRevision}};
  assert.equal(current.stage,'blueprint');
  assert.equal(current.repairContext?.activeRepair?.narration_repair_findings,undefined,'a completed reselection retires obsolete narration authority');
  throw Error('fixture stops before new author dispatch');
 },productionTaskStore);
 assert.match(staleRepair.error??'',/fixture stops before new author dispatch/);
 const paletteCopy=narrationCounterexample.items[0].narration_ms;
 const paletteTask=await taskFor('teaching-final-narration-palette-description',narrationDoc(paletteCopy,true),0,'exemplar-v1');
 paletteTask.stage='copy_review';
 const paletteRejection=await productionStageWorker(paletteTask,runNarration('fixture-narration-palette-no'));
 assert.equal(paletteRejection.repair,'blueprint');
 assert.match(String(paletteRejection.artifact.teaching_baseline_issue),/缺少分开拍/);
 assert(independentPrompts.at(-1)!.includes(paletteCopy));
 badNarrationTask.repairContext=readProductionRepairContext(narrationReject.artifact);
 const narrationRepair=await productionAuthorTaskData({...badNarrationTask,stage:'blueprint',repairContext:readProductionRepairContext({
  ...narrationReject.artifact,repair:{prior:[]},
 })},description,{policy:null,references:[]});
 assert.deepEqual(narrationRepair.narrationRepair?.findings,narrationReject.artifact.narration_repair_findings,
  'author sees group-specific narration findings even with an older copy-review repair attached');
 assert.match(narrationRepair.narrationRepair!.instruction,/保留已核选题/);
 calls=[];
 await assert.rejects(productionStageWorker(badNarrationTask,runNarration('fixture-narration-repeat')),/teaching_final_narration_repair_no_progress/);
 assert.deepEqual(calls,[]);
 const unsupportedApplication='Dia dah sapu bedak di bawah mata.';
 const twoLineDraft=narrationDoc(unsupportedApplication);
 const twoLineInternal=(twoLineDraft.clipMentorAnalysis!.blueprint[0] as {internal_review:Record<string,any>}).internal_review;
 const currentCandidate=twoLineInternal[twoLineInternal.current_script_candidate];
 currentCandidate.lines.push({...currentCandidate.lines[0],id:'fixture-sibling',narration_ms:'Pada bahagian ini.',caption_lines:['Pada bahagian ini.']});
 const citedTask=await taskFor('teaching-final-narration-cited-line',twoLineDraft,3,'exemplar-v1');
 citedTask.stage='copy_review';
 const adviceText='仅用于核对作者入口的选材建议';
 citedTask.input.doneCriteria=[{kind:'source_teaching',source:{assetId:citedTask.input.sourceAssetId,sha256:sourceHash},
  quote:'保留画面所能支持的讲解',guidance:[{category:'temporarily_unused',text:adviceText,
   source:{who:'fixture author',reference:'fixture selection discussion'},
   rationale:'先对照另一段有证据的动作。',reconsiderWhen:'用法组调整时重新看。'}],
  closing:{status:'weak_candidate',note:'已登记待核线索',evidenceRange:[3.5,4.5]}}];
 narrationAction='cited-fact';
 const citedRepair=await productionStageWorker(citedTask,runNarration('fixture-narration-cited-line'));
 assert.equal(citedRepair.repair,'blueprint');
 assert(!independentPrompts.at(-1)!.includes(adviceText),'author suggestions cannot influence the independent verdict as review requirements');
 const unsupportedFinding=(citedRepair.artifact.narration_repair_findings as Array<{quote:string;baseline_criterion:{field:string}}>)[0];
 assert.equal(unsupportedFinding.quote,unsupportedApplication);
 assert.equal(unsupportedFinding.baseline_criterion.field,'claim_limit');
 const siblingEdit=structuredClone(twoLineDraft);
 const siblingInternal=(siblingEdit.clipMentorAnalysis!.blueprint[0] as {internal_review:Record<string,any>}).internal_review;
 Object.assign(siblingInternal[siblingInternal.current_script_candidate].lines[1],
  {narration_ms:'Di sini.',caption_lines:['Di sini.']});
 const siblingTask=await taskFor('teaching-final-narration-sibling-only-edit',siblingEdit,3,'exemplar-v1');
 siblingTask.stage='copy_review';
 siblingTask.input.doneCriteria=citedTask.input.doneCriteria;
 siblingTask.repairContext=readProductionRepairContext(citedRepair.artifact);
 calls=[];
 await assert.rejects(productionStageWorker(siblingTask,runNarration('fixture-narration-sibling-only-edit')),/teaching_final_narration_repair_no_progress/);
 assert.deepEqual(calls,[],'editing an uncited sibling cannot re-review the same rejected line');
 narrationAction='cited-teaching';
 const missingLesson=await productionStageWorker(citedTask,runNarration('fixture-narration-cited-teaching'));
 siblingTask.repairContext=readProductionRepairContext(missingLesson.artifact);
 await assert.rejects(productionStageWorker(siblingTask,{
  signal:new AbortController().signal,
  async effect(){throw Error('the amended teaching point reached review');},
 }),/the amended teaching point reached review/);
 const superficialRewrite=narrationDoc(descriptive+' Ini yang penonton nampak.');
 const repeatedTask=await taskFor('teaching-final-narration-repeat-finding',superficialRewrite,3,'exemplar-v1');
 repeatedTask.stage='copy_review';
 repeatedTask.repairContext=readProductionRepairContext(narrationReject.artifact);
 narrationAction='same-finding';
 calls=[];
 await advanceProductionTask(repeatedTask,productionStageWorker,productionTaskStore);
 assert.equal(repeatedTask.status,'blocked');
 assert.match(repeatedTask.error??'',/teaching_final_narration_repair_no_progress: 同一讲解缺口/);
 assert.equal(repeatedTask.repairs,0,'the second identical finding must not dispatch another repair');
 assert.deepEqual(calls,['baseline']);
 const stopped=await productionTaskStore.load(repeatedTask.projectId,repeatedTask.taskId);
 assert.equal(stopped.repairContext?.diagnostics?.revision,repeatedTask.projectRevision);
 assert(Object.values(stopped.effects).some(effect=>effect.status==='completed'),'preserve the second independent receipt');
 await advanceProductionTask(stopped,async()=>{throw Error('a paused repair must not restart');},productionTaskStore);
 assert.equal(stopped.sequence,repeatedTask.sequence);
 narrationAction=undefined;
 calls=[];
 badNarrationTask.blueprintFeedback='核对这段是否教会达人决定在哪一刻收镜。';
 badNarrationTask.blueprintFeedbackRevision=badNarrationTask.projectRevision;
 const checkedNewScope=await productionStageWorker(badNarrationTask,runNarration('fixture-narration-new-scope'));
 assert.equal(checkedNewScope.repair,'blueprint');
 assert.deepEqual(calls,['baseline'],'prior rejection of the old brief does not suppress a fresh human question');
 delete badNarrationTask.blueprintFeedback;
 delete badNarrationTask.blueprintFeedbackRevision;
 narrationAction='missing';
 delete badNarrationTask.repairContext;
 await assert.rejects(productionStageWorker(badNarrationTask,runNarration('fixture-narration-missing')),/teaching_final_narration_receipt_invalid/);
 narrationAction='wrong-quote';
 await assert.rejects(productionStageWorker(badNarrationTask,runNarration('fixture-narration-false-quote')),/teaching_final_narration_receipt_invalid/);
 narrationAction='missing-basis';
 await assert.rejects(productionStageWorker(badNarrationTask,runNarration('fixture-narration-missing-basis')),/teaching_final_narration_receipt_invalid/);
 narrationAction=undefined;
 const correctedNarration=narrationDoc(actionable);
 assert.equal(confirmedTeachingDigest(description),confirmedTeachingDigest(correctedNarration));
 const goodNarrationTask=await taskFor('teaching-final-narration-decision',correctedNarration,0,'exemplar-v1');
 goodNarrationTask.stage='copy_review';
 const acceptedNarration=await checkTeachingBaseline(goodNarrationTask,runNarration('fixture-narration-yes'),
  teachingBaselineSource(correctedNarration,goodNarrationTask,[]));
 assert.equal(acceptedNarration.review.feedback_scope,'none');
 assert.doesNotMatch(independentPrompts.at(-1)??'',/feedback_scope|feedback_requires_baseline/,
  'the reviewer must not be asked to classify feedback on a first draft');
 assert.equal(acceptedNarration.review.narration_checks?.[0].status,'ok');
 assert.equal(acceptedNarration.review.narration_checks?.[0].quote,actionable);
 unexpectedInitialFeedbackScope=true;
 const legacyInitial=await checkTeachingBaseline(goodNarrationTask,runNarration('fixture-narration-unexpected-feedback-scope'),
  teachingBaselineSource(correctedNarration,goodNarrationTask,[]));
 assert.equal(legacyInitial.review.feedback_scope,'none','a provider cannot invent a feedback round');
 unexpectedInitialFeedbackScope=false;
 // Both examples from the operator are references for the decision, not approved copy.
 const paletteReference='Dia letak 02 dan 06 sebelah-menyebelah dengan kod masing-masing nampak sekali, jadi penonton tak perlu ingat warna palet tadi untuk membandingkan.';
 const noseReference='Bila berus dialihkan, kamera masih dekat dengan sisi hidung, jadi garis coklat itu nampak jelas tanpa terlindung. Penonton boleh nilai sendiri sejelas mana ia pada muka dia ketika itu.';
 const humanNarration=narrationDoc(paletteReference,true);
 for(const [id,doc,quote] of [['palette',humanNarration,paletteReference],['nose',narrationDoc(noseReference),noseReference]] as const){
  const task=await taskFor('teaching-final-narration-reference-'+id,doc,0,'exemplar-v1');
  task.stage='copy_review';
  const accepted=await checkTeachingBaseline(task,runNarration('fixture-human-narration-yes-'+id),teachingBaselineSource(doc,task,[]));
  assert.equal(accepted.review.narration_checks?.[0].quote,quote);
 }
 {
  const doc=structuredClone(correctedNarration);
  const ledger=doc.clipMentorAnalysis!.source_breakdown!;
  ledger.creator_quality={opening:'成绩先提问，再带入原片拍法。',balance:'把实际回看与拍摄取舍配对。'};
  const keptEvidence=ledger.points[0].teaching_basis!.evidence_ids[0];
  ledger.units[0].teaching_selection={
   decision:'刷头离开后保留鼻侧',first_glance:'看得到无遮挡时色痕有多明显',omission_loss:'看不清真实颜色',
   basis:'observed',buyer_roles:['reassurance'],creator_quality:{next_decision:'刷头离开后再切画面。',
    narration_why:'笔触不遮住结果才能看清颜色。',still_focus:'停留看鼻侧色痕。',
    analogy:{entry:'TS-05',evidence_ids:[keptEvidence],application:'让参照与颜色同屏。',difference:'这里看的是一个部位。'}}};
  const unit=doc.clipMentorAnalysis!.blueprint[0] as {internal_review:Record<string,any>};
  const internal=unit.internal_review, candidate=internal[internal.current_script_candidate], plan=internal[internal.current_picture_plan];
  const goodId=candidate.lines[0].id, wrongId='action-only-line';
  const action={...candidate.lines[0],id:wrongId,narration_ms:'Dia gerakkan berus.',caption_lines:['Dia gerakkan berus.']};
  candidate.lines.push(action);
  plan.selected_narration=structuredClone(candidate.lines);
  const task=await taskFor('creator-conclusion-publication',doc,0,'exemplar-v1');
  task.stage='copy_review';
  task.input.panelDelivery!.creatorQuality='v1';
  const base=acceptedNarration.review;
  const receipt=(lineId:string)=>({...base,creator_checks:{
   film:creatorFilmQuestions.map(question=>({question,status:'ok',answer:'先提问题，再用实际原片解释。'})),
   groups:[{unit_id:ledger.units[0].unit_id,conclusion_line_id:lineId,checks:creatorGroupQuestions.map(question=>
    ({question,status:'ok',answer:'让观众看到刷头离开后的真实结果。'})),
    analogy:{status:'ok',answer:'参照物能让可见结果更好定位。',evidence_id:keptEvidence}}],
  }});
  const creatorValidation=(lineId:string)=>{plan.creator_conclusion_line_id=lineId;
   return validateTeachingBaselineReview(receipt(lineId),teachingBaselineSource(doc,task,[]));};
  const ok=creatorValidation(goodId);
  assert.equal(ok.creator_checks?.groups[0].checks.find(check=>check.question==='narration_why')?.status,'ok');
  const wrong=creatorValidation(wrongId);
  assert.equal(wrong.creator_checks?.groups[0].checks.find(check=>check.question==='narration_why')?.status,'fix');
  const rejected=structuredClone(receipt(wrongId));
  rejected.creator_checks.film.pop();
  rejected.narration_checks![0]={...rejected.narration_checks![0],status:'fix',reason:'现行句只报动作。',
   baseline_criterion:{field:'connection',quote:ledger.points[0].teaching_basis!.connection}};
  const preserved=validateTeachingBaselineReview(rejected,teachingBaselineSource(doc,task,[]));
  assert.equal(preserved.narration_checks?.[0].status,'fix');
  assert.equal(preserved.creator_checks,undefined);
  const partial=structuredClone(receipt(wrongId));
  partial.creator_checks.film.pop();
  const why=partial.creator_checks.groups[0].checks.find(check=>check.question==='narration_why')!;
  why.status='fix';why.answer='现行句只报刷子动了。';
  assert.throws(()=>validateTeachingBaselineReview(partial,teachingBaselineSource(doc,task,[])),/creator_incomplete_review_with_rejection/);
  console.log('PASS independent final read binds both decisions to the same current line and preserves a valid negative when the added worksheet is incomplete');
  const decision='fixture-nose-result';
  ledger.units[0].teaching_selection.creator_quality!.confirmed_decision_id=decision;
  task.input.panelDelivery!.blueprintQuality='v1';
  task.input.doneCriteria=[{
   kind:'source_teaching',source:{assetId:task.input.sourceAssetId,sha256:sourceHash},
   quote:'已确认同一组选题。',guidance:[{category:'teaching_decision',text:'保留无遮挡时的鼻侧近景。',
    source:{who:'editor',reference:'confirmed test control'},rationale:'近景保留肉眼参照。',
    reconsiderWhen:'原片证据改变。',confirmedDecisionId:decision,narrationRelationship:'说明刷头离开后，观众据近景能判断鼻侧色痕。'}],
   closing:{status:'weak_candidate',note:'无已确认促单组。',evidenceRange:[3.5,4.5]},
  }];
  // The two registered lines have their own picture rows, including the action-only control.
  const picture=plan.phases.find((phase:any)=>phase.line_id===goodId);
  plan.phases.push({...picture,line_id:wrongId});
  plan.viewer_stage_cues.revisit[0].line_ids.push(wrongId);
  const requirements=panelBlueprintRequirementsDigest(null);
  const reviewed=async(operationId:string,frames?:Parameters<typeof checkTeachingBaseline>[5],
   source=teachingBaselineSource(doc,task,[]))=>checkTeachingBaseline(task,{
   signal:new AbortController().signal,
   hasEffect(kind,key){return task.effects[`copy_review:initial:${task.repairs}:${key}`]?.kind===kind;},
   async effect<T>(kind:import('./production-task').EffectKind,key:string,work:(id:string)=>Promise<T>,recover?:(id:string)=>Promise<T>){
    const id=`copy_review:initial:${task.repairs}:${key}`,old=task.effects[id];
    const originalId=old?.operationId??operationId;
    const result=old?await recover!(originalId):await work(originalId);
    task.effects[id]={kind,status:'completed',operationId:originalId,result};
    return result;
   },
  },source,requirements,undefined,frames);
  plan.creator_conclusion_line_id=goodId;
  const positive=await reviewed('creator-relationship-bound-pass');
  assert.match(independentPrompts.at(-1)!,/required_relationship/);
  const request=JSON.parse(JSON.parse(independentPrompts.at(-1)!).find((message:{role:string})=>message.role==='user').content);
  assert.deepEqual(Object.keys(request.creatorWorksheet.questions).sort(),[...creatorFilmQuestions,...creatorGroupQuestions].sort());
  assert.equal(request.creatorWorksheet.copy[0].required_relationship,'说明刷头离开后，观众据近景能判断鼻侧色痕。');
  assert.equal(request.creatorWorksheet.copy[0].conclusion,goodId);
  assert.equal(request.creatorWorksheet.copy[0].lines.find((line:{id:string})=>line.id===goodId).narration,actionable);
  assert.deepEqual(Object.keys(request.creatorWorksheet.groups[0].analogy).sort(),
   ['application','difference','evidence_ids','limit','mistake','payoff','why']);
  const published=panelNarrationPublication(doc,task,positive.digest,requirements);
  assert.equal(published.independentNarrationAnswers[0].quote,actionable);
  plan.creator_conclusion_line_id=wrongId;
  assert.throws(()=>panelNarrationPublication(doc,task,positive.digest,requirements),/human_blueprint_narration_receipt_missing/,
   'an earlier positive receipt cannot authorize an altered conclusion, even if the spoken rows remain unchanged');
  task.repairs++;
  relationshipMiss={reason:'选中的马来语句只报动作。',paired:true};
  const negative=await reviewed('creator-relationship-bound-reject');
  relationshipMiss=undefined;
  assert.equal(negative.review.creator_checks?.groups[0].checks.find(check=>check.question==='narration_why')?.status,'fix');
  assert.equal(negative.review.narration_checks?.[0].status,'fix');
  assert.throws(()=>panelNarrationPublication(doc,task,negative.digest,requirements),/human_blueprint_narration_not_passed/);
  console.log('PASS source-specific relation traverses actual combined copy review and bound publication; changed pointer and paired rejection refuse publication');
  task.repairs++;
  task.input.blueprintGeneration={qualityRules:'v1',creatorRules:'creator-teaching-v3'};
  plan.creator_conclusion_line_id=goodId;
  plan.viewer_stage_cues.layout={placement:'top_strip'};
  const updated=await reviewed('creator-v3-picture-and-copy');
  const sent=JSON.parse(JSON.parse(independentPrompts.at(-1)!).find((message:{role:string})=>message.role==='user').content).creatorWorksheet;
  assert.deepEqual(Object.keys(sent.questions).sort(),
   [...creatorFilmQuestions,...creatorGroupQuestions,'stage_visual','evidence_boundary','copy_form','picture_support'].sort());
  assert.match(sent.questions.copy_form,/哪几个马来语词/);
  assert.doesNotMatch(sent.questions.copy_form,/第三人称/);
  assert.equal(sent.picture_evidence[0].stages.original.backgroundColor,'#0D5EA6');
  assert.equal(sent.picture_evidence[0].stages.explanation.color,'#2F261A');
  task.repairs++;
  task.input.blueprintGeneration.visualReview='candidate-frames-v1';
  const pixels=Buffer.from([0xff,0xd8,0xff,0xd9]);
  const frame={unit:ledger.units[0].unit_id,lineIds:[goodId],row:'fixture/2',window:[1,2] as [number,number],seconds:1.2,
   sha256:createHash('sha256').update(pixels).digest('hex'),base64:pixels.toString('base64'),shortLabel:undefined};
  const secondPixels=Buffer.from([0xff,0xd8,1,0xff,0xd9]);
  const secondFrame={...frame,row:'fixture/3',seconds:1.7,base64:secondPixels.toString('base64'),
   sha256:createHash('sha256').update(secondPixels).digest('hex')};
  const visuals={revision:task.projectRevision!,frames:[frame,secondFrame]};
  calls=[];attachedPictureVerdict='fix';
  const visual=await reviewed('creator-v3-inline-pictures',visuals);
  attachedPictureVerdict=undefined;
  assert.deepEqual(calls,['baseline'],'images use the existing single independent request');
  assert.match(independentPrompts.at(-1)!,/data:image\/jpeg;base64,/u);
  const submitted=JSON.parse(independentPrompts.at(-1)!).find((message:{role:string})=>message.role==='user').content;
  for(const [index,expected] of visuals.frames.entries()){
   const label=JSON.parse(submitted[index*2+1].text);
   assert.deepEqual([label.frame_index,label.unit_id,label.row,label.source_seconds],[index+1,expected.unit,expected.row,expected.seconds]);
   assert.equal(submitted[index*2+2].image_url.url,'data:image/jpeg;base64,'+expected.base64,
    'each image is immediately preceded by its own reference, even after transport serialization');
  }
  assert.equal(visual.review.creator_checks?.groups[0].checks.find(check=>check.question==='picture_support')?.frame_index,1);
  assert.equal(visual.review.creator_checks?.groups[0].conclusion_line_id,undefined);
  assert.equal(visual.review.narration_checks?.[0].line_id,goodId);
  assert.equal(visual.review.creator_checks?.groups[0].checks.find(check=>check.question==='narration_why')?.status,'ok',
   'a bound narration pass survives a located picture failure without a secondary line selector');
  const wrongVisualLine=structuredClone(visual.review);
  wrongVisualLine.creator_checks!.groups[0].conclusion_line_id=wrongId;
  const wrongVisual=validateTeachingBaselineReview(wrongVisualLine,teachingBaselineSource(doc,task,[]),true,true);
  assert.equal(wrongVisual.creator_checks?.groups[0].checks.find(check=>check.question==='narration_why')?.status,'fix',
   'an explicit contradictory conclusion still fails with a picture rejection');
  {
   const layerTask=structuredClone(task);
   layerTask.input.blueprintGeneration!.spokenReview='three-layers-v1';
   const source=teachingBaselineSource(doc,layerTask,[]);
   const worksheet=source.creatorWorksheet!;
   const group=visual.review.creator_checks!.groups[0];
   const shooting='我会等刷头离开才保留鼻侧近景，让观众看清颜色。';
   const forbidden='原句额外把鼻侧色痕归给特定盘号，原片没有该依据。';
   const layerReport={...structuredClone(visual.review),creator_checks:{film:visual.review.creator_checks!.film,groups:[{
    ...group,conclusion_line_id:goodId,checks:[
     {question:'picture_support',status:'ok',line_id:goodId,frame_index:1,answer:'当前帧能看清鼻侧与刷头。'},
     {question:'teaching_readback',status:'ok',line_id:goodId,answer:shooting},
     {question:'evidence_boundary',status:'ok',line_id:goodId,answer:'有原片可核。',source_choices:[1,1,1]},
    ],
   }]}};
   if(worksheet.questions.ending_speech)layerReport.creator_checks.film=[...layerReport.creator_checks.film,
    {question:'ending_speech',status:'ok',answer:'现行片尾只邀请联系。'}];
   const pointCheck=layerReport.narration_checks![0];
   Object.assign(pointCheck,{status:'fix',reason:forbidden,baseline_criterion:{field:'claim_limit',quote:ledger.points[0].teaching_basis!.claim_limit}});
   const old=validateTeachingBaselineReview(layerReport,source,true,true);
   assert.equal(old.creator_checks!.groups[0].checks[1].status,'fix','old frozen receipt uses its original interpretation');
   layerTask.input.blueprintGeneration!.spokenReview='three-layers-v2';
   const v2=structuredClone(teachingBaselineSource(doc,layerTask,[]));
   const preselection=teachingBaselineSource(doc,{...layerTask,stage:'blueprint'},[]).creatorWorksheet!;
   assert.equal(preselection.layerVersion,'three-layers-v2');
   assert.equal(preselection.copy,undefined);assert.equal(preselection.threeLayers,undefined);
   const {teachingRepairWork}=await import('./teaching-review-router');
   const waiting=teachingRepairWork({feedback_scope:'none',units:[],creator_checks:{film:[],groups:[{
    unit_id:preselection.groups[0].unit_id,checks:[],analogy:{status:'unresolved',answer:'强范例缺少本组来源，可迁移性待核。'},
   }]}},false,[],preselection.layerVersion!);
   assert.deepEqual(waiting.issues,[]);assert.ok(waiting.pause,'unknown analogy at preselection cannot dispatch a selection rewrite');
   const {boundarySourceOptions}=await import('./production-teaching-baseline');
   const paired=[frame,{...secondFrame,lineIds:[wrongId],seconds:4,window:[3.5,4.5] as [number,number]}];
   const judgments=()=>validateTeachingBaselineReview(layerReport,v2,true,true,false,paired).creator_checks!.groups[0].checks;
   assert.deepEqual(judgments().map(item=>[item.status,item.answer]),[
    ['ok','当前帧能看清鼻侧与刷头。'],['ok',shooting],['fix',forbidden],
   ],'a rejected factual attribution must not erase the reader’s valid camera decision');
   pointCheck.line_id=wrongId;
   pointCheck.quote=action.narration_ms;
   assert.equal(judgments()[1].status,'ok','a factual error in a supporting sentence cannot invalidate the main teaching');
   assert.equal(judgments()[2].line_id,wrongId,'the fact check names the actual offending sentence');
   Object.assign(pointCheck,{line_id:goodId,quote:actionable,reason:'此句没说何时收镜。',
    baseline_criterion:{field:'method',quote:ledger.points[0].teaching_basis!.method}});
   Object.assign(layerReport.creator_checks.groups[0].checks[2],{status:'fix',answer:forbidden,line_id:wrongId});
   assert.deepEqual(judgments().slice(1).map(item=>[item.status,item.answer,item.line_id]),[
    ['fix','此句没说何时收镜。',goodId],['fix',forbidden,wrongId],
   ],'a separate boundary rejection cannot suppress a bound rejection of the shooting decision');
   // Two lines share a group. Only the first has a registered picture. The other points to an
   // author's claim without a source, then gains its own actual image as the positive control.
   const second=v2.narrationTargets![0].lines.find(line=>line.line_id===wrongId)!;
   second.source_windows=[[0,.5],[3.5,4.5]];
   const {creatorSpokenSentences}=await import('./production-creator-quality');
   assert.deepEqual(creatorSpokenSentences('Rujuk Dr.Lan dan Dr. Lan, RM5.31k. “Apa bezanya?”'),
    ['Rujuk Dr.Lan dan Dr. Lan, RM5.31k.','“Apa bezanya?”']);

   const registered=v2.evidence.find(e=>e.id===keptEvidence)!;
   registered.range=[.6,3.4];
   const firstTarget=v2.narrationTargets![0].lines.find(line=>line.line_id===goodId)!;
   firstTarget.source_windows=[[0,1],[3,4.5]];
   const actualWindows=boundarySourceOptions(v2,[])![0].lines[0].choices.map(choice=>choice.range);
   assert.deepEqual(actualWindows,[[.6,1],[3,3.4]],'a gap in this sentence’s actual replay is never advertised as visible evidence');
   v2.units[0].points[0].teaching_basis!.evidence_ids.push('author-inference-without-original-evidence');
   const choices=boundarySourceOptions(v2,[frame])![0].lines;
   assert(choices[0].choices.length);
   assert.deepEqual(choices[1].choices,[],'a prior shot supplies no current-frame choices');
   assert.deepEqual(choices[1].sentences,['Dia gerakkan berus.']);
   Object.assign(layerReport.creator_checks.groups[0].checks[2],{status:'ok',source_choices:[1,1,1]});
   const verify=(images:typeof paired)=>validateTeachingBaselineReview(layerReport,v2,true,true,false,images);
   {
    const raw=structuredClone(layerReport);
    const target=v2.narrationTargets![0];
    const point=raw.units.find(unit=>unit.unit_id===target.unit_id)!.point_checks!.find(check=>check.point_id===target.point_id)!;
    Object.assign(point,{status:'fix',connection:'整组缺少能看到位置的前镜。',repair_owner:'group_playback'});
    const picture=raw.creator_checks.groups[0].checks[0];
    Object.assign(picture,{status:'fix',answer:'现在只见刷头，需要在前面加面部参照。',picture_repair:'group_playback'});
    const readOwner=()=>validateTeachingBaselineReview(raw,v2,true,true,false,paired)
     .units.find(unit=>unit.unit_id===target.unit_id)?.point_checks?.find(check=>check.point_id===target.point_id)?.repair_owner;
    assert.equal(readOwner(),'group_playback','a validated owner survives different wording across review sections');
    picture.line_id='outside-the-reviewed-group';
    assert.throws(readOwner,/creator_review_line_outside_group/u);
    picture.line_id=goodId;
    Object.assign(point,{status:'ok'});
    assert.throws(readOwner,/teaching_baseline_picture_return_unbound/u,'an approved point cannot authorize a playback return');
   }
   const incomplete=verify([frame]);
   assert.deepEqual(incomplete.creator_checks!.groups[0].checks.slice(1).map(check=>[check.status,check.line_id]),[
    ['fix',goodId],['unresolved',wrongId],
   ],'a missing source in the second line cannot consume the valid teaching rejection');
   assert.deepEqual(validateTeachingBaselineReview(incomplete,v2,true,true,false,[frame]).creator_checks,incomplete.creator_checks,
    'rereading the saved partial judgment preserves the reader verdict and the exact missing source');
   Object.assign(layerReport.creator_checks.groups[0].checks[2],{source_choices:[1]});
   const skipped=verify(paired).creator_checks!.groups[0].checks[2];
   assert.equal(skipped.status,'unresolved');
   assert.equal(skipped.line_id,goodId);
   assert.match(skipped.answer,/Tahan syot/, 'the second sentence in the same saved line still needs its own checked source');
   Object.assign(layerReport.creator_checks.groups[0].checks[2],{source_choices:[1,1,1]});
   assert.deepEqual(boundarySourceOptions(v2,paired)![0].lines[1].choices,[{frame_index:2,kind:'picture',range:[4,4]}]);
   const grounded=verify(paired).creator_checks!.groups[0].checks[2];
   assert.deepEqual(grounded.source_choices,[1,1,1]);
   assert.deepEqual(grounded.source_locations!.map(item=>item.line_id),[goodId,goodId,wrongId]);
   assert.deepEqual(grounded.source_locations![2],{line_id:wrongId,sentence:'Dia gerakkan berus.',kind:'picture',range:[4,4]});
   Object.assign(layerReport.creator_checks.groups[0].checks[2],{source_choices:[[1,1],[1]]});
   assert.deepEqual(verify(paired).creator_checks!.groups[0].checks[2],grounded,
    'one source row per narration line binds the same sentences as the historical flat form');
   {
    const callback=structuredClone(v2);
    const unit=callback.creatorWorksheet!.groups[0].unit_id;
    callback.copyEvidence={delivery:[],earlier:{[unit]:{[wrongId]:[{frame:20,seconds:0.67,evidence_id:keptEvidence,description:'前面已播的刷头'}]}}};
    const raw=structuredClone(layerReport),boundary=raw.creator_checks.groups[0].checks[2];
    const citation={line_id:wrongId,sentence:1,quote:'Dia gerakkan',choice:1};
    Object.assign(boundary,{source_choices:[[1,1],[1]],earlier_citations:[citation]});
    const read=()=>validateTeachingBaselineReview(raw,callback,true,true,false,paired).creator_checks!.groups[0].checks;
    assert.equal(read()[2].earlier_citations?.[0].frame,20);
    Object.assign(boundary,{source_choices:[[1,1],[]]});
    assert.equal(read()[2].status,'unresolved','prior evidence cannot replace current evidence');
    Object.assign(boundary,{source_choices:[[1,1],[null]]});
    assert.equal(read()[2].status,'unresolved','a past clause cannot stand in for a whole sentence');
    const allPast={...citation,quote:choices[1].sentences[0],only_earlier:true};
    Object.assign(boundary,{earlier_citations:[allPast]});
    assert.deepEqual(read()[2].source_locations?.at(-1)?.range,[0.67,0.67],'an entirely retrospective sentence can cite the earlier shot');
    Object.assign(boundary,{earlier_citations:[{...allPast,quote:citation.quote}]});
    assert.throws(read,/creator_review_criteria_invalid/);
    Object.assign(boundary,{source_choices:[[1,1],[1]],earlier_citations:[{...citation,choice:2}]});
    assert.throws(read,/creator_review_criteria_invalid/);
    const menu=callback.copyEvidence.earlier[unit][wrongId];
    menu.push({...menu[0],frame:5,source_unit:'earlier-group'});
    const {mergeEvidenceRecheck}=await import('./production-review-evidence');
    const base={creator_checks:{groups:[{unit_id:unit,checks:[{question:'evidence_boundary',status:'unresolved',line_id:wrongId}]}]}};
    const pending=[{unit_id:unit,question:'evidence_boundary',line_id:wrongId}];
    const update={...pending[0],status:'ok',answer:'回指已有原片。'};
    const amend=(items:unknown[])=>mergeEvidenceRecheck(base,pending,{items},undefined,callback.copyEvidence!.earlier);
    assert.throws(()=>amend([update]),/需要选出/,'the evidence amendment cannot pass without the new source');
    assert.throws(()=>amend([{...update,earlier_citations:[citation]}]),/需要选出/,'a same-group choice cannot substantiate a cross-group callback');
    assert.doesNotThrow(()=>amend([{...update,earlier_citations:[{...citation,choice:2}]}]));
    Object.assign(boundary,{source_choices:[[1,1],[1]],earlier_citations:[{...citation,choice:2,source_unit:'forged'}]});
    assert.equal(read()[2].earlier_citations?.[0].source_unit,'earlier-group','the chosen frame owns its group');
    const saved=validateTeachingBaselineReview(raw,callback,true,true,false,paired);
    const reread=(report=saved,images=paired)=>validateTeachingBaselineReview(report,callback,true,true,false,images,{forUnit:()=>true});
    const sourceOf=(report:typeof saved)=>report.creator_checks!.groups[0].checks[2];
    const original=sourceOf(saved);
    menu.reverse();
    assert.deepEqual(sourceOf(reread()).earlier_citations,[{...original.earlier_citations![0],choice:1}]);
    const withoutCurrent=sourceOf(reread(saved,[frame]));
    assert.equal(withoutCurrent.status,'unresolved','a real earlier frame cannot supply the current action');
    const wanted=menu.shift()!;
    menu.push({...wanted,source_unit:'another-group'});
    const cut=reread(),open=sourceOf(cut);
    assert.equal(open.status,'unresolved');
    assert.equal(open.line_id,wrongId);
    assert.deepEqual(open.source_locations,original.source_locations!.slice(0,2));
    assert.deepEqual(open.source_choices,[1,1,null]);
    assert.deepEqual(reread(cut),cut,'reopening preserves every unaffected sentence and its verdict');
    const frozen={forUnit:()=>false,amendment:{prior:cut.creator_checks,targets:pending,crossGroup:true}};
    menu.pop();
    menu.push(wanted);
    const attempted=structuredClone(raw);
    Object.assign(attempted.creator_checks.groups[0].checks[2],{line_id:wrongId,source_choices:[[999,999],[1]]});
    const amended=validateTeachingBaselineReview(attempted,callback,true,true,false,paired,frozen);
    assert.deepEqual(sourceOf(amended).source_locations,original.source_locations,'a scoped answer cannot rewrite a checked sibling');

    const twoOpen=structuredClone(cut);
    Object.assign(sourceOf(twoOpen),{source_choices:[null,1,null],source_locations:[original.source_locations![1]]});
    const partial=validateTeachingBaselineReview(attempted,callback,true,true,false,paired,
     {...frozen,amendment:{...frozen.amendment,prior:twoOpen.creator_checks}});
    assert.equal(sourceOf(partial).status,'unresolved');
    assert.equal(sourceOf(partial).line_id,goodId,'a targeted recheck cannot clear a second open sentence');
    assert.deepEqual(sourceOf(partial).source_choices,[null,1,1]);
    assert.deepEqual(reread(partial),partial);
    const identical=structuredClone(callback);
    const duplicated=identical.creatorWorksheet!.copy![0].lines.find(line=>line.id===goodId)!;
    const repeatedWords=original.source_locations![1].sentence;
    duplicated.narration=repeatedWords+' '+repeatedWords;
    assert.deepEqual(validateTeachingBaselineReview(partial,identical,true,true,false,paired,{forUnit:()=>true}).creator_checks
     ?.groups[0].checks[2].source_choices,[null,1,1],'identical spoken words cannot give the pending slot its sibling’s source');

    // A model submission selects only a menu entry, even if it also supplies plausible host fields.
    Object.assign(boundary,{earlier_citations:[{...citation,choice:2,source_unit:'different-group',frame:20}]});
    assert.equal(read()[2].earlier_citations?.[0].frame,wanted.frame);
    Object.assign(boundary,{source_choices:[[1,1],[null]]});
    assert.equal(read()[2].status,'unresolved','cross-group evidence cannot substitute for current action');
    Object.assign(boundary,{source_choices:[[1,1],[1]],earlier_citations:[{...citation,choice:2,quote:'not in this sentence'}]});
    assert.throws(read,/creator_review_criteria_invalid/);
    Object.assign(boundary,{earlier_citations:[]});
    const quote='Compare this video with other videos in the same category.';
    Object.assign(raw.creator_checks.groups[0].checks[0],{status:'unresolved',pending_for:'category_comparison',comparison_quote:quote});
    assert.throws(read,/teaching_comparison_requires_spoken_or_delivery_reference/);
    callback.requirements=[quote];
    assert.equal(read()[0].pending_for,'category_comparison','a comparison required for delivery still needs a reference');
   }
   Object.assign(layerReport.creator_checks.groups[0].checks[2],{source_choices:[[1],[1,1]]});
   assert.equal(verify(paired).creator_checks!.groups[0].checks[2].status,'unresolved',
    'equal total length cannot shift a source choice onto a different narration line');

   Object.assign(layerReport.creator_checks.groups[0].checks[2],{status:'fix',line_id:wrongId,answer:'第 2 句的色号没有可核的原片依据。'});
   assert.equal(verify([frame]).creator_checks!.groups[0].checks[2].line_id,wrongId);
   const pictureOnly=structuredClone(v2.creatorWorksheet!);
   Object.assign(pictureOnly.copy![0],{narrated:false,conclusion:undefined,lines:[]});
   const visualOnlyReport=structuredClone(layerReport.creator_checks);
   delete visualOnlyReport.groups[0].conclusion_line_id;
   const {readCreatorChecks}=await import('./production-creator-quality');
   const imageBoundary=visualOnlyReport.groups[0].checks[2];
   Object.assign(imageBoundary,{status:'ok',answer:'本组仅凭实际画面示范。'});
   assert.equal(readCreatorChecks(visualOnlyReport,pictureOnly).groups[0].checks[2].source_choices,undefined);

   // Supply an isolated saved review to the same publication validator as the workbench.
   const currentSource=teachingBaselineSource(doc,layerTask,[]);
   const {digestValue}=await import('../agent-runs/store-values');
   const publication=structuredClone(layerReport);
   Object.assign(publication.creator_checks.groups[0].checks[2],{status:'ok',source_choices:[1,1,1]});
   publication.narration_checks=structuredClone(visual.review.narration_checks);
   const subject=digestValue({targets:currentSource.narrationTargets,teaching:confirmedTeachingDigest(doc),requirementsDigest:requirements,
    purpose:currentSource.purpose,brief:currentSource.task,feedback:currentSource.feedback,sourceCriteria:layerTask.input.doneCriteria,
    ...(currentSource.selection?.timingRisks?{timingRisks:currentSource.selection.timingRisks}:{}),
    creatorWorksheet:currentSource.creatorWorksheet,...(currentSource.revisitPlans?{revisitPlans:currentSource.revisitPlans}:{})});
   const digest='isolated-publication-boundary';
   layerTask.effects['copy_review:initial:0:teaching-baseline:'+digest]={kind:'model',status:'completed',operationId:digest,
    result:{digest,runId:digest,narrationSubject:subject,review:publication,visualBinding:{revision:layerTask.projectRevision,frames:paired}}};
   assert(panelNarrationPublication(doc,layerTask,digest,requirements).independentNarrationAnswers.length);
   const approvedGroup=publication.creator_checks.groups[0];
   const approvedConclusion=approvedGroup.conclusion_line_id;
   delete approvedGroup.conclusion_line_id;
   assert.throws(()=>panelNarrationPublication(doc,layerTask,digest,requirements),/human_blueprint_creator_teaching_not_passed/,
    'missing conclusion cannot publish even when all narration answers pass');
   approvedGroup.conclusion_line_id=approvedConclusion;
   Object.assign(publication.creator_checks.groups[0].checks[2],{source_choices:[1]});
   assert.throws(()=>panelNarrationPublication(doc,layerTask,digest,requirements),/human_blueprint_creator_teaching_not_passed/,
    'an otherwise passing review cannot publish when only one sentence has a checked source');
   // A passed teaching decision and an independently located redundant clause can coexist.
   Object.assign(publication.creator_checks.groups[0].checks[2],{source_choices:[1,1,1]});
   layerTask.input.blueprintGeneration!.spokenReview='three-layers-v4';
   const editSource=teachingBaselineSource(doc,layerTask,[]);
   assert.equal(editSource.creatorWorksheet!.replayEditing,true);
   const editSubject=digestValue({targets:editSource.narrationTargets,teaching:confirmedTeachingDigest(doc),requirementsDigest:requirements,
    purpose:editSource.purpose,brief:editSource.task,feedback:editSource.feedback,sourceCriteria:layerTask.input.doneCriteria,
    ...(editSource.selection?.timingRisks?{timingRisks:editSource.selection.timingRisks}:{}),
    creatorWorksheet:editSource.creatorWorksheet,...(editSource.revisitPlans?{revisitPlans:editSource.revisitPlans}:{})});
   assert.notEqual(editSubject,subject);
   const key='copy_review:initial:0:teaching-baseline:'+digest;
   const saved=layerTask.effects[key].result as {narrationSubject:string};
   saved.narrationSubject=editSubject;
   const mark={line:2,sentence:1,kind:'notice',reason:'指出当下刷头的位置。'};
   const markedGroup=publication.creator_checks.groups[0];
   const readNotes=(notes:unknown,images=paired)=>{
    Object.assign(markedGroup,{spoken_edits:notes});
    return validateTeachingBaselineReview(publication,editSource,true,true,false,images).creator_checks!;
   };
   Object.assign(publication.creator_checks,{suggestions:['建议一','建议二','建议三','建议四']});
   const normalized=readNotes([mark]);
   assert.deepEqual(normalized.suggestions,['建议一','建议二','建议三']);
   delete (publication.creator_checks as {suggestions?:string[]}).suggestions;
   assert.equal(normalized.groups[0].spoken_edits![0].quote,'Dia gerakkan berus.');
   assert(panelNarrationPublication(doc,layerTask,digest,requirements).independentNarrationAnswers.length);
   const nextEdition=structuredClone(layerTask);
   nextEdition.input.blueprintGeneration!.spokenReview='three-layers-v5';
   const nextSource=teachingBaselineSource(doc,nextEdition,[]);
   assert.equal(nextSource.creatorWorksheet?.replayEditing,true);
   const {baselineReviewInput}=await import('./production-teaching-baseline');
   // Inspect both actual outgoing requests. The local fixture supplies no editorial verdict.
   captureFirstListening=[];
   await assert.rejects(checkTeachingBaseline({...nextEdition,effects:{}},{
    signal:new AbortController().signal,
    effect:async(_kind,key,work)=>work('fixture-first-listening-'+key),
   },nextSource,requirements,undefined,visuals),/teaching_baseline_review_invalid|teaching_baseline_receipt_invalid/);
   const captured=captureFirstListening.map(request=>JSON.parse(request).messages.find((m:{role:string})=>m.role==='user').content);
   captureFirstListening=undefined;
   assert.equal(captured.length,2);
   for(const item of JSON.parse(captured[0])){
    assert.deepEqual(Object.keys(item).sort(),['choices','group','transcript'],
     'the first reader receives spoken lines and sentence choices before any editorial context');
    assert.equal(typeof item.transcript,'string');
   }
   assert(Array.isArray(captured[1])&&captured[1].some((part:{type:string})=>part.type==='image_url'));
   assert(captured[1].some((part:{type:string;text?:string})=>part.type==='text'&&part.text?.includes('原片支持的选择可以直接说给同行听')));
   const peerCondition='两种都符合这句话的拍法';
   assert(captured[1].some((part:{text?:string})=>part.text?.includes(peerCondition)
    &&part.text.includes('画面缺项归画面')&&part.text.includes('creator_checks.suggestions')));
   assert(!captured[0].includes(peerCondition));
   assert(!captured[0].includes('原片支持的选择可以直接说给同行听'));
   const sentToEditor=JSON.parse(captured[1].at(-1).text);
   assert(sentToEditor.spokenReadback.some((item:{heard:string})=>item.heard.includes('还没听出下一条怎么改')));
   assert.deepEqual(sentToEditor.purpose,teachingPurpose);
   const firstHearing=sentToEditor.creatorWorksheet.questions.teaching_readback;
   assert.match(firstHearing,/首次复述中用自己的话说出下一条改什么/);
   assert.match(firstHearing,/本组马来语原句/);
   assert.match(firstHearing,/不得从第一层画面或第三层事实边界补出决定/);
   assert.match(firstHearing,/原句另教了超出本组教学问题的拍法，第二层判 fix/);
   assert.match(sentToEditor.creatorWorksheet.questions.picture_support,/已有绑定且画面明确不符，判 fix/);
   const reviewerQuestions=baselineReviewInput(nextSource).creatorWorksheet!.questions;
   assert.match(reviewerQuestions.picture_support,/只有实际口播明确拿本片与同品类视频比较/);
   assert.deepEqual({...reviewerQuestions,picture_support:nextSource.creatorWorksheet!.questions.picture_support},nextSource.creatorWorksheet!.questions);
   assert.throws(()=>panelNarrationPublication(doc,nextEdition,digest,requirements),/human_blueprint_narration_receipt_missing/,
    'the prior editorial verdict cannot qualify a new whole-group listening contract');
   const edits=readNotes([{...mark,kind:'repeat',reason:'前句已经交代位置，这里又念了一遍动作。'}]);
   assert.equal(teachingRepairWork({...visual.review,creator_checks:edits},true,[],'three-layers-v2').issues.at(-1)!.key,
    markedGroup.unit_id+':spoken_edit:'+wrongId+':1:0');
   assert.throws(()=>panelNarrationPublication(doc,layerTask,digest,requirements),/human_blueprint_creator_teaching_not_passed/);
   assert.throws(()=>readNotes([mark],[frame]),/creator_review_criteria_invalid/);
   assert.throws(()=>readNotes([{...mark,quote:'Teks lama.'}]),/creator_review_criteria_invalid/);
   assert.throws(()=>readNotes([mark,mark]),/creator_review_criteria_invalid/);
   assert.throws(()=>readNotes(undefined),/creator_review_criteria_invalid/);
   assert.throws(()=>readNotes([mark],[]),/creator_review_criteria_invalid/);
   assert.deepEqual(readNotes([]).groups[0].spoken_edits,[]);
   const editWorksheet=structuredClone(editSource.creatorWorksheet!);
   const editOptions=boundarySourceOptions(editSource,paired)!;
   const mixed='Kita tak boleh hidu dari skrin, tapi dah tahu botol mana yang dipuji.';
   editWorksheet.copy![0].lines[1].narration=mixed;
   editOptions[0].lines[1].sentences=[mixed];
   const verdictWith=(notes:unknown)=>{
    Object.assign(markedGroup,{spoken_edits:notes});
    return readCreatorChecks(publication.creator_checks,editWorksheet,editOptions).groups[0].spoken_edits!;
   };
   const repeat={...mark,kind:'repeat',reason:'后半句重复了前一处指路。'};
   assert.throws(()=>verdictWith([repeat]),/creator_review_criteria_invalid/,'one useful clause prevents erasing the whole sentence');
   const anchored=verdictWith([{...repeat,part:2}]);
   assert.equal(anchored[0].quote,'tapi dah tahu botol mana yang dipuji.');
   assert.deepEqual(verdictWith(anchored),anchored,'saved edits reopen on the exact same slice of this version');
   assert.throws(()=>verdictWith([{...repeat,part:3}]),/creator_review_criteria_invalid/);
   assert.throws(()=>verdictWith([mark,{...repeat,part:2}]),/creator_review_criteria_invalid/,'incompatible overlapping locations');
   const unpunctuated='Tengok corak di kotak untuk cam botolnya dan orangnya masih sama.';
   editWorksheet.copy![0].lines[1].narration=unpunctuated;
   editOptions[0].lines[1].sentences=[unpunctuated];
   const exactWords=verdictWith([{...repeat,words:[8,11]}]);
   assert.equal(exactWords[0].quote,'dan orangnya masih sama.');
   assert.deepEqual(verdictWith(exactWords),exactWords);
   assert.throws(()=>verdictWith([{...repeat,words:[11,12]}]),/creator_review_criteria_invalid/);
   assert.throws(()=>verdictWith([{...repeat,part:1,words:[8,11]}]),/creator_review_criteria_invalid/);
   const {retainListenerCues,creatorReviewIssues,assertEditorMarkKinds}=await import('./production-creator-quality');
   // A long, teachable line can receive an editorial suggestion. A short line that
   // drops the camera position still needs repair, even if it sounds fluent.
   const peerIssues=(status:'ok'|'fix',answer:string)=>creatorReviewIssues({
    film:[],suggestions:['可压短用途的说法。'],
    groups:[{...normalized.groups[0],spoken_edits:[],checks:[{question:'teaching_readback',status,answer}],
     analogy:{...normalized.groups[0].analogy,status:'ok'}}],
   });
   assert.deepEqual(peerIssues('ok','落点保留到拾起，观众能判断散没散。'),[]);
   assert.deepEqual(peerIssues('fix','同镜头也可能跟手移开，漏掉落点。'),
    [{key:normalized.groups[0].unit_id+':teaching_readback',reason:'同镜头也可能跟手移开，漏掉落点。'}]);
   const blindCues=[{unit_id:markedGroup.unit_id,protectedSpans:[{line:2,sentence:1,start:0,end:29}]}];
   verdictWith([]);
   const conflicting=readCreatorChecks(publication.creator_checks,editWorksheet,editOptions);
   // Pointing the listener to the pattern is distinct from reporting a person who is still visible.
   conflicting.groups[0].spoken_edits=verdictWith([{...repeat,words:[1,4]},{...repeat,words:[8,11]}]);
   retainListenerCues(conflicting,editWorksheet,blindCues);
   assert.deepEqual(conflicting.groups[0].spoken_edits.map(mark=>mark.kind),['listen','repeat']);
   assert.throws(()=>assertEditorMarkKinds({creator_checks:conflicting}),/creator_review_criteria_invalid/,'an editor cannot impersonate an earlier listener');
   assert.equal(creatorReviewIssues(conflicting).filter(issue=>issue.key.includes(':spoken_edit:')).length,1);
   assert.deepEqual(verdictWith(conflicting.groups[0].spoken_edits),conflicting.groups[0].spoken_edits,
    'the reopened verdict keeps reader/editor disagreements available to audition without ordering a rewrite');
   layerTask.input.blueprintGeneration!.spokenReview='three-layers-v2';
   saved.narrationSubject=subject;
   console.log('PASS layered review separates teaching and factual failures and checks every spoken line against its own source or paired image');
  }
  const visualEffect=Object.values(task.effects).find(effect=>effect.operationId==='creator-v3-inline-pictures')!;
  assert.deepEqual((visualEffect.result as {visualBinding:{revision:string;frames:Array<{sha256:string}>}}).visualBinding.frames.map(f=>f.sha256),
   visuals.frames.map(frame=>frame.sha256));
  assert.throws(()=>panelNarrationPublication(doc,task,visual.digest,requirements),/human_blueprint_creator_teaching_not_passed/);
  const withNoIndex=structuredClone(visualEffect.result) as {review:typeof visual.review};
  const pictureFinding=withNoIndex.review.creator_checks!.groups[0].checks.find(check=>check.question==='picture_support')!;
  delete pictureFinding.frame_index;
  const completeResult=visualEffect.result;
  visualEffect.result=withNoIndex;
  assert.throws(()=>panelNarrationPublication(doc,task,visual.digest,requirements,[frame.unit]),/human_blueprint_picture_receipt_missing/,
   'a reader who saw images and rejected the picture cannot become a pass because a frame number was only in prose');
  assert.deepEqual(creatorPictureReview(ledger.units,withNoIndex.review.creator_checks,visual.reviewFrames),{
   pending:[],unlocatedFixes:[{unitId:frame.unit,reason:pictureFinding.answer}],
  });
  assert.deepEqual(creatorPictureReview(ledger.units,withNoIndex.review.creator_checks,[]),{pending:[frame.unit],unlocatedFixes:[]},
   'a judgment without actual images for the group stays pending');
  const contextVerdict=structuredClone(withNoIndex.review.creator_checks!);
  const contextCheck=contextVerdict.groups[0].checks.find(check=>check.question==='picture_support')!;
  contextCheck.status='ok';contextCheck.frame_index=1;
  assert.deepEqual(creatorPictureReview(ledger.units,contextVerdict,[{unit:frame.unit,contextOnly:true}]),
   {pending:[frame.unit],unlocatedFixes:[]},'an unlabelled context frame never clears the pending picture review');
  visualEffect.result=completeResult;
  task.input.panelDelivery!.salesAssetHash='b'.repeat(64);
  task.input.panelDelivery!.creatorReference={revision:'v3-12345678',originalSha256:sourceHash,salesSha256:'b'.repeat(64),groups:[{
   id:decision,originalSeconds:4.5,sentences:2,longestSentence:20,pictures:[{
    stage:'explanation',source_range_seconds:[1,2],picture:'刷头离开，再留无遮挡近景给观众看实际色痕。',
    selected:[{source_range_seconds:[1.2,1.8],purpose:'读真实色痕，不靠被遮住的动作。'}],
   }],
  }]};
  calls=[];
  const replayed=await reviewed('must-not-dispatch-during-frame-recovery',{revision:visuals.revision,frames:[]});
  assert.deepEqual(calls,[],'same-candidate recovery does not send another request when current frames are unavailable');
  assert.equal(replayed.digest,visual.digest);
  assert.deepEqual(replayed.reviewFrames,visual.reviewFrames,'recovery retains the original frame manifest');
  assert.deepEqual(replayed.review,visual.review,'recovery retains the negative picture finding');
  const {result:visualResult,...visualReservation}=visualEffect;
  const {visualBinding,narrationSubject}=visualResult as {visualBinding:unknown;narrationSubject:string};
  const visualKey=Object.keys(task.effects).find(key=>task.effects[key]===visualEffect)!;
  task.effects[visualKey]={...visualReservation,status:'reserved',submission:{visualBinding,narrationSubject}};
  const recovered=await reviewed('must-not-dispatch-during-effect-recovery',{revision:visuals.revision,frames:[]});
  assert.deepEqual(calls,[],'a saved response is recovered from the original reserved operation without dispatch');
  assert.equal(recovered.digest,visual.digest);
  assert.deepEqual(recovered.review,visual.review);

  const {firstGlanceReceiptError}=await import('./production-decisions');
  const previousEffects=task.effects;
  const failedSubmission={...visualReservation,status:'failed' as const,error:firstGlanceReceiptError,submission:{visualBinding,narrationSubject}};
  task.effects={[visualKey]:failedSubmission};
  task.repairs++;
  task.technicalRecoveryEpochs=[task.repairs];
  const wrongBinding=structuredClone(failedSubmission);
  assert(wrongBinding.submission.visualBinding&&typeof wrongBinding.submission.visualBinding==='object');
  Object.assign(wrongBinding.submission.visualBinding,{revision:'v3-different'});
  task.effects[visualKey]=wrongBinding;
  await assert.rejects(reviewed('must-not-reopen-another-subject',visuals),/teaching_baseline_recovery_subject_changed/);
  assert.deepEqual(calls,[]);
  task.effects[visualKey]=failedSubmission;
  const retried=await reviewed('old-visual-format-recovery-with-confirmed-comparison',visuals);
  assert.notEqual(retried.digest,visual.digest);
  assert.deepEqual(calls,['baseline'],'one authorized format retry uses the current comparison request');
  assert.deepEqual(task.effects[visualKey],failedSubmission);
  task.effects=previousEffects;
  task.repairs--;
  delete task.technicalRecoveryEpochs;
  task.repairs++;
  const historicalEffects=task.effects;
  task.effects={};
  const compareSource=teachingBaselineSource(doc,task,[]);
  const listeningSource=teachingBaselineSource(doc,{...task,input:{...task.input,panelDelivery:{...task.input.panelDelivery!,firstGlanceWriting:true},
   blueprintGeneration:{...task.input.blueprintGeneration!,spokenReview:'three-layers-v5'}}},[]);
  assert(listeningSource.narrationTargets?.some(target=>target.filming_choice),'the actual source includes a shot choice');
  const scopedNarration=baselineReviewInput(listeningSource,true).narrationTargets;
  assert(scopedNarration?.length && scopedNarration.every(target=>!('filming_choice' in target)));
  assert(baselineReviewInput(listeningSource).narrationTargets?.some(target=>'filming_choice' in target));
  assert(baselineReviewInput({...listeningSource,confirmedDecisions:undefined},true).narrationTargets?.some(target=>'filming_choice' in target));
  assert.deepEqual(compareSource.approvedPictures?.groups.map(group=>group.confirmedDecisionId),[decision]);
  const authorData=await productionAuthorTaskData({...task,stage:'blueprint'},doc,{policy:null,references:[]});
  const listenerData=await productionAuthorTaskData({...task,stage:'blueprint',input:{...task.input,
   panelDelivery:{...task.input.panelDelivery!,firstGlanceWriting:true},
   blueprintGeneration:{...task.input.blueprintGeneration!,visualReview:'candidate-frames-v1',spokenReview:'three-layers-v5'}}},doc,{policy:null,references:[],firstCopy:true});
  const listenerGroup=listenerData.narrationBrief?.groups.find(group=>group.unit_id===ledger.units[0].unit_id);
  assert(listenerGroup&&'requiredRelationship' in listenerGroup);
  assert.equal(listenerGroup.omission_loss,'看不清真实颜色');
  assert.deepEqual(listenerGroup.buyerQuestions,[{point_id:ledger.points[0].point_id,question:ledger.points[0].buying_concern,
   teachingQuestion:'保留无遮挡时的鼻侧近景。'}]);
  assert(!('teachingDecision' in listenerGroup));
  assert(listenerData.teachingPresentation && typeof listenerData.teachingPresentation==='object' && 'groups' in listenerData.teachingPresentation);
  assert.equal(listenerData.teachingPresentation.groups[0].picturePlan.choice,'刷头离开后保留鼻侧');
  assert.equal(listenerGroup.requiredRelationship,'说明刷头离开后，观众据近景能判断鼻侧色痕。');
  assert.deepEqual(listenerData.teachingPresentation.selectionAdvice&&'approvedPictures' in listenerData.teachingPresentation.selectionAdvice
   ?listenerData.teachingPresentation.selectionAdvice.approvedPictures:undefined,compareSource.approvedPictures);
  assert.deepEqual(authorData.selectionAdvice&&'approvedPictures' in authorData.selectionAdvice
   ?authorData.selectionAdvice.approvedPictures:undefined,compareSource.approvedPictures);
  calls=[];
  await reviewed('creator-v3-confirmed-picture-comparison',visuals);
  assert.deepEqual(calls,['baseline']);
  const comparisonMessages=JSON.parse(independentPrompts.at(-1)!);
  const comparisonInput=JSON.parse(comparisonMessages.find((message:{role:string})=>message.role==='user').content.at(-1).text);
  assert.deepEqual(comparisonInput.approvedPictures,compareSource.approvedPictures);
  assert.match(independentPrompts.at(-1)!,/实际色痕/);
  assert.match(independentPrompts.at(-1)!,/本版保住或丢掉的是哪个可用选择/);
  task.effects=historicalEffects;
  task.repairs--;
  delete task.input.panelDelivery!.creatorReference;
  task.repairs--;
  delete task.input.blueprintGeneration.visualReview;
  assert.equal(sent.groups[0].analogy.strength,'medium');
  assert(panelNarrationPublication(doc,task,updated.digest,requirements).creatorTeachingReviewDigest);
  assert.throws(()=>panelNarrationPublication(doc,task,positive.digest,requirements),/human_blueprint_narration_receipt_missing/);
  plan.viewer_stage_cues.layout.original={color:'#000000',text_color:'#FFFFFF'};
  assert.throws(()=>panelNarrationPublication(doc,task,updated.digest,requirements),/human_blueprint_creator_teaching_not_passed/);
  delete plan.viewer_stage_cues.layout.original;
  assert(!JSON.stringify(sent.copy).includes(unauthorizedScreenLabel));
  candidate.lines[0].labels.push(unauthorizedScreenLabel);
  plan.selected_narration=structuredClone(candidate.lines);
  task.repairs+=3; // Reserve a distinct epoch beyond the saved scoped and picture replays.

  assert.throws(()=>panelNarrationPublication(doc,task,updated.digest,requirements),/human_blueprint_narration_receipt_missing/,
   'a screen-only change cannot spend an earlier narration approval');
  const beforeScreenCoverage=teachingBaselineSource(doc,task,[]);
  const {bookendScreenText:_,...oldWorksheet}=beforeScreenCoverage.creatorWorksheet!;
  beforeScreenCoverage.creatorWorksheet={...oldWorksheet,copy:oldWorksheet.copy?.map(({screenText:__,...group})=>group)};
  const older=await reviewed('creator-v3-before-screen-coverage',undefined,beforeScreenCoverage);
  const preChangeKey=Object.keys(task.effects).find(key=>key.endsWith(':teaching-baseline:'+older.digest))!;
  const completed=task.effects[preChangeKey];
  task.effects[preChangeKey]={kind:'model',operationId:completed.operationId,status:'reserved'};
  await assert.rejects(reviewed('creator-v3-screen-review-with-unsettled-predecessor'),/teaching_selection_review_contract_changed/);
  task.effects[preChangeKey]=completed;
  const labels=await reviewed('creator-v3-unsupported-authored-screen-label');
  assert.notEqual(labels.operationId,older.operationId);
  assert.deepEqual(task.effects[preChangeKey],completed,'the prior completed receipt stays in place');
  assert.equal((await reviewed('creator-v3-cold-read')).operationId,labels.operationId,'cold read reuses the new contract');

  const outbound=JSON.parse(independentPrompts.at(-1)!);
  const labelInput=JSON.parse(outbound.find((message:{role:string})=>message.role==='user').content).creatorWorksheet;
  assert(labelInput.copy[0].screenText.some((line:{line_id:string;labels:string[]})=>
   line.line_id===goodId&&line.labels.includes(unauthorizedScreenLabel)));
  assert.match(outbound.map((message:{content:unknown})=>message.content).join(' '),/上屏文字扩写未经支持/);
  assert.equal(labels.review.creator_checks?.groups[0].checks.find(check=>check.question==='evidence_boundary')?.status,'fix');
  assert.throws(()=>panelNarrationPublication(doc,task,labels.digest,requirements),/human_blueprint_creator_teaching_not_passed/,
   'a verdict that finds an unauthorized authored label cannot publish the board');
  console.log('PASS independent review receives a screen-only promise and rejects publication without changing the oral review');
  console.log('PASS v3 outbound review carries the selected layout and fixed questions; old receipts and wrong phase styles cannot publish');

 }
 const {registerHandoff,readHandoffPolicy,handoffKey}=await import('./handoff');
 let reviewBoardTask:ProductionTask|undefined;
 for(const scenario of ['author-only','generic-review','wrong-revision','wrong-requirements','wrong-purpose','old-feedback','rejected','write-race','requirements-race','pending-author-attachment','pending-without-review','passed','visual-only'] as const){
  const doc=structuredClone(scenario==='rejected'?description:correctedNarration);
  if(scenario==='visual-only'){
   Object.assign(doc.clipMentorAnalysis!.source_breakdown!.units[0].coverage[0],
    {treatment:'visual_only',reason:'用已登记的鼻侧回看承载可见落点。'});
  }
  const task=await taskFor('teaching-publication-'+scenario,doc,0,'exemplar-v1');
  const revision=task.projectRevision!;
  task.stage='copy_review';
  task.completed.blueprint={at:Date.now(),artifact:{revision}};
  const brief={version:1,briefId:'narration-publication',revision:1,mode:'autonomous',phase:'planning',planner:'builtin_agent',executor:'builtin_agent',
   projectId:task.projectId,timelineId:doc.activeTimelineId,objective:'核对口播的拍摄决定',doneCriteria:['引用现行口播。'],blueprint:null,
   budget:{maxModelTurns:6,maxToolCalls:20,maxElapsedMs:120_000,paidToolCalls:{}}};
  const withHandoff=scenario==='passed'||scenario==='requirements-race';
  const requirements=withHandoff?digestValue({objective:brief.objective,doneCriteria:brief.doneCriteria}):panelBlueprintRequirementsDigest(null);
  const raceStore:typeof productionTaskStore={...productionTaskStore,async save(current,guards){
   if(current.status==='awaiting_blueprint'){
    if(scenario==='requirements-race'){
     assert(guards?.some(guard=>guard.key===handoffKey(current.projectId)));
     const policy=await readHandoffPolicy(current.projectId);
     await registerHandoff({projectId:current.projectId,expectedProjectRevision:revision,previousDigest:policy?.digest,
      brief:{...brief,revision:2,objective:'改为核对亲自展示试色的价值'}});
    }else{
     assert(guards?.some(guard=>guard.key==='project:'+current.projectId));
     const concurrent=structuredClone(doc);
     concurrent.clipMentorAnalysis!.revision++;
     await setStoredEntry('project:'+current.projectId,concurrent);
    }
   }
   return productionTaskStore.save(current,guards);
  }};
  await advanceProductionTask(task,async(current,ctx)=>{
   assert.equal(current.stage,'copy_review');
   if(scenario==='generic-review')return {artifact:{revision,authorSelfCheck:'passed',gate:{allowed:true},panelDeliveryVerified:true}};
   const saved=(await loadOfflineStoredProject(current.projectId))!.doc;
   const source=teachingBaselineSource(scenario==='wrong-revision'?humanNarration:saved,current,[]);
   if(scenario==='wrong-purpose')source.purpose={...teachingPurpose,review_question:'旧版审核只问讲解是否清晰。'};
   const reviewRequirements=scenario==='wrong-requirements'?'e'.repeat(64):requirements;
   const digest=scenario==='author-only'||scenario==='pending-without-review'?'a'.repeat(64):(await checkTeachingBaseline(current,ctx,source,reviewRequirements)).digest;
   if(scenario==='old-feedback')current.blueprintFeedback='再核同框的比较依据。';
   // Publish a completed production effect against an explicit handoff. The
   // separate handoff run-admission path is covered by the handoff suites.
   if(withHandoff)await registerHandoff({projectId:current.projectId,expectedProjectRevision:revision,previousDigest:null,brief});
   const pending=scenario==='pending-author-attachment'||scenario==='pending-without-review';
   return {artifact:{revision,requirementsDigest:requirements,authorSelfCheck:'passed',
    ...(pending?{authorSelfCheckReferenceIssues:[{field:'S3.reference[0]',material:'current_author_check_source'}]}:{}),
    author_self_check_source_digest:'d'.repeat(64),teaching_baseline_digest:digest,
    independentNarrationAnswers:[{status:'ok',decision:'Ignored worker claim',quote:actionable}]},awaitBlueprintFeedback:true};
  },scenario.endsWith('-race')?raceStore:productionTaskStore);
  if(scenario!=='passed'&&scenario!=='visual-only'&&scenario!=='pending-author-attachment'){
   assert.equal(task.status,'blocked');
   assert.match(task.error??'',scenario==='generic-review'?/human_blueprint_draft_binding_missing/
    :scenario.endsWith('-race')?/agent_runtime_precondition_changed/:/human_blueprint_narration_(?:receipt_missing|not_passed)/);
   assert.equal((await productionTaskStore.load(task.projectId,task.taskId)).status,'blocked');
   continue;
  }
  assert.equal(task.status,'awaiting_blueprint',task.error);
  const current=await productionTaskStore.load(task.projectId,task.taskId);
  const published=current.completed.blueprint!.artifact;
  assert.equal(published.teachingDecisionChange,'首份送审蓝图。');
  if(scenario==='visual-only'){
   assert.deepEqual(published.independentNarrationAnswers,[]);
   continue;
  }
  assert.equal((published.independentNarrationAnswers as Array<{quote:string}>)[0].quote,actionable);
  reviewBoardTask=task;
 }
 console.log('PASS saved descriptive narration is returned without reopening the baseline; unchanged, missing and falsely quoted decisions are blocked; actionable narration passes the independent contract');
 const boardStages=new Map<string,string[]>();
 const app=createMiniConnect(error=>{throw error;});
 panelRequest=(req,res)=>app.handle(req,res);
 (clipMentorProductionPlugin(async(t,ctx)=>{
  const stages=boardStages.get(t.taskId);
  if(!stages)throw Error('unexpected fixture task dispatch');
  stages.push(t.stage);
  if(t.stage==='analysis'&&t.taskId!==resumeAnalysisTaskId)throw Error('fixture stops after routing back to analysis');
  return productionStageWorker(t,ctx);
 }).configureServer as any)({httpServer:host,config:{server:{}},middlewares:{use:(route:string,fn:any)=>app.use(route,fn)}});
 assert(reviewBoardTask);
 {
  const task=reviewBoardTask,projectId=task.projectId,revision=task.projectRevision!;
  const url=origin+'/api/clipmentor/production-task';
  const headers={Origin:origin,'Sec-Fetch-Site':'same-origin'};
  const panel=await realFetch(url+'?'+new URLSearchParams({view:'panel',projectId}),{headers});
  assert.equal(panel.status,200);
  const {task:{boardIdentity,blueprintRevision}}=await panel.json();
  assert.equal(blueprintRevision,revision);
  const board=await realFetch(url+'?'+new URLSearchParams({view:'panel_board',projectId,revision,boardIdentity}),{headers});
  const html=await board.text();
  assert.equal(board.status,200,board.ok?'':html);
  assert.equal(board.headers.get('x-clipmentor-board-identity'),boardIdentity);
  assert(!html.includes(teachingPurpose.review_question),'the internal review question stays out of the human board');
  assert.match(html,/<section class="group"[^>]*data-card="group-1"/u);
  assert.match(html,/data-blueprint-opinion="fixture-group"/u);
  assert(!/独立口播审核|data-quote-line-id|达人把刷头退开后的结果留在镜头中/u.test(html),'independent review is stored without exposing its receipt on the business board');
  assert(html.includes(actionable));
  assert(!html.includes('Ignored worker claim'));
  const published=task.completed.blueprint!.artifact;
  const previousDigest='e'.repeat(64);
  const olderReview='00a8bc9c-bb54-4474-a803-4539d203f60f';
  const savedForBoard=structuredClone(task);
  savedForBoard.input.blueprintGeneration={qualityRules:'v1',visualReview:'candidate-frames-v1'};
  savedForBoard.repairContext=readProductionRepairContext({revision,teaching_baseline_digest:previousDigest});
  savedForBoard.effects['copy_review:initial:0:teaching-baseline:'+previousDigest]={
   kind:'model',status:'completed',operationId:olderReview,result:{digest:previousDigest,runId:olderReview,visualBinding:{revision}},
  };
  await productionTaskStore.save(savedForBoard);
  const activePanel=await (await realFetch(url+'?'+new URLSearchParams({view:'panel',projectId}),{headers})).json();
  const activeBoard=await realFetch(url+'?'+new URLSearchParams({
   view:'panel_board',projectId,revision,boardIdentity:activePanel.task.boardIdentity,
  }),{headers});
  assert.equal(activeBoard.status,200);
  const activeHtml=await activeBoard.text();
  assert(activeHtml.includes(actionable),'the current spoken copy remains available for human review');
  assert.match(activeHtml,/data-blueprint-opinion="fixture-group"/u,'the human reviewer can comment on the group');
  assert.doesNotMatch(activeHtml,/独立审核|本版审核原判|第 1 组 · 通过|审核依据|narration_checks|reference_protocol|启动提交/u,
   'the verified independent verdict and its working notes stay out of the human review response');
  await productionTaskStore.save(task);
  const {openHeadlessEditor}=await import('./headless-editor');
  const editor=await openHeadlessEditor({projectId,runId:task.taskId,origin});
  try{
   const file='references/teaching-purpose.json';
   const loaded=await editor.loadSkill('clipmentor',file);
   assert.deepEqual(JSON.parse(loaded),teachingPurpose);
  }finally{await editor.close();}
  await queueDraftBlueprintFeedback(task,revision,'保留选题，只调整字幕字号。',productionTaskStore);
  assert.equal(task.previousBlueprintTeaching?.selection,published.teachingSelectionDigest);
  assert.equal(task.previousBlueprintTeaching?.narration,published.teachingNarrationDigest);
  const stale=await realFetch(url+'?'+new URLSearchParams({view:'panel_board',projectId,revision,boardIdentity}),{headers});
  assert.equal(stale.status,409,'the board URL cannot expose an earlier receipt after feedback');
  assert(!(await stale.text()).includes(actionable));
  console.log('PASS live panel HTTP binds the independent answers and evidence to the current board revision');
 }
 const qualificationRoutes:Record<string,{calls:string[];stages:string[]}>={};
 for(const scenario of [
  {id:'direction',feedback:'第1组教学方向是错的。'},
  {id:'caption',feedback:'不是说，教学方向错了，只把字幕字号调大。',reviewed:true},
  {id:'action-only',repeat:true},
  {id:'action-only-receipt',receipt:'repeat'},
  {id:'action-paraphrase',receipt:'reject-paraphrase'},
  {id:'spoken-claim'},
 ] as const){
  const feedback='feedback' in scenario?scenario.feedback:undefined;
  const doc=structuredClone(feedback?boardDoc:firstCopyDoc);
  if('repeat' in scenario||scenario.id==='action-paraphrase'){
   const basis=doc.clipMentorAnalysis!.source_breakdown!.points[0].teaching_basis!;
   basis.method='保留刷头和落点的近景';
   basis.connection=scenario.id==='action-paraphrase'?'镜头先给脸颊，再拍刷头伸到鼻子旁边。':visible.text;
  }
  if(scenario.id==='spoken-claim'){
   const analysis=doc.clipMentorAnalysis!;
   const spoken='原片优惠一共到手三支。';
   Object.assign(analysis.evidence[0],{kind:'original_claim',text:spoken});
   const baseline=analysis.source_breakdown!;
   baseline.segments[0].visible_evidence_ids=[];
   baseline.segments[0].claim_evidence_ids=[visible.evidence_id];
   Object.assign(baseline.points[0],{buying_concern:'促单时能拿到几支',teaching_question:'为什么片尾同时摆出三支唇釉？'});
   Object.assign(baseline.points[0].teaching_basis,{selling_point:'买一送二的件数优惠',method:'摆出三支并读出优惠',connection:spoken});
  }
  const task=await taskFor('teaching-qualification-'+scenario.id,doc,2,'exemplar-v1');
  reviewAction='receipt' in scenario?scenario.receipt:undefined;
  const stages:string[]=[];
  calls=[];
  if(feedback){
   const reviewed='reviewed' in scenario;
   const revision=task.projectRevision!;
   const artifact={revision,authorSelfCheck:'passed',author_self_check_source_digest:'c'.repeat(64),
    teaching_baseline_digest:'d'.repeat(64),requirementsDigest:panelBlueprintRequirementsDigest(null),gate:{allowed:true}};
   task.completed.blueprint={at:Date.now(),artifact};
   if(reviewed)task.completed.copy_review={at:Date.now(),artifact};
   task.status='awaiting_blueprint';task.stage='copy_review';
   await productionTaskStore.save(task);
   boardStages.set(task.taskId,stages);
   const url=origin+'/api/clipmentor/production-task';
   const headers={Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'};
   const query=new URLSearchParams({view:'panel',projectId:task.projectId});
   const state=await realFetch(url+'?'+query,{headers});
   assert.equal(state.status,200);
   const {task:{boardIdentity,blueprintRevision}}=await state.json();
   assert.equal(blueprintRevision,revision);
   const boardQuery=new URLSearchParams({view:'panel_board',projectId:task.projectId,revision,boardIdentity});
   const board=await realFetch(url+'?'+boardQuery,{headers});
   const boardHtml=await board.text();
   assert.equal(board.status,200,board.ok?'':boardHtml);
   assert.match(boardHtml,/data-card="group-1"/);
   assert(!boardHtml.includes('data-narration-review'),'a historical board without a matching independent answer may not show one');
   const submit=()=>realFetch(url+'?'+query,{method:'POST',headers,
    body:JSON.stringify({action:'revise_blueprint',revision,boardIdentity,text:feedback,feedbackTarget:reviewed?{scope:'whole',confirmed:true}:{scope:'group',unitId:'fixture-group'}})});
   const results=await Promise.all([submit(),submit()]);
   assert.deepEqual(results.map(response=>response.status).sort(),[200,409],await results[0].clone().text());
   await Promise.all(results.map(response=>response.arrayBuffer()));
   let current=await productionTaskStore.load(task.projectId,task.taskId);
   const deadline=Date.now()+10_000;
   while(current.status!=='blocked'&&Date.now()<deadline){
    await new Promise(resolve=>setTimeout(resolve,10));
    current=await productionTaskStore.load(task.projectId,task.taskId);
   }
   assert.equal(current.status,'blocked');
   assert.equal(current.blueprintFeedback,feedback);
   assert.equal(current.blueprintFeedbackRevision,revision);
   assert.deepEqual(current.blueprintFeedbackUnitIds,reviewed?undefined:['fixture-group']);
   assert.equal(current.blueprintFeedbackRepair,1,'only one browser request may publish a user repair');
   assert.equal(current.repairs,reviewed?1:2);
   assert.equal(current.completed.copy_review,undefined);
   if(!reviewed){
    const freshDoc=structuredClone(doc);
    // A neutral asset update creates a new project revision after the feedback was accepted.
    freshDoc.assets[0].name='Updated source display name';
    const restarted={...current,projectRevision:revisionOf(freshDoc)};
    assert.notEqual(restarted.projectRevision,revision);
    assert.equal(teachingBaselineDigest(teachingBaselineSource(freshDoc,restarted,[])),
     teachingBaselineDigest(teachingBaselineSource(doc,current,[])),
     'the saved group binding stays part of the same qualification identity after reopening');
   }
  }else await advanceProductionTask(task,async(t,ctx)=>{
    stages.push(t.stage);
    if(t.stage==='analysis')throw Error('fixture stops after the baseline repair is routed');
    return productionStageWorker(t,ctx);
   });
  reviewAction=undefined;
  qualificationRoutes[scenario.id]={calls,stages};
  const after=(await loadOfflineStoredProject(task.projectId))!;
  assert.equal(confirmedTeachingDigest(after.doc),confirmedTeachingDigest(doc));
  assert.equal(teachingDraftPointersDigest(after.doc),teachingDraftPointersDigest(doc));
 }
 assert.deepEqual(qualificationRoutes,{
  direction:{calls:['baseline'],stages:['blueprint','analysis']},
  caption:{calls:['baseline','author'],stages:['blueprint']},
  'action-only':{calls:[],stages:['blueprint','analysis']},
  'action-only-receipt':{calls:['baseline'],stages:['blueprint','analysis']},
  'action-paraphrase':{calls:['baseline'],stages:['blueprint','analysis']},
  'spoken-claim':{calls:['baseline','author'],stages:['blueprint']},
 });
 console.log('PASS teaching direction rewinds, caption feedback reaches author, and action-only baseline or reviewer answer cannot reach writing');
 calls=[];
 const draft=structuredClone(old);
 for(const unit of draft.clipMentorAnalysis!.blueprint)delete (unit as any).internal_review;
 assert.equal(checkSourceBreakdown(draft).status,'structurally_ready','actual revision-9 teaching baseline passed the old pre-copy structural gate');
 const negative=await taskFor('teaching-old',draft);
 await advanceProductionTask(negative,productionStageWorker);
 assert.deepEqual(calls,['baseline'],'an aggregate pass does not hide the groups; no drafting request occurred');
 assert.equal(negative.status,'blocked');
 assert.match(negative.error??'',/U-01/);
 assert.equal(negative.attempts.model,1);
 const cold=await productionTaskStore.load(negative.projectId,negative.taskId);
 await advanceProductionTask(cold,productionStageWorker);
 assert.deepEqual(calls,['baseline'],'cold read reuses the original judgment');
 assert.equal(cold.attempts.model,1);
 assert.equal((await loadOfflineStoredProject(negative.projectId))?.revision,negative.projectRevision);
 console.log('PASS revision 9 reaches the existing pre-copy structure, is rejected before drafting, and reopens without a second model submission');

 const feedbackTask=await taskFor('teaching-feedback',old,2);
 feedbackTask.status='awaiting_blueprint';feedbackTask.stage='copy_review';await productionTaskStore.save(feedbackTask);
 const feedback='第1组教学方向错了。讲清上脸结果怎么引出产品比较。';
 assert.equal(await queueDraftBlueprintFeedback(feedbackTask,feedbackTask.projectRevision!,feedback,productionTaskStore),'queued');
 const visits:string[]=[];
 await advanceProductionTask(feedbackTask,async(task,ctx)=>{
  visits.push(task.stage);
  if(task.stage==='analysis'){
   assert.equal(task.blueprintFeedback,feedback);
   assert.ok(task.repairContext?.activeRepair?.teaching_rebuild);
   return {artifact:{revision:task.projectRevision}};
  }
  return productionStageWorker(task,ctx);
 });
 assert.deepEqual(visits,['blueprint','analysis','blueprint']);
 assert.deepEqual(calls,['baseline','baseline'],'unmodified baseline never buys another judgment or advances to drafting');
 assert.match(feedbackTask.error??'',/U-01/);
 assert.equal(teachingDraftPointersDigest((await loadOfflineStoredProject(feedbackTask.projectId))!.doc),teachingDraftPointersDigest(old));
 console.log('PASS displayed-version feedback routes to analysis; no-progress repair does not spend another check');

 const source=teachingBaselineSource(old,feedbackTask,[],'Teaching objective');
 assert.ok(source.evidence.some(e=>e.id==='VIS-1-1'));
 assert.notEqual(teachingBaselineDigest(source),teachingBaselineDigest(teachingBaselineSource(old,feedbackTask,[],'A different objective')));
 const reply={feedback_scope:'baseline',units:source.units.map(unit=>({unit_id:unit.unit_id,status:'fix',source_role:'source role',
  takeaway:'reusable takeaway',reason:'A supported editorial correction',evidence_ids:[]}))};
 const review=validateTeachingBaselineReview(reply,source);
 assert.throws(()=>validateTeachingBaselineReview({...reply,feedback_scope:['baseline']},source),/review_invalid/);
 const unresolved=teachingRebuild(source,old,validateTeachingBaselineReview({...reply,units:reply.units.map(unit=>({...unit,status:'unresolved'}))},source));
 assert.equal(unchangedRejectedTeaching(source,unresolved).length,3);
 const missing=structuredClone(old);
 missing.clipMentorAnalysis!.evidence.find(e=>e.evidence_id==='VIS-1-1')!.observation_id='missing-observation';
 assert.equal(teachingBaselineSource(missing,feedbackTask,[]).evidence.some(e=>e.id==='VIS-1-1'),false);
 const wrong=structuredClone(old);
 wrong.clipMentorAnalysis!.observations!.find(o=>o.observation_id===wrong.clipMentorAnalysis!.evidence.find(e=>e.evidence_id==='VIS-1-1')!.observation_id)!.source_hash='b'.repeat(64);
 assert.equal(teachingBaselineSource(wrong,feedbackTask,[]).evidence.some(e=>e.id==='VIS-1-1'),false);
 for(const fault of ['drop observation','orphan frame','unbound claim'] as const){
  const broken=structuredClone(old),expected=fault==='unbound claim'?'CL-1':'VIS-1-1';
  const entry=broken.clipMentorAnalysis!.evidence.find(e=>e.evidence_id===expected)!;
  if(fault==='drop observation')delete entry.observation_id;
  if(fault==='orphan frame')entry.supporting_evidence_ids=['ghost-frame'];
  if(fault==='unbound claim')entry.source_ids=['ghost-transcript'];
  assert.equal(teachingBaselineSource(broken,feedbackTask,[]).evidence.some(e=>e.id===expected),false);
 }
 const duplicate=structuredClone(old);
 duplicate.clipMentorAnalysis!.evidence.push({...duplicate.clipMentorAnalysis!.evidence.find(e=>e.evidence_id==='VIS-1-1')!,evidence_id:'copy-of-VIS-1-1'});
 duplicate.clipMentorAnalysis!.transcripts[0].words[0].text+='  ';
 assert.equal(unchangedRejectedTeaching(teachingBaselineSource(duplicate,feedbackTask,[]),unresolved).length,3);
 duplicate.clipMentorAnalysis!.transcripts[0].words[0].text+='Frasa tambahan';
 assert.equal(unchangedRejectedTeaching(teachingBaselineSource(duplicate,feedbackTask,[]),unresolved).length,2);
 const reworked=structuredClone(old);
 const b=reworked.clipMentorAnalysis!.source_breakdown!;
 b.points[0].teaching_question='上脸效果怎样留下一个需要用两盘比较回答的问题？';
 b.points[0].change_reason='原片开场承接';
 b.points[2].teaching_question='怎样让观众判断刚上脸时颜色有多深？';
 const checked=teachingBaselineSource(reworked,feedbackTask,[]);
 const one=teachingRebuild(source,old,{...review,units:review.units.slice(0,1)});
 assert.deepEqual(staleRebuiltTeaching(checked,reworked,one),['U-01','U-02'],'the changed second group is stale, untouched third group remains usable');
 assert.ok(newlyChangedTeaching(source,checked,old));
 const internal=(reworked.clipMentorAnalysis!.blueprint[0] as any).internal_review;
 const candidate=structuredClone(internal[internal.current_script_candidate]);
 const plan=structuredClone(internal[internal.current_picture_plan]);
 const [line,...rest]=candidate.lines;
 const tokens=line.narration_ms.split(' ');
 candidate.lines=[{...line,narration_ms:tokens.slice(0,2).join(' ')},{...line,labels:[],narration_ms:tokens.slice(2).join(' ')},...rest];
 internal.current_script_candidate='script_candidate_split';
 internal.current_picture_plan='picture_plan_split';internal.script_candidate_split=candidate;internal.picture_plan_split=plan;
 assert.deepEqual(staleRebuiltTeaching(checked,reworked,one),['U-01','U-02'],'fresh IDs and repagination cannot discharge a rebuild');
 const beforeVoice=candidate.lines[0].narration_ms;
 candidate.lines[0].labels=['Tona highlight'];
 assert.deepEqual(staleRebuiltTeaching(checked,reworked,one),['U-01','U-02'],'a short label cannot discharge a narration rebuild');
 assert.equal(candidate.lines[0].narration_ms,beforeVoice);
 candidate.lines[0].narration_ms='Dia tunjuk hasil dahulu dan kemudian memperkenalkan kedua-dua palet.';
 assert.deepEqual(staleRebuiltTeaching(checked,reworked,one),['U-02']);
 const legacy=structuredClone(one);
 for(const material of Object.values(legacy.prior))Reflect.deleteProperty(material,'voice');
 assert.deepEqual(staleRebuiltTeaching(checked,reworked,legacy),['U-02'],'cold recovery can use the retained original script');
 candidate.lines[0].narration_ms=beforeVoice;
 assert.deepEqual(staleRebuiltTeaching(checked,reworked,legacy),['U-01','U-02'],'a legacy repair cannot be cleared just by relabeling');
 const renamed=structuredClone(reworked);
 renamed.clipMentorAnalysis!.source_breakdown!.units[0].unit_id='U-09';
 const relabeledUnit=structuredClone(renamed.clipMentorAnalysis!.blueprint[0]);
 relabeledUnit.unit_id='U-09';
 renamed.clipMentorAnalysis!.blueprint.push(relabeledUnit);
 const renamedSource=teachingBaselineSource(renamed,feedbackTask,[]);
 assert.deepEqual(staleRebuiltTeaching(renamedSource,renamed,legacy),['U-09','U-02'],'a replacement unit still inherits the rejected teaching point');
 (relabeledUnit as any).internal_review.script_candidate_split.lines[0].narration_ms='Dia tunjuk hasil dahulu dan kemudian memperkenalkan kedua-dua palet.';
 assert.deepEqual(staleRebuiltTeaching(renamedSource,renamed,legacy),['U-02'],'an actually rewritten replacement unit can proceed');
 const archived=(renamed.clipMentorAnalysis!.blueprint[0] as any).internal_review;
 archived[legacy.prior['U-01'].candidateId as string].lines[0].narration_ms='A different historical script';
 assert.deepEqual(staleRebuiltTeaching(renamedSource,renamed,legacy),['U-09','U-02'],'a changed archive cannot establish the original narration');
 const copied=structuredClone(reworked);
 const copiedReview=(copied.clipMentorAnalysis!.blueprint[0] as any).internal_review;
 const copiedCandidate=copiedReview.script_candidate_split;
 const originalLines=copiedReview[one.prior['U-01'].candidateId as string].lines;
 const [originalLine]=originalLines;
 copiedCandidate.lines=[...originalLines,{...originalLine,narration_ms:'Kemudian, perhatikan warna pada pipi.'}];
 assert.deepEqual(staleRebuiltTeaching(checked,copied,one),['U-01','U-02'],
  'appending another sentence leaves the rejected narration intact');
 const [,splitSecond]=copied.clipMentorAnalysis!.blueprint;
 const splitReview=(splitSecond as any).internal_review;
 const splitScript=splitReview[splitReview.current_script_candidate];
 const [firstWord,...remainingWords]=originalLines.map((line:{narration_ms:string})=>line.narration_ms).join(' ').split(/\s+/u);
 copiedCandidate.lines=[{...originalLine,narration_ms:firstWord}];
 splitReview.current_script_candidate='script_candidate_rebuilt';
 splitReview.current_picture_plan='picture_plan_rebuilt';
 splitReview.script_candidate_rebuilt={...splitScript,lines:[{...originalLine,narration_ms:remainingWords.join(' ')}]};
 splitReview.picture_plan_rebuilt={};
 const splitSource=structuredClone(checked);
 splitSource.units[1].points.push(splitSource.units[0].points.shift()!);
 assert.deepEqual(staleRebuiltTeaching(splitSource,copied,one),['U-01','U-02'],
  'splitting the unchanged narration across units retaining its teaching point does not clear the rebuild');
 const merged=structuredClone(old);
 const mb=merged.clipMentorAnalysis!.source_breakdown!,[first,second]=mb.units;
 first.original_segment_ids.push(...second.original_segment_ids);
 first.explanation_segment_ids.push(...second.explanation_segment_ids);
 first.original_source_ranges=[[0,45.28]];first.coverage.push(...second.coverage);first.revisits.push(...second.revisits);
 mb.units.splice(1,1);
 assert.equal(copyPreparationReady(merged),false);
 const historical=retireTeachingDrafts(merged);
 assert.equal(copyPreparationReady(historical),true);
 const past=(historical.clipMentorAnalysis!.blueprint[1] as any).internal_review;
 assert.equal(past.current_script_candidate,undefined);
 assert.ok(Object.keys(past).some(k=>k.startsWith('script_candidate_')));
 console.log('PASS provenance, literal verdict, evidence dead end, adjacent stale copy, pagination, and merge history');

 const pending=await taskFor('teaching-checkpoint',bindFixtureMedia(old));
 pending.stage='analysis';pending.repairs=1;
 const before=(await loadOfflineStoredProject(pending.projectId))!;
 const restored=structuredClone(before.doc);
 restored.clipMentorAnalysis!.source_breakdown!.points[0].teaching_question=b.points[0].teaching_question;
 restored.clipMentorAnalysis!.revision++;
 const stagedRevision=revisionOf(restored);
 pending.teachingAnalysisPublication={baseRevision:before.revision,revision:stagedRevision,repairEpoch:pending.repairs,
  inputDigest:digestValue({brief:pending.input.brief,feedback:undefined,feedbackRevision:undefined,policy:panelBlueprintRequirementsDigest(null)}),
  outputDigest:digestValue(restored),analysis:restored.clipMentorAnalysis!,artifact:{revision:stagedRevision}};
 await productionTaskStore.save(pending);
 const noRequests={signal:new AbortController().signal,async effect(){throw Error('recovery must not submit');}};
 const restart=()=>productionTaskStore.load(pending.projectId,pending.taskId);
 for(const phase of ['before commit','after commit']){
  const current=await restart();
  assert.equal((await productionStageWorker(current,noRequests)).artifact.revision,stagedRevision,phase);
  assert.equal((await loadOfflineStoredProject(pending.projectId))?.revision,stagedRevision,phase);
 }
 const changedProject=structuredClone(restored);changedProject.clipMentorAnalysis!.product.category='unrelated editor write';
 await setStoredEntry('project:'+pending.projectId,changedProject);
 await assert.rejects(productionStageWorker(await restart(),noRequests),/production_teaching_analysis_publication_unconfirmed/);
 console.log('PASS both sides of the analysis commit boundary recover exactly, and unrelated writes cannot be adopted');

 {
  const durableDoc=bindFixtureMedia(firstCopyDoc);
  const item=await taskFor('teaching-durable-analysis',durableDoc,0,'exemplar-v1');
  item.stage='analysis';delete item.completed.analysis;
  const original=(await loadOfflineStoredProject(item.projectId))!;
  failedAfterAnalysisReadback={};
  analysisCorrection=structuredClone(durableDoc.clipMentorAnalysis!.source_breakdown!);
  const point=analysisCorrection.points[0];
  point.teaching_question='怎样让观众看清刷头接触鼻侧的位置？';
  point.change_reason='补明原片可回读的教学问题';
  calls=[];
  await advanceProductionTask(item,productionStageWorker);
  assert.equal(item.status,'blocked',item.error);
  assert.equal(item.stage,'analysis');
  assert.equal(item.repairs,0);
  const paused=await productionTaskStore.load(item.projectId,item.taskId);
  const publication=paused.teachingAnalysisPublication!;
  assert(publication,'persisted checkpoint contains the validated readback');
  assert.equal(publication.analysis.revision,failedAfterAnalysisReadback.revision);
  assert.equal(publication.baseRevision,original.revision);
  assert.equal((await loadOfflineStoredProject(item.projectId))?.revision,original.revision);
  assert.deepEqual(calls,['analysis','analysis','analysis']);
  failedAfterAnalysisReadback=undefined;
  const {canContinueTeachingAnalysis}=await import('./production-analysis-recovery');
  assert(!canContinueTeachingAnalysis({...paused,createdAt:0},original,null),'expired execution window stays closed');
  assert(!canContinueTeachingAnalysis({...paused,error:'Error: production_source_breakdown_no_progress'},original,null),'repeated write rejection still stops for maintenance');
  assert(!canContinueTeachingAnalysis(paused,{...original,revision:'stale-revision'},null),'changed editor revision stays closed');
  const endpoint=origin+'/api/clipmentor/production-task?view=panel&projectId='+item.projectId;
  const headers={Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'};
  const panel=await (await realFetch(endpoint,{headers})).json();
  assert.equal(panel.task.canContinueAnalysis,true);
  const post=(sequence:number)=>realFetch(endpoint,{method:'POST',headers,
   body:JSON.stringify({action:'continue_analysis',taskId:item.taskId,sequence})});
  assert.equal((await post(panel.task.sequence-1)).status,409);
  const sourceBytes=await readFile(sourcePath);
  try{
   await writeFile(sourcePath,'Changed fixture bytes');
   assert.equal((await (await realFetch(endpoint,{headers})).json()).task.canContinueAnalysis,undefined);
   assert.equal((await post(panel.task.sequence)).status,409);
   await assert.rejects(productionStageWorker(structuredClone(paused),noRequests),/Original source changed/);
  }finally{await writeFile(sourcePath,sourceBytes);}
  const changedAuthority=structuredClone(paused);
  changedAuthority.teachingAnalysisPublication!.inputDigest='changed policy';
  await assert.rejects(productionStageWorker(changedAuthority,noRequests),/production_teaching_analysis_requirements_changed/);
  assert.equal((await loadOfflineStoredProject(item.projectId))?.revision,original.revision);
  resumeAnalysisTaskId=item.taskId;boardStages.set(item.taskId,[]);
  calls=[];
  const started=await post(panel.task.sequence);
  assert.equal(started.status,200,started.ok?'':await started.text());
  let settled:ProductionTask;
  const settleBy=Date.now()+10000;
  do{
   assert(Date.now()<settleBy,'analysis continuation did not settle');
   await new Promise(resolve=>setTimeout(resolve,25));
   settled=await productionTaskStore.load(item.projectId,item.taskId);
  }while(settled.status==='queued'||settled.status==='running');
  assert.deepEqual(boardStages.get(item.taskId),['analysis','blueprint']);
  assert.equal(settled.completed.analysis?.artifact.revision,publication.revision);
  assert.equal(settled.teachingAnalysisPublication,undefined);
  assert.equal(settled.repairs,0);
  assert(calls.includes('baseline')&&!calls.includes('analysis'),'resume runs the existing independent selection review without reauthoring analysis');
  assert.equal((await loadOfflineStoredProject(item.projectId))?.revision,publication.revision);
  console.log('PASS accepted analysis survives transport failure after readback and resumes through the real panel using the existing independent review');
 }

 analysisCorrection=structuredClone(b);
 for(const [i,question] of [[2,'怎样让观众判断颜色刚上脸时有多深？'],[3,'如何用两盘同框与转脸展示让买家分清盘色和上脸亮度？']] as const){
  analysisCorrection.points[i].teaching_question=question;analysisCorrection.points[i].change_reason='根据原片可回读的实际拍法纠正选题';
 }
 const correctionTask=await taskFor('teaching-actual-analysis',old,3);
 correctionTask.status='awaiting_blueprint';correctionTask.stage='copy_review';await productionTaskStore.save(correctionTask);
 await queueDraftBlueprintFeedback(correctionTask,correctionTask.projectRevision!,feedback,productionTaskStore);
 calls=[];await advanceProductionTask(correctionTask,productionStageWorker);
 const realCorrection=(await loadOfflineStoredProject(correctionTask.projectId))!.doc;
 assert.deepEqual(calls,['baseline','analysis','analysis','baseline','author']);
 assert.equal(realCorrection.clipMentorAnalysis!.source_breakdown!.points[0].teaching_question,b.points[0].teaching_question);
 assert.equal(teachingDraftPointersDigest(realCorrection),teachingDraftPointersDigest(old),'analysis rewrite leaves old candidates for the draft phase');
 assert.equal(correctionTask.teachingAnalysisPublication,undefined,'analysis publication body is cleared once its stage settles');
 for(const [size,complete,duplicateConcern] of [['small',true,false],['archived',true,true],['archived',false,false]] as const){
  rejectSupplement=size;
  supplementArchiveId=undefined;
  const item=await taskFor('teaching-supplement-'+size+'-'+complete,firstCopyDoc,0,'exemplar-v1');
  item.stage='analysis';delete item.completed.analysis;
  analysisCorrection=structuredClone(breakdown);
  if(duplicateConcern){
   const point=analysisCorrection.points[0];
   Object.assign(point.teaching_basis!,{buying_concern:point.buying_concern});
  }
  if(!complete){
   delete analysisCorrection.points[0].teaching_basis;
   analysisCorrection.points[0].change_reason='Fixture registers an incomplete editorial choice';
  }
  const original=(await loadOfflineStoredProject(item.projectId))!;
  const context={signal:new AbortController().signal,effect:async()=>null} as Parameters<typeof productionStageWorker>[1];
  if(complete){
   const result=await productionStageWorker(item,context);
   assert.ok(result.artifact.recoveredAnalysisWrite,'worker cites the two real tool calls');
   const readback=await loadOfflineStoredProject(item.projectId);
   assert.equal(result.artifact.revision,readback?.revision);
   assert(!Object.hasOwn(readback!.doc.clipMentorAnalysis!.source_breakdown!.points[0].teaching_basis!,'buying_concern'));
  }else{
   await assert.rejects(productionStageWorker(item,context),/tool failed/i);
   assert.equal((await loadOfflineStoredProject(item.projectId))?.revision,original.revision);
  }
  if(size==='archived'){
   assert(supplementArchiveId);
   const {loadAgentArtifact}=await import('../../src/persist/agentRuntimeStore');
   const artifact=await loadAgentArtifact(item.projectId,supplementArchiveId);
   assert(artifact);
   const issues=JSON.parse(artifact.body).evidence_issues;
   assert.equal(issues.length,100);
   assert.equal(issues.at(-1).evidence_id,'image-row-99');
  }
 }
 console.log('PASS failed supplementary write publishes only a complete registered analysis for independent review');
 rejectSupplement=false;
 analysisCorrection=undefined;
 console.log('PASS real worker executes the analysis tool and checks the corrected source before authoring can resume');

 const corrected=structuredClone(draft);
 corrected.clipMentorAnalysis!.source_breakdown=b;
 const fixedTask=await taskFor('teaching-corrected',corrected);
 calls=[];await advanceProductionTask(fixedTask,productionStageWorker);
 assert.deepEqual(calls,['baseline','author'],'correcting revision 9 on the same original evidence reaches authoring');
 assert.equal(fixedTask.attempts.model,2);

 const known=structuredClone(accepted.cases[0]!.doc) as unknown as ProjectDoc;
 known.timelines=projectDoc(1080,1920).timelines;known.activeTimelineId=known.timelines[0]!.id;
 const knownTask=await taskFor('teaching-known',known);
 calls=[];await advanceProductionTask(knownTask,productionStageWorker);
 assert.deepEqual(calls,['baseline','author'],'a different valid opening reaches actual author dispatch after pre-draft admission');
 assert.equal(knownTask.attempts.model,2);
 assert.equal(knownTask.attempts.review,0);
 console.log('PASS qualified other-product baseline reaches the separate author slot without starting independent review, voice or render');

 const strictTask=await taskFor('teaching-exemplar-old',draft,0,'exemplar-v1');
 const strictSource=teachingBaselineSource(draft,strictTask,[]);
 const withoutTranslation=structuredClone(draft);
 delete withoutTranslation.clipMentorAnalysis!.evidence.find(e=>e.evidence_id==='CL-3')!.meaning_zh;
 const originalEvidence=teachingBaselineSource(withoutTranslation,strictTask,[]).evidence;
 assert.equal(originalEvidence.find(e=>e.id==='CL-3')?.status,'candidate_unverified_speech');
 assert.equal(originalEvidence.find(e=>e.id==='VIS-4-1')?.kind,'visible_action');
 assert.deepEqual(teachingPointGaps(strictSource,draft).map(gap=>gap.split(' ')[0]),['P-01','P-02','P-03','P-04','P-05']);
 calls=[];await advanceProductionTask(strictTask,productionStageWorker);
 assert.deepEqual(calls,[],'the actual revision-9 missing baseline is refused before spending on review or writing copy');
 assert.match(strictTask.error??'',/P-01.*P-05/);

 const repeated=await taskFor('teaching-repeat-point-gaps',draft,3,'exemplar-v1');
 const noEffect={signal:new AbortController().signal,async effect(){throw Error('Pre-copy point gaps must never invoke a model');}};
 const firstGap=await productionStageWorker(repeated,noEffect);
 assert.equal(firstGap.repair,'analysis');
 repeated.repairContext=readProductionRepairContext(firstGap.artifact);
 await assert.rejects(()=>productionStageWorker(repeated,noEffect),/teaching_baseline_repair_no_progress.*P-01/);

 const samples=[...exemplars.green_makes.map(sample=>({...sample,selling_point:sample.buying_concern})),...exemplars.reference_controls];
 const strictPositive:typeof strictSource={...strictSource,feedback:null,rebuilding:false,
  evidence:samples.map(p=>({...p.evidence,range:p.evidence.range as [number,number],kind:'visible_action',status:'agent_observed_candidate'}))};
 strictPositive.units=samples.map((sample,index)=>({
  ...strictSource.units[0],unit_id:'green-'+index,source_ranges:[sample.evidence.range as [number,number]],
  coverage:[{point_id:sample.point_id,treatment:'explain'}],
  points:[{...strictSource.units[0].points[0],point_id:sample.point_id,teaching_question:sample.question,role:'primary',supports_point_id:undefined,
   teaching_basis:{selling_point:sample.selling_point,evidence_ids:[sample.evidence.id],method:sample.evidence.text,
    connection:sample.connection_excerpt,must_capture:sample.evidence.text,claim_limit:'仅以可见演示说明表达方式',exemplar:sample.principle as 'buyer-first',difference:'以这条原片证据说明本次用途'}}],
 }));
 const positiveReceipt={feedback_scope:'none',whole_film:{status:'ok',main_point_id:samples[0].point_id,
  focus:'围绕产品表现帮助观众判断',alternative:'集中讲产品的包装信息',reason:'当前案例的原片演示承担了更直接的购买判断。',
  evidence_id:samples[0].evidence.id,source_quote:samples[0].evidence.text,affected_unit_ids:[] as string[]},
  units:samples.map((p,i)=>({unit_id:'green-'+i,status:'ok',source_role:p.buying_concern,
  takeaway:p.connection_excerpt,evidence_ids:[p.evidence.id],reason:'fixture replay',
  point_checks:[{point_id:p.point_id,status:'ok',learner_takeaway:p.connection_excerpt,connection:p.connection_excerpt,
   question_quote:p.question,source_evidence_id:p.evidence.id,source_quote:p.evidence.text}]}))};
 assert(validateTeachingBaselineReview(positiveReceipt,strictPositive).units.every(u=>u.status==='ok'));
 const {source_quote:_,...selectedWhole}=positiveReceipt.whole_film;
 const selectedReceipt={...positiveReceipt,reference_protocol:'selection-v1',whole_film:selectedWhole,
  units:positiveReceipt.units.map(unit=>({...unit,point_checks:unit.point_checks.map(
   ({source_quote,question_quote,...point})=>point)}))};
 assert.deepEqual(validateTeachingBaselineReview(selectedReceipt,strictPositive),validateTeachingBaselineReview(positiveReceipt,strictPositive));
 const longEvidence=structuredClone(strictPositive);
 longEvidence.evidence[0].text+=' This sentence adds more visible detail to the same evidence. '.repeat(10);
 const longSelection=validateTeachingBaselineReview(selectedReceipt,longEvidence);
 assert.equal(longSelection.whole_film?.source_quote,longEvidence.evidence[0].text);
 assert.deepEqual(validateTeachingBaselineReview(JSON.parse(JSON.stringify(longSelection)),longEvidence),longSelection);
 assert.equal(validateTeachingBaselineReview(positiveReceipt,longEvidence).whole_film?.status,'ok');
 const unrelatedSameWindow={...strictPositive.evidence[0],id:'same-window-without-selection'};
 const selectedWrongPoint=structuredClone(selectedReceipt);
 selectedWrongPoint.units[0].point_checks[0].source_evidence_id=unrelatedSameWindow.id;
 assert.throws(()=>validateTeachingBaselineReview(selectedWrongPoint,{...strictPositive,
  evidence:[...strictPositive.evidence,unrelatedSameWindow]}),/evidence_selected_for_this_point/);
 const {wholeFilmIssue}=await import('./production-teaching-baseline');
 // Same known-good fixture, with the exact groups now explicitly approved.
 {
  const approved=strictPositive.units.map(unit=>({id:unit.unit_id,decision:'Preserve the confirmed demonstration.',
   points:unit.points.map(point=>({id:point.point_id,question:point.teaching_question,treatment:'explain',
    boundary:point.teaching_basis?.claim_limit}))}));
  const scoped={...strictPositive,confirmedGroups:approved};
  const noAlternative={...selectedReceipt,whole_film:{...selectedReceipt.whole_film,alternative:null}};
  const accepted=validateTeachingBaselineReview(noAlternative,scoped);
  assert.equal(accepted.whole_film?.alternative,null);
  assert.deepEqual(validateTeachingBaselineReview(JSON.parse(JSON.stringify(accepted)),scoped),accepted);
  assert.throws(()=>validateTeachingBaselineReview(noAlternative,strictPositive),/teaching_whole_film_review_invalid/);
  for(const alternative of [false, ' ', selectedReceipt.whole_film.focus]){
   assert.throws(()=>validateTeachingBaselineReview({...noAlternative,whole_film:{...noAlternative.whole_film,alternative}},scoped),
    /teaching_whole_film_review_invalid/);
  }
  const main=selectedReceipt.whole_film.main_point_id;
  const unit=scoped.units.find(unit=>unit.points.some(point=>point.point_id===main))!;
  const formal={...selectedReceipt.whole_film,status:'fix',affected_unit_ids:[unit.unit_id]};
  const suggestion={...selectedReceipt,whole_film:{...formal,finding_kind:'new_topic'}};
  const read=validateTeachingBaselineReview(suggestion,scoped);
  assert.equal(read.whole_film?.status,'fix','the original verdict stays in the receipt');
  assert.equal(wholeFilmIssue(read.whole_film),undefined,'a different teaching topic is not a repair');
  assert.equal(teachingRebuild(scoped,old,read).wholeFilm,undefined);
  assert.deepEqual(validateTeachingBaselineReview(read,scoped),read);
  assert.throws(()=>validateTeachingBaselineReview({...selectedReceipt,whole_film:formal},scoped),/confirmed_criterion_invalid/);
  const anchor={unit_id:unit.unit_id,point_id:main,field:'claim_limit',evidence_id:formal.evidence_id};
  const factual={...selectedReceipt,whole_film:{...formal,finding_kind:'confirmed_gap',baseline_criteria:[anchor],
   reason:'The approved boundary does not allow saying the color was already applied.'}};
  const factualRead=validateTeachingBaselineReview(factual,scoped);
  assert.match(wholeFilmIssue(factualRead.whole_film)??'',/already applied/);
  assert.deepEqual(teachingRebuild(scoped,old,factualRead).wholeFilm?.unitIds,[unit.unit_id]);
  for(const changed of [{...anchor,unit_id:'other-group'},{...anchor,point_id:'other-point'},{...anchor,evidence_id:'wrong-evidence'}])
   assert.throws(()=>validateTeachingBaselineReview({...factual,whole_film:{...factual.whole_film,baseline_criteria:[changed]}},scoped),/confirmed_criterion_invalid/);
  assert.throws(()=>validateTeachingBaselineReview({...factual,whole_film:{...factual.whole_film,evidence_id:'wrong-evidence'}},scoped),/original_source_evidence/);
 }
 const requiredDecision={category:'teaching_decision' as const,text:'Retain the confirmed demonstration decision.',
  source:{who:'editor',reference:'confirmed fixture'},rationale:'Retain its teaching role.',reconsiderWhen:'Editor revises the plan.',
  confirmedDecisionId:'fixture-demonstration'};
 const scopedDecision={...strictPositive,confirmedDecisions:[requiredDecision]};
 assert.throws(()=>validateTeachingBaselineReview(selectedReceipt,scopedDecision),/confirmed_teaching_checks_missing/);
 const missingDecision={id:requiredDecision.confirmedDecisionId,status:'missing',reason:'The editor-confirmed decision is not in the draft.'};
 assert.throws(()=>validateTeachingBaselineReview({...selectedReceipt,confirmed_teaching_checks:[missingDecision],
  whole_film:{...selectedReceipt.whole_film,alternative:null,frozen_topic_checks:{closing_status:'fail'}}},
  {...scopedDecision,sourceClosingRegistration:true,sourceClosing:{...scopedDecision.sourceClosing,factOnly:undefined}}),
  /teaching_whole_film_review_invalid/);

 {
  const formal={...selectedReceipt,confirmed_teaching_checks:[missingDecision],whole_film:{...selectedReceipt.whole_film,
   status:'fix',affected_unit_ids:['green-0']}};
  assert.throws(()=>validateTeachingBaselineReview(formal,scopedDecision,true,false,true),/confirmed_criterion_invalid/);
  const advisory={...formal,whole_film:{...formal.whole_film,finding_kind:'new_topic'}};
  const accepted=validateTeachingBaselineReview(advisory,scopedDecision,true,false,true);
  assert.equal(accepted.whole_film?.status,'fix');
  assert.equal(wholeFilmIssue(accepted.whole_film),undefined);
 }
 for(const status of ['ok','unresolved'] as const){
  const inputWhole=status==='ok'?selectedReceipt.whole_film:{...selectedReceipt.whole_film,status,
   evidence_id:null,affected_unit_ids:['green-0']};
  const missing=validateTeachingBaselineReview({...selectedReceipt,whole_film:inputWhole,
   confirmed_teaching_checks:[missingDecision]},scopedDecision);
  assert.equal(missing.whole_film?.status,status,'keep the independent whole-film answer intact');
  assert.deepEqual(validateTeachingBaselineReview(JSON.parse(JSON.stringify(missing)),scopedDecision),missing);
  assert.match(teachingRebuild(scopedDecision,old,missing).wholeFilm?.reason??'',/editor-confirmed decision/);
 }
 {
  const {createAgentRun}=await import('../../src/persist/agentRuntimeStore');
  const {runtimeEvent}=await import('../agent-runs/store-values');
  const raw=structuredClone({...selectedReceipt,confirmed_teaching_checks:[missingDecision],whole_film:{...selectedReceipt.whole_film,
   status:'unresolved',evidence_id:null,affected_unit_ids:['green-0']}});
  Object.assign(raw.units[0].point_checks[0],{status:'unresolved',source_evidence_id:null});
  const valid=validateTeachingBaselineReview(raw,scopedDecision);
  const malformed={...valid,whole_film:{...valid.whole_film,status:'fix',reason:`${missingDecision.id} ${missingDecision.reason}`}};
  const digest=teachingBaselineDigest(scopedDecision),operationId='fixture-projected-whole-film';
  const key='blueprint:initial:0:teaching-baseline:'+digest;
  const replayTask={...strictTask,projectId:'fixture-projected-whole-film-project',effects:{[key]:{
   kind:'model' as const,status:'completed' as const,operationId,result:{digest,runId:operationId,review:malformed},
  }}};
  const archived=structuredClone(replayTask.effects);
  const noProvider={signal:new AbortController().signal,async effect(){throw Error('The archived operation cannot dispatch');}};
  await assert.rejects(checkTeachingBaseline(replayTask,noProvider,scopedDecision),/recovery_run_unverified/);
  const createdAt=replayTask.createdAt+1;
  const events=[runtimeEvent({id:1,type:'text-delta',data:{text:JSON.stringify(raw)},at:createdAt}),
   runtimeEvent({id:2,type:'done',data:{status:'completed'},at:createdAt+1})];
  await createAgentRun({version:1,runId:operationId,projectId:replayTask.projectId,status:'completed',askOnly:true,
   userInputPreview:'fixture',userInputDigest:digest,createdAt,updatedAt:createdAt+1,backend:replayTask.input.authorBackend??'api',
   modelId:replayTask.input.author.model,provider:replayTask.input.author.provider,
   context:{transportStatus:'completed'} as any,artifactIds:[],checkpointIds:[],proposalIds:[],
   events:events.map((event,i)=>({...event,eventId:`${operationId}-${i}`,projectId:replayTask.projectId,runId:operationId,sequence:i+1,createdAt:createdAt+i}))});
  assert.deepEqual((await checkTeachingBaseline(replayTask,noProvider,scopedDecision)).review,valid);
  assert.deepEqual(replayTask.effects,archived);
 }
 assert.equal(validateTeachingBaselineReview({...selectedReceipt,confirmed_teaching_checks:[
  {id:requiredDecision.confirmedDecisionId,status:'covered',reason:'Verified against this point.',unit_id:'green-0',
   point_id:samples[0].point_id,evidence_id:samples[0].evidence.id}
 ]},scopedDecision).whole_film?.status,'ok');
 const {verifyFrozenTopics}=await import('./production-frozen-topics.verify-suite');
 await verifyFrozenTopics(draft,strictTask,strictPositive,validateTeachingBaselineReview(positiveReceipt,strictPositive));
 const {verifyTeachingSelections}=await import('./production-teaching-selection.verify-suite');
 const selectionFixtures=verifyTeachingSelections(old,strictTask);
 const selectionWorkerTask=async(label:string,doc:ProjectDoc)=>{
  const task=await taskFor(label,doc,2,'exemplar-v1');
  task.input.panelDelivery!.selectionPolicy='v1';
  task.stage='copy_review';
  await productionTaskStore.save(task);
  return task;
 };
 const missingBrief=await selectionWorkerTask('teaching-first-glance-missing',selectionFixtures.doc);
 missingBrief.input.panelDelivery!.firstGlanceWriting=true;
 missingBrief.stage='blueprint';
 await productionTaskStore.save(missingBrief);
 const briefResult=await productionStageWorker(missingBrief,noEffect);
 assert.equal(briefResult.repair,'analysis');
 assert.match(String(briefResult.artifact.teaching_baseline_issue),/缺一眼效果/);
 assert.equal(missingBrief.attempts.model,0,'missing brief never dispatches the writer');
 const withBrief=structuredClone(selectionFixtures.doc);
 for(const unit of withBrief.clipMentorAnalysis!.source_breakdown!.units)
  unit.teaching_selection!.first_glance='让实物和参照同时入画，观众马上能把两者对上。';
 const authorData=await productionAuthorTaskData(missingBrief,withBrief,{policy:null,references:[]});
 assert(authorData.narrationBrief?.groups.every(group=>group.first_glance));
 assert.match(authorData.narrationBrief!.instruction,/先替换弱句/);
 const writingTask={...missingBrief,input:{...missingBrief.input,
  blueprintGeneration:{qualityRules:'v1',visualReview:'candidate-frames-v1'} as const,
  panelDelivery:{...missingBrief.input.panelDelivery!,blueprintQuality:'v1' as const}}};
 const visualDraftData=await productionAuthorTaskData(writingTask,withBrief,{policy:null,references:[]});
 const teaching=withBrief.clipMentorAnalysis!.source_breakdown!;
 const firstWritingGroup=visualDraftData.narrationBrief!.groups[0];
 const sourceGroup=teaching.units.find(unit=>unit.unit_id===firstWritingGroup.unit_id)!;
 const concerns=teaching.points.filter(point=>point.role==='primary'
  &&sourceGroup.coverage.some(coverage=>coverage.point_id===point.point_id&&coverage.treatment==='explain')).map(point=>point.buying_concern);
 assert(concerns.length);
 assert('originalSale' in firstWritingGroup);
 assert.deepEqual(firstWritingGroup.originalSale.map(item=>item.buyerQuestion),concerns);
 assert.equal(firstWritingGroup.creatorLesson.shotChoice,sourceGroup.teaching_selection?.decision);
 assert.match(visualDraftData.narrationBrief!.instruction,/核对每个窗口进出点/u);
 const selectionAuthor=await productionAuthorTaskData({...missingBrief,stage:'analysis'},withBrief,{policy:null,references:[]});
 assert.match(selectionAuthor.teachingSelection??'',/比较对象如何建立.*可比参照.*首次应用.*后续结果/u);
 assert.doesNotMatch(authorData.teachingSelection??'',/比较对象如何建立/u);
 const changedSubject:ProductionTask={...missingBrief,stage:'copy_review',repairs:1,technicalRecoveryEpochs:[1],
  effects:{['copy_review:initial:0:teaching-baseline:'+'d'.repeat(64)]:{
   kind:'model',status:'failed',operationId:'original-review',error:'Error: teaching_first_glance_checks_invalid',
  }}};
 await assert.rejects(()=>checkTeachingBaseline(changedSubject,noEffect,teachingBaselineSource(withBrief,changedSubject,[])),
  /teaching_baseline_recovery_subject_changed/,'a changed subject cannot consume the original review retry');
 const missingRole=await selectionWorkerTask('teaching-selection-missing-role',selectionFixtures.missingRole);
 const overrun=await selectionWorkerTask('teaching-selection-overrun',selectionFixtures.reassurance);
 const repaired=await selectionWorkerTask('teaching-selection-recorded',selectionFixtures.doc);
 for(const task of [missingRole,overrun,repaired]){
  await assert.rejects(productionStageWorker(task,{...noEffect,async effect(){throw Error('selection-review-boundary');}}),
   /selection-review-boundary/,'advisory selection and timing notes must reach the existing independent review');
  assert.equal(task.attempts.model,0);
 }
 wholeFilmAction='selection-omission';
 calls=[];
 await advanceProductionTask(missingRole,async(task,stage)=>{
  if(task.stage!=='copy_review')throw Error('selection fixture stops before reselection');
  const result=await productionStageWorker(task,stage);
  assert.equal(result.repair,'analysis');
  assert.match(String(result.artifact.teaching_baseline_issue),/原片另有买家需要的结果/);
  assert.equal((result.artifact.teaching_rebuild as {wholeFilm:{evidenceId:string}}).wholeFilm.evidenceId,'V-hook');
  return result;
 });
 wholeFilmAction=undefined;
 assert.deepEqual(calls,['baseline']);
 assert.equal(missingRole.completed.copy_review,undefined);
 const inference=await selectionWorkerTask('teaching-selection-inference',selectionFixtures.inference);
 calls=[];
 await advanceProductionTask(inference,async(task,stage)=>{
  if(task.stage!=='copy_review')throw Error('selection fixture stops before redrafting');
  const result=await productionStageWorker(task,stage);
  assert.equal(result.repair,'blueprint');
  assert.match(String(result.artifact.teaching_baseline_issue),/剪辑动机/);
  return result;
 });
 assert.deepEqual(calls,['baseline']);
 assert.match(independentPrompts.at(-1)??'',/把推断的动机/);
 assert.match(independentPrompts.at(-1)??'',/unselectedBuyerRoles/);
 assert.equal(inference.completed.copy_review,undefined);
 console.log('PASS selection and timing advice reach the existing review without forcing a repair, and substantive narration failures still route to blueprint');
 // Replay the blind local decisions. Semantic judgment is supplied by the
 // reviewer; the product checks that each verdict is complete and source-bound.
 for(const sample of humanTeachingCalibration){
  const [start,end]=sample.sourceSeconds;
  const range:[number,number]=[start,end];
  const evidence={...strictPositive.evidence[0],id:sample.id,range,text:sample.source};
  const [unit]=structuredClone(strictPositive.units);
  const [point]=unit.points;
  unit.source_ranges=[range];
  point.buying_concern=sample.buyer;
  point.teaching_question=sample.question;
  point.teaching_basis!.evidence_ids=[evidence.id];
  point.teaching_basis!.method=sample.source;
  point.teaching_basis!.selling_point=sample.sellingPoint;
  const source={...strictPositive,units:[unit],evidence:[evidence]};
  const [decision]=structuredClone(positiveReceipt.units);
  decision.evidence_ids=[evidence.id];
  const [check]=decision.point_checks;
  Object.assign(check,{source_evidence_id:evidence.id,source_quote:sample.source,question_quote:point.teaching_question});
  const wholeFilm={...positiveReceipt.whole_film,evidence_id:evidence.id,source_quote:sample.source};
  for(const [connection,status] of [[sample.useful,'ok'],[sample.actionOnly,'fix'],[sample.overclaim,'fix']] as const){
   point.teaching_basis!.connection=connection;
   Object.assign(check,{connection,status,learner_takeaway:connection});
   const review=validateTeachingBaselineReview({...positiveReceipt,whole_film:wholeFilm,units:[decision]},source);
   assert.equal(review.units[0].status,status,`${sample.id} ${connection}`);
  }
  check.source_quote=humanTeachingCalibration.find(other=>other.id!==sample.id)!.source;
  assert.throws(()=>validateTeachingBaselineReview({...positiveReceipt,whole_film:wholeFilm,units:[decision]},source),/point_source_quote_invalid/);
 }
 console.log('PASS paired position-blind calibration verdicts remain bound to the current product evidence');
 const {whole_film:_omitted,...unitsOnly}=positiveReceipt;
 assert.throws(()=>validateTeachingBaselineReview(unitsOnly,strictPositive),/teaching_whole_film_review_invalid/,
  'passing each submitted topic cannot replace the whole-film decision');
 for(const patch of [
  {alternative:positiveReceipt.whole_film.focus+'。'},
  {alternative:'……。'},
  {evidence_id:samples[1].evidence.id,source_quote:samples[1].evidence.text},
  {affected_unit_ids:['green-0']},
  {status:'fix',affected_unit_ids:['not-a-current-unit']},
 ]){
  assert.throws(()=>validateTeachingBaselineReview({...positiveReceipt,whole_film:{...positiveReceipt.whole_film,...patch}},strictPositive),
   /teaching_whole_film_review_invalid/);
 }
 const unresolvedWholeFilm=validateTeachingBaselineReview({...positiveReceipt,whole_film:{...positiveReceipt.whole_film,status:'unresolved',
  main_point_id:null,evidence_id:null,source_quote:null,affected_unit_ids:['green-0']}},strictPositive);
 assert.equal(unresolvedWholeFilm.whole_film?.status,'unresolved');
 assert(unresolvedWholeFilm.units.every(unit=>unit.status==='ok'));
 assert.deepEqual(validateTeachingBaselineReview(unresolvedWholeFilm,strictPositive),unresolvedWholeFilm,'saved whole-film receipts can be read back');
 const uncertainty=teachingRebuild(strictPositive,old,{...unresolvedWholeFilm,whole_film:{...unresolvedWholeFilm.whole_film!,
  evidence_id:samples[0].evidence.id,source_quote:samples[0].evidence.text}});
 const evidenceClone={...strictPositive.evidence[0],id:'copy-of-existing-evidence'};
 assert(unchangedWholeFilmTeaching({...strictPositive,evidence:[...strictPositive.evidence,evidenceClone]},uncertainty));
 const newEvidence={...evidenceClone,text:'音轨另有可核购买建议，补足原来未确认的对象。'};
 assert.equal(unchangedWholeFilmTeaching({...strictPositive,evidence:[...strictPositive.evidence,newEvidence]},uncertainty),false,
  'real new evidence may resolve a whole-film uncertainty without rewriting the cited observation');
 const omittedReview=validateTeachingBaselineReview({...positiveReceipt,whole_film:{...positiveReceipt.whole_film,
  status:'fix',affected_unit_ids:['green-0'],reason:'整条遗漏了其他段落的选择依据。'}},strictPositive);
 const wholeFilmRebuild=teachingRebuild(strictPositive,old,omittedReview);
 assert(unchangedWholeFilmTeaching(strictPositive,wholeFilmRebuild));
 assert.deepEqual(unchangedRejectedTeaching(strictPositive,wholeFilmRebuild),[],'an omission is not a defect in an otherwise correct existing unit');
 const newGroup={...strictPositive.units[0],unit_id:'new-omitted-group'};
 const addedTopic={...strictPositive,units:[...strictPositive.units,newGroup]};
 assert.equal(unchangedWholeFilmTeaching(addedTopic,wholeFilmRebuild),false,'adding the omitted group is progress without rewriting the old one');
 assert(staleRebuiltTeaching(addedTopic,old,wholeFilmRebuild).includes(newGroup.unit_id),'a new teaching group cannot inherit old copy');
 for(const mode of ['missing','omission'] as const){
  const doc=structuredClone(firstCopyDoc);
  const analysis=doc.clipMentorAnalysis!;
  analysis.evidence.push({...visible,evidence_id:'fixture-unselected-result',text:'随后并排呈现两种结果，作者指向明显差异。'});
  const task=await taskFor('whole-film-'+mode,doc,2,'exemplar-v1');
  const stages:string[]=[];
  calls=[];
  wholeFilmAction=mode;
  await advanceProductionTask(task,async(t,ctx)=>{
   stages.push(t.stage);
   if(t.stage==='analysis')throw Error('fixture observes repair routing only');
   return productionStageWorker(t,ctx);
  });
  wholeFilmAction=undefined;
  assert.deepEqual(stages,mode==='missing'?['blueprint']:['blueprint','analysis']);
  assert.deepEqual(calls,['baseline']);
  if(mode==='missing')assert.match(task.error??'',/teaching_whole_film_review_invalid/);
  if(mode==='omission')assert.match(task.repairContext?.diagnostics?.teaching_baseline_issue as string,/整片选题.*原片另有/);
  const saved=(await loadOfflineStoredProject(task.projectId))!;
  assert.equal(teachingDraftPointersDigest(saved.doc),teachingDraftPointersDigest(doc));
 }
 const duplicateConcern=structuredClone(firstCopyDoc);
 const duplicatePoint=duplicateConcern.clipMentorAnalysis!.source_breakdown!.points[0];
 duplicatePoint.teaching_basis!.selling_point=duplicatePoint.buying_concern+'。';
 const duplicateTask=await taskFor('advisory-duplicate-concern',duplicateConcern,1,'exemplar-v1');
 duplicateTask.input.panelDelivery!.selectionPolicy='v1';
 const duplicateSource=teachingBaselineSource(duplicateConcern,duplicateTask,[]);
 assert(duplicateSource.selection?.gaps.some(gap=>gap.includes('卖点与买家顾虑文案相同')));
 assert(!teachingPointGaps(duplicateSource,duplicateConcern).some(gap=>gap.includes('卖点与买家顾虑')));
 console.log('PASS whole-film omission and missing verdict stop first-copy authoring; duplicate concern points are advisory');
 const wrongQuote=structuredClone(positiveReceipt);
 wrongQuote.units[0].point_checks[0].source_quote=samples[1].evidence.text;
 assert.throws(()=>validateTeachingBaselineReview(wrongQuote,strictPositive),/point_source_quote_invalid/);
 const unregistered=structuredClone(positiveReceipt);
 unregistered.feedback_scope='baseline';
 const detail={...strictPositive.evidence[0],id:'unregistered-detail'};
 Object.assign(unregistered.units[0].point_checks[0],{source_evidence_id:detail.id,source_quote:detail.text});
 const withDetail={...strictPositive,evidence:[...strictPositive.evidence,detail]};
 assert.throws(()=>validateTeachingBaselineReview(unregistered,withDetail),/point_source_quote_invalid/,
  'a real excerpt in the same window still needs this point’s binding');
 const registered=structuredClone(withDetail);
 registered.units[0].points[0].teaching_basis!.evidence_ids.push(detail.id);
 assert.equal(validateTeachingBaselineReview(unregistered,registered).feedback_scope,'none');

 const legacyDigest=teachingBaselineDigest(strictPositive,true),operationId='fixture-initial-legacy';
 const legacyKey=`fixture:teaching-baseline:${legacyDigest}`;
 const legacyTask={...strictTask,effects:{[legacyKey]:{kind:'model' as const,operationId,status:'completed' as const,
  result:{digest:legacyDigest,runId:operationId,review:{...positiveReceipt,feedback_scope:'baseline'}}}}};
 const noResubmission={signal:new AbortController().signal,async effect(){throw Error('must not resubmit a legacy review');}};
 const reused=await checkTeachingBaseline(legacyTask,noResubmission,strictPositive);
 assert.equal(reused.digest,legacyDigest);
 assert.equal(reused.review.feedback_scope,'none');
 const failedLegacy={...legacyTask,effects:{[legacyKey]:{kind:'model' as const,operationId,status:'failed' as const}}};
 await assert.rejects(checkTeachingBaseline(failedLegacy,noResubmission,strictPositive),/prior_attempt_unresolved/);
 const missingPoint=structuredClone(positiveReceipt);
 missingPoint.units[0].point_checks=[];
 assert.throws(()=>validateTeachingBaselineReview(missingPoint,strictPositive),/point_review_incomplete/);
 const overallPass=structuredClone(positiveReceipt);
 overallPass.units[0].point_checks[0].status='fix';
 assert.equal(validateTeachingBaselineReview(overallPass,strictPositive).units[0].status,'fix');
 const copyFeedback={...strictPositive,feedback:{text:'第二句请精简。',revision:'reviewed-board'}};
 assert.equal(validateTeachingBaselineReview({...positiveReceipt,feedback_requires_baseline:false},copyFeedback).feedback_scope,'copy');
 assert.equal(validateTeachingBaselineReview({...overallPass,feedback_requires_baseline:false},copyFeedback).feedback_scope,'baseline');
 assert.throws(()=>validateTeachingBaselineReview({...positiveReceipt,feedback_requires_baseline:true},copyFeedback),/review_invalid/);
 const forcedRebuild=validateTeachingBaselineReview({...positiveReceipt,feedback_scope:'copy'},
  {...strictPositive,feedback:{text:'我觉得方向错了。',revision:'reviewed-board'}});
 assert.equal(forcedRebuild.feedback_scope,'baseline');
 assert(forcedRebuild.units.every(u=>u.status==='fix'));
 const scoped=validateTeachingBaselineReview({...positiveReceipt,feedback_scope:'copy'},
  {...strictPositive,feedback:{text:'第2组教学方向是错的。',revision:'reviewed-board',rejectedUnitIds:['green-1']}});
 assert.deepEqual(scoped.units.filter(unit=>unit.status==='fix').map(unit=>unit.unit_id),['green-1']);
 assert.throws(()=>validateTeachingBaselineReview({...positiveReceipt,feedback_scope:'copy'},
  {...strictPositive,feedback:{text:'第2组教学方向是错的。',revision:'stale-or-unbound-board'}}),/feedback_scope_unresolved/);
 const rebuildWithExemplar=teachingRebuild(strictPositive,old,forcedRebuild);
 const relabeled=structuredClone(strictPositive);
 relabeled.units[0].points[0].teaching_basis!.difference='仅重写范例笔记，没改变本组教学';
 assert.equal(unchangedRejectedTeaching(relabeled,rebuildWithExemplar).length,samples.length);
 assert.equal(exemplars.judydoll_copy.length,6);
 // Actual saved draft excerpts cannot be cited as original-video support for a new baseline.
 for(const [i,unit] of exemplars.judydoll_copy.entries()){
  const stale=structuredClone(positiveReceipt);
  stale.units[i].point_checks[0].source_quote=unit.lines[0].narration_ms;
  assert.throws(()=>validateTeachingBaselineReview(stale,strictPositive),/point_source_quote_invalid/,unit.unit_id);
 }
 console.log('PASS Green Makes six archived excerpts, TeaShell and NIUMO controls, JUDYDOLL revision 9 and six draft excerpts, and explicit direction rejection');

 const fixed={kind:'opening_comparison' as const,quote:'同样是拍这款商品，为什么这支视频拿到这些成绩？',
  results:{views:'339.32k',units:'135',revenue:'RM5.31k'}};
 assert.equal(panelOpeningComparison().results,undefined);
 const hook=(copy:string)=>({section_id:'opening',kind:'performance_opening',line:{line_id:'open',narration_ms:copy,caption_lines:[copy]},evidence_ids:['sale']}) as DeliverySection;
 const premise='Produk yang sama';
 const question='Kenapa video ini capai 339.32k tontonan, 135 unit terjual dan Revenue RM5.31k?';
 const opening=hook(`${premise}. ${question} Jom tengok caranya.`);
 const reviewRow={section_id:'opening',verdict:'pass',claims_supported:'supported',purpose_clear:true,reason:'receipt fixture',evidence_ids:['sale'],
  narration_checks:[{line_id:'open',necessity:'necessary',naturalness:'natural',omission_loss:'the question',reason:'present'}],
  opening_comparison:{status:'preserved',same_product_quote:premise,outcome_question_quote:question,invitation_quote:'Jom tengok caranya.',reason:'present'}};
 assert.equal(deliveryReview([opening],[reviewRow],fixed).verdict,'pass');
 const missingUnits=hook(opening.line.narration_ms.replace('135 unit terjual dan ',''));
 assert.equal(deliveryReview([missingUnits],[reviewRow],fixed).verdict,'needs_revision');
 const wrongMetric=hook(opening.line.narration_ms.replace('135 unit','135 komen'));
 assert.equal(confirmedOpeningResultsMatch(wrongMetric,fixed.results!),false,'A count of comments is not units sold');
 const reversedHook=hook(`${question} ${premise}. Jom tengok caranya.`);
 assert.notEqual(deliveryReview([reversedHook],[reviewRow],fixed).verdict,'pass','The comparison premise comes before the result question');
 const paddedHook=hook(`Ramai kreator sudah membuat video produk ini. ${opening.line.narration_ms}`);
 assert.equal(deliveryReview([paddedHook],[reviewRow],fixed).verdict,'insufficient_evidence','A separately added creator count premise cannot hide outside the cited opening');
 assert.equal(deliveryReview([paddedHook],[{...reviewRow,opening_comparison:{...reviewRow.opening_comparison,
  same_product_quote:`Ramai kreator sudah membuat video produk ini. ${premise}`}}],fixed).verdict,'insufficient_evidence','A citation cannot absorb a separate factual assertion');
 const splitHook=hook(`${premise}. ${question.replace(' dan Revenue RM5.31k','')} Revenue RM5.31k. Jom tengok caranya.`);
 assert.equal(deliveryReview([splitHook],[{...reviewRow,opening_comparison:{...reviewRow.opening_comparison,
  outcome_question_quote:question.replace(' dan Revenue RM5.31k','')}}],fixed).verdict,'insufficient_evidence','All three metrics belong to the result question itself');
 const insertedHook=hook(`${premise}. Semua kreator lain ketinggalan. ${question} Jom tengok caranya.`);
 assert.equal(deliveryReview([insertedHook],[reviewRow],fixed).verdict,'insufficient_evidence','the cited opening cannot skip an unsupported assertion between its premise and question');
 const appendedHook=hook(`${opening.line.narration_ms} Cara ini menggerakkan jualan.`);
 assert.equal(deliveryReview([appendedHook],[reviewRow],fixed).verdict,'insufficient_evidence','the cited opening must cover the spoken ending as well');
 assert.equal(deliveryReview([opening],[{...reviewRow,opening_comparison:{...reviewRow.opening_comparison,invitation_quote:undefined}}],fixed).verdict,'insufficient_evidence');
 for(const copy of [question.replace('135','1350'),question.replace('135','135.1'),question.replace('Revenue','GMV')])
  assert.equal(confirmedOpeningResultsMatch(hook(copy),fixed.results!),false);
 const greenResults={views:'5.77m',units:'8.59k',revenue:'RM115.91k'};
 const natural='Produk yang sama, tapi macam mana video ini boleh dapat 5.77 juta tontonan, 8.59 ribu unit terjual dan revenue RM115.91 ribu? Jom tengok cara dia rakam.';
 assert(confirmedOpeningResultsMatch(hook(natural),greenResults));
 for(const copy of [natural.replace('5.77 juta','5.77 ribu'),natural.replace('8.59 ribu','85.9 ribu'),
  natural.replace('RM115.91 ribu','RM115.91 juta')])
  assert.equal(confirmedOpeningResultsMatch(hook(copy),greenResults),false);
 const captionMismatch=hook(natural);
 captionMismatch.line.caption_lines=[natural.replace('8.59 ribu','8.59 juta')];
 assert.equal(confirmedOpeningResultsMatch(captionMismatch,greenResults),false);
 const cottonResults={views:'2.6m',units:'4.87k',revenue:'RM71.18k'};
 const cottonQuestion='Macam mana dapat dua perpuluhan enam juta tontonan, empat ribu lapan ratus tujuh puluh unit terjual dan hasil jualan tujuh puluh satu ribu seratus lapan puluh ringgit?';
 const spokenCotton=hook(premise+'. '+cottonQuestion+' Jom tengok caranya.');
 const spokenReceipt={...reviewRow,opening_comparison:{...reviewRow.opening_comparison,outcome_question_quote:cottonQuestion}};
 assert.equal(deliveryReview([spokenCotton],[spokenReceipt],{...fixed,results:cottonResults}).verdict,'pass');
 assert.equal(confirmedOpeningResultsMatch(hook(cottonQuestion.replace('seratus lapan puluh','seratus lapan')),cottonResults),false);
 const cta={...opening,section_id:'new_contact',kind:'creator_invitation',picture:{asset_id:'cta',
  layout:{kind:'recruitment_card',poster:{asset_id:'cta',src:'/media/uploads/cta.png',sha256:'a'.repeat(64)}}}} as DeliverySection;
 const ctaResult={...reviewRow,section_id:'new_contact',ending_picture:{asset_id:'cta',view:'planned_composition',both_visible:'yes',observation:'The original poster shows both the palette and commission.'}};
 const genericOpening=panelOpeningComparison();
 assert.equal(deliveryReview([opening,cta],[reviewRow,{...ctaResult,ending_picture:undefined}],genericOpening,true).verdict,'insufficient_evidence',
  'A new web task without fixed performance numbers still needs an ending-picture judgment');
 assert.equal(deliveryReview([opening,cta],[reviewRow,ctaResult],genericOpening,true).verdict,'pass');
 assert.equal(deliveryReview([opening,cta],[reviewRow,{...ctaResult,ending_picture:{...ctaResult.ending_picture,view:'supplied_full'}}],genericOpening,true).verdict,'insufficient_evidence',
  'the uploaded image alone cannot certify the planned layout');
 assert.equal(deliveryReview([opening,cta],[reviewRow,ctaResult],fixed).verdict,'pass');
 assert.equal(deliveryReview([opening,cta],[reviewRow,{...ctaResult,ending_picture:{...ctaResult.ending_picture,asset_id:'other'}}],fixed).verdict,'insufficient_evidence');
 console.log('PASS frozen opening metrics and Revenue, unrelated product isolation, and ending-picture binding');

 // Replay another saved product through the new path, with a loopback review.
 // The adapter only adds the newly required fields and does not claim a new creative verdict.
 const other=structuredClone(known);
 const otherSource=teachingBaselineSource(other,knownTask,[]);
 const otherBreakdown=other.clipMentorAnalysis!.source_breakdown!;
 for(const point of otherBreakdown.points){
  const registered=breakdownPointEvidence(otherBreakdown,point.point_id);
  const visualOnly=otherBreakdown.units.some(unit=>unit.coverage.some(coverage=>coverage.point_id===point.point_id&&coverage.treatment==='visual_only'));
  const evidence=otherSource.evidence.find(item=>registered.includes(item.id)&&(!visualOnly||item.kind==='visible_action'))!;
  assert(evidence,point.point_id);
  point.teaching_basis={selling_point:evidence.text,evidence_ids:[evidence.id],method:evidence.text,
   connection:point.teaching_question,must_capture:evidence.text,claim_limit:'保留实际拍法和片中表达边界',
   exemplar:'buyer-first',difference:'原片证据来自本商品'};
 }
 const otherStrict=await taskFor('teaching-exemplar-barely-there',other,0,'exemplar-v1');
 const actionOnly=structuredClone(other);
 const firstPoint=actionOnly.clipMentorAnalysis!.source_breakdown!.points[0];
 firstPoint.teaching_basis!.connection=firstPoint.teaching_basis!.method+'。';
 assert(teachingPointGaps(teachingBaselineSource(actionOnly,otherStrict,[]),actionOnly).some(gap=>gap.startsWith(firstPoint.point_id+' ')),
  'Repeating the shot in the effect field must fail before authoring');
 const referenceDoc=structuredClone(other);
 const referenceBytes='frozen comparison fixture';
 const reference={id:'approved-example',name:'approved-example.mp4',kind:'video' as const,src:'/media/uploads/approved-example.mp4',
  sourceContentHash:createHash('sha256').update(referenceBytes).digest('hex'),durationInFrames:300,width:720,height:1280,
  props:{clipmentorReferenceOnly:true}};
 referenceDoc.assets.push(reference);
 const referencesTask=await taskFor('teaching-exemplar-bound-reference',referenceDoc,0,'exemplar-v1');
 const {uploadDir}=await import('../media-dir');
 const referenceFile=join(uploadDir(),reference.name);
 await mkdir(uploadDir(),{recursive:true});
 await writeFile(referenceFile,referenceBytes);
 const criteria={id:'look-at-the-gesture',sectionId:otherBreakdown.units[0].unit_id,layout:'native_composition',pictureStage:'explanation',
  quote:'先展示买家能直接观察的结果',question:'讲解是否让人看清动作和结果的关系？',reference:{assetId:reference.id,seconds:2,fileName:reference.name}};
 await registerHandoff({projectId:referencesTask.projectId,expectedProjectRevision:referencesTask.projectRevision,previousDigest:null,
  brief:{version:1,briefId:'teaching-reference',revision:1,mode:'autonomous',phase:'planning',planner:'builtin_agent',executor:'builtin_agent',
   projectId:referencesTask.projectId,timelineId:referenceDoc.activeTimelineId,objective:'Exercise current teaching references',
   doneCriteria:[criteria],blueprint:null,budget:{maxModelTurns:6,maxToolCalls:20,maxElapsedMs:120_000,paidToolCalls:{}}}});
 const priorReferencePolicy=(await readHandoffPolicy(referencesTask.projectId))!;
 const reboundReferencePolicy=structuredClone(priorReferencePolicy);
 reboundReferencePolicy.assetBindings.find(asset=>asset.id===reference.id)!.sourceContentHash='e'.repeat(64);
 assert.notEqual(panelBlueprintRequirementsDigest(priorReferencePolicy),panelBlueprintRequirementsDigest(reboundReferencePolicy),
  'rebinding the same reference ID must invalidate the old board requirement digest');
 const author=await productionAuthorTaskData(referencesTask,referenceDoc);
 const analysisAuthor=await productionAuthorTaskData({...referencesTask,stage:'analysis'},referenceDoc);
 for(const taskData of [author,analysisAuthor])assert.match(taskData.teachingExemplars??'',/为何本片不宜套用范例做法/);
 assert.match(analysisAuthor.teachingSelection??'',/先按证据盘点完整原片.*根据选中的单元概括/);
 assert.match(author.teachingSelection??'',/先估保留这些信息所需的最短完整时段/);
 assert.match(analysisAuthor.teachingSelection??'',/比较最强的另一个讲法/);
 assert.match(author.teachingSelection??'',/最短完整时段，再找逐句窗口/);
 assert.deepEqual(author.teachingReferences?.references,[{id:criteria.id,sectionId:criteria.sectionId,pictureStage:criteria.pictureStage,
  quote:criteria.quote,question:criteria.question,reference:{...criteria.reference,sha256:reference.sourceContentHash}}]);
 await assert.rejects(()=>productionAuthorTaskData({...referencesTask,input:{...referencesTask.input,openingComparison:fixed}},referenceDoc),
  /source_performance_declaration_required/,'numeric legacy opening cannot silently identify another project');
 assert(!author.doneCriteria?.includes('把原话、画面证据、达人能学什么和讲解怎么承载都做实'),'product-specific user quote must not drift to another project');
 const changedReference=structuredClone(referenceDoc);
 changedReference.assets.at(-1)!.props={};
 await assert.rejects(()=>productionAuthorTaskData(referencesTask,changedReference),/handoff_teaching_reference_unbound/);
 await writeFile(referenceFile,'different reference bytes');
 calls=[];await advanceProductionTask(referencesTask,productionStageWorker);
 assert.match(referencesTask.error??'',/handoff_visual_reference_changed/);
 assert.deepEqual(calls,[],'a stale teaching reference is rejected before a baseline or author request');
 assert.equal(referencesTask.attempts.model,0);
 calls=[];await advanceProductionTask(otherStrict,productionStageWorker);
 assert.deepEqual(calls,['baseline','author'],'another product passes the new review contract before reaching the drafting call');
 assert.equal(otherStrict.attempts.review,0);
 console.log('PASS Barely There cold project runs the strict baseline and reaches draft with a local provider');

 const resumed=await taskFor('teaching-exemplar-approved-output',other,0,'exemplar-v1');
 resumed.input.panelDelivery!.audience='existing_partner';
 // Opening a downstream repair must inherit the exact common teaching basis
 // saved by the parent's approval, not trust its own current draft.
 const basisDigest=confirmedTeachingDigest(other);
 const approval:NonNullable<ProductionTask['blueprintApproval']>={sourceProjectId:otherStrict.projectId,sourceTaskId:otherStrict.taskId,sourceRevision:otherStrict.projectRevision!,
  digest:(await copyReviewSubject(other)).digest,requirementsDigest:'a'.repeat(64),confirmedAt:Date.now(),confirmedTeachingDigest:basisDigest};
 resumed.blueprintApproval=approval;
 const missingScope={...resumed,stage:'copy_review' as const};
 await assert.rejects(productionStageWorker(missingScope,{signal:new AbortController().signal,
  async effect(){throw Error('provider called');}}),/production_confirmed_groups_missing/);

 const mutated=structuredClone(other);
 mutated.clipMentorAnalysis!.source_breakdown!.points[0].teaching_question='某次返修把共同教学问题改成了另外一件事？';
 await setStoredEntry('project:'+resumed.projectId,mutated);
 resumed.projectRevision=revisionOf(mutated);
 calls=[];
 await assert.rejects(productionStageWorker(resumed,{signal:new AbortController().signal,async effect(){throw Error('provider called');}}),
  /production_confirmed_teaching_baseline_changed/);
 const changedEvidence=structuredClone(other);
 const evidenceId=changedEvidence.clipMentorAnalysis!.source_breakdown!.points[0].teaching_basis!.evidence_ids[0];
 const sourceEvidence=changedEvidence.clipMentorAnalysis!.evidence.find(e=>e.evidence_id===evidenceId)!;
 changedEvidence.clipMentorAnalysis!.evidence.push({...sourceEvidence,evidence_id:'unrelated-supplement'});
 assert.equal(confirmedTeachingDigest(changedEvidence),basisDigest);
 sourceEvidence.text+=' The same evidence ID now has different facts.';
 assert.notEqual(confirmedTeachingDigest(changedEvidence),basisDigest);
 const withSupport=structuredClone(other);
 const supported=withSupport.clipMentorAnalysis!.evidence.find(e=>e.evidence_id===evidenceId)!;
 const frameEvidence=withSupport.clipMentorAnalysis!.evidence.find(e=>e.kind==='source_frame')!;
 const support={...frameEvidence,evidence_id:'supporting-source-position',supporting_evidence_ids:[]};
 withSupport.clipMentorAnalysis!.evidence.push(support);
 supported.supporting_evidence_ids.push(support.evidence_id);
 const supportedApproval=confirmedTeachingDigest(withSupport);
 support.text+=' changed behind the same ID';
 assert.notEqual(confirmedTeachingDigest(withSupport),supportedApproval,'a selected observation cannot approve different supporting evidence behind the same ID');
 approval.confirmedTeachingDigest=supportedApproval;
 await setStoredEntry('project:'+resumed.projectId,withSupport);
 resumed.projectRevision=(await loadOfflineStoredProject(resumed.projectId))!.revision;
 await assert.rejects(productionStageWorker(resumed,{signal:new AbortController().signal,async effect(){throw Error('provider called');}}),
  /production_confirmed_teaching_baseline_changed/);
 // An existing policy-v1 continuation may predate the persisted digest. Its
 // original approved project revision is enough to recover, without a provider request.
 delete approval.confirmedTeachingDigest;
 await setStoredEntry('project:'+resumed.projectId,other);
 resumed.projectRevision=revisionOf(other);
 await assert.rejects(productionStageWorker(resumed,{signal:new AbortController().signal,async effect(){throw Error('fixture author boundary');}}),
  /fixture author boundary/);
 approval.sourceRevision='stale-parent-revision';
 await assert.rejects(productionStageWorker(resumed,{signal:new AbortController().signal,async effect(){throw Error('provider called');}}),
  /production_confirmed_teaching_baseline_changed/);
 assert.deepEqual(calls,[]);
 console.log('PASS downstream output repairs preserve the shared approved teaching baseline');
 const cardLabels=['BT-02 · Barely There','GM-04 · Green Makes','TS-05 · TeaShell','NM-04 · NIUMO'];
 for(const stage of ['analysis','blueprint']){
  const prompt=authorPrompts.get(stage);
  assert(prompt,`missing real ${stage} author request`);
  assert(prompt.includes(teachingPurpose.audience)&&prompt.includes(teachingPurpose.review_question),`${stage} must receive the shared purpose`);
  for(const boundary of teachingPurpose.boundaries)assert(prompt.includes(boundary));
  for(const label of cardLabels)assert(prompt.includes(label),`${stage} author missing ${label}`);
  if(stage==='blueprint'){
   const system=JSON.parse(prompt).find((message:{role:string})=>message.role==='system')?.content;
   for (const file of ['SKILL.md','references/planning.md','references/reproduction-lessons.md']) {
    const body=await readFile(new URL('../../src/agent/skills/clipmentor/'+file,import.meta.url),'utf8');
    assert(system?.includes(body.trim()),'legacy writer must receive the current shipped '+file);
   }
   assert(!system.includes('Use short evidence IDs.'),'the writer must not be instructed to invent shorthand IDs');
   assert.match(prompt,/planning\.md 的 Before drafting the narration/);
   assert.match(prompt,/只读实际马来语.*拍摄选择.*观众当场得到的具体信息或想弄清的问题/);
   assert(prompt.includes('What does that choice immediately let the viewer notice, understand or want to find out?'),
    'the live author request includes the fact-card drafting method');
  }
 }
 assert(independentPrompts.length>0,'the fake service must receive a real independent review request');
 for(const prompt of independentPrompts){
  if(!prompt.includes('旧版审核只问讲解是否清晰。'))
   assert(prompt.includes(teachingPurpose.review_question),'independent baseline and narration requests must receive the shared purpose');
  for(const boundary of teachingPurpose.boundaries)assert(prompt.includes(boundary));
  assert(!prompt.includes('人工拆解单元：同一主题怎样讲得具体'));
  assert(!prompt.includes('What does that choice immediately let the viewer notice, understand or want to find out?'),
   'independent review reads the candidate without the author’s drafting instructions');
  for(const label of cardLabels)assert(!prompt.includes(label));
  for(const sample of humanTeachingCalibration){
   for(const answer of [sample.useful,sample.actionOnly,sample.overclaim])assert(!prompt.includes(answer));
  }
 }
 console.log('PASS production authors receive the four cards while independent baseline review receives no exemplar answers');
}finally{
 globalThis.fetch=realFetch;
 host.closeAllConnections();await new Promise<void>(resolve=>host.close(()=>resolve()));
 if(prior===undefined)delete process.env.OPENCHATCUT_DATA_DIR;else process.env.OPENCHATCUT_DATA_DIR=prior;
 await rm(path,{recursive:true});
}
