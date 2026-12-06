import type {ProductionTask} from './production-types';
import {isExternalReadTool} from '../../src/agent/external-tool-policy';
import type {openHeadlessEditor} from './headless-editor';
import type {analogyEvidenceWriteFailure} from './production-teaching-baseline';
import {prepareSourceBreakdownWrite,isSourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {currentPicturePhases,picturePhaseIssueCode} from '../../src/clipmentor/blueprint-picture-notices';
import {pictureRepairWriteError} from './production-capacity-repair';
import {readApprovedOutputSource} from './production-approved-source';
import {assertCreatorDocumentEdit,currentCreatorDocument} from './creator-storyboard-document';
import {panelPartnerPicture,panelStoryboardAsset,panelEndingEvidence} from './production-panel-delivery';
import {productionBoardPhaseIssues,retainedBlueprintAfterRejectedCopy} from './production-readiness';
import {teachingSelectionGaps} from '../../src/clipmentor/teaching-selection';
import {teachingReplayRisks} from '../../src/clipmentor/blueprint-lint';
import type {ProjectDoc} from '../../src/editor/types';
import {inheritedEndingWords} from './production-ending-copy';
import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import {digestValue} from '../agent-runs/store-values';
import {teachingCaptionLines} from './production-teaching-edits';
import {randomUUID} from 'node:crypto';

const editForbiddenTools=new Set(['revise_clipmentor_analysis','submit_voice','observe_clipmentor_source','observe_clipmentor_source_video']);

export function productionStageToolAllowed(stage:ProductionTask['stage'],name:string,restructure=false){
 if(restructure&&stage==='blueprint')
  return ['load_skill','read_clipmentor_analysis','read_clipmentor_references','read_clipmentor_source_video',
   'revise_clipmentor_analysis','view_asset_frames'].includes(name);
 if(stage==='edit')return !editForbiddenTools.has(name);
 if(name==='load_skill'||isExternalReadTool(name)||name==='revise_clipmentor_analysis')return true;
 if(stage==='audio')return name==='submit_voice';
 if(stage==='blueprint'&&name==='save_clipmentor_source_frame')return true;
 if(stage==='blueprint'&&name==='edit_asset')return true;
 return (stage==='analysis'||stage==='blueprint')&&['observe_clipmentor_source','observe_clipmentor_source_video'].includes(name);
}

export function productionAuthorToolExecutor({
 task,editor,panelDraft,panelScope,pictureOnlyRepair,sourceObservationAllowed,source,hasQualifiedTeaching,
 executeWithRecovery,requestObservation,preparePanelAssets,checkAnalysisEvidence,
}:{
 task:ProductionTask;
 editor:Awaited<ReturnType<typeof openHeadlessEditor>>;
 panelDraft:boolean;
 panelScope:ProductionTask['input']['panelDelivery'];
 pictureOnlyRepair:boolean;
 sourceObservationAllowed:boolean;
 source:{fps:number;duration_seconds:number};
 hasQualifiedTeaching:()=>boolean;
 executeWithRecovery:(name:string,args:Record<string,unknown>,id:string)=>Promise<unknown>;
 requestObservation:(args:Record<string,unknown>,id:string)=>Promise<unknown>;
 preparePanelAssets:()=>Promise<{issue?:string}>;
 checkAnalysisEvidence?:(record:unknown)=>ReturnType<typeof analogyEvidenceWriteFailure>;
}){
 return async(name:string,args:Record<string,unknown>,id:string)=>{
  if(panelDraft&&task.stage==='analysis'&&name==='revise_clipmentor_analysis'
   &&['set_copy_candidate','select_copy_lines','set_picture_plan'].includes(String(args.action)))
   return {error:'teaching_baseline_analysis_cannot_write_copy',next_step:'先登记教学选点，不写稿。'};
  if(panelDraft&&['analysis','blueprint'].includes(task.stage)
   &&name==='revise_clipmentor_analysis'&&args.action==='set_source_breakdown'
   &&args.record&&typeof args.record==='object'&&!Array.isArray(args.record)){
   // This panel task is frozen to the complete original. Selected teaching
   // playback still belongs to the author and may use narrow source windows.
   const submitted=args.record as Record<string,unknown>;
   const scope=submitted.review_scope as {kind?:string}|undefined;
   if(scope!==undefined&&scope?.kind!=='full_source')
    return {error:'source_review_scope_must_cover_complete_panel_source'};
   const previous=editor.getDoc().clipMentorAnalysis?.source_breakdown?.review_scope;
   const frozenScope=previous?.kind==='full_source'?previous:{kind:'full_source',instruction:task.input.brief};
   const record={...submitted,review_scope:frozenScope};
   const reference=task.stage==='analysis'?task.input.panelDelivery?.creatorReference:undefined;
   let registeredUnits;
   const compatible=reference&&task.input.blueprintGeneration?.revisitPolicy==='picture-phases-v1'
    ?prepareSourceBreakdownWrite(record,true).record:record;
   if(reference&&isSourceBreakdown(compatible)){
    // Earlier author payloads placed a selected decision on the containing row.
    // Reuse its registered ID without inferring a selection from free text.
    registeredUnits=[...compatible.units];
    for(const [index,unit] of compatible.units.entries()){
     const selection=unit.teaching_selection;
     if(!selection?.creator_quality||!('confirmed_decision_id' in selection))continue;
     const {confirmed_decision_id:decision,...rest}=selection;
     const quality=selection.creator_quality;
     const registered=reference.groups.find(group=>group.id===decision);
     if(!registered||quality.confirmed_decision_id!==undefined&&quality.confirmed_decision_id!==registered.id)
      return {error:'creator_confirmed_decision_binding_invalid',unit_id:unit.unit_id,
       next_step:'在 teaching_selection.creator_quality.confirmed_decision_id 选择本组已登记的决定。'};
     registeredUnits[index]={...unit,teaching_selection:{...rest,creator_quality:{...quality,confirmed_decision_id:registered.id}}};
    }
   }
   const toSave=registeredUnits?{...record,units:registeredUnits}:record;
   const failure=checkAnalysisEvidence?.(toSave);
   if(failure)return failure;
   args={...args,record:toSave};
  }
  if(task.input.panelDelivery&&task.stage==='blueprint'&&name==='revise_clipmentor_analysis'
   &&['set_copy_candidate','select_copy_lines','set_picture_plan'].includes(String(args.action))){
   if(panelDraft&&!hasQualifiedTeaching())
    return {error:'teaching_baseline_changed_before_copy',next_step:'先结束此轮并保留基线；宿主会重新核验后接续写稿。'};
   const plan=(args.record as {plan?:Record<string,unknown>}|undefined)?.plan;
   const phaseIssues=plan&&typeof plan==='object'
    ?currentPicturePhases(plan,undefined,args.id,source.fps,source.duration_seconds).issues:[];
   if(phaseIssues.length)
    return {error:picturePhaseIssueCode[phaseIssues[0].kind],unit_id:args.id,
     findings:phaseIssues.map(issue=>({code:picturePhaseIssueCode[issue.kind],path:issue.path})),
     next_step:'在 record.plan.phases 给出非空的原声与逐句讲解阶段。使用 mode、source_range_seconds、picture；讲解另加 line_id。保留同组现行稿件和已登记的原片回看。'};
  }
  if(pictureOnlyRepair&&name==='revise_clipmentor_analysis'){
   const groups=(task.repairContext!.activeRepair!.audio_picture_repair!).groups;
   const error=pictureRepairWriteError(editor.getDoc(),args,groups);
   if(error)return{error};
  }
  if(pictureOnlyRepair&&['observe_clipmentor_source','observe_clipmentor_source_video','submit_voice'].includes(name))return{error:'picture_repair_reuses_existing_evidence_and_audio'};
  const scope=task.repairContext?.activeRepair?.teaching_repair_scope;
  if(!productionStageToolAllowed(task.stage,name,!!(scope?.groupPlayback||scope?.mainArbitration))||(!sourceObservationAllowed&&name==='observe_clipmentor_source_video'))
   throw new Error(`production_execution_role_forbids:${name}`);
  if(task.stage==='blueprint'&&task.blueprintApproval&&name==='read_clipmentor_source_video'
   &&Object.keys(args).length===1&&typeof args.operationId==='string'){
   const inherited=await readApprovedOutputSource(task,editor.getDoc(),args.operationId);
   if(inherited)return inherited;
  }
  if(task.stage==='blueprint'&&name==='save_clipmentor_source_frame'&&args.assetId!==task.input.sourceAssetId)
   throw new Error('Source still must use the production task original video');
  if(task.stage==='analysis'&&name==='read_clipmentor_analysis'&&args.view==='storyboard'){
   return {status:'deferred_to_blueprint',next_read:{view:'source_breakdown'},production_approved:false};
  }
  if(task.stage==='blueprint'&&name==='edit_asset'){
   const rowWrite=Object.hasOwn(args,'storyboard_row');
   if(!rowWrite)assertCreatorDocumentEdit(editor.getDoc(),args);
   const result=await executeWithRecovery(name,args,id);
   if(result&&typeof result==='object'&&'error' in result)return result;
   if(rowWrite&&(result as {storyboardComplete?:boolean}|undefined)?.storyboardComplete!==true)return result;
   const prepared=await preparePanelAssets(),current=editor.getDoc();
   const partner=panelScope&&panelPartnerPicture(current,panelScope,await currentCreatorDocument(current));
   return {...(typeof result==='object'&&result?result:{result}),...(prepared.issue?{creatorStoryboard:{status:'needs_revision',reason:prepared.issue}}
    :{creatorStoryboardAssetId:panelStoryboardAsset(current)?.id,
     ...(partner?{partnerEndingPicture:partner,partnerEndingEvidenceId:panelEndingEvidence('existing_partner',[partner.asset_id,partner.layout.product.asset_id,partner.layout.storyboard.asset_id]).evidence_id}:{})})};
  }
  if(task.stage==='blueprint'&&task.input.panelDelivery&&name==='read_clipmentor_analysis'&&args.view==='storyboard'){
   const result=await executeWithRecovery(name,args,id);
   if(['storyboard_current_plan_unavailable','storyboard_snapshot_changed'].includes((result as {error?:string}|undefined)?.error??'')){
    const current=editor.getDoc();
    return {status:'pending',next_read:{view:'current_copy'},production_approved:false,
     missing_picture_phases:productionBoardPhaseIssues(current),
     partnerEndingPicture:panelPartnerPicture(current,task.input.panelDelivery,await currentCreatorDocument(current))??null,
     instruction:'此查看入口读的是完整教学审片板，尚有缺项时先保存各组画面与交付段。原片 Storyboard PDF 使用现有 edit_asset 登记并由宿主生成，不能用这个查看入口代替。'};
   }
   return result;
  }
  if(task.stage==='analysis'&&task.input.panelDelivery?.selectionPolicy==='v1'
   &&(name==='read_clipmentor_analysis'&&args.view==='source_breakdown'
    ||name==='revise_clipmentor_analysis'&&args.action==='set_source_breakdown')){
   const result=await executeWithRecovery(name,args,id);
   const analysis=editor.getDoc().clipMentorAnalysis;
   if(!analysis?.source_breakdown||!result||typeof result!=='object'||'error' in result)return result;
   return {...result,teaching_selection_gaps:teachingSelectionGaps(analysis.source_breakdown,source.duration_seconds,source.fps)};
  }
  if(task.stage==='blueprint'&&task.input.panelDelivery?.selectionPolicy==='v1'
   &&name==='read_clipmentor_analysis'&&args.view==='current_copy'){
   const result=await executeWithRecovery(name,args,id);
   if(!result||typeof result!=='object'||'error' in result)return result;
   const risks=teachingReplayRisks(editor.getDoc(),'picture_planning').filter(risk=>!args.unitId||risk.unit_id===args.unitId);
   return risks.length?{...result,teaching_replay_risks:risks}:result;
  }
  if(panelDraft&&task.stage==='blueprint'&&task.input.blueprintGeneration?.revisitPolicy==='picture-phases-v1'
   &&name==='revise_clipmentor_analysis'&&args.action==='set_copy_candidate'){
   const previous=editor.revision;
   const result=await executeWithRecovery(name,args,id);
   return editor.revision===previous?retainedBlueprintAfterRejectedCopy(editor.getDoc(),previous,result):result;
  }
  return name==='load_skill'?editor.loadSkillTool(args):name==='observe_clipmentor_source_video'?requestObservation(args,id):executeWithRecovery(name,args,id);
 };
}

/** Expand the compact author action before the ordinary editor validates its native tool arguments. */
export function prepareMissingPartnerEnding(doc:ProjectDoc,args:Record<string,unknown>,actor:Record<string,unknown>,
 panelScope:NonNullable<ProductionTask['input']['panelDelivery']>,voice:ProductionTask['input']['voice'],
 picture:ReturnType<typeof panelPartnerPicture>,words:ReturnType<typeof inheritedEndingWords>){
 const analysis=doc.clipMentorAnalysis!, unit=analysis.blueprint.at(-1)!;
 const invalid=(error:string)=>({args,failure:{error,code:'first_copy_delivery',location:'组 '+unit.unit_id}});
 if(args.action!=='set_picture_plan'||Object.keys(args).some(k=>!['action','narration_ms','meaning_zh'].includes(k)))return invalid('只提交已合作片尾的马来语邀请和中文大意。');
 if(deliverySectionsFromDoc(doc).some(s=>s.section_id==='existing_partner'))return invalid('已合作片尾已经保存，请结束本次写入。');
 if(!picture)return invalid('请先完成本片原片 Storyboard，再登记已合作片尾。');
 const evidence=panelEndingEvidence('existing_partner',[picture.asset_id,panelScope.productAssetId,picture.layout.storyboard.asset_id]);
 if(!analysis.evidence.some(entry=>digestValue(entry)===digestValue(evidence)))return invalid('本片的片尾图片尚未登记。');
 const line=words.existing_partner??(typeof args.narration_ms==='string'&&args.narration_ms.trim()
  &&typeof args.meaning_zh==='string'&&args.meaning_zh.trim()?{narration_ms:args.narration_ms,meaning_zh:args.meaning_zh,
   caption_lines:teachingCaptionLines(args.narration_ms),labels:[]}:undefined);
 if(!line||!voice)return invalid('请提交已合作片尾的马来语邀请和中文大意。');
 const review=(unit as unknown as {internal_review:Record<string,unknown>}).internal_review;
 const plan=review[String(review.current_picture_plan)] as {delivery_sections?:unknown[]};
 const section={section_id:'existing_partner',kind:'creator_invitation',line:{...line,line_id:'delivery-existing_partner'},
  evidence_ids:[evidence.evidence_id],picture:{...picture,description:'商品及本片原片分镜表'},voice:{provider:voice.provider,voiceId:voice.voiceId,speed:1}};
 return {args:{action:'set_picture_plan',id:unit.unit_id,expectedRevision:analysis.revision,actor,
  reason:'保留已存教学正文与画面，只补已合作片尾',record:{script_candidate_id:review.current_script_candidate,
   plan_id:'picture_plan_'+randomUUID(),line_guidance:unit.line_guidance,plan:{...plan,delivery_sections:[...plan.delivery_sections??[],section]}}}};
}
