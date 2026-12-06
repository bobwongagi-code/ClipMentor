import {assertEditorLocks} from './production-editor-groups';
import {pendingTeachingLine} from '../../src/clipmentor/teaching-line-binding';
import {spokenTeachingView} from './source-viewer-lesson';
import {hasCurrentTeachingSource,teachingSourceEvidence,teachingVisualWindows} from '../../src/clipmentor/teaching-source-evidence';
import {groupTeachingLayers,teachingLayerQuestions} from '../../src/clipmentor/teaching-layers';
import {applyEndingWords,inheritedEndingWords} from './production-ending-copy';
import {intactAsset} from './material-intake';
import {requiresTeachingLine,usesCreatorRubric,usesThreeTeachingLayers,usesBoundTeachingWindows,usesReplayEditing} from './production-generation';
import {creatorAuthorInstruction,creatorBlueprintFacts,creatorNarrationRelationships,creatorOpeningMetricsValid,creatorRegressionGaps,creatorRubricFindings,creatorReviewIssues,creatorSharedTeaching,creatorWorksheetGaps} from './production-creator-quality';
import {productionWorkDeadline} from './production-shared-clock';
import {recoveredAnalysisWrite,restoreTeachingAnalysis,sourceBreakdownFailures,teachingAnalysisAuthority} from './production-analysis-recovery';
import {prepareAuthorPictures} from './production-author-pictures';
import {firstCopyAuthor,materializeVisualOnlyCopy,firstCopyLesson,firstCopyFrameSchema,firstCopySchemaForModel} from './production-first-copy';
import {reusePairedToolFrames} from './author-frame-reuse';
import {prepareTeachingEdit,recordTeachingWriteFailure,resolveTeachingEdit,stopTeachingWrite,
 teachingCaptionLines,teachingEditMaterial,teachingEditSchema,teachingEditTargets,uneditedTeachingTargets} from './production-teaching-edits';
import {productionReferenceSelection,productionReferenceTool,productionReferenceKinds} from './production-references';
import {approvedSourcePictures,assertReferenceRepairTeaching,frozenTeachingTopics,retainedReferenceRepairTeaching,sourceClosingPolicy,sourceTeachingAdvice} from './production-source-policy';
import {compactProductionTaskHistory,findArchivedProductionGatewayDecision} from './production-task-history';
import {blueprintFindingKeys,blueprintFindings,pictureRepairFindings,productionAuthorDecision,repairableBlueprintIssue} from './production-decisions';
import {usesGroupReviewDisposition} from './blueprint-review-board-disposition';
import {openingUnderlayShortfall,pictureRepairWriteError} from './production-capacity-repair';
import {teachingReplayRisks} from '../../src/clipmentor/blueprint-lint';
import {stageCuePalette} from '../../src/clipmentor/blueprint-picture-notices';
import {comparisonSelectionReview,firstGlanceWritingUnits,primarySpokenPoints,spokenRegistrationGaps,teachingSelectionGaps} from '../../src/clipmentor/teaching-selection';
import {BlueprintReviewSourceError,blueprintSourceSample,blueprintReviewPictures,planReviewBoards,requiredReviewViewIssues} from './blueprint-review-board';
import {frozenParameterEdits} from '../../src/clipmentor/execution-parameters';
import {productionTeachingPresentation} from './production-teaching-presentation';
import {assertLocalFeedbackPreservation,feedbackProjectDigest,captureBlueprintFeedbackSummary} from './production-feedback';
import {guardBlueprintOpinionWrite} from './production-blueprint-opinions';
import {assertTeachingRepairProgress,assertTeachingRepairScope,copyTeachingRepairScope,createTeachingRepairScope,currentGroupMaterial,lockPlaybackDuringSelection,mainTeachingArbitrationScope,mainTeachingGroup,groupPlaybackRepairScope,rebindMainTeachingScope,mergeTeachingRepairBreakdown,pendingSelectionRepair,repairReflectionInput,restoreBlueprintRepair,reviewFindingReason,selectionRepairSchema,selectionTeachingRepairScope,teachingSelectionReviewScope,teachingRepairScopeNeedsUpgrade,unlocatedTeachingRepair,unreviewedTeachingDependencies,upgradeTeachingRepairScope,writableTeachingUnits,type TeachingRepairFinding,type TeachingRepairScope} from './production-teaching-repair-scope';
import {confirmedCopyReviewScopeConflict,currentExecutionPreparation,currentReviewRepair,needsVisualReviewCompletion} from './execution-view';
import {createHash,randomUUID} from 'node:crypto';
import {digestValue} from '../agent-runs/store-values';
import teachingPurpose from '../../src/agent/skills/clipmentor/references/teaching-purpose.json';
import {analogyEvidenceWriteFailure,approvedTeachingSelection,blueprintTeachingSelection,boundNarrationCriterion,checkTeachingBaseline,confirmedTeachingDigest,creatorPictureReview,interruptedClosingPlanUnit,newlyChangedTeaching,qualifiedTeachingDigest,retireTeachingDrafts,staleRebuiltTeaching,teachingBaselineSource,teachingDraftPointersDigest,
 waitingOnTeachingPicture,locatedBalanceFinding,confirmedTeachingIssue,teachingPointGaps,teachingRebuild,unchangedRejectedTeaching,unchangedWholeFilmTeaching,wholeFilmIssue,type BaselineReview,type TeachingRebuild} from './production-teaching-baseline';
import {migrateProjectDoc} from '../../src/persist/projectStore';
import {revisionOf} from '../../src/agent/external-edit-session';
import {createRun,flushRunPersistence} from '../agent-runs/store';
import {executeRun} from '../agent-runs/executor';
import {canonicalServerRunToolCatalog} from '../agent-runs/tool-policy';
import {type SourceVideoReceipt,type SourceVideoTask,type SourceVideoRequest} from '../../shared/clipmentor-source-video';
import {loadAgentArtifact,storeAgentArtifact} from '../../src/persist/agentRuntimeStore';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';
import {checkCopyProduction,copyTeachingPacketFromDoc,copyReviewSubject} from '../../src/clipmentor/production-gate';
import {reviewMessages} from '../../shared/clipmentor-review-feedback';
import {handoffDigest,openingComparisonCriterion,visualDoneCriteria} from '../../shared/clipmentor-handoff';
import {confirmedOpeningResultsMatch,deliveryPictureBindings,newContactNarrationPurpose} from '../../src/clipmentor/delivery-sections';
import {deliverySectionsFromDoc,openingMaxLineCharacters,openingPerformanceHeadlines} from '../../src/clipmentor/delivery-bindings';
import {currentPicturePhases,picturePhaseIssueCode,picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {copyPreparationReady,checkSourceBreakdown,isSourceBreakdown,prepareSourceBreakdownWrite,visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';
import {completedSourceEvidenceOperations,importProductionSourceEvidence,productionEvidenceInspection,writingSourceSegments,productionSourceObservationAllowed,productionReviewObservation,verifiedUnavailableSourceObservation} from './production-source-evidence';
import {invalidateChangedReviews,isClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {isExternalReadTool,isExternalServerDirectTool} from '../../src/agent/external-tool-policy';
import {resolveUploadFile} from '../media-dir';
import {sha256File} from '../../shared/node-content-hash';
import {setTimeout as sleep} from 'node:timers/promises';
import {readSourceVideoReceipt,recoverSourceVideoReceipt,sourceVideoDependencies} from './source-video';
import {productionLocalSpeech,registerProductionLocalSpeech} from './production-local-speech';
import {recoverProductionGateway,type GatewayRecoveryDecision} from './production-recovery';
import {blockingAuthorBlueprintChecks,checkProductionAuthorBlueprint} from './production-author-self-check';
import {preparePanelStoryboardForAuthor,panelDeliveryIssues,panelStoryboardAsset,panelSalesEvidence,panelEndingEvidence,preparePanelPartnerCard,panelPartnerPicture,partnerStoryboardRequired,panelPartnerCardIssue} from './production-panel-delivery';
import {creatorStoryboard} from './creator-storyboard';
import {assertCreatorDocumentEdit,currentCreatorDocument} from './creator-storyboard-document';
import {storyboardRowFrameInstruction,storyboardRowInputFailure,storyboardRowMenu,storyboardRowSchema} from './production-storyboard-rows';
import {createProductionPreparation,productionBoardPhaseIssues,verifyProductionNarrationFiles,prepareProductionBlueprint,retainedBlueprintAfterRejectedCopy,productionBlueprintReadiness,productionExecutionReport} from './production-readiness';
import {openHeadlessEditor,type RenderSnapshotBinding} from './headless-editor';
import {loadOfflineProjectVersion,loadOfflineStoredProject} from '../external-agent/offline-project-store';
import type {ProjectDoc} from '../../src/editor/types';
import {productionPreviewFacts,previewFactsDigest,assertPreviewExportBinding,productionPreviewReviewInput} from './production-preview-facts';
import {previewBlueprintAlignmentDigest,previewReviewRepairBlock} from './preview-review';
import {previewRetryReadback,unavailablePreviewReceiptReason} from './production-preview-retry';
import {localSharedEndingRepair,sharedPreviewReviewPause} from './production-shared-review';
import {productionDeliverables} from './production-deliverables';
import {collectSavedPreviewVisualEvidence} from './preview-visual-evidence';
import {productionOpeningComparison,productionReviewRequirements,productionTeachingBrief,assertConfirmedReviewGroups} from './production-task';
import {assertSharedProduction,priorAuthorCheckForOpeningAdjustment,publishedProductionParent,selectProductionAudience} from './production-continuation';
import {confirmedOutputCopyLocks,productionBlueprintDifferences} from './production-blueprint-opinions';
import {readApprovedOutputSource} from './production-approved-source';
import {assertVisualCriteriaPlan,visualCriteriaPlanReceiptMatches,boundVisualCriteria,visualCriteriaPlanApproved,teachingReferenceInputs} from './visual-done-criteria';
import {assertProductionCanvas,verifyProductionOutput} from './production-format';
export {productionPreviewFacts} from './production-preview-facts';
export {reconcileBlockedBlueprint} from './production-blueprint-recovery';
export {productionBoardPhaseIssues} from './production-readiness';

/** Use the existing artifact contract, including its 20-character ID bound. */
export function productionGatewayDecisionArtifact(task:ProductionTask,revision:string,kind:'review'|'preview_review'|'observation',
 decision:GatewayRecoveryDecision,remaining:number){
 const body=JSON.stringify({type:'clipmentor-gateway-recovery/v1',taskId:task.taskId,stage:task.stage,
  revision,decision,remaining,hardLimit:task.input.budget[kind]??0});
 const sha=createHash('sha256').update(body).digest('hex');
 return {version:1 as const,artifactId:'g_'+sha.slice(0,18),projectId:task.projectId,runId:task.taskId,
  kind:'checkpoint-source' as const,toolName:'clipmentor-gateway-recovery',body,bodySha256:sha,
  originalBytes:Buffer.byteLength(body),originalChars:body.length,createdAt:Date.now(),redacted:false,binaryOmitted:false};
}
/** Re-reading a live or losslessly archived decision is not another write.
 * Diagnostics retain the existing quota; they cannot crowd out task checkpoints. */
export async function persistProductionGatewayDecision(record:ReturnType<typeof productionGatewayDecisionArtifact>,
 deps:{store:typeof storeAgentArtifact;load:typeof loadAgentArtifact;archived?:typeof findArchivedProductionGatewayDecision;compact?:typeof compactProductionTaskHistory}=
 {store:storeAgentArtifact,load:loadAgentArtifact,archived:findArchivedProductionGatewayDecision,compact:compactProductionTaskHistory}){
 let envelope;try{envelope=JSON.parse(record.body);}catch{throw Error('gateway_recovery_decision_not_saved');}
 if(envelope?.type!=='clipmentor-gateway-recovery/v1'||envelope.taskId!==record.runId)throw Error('gateway_recovery_decision_not_saved');
 const matches=(existing:Awaited<ReturnType<typeof loadAgentArtifact>>)=>!!existing&&existing.projectId===record.projectId&&existing.runId===record.runId&&existing.kind===record.kind
  &&existing.toolName===record.toolName&&existing.bodySha256===record.bodySha256&&existing.body===record.body
  &&existing.originalBytes===record.originalBytes&&existing.originalChars===record.originalChars
  &&existing.redacted===record.redacted&&existing.binaryOmitted===record.binaryOmitted;
 const existing=await deps.load(record.projectId,record.artifactId)??await deps.archived?.(record);
 if(existing){if(!matches(existing))throw Error('gateway_recovery_decision_not_saved');return;}
 if(deps.compact)for(let batch=0;batch<64&&await deps.compact(record.projectId,record.runId);batch++){ /* existing lossless low-water mark */ }
 if(await deps.store(record))return;
 const saved=await deps.load(record.projectId,record.artifactId)??await deps.archived?.(record);
 if(!matches(saved??null))throw Error('gateway_recovery_decision_not_saved');
}
import {recordProductionDecision,isPanelBlueprintDraft,panelBlueprintRequirementsDigest,pendingBlueprintRepairPublication,type BlueprintRepairPublication,type StageWorker,type StageContext,type StageResult,type ProductionTask} from './production-task';

const hostNames=new Set(['load_skill','edit_item','edit_asset','read_clipmentor_analysis','revise_clipmentor_analysis','observe_clipmentor_source',
 'observe_clipmentor_source_video','read_clipmentor_source_video','view_asset_frames','view_timeline_frames','save_clipmentor_source_frame','submit_voice']);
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
function shotSelectionCopy(task:ProductionTask){
 if(task.input.blueprintGeneration?.spokenReview==='three-layers-v5')return '角度或先后决定了看不看得懂时，要让人听得出来。定帧只说明当下可见的构图。';
 const perspective=task.input.blueprintGeneration?.spokenReview==='three-layers-v4'
  ?'选镜理由留在画面安排；口播直接指出回看时值得留意的细节。'
  :'用第三人称讲她选了什么镜头，买家借此看清什么。';
 return perspective+'多段示范要讲短镜头按什么选；结果只由定帧支持时讲保留这个角度的条件，动作过程要有连续画面支持。';
}
export function spokenWritingDirection(task:ProductionTask,pictureOnly:boolean,targets?:readonly {action:string}[]){
 const rule=task.input.blueprintGeneration?.spokenReview;
 if(task.stage!=='blueprint'||(rule!=='three-layers-v3'&&!usesReplayEditing(rule))||pictureOnly)return '';
 if(targets&&!targets.some(target=>target.action==='set_copy_candidate'))return '';
 if(rule==='three-layers-v5')return ' 对照本组教学问题和同一时刻的原片，一起选这句值得说的判断和能让人看懂它的画面。有 hook_curiosity 的组，让人听懂这个细节为什么紧接在这里、买家由此会对什么产生疑问。画面里的商品说法只按原片归属，限定放在容易听成事实的那一句。用法示范要讲清达人怎样让观众学会一个可跟做的动作。只有本组确实教选镜时，才把按什么挑写进口播。';
 if(rule==='three-layers-v4')return ' 跟一位达人一起看本组回放。先让画面交代动作，开口只点她可能漏看的参照、差别或归属。逐句试着拿掉：如果她仍会看向同一处、作同一个判断，就删去或用发现替换重复的半句，删后再听：她还知道为什么看这里吗？若本组选题包含买家的疑问，检查的用途要听得出，原片没有证实的结果仍留未知。若拿掉会认错对象、错过先后或误会是谁在说，保留必要的指路和顺序。选镜理由写进画面安排，马来语和中文大意都说观众此刻需要听的话。';
 return ' 达人正和你一起看这段回放。她自己看这段最容易错过什么？把那个发现直接用马来语说给她听。可以从疑问、反应或一个不起眼的细节说起，按这一组的素材选讲法。分镜表已经交代先拍什么、再拍什么；只把听懂这个发现所需的动作、顺序和选镜条件说出口。把本轮可改的讲解连起来读，若都像在念分镜，把多余的动作叙述换成这组真正值得回看的那一点。';
}
const blueprintWritingGoal=(task:ProductionTask)=>'成绩与学习过渡缺资料时明确记录原因，不静默删掉；按完整话意和动作决定看一组讲一组或其他组织，不固定四组。按 planning.md 的 Before drafting the narration 从本组事实与回看安排起稿。'+(task.input.blueprintGeneration?.spokenReview==='three-layers-v5'
 ?'口播陪达人看眼前的原片，指出什么值得看以及缘由。下一条怎么拍，由听的人用自己的话复述。本片的时码、切点和短标写进画面计划。'
 :'对有口播的主讲，只读实际马来语，达人就能听出原作者的拍摄选择，以及观众当场得到的具体信息或想弄清的问题。')+shotSelectionCopy(task)+'原消费者促单与达人阶段邀请分开。每组用既有unit表达原声与解释，必要条件、画面承担、回看进出和视觉继承明确。未配音仅填语义锚点，不编实测秒数；先检查最终审核投影。不得自签审核或剪辑。';
export function usesFirstCopyAuthor(task:ProductionTask,repairScope?:TeachingRepairScope,analysis?:ProjectDoc['clipMentorAnalysis']){
 if(!isPanelBlueprintDraft(task)||task.stage!=='blueprint'||task.input.blueprintGeneration?.revisitPolicy!=='picture-phases-v1'
  ||task.input.authorPicturePairing||task.feedbackUsed)return false;
 // A selection-only correction does not turn an unwritten group into a copy repair.
 if(repairScope?.mainArbitration||repairScope?.groupPlayback)return true;
 if(repairScope)return repairScope.stage==='blueprint'&&!repairScope.priorCopy&&repairScope.groups.every(group=>!group.draft);
 if(task.repairs===0)return true;
 // Correcting analysis before any group was written still leads to the first draft.
 if(!usesListenerBrief(task)||!task.repairContext?.teaching_baseline_issue||!analysis?.blueprint.length)return false;
 return analysis.blueprint.every(unit=>{
  const review=(unit as {internal_review?:Record<string,unknown>}).internal_review;
  return !review?.current_script_candidate&&!review?.current_picture_plan;
 });
}
export function firstCopySystemInstruction(task:ProductionTask){
 const rule=task.input.blueprintGeneration?.spokenReview;
 // Only previously admitted contracts use the legacy direction. Future editions start with listener copy.
 const legacy=rule===undefined||rule==='blind-v1'||rule==='three-layers-v1'||rule==='three-layers-v2'
  ||rule==='three-layers-v3'||rule==='three-layers-v4';
 const direction=legacy?'按 narrationBrief 本组的拍摄选择写口播。':'按本组回放写达人实际听到的话。你和一位有带货经验的同行看到这里，此刻你会提醒她什么，让她的粉丝看清自己关心的结果？把执行镜头的说明放进画面安排。';
 const spokenFocus=task.input.blueprintGeneration?.authorEvidence==='scoped-source-v1'
  ?'编辑选这段的理由留在画面计划。压短时分别问：拿掉这句，买家还知道怎么用或怎么判断吗？达人还知道怎样把它示范清楚吗？哪一问会丢，就把原片里起作用的参照、区别或先后贴着动作讲。两问用来取舍，不必各写一句。'
  :'口播讲本组选定的教学用途。用法示范讲达人怎样让自己的观众看懂产品怎么用，有一个动作能照着试。';
 const teaching=usesListenerBrief(task)
  ?'主讲口播回应本点的 teachingQuestion。登记了逐处示范时，各部位由我们的画面、短标和总览负责辨认。'+spokenFocus+'要求达人另拍、补拍或重录须有本句原片窗内的同动作依据。需要称呼买家时用 pembeli。question 是买家疑问，问题中的前提和结论都须有画面或原话支持。'
  :'';
 const storyboard=usesListenerBrief(task)&&task.input.blueprintGeneration?.claimReview
  ?'先用本组买家疑问读原声和备选窗，把口播与画面放在同一组里取舍。现窗不足以分清先后时，回看相邻的已登记窗口；只换镜头仍要教会同一个决定。证据改变了达人要学的决定时，说明原因，交回选题修订。'
  :'';
 const lineChoice=requiresTeachingLine(task.input)?'本组有多行承载主讲点时，选出真正讲教学决定的一行；唯一合格行由宿主绑定。':'';
 return direction+teaching+storyboard+lineChoice+'按 revise_clipmentor_analysis 当前工具说明逐组保存首稿。证据和画面从 firstCopyGroups 选择，片头铺底从第一组标为 opening_underlay 的窗口选择。本组只登记一个可用原声窗时，可只交讲解画面，宿主会在前面接上原声。有多个原声窗时，从 original_playback_choices 按登记顺序安排原声，讲解阶段选 explanation。顺接组在最后一段原声后可选 after_original_choices；交错播放或连续讲解时，查看上一窗可从 next_explanation_choices 选下一段讲解。画面要承担口播的判断时，先用 view_asset_frames 的 group 和 window_choice 看该窗实际入点。细节窗从主窗对应的 detail_choices 里选。口播和画面按实际播放顺序安排，交付段按所附交付要求登记。';
}
function usesListenerBrief(task:ProductionTask){
 return task.stage==='blueprint'&&task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
  &&task.input.blueprintGeneration.spokenReview==='three-layers-v5'&&!!task.input.panelDelivery?.firstGlanceWriting;
}
function authorStageGoal(task:ProductionTask){
 return task.stage==='blueprint'?goals.blueprint+blueprintWritingGoal(task):goals[task.stage as keyof typeof goals];
}
const firstCopyGoal=(task:ProductionTask)=>'回读现行选题与口播，沿用已核验的组和顺序。按当前首稿工具选择组、证据与画面窗，逐组保存口播和逐句画面。'+(usesListenerBrief(task)?'':blueprintWritingGoal(task));
const goals={
 analysis:'完整观察原片，理解商品购买理由及结构，登记证据、重点与蓝图基线。登记完整分析基线供下阶段连续视听；抽帧只证明可见画面。读取当前项目中的商品图和销量截图。不能听清的留未知。用 source_breakdown 回读登记。人审版由后续蓝图阶段处理。不得配音或剪辑。',
 blueprint:'先回读已保存的 source_breakdown 和 current_copy。逐个保留组用 revise_clipmentor_analysis 的 set_copy_candidate 一次登记马来语口播、同文字幕、中文与画面计划；首稿在 record 内写 source_candidate_id:null，已有稿用现行 ID。两种情况都给新的 script_candidate_ 和 picture_plan_ ID，不用 revise 手写指针。全部保留组登记后再用 observe_clipmentor_source_video 补核关键原声和动作，需要时局部修订。',
 audio:'只处理已审现行稿。先找同文、同音色现有音频；仅合成缺少的句子，保留实测声长及来源。按整组核承载，缺素材或需改稿时说明冲突，不赶读、慢放、循环或长定格凑时长。',
 edit:'按当前已审蓝图和真实音频执行。edit_item 的 adds 用于从真实素材创建尚不存在的实例；fixed_native_edits 只是已有实例的差异补丁，空数组不代表禁止创建。空时间线应按已审阶段顺序创建；输出帧位由实测音频长度及有效词级锚点落实，不能把无绝对摆放位置误判成没有音频锚点，不得把估算当实测。在已审源窗内按正式音轨排剪：短缺可在证据清楚处定格并突出所讲对象；长演示可选代表片段，保留判断所需的先后和连续动作。按触发短语切标注。若选段始终撑不起教学主张，指出具体句和缺失的证据。读取 current_copy 的 summary/candidate/picture_plan 必须带实际 unitId。按已审逐句 evidence_source_ranges 落回看，每个所讲重点都要用到自己的证据；context_source_ranges 只补充。短标跟随本组约定的原声、回看或讲解句。完成原生实例组装后回读；宿主根据真实音频实例、原声播放和已审逐句选材核对实际摆放，不要求执行者改写蓝图或补production_rows，不自行调用revise_clipmentor_analysis登记。原声实例保留正常声音，讲解回看视频静音；源片参照图用save_clipmentor_source_frame保留来源，不用无关素材。保留教学重点和必要拍法，让原片和讲解一眼可分，字幕清楚且不盖住正在讲的画面。源片对象、阶段与讲解意群对应。用实际合成帧自查，保存后停止，不自行导出。'
};

/** Author examples are loaded only while forming the teaching plan, never as
 * independent-review answers or repeated instructions for audio/edit stages. */
const exemplarReference='references/reproduction-lessons.md';

function referenceAuthorFields(referenceSelection:ReturnType<typeof productionReferenceSelection>|undefined,includeDeclaration:boolean){
 return referenceSelection?{
    assetChoices:referenceSelection.assetChoices(),
    ...(includeDeclaration?{readOnlyUploadFacts:referenceSelection.readOnlyUploadFacts()}:{}),
    referenceInstructions:'引用素材、证据、帧、观察和来源时，只选当前登记清单的数字 selection。用 read_clipmentor_references 按 kind 查询或翻页。填证据的 source_ids 时，查询 kind:"source" 并用 evidenceKind 选本条证据的类型。此规则覆盖技能示例中的字符串 ID。布局、拆解、逐句画面等嵌套字段也传编号，代码会写回完整 ID。visible_action 的 supporting_evidence_ids 和整份 Storyboard 的 source_frames 选择 frame，其他支持证据选 evidence。新证据省略 evidence_id，由工具登记；登记后再选择引用。收到 referenceRetry 时保留同一操作的其余参数，按候选补调一次。'}:{};
}

// Build the first writer's complete instructions and user material once, including the audience paragraph.
export async function productionFirstCopyRequest<T extends object>(task:ProductionTask,material:T,choices:ReturnType<typeof firstCopyAuthor>['choices'],
 load:(file:string)=>Promise<string>,selection:ReturnType<typeof productionReferenceSelection>|undefined,
 delivery:Awaited<ReturnType<typeof productionAuthorTaskData>>['deliveryRequirements'],sourceVisualGuidance='',legacyGuidance?:string){
 const guidance=legacyGuidance??(await load('references/planning.md')).match(/^## Malay narration and on-screen microcopy\s*\n([^\n]+)/m)?.[1]?.trim();
 if(!guidance)throw Error('first_copy_audience_guidance_missing');
 const visualOnlyGroups=choices.filter(group=>group.spokenRole==='visual_only');
 const input={...material,...referenceAuthorFields(selection,false),firstCopyGroups:choices.filter(group=>group.spokenRole!=='visual_only'),
   ...(visualOnlyGroups.length?{visualOnlyGroups}:{}),
   ...(delivery?{deliveryRequirements:{...delivery,
    instructions:'片头用同款成绩提问引出拍法。已有正式成绩图与证据时，成绩标题按确认项分行，图作前景、本片原片压暗铺底。无确认成绩时不报数字，用原片铺底和学习提问。新建联选已上传 CTA 原图和对应证据，整图等比显示。'+newContactNarrationPurpose+'已合作选本片的商品与 Storyboard 同屏图及对应证据，另附同一份 PDF。邀请收到产品后按自己的风格拍摄，保持海报和素材支持的事实边界。需要时先保存 Storyboard，再用交付段菜单登记。'}}:{})};
 const roleInstructions=choices.some(group=>group.spokenRole==='main')
   ?' 整片围绕标为 main 的选题。bridge 只用一句交代该处与主讲的承接。visualOnlyGroups 由宿主保存画面，供核对播放承接。'
   :'';
 const instructions=guidance+'\n'+firstCopySystemInstruction(task)+roleInstructions+sourceVisualGuidance+' 按已核选题完成本轮口播和画面，保存后回读各组现行稿。只使用可用工具，不自行换服务、送审或批准。'+spokenWritingDirection(task,false);
 return {input,instructions,message:{role:'user' as const,content:JSON.stringify(input)}};
}

export async function loadProductionAuthorGuidance(stage:ProductionTask['stage'],load:(file:string)=>Promise<string>,
 onRead?:(file:string,body:string)=>void,creatorQuality=false){
 if(!['analysis','blueprint','audio','edit'].includes(stage))throw new Error('author_guidance_stage_not_authoring');
 const files=['SKILL.md','references/planning.md'];
 if(!creatorQuality&&(stage==='analysis'||stage==='blueprint'))files.push(exemplarReference);
 return (await Promise.all(files.map(async file=>{
  const body=await load(file);
  if(typeof body!=='string'||!body.trim())throw new Error(`author_guidance_empty:${file}`);
  onRead?.(file,body);
  return body;
 }))).join('\n');
}
function creatorConfirmedDecisions(doc:ProjectDoc,task:ProductionTask){
 const topics=frozenTeachingTopics(doc,task);
 return topics&&'guidance' in topics?topics.guidance.flatMap(item=>item.confirmedDecisionId?[item.confirmedDecisionId]:[]):[];
}

function writingSelectionDigest(doc:ProjectDoc,creatorQuality:boolean){
 const selection=qualifiedTeachingDigest(doc);
 const baseline=doc.clipMentorAnalysis?.source_breakdown;
 return creatorQuality?digestValue({selection,film:baseline?.creator_quality,groups:baseline?.units.map(unit=>unit.teaching_selection?.creator_quality)}):selection;
}

/** A whole-film rejection can point entirely to how already-approved points were written. */
export function wholeFindingLocatedInCopy(review:BaselineReview){
 const whole=review.whole_film;
 if(whole?.status!=='fix'||whole.finding_kind!=='confirmed_gap'||!whole.baseline_criteria?.length
  ||whole.frozen_topic_checks?.main_scope==='fail'||whole.frozen_topic_checks?.closing_status==='fail')return false;
 const anchors=whole.baseline_criteria;
 if(review.confirmed_teaching_checks?.some(check=>check.status==='missing'&&!anchors.some(anchor=>anchor.decision_id===check.id)))return false;
 return anchors.every(anchor=>{
  const group=review.units.find(unit=>unit.unit_id===anchor.unit_id);
  const selected=group?.point_checks?.find(check=>check.point_id===anchor.point_id);
  const line=review.narration_checks?.find(check=>check.unit_id===anchor.unit_id&&check.point_id===anchor.point_id);
  if(group?.status!=='ok'||selected?.status!=='ok'||line?.status!=='fix'||!line.line_id||!line.baseline_criterion)return false;
  const fact=anchor.field==='claim_limit';
  if(fact!==(line.baseline_criterion.field==='claim_limit'))return false;
  return review.creator_checks?.groups.find(group=>group.unit_id===anchor.unit_id)?.checks.some(check=>
   check.question===(fact?'evidence_boundary':'teaching_readback')&&check.status==='fix'&&check.line_id===line.line_id);
 });
}

/** A pending selection stays on the original review. Only judged defects grant an edit. */
export function teachingSelectionWork(review:BaselineReview,current:boolean){
 const whole=wholeFilmIssue(review.whole_film),confirmed=confirmedTeachingIssue(review);
 if(confirmed&&!whole)throw Error('teaching_confirmed_scope_requires_maintenance:'+confirmed);
 const units=review.units.filter(group=>current
  ?group.status==='fix'&&(!group.point_checks?.some(point=>point.status==='unresolved')||group.point_checks.some(point=>point.status==='fix'))
  :group.status!=='ok');
 const pending=current&&review.whole_film?.status==='unresolved';
 const canEditWhole=!current||!pending&&!wholeFindingLocatedInCopy(review);
 return {units,whole:canEditWhole?whole:undefined,confirmed:canEditWhole?confirmed:undefined,
  pause:pending?reviewMessages.filmTeachingPending:
   current&&review.units.some(group=>group.status!=='ok'&&!units.includes(group))?reviewMessages.teachingEvidencePending:undefined};
}

type TeachingReviewReceipt=Pick<Awaited<ReturnType<typeof checkTeachingBaseline>>,'review'|'operationId'|'reviewFrames'>;
type ApprovedSelection=ReturnType<typeof approvedTeachingSelection>;

function narrationFinding(answer:NonNullable<BaselineReview['narration_checks']>[number]):TeachingRepairFinding{
 const field=answer.baseline_criterion?.field;
 return {unitId:answer.unit_id,reason:answer.reason,
  narrationKey:digestValue([answer.point_id,field,field==='claim_limit'?answer.line_id:undefined])};
}

export function routeMainTeachingReview(task:ProductionTask,doc:ProjectDoc,revision:string,requirements:string,
 selected:ApprovedSelection,checked:TeachingReviewReceipt,confirmedMain=false):
 {ownsWhole:boolean;result?:StageResult;alternative?:BaselineReview['whole_film']}|undefined{
 const bound=task.completed.blueprint?.artifact.teaching_main_point as {pointId:string;operationId:string}|undefined;
 const oldMain=bound?.pointId??selected?.review.whole_film?.main_point_id;
 const proposed=checked.review.whole_film_alternative??checked.review.whole_film;
 if(!oldMain||!proposed?.main_point_id||oldMain===proposed.main_point_id||proposed.status==='unresolved')return;
 if(proposed.finding_kind==='confirmed_gap'||proposed.status==='fix'&&proposed.frozen_topic_checks?.main_scope==='fail'
  ||proposed.frozen_topic_checks?.closing_status==='fail')return;
 const ownsWhole=proposed===checked.review.whole_film;
 if(!ownsWhole&&checked.review.whole_film&&checked.review.whole_film.status!=='ok')return {alternative:proposed,ownsWhole};
 const analysis=doc.clipMentorAnalysis!;
 const isMainUnit=(unit:NonNullable<NonNullable<ProjectDoc['clipMentorAnalysis']>['source_breakdown']>['units'][number])=>
  unit.coverage.some(entry=>entry.point_id===oldMain||entry.point_id===proposed.main_point_id);
 const registered=analysis.source_breakdown!.units;
 const locked=task.editorDecisions?.locks;
 if(confirmedMain||task.blueprintApproval||task.blueprintRequests?.direction?.adopted
  ||registered.some(unit=>locked?.[unit.unit_id]&&isMainUnit(unit)))return {alternative:proposed,ownsWhole};
 const units=registered.filter(unit=>!locked?.[unit.unit_id]&&(isMainUnit(unit)||unit.coverage.some(entry=>entry.treatment==='explain')));
 if(task.repairContext?.teaching_main_arbitration||task.input?.budget?.firstPassOnly||!selected||bound&&bound.operationId!==selected.operationId)
  return {result:{artifact:{revision,alternative_main_point:proposed},pause:reviewMessages.filmTeachingPending},ownsWhole,alternative:proposed};
 const scope=createTeachingRepairScope(doc,revision,requirements,'copy_review',checked.review,checked.operationId,
  checked.reviewFrames??[],units.map(unit=>({unitId:unit.unit_id,reason:proposed.reason})),undefined,false,false);
 const arbitration=mainTeachingArbitrationScope(selectionTeachingRepairScope(scope,{
  review:selected.review,operationId:selected.operationId}),doc);
 return {ownsWhole,result:{repair:'analysis',artifact:{revision,teaching_repair_scope:arbitration,
  teaching_main_arbitration:{revision,sourceHash:analysis.source.sourceContentHash,
   priorOperation:selected.operationId,reviewOperation:checked.operationId,oldPointId:oldMain,
   proposedPointId:proposed.main_point_id,reason:proposed.reason,evidenceId:proposed.evidence_id,quote:proposed.source_quote}}}};
}

function playbackReviewFindings(review:BaselineReview){
 return review.creator_checks?.groups.flatMap(group=>group.checks.flatMap(check=>
  check.question==='picture_support'&&check.status==='fix'&&check.picture_repair==='group_playback'
   ?[{unitId:group.unit_id,reason:check.answer}]:[]))??[];
}

export function routeGroupPlaybackReview(task:ProductionTask,doc:ProjectDoc,revision:string,requirements:string,
 selected:ApprovedSelection,checked:TeachingReviewReceipt,findings:TeachingRepairFinding[],confirmedMain=false):StageResult|undefined{
 const structural=playbackReviewFindings(checked.review).filter(owned=>findings.some(finding=>
  finding.unitId===owned.unitId&&finding.reason===owned.reason));
 if(!structural.length)return;
 const groups=structural.map(finding=>finding.unitId);
 const retainedMainPoint=selected?.review.whole_film?.main_point_id;
 const previous=task.repairContext?.teaching_playback_replan as string[]|undefined;
 if(!selected||!retainedMainPoint||checked.review.whole_film?.main_point_id!==retainedMainPoint
  ||confirmedMain||!isPanelBlueprintDraft(task)||task.blueprintRequests?.direction?.adopted
  ||task.input.blueprintGeneration?.revisitPolicy!=='picture-phases-v1'||task.input.authorPicturePairing||task.feedbackUsed
  ||task.input.budget.firstPassOnly)
  return {artifact:{revision},pause:reviewMessages.filmTeachingPending};
 const eligible=groups.filter(id=>!task.editorDecisions?.locks[id]&&!previous?.includes(id));
 if(!eligible.length)return {artifact:{revision},pause:reviewMessages.filmTeachingPending};
 const scope=createTeachingRepairScope(doc,revision,requirements,'copy_review',checked.review,checked.operationId,
  checked.reviewFrames??[],structural.filter(finding=>eligible.includes(finding.unitId)),undefined,false,false);
 return {repair:'analysis',artifact:{revision,teaching_playback_replan:[...(previous??[]),...scope.editable],
  teaching_repair_scope:groupPlaybackRepairScope(selectionTeachingRepairScope(scope,selected),doc,retainedMainPoint)}};
}

type RepairRouteKind='repair_selection'|'repair_copy'|'review_dependencies'|'replan_group'|'arbitrate_main';
type TeachingReviewRoute=
 |{kind:'pass';alternative?:BaselineReview['whole_film'];pendingPictures:string[];scope?:TeachingRepairScope}
 |{kind:'pause';result:StageResult&{pause:string}}
 |{kind:RepairRouteKind;result:StageResult&{repair:NonNullable<StageResult['repair']>}};

type TeachingRouteInput={
 task:ProductionTask;doc:ProjectDoc;revision:string;baselinePolicyDigest:string;checked:TeachingReviewReceipt&{digest:string};
 source:ReturnType<typeof teachingBaselineSource>;selected?:ApprovedSelection;confirmedMain:boolean;visualReview:boolean;
 creatorDecisions?:string[];picture?:ReturnType<typeof creatorPictureReview>;rebuild?:TeachingRebuild;
 reviewScope?:TeachingRepairScope;repairScope?:TeachingRepairScope;restructure:boolean;
 opinions?:NonNullable<ProductionTask['blueprintOpinions']>;
 requiredGallery?:{decisionId:string;unitIds:string[]};reselecting:boolean;
 priorNarration?:BaselineReview['narration_checks'];sameNarrationScope:boolean;
 narrationRepairArtifact:(findings:NonNullable<BaselineReview['narration_checks']>)=>Record<string,unknown>;
 selectionScope:(scope:TeachingRepairScope,sourceDoc:ProjectDoc)=>TeachingRepairScope;
 copyStructureReturn:(result:StageResult)=>StageResult;
};

/** The validated teaching verdict has one owner. No stage transition is performed here. */
export function teachingReviewRouting(input:TeachingRouteInput):TeachingReviewRoute{
 const {task,doc,revision,baselinePolicyDigest,checked,source,selected,confirmedMain,visualReview,creatorDecisions,picture,rebuild,
  reviewScope,repairScope,restructure,opinions,requiredGallery,reselecting,priorNarration,sameNarrationScope,narrationRepairArtifact,
  selectionScope,copyStructureReturn}=input;
 const worksheet=source.creatorWorksheet;
 const currentLayers=worksheet?.layerVersion==='three-layers-v2';
 const modernCopy=currentLayers&&task.stage==='copy_review';
 const unresolvedPictures=picture?.pending??[];
 const selection=teachingSelectionWork(checked.review,currentLayers);
 const initialWork=teachingRepairWork(checked.review,visualReview,unresolvedPictures,worksheet?.layerVersion??!!worksheet?.threeLayers,task.stage==='blueprint');
 const a=doc.clipMentorAnalysis!;
 const finish=(kind:'pause'|RepairRouteKind,result:StageResult):TeachingReviewRoute=>{
  const artifact={...result.artifact,teaching_baseline_digest:checked.digest,...(alternative?{alternative_main_point:alternative}:{})};
  if(result.pause)return {kind:'pause',result:{artifact,pause:result.pause}};
  if(kind==='pause'||!result.repair)throw Error('teaching_review_route_invalid');
  return {kind,result:{artifact,repair:result.repair}};
 };
 const main=modernCopy?routeMainTeachingReview(task,doc,revision,baselinePolicyDigest,selected,checked,confirmedMain):undefined;
 const alternative=main?.alternative;
 const deferredMain=main?.result??(alternative&&main?.ownsWhole
  ?{artifact:{revision,alternative_main_point:alternative},pause:reviewMessages.filmTeachingPending}:undefined);
 const currentFilm=checked.review.whole_film?.status==='ok'&&!main?.ownsWhole;
 if(main?.result?.repair)return finish('arbitrate_main',main.result);
 if(modernCopy&&checked.review.whole_film_alternative&&!checked.review.whole_film)
  return finish('pause',deferredMain??{artifact:{revision,alternative_main_point:checked.review.whole_film_alternative},
   pause:reviewMessages.filmTeachingPending});

 const structural=modernCopy?playbackReviewFindings(checked.review):[];
 const selectionWork={...selection,whole:main?.ownsWhole?undefined:selection.whole,
  units:selection.units.flatMap(unit=>{
   if(!unit.point_checks?.some(point=>point.repair_owner==='group_playback')
    ||!structural.some(finding=>finding.unitId===unit.unit_id))return [unit];
   const point_checks=unit.point_checks.filter(point=>point.repair_owner!=='group_playback');
   const first=point_checks.find(point=>point.status==='fix');
   return first?[{...unit,point_checks,reason:`${first.point_id} ${first.connection}`}]:[];
  })};
 const playback=structural.length&&!selectionWork.whole&&!selectionWork.confirmed
  ?(visualReview&&!picture?.unlocatedFixes.length
   ?routeGroupPlaybackReview(task,doc,revision,baselinePolicyDigest,selected,checked,structural,confirmedMain):undefined)
   ??{artifact:{revision},pause:reviewMessages.teachingEvidencePending}:undefined;
 const work={...initialWork,issues:initialWork.issues.filter(issue=>
  !structural.some(finding=>issue.key===finding.unitId+':picture_support')&&
  !(main?.ownsWhole&&issue.key==='film:balance'&&reviewFindingReason(issue.reason)===reviewFindingReason(checked.review.whole_film!.reason)))};
 if(playback?.repair)return finish('replan_group',playback);
 const deferred=(!currentFilm||main?.result?deferredMain:undefined)??playback;
 const scopedRepair=(kind:RepairRouteKind,result:StageResult,findings:TeachingRepairFinding[],reviewOnly=false):TeachingReviewRoute=>{
  const artifact=result.artifact;
  if(task.input.blueprintGeneration?.visualReview!=='candidate-frames-v1'||result.pause)return finish(kind,result);
  if(task.stage==='blueprint'&&restructure)
   return finish('pause',{artifact,pause:reviewMessages.filmTeachingPending});
  try{
   if(source.creatorWorksheet&&!checked.review.creator_checks)throw Error(unlocatedTeachingRepair);
   const report=reviewOnly&&reviewScope?{...checked.review,affected_unit_ids:unreviewedTeachingDependencies(reviewScope,revision,checked.review.affected_unit_ids)}:checked.review;
   const scope=createTeachingRepairScope(doc,revision,baselinePolicyDigest,
    task.stage==='copy_review'?'copy_review':'blueprint',report,checked.operationId,checked.reviewFrames??[],findings,reviewOnly?reviewScope:repairScope,reviewOnly,
    !currentLayers||result.repair==='analysis'&&!!selectionWork.whole);
   if(opinions&&scope.editable.some(id=>!opinions.opinions.some(opinion=>opinion.edits&&opinion.unitId===id)))
    throw Error(unlocatedTeachingRepair);
   return finish(kind,{...result,artifact:{...artifact,teaching_repair_scope:result.repair==='analysis'
    ?lockPlaybackDuringSelection(selectionScope(scope,doc),doc):scope}});
  }catch(error){
   const ending=checked.review.creator_checks?.film.find(check=>check.question==='ending_speech'&&check.status!=='ok');
   if(ending&&error instanceof Error&&error.message===unlocatedTeachingRepair)
    return finish('pause',{artifact,pause:reviewMessages.endingSpeechPending});
   return finish('pause',{artifact,pause:error instanceof Error?error.message:unlocatedTeachingRepair});
  }
 };
 const topicIssues=[selectionWork.whole,selectionWork.confirmed].filter(issue=>!!issue).map(issue=>'整片选题 '+issue);
 const issues=[...topicIssues,...selectionWork.units.map(unit=>unit.unit_id+' '+unit.reason)];
 if(issues.length){
  const result={repair:'analysis' as const,artifact:{revision,teaching_baseline_issue:issues.join('；'),
   teaching_rebuild:teachingRebuild(source,doc,checked.review,rebuild,selectionWork)}};
  return scopedRepair('repair_selection',result,selectionWork.units.map(unit=>{
   const checks=task.stage==='blueprint'
    ?checked.review.creator_checks?.groups.find(group=>group.unit_id===unit.unit_id)?.checks
     .filter(check=>check.status==='fix').map(check=>check.question)
    :undefined;
   const rejectedPoints=unit.point_checks?.filter(point=>point.status==='fix').map(point=>point.point_id)??[];
   const selectionChecks=checks?.flatMap(check=>rejectedPoints.length
    ?rejectedPoints.map(point=>point+':'+check):[check]);
   return {unitId:unit.unit_id,reason:unit.reason,...(selectionChecks?.length?{selectionChecks}:{})};
  }));
 }
 const narrationIssues=work.narration;
 if(creatorDecisions){
  const relationshipKeys=new Map((worksheet?.copy??[]).filter(group=>group.required_relationship).flatMap(({unit_id:unitId})=>{
   const decision=a.source_breakdown?.units.find(unit=>unit.unit_id===unitId)?.teaching_selection?.creator_quality?.confirmed_decision_id;
   return decision?[[unitId+':narration_why','narration-relationship:'+decision] as const]:[];
  }));
  const blockingIssues=work.issues.map(issue=>({...issue,repeatKey:relationshipKeys.get(issue.key)}));
  if(picture?.unlocatedFixes.length)
   return finish('pause',{artifact:{revision:revision,
    creator_quality_findings:picture.unlocatedFixes.map(({unitId,reason})=>({key:unitId+':picture_support',reason}))},
    pause:'blueprint_picture_finding_unlocated'});
  const incorrectBindings=checked.review.confirmed_teaching_checks?.filter(check=>check.status==='covered'
   &&a.source_breakdown?.units.find(unit=>unit.unit_id===check.unit_id)?.teaching_selection?.creator_quality?.confirmed_decision_id!==check.id)??[];
  for(const check of incorrectBindings)blockingIssues.push({key:'film:confirmed_decision:'+check.id,reason:'已确认的教学决定与独立审核定位到的实际组不一致',repeatKey:undefined});
  if(blockingIssues.length){
   const result=creatorQualityRepair(task,doc,revision,task.stage,
    incorrectBindings.length||work.comparisons.length||task.stage==='blueprint'||blockingIssues.some(issue=>issue.key.endsWith(':analogy'))?'analysis':'blueprint',blockingIssues);
   if((usesCreatorRubric(task.input)||blockingIssues.some(issue=>issue.repeatKey))&&narrationIssues.length&&narrationIssues.every(answer=>answer.baseline_criterion))
    Object.assign(result.artifact,narrationRepairArtifact(narrationIssues));
   const returningToSelection=task.stage==='copy_review'&&result.repair==='analysis';
   const relevantIssues=returningToSelection?blockingIssues.filter(issue=>issue.key.endsWith(':analogy')||issue.key.startsWith('film:')
    ||work.comparisons.some(id=>issue.key===id+':picture_support')):blockingIssues;
   const balance=task.stage==='copy_review'&&!returningToSelection?locatedBalanceFinding(checked.review):undefined;
   return scopedRepair(returningToSelection||result.repair==='analysis'?'repair_selection':'repair_copy',result,[
    ...relevantIssues.filter(issue=>!(task.stage==='blueprint'&&issue.key==='film:balance'&&checked.review.whole_film?.status==='ok')).map(issue=>({
     unitId:issue.key==='film:balance'?balance?.unitId??'':source.units.find(unit=>issue.key.startsWith(unit.unit_id+':'))?.unit_id??'',
     reason:issue.reason,...(issue.key.includes(':spoken_edit:')?{spokenEditKey:issue.key}:{}),
    })),
   ...(returningToSelection?[]:narrationIssues.map(narrationFinding)),
   ]);
  }
 }
 if(requiredGallery){
  const gallery=requiredGallery;
  const teaching=checked.review.confirmed_teaching_checks?.find(check=>check.id===gallery.decisionId);
  if(!teaching?.unit_id||!gallery.unitIds.includes(teaching.unit_id)){
   const finding={code:'picture_plan_demonstration_views_wrong_group',id:'teaching',targets:[gallery.decisionId]};
   return finish('repair_copy',copyStructureReturn({artifact:{revision:revision,blueprint_structure_issue:'blueprint_stage_incomplete:'+JSON.stringify([finding])},repair:'blueprint'}));
  }
 }
 if(narrationIssues.length){
  if(narrationIssues.some(answer=>!answer.baseline_criterion))
   throw Error('teaching_final_narration_baseline_criterion_missing_in_saved_review');
  const repeated=sameNarrationScope&&narrationIssues.find(answer=>priorNarration?.some(old=>
   old.unit_id===answer.unit_id&&old.status===answer.status&&narrationFinding(old).narrationKey===narrationFinding(answer).narrationKey
   &&reviewFindingReason(old.reason)===reviewFindingReason(answer.reason)));
  const artifact=narrationRepairArtifact(narrationIssues);
  if(repeated)return finish('pause',{artifact,
   pause:'teaching_final_narration_repair_no_progress: 同一讲解缺口重复出现，已保留候选和回执，待维护侧核对。'+repeated.unit_id+' '+repeated.reason});
  return scopedRepair('repair_copy',{artifact,repair:'blueprint'},narrationIssues.map(narrationFinding));
 }
 if(reviewScope?.stage===task.stage&&unreviewedTeachingDependencies(reviewScope,revision,checked.review.affected_unit_ids).length)
  return scopedRepair('review_dependencies',{artifact:{revision:revision},repair:task.stage as 'blueprint'|'copy_review'},[],true);
 const waiting=deferred?.pause??selectionWork.pause??work.pause;
 if(waiting)return finish('pause',deferred??{artifact:{revision},pause:waiting});
 const point=checked.review.whole_film?.main_point_id;
 let scope=repairScope;
 if(task.stage==='blueprint'){
  if(scope?.groupPlayback&&point!==scope.groupPlayback.mainPointId)
   return finish('pause',{artifact:{revision},pause:reviewMessages.filmTeachingPending});
  if(scope?.mainArbitration&&reselecting){
   try{scope=rebindMainTeachingScope(scope,doc,checked);}
   catch(error){
    if(!(error instanceof Error)||error.message!==unlocatedTeachingRepair)throw error;
    return finish('pause',{artifact:{revision},pause:reviewMessages.filmTeachingPending});
   }
  }
  if(usesFirstCopyAuthor(task,scope,a)&&usesListenerBrief(task)&&point&&mainTeachingGroup(a.source_breakdown?.units??[],point)?.treatment!=='explain')
   return finish('repair_selection',{repair:'analysis',artifact:{revision,teaching_baseline_issue:'整片主讲需要有且只有一个实际承担口播的组。',...(rebuild?{teaching_rebuild:rebuild}:{})}});
 }else if(rebuild){
  const stale=staleRebuiltTeaching(source,doc,rebuild,scope);
  if(stale.length)return finish('repair_copy',copyStructureReturn({
   artifact:{revision,teaching_baseline_issue:'教学点已纠偏，仍需成组重写口播、字幕、短标和画面：'+stale.join(', ')},repair:'blueprint',
  }));
 }
 return {kind:'pass',alternative,scope,pendingPictures:creatorDecisions?unresolvedPictures:[]};
}

/** Structural checks can send this candidate back to fix its current picture/copy. */
export function scopedBlueprintFollowup(result:StageResult,scope:TeachingRepairScope|undefined,doc:ProjectDoc,revision:string,mainPointId?:string,
 priorSelection?:TeachingRepairScope['priorSelection']):StageResult{
 if(result.repair!=='blueprint'||result.artifact.teaching_repair_scope||(!scope?.groupPlayback&&!scope?.mainArbitration))return result;
 const editable=[...new Set(blueprintFindings(result.artifact.blueprint_structure_issue).map(finding=>finding.id))];
 const main=mainPointId??scope.groupPlayback?.mainPointId;
 const selection=priorSelection??scope.priorSelection;
 if(!main||selection?.review.whole_film?.main_point_id!==main||!editable.length||editable.some(id=>!scope.editable.includes(id)))
  return {artifact:result.artifact,pause:reviewMessages.repairScopeUnlocated};
 const {mainArbitration:_arbitration,...prior}=scope;
 const followup=groupPlaybackRepairScope({...prior,revision,editable,priorSelection:selection,
  blueprintFollowup:true,groups:currentGroupMaterial(doc,scope.review)},doc,main);
 return {...result,artifact:{...result.artifact,teaching_repair_scope:followup}};
}

/** Determine which independent findings can be assigned to the author of a group. */
export function teachingRepairWork(review:BaselineReview,visualReview:boolean,pendingPictures:readonly string[],layers:boolean|'three-layers-v2',selection=false){
 const checks=review.creator_checks;
 const issues=creatorReviewIssues(checks,visualReview).filter(issue=>layers
  ?!waitingOnTeachingPicture(issue,pendingPictures,checks)
  :!pendingPictures.some(id=>issue.key===id+':picture_support'));
 const comparisons=checks?.groups.filter(group=>group.checks.some(check=>
  check.question==='picture_support'&&check.pending_for==='category_comparison')).map(group=>group.unit_id)??[];
 const narration=review.narration_checks?.filter(answer=>answer.status!=='ok')??[];
 if(layers!=='three-layers-v2')return {issues,comparisons,narration,pause:undefined};

 // Only an editorial rejection authorizes a rewrite. An open question stays with the reviewer.
 const held=new Map<string,string>();
 for(const group of checks?.groups??[]){
  if(group.analogy.status==='unresolved'&&!group.analogy.reference_only){
   held.set(group.unit_id+':analogy',reviewMessages.teachingEvidencePending);
  }
  for(const check of group.checks){
   if(check.status!=='unresolved')continue;
   held.set(group.unit_id+':'+check.question,check.pending_for==='category_comparison'
    ?reviewMessages.categoryComparisonPending:reviewMessages.teachingEvidencePending);
  }
 }
 for(const check of checks?.film??[]){
  if(check.status==='ok'||check.question==='balance'&&(locatedBalanceFinding(review)
   ||selection&&check.status==='fix'&&review.whole_film?.status==='ok'))continue;
  held.set('film:'+check.question,check.question==='ending_speech'?reviewMessages.endingSpeechPending:reviewMessages.filmTeachingPending);
 }
 const pending=issues.find(issue=>held.has(issue.key));
 const pause=pending?held.get(pending.key):narration.some(check=>check.status==='unresolved')?reviewMessages.teachingEvidencePending:undefined;
 return {issues:issues.filter(issue=>!held.has(issue.key)),comparisons:[],narration:narration.filter(check=>check.status==='fix'),pause};
}

function creatorQualityRepair(task:ProductionTask,doc:ProjectDoc,revision:string,gate:string,repair:'analysis'|'blueprint'|'copy_review',
 findings:{key:string;reason:string;repeatKey?:string}[],pause?:string):StageResult{
 const scope=digestValue({gate,source:doc.clipMentorAnalysis?.source.sourceContentHash,criteria:task.input.doneCriteria,feedback:task.blueprintFeedback,feedbackEpoch:task.blueprintFeedbackEpoch,feedbackRevision:task.blueprintFeedbackRevision});
 const keys=findings.map(finding=>digestValue(finding.repeatKey??[finding.key,finding.reason.normalize('NFKC').replace(/\s+/gu,' ').trim().replace(/[。.!！]+$/u,'')]));
 const previous=task.repairContext?.creator_quality_seen as Record<string,string[]>|undefined;
 const seen=previous?.[scope]??[];
 const repeated=keys.findIndex(key=>seen.includes(key));
 const artifact={revision,creator_quality_seen:{...previous,[scope]:[...new Set([...seen,...keys])]},
  creator_quality_findings:findings.map(({key,reason})=>({key,reason}))};
 if(pause||repeated>=0)return {artifact,pause:pause??'creator_quality_repair_no_progress 待维护侧核对 '+findings[repeated].key};
 return {artifact,repair};
}

/** Check delivery and picture input together before self-check or copy production review. */
export async function prepareProductionCopyReview(
 task:ProductionTask,doc:ProjectDoc,revision:string,criteria:ReturnType<typeof boundVisualCriteria>,
 openingComparison:ReturnType<typeof productionOpeningComparison>,signal:AbortSignal,
):Promise<{prepared:Awaited<ReturnType<typeof createProductionPreparation>>;
 requiredGallery?:{decisionId:string;unitIds:string[]}}|(StageResult&({repair:'blueprint'}|{pause:string}))>{
 const issues:ReturnType<typeof blueprintFindings>=task.input.panelDelivery?productionBoardPhaseIssues(doc):[];
 const add=(code:string,id='delivery',targets?:string[])=>issues.push({code,id,...(targets?.length?{targets}:{})});
 let prepared:Awaited<ReturnType<typeof createProductionPreparation>>|undefined;
 let requiredGallery:{decisionId:string;unitIds:string[]}|undefined;
 try{prepared=await createProductionPreparation(doc);}
 catch(error){
  if(!task.input.humanBlueprintReview||!(error instanceof Error))throw error;
  const findings=blueprintFindings(error.message);
  if(!findings.length||pictureRepairFindings(error.message).length!==findings.length)throw error;
  issues.push(...findings);
 }
 const sections=()=>{
  if(prepared)return prepared.rawPacket.delivery_sections;
  try{return deliverySectionsFromDoc(doc);}
  catch(error){
   if(!(error instanceof Error)||!/^delivery_[a-z_]+(?::|$)/.test(error.message))throw error;
   add('delivery_sections_invalid');
   return null;
  }
 };
 const delivery=sections();
 if(task.input.panelDelivery&&(prepared?prepared.rawPacket.units.some(unit=>unit.source_context?.scope!=='frozen_task_scope')
  :doc.clipMentorAnalysis?.source_breakdown?.review_scope?.kind!=='full_source'))
  add('source_review_scope_missing','analysis');
 if(delivery!==null){
  const openings=delivery?.filter(section=>section.kind==='performance_opening')??[];
  if(openingComparison&&openings.length!==1)add('opening_comparison_section_missing_or_duplicate');
  if(openingComparison?.results&&openings.length===1){
   if(!confirmedOpeningResultsMatch(openings[0],openingComparison.results))add('opening_results_missing_or_changed');
   if(task.input.panelDelivery?.blueprintQuality==='v1'){
    const layout=openings[0].picture.layout;
    const expected=openingPerformanceHeadlines(openingComparison.results);
    if(layout?.kind!=='original_underlay'||!layout.show_sales
     ||layout.headline.length!==expected.length||layout.headline.some((line,index)=>line.trim()!==expected[index]))
     add('opening_performance_card_requires_three_readable_metrics','delivery',expected);
   }
  }
  const topics=task.input.panelDelivery?.blueprintQuality==='v1'?frozenTeachingTopics(doc,task):undefined;
  if(requiresTeachingLine(task.input)){
   if(!creatorOpeningMetricsValid(openingComparison?.results))add('creator_opening_metrics_unconfirmed');
   const reference=task.input.panelDelivery?.creatorReference;
   if(reference&&reference.originalSha256!==doc.clipMentorAnalysis?.source.sourceContentHash)
    throw Error('creator_confirmed_reference_source_changed');
   const relationships=creatorNarrationRelationships(topics&&'guidance' in topics?topics.guidance:undefined);
   const facts=creatorBlueprintFacts(doc);
   const copyFormAdvisory=task.input.blueprintGeneration?.visualReview==='candidate-frames-v1';
   for(const gap of creatorRegressionGaps(facts,reference,relationships,copyFormAdvisory))add(gap.code,gap.id);
   if(usesCreatorRubric(task.input)){
    for(const gap of creatorRubricFindings(doc,facts,copyFormAdvisory))add(gap.code,gap.id,gap.targets);
   }
  }
  if(prepared&&topics&&'reviewViews' in topics&&topics.reviewViews?.length){
   try{
    const input={value:doc,sha256:digestValue(doc),hashMode:'project' as const,assertUnchanged:async()=>{},
     embedded:true,qualityRules:'v1' as const};
    const {plans}=planReviewBoards(input);
    const gallery=requiredReviewViewIssues(plans,topics.reviewViews);
    if(gallery.missing.length)add('picture_plan_required_demonstration_views_missing','teaching',gallery.missing);
    if(topics.reviewViewsDecisionId)requiredGallery={decisionId:topics.reviewViewsDecisionId,unitIds:gallery.unitIds};
   }catch(error){
    if(!(error instanceof Error)||!error.message.startsWith('INPUT: '))throw error;
    add('picture_plan_required_demonstration_board_unavailable','teaching',[error.message.slice(7)]);
   }
  }
  try{
   const units=prepared?.rawPacket.units??doc.clipMentorAnalysis?.source_breakdown?.units??[];
   assertVisualCriteriaPlan(criteria,delivery,units.map(unit=>unit.unit_id),doc.activeTimelineId);
  }catch(error){
   if(!(error instanceof Error))throw error;
   const [code,...targets]=error.message.split(':');
   add(code,'delivery',targets);
  }
  if(task.input.panelDelivery){
   const content=await currentCreatorDocument(doc);
   const deliveryIssues=panelDeliveryIssues(doc,{...task.input.panelDelivery,bookends:'layered-v1'},content);
   deliveryIssues.forEach(code=>add(code));
   if(!deliveryIssues.length){
    const partnerIssue=await panelPartnerCardIssue(doc,task.input.panelDelivery,content,undefined,signal);
    if(partnerIssue==='existing_partner_composition_verifier_unavailable')throw Error(partnerIssue);
    if(partnerIssue)add(partnerIssue);
   }
  }
 }
 if(issues.length){
  const unique=[...new Map(issues.map(issue=>[digestValue(issue),issue])).values()];
  const artifact={revision,blueprint_structure_issue:`blueprint_stage_incomplete:${JSON.stringify(unique)}`};
  // A saved manuscript needing only a line choice does not consume a content rewrite.
  const choices=unique.flatMap(issue=>{
   if(issue.code!=='creator_conclusion_missing'&&issue.code!=='creator_narration_relationship_missing')return [];
   const pending=pendingTeachingLine(doc,issue.id);
   if(!pending)return [];
   if(issue.code==='creator_narration_relationship_missing'){
    const units=doc.clipMentorAnalysis!.source_breakdown!.units;
    const decision=units.find(unit=>unit.unit_id===issue.id)?.teaching_selection?.creator_quality?.confirmed_decision_id;
    if(!decision||units.filter(unit=>unit.teaching_selection?.creator_quality?.confirmed_decision_id===decision).length!==1)return [];
   }
   return [{unit:issue.id,lines:pending.options.map(({number,narration})=>({number,narration}))}];
  });
  if(choices.length===unique.length)return {artifact:{...artifact,teaching_line_choices:choices},
   pause:'现行口播已保存，待补选承载各组教学决定的口播行。'};
  return {artifact,repair:'blueprint'};
 }
 if(!prepared)throw Error('blueprint_execution_plan_missing');
 return {prepared,requiredGallery};
}

async function runProductionCopyReview({
 task,stage,editor,doc,policy,criteria,prepared,teachingBriefDigest,baselinePolicyDigest,confirmedSelection,approvedDraft,
 teachingDigest,pictureReviewPending,panelScope,panelDraft,strictEditorial,executeWithRecovery,operation,reviewScope,
}:{
 task:ProductionTask;
 stage:StageContext;
 editor:Awaited<ReturnType<typeof openHeadlessEditor>>;
 doc:ProjectDoc;
 policy:Awaited<ReturnType<typeof productionReviewRequirements>>;
 criteria:ReturnType<typeof boundVisualCriteria>;
 prepared:Awaited<ReturnType<typeof createProductionPreparation>>;
 teachingBriefDigest:string|undefined;
 baselinePolicyDigest:string;
 confirmedSelection:boolean;
 approvedDraft?:ProjectDoc;
 teachingDigest:string|undefined;
 pictureReviewPending:string[]|undefined;
 panelScope:ProductionTask['input']['panelDelivery'];
 panelDraft:boolean;
 strictEditorial:boolean;
 executeWithRecovery:(name:string,args:Record<string,unknown>,id:string)=>Promise<unknown>;
 operation:(scope:string)=>string;
 reviewScope?:TeachingRepairScope;
}):Promise<StageResult>{
 const a=doc.clipMentorAnalysis!;
 const authorCriteria=productionAuthorCriteria(task,policy,doc),authorCriteriaDigest=digestValue(authorCriteria);
 const repairRequirements=()=>({artifact:{revision:editor.revision,review_contract_recheck:true,reason:'review_requirements_changed'},repair:'copy_review' as const});
 const digest=prepared.reviewed.subject.digest;
 const priorAuthorCheck=task.input.humanBlueprintReview&&!panelDraft
  ?await priorAuthorCheckForOpeningAdjustment(task,doc,prepared.rawPacket,teachingBriefDigest):undefined;
 if(task.input.humanBlueprintReview&&!priorAuthorCheck){
  const pictures=panelScope?deliveryPictureBindings(doc,prepared.rawPacket.delivery_sections):undefined;
  const hostDeliveryEvidence:Record<string,unknown>|undefined=pictures?{
   pictureBindings:pictures,
   referenceText:pictures.flatMap(binding=>{
    if(binding.status!=='ready'||!('roles' in binding)||!binding.roles)return [];
    return Object.entries(binding.roles).map(([role,{source_rect:r}])=>
     `${binding.section_id} ${role} 原图实际裁切 ${r.x}, ${r.y}, ${r.width} × ${r.height} 像素`);
   }),
  }:undefined;
  if(hostDeliveryEvidence&&partnerStoryboardRequired(panelScope)){
   const pdf=await creatorStoryboard(doc,stage.signal);
   hostDeliveryEvidence.storyboardAttachment={mediaType:'application/pdf',pages:pdf.pages,
    inputDigest:pdf.inputDigest,status:'complete_pdf_bytes_verified_for_this_source',
    note:'交付布局的 attachment 素材字段标识绑定的原片 Storyboard。独立 PDF 已由宿主读取，成片确认时经随片附件入口交付。'};
  }
  const check=await checkProductionAuthorBlueprint(task,stage,doc,prepared,await editor.loadSkill('clipmentor','references/blueprint-self-check.md'),authorCriteria,hostDeliveryEvidence,panelDraft,reviewScope?.reviewUnits);
  if(check.digest!==digest)throw new Error('blueprint_author_self_check_stale');
  const issues=blockingAuthorBlueprintChecks(check.checks,panelDraft&&strictEditorial);
  const incompleteAttachment=panelDraft&&strictEditorial&&!!check.referenceIssues?.length;
  const businessCheck=check.checks.find(entry=>entry.id==='S7');
  const pendingBusinessClaim=incompleteAttachment
   ?businessCheck?.status==='ok'?undefined:businessCheck
   :panelDraft&&issues.length===1&&issues[0].id==='S7'&&issues[0].status==='unresolved'?issues[0]:undefined;
  const businessNotice=pendingBusinessClaim?.reason;
  if(issues.length&&!pendingBusinessClaim&&!incompleteAttachment){
   const artifact={revision:editor.revision,blueprint_digest:digest,author_self_check_source_digest:check.sourceDigest,author_self_check:issues};
   if(panelDraft&&task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'){
    const located=issues.every(issue=>issue.text_locations?.length);
    return {artifact,pause:located?'字幕或短标需要修改，已标出本版中对应的位置。':unlocatedTeachingRepair};
   }
   return {artifact,repair:'blueprint'};
  }
  if(panelDraft){
   const currentPolicy=await productionReviewRequirements(task.projectId);
   if(panelBlueprintRequirementsDigest(currentPolicy)!==baselinePolicyDigest)return repairRequirements();
   const current=await loadOfflineStoredProject(task.projectId);
   if(current?.revision!==editor.revision)throw Error('blueprint_author_self_check_stale');
   return {artifact:{revision:editor.revision,blueprint_digest:digest,
    authorSelfCheck:businessNotice?'needs_human_review':incompleteAttachment?'pending':'passed',
    ...(businessNotice?{authorSelfCheckNotice:businessNotice}:{}),
    ...(pendingBusinessClaim?{authorSelfCheckFinding:pendingBusinessClaim}:{}),
    ...(incompleteAttachment?{authorSelfCheckReferenceIssues:check.referenceIssues}:{}),
    teaching_baseline_digest:teachingDigest,
    ...(pictureReviewPending?.length?{blueprint_picture_review_pending:pictureReviewPending}:{}),
    ...(strictEditorial?{authorNarrationAnswers:check.checks.find(entry=>entry.id==='S1')?.teaching_units??[]}:{}),
    author_self_check_source_digest:check.sourceDigest,requirementsDigest:panelBlueprintRequirementsDigest(currentPolicy),
    ...(task.input.doneCriteria?.length?{sourceCriteriaDigest:digestValue(task.input.doneCriteria)}:{})},awaitBlueprintFeedback:true};
  }
 }
 const submitPolicy=await productionReviewRequirements(task.projectId);
 if(panelBlueprintRequirementsDigest(submitPolicy)!==baselinePolicyDigest
  ||digestValue(productionAuthorCriteria(task,submitPolicy,editor.getDoc()))!==authorCriteriaDigest)return repairRequirements();
 if((stage.remaining?.('review')??1)<=0&&!stage.hasEffect?.('review',operation('independent-review')))
  throw new Error('review budget exhausted');
 const result=await (task.input.budget.routine?executeWithRecovery:editor.execute)('request_clipmentor_copy_review',{operationId:operation('independent-review'),maxRequests:1,expectedRevision:a.revision},'copy-review') as Record<string,unknown>;
 if(result.error){
  const diagnostic=result.diagnostic as {code?:string;requestsAttempted?:number}|undefined;
  if(diagnostic?.code==='opening_comparison_section_missing'&&diagnostic.requestsAttempted===0)
   return {artifact:{revision:editor.revision,blueprint_structure_issue:'blueprint_stage_incomplete:[{"code":"opening_comparison_section_missing_or_duplicate","id":"delivery"}]'},repair:'blueprint'};
  if(diagnostic?.code==='review_requirements_changed')
   return {artifact:{revision:editor.revision,receipt:result,review_contract_recheck:true},repair:'copy_review'};
  if(task.input.budget.routine&&(stage.remaining?.('review')??0)<=0
   &&diagnostic?.requestsAttempted===1)throw new Error('review budget exhausted');
  throw new Error(String(result.error));
 }
 if(criteria&&!visualCriteriaPlanReceiptMatches(criteria,editor.getDoc().clipMentorAnalysis?.production_copy_review))
  throw Error('handoff_visual_criteria_review_missing_or_stale');
 const currentPolicy=await productionReviewRequirements(task.projectId);
 if(panelBlueprintRequirementsDigest(currentPolicy)!==baselinePolicyDigest
  ||digestValue(productionAuthorCriteria(task,currentPolicy,editor.getDoc()))!==authorCriteriaDigest)return repairRequirements();
 const gate=await checkCopyProduction(editor.getDoc(),'clipmentor',undefined,productionOpeningComparison(task,currentPolicy,editor.getDoc()),strictEditorial,teachingBriefDigest);
 if(confirmedSelection&&confirmedCopyReviewScopeConflict(editor.getDoc(),prepared.rawPacket))
  throw Error('copy_review_confirmed_selection_conflict');
 if(!gate.allowed){
  if(gate.code==='copy_teaching_brief_review_stale')return repairRequirements();
  if('delivery_issues' in gate&&gate.delivery_issues?.some(issue=>['opening_comparison_review_missing_or_stale','ending_picture_review_missing_or_stale'].includes(issue)))
   return {artifact:{revision:editor.revision,receipt:result,review_contract_recheck:true},repair:'copy_review'};
  const repair=await currentReviewRepair(editor.getDoc());
  if(confirmedSelection&&repair.status==='bound'&&repair.units.some(unit=>unit.group_validation?.layer==='L1'
   &&'issues' in unit.group_validation&&unit.group_validation.issues?.some(issue=>issue.endsWith(':l1_evidence_does_not_match_group'))))
   throw Error('confirmed_copy_review_reference_binding_invalid');

  if(task.input.humanBlueprintReview&&(repair.status!=='bound'||
   !/^copy_(?:(?:group|teaching|narration|delivery)_)?review_not_passed$/.test(gate.code))){
   throw new Error(`独立审核门禁无法推进：${gate.code}`);
  }
  if(task.input.budget.routine&&needsVisualReviewCompletion(repair))
   return {artifact:{receipt:result,revision:editor.revision,blueprint_digest:digest,repair,review_contract_recheck:true},repair:'copy_review'};
  if(priorAuthorCheck)throw Error('opening_picture_adjustment_review_not_passed:'+gate.code);
  return {artifact:{receipt:result,revision:editor.revision,blueprint_digest:digest,repair},repair:'blueprint'};
 }
 const productionDifferences=approvedDraft?productionBlueprintDifferences(approvedDraft,editor.getDoc()):undefined;
 return {artifact:{revision:editor.revision,gate,receipt:result,blueprint_digest:digest,requirementsDigest:digestValue(policy?.brief.doneCriteria??[]),...(task.input.humanBlueprintReview?{authorSelfCheck:'passed'}:{}),
  ...(priorAuthorCheck?{priorAuthorCheck}:{}),
  ...(productionDifferences?{productionDifferences}:{}),
  ...(task.input.panelDelivery?{panelDeliveryVerified:true}:{})}};
}

function approvedClaimContract(task:ProductionTask, scenes:ReturnType<typeof productionPreviewFacts>['executionManifest']['scenes']) {
 const version=task.input.blueprintGeneration?.claimReview;
 return version && {version,scenes,groups:task.completed.blueprint?.artifact.approved_claims ?? task.completed.copy_review?.artifact.approved_claims};
}

async function runProductionExport(task:ProductionTask,editor:Awaited<ReturnType<typeof openHeadlessEditor>>,doc:ProjectDoc,signal:AbortSignal):Promise<StageResult>{
 await verifyProductionNarrationFiles(doc,task.input.voice);
 const packet=await copyTeachingPacketFromDoc(doc);
 const facts=productionPreviewFacts(doc,editor.context.getState(),packet,{claimReview:task.input.blueprintGeneration?.claimReview});
 const alignmentDigest=previewBlueprintAlignmentDigest(productionPreviewReviewInput(doc,facts.input,packet,approvedClaimContract(task,facts.executionManifest.scenes)));
 const exportedRevision=editor.revision,factsDigest=previewFactsDigest(facts);
 const result=await editor.execute('submit_render_job',{format:'video',codec:'h264',resolution:'720p',videoBitrate:3000000,name:'ClipMentor-review-preview.mp4'},'export') as RenderSnapshotBinding;
 if(!result.renderId)throw new Error('Missing render ID');
 await editor.close(); // The queued export owns its snapshot, not the editable project.
 for(;;){
  signal.throwIfAborted();const snapshot=await editor.readExport(result.renderId,result) as {status:string;result?:Record<string,unknown>;error?:string};
  if(['succeeded','completed'].includes(snapshot.status)&&snapshot.result){
   let outputDimensions:{width:number;height:number}|undefined;
   let videoSha256:string|undefined;
   if(task.input.panelDelivery){
    const src=snapshot.result.path??snapshot.result.downloadUrl;
    const file=typeof src==='string'?resolveUploadFile(src.replace(/^\/media\/uploads\//,'')):null;
    if(!file)throw Error('Preview missing');
    outputDimensions=await verifyProductionOutput(file,signal);
    videoSha256=await sha256File(file);
   }
   return {artifact:{renderId:result.renderId,...snapshot.result,...(outputDimensions?{outputDimensions,videoSha256}:{}),revision:exportedRevision,facts_digest:factsDigest,blueprint_alignment_input_sha256:alignmentDigest,feedback_project_digest:feedbackProjectDigest(doc)}};
  }
  if(['failed','cancelled'].includes(snapshot.status))throw new Error(snapshot.error??'Render failed; committed editing retained');
  await new Promise<void>((resolve,reject)=>{const stop=()=>{clearTimeout(timer);reject(signal.reason);};const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},1000);signal.addEventListener('abort',stop,{once:true});});
 }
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
   const groups=(task.repairContext!.audio_picture_repair as {groups:Array<{unit_id:string}>}).groups;
   const error=pictureRepairWriteError(editor.getDoc(),args,groups);
   if(error)return{error};
  }
  if(pictureOnlyRepair&&['observe_clipmentor_source','observe_clipmentor_source_video','submit_voice'].includes(name))return{error:'picture_repair_reuses_existing_evidence_and_audio'};
  const scope=task.repairContext?.teaching_repair_scope as TeachingRepairScope|undefined;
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

/** The same service worker is used by the HTTP task and by zero-provider regression fixtures. */
export const productionStageWorker:StageWorker=async(task,stage)=>{
 let reflowBaseline:ProjectDoc|undefined;
 let attemptedAuthorPictures:Record<string,unknown>|undefined;
 const panelDraft=isPanelBlueprintDraft(task);
 let generatedPartnerPicture:ReturnType<typeof panelPartnerPicture>;
 let generatedPartnerEvidence:ReturnType<typeof panelEndingEvidence>|undefined;
 let repairScope=panelDraft
  ?task.repairContext?.teaching_repair_scope as TeachingRepairScope|undefined:undefined;
 const restructure=!!(repairScope?.groupPlayback||repairScope?.mainArbitration);
 const repairPublication=task.stage==='blueprint'?pendingBlueprintRepairPublication(task):undefined;
 const savedNarrationFindings=task.repairContext?.narration_repair_findings;
 if(panelDraft&&task.stage==='blueprint'&&Array.isArray(savedNarrationFindings)
  &&savedNarrationFindings.some(finding=>!finding?.baseline_criterion))
   throw Error('teaching_final_narration_baseline_criterion_missing_in_saved_review');
 const strictEditorial=task.input.panelDelivery?.editorialPolicy==='exemplar-v1';
 const approvedOutput=strictEditorial&&task.input.panelDelivery?.audience?task.blueprintApproval:undefined;
 let frozenTeaching=approvedOutput?.confirmedTeachingDigest;
 let approvedDraft:ProjectDoc|undefined,assertLockedCopy:((doc:ProjectDoc)=>void)|undefined;
 if(task.stage==='copy_review')assertConfirmedReviewGroups(task);
 if(approvedOutput?.teachingBrief?.confirmedGroups&&task.input.panelDelivery?.audience){
  const source=await loadOfflineStoredProject(approvedOutput.sourceProjectId);
  if(source?.revision===approvedOutput.sourceRevision){
   assertConfirmedReviewGroups(task,source.doc);
   const parent=await publishedProductionParent(task);
   approvedDraft=selectProductionAudience(source.doc,task.input.panelDelivery.audience);
   assertLockedCopy=confirmedOutputCopyLocks(parent?.blueprintOpinions,source.doc,approvedDraft);
  }else throw Error('production_confirmed_blueprint_source_stale');
 }
 if(approvedOutput&&!frozenTeaching){
  const source=await loadOfflineStoredProject(approvedOutput.sourceProjectId);
  if(source?.revision===approvedOutput.sourceRevision)frozenTeaching=confirmedTeachingDigest(source.doc);
 }
 const confirmedCreator=approvedDraft&&task.input.panelDelivery?.creatorQuality==='v1'
  ?digestValue(creatorSharedTeaching(approvedDraft)):undefined;
 const assertConfirmedTeaching=(doc:ProjectDoc)=>{
  if(approvedOutput&&(!frozenTeaching||confirmedTeachingDigest(doc)!==frozenTeaching))
   throw Error('production_confirmed_teaching_baseline_changed');
  if(confirmedCreator&&!task.repairContext?.final_feedback&&digestValue(creatorSharedTeaching(doc))!==confirmedCreator)
   throw Error('production_confirmed_creator_narration_changed');
  assertLockedCopy?.(doc);
 };
 const teachingAnalysis=panelDraft&&task.stage==='analysis';
 const phaseOwnedRevisits=task.input.blueprintGeneration?.revisitPolicy==='picture-phases-v1';
 let analysisCopyDigest:string|undefined;
 let retainedReferenceTeaching:ReturnType<typeof retainedReferenceRepairTeaching>;
 let assertQualifiedWrite:((doc:ProjectDoc)=>void)|undefined;
 let assertLocalTeachingWrite:((doc:ProjectDoc)=>void)|undefined;
 const opinions=task.repairContext?.pending_blueprint_feedback?undefined:task.blueprintOpinions;
 let opinionStop:Error|undefined;
 const styleTeaching=()=>!!task.input.panelDelivery&&!reflowBaseline
  &&!task.sharedProduction?.prepared&&!task.repairContext?.final_feedback;
 const editor=await openHeadlessEditor({creatorStoryboardDraft:task.stage==='blueprint'&&!!task.input.panelDelivery,projectId:task.projectId,runId:task.taskId,origin:task.input.author.origin,review:task.input.reviewer,reviewBackend:task.input.reviewerBackend,retryGateway:task.input.humanBlueprintReview,voice:task.input.voice,signal:stage.signal,finalFeedback:task.repairContext?.final_feedback as Record<string,unknown>|undefined,
  ...(task.stage==='edit'&&task.input.panelDelivery?{projectForTimelinePreview:(doc:ProjectDoc)=>
   styleTeaching()?productionTeachingPresentation(doc,{apply:true}).doc:doc}:{}),
  ...(task.input.panelDelivery||opinions?{assertCanvas:(next:ProjectDoc)=>{
   if(task.input.panelDelivery)assertProductionCanvas(next);
   if(task.stage==='analysis'||task.stage==='blueprint'||task.stage==='copy_review')assertEditorLocks(next,task);
   if(reflowBaseline)assertCanvasReflowPreservation(reflowBaseline,next);
   assertConfirmedTeaching(next);
   assertReferenceRepairTeaching(retainedReferenceTeaching,next);
   if(opinionStop)throw opinionStop;
   if(opinions){
    try{guardBlueprintOpinionWrite(opinions,next);}
    catch(error){
     if(error instanceof Error&&error.message.startsWith('blueprint_repair_no_progress '))opinionStop=error;
     throw error;
    }
   }
   if(repairScope)assertTeachingRepairScope(repairScope,next,task.stage!=='analysis',generatedPartnerEvidence);
   assertLocalTeachingWrite?.(next);
   if(analysisCopyDigest&&teachingDraftPointersDigest(next)!==analysisCopyDigest)throw Error('teaching_baseline_analysis_cannot_write_copy');
   assertQualifiedWrite?.(next);
  }}:{}),
  stageEditWrites:task.stage==='edit'||teachingAnalysis||task.stage==='blueprint'&&restructure,
  registerInitialBreakdown:teachingAnalysis&&task.input.blueprintGeneration?.analysisRegistration==='source-breakdown-v1',
  requireRevisitPurpose:phaseOwnedRevisits,requireTeachingLine:requiresTeachingLine(task.input),
  assertCurrent:stage.assertCurrent,effect:(kind,key,work,recover)=>stage.effect(kind,key,work,recover)});
 const openedRevision=editor.revision;
 const commitBlueprintRepair=async(publication:BlueprintRepairPublication)=>{
  const scope=repairScope;
  const requirements=panelBlueprintRequirementsDigest(await productionReviewRequirements(task.projectId));
  const next=restoreBlueprintRepair(task,publication,editor.getDoc(),editor.revision,requirements);
  if(!scope||!next)throw Error('production_blueprint_repair_publication_unconfirmed');
  assertTeachingRepairScope(scope,next,true);
  assertEditorLocks(next,task);
  await stage.assertCurrent?.();
  if(editor.revision!==publication.revision){
   editor.context.commands.applyDoc(next);
   await editor.commit();
  }
  const saved=await loadOfflineStoredProject(task.projectId);
  if(saved?.revision!==publication.revision||digestValue(saved.doc)!==publication.outputDigest)
   throw Error('production_saved_readback_mismatch');
  return {artifact:publication.artifact};
 };
 const checkpointBlueprintRepair=async(doc:ProjectDoc,artifact:Record<string,unknown>,deferIncomplete=false)=>{
  if(!stage.checkpointBlueprintRepair||!repairScope||!restructure)throw Error('production_blueprint_repair_checkpoint_unavailable');
  const next=migrateProjectDoc(doc);
  if(!next?.clipMentorAnalysis)throw Error('Invalid saved project');
  assertTeachingRepairScope(repairScope,next,true);
  const main=artifact.teaching_main_point as {pointId?:string;operationId?:string}|undefined;
  if(!main?.pointId||!main.operationId)throw Error('production_blueprint_repair_main_unbound');
  try{
   assertTeachingRepairProgress(repairScope,next,'copy_review',main.pointId);
   await prepareProductionBlueprint(next);
   if(repairScope.blueprintFollowup){
    const policy=await productionReviewRequirements(task.projectId);
    const check=await prepareProductionCopyReview(task,next,revisionOf(next),boundVisualCriteria(policy),
     productionOpeningComparison(task,policy,next),stage.signal);
    if(!('prepared' in check)){
     const required=blueprintFindings(task.repairContext?.blueprint_structure_issue);
     const remaining=blueprintFindings(check.artifact.blueprint_structure_issue)
      .filter(issue=>required.some(original=>original.id===issue.id&&original.code===issue.code));
     if(remaining.length)throw Error('blueprint_stage_incomplete:'+JSON.stringify(remaining));
    }
   }
  }catch(error){
   if(deferIncomplete&&error instanceof Error&&/^(?:teaching_final_narration_repair_no_progress:|blueprint_stage_incomplete:|Invalid teaching review packet)/u.test(error.message))
    return;
   throw error;
  }
  const base=await loadOfflineStoredProject(task.projectId);
  if(base?.revision!==editor.revision||digestValue({...base.doc,clipMentorAnalysis:next.clipMentorAnalysis})!==digestValue(next))
   throw Error('production_blueprint_repair_changed_frozen_project');
  const revision=revisionOf(next);
  const scopeDigest=digestValue(repairScope),outputDigest=digestValue(next);
  const pending=pendingBlueprintRepairPublication(task);
  if(pending?.scopeDigest===scopeDigest&&pending.outputDigest===outputDigest)return pending;
  const publication={baseRevision:editor.revision,revision,repairEpoch:task.repairs,scopeDigest,
   outputDigest,analysis:next.clipMentorAnalysis,artifact:{...artifact,revision,
    analysisRevision:next.clipMentorAnalysis.revision,blueprintReadiness:await productionBlueprintReadiness(next,task.input.voice),
    semantic_quality:'not_certified_by_structure'}};
  await stage.checkpointBlueprintRepair(publication,repairScope);
  return publication;
 };
 const publishBlueprintRepair=async(doc:ProjectDoc,artifact:Record<string,unknown>)=>{
  const publication=await checkpointBlueprintRepair(doc,artifact);
  if(!publication)throw Error('production_blueprint_repair_checkpoint_unavailable');
  return commitBlueprintRepair(publication);
 };
 if(panelDraft&&task.stage==='analysis')analysisCopyDigest=teachingDraftPointersDigest(editor.getDoc());
 editor.context.getAgentRunSignal=()=>stage.signal;
 const executeWithRecovery=(name:string,args:Record<string,unknown>,id:string)=>{
  const execute=(next:Record<string,unknown>)=>editor.execute(name,next,id);
  if(!task.input.humanBlueprintReview&&task.input.gatewayRecovery!=='bounded')return execute(args);
  const kind=name==='request_clipmentor_copy_review'?'review':name==='review_clipmentor_preview'?'preview_review':'observation';
  return recoverProductionGateway(name,args,task.projectId,next=>!stage.signal.aborted&&((stage.remaining?.(kind)??0)>0||stage.hasEffect?.(kind,next)===true),
   execute,ms=>sleep(ms,undefined,{signal:stage.signal}),task.input.budget.routine?(task.input.budget[kind]??0):2,{
    // Old explicitly bounded/no-retry batches are not migrated into automatic recovery.
    allowRetry:kind!=='observation'&&task.input.gatewayRecovery==='bounded'&&!task.input.budget.firstPassOnly,
    ...(name==='request_clipmentor_copy_review'?{}:{readOriginal:(operationId:string)=>
     name==='observe_clipmentor_source_video'
      ?editor.execute('read_clipmentor_source_video',{operationId},'gateway-read:'+operationId)
      :editor.execute('review_clipmentor_preview',{action:'read',operationId,videoSha256:args.videoSha256},'gateway-read:'+operationId)}),
    recordDecision:async decision=>{
     await persistProductionGatewayDecision(productionGatewayDecisionArtifact(task,editor.revision,kind,decision,stage.remaining?.(kind)??0));
    },
   });
 };
 const operation=(scope:string)=>{const h=createHash('sha256').update(`${task.taskId}:${task.stage}:${task.repairs}:${task.feedbackUsed}:${scope}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
 const blueprint=task.stage==='copy_review'&&panelDraft&&!opinions&&!repairScope?task.completed.blueprint:undefined;
 const reviewEpoch=`copy_review:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
 const unsubmittedBlueprint=blueprint&&blueprint.artifact.revision===task.projectRevision&&!blueprint.artifact.teaching_edit
  &&!Object.keys(task.effects).some(key=>key.startsWith(reviewEpoch))?blueprint:undefined;
 const mergedSourceEvidence=async(before:NonNullable<ProjectDoc['clipMentorAnalysis']>,savedAudit?:typeof before.audit)=>{
  let next=before;
  for(const id of completedSourceEvidenceOperations(task)){
   const receipt=await readSourceVideoReceipt(id,task.projectId,sourceVideoDependencies());
   const at=savedAudit?.find(entry=>entry.action==='import_source_video_evidence'&&entry.target_id===id&&entry.revision===next.revision+1)?.at;
   if(savedAudit&&at===undefined)continue;
   next=importProductionSourceEvidence(next,receipt,task.projectId,at)??next;
  }
  return next===before?undefined:next;
 };
 const bindImportedBlueprint=async(artifact:NonNullable<typeof blueprint>,analysisRevision:number)=>{
  const blueprintReadiness=await productionBlueprintReadiness(editor.getDoc(),task.input.voice);
  task.projectRevision=editor.revision;
  artifact.artifact={...artifact.artifact,revision:editor.revision,analysisRevision,blueprintReadiness};
 };
 try{
  if(repairScope){
   if(!repairPublication&&teachingRepairScopeNeedsUpgrade(repairScope)){
    const original=editor.revision===repairScope.revision?editor.getDoc():await loadOfflineProjectVersion(task.projectId,repairScope.revision);
    if(!original)throw Error(unlocatedTeachingRepair);
    repairScope=upgradeTeachingRepairScope(repairScope,original,revisionOf(original));
   }
   if(repairScope.balance&&task.stage!=='analysis'&&task.input.panelDelivery){
    const opened=editor.getDoc(),scope=task.input.panelDelivery;
    const picture=panelPartnerPicture(opened,scope,await currentCreatorDocument(opened));
    generatedPartnerPicture=picture;
    if(picture)generatedPartnerEvidence=panelEndingEvidence('existing_partner',[picture.asset_id,scope.productAssetId,picture.layout.storyboard.asset_id]);
   }
   assertTeachingRepairScope(repairScope,editor.getDoc(),task.stage!=='analysis',generatedPartnerEvidence);
  }
  if(teachingAnalysis)retainedReferenceTeaching=retainedReferenceRepairTeaching(editor.getDoc(),task);
  assertConfirmedTeaching(editor.getDoc());
  const teachingPublication=teachingAnalysis?task.teachingAnalysisPublication:undefined;
  if(teachingPublication){
   const stored=editor.getDoc();
   const restored=restoreTeachingAnalysis(task,stored,editor.revision);
   if(!restored)throw Error('production_teaching_analysis_publication_unconfirmed');
   const source=restored.assets.find(asset=>asset.id===task.input.sourceAssetId);
   if(!source||!await intactAsset(source))throw Error('Original source changed');
   if(teachingPublication.inputDigest!==teachingAnalysisAuthority(task,await productionReviewRequirements(task.projectId)))
    throw Error('production_teaching_analysis_requirements_changed');
   await stage.assertCurrent?.();
   if(editor.revision===teachingPublication.baseRevision&&editor.revision!==teachingPublication.revision){
    analysisCopyDigest=teachingDraftPointersDigest(restored);
    editor.context.commands.applyDoc(restored);
    await editor.commit();
    if((await loadOfflineStoredProject(task.projectId))?.revision!==teachingPublication.revision)
     throw Error('production_saved_readback_mismatch');
   }
   return {artifact:teachingPublication.artifact};
  }
  if(repairPublication)return await commitBlueprintRepair(repairPublication);
  const publication=task.stage==='edit'?task.editPublication:undefined;
  if(publication){
   const saved=await loadOfflineStoredProject(task.projectId);
   const requirements=await productionReviewRequirements(task.projectId);
   if(!saved||publication.repairEpoch!==task.repairs||publication.feedbackUsed!==task.feedbackUsed
    ||task.projectRevision!==undefined&&task.projectRevision!==publication.baseRevision&&task.projectRevision!==saved.revision
    ||publication.requirementsDigest!==digestValue(requirements?.brief.doneCriteria??[])
    ||publication.artifact.revision!==saved.revision||saved.revision!==editor.revision
    ||publication.outputDigest!==feedbackProjectDigest(saved.doc)||publication.outputDigest!==feedbackProjectDigest(editor.getDoc()))
    throw Error('production_edit_publication_unconfirmed');
   await stage.assertCurrent?.();
   return {artifact:publication.artifact};
  }
  if(task.projectRevision&&editor.revision!==task.projectRevision){
   // A restart can see only the project commit if review has not yet reserved its first effect.
   const previous=unsubmittedBlueprint&&await loadOfflineProjectVersion(task.projectId,task.projectRevision);
   const current=editor.getDoc();
   const recovered=previous&&previous.clipMentorAnalysis&&current.clipMentorAnalysis
    &&await mergedSourceEvidence(previous.clipMentorAnalysis,current.clipMentorAnalysis.audit);
   if(recovered)await invalidateChangedReviews(recovered);
   if(!unsubmittedBlueprint||!previous||!recovered
    ||revisionOf({...previous,clipMentorAnalysis:recovered})!==editor.revision)
    throw new Error('production_project_changed; reconcile the saved project before resuming');
   await bindImportedBlueprint(unsubmittedBlueprint,recovered.revision);
  }
  if(panelDraft&&task.stage==='blueprint'&&Array.isArray(savedNarrationFindings)){
   const baseline=editor.getDoc().clipMentorAnalysis?.source_breakdown;
   for(const finding of savedNarrationFindings){
    const covered=baseline?.units.find(unit=>unit.unit_id===finding.unit_id)?.coverage.some(
     item=>item.point_id===finding.point_id&&item.treatment==='explain');
    const point=covered?baseline?.points.find(item=>item.point_id===finding.point_id&&item.role==='primary'):undefined;
    if(!boundNarrationCriterion(finding.baseline_criterion,point?.teaching_basis))
     throw Error('teaching_final_narration_baseline_criterion_stale_in_saved_review');
   }
  }
  if(isBoundCanvasReflow(task,editor.getDoc()))reflowBaseline=structuredClone(editor.getDoc());
  else if(task.input.panelDelivery)assertProductionCanvas(editor.getDoc());
  const policy=await productionReviewRequirements(task.projectId),criteria=boundVisualCriteria(policy);
  const analyzedAgain=repairScope&&repairScope.revision!==editor.revision&&task.completed.analysis?.artifact.revision===editor.revision;
  const editTargets=task.stage==='blueprint'&&repairScope&&!analyzedAgain&&!repairScope.mainArbitration&&!repairScope.groupPlayback?teachingEditTargets(repairScope,editor.getDoc()):undefined;
  if(editTargets&&!editTargets.length)throw Error(unlocatedTeachingRepair);
  const localCopyReview=task.stage==='copy_review'
   &&task.completed?.blueprint?.artifact.revision===editor.revision&&!!task.completed.blueprint.artifact.teaching_edit;
  if(!editor.getDoc().clipMentorAnalysis){
   const doc=editor.getDoc(),source=doc.assets.find(a=>a.id===task.input.sourceAssetId);
   if(!source||source.kind!=='video')throw new Error('Original video asset missing');
   const file=resolveUploadFile(source.src.replace(/^\/media\/uploads\//,''));if(!file)throw new Error('Original upload unavailable');
   const hash=await sha256File(file);
   if(source.sourceContentHash&&source.sourceContentHash!==hash)throw new Error('Original source changed');
   editor.context.commands.applyDoc({...doc,assets:doc.assets.map(a=>a.id===source.id?{...a,sourceContentHash:hash}:a),clipMentorAnalysis:{
    schema_version:1,analysis_id:`production:${task.taskId}`,revision:1,source:{asset_id:source.id,sourceContentHash:hash,duration_seconds:source.durationInFrames/editor.context.getState().fps,fps:editor.context.getState().fps},
    product:task.input.product,import_origin:'production_source_facts_only',evidence:task.input.panelDelivery?[
     ...(task.input.panelDelivery.salesEvidenceId?[panelSalesEvidence(source.id,task.input.panelDelivery.salesAssetId,productionOpeningComparison(task,policy,editor.getDoc())?.results)]:[]),
     panelEndingEvidence('new_contact',[task.input.panelDelivery.ctaAssetId]),
    ]:[],points:[],blueprint:[],transcripts:[],reviews:[],audit:[]}});
   if(!teachingAnalysis)await editor.commit();
  }
  const saveSourceEvidence=async(next:ProjectDoc['clipMentorAnalysis']|null)=>{
   if(!next)return false;
   await invalidateChangedReviews(next);
   const withEvidence={...editor.getDoc(),clipMentorAnalysis:next};
   if(!isClipMentorAnalysis(next)||!copyPreparationReady(withEvidence))
    throw new Error('source_evidence_import_did_not_validate');
   editor.context.commands.applyDoc(withEvidence);
   await editor.commit();
   task.projectRevision=editor.revision;
   return true;
  };
  const continuation=task.stage==='blueprint'?task.sourceObservationContinuation:undefined;
  if(continuation){
   const doc=editor.getDoc(),analysis=doc.clipMentorAnalysis!;
   if(!panelDraft||!task.input.budget.firstPassOnly||task.input.budget.maxRepairs!==0||task.repairs!==0
    ||!task.projectRevision||analysis.revision!==continuation.analysisRevision)
    throw Error('source_observation_continuation_draft_mismatch');
   if(continuation.localEvidence){
    const next=structuredClone(analysis);
    for(const {segmentId,evidence} of continuation.localEvidence){
     const segment=next.source_breakdown?.segments.find(item=>item.segment_id===segmentId);
     if(!segment||next.evidence.some(item=>item.evidence_id===evidence.evidence_id))throw Error('source_observation_continuation_local_evidence_invalid');
     next.evidence.push(evidence);
     segment.visible_evidence_ids.push(evidence.evidence_id);
    }
    next.revision++;
    next.audit.push({revision:next.revision,action:'attach_local_visual_evidence',target_id:continuation.priorOperationId,
     actor:{operator:'task_operator',executor:'production_host',instruction:'attach authorized local original-frame observations',identity:'local_declared_not_authenticated'},
     at:Date.now(),reason:continuation.reason});
    await prepareProductionBlueprint({...doc,clipMentorAnalysis:next});
    // The ordinary project commit also saves the untouched pre-evidence draft as a version.
    await saveSourceEvidence(next);
    return {artifact:{revision:editor.revision,analysisRevision:next.revision,
     priorSourceObservationOperation:continuation.priorOperationId,
     localSourceEvidenceIds:continuation.localEvidence.map(({evidence})=>evidence.evidence_id),semantic_quality:'not_certified_by_structure'}};
   }
   const {subject}=await prepareProductionBlueprint(doc);
   const result=await executeWithRecovery('observe_clipmentor_source_video',{
    operationId:continuation.operationId,maxRequests:1,expectedRevision:analysis.revision,
   },'source-observation-continuation') as {ok?:boolean;current_binding?:string;receipt?:SourceVideoReceipt};
   if(result.ok!==true||result.current_binding!=='current')
    throw Error(result.receipt?.upstream_http_status===502?'source_observation_continuation_repeated_502':'source_observation_continuation_failed');
   const receipt=await readSourceVideoReceipt(continuation.operationId,task.projectId,sourceVideoDependencies());
   if(receipt.status!=='completed'||receipt.result?.validation.status!=='valid'||receipt.result.source_hash!==analysis.source.sourceContentHash
    ||receipt.subject.revision!==subject.revision||receipt.subject.digest!==subject.digest)
    throw Error('source_observation_continuation_result_unverified');
   // Import neutral evidence before the normal copy-review stage, so it can
   // review the saved draft without returning it to the author.
   await saveSourceEvidence(importProductionSourceEvidence(analysis,receipt,task.projectId));
   return {artifact:{revision:editor.revision,analysisRevision:editor.getDoc().clipMentorAnalysis!.revision,
    blueprintReadiness:await productionBlueprintReadiness(editor.getDoc(),task.input.voice),sourceObservationOperation:receipt.operationId,
    semantic_quality:'not_certified_by_structure'}};
  }
  // Keep the evidence used by a submitted review, a scoped repair or an approved output intact.
  if(!approvedOutput&&!opinions&&!editTargets&&!localCopyReview&&!repairScope
   &&(task.stage==='blueprint'||task.stage==='copy_review'&&(!panelDraft||unsubmittedBlueprint))){
   const next=await mergedSourceEvidence(editor.getDoc().clipMentorAnalysis!);
   if(next){
    await saveSourceEvidence(next);
    if(unsubmittedBlueprint)await bindImportedBlueprint(unsubmittedBlueprint,next.revision);
    else if(task.stage==='copy_review'){
     return {artifact:{revision:editor.revision,source_evidence_import:'saved_receipts'},repair:'blueprint'};
    }
   }
  }
  const panelScope=task.input.panelDelivery;
  const preparePanelAssets=async():Promise<{issue?:string}>=>{
   if(restructure||panelScope?.audience==='new_contact')return {};
   const initial=editor.getDoc();
   const prepared=await preparePanelStoryboardForAuthor(initial,stage.signal,partnerStoryboardRequired(panelScope));
   if(prepared.issue)return prepared;
   const withAsset=(doc:ProjectDoc,asset:ProjectDoc['assets'][number],prefix:string)=>{
    const assets=doc.assets.filter(prior=>prior.id!==asset.id);
    const index=assets.findIndex(prior=>prior.kind==='image'&&prior.id.startsWith(prefix));
    assets.splice(index<0?assets.length:index,0,asset);
    return {...doc,assets};
   };
   const withStoryboard=prepared.asset?withAsset(initial,prepared.asset,'clipmentor-storyboard-'):initial;
   const card=panelScope?await preparePanelPartnerCard(withStoryboard,panelScope,stage.signal):undefined;
   if(card&&panelScope){
    const storyboard=panelStoryboardAsset(withStoryboard,await currentCreatorDocument(withStoryboard));
    if(!storyboard)throw Error('existing_partner_storyboard_binding_changed');
    const next=withAsset(withStoryboard,card,'clipmentor-partner-');
    const analysis=next.clipMentorAnalysis!;
    const binding=panelEndingEvidence('existing_partner',[card.id,panelScope.productAssetId,storyboard.id]);
    generatedPartnerPicture=panelPartnerPicture(next,panelScope,await currentCreatorDocument(next));
    generatedPartnerEvidence=binding;
    if(!analysis.evidence.some(entry=>entry.evidence_id===binding.evidence_id))next.clipMentorAnalysis={...analysis,evidence:[...analysis.evidence,binding]};
    editor.context.commands.applyDoc(next);
   }else if(prepared.asset)editor.context.commands.applyDoc(withStoryboard);
   if(card||prepared.asset)await editor.commit();
   return prepared;
  };
  if(task.stage==='blueprint'&&panelScope&&!panelDraft&&editor.getDoc().clipMentorAnalysis?.source_breakdown?.units.length)await preparePanelAssets();
  const localSpeech=panelDraft&&['analysis','blueprint'].includes(task.stage)&&!editTargets&&!restructure
   ?await productionLocalSpeech(editor.getDoc(),task.taskId,stage.signal):undefined;
  if(localSpeech){
   const previous=editor.getDoc(),withSpeech=registerProductionLocalSpeech(previous.clipMentorAnalysis!,localSpeech);
   if(withSpeech){
    await invalidateChangedReviews(withSpeech);
    if(!isClipMentorAnalysis(withSpeech))throw Error('local_source_speech_invalid');
    editor.context.commands.applyDoc({...previous,clipMentorAnalysis:withSpeech});
    if(!teachingAnalysis)await editor.commit();
   }
  }
  const doc=editor.getDoc(),a=doc.clipMentorAnalysis!;
  if(a.source.asset_id!==task.input.sourceAssetId)throw new Error('Task/source binding changed');
  // A cold worker can see the settled effect before the next stage checkpoint.
  // Restore the no-dispatch fence from the original durable receipt.
  async function recoverUnavailableObservation(value:unknown,expectedOperation:unknown):Promise<string|undefined>{
   const receipt=(value as {receipt?:SourceVideoReceipt}|undefined)?.receipt;
   if(!panelDraft||!receipt||receipt.operationId!==expectedOperation||receipt.status!=='failed')return;
   const saved=await readSourceVideoReceipt(receipt.operationId,task.projectId,sourceVideoDependencies()).catch(()=>null);
   if(!verifiedUnavailableSourceObservation(receipt,saved,{projectId:task.projectId,sourceHash:a.source.sourceContentHash,revision:editor.getDoc().clipMentorAnalysis!.revision}))return;
   task.sourceObservationUnavailableOperation=receipt.operationId;
   return receipt.operationId;
  }
  if(panelDraft&&!task.sourceObservationUnavailableOperation){
   for(const effect of Object.values(task.effects)){
    if(effect.kind==='observation'&&effect.status==='completed'&&await recoverUnavailableObservation((effect.result as {body?:unknown}|undefined)?.body,effect.operationId))break;
   }
  }
  const requestObservation=async(args:Record<string,unknown>,id:string)=>{
   if(task.sourceObservationUnavailableOperation)return {status:'source_observation_unavailable',
    operationId:task.sourceObservationUnavailableOperation,observation_submitted:false,local_speech:localSpeech};
   const result=await executeWithRecovery('observe_clipmentor_source_video',args,id);
   const unavailable=await recoverUnavailableObservation(result,args.operationId);
   if(!unavailable)return result;
   return {status:'source_observation_unavailable',operationId:unavailable,local_speech:localSpeech,
    instruction:'保留原观察失败回执。继续用本地抽帧和机器听写候选完成蓝图。未知内容留空或收窄；不要再次提交连续观察。',production_approved:false};
  };
  const references=['analysis','blueprint','copy_review'].includes(task.stage)
   ?await teachingReferenceInputs(doc,criteria,{resolve:resolveUploadFile,hash:sha256File}):[];
  const openingComparison=productionOpeningComparison(task,policy,doc);
  const teachingBrief=productionTeachingBrief(task,policy,doc);
  const teachingBriefDigest=teachingBrief?await handoffDigest(teachingBrief):undefined;
  const rebuild=panelDraft?task.repairContext?.teaching_rebuild as TeachingRebuild|undefined:undefined;
  const baselineRequirements=productionAuthorCriteria(task,policy,doc);
  const baselinePolicyDigest=panelBlueprintRequirementsDigest(policy);
  if(repairScope&&repairScope.requirements!==baselinePolicyDigest)throw Error(unlocatedTeachingRepair);
  const baselineSource=(next:ProjectDoc,reviewTask=task)=>teachingBaselineSource(next,reviewTask,baselineRequirements,policy?.brief.objective,
   references.length?digestValue(references):undefined);
  const selectionScope=(scope:TeachingRepairScope,sourceDoc:ProjectDoc)=>{
   if(scope.stage==='blueprint')return scope;
   const previous=approvedTeachingSelection(task,baselineSource(sourceDoc,{...task,stage:'blueprint'}),
    baselinePolicyDigest,writingSelectionDigest(sourceDoc,task.input.panelDelivery?.creatorQuality==='v1'));
   if(!previous)throw Error('teaching_selection_review_contract_changed');
   return selectionTeachingRepairScope(scope,{review:previous.review,operationId:previous.operationId});
  };
  if(repairScope?.stage==='copy_review'&&(task.stage==='analysis'
   ||task.stage==='blueprint'&&repairScope.revision!==editor.revision&&task.completed.analysis?.artifact.revision===editor.revision)){
   const original=editor.revision===repairScope.revision?doc:await loadOfflineProjectVersion(task.projectId,repairScope.revision);
   if(!original)throw Error(unlocatedTeachingRepair);
   repairScope=selectionScope(repairScope,original);
  }
  let teachingDigest:string|undefined;
  let selectedMainPoint:string|undefined;
  let selectedMainOperation:string|undefined;
  let alternativeMainPoint:BaselineReview['whole_film'];
  let approvedClaims:Record<string,unknown[]>|undefined;
  let teachingDefinition:string|undefined;
  let pictureReviewPending:string[]|undefined;
  let copyInput:Awaited<ReturnType<typeof prepareProductionCopyReview>>|undefined;
  let copyReviewScope:TeachingRepairScope|undefined;
  const boundMainPoint=(task.completed?.blueprint?.artifact.teaching_main_point as {pointId?:string}|undefined)?.pointId;
  const copyStructureReturn=(result:StageResult)=>{
   if(result.repair!=='blueprint'||!restructure||result.artifact.teaching_repair_scope)return result;
   const selection=blueprintTeachingSelection(task,baselineSource(doc,{...task,stage:'blueprint'}),editor.revision);
   return scopedBlueprintFollowup(result,repairScope,doc,editor.revision,boundMainPoint,selection);
  };
  const creatorDecisions=task.input.panelDelivery?.creatorQuality==='v1'?creatorConfirmedDecisions(doc,task):undefined;
  if(panelDraft&&['blueprint','copy_review'].includes(task.stage)){
   const repairBaseline=(issue:string,nextRebuild=rebuild)=>({artifact:{revision:editor.revision,
    teaching_baseline_issue:issue,...(nextRebuild?{teaching_rebuild:nextRebuild}:{})},repair:'analysis' as const});
   const repairGaps=(gaps:string[])=>{
    const issue=[...new Set(gaps)].sort().join('；');
    if(task.repairContext?.teaching_baseline_issue===issue)throw Error('teaching_baseline_repair_no_progress: '+issue);
    return repairBaseline(issue);
   };
   if(a.source_breakdown&&usesListenerBrief(task)&&usesFirstCopyAuthor(task,repairScope,a)){
    const breakdown=a.source_breakdown;
    const writable=repairScope&&writableTeachingUnits(repairScope,true);
    const gaps=breakdown.units.filter(unit=>!writable||writable.includes(unit.unit_id))
     .flatMap(unit=>spokenRegistrationGaps(unit,primarySpokenPoints(breakdown,unit)));
    if(gaps.length)return repairGaps(gaps);
   }
   if(!copyPreparationReady(doc)||a.source_breakdown?.review_scope?.kind!=='full_source')
    return repairBaseline('原片教学基线的范围、重点或来源引用不完整。');
   if(task.stage==='copy_review'){
    const invalidReplay=checkSourceBreakdown(doc).issues.filter(issue=>issue.code==='picture_plan_replay_outside_evidence'
     ||issue.code==='copy_picture_outside_explanation'||phaseOwnedRevisits&&issue.code.startsWith('picture_plan_'));
    if(invalidReplay.length)return copyStructureReturn({artifact:{revision:editor.revision,
     blueprint_structure_issue:`blueprint_stage_incomplete:${JSON.stringify(invalidReplay)}`},repair:'blueprint'});
   }
   if(creatorDecisions){
    const gaps=creatorWorksheetGaps(doc,creatorDecisions,new Set(teachingSourceEvidence(a).map(item=>item.id)),usesCreatorRubric(task.input));
    if(gaps.length)return creatorQualityRepair(task,doc,editor.revision,'worksheet','analysis',gaps.map(key=>({key,reason:'补齐当前组的达人问卷或本片证据'})));
   }
   const source=baselineSource(doc);
   const pointGaps=teachingPointGaps(source,doc);
   if(pointGaps.length)return repairGaps(pointGaps);
   const interrupted=task.stage==='copy_review'?interruptedClosingPlanUnit(doc,source):undefined;
   if(interrupted)return copyStructureReturn({artifact:{revision:editor.revision,blueprint_structure_issue:`blueprint_stage_incomplete:${JSON.stringify([{
    code:'picture_plan_closing_playback_interrupted',id:interrupted}])}`},repair:'blueprint'});
   teachingDefinition=writingSelectionDigest(doc,!!creatorDecisions);
   const unchanged=rebuild?unchangedRejectedTeaching(source,rebuild,repairScope):[];
   if(unchanged.length)throw Error('teaching_baseline_repair_no_progress: '+unchanged.map(unit=>unit.unitId+' '+unit.reason).join('；'));
   if(rebuild?.wholeFilm&&!repairScope?.balance&&unchangedWholeFilmTeaching(source,rebuild)){
    // A copy-only checkpoint may retain the original rejection after a film-only re-review.
    // Match the saved approval to today's selection and requirements; group and stale-copy checks still run.
    const selected=repairScope?.stage==='copy_review' && approvedTeachingSelection(task,
     task.stage==='blueprint'?source:baselineSource(doc,{...task,stage:'blueprint'}),baselinePolicyDigest,teachingDefinition);
    if(!selected)throw Error('teaching_baseline_repair_no_progress: 整片选题 '+rebuild.wholeFilm.reason);
   }
   type NarrationReview=Awaited<ReturnType<typeof checkTeachingBaseline>>['review']['narration_checks'];
   const relationshipGroups=new Map(source.creatorWorksheet?.copy?.flatMap(group=>
    group.required_relationship?[[group.unit_id,group] as const]:[])??[]);
   const normalizeCopy=(line:string)=>line.normalize('NFKC').trim().replace(/\s+/gu,' ');
   const rejectedNarrationDigest=(findings:NarrationReview)=>findings?.length&&source.narrationTargets
    ?digestValue({requirements:baselinePolicyDigest,criteria:task.input.doneCriteria,feedback:task.blueprintFeedback,
     ...(source.selection?.timingRisks?{replay:source.selection.timingRisks.filter(risk=>findings.some(finding=>
      finding.unit_id===risk.unit_id&&finding.line_id===risk.line_id))}:{}),
     targets:source.narrationTargets.flatMap(target=>{
      const finding=findings.find(entry=>entry.unit_id===target.unit_id&&entry.point_id===target.point_id);
      if(!finding)return [];
      const lines=finding.baseline_criterion?.field==='claim_limit'
       ?target.lines.filter(line=>line.line_id===finding.line_id):target.lines;
      const group=finding.baseline_criterion?.field==='connection'?relationshipGroups.get(target.unit_id):undefined;
      const conclusion=group?.lines.find(line=>line.id===group.conclusion)?.narration;
      return [[target.unit_id,target.point_id,lines.map(line=>normalizeCopy(line.narration)),
       ...(group?[normalizeCopy(conclusion??'')]:[])]];
     })})
    :undefined;
   const priorNarration=task.repairContext?.narration_repair_findings as NarrationReview;
   const priorNarrationDigest=rejectedNarrationDigest(priorNarration);
   const narrationScope=digestValue({purpose:source.purpose,evidence:source.evidenceBinding,requirements:baselinePolicyDigest,
    criteria:task.input.doneCriteria,brief:source.task,feedback:source.feedback});
   const narrationRepairArtifact=(findings:NonNullable<NarrationReview>)=>({
    revision:editor.revision,narration_repair_digest:rejectedNarrationDigest(findings),narration_repair_scope:narrationScope,
    narration_repair_findings:findings,teaching_baseline_issue:findings.map(answer=>answer.unit_id+' '+answer.reason).join('；'),
    instruction:'保留已成立的选题。按独立核验逐条把具体拍摄决定和买家多得到的判断依据写进现行口播，核对字幕和回看。',
   });
   const sameNarrationScope=task.repairContext?.narration_repair_scope===narrationScope;
   if(priorNarrationDigest&&task.repairContext?.narration_repair_digest===priorNarrationDigest
    &&(sameNarrationScope||!task.repairContext.narration_repair_scope))
    throw Error('teaching_final_narration_repair_no_progress: 现行口播未变');
   if(task.stage==='copy_review'&&task.input.panelDelivery?.blueprintQuality==='v1'){
    copyInput=await prepareProductionCopyReview(task,doc,editor.revision,criteria,openingComparison,stage.signal);
    if(!('prepared' in copyInput)){
     if(copyInput.pause)return copyInput;
     if(creatorDecisions){
      const gaps=blueprintFindings(copyInput.artifact.blueprint_structure_issue).filter(finding=>finding.code.startsWith('creator_')||finding.code.startsWith('picture_plan_creator_'));
      if(gaps.length){
       const descriptions:Record<string,string>={
        creator_conclusion_missing:'回读本组现行马来语原句、所讲的主点和当前画面计划，核对主讲行指向。正文确实缺少该决定时才改稿。',
        creator_narration_relationship_missing:'把已确认的关系写进现行马来语正文，并选择本组承载这层关系的主讲句编号。',
        creator_copy_buyer_term:'需要称呼买家时用 pembeli。',
        picture_plan_creator_stage_visual_invalid:'阶段条放在顶部，原片使用默认蓝底白字，讲解使用默认暖金底深棕字。',
        picture_plan_creator_still_annotation_missing:'为这句的定格登记对应短标，使观众知道停下时看哪里。',
       };
       const rubric=usesCreatorRubric(task.input);
       const findings=gaps.flatMap(gap=>{
        const reason=descriptions[gap.code]??gap.code;
        return rubric
         ?blueprintFindingKeys(gap).map(key=>({key,repeatKey:key,reason}))
         :[{key:gap.id+':'+gap.code,reason:reason.replace(/。$/u,'')}];
       });
       const result=creatorQualityRepair(task,doc,editor.revision,'regression','blueprint',findings,
        gaps.some(gap=>gap.code==='creator_opening_metrics_unconfirmed')?'creator_opening_metrics_unconfirmed: 待维护侧核实并登记本片三项成绩':undefined);
       return copyStructureReturn({...result,artifact:{...copyInput.artifact,...result.artifact}});
      }
     }
     return copyStructureReturn(copyInput);
    }
   }
   let checked:Awaited<ReturnType<typeof checkTeachingBaseline>>;
   const reviewScope=task.stage==='copy_review'?(copyReviewScope=copyTeachingRepairScope(repairScope,doc)):teachingSelectionReviewScope(repairScope);
   if(reviewScope?.stage===task.stage)assertTeachingRepairProgress(reviewScope,doc,task.stage as 'blueprint'|'copy_review',boundMainPoint);
   const visualReview=panelDraft&&task.stage==='copy_review'&&task.input.blueprintGeneration?.visualReview==='candidate-frames-v1';
   const loadUnits=(ids?:readonly string[])=>blueprintReviewPictures(doc,AbortSignal.any([stage.signal,AbortSignal.timeout(30_000)]),ids,task.input.blueprintGeneration?.claimReview);
   const visuals=visualReview?{revision:editor.revision,loadUnits,sampleEarlier:(frames:number[])=>blueprintSourceSample(doc,frames,stage.signal),frames:await loadUnits(reviewScope?.reviewUnits).catch(error=>{
    if(stage.signal.aborted||error instanceof BlueprintReviewSourceError)throw error;
    return [];
   })}:undefined;
   try{checked=await checkTeachingBaseline(task,stage,source,baselinePolicyDigest,teachingDefinition,visuals,reviewScope,doc);}
   catch(error){
    if(!creatorDecisions||!(error instanceof Error)||error.message!=='creator_review_criteria_invalid')throw error;
    const prefix=`${task.stage}:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:teaching-baseline:`;
    const effect=Object.entries(task.effects).find(([key,record])=>key.startsWith(prefix)&&record.status==='failed'
     &&record.error==='Error: creator_review_criteria_invalid')?.[0];
    if(!effect)throw error;
    const repair=task.stage as 'blueprint'|'copy_review';
    const result=creatorQualityRepair(task,doc,editor.revision,'receipt-'+repair,repair,[{key:'film:review_receipt',reason:error.message}]);
    return {...result,artifact:{...result.artifact,creator_receipt_retry:{effect,revision:editor.revision,epoch:task.repairs}}};
   }
   if(panelBlueprintRequirementsDigest(await productionReviewRequirements(task.projectId))!==baselinePolicyDigest)
    return {artifact:{revision:editor.revision,review_contract_recheck:true,reason:'review_requirements_changed'},repair:task.stage as 'blueprint'|'copy_review'};
   if(source.narrationTargets?.length&&checked.review.units.some(unit=>unit.status!=='ok'&&
    !unit.point_checks?.some(point=>point.status!=='ok')))
     throw Error('teaching_final_narration_unit_finding_unbound');
   const currentLayers=source.creatorWorksheet?.layerVersion==='three-layers-v2';
   const selectionSource=task.stage==='copy_review'?baselineSource(doc,{...task,stage:'blueprint'}):undefined;
   const selected=selectionSource&&currentLayers?(blueprintTeachingSelection(task,selectionSource,editor.revision)
    ??approvedTeachingSelection(task,selectionSource,baselinePolicyDigest,teachingDefinition)):undefined;
   if(reviewScope&&!checked.review.whole_film_alternative&&selected?.review.whole_film_alternative
    &&checked.review.whole_film?.main_point_id===selected.review.whole_film?.main_point_id)
    checked={...checked,review:{...checked.review,whole_film_alternative:selected.review.whole_film_alternative}};
   const route=teachingReviewRouting({task,doc,revision:editor.revision,baselinePolicyDigest,checked,source,selected,
    confirmedMain:!!teachingBrief?.confirmedGroups?.length||!!source.confirmedDecisions?.length,visualReview,creatorDecisions,
    picture:creatorDecisions&&visuals?creatorPictureReview(source.units,checked.review.creator_checks,checked.reviewFrames):undefined,
    rebuild,reviewScope,repairScope,restructure,opinions,reselecting:!!analyzedAgain,requiredGallery:copyInput&&'prepared' in copyInput?copyInput.requiredGallery:undefined,
    priorNarration,sameNarrationScope,narrationRepairArtifact,selectionScope,copyStructureReturn});
   switch(route.kind){
    case 'pause':case 'repair_selection':case 'repair_copy':case 'review_dependencies':case 'replan_group':case 'arbitrate_main':
     return route.result;
    case 'pass':
     repairScope=route.scope;
     alternativeMainPoint=route.alternative;
     pictureReviewPending=route.pendingPictures.length?route.pendingPictures:undefined;
   }
   teachingDigest=checked.digest;
   if(task.stage==='copy_review' && task.input.blueprintGeneration?.claimReview){
    approvedClaims=Object.fromEntries((checked.review.creator_checks?.groups??[]).map(group=>{
     const claims=group.checks.find(check=>check.question==='evidence_boundary')?.claim_checks??[];
     return [group.unit_id,claims.filter(c=>c.status==='ok' && c.verdictValidity==='valid' && c.kind!=='none')
      .map(c=>({line_id:c.line_id,quote:c.quote,kind:c.kind,...(c.kind==='timing'?{anchor:c.basis}:{}),
       ...(c.basis==='source_entry' && c.seconds!==undefined ? {source_frame:{source_hash:c.sourceHash,seconds:c.seconds}} : {}),
       ...(c.earlierSources?.length ? {earlier:c.earlierSources.map(ref=>({source_unit:ref.source_unit??group.unit_id,
        source_hash:c.sourceHash,source_frame:ref.frame}))} : {})}))];
    }));
   }
   if(task.stage==='blueprint'&&panelScope){
    selectedMainPoint=checked.review.whole_film?.main_point_id??undefined;
    selectedMainOperation=checked.operationId;
    if(usesFirstCopyAuthor(task,repairScope,a)){
     const visualDoc=materializeVisualOnlyCopy(editor.getDoc(),repairScope&&writableTeachingUnits(repairScope,true));
     if(visualDoc!==editor.getDoc()){
      editor.context.commands.applyDoc(visualDoc);
      if(!restructure)await editor.commit();
     }
     if(restructure&&repairScope&&selectedMainPoint&&analyzedAgain){
      const groups=visualDoc.clipMentorAnalysis!.source_breakdown!.units;
      const writable=writableTeachingUnits(repairScope,true);
      if(writable.length&&writable.every(id=>visualOnlyTeachingUnit(groups.find(unit=>unit.unit_id===id))))
       return await publishBlueprintRepair(visualDoc,{teaching_baseline_digest:teachingDigest,
        teaching_main_point:{pointId:selectedMainPoint,operationId:checked.operationId}});
     }
    }
    let qualifiedCopy=teachingDraftPointersDigest(doc);
    assertQualifiedWrite=next=>{
     const copy=teachingDraftPointersDigest(next);
     if(writingSelectionDigest(next,!!creatorDecisions)===teachingDefinition)qualifiedCopy=copy;
     else if(repairScope||copy!==qualifiedCopy)throw Error('teaching_baseline_changed_before_copy');
    };
    if(!editTargets&&!restructure)await preparePanelAssets();
   }

  }
  if(task.stage==='copy_review'){
   // Keep the editor lease through review and receipt publication.
   copyInput??=await prepareProductionCopyReview(task,doc,editor.revision,criteria,openingComparison,stage.signal);
   if(!('prepared' in copyInput))return copyStructureReturn(copyInput);
   const result=await runProductionCopyReview({task,stage,editor,doc,policy,criteria,prepared:copyInput.prepared,teachingBriefDigest,
    baselinePolicyDigest,confirmedSelection:!!teachingBrief?.confirmedGroups,approvedDraft,
    teachingDigest,pictureReviewPending,panelScope,panelDraft,strictEditorial,executeWithRecovery,operation,reviewScope:copyReviewScope});
   if(alternativeMainPoint)result.artifact.alternative_main_point=alternativeMainPoint;
   if(approvedClaims && !result.repair && !result.pause)result.artifact.approved_claims=approvedClaims;
   return copyStructureReturn(result);
  }
  if(['audio','edit','export','self_check'].includes(task.stage)){
   assertSharedProduction(task,doc);
   if(openingComparison||strictEditorial||teachingBriefDigest){
    const gate=await checkCopyProduction(doc,'clipmentor',undefined,openingComparison,strictEditorial,teachingBriefDigest);
    if(gate.code==='copy_teaching_brief_review_stale')return {artifact:{revision:editor.revision,review_contract_recheck:true,reason:gate.code},repair:'copy_review'};
    if(!gate.allowed)throw Error('handoff_opening_comparison_review_missing_or_stale');
   }
   if(policy&&task.input.humanBlueprintReview&&task.completed.copy_review?.artifact.requirementsDigest!==digestValue(policy.brief.doneCriteria))
    throw Error('handoff_original_requirements_review_missing_or_stale');
   if(criteria){
    const packet=await copyTeachingPacketFromDoc(doc);
    assertVisualCriteriaPlan(criteria,packet.delivery_sections,packet.units.map(u=>u.unit_id),doc.activeTimelineId);
    if(!visualCriteriaPlanApproved(criteria,a.production_copy_review))
     throw Error('handoff_visual_criteria_review_missing_or_stale');
   }
  }
  if(task.stage==='audio'){
   // A recovered stage may already have durably saved every voice file.
   // Reuse the same verifier used after author execution; never infer completion
   // from a tool receipt or a successful provider request alone.
   const ready=await savedProductionAudioReady(doc,task.input.voice);
   if(ready){
    const saved=await loadOfflineStoredProject(task.projectId);
    if(!saved||saved.revision!==editor.revision)throw new Error('production_saved_readback_mismatch');
    await verifyProductionNarrationFiles(saved.doc,task.input.voice);
    return {artifact:{revision:saved.revision,analysisRevision:a.revision,reusedSavedAudio:true,
     blueprintReadiness:await productionBlueprintReadiness(saved.doc,task.input.voice),semantic_quality:'not_certified_by_structure'}};
   }
  }
  if(task.stage==='edit'){
   const shortfall=openingUnderlayShortfall(doc);
   if(shortfall)throw Error(`production_opening_underlay_shortfall:${shortfall.sectionId}:${shortfall.measured}:${shortfall.available}`);
   if(task.input.humanBlueprintReview&&usesGroupReviewDisposition(task)){
    await verifyProductionNarrationFiles(doc,task.input.voice);
   }
  }
  if(task.stage==='export')return await runProductionExport(task,editor,doc,stage.signal);
  if(task.stage==='self_check'){
   const exported=task.completed.export?.artifact,src=exported?.path??exported?.downloadUrl;
   if(typeof src!=='string')throw new Error('Exported preview path missing');
   const file=resolveUploadFile(src.replace(/^\/media\/uploads\//,''));if(!file)throw new Error('Preview missing');
   if(task.input.panelDelivery)await verifyProductionOutput(file,stage.signal);
   const packet=await copyTeachingPacketFromDoc(doc),t=editor.context.getState();
   const alignmentDigest=exported?.blueprint_alignment_input_sha256;
   const facts=productionPreviewFacts(doc,t,packet,alignmentDigest===undefined?{legacyExport:true}:{claimReview:task.input.blueprintGeneration?.claimReview});
   assertPreviewExportBinding(exported,editor.revision,facts);
   const deliverables=(await productionDeliverables(doc,undefined,task.completed.export?.at,task.input.panelDelivery)).map(({bytes:_bytes,...output})=>output);
   const {executionManifest}=facts;
   const alignedInput=alignmentDigest===undefined?undefined:productionPreviewReviewInput(doc,facts.input,packet,approvedClaimContract(task,facts.executionManifest.scenes));
   if(alignedInput&&previewBlueprintAlignmentDigest(alignedInput)!==alignmentDigest)throw Error('preview_blueprint_alignment_binding_stale');
   const input=alignedInput??facts.input;
   const videoSha256=await sha256File(file);
   if(exported?.videoSha256!==undefined&&exported.videoSha256!==videoSha256)throw Error('preview_export_file_changed');
   const retry=task.previewReviewRetry?.renderId===exported?.renderId?task.previewReviewRetry:undefined;
   const reviewOperation=retry?.operationId??operation('independent-review');
   let reviewed:Record<string,unknown>|undefined;
   if(retry){
    if(retry.videoSha256!==videoSha256)throw Error('preview_retry_export_changed');
    if(!stage.hasEffect?.('preview_review',reviewOperation)){
     const saved=await editor.execute('review_clipmentor_preview',{action:'read',operationId:retry.priorOperationId,videoSha256},'preview-retry-read') as Record<string,unknown>;
     const readback=previewRetryReadback(task,saved);
     if(readback==='stop')
      return {artifact:{receipt:saved,revision:editor.revision},pause:'preview_retry_original_outcome_unavailable'};
     if(readback==='reuse')reviewed=saved;
    }
   }
   reviewed??=await executeWithRecovery('review_clipmentor_preview',{action:'request',operationId:reviewOperation,maxRequests:1,src,videoSha256,input,
    executionManifest},'preview-review') as Record<string,unknown>;
   if(reviewed.error||reviewed.status!=='completed')return {artifact:{receipt:reviewed,revision:editor.revision},pause:unavailablePreviewReceiptReason(reviewed)};
   if(criteria&&reviewed.visualCriteriaDigest!==criteria.digest)throw Error('handoff_visual_criteria_preview_missing_or_stale');
   const result=await collectSavedPreviewVisualEvidence(reviewed,args=>editor.execute('review_clipmentor_preview',args,'preview-visual-evidence'));
   const gate=result.effective_review as {can_use_as_pass?:boolean;blueprint_alignment_input_sha256?:string}|undefined;
   if(alignmentDigest!==undefined&&gate?.blueprint_alignment_input_sha256!==alignmentDigest)throw Error('preview_blueprint_alignment_receipt_missing_or_stale');
   if(!gate?.can_use_as_pass){
    const artifact={receipt:result,revision:editor.revision};
    const reason=previewReviewRepairBlock(result)??sharedPreviewReviewPause(task,result);
    if(reason==='preview_shared_ending_requires_local_repair'&&!retry){
     const scope=await localSharedEndingRepair(task,doc,result);
     if(scope)return {artifact:{...artifact,final_feedback:scope},repair:'edit'};
    }
    return reason||retry?{artifact,pause:reason??'preview_retry_content_review_required'}:{artifact,repair:'edit'};
   }
   return {artifact:{receipt:result,preview:src,deliverables,requirementsDigest:digestValue(policy?.brief.doneCriteria??[]),...(criteria?{visualCriteriaDigest:criteria.digest}:{}),executionReport:task.completed.edit?.artifact.executionReport??null,language_review:'final_operator_required',complete_film_accepted:false}};
  }
  // Only these author stages may call the API model; review/export have separate host paths.
  const prefix=`${task.stage}:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
  if(Object.entries(task.effects).some(([id,e])=>id.startsWith(prefix+'author-')&&e.kind==='model'))throw new Error('author_stage_already_attempted; inspect saved run before explicit reconciliation, no repeat submission');
  const operatorRevision=!repairScope&&task.stage==='blueprint'&&!!task.blueprintFeedback&&(!!rebuild||(task.blueprintFeedbackRepair??(task.blueprintFeedbackRevision===openedRevision?task.repairs:-1))===task.repairs);
  const authorDecision=productionAuthorDecision(task,!!reflowBaseline,operatorRevision);
  const {pictureOnly:pictureOnlyRepair,independent:repairingIndependent,selfCheck:fixingSelfCheck}=authorDecision;
  await recordProductionDecision(task,{scope:'author',action:'select',reason:authorDecision.mode});
  const localizedFinal=task.repairContext?.final_feedback as {kind?:string;unit_ids?:string[];item_ids?:string[]}|undefined;
  const finalScope=task.stage==='blueprint'&&localizedFinal?.kind==='content'&&localizedFinal.unit_ids?.length
   ?'只修改终审意见所列教学组的口播、字幕和回看方案。保留原有选题、其他组、已审片头片尾和现有素材。若无法局部满足，报告缺口。'
   :task.stage==='edit'&&localizedFinal?.item_ids?.length
    ?'根据终审意见只修改所选成片区间。保留区间外的实际实例、音轨、画面和字幕；不能通过扩大范围来凑足时长。'
    :undefined;
  const goal=finalScope??(operatorRevision?'按网页提交的现行原话逐项返修，并复核整套仍适用的交付要求。使用原片和当前中马稿、实际画面找对应缺口。既有审核指出的问题仍需保留及核对。用户明确要求修改的片头、片尾和教学组纳入本轮，保留其余已通过内容。先保存再回读新候选，按现有自检和审核继续。不能补写未确认事实或覆盖原审核回执。':reflowBaseline?'修复现存横版误用：先只读现有工程和已审蓝图，再用原set_aspect_ratio将活动画布设为9:16；第一笔保存起就必须满足竖版。随后逐段重新安排原生实例，不能仅裁横片或只改画布尺寸交差。保持全部现有实例ID、源窗、时间位置、原声/旁白音量、稿件、字幕原文、短标及9条音频；只调整视觉几何和排版。原片完整竖版主体、讲解参照关系、原片/讲解标识与下方实底字幕区均须在竖版清楚可读。片头仍为压暗原片铺底+成绩前景，片尾完整使用已审商品+Storyboard整卡。图片裁切参数必须在改成竖版后从现行原入口回读，不沿用横版像素换算；不修改蓝图或素材。不要新增配音/审核/观察，不自行导出。用实际组合帧检查片头、每组、片尾后保存，由宿主使用剩余渲染额度导出。':pictureOnlyRepair?'仅修复任务 audio_picture_repair 中的画面承载问题。读取现行稿、原片证据和实测音频，按整组而不是锁死单句短窗安排画面。只用 set_picture_plan 给受影响组登记新画面计划（必须沿用 current_script_candidate），保留原有交付段、结构、口播、字幕与短标文字。可读取或保存原片证据帧，不新增配音或观察。每段必须有实际信息任务，不循环、慢放或空长定格凑秒数。现行稿、音频和实测锚点随任务附带。保存后交现有审核，不自签通过。':repairingIndependent
   ? '只修独立审核回执列出的未通过项；逐项同步口播、字幕、教学重点、画面计划和证据边界。仅换候选版本、改说明或收窄口播却保留旧教学断言不算完成；补证则登记实际来源与支持关系，不把观察等同审核批准。保留原判、已通过单元、片头片尾及实际素材。旁白若在原片和明确登记的短标或关系卡之外没有独立教学损失，撤掉重复旁白和其同文字幕，保留画面承载及教学重点，回读对应计划。当前稿件和画面安排保存后交重新自检及审核。'
   : fixingSelfCheck
   ? '修订已保存的蓝图，逐项回应任务附带的作者自检。根据已有原片证据核实混色、色号、晕染及促单，证据不足就收窄或标未知；保留未受影响的教学。只修实际缺项。凡同一对象、色号或动作无法从已登记证据确认，就收窄口播和短标，避免反复补证。口播指到的动作必须在当句选材范围实际可见。字幕分卡按意群拆分且保持同文。正文 phases 使用 {mode:"original",source_range_seconds:[起,止],picture:"画面"} 或 {mode:"explanation",line_id:"单句ID",source_range_seconds:[起,止],picture:"画面"}；不用 kind、line_ids 或 source_ranges。每条讲解跟对应原声，先逐个点名现行稿件里的所有 line_id，每句均覆盖，使用本点原片证据。以画面阶段安排实际播放，宿主会同步回看。viewer_stage_cues.original 用 text/enter/exit，revisit 为逐句关联的 {line_ids,text,enter,exit} 数组。片头片尾留在各自交付段，不塞进正文 phases。字幕分卡不改口播文字。保存后用 read_clipmentor_analysis 的 current_copy/单元 ID 回读。保留现有版本和失败回执，不配音、不剪辑。'
   : task.stage==='analysis'&&rebuild?'按原始反馈及需重选的教学组，先修原片购买关注、手法、作用、证据及前后承接。用 set_source_breakdown 保存基线并逐点填写 change_reason。可重划教学组；合并时沿用已有片头或片尾绑定的组ID。现行稿件和旧回执留作历史，本阶段不得改字幕、口播或画面方案。对未影响教学的版式意见留到蓝图阶段。'
   : authorStageGoal(task));
  const beforeExecution=task.stage==='edit'?structuredClone(doc):undefined;

  if(task.stage==='edit'){
   const readiness=await productionBlueprintReadiness(doc,task.input.voice);
   if(!readiness.ready)throw new Error(`production_edit_not_ready:${readiness.code}`);
   const fixed=reflowBaseline?{updates:[]}:frozenParameterEdits(doc);
   const feedback=task.repairContext?.final_feedback as {kind?:string;item_ids?:string[]}|undefined;
   if(feedback?.kind==='execution')fixed.updates=(fixed.updates as Array<Record<string,unknown>>).filter(e=>feedback.item_ids?.includes(String(e.itemId)));
   if((fixed.updates as unknown[]).length){const applied=await editor.execute('edit_item',fixed,'frozen-native-parameters') as Record<string,unknown>;if(applied.error)throw new Error(`frozen_native_parameters_conflict:${applied.error}`);}
  }
  const evidenceTask=productionReviewObservation(doc,task);
  let priorSourceOperation:string|undefined;
  let currentSourceOperation:string|undefined;
  if(fixingSelfCheck&&!editTargets){
   const dependencies=sourceVideoDependencies();
   for(const effect of Object.values(task.effects).reverse()){
    if(effect.kind!=='observation'||effect.status!=='completed')continue;
    const receipt=await readSourceVideoReceipt(effect.operationId,task.projectId,dependencies).catch(()=>null);
    if(receipt?.result?.validation.status==='valid'&&receipt.source_hash===a.source.sourceContentHash){
     priorSourceOperation??=receipt.operationId;
     if(evidenceTask&&receipt.subject.revision===a.revision&&receipt.subject.digest===a.production_copy_review?.content_digest
      &&digestValue(receipt.observation_task??null)===digestValue(evidenceTask)){
      currentSourceOperation=receipt.operationId;break;
     }
    }
   }
  }
  const recoveryTask=!editTargets&&!approvedOutput&&task.stage==='blueprint'&&!pictureOnlyRepair&&!task.sourceObservationUnavailableOperation?(task.repairContext?.source_observation_recovery
   ??(!currentSourceOperation&&productionSourceObservationAllowed(task)?evidenceTask:undefined)):undefined;
  let recoveredSourceOperation:string|undefined=currentSourceOperation;
  if(recoveryTask){
   const observed=await requestObservation({
    operationId:operation('source-boundary-context-recovery'),maxRequests:1,expectedRevision:a.revision,
    observationTask:recoveryTask,
   },'source-boundary-context-recovery') as {ok?:boolean;operationId?:string;current_binding?:string;error?:string;receipt?:SourceVideoReceipt};
   if(observed.ok===true&&observed.current_binding==='current'&&observed.operationId){
    recoveredSourceOperation=observed.operationId;
   }else if(observed.receipt?.validation?.issues.length===1
    &&observed.receipt.validation.issues[0]?.code==='missing_task_observation'){
    const asset=doc.assets.find(item=>item.id===a.source.asset_id);
    const subject=await copyReviewSubject(doc);
    if(!asset||!a.source.sourceContentHash||asset.sourceContentHash!==a.source.sourceContentHash)
     throw new Error('source_recovery_asset_binding_mismatch');
    const request:SourceVideoRequest={operationId:observed.receipt.operationId,maxRequests:1,projectId:task.projectId,authorRunId:task.taskId,
     source:{src:asset.src,hash:a.source.sourceContentHash,fps:a.source.fps,duration:a.source.duration_seconds},
     subject:{revision:subject.revision,digest:subject.digest,units:subject.units.map(({unit_id,candidate_id})=>({unit_id,candidate_id}))},
     packet:await copyTeachingPacketFromDoc(doc),observationTask:recoveryTask as SourceVideoTask};
    const revalidated=await recoverSourceVideoReceipt(request,undefined,sourceVideoDependencies());
    if(revalidated.validation?.status!=='valid'||!revalidated.result)throw new Error('source_recovery_validation_failed');
    recoveredSourceOperation=revalidated.operationId;
   }else if(!task.sourceObservationUnavailableOperation)throw new Error(`原片观察仍未取得有效回执（${observed.receipt?.error??observed.error??'unknown'}）`);
  }
  if(recoveredSourceOperation){
   const savedObservation=await readSourceVideoReceipt(recoveredSourceOperation,task.projectId,sourceVideoDependencies());
   if(savedObservation?.result?.validation.status!=='valid'||savedObservation.source_hash!==a.source.sourceContentHash
    ||savedObservation.subject.revision!==a.revision)throw new Error('source_observation_saved_binding_mismatch');
  }
  const outstanding=fixingSelfCheck?[...checkSourceBreakdown(doc).issues,
   ...(task.input.panelDelivery?productionBoardPhaseIssues(doc):[])]:[];
  const affected=new Set(outstanding.map(issue=>issue.id));
  const repairTargets=fixingSelfCheck&&a.source_breakdown?a.blueprint.flatMap(unit=>{
   if(!affected.has(unit.unit_id))return [];
   const review=(unit as unknown as {internal_review?:Record<string,any>}).internal_review;
   const candidate=review?.[review.current_script_candidate];
   const plan=review?.[review.current_picture_plan];
   const registered=a.source_breakdown!.units.find(row=>row.unit_id===unit.unit_id);
   return [{unit_id:unit.unit_id,issues:outstanding.filter(issue=>issue.id===unit.unit_id),
    current_lines:candidate?.lines??[],phases:plan?.phases??[],
    registered_segments:a.source_breakdown!.segments.filter(segment=>registered?.original_segment_ids.includes(segment.segment_id)
     ||registered?.explanation_segment_ids.includes(segment.segment_id)).map(({segment_id,source_range_seconds})=>({segment_id,source_range_seconds}))}];
  }):[];
  const picturePairing=task.stage==='blueprint'&&task.input.authorPicturePairing;
  const writingFirstCopy=usesFirstCopyAuthor(task,repairScope,a);
  const registeredTopics=writingFirstCopy?frozenTeachingTopics(editor.getDoc(),task):undefined;
  const requiredViews=registeredTopics&&'reviewViews' in registeredTopics&&registeredTopics.reviewViews&&registeredTopics.reviewViewsDecisionId
   ?{decisionId:registeredTopics.reviewViewsDecisionId,views:registeredTopics.reviewViews}:undefined;
  const inheritedEndings=panelDraft&&task.stage==='blueprint'&&!task.feedbackUsed&&(!repairScope||writingFirstCopy)
   ?inheritedEndingWords(editor.getDoc(),task.input):{};
  const scopedAuthorEvidence=task.input.blueprintGeneration?.authorEvidence==='scoped-source-v1';
  const savedDelivery = writingFirstCopy && !editTargets && !pictureOnlyRepair && !task.blueprintFeedback && panelScope
    ? deliverySectionsFromDoc(editor.getDoc()).map(section=>section.section_id) : undefined;
  const finishPartner = !restructure && !!savedDelivery && partnerStoryboardRequired(panelScope) && savedDelivery.includes('opening')
    && savedDelivery.includes('new_contact') && !savedDelivery.includes('existing_partner') && a.blueprint.length > 0
    && a.blueprint.every(unit=>{
      const current=(unit as {internal_review?:Record<string,unknown>}).internal_review;
      return current?.current_script_candidate && current.current_picture_plan;
    });
  if(finishPartner&&panelScope&&!generatedPartnerPicture){
   const current=editor.getDoc();
   generatedPartnerPicture=panelPartnerPicture(current,panelScope,await currentCreatorDocument(current));
  }
  const firstCopy=writingFirstCopy&&!finishPartner?firstCopyAuthor(editor.getDoc,requiredViews,inheritedEndings,scopedAuthorEvidence,usesListenerBrief(task)?task:undefined,requiresTeachingLine(task.input),selectedMainPoint):undefined;
  let storyboardMenu=panelDraft&&task.stage==='blueprint'&&(!repairScope||writingFirstCopy)&&!restructure&&!editTargets&&!pictureOnlyRepair
   &&panelScope?.audience!=='new_contact'&&!await currentCreatorDocument(editor.getDoc())
   ?storyboardRowMenu(editor.getDoc()):undefined;
  const storyboardRows=!!storyboardMenu;
  const partnerTools=storyboardRows
   ?new Set(['read_clipmentor_analysis','read_clipmentor_references','revise_clipmentor_analysis','view_asset_frames','edit_asset'])
   :new Set(['revise_clipmentor_analysis']);
  const partnerGoal='各组正文和现有交付段已保存。'
   +(storyboardRows
    ?'先用 storyboard/draft_rows 回读尚未写的本片 Storyboard 行，用 edit_asset 完成。'
    :'本片 Storyboard 已完成，宿主会绑定同源附件。')
   +' 用 set_picture_plan 只交 narration_ms 和 meaning_zh，邀请已合作达人收到本品后参考分镜、按自己的风格拍。保存后结束。';
  const storyboardReads=new Set<string>();
  const baseAuthorData=await productionAuthorTaskData(task,editor.getDoc(),{policy,references,firstCopy:!!firstCopy,storyboardRows,localSpeech});
  const taskData={...baseAuthorData,goal:firstCopy?firstCopyGoal(task):goal,
   ...(opinions?{blueprintOpinions:{
    entries:opinions.opinions.filter(entry=>entry.edits&&(!repairScope||entry.unitId&&repairScope.editable.includes(entry.unitId)))
     .map(({unitId,label,text,keep,change})=>({unitId,label,text,keep,change})),
    instruction:'意见指向由入口绑定。整体意见只改整体内容和片头片尾，组内意见只改对应组。句子按现行口播顺序，确认保留的句子原样收录。用户没有指定的组和整体信息原样保留。'} }:{}),
   ...(panelDraft?{doneCriteria:baseAuthorData.doneCriteria??[]}:{}),
   ...(panelDraft&&task.stage==='analysis'?{teachingFeedback:repairScope?null:task.blueprintFeedback??null,
    ...(repairScope?.groupPlayback?{groupPlayback:{mainPointId:repairScope.groupPlayback.mainPointId,
     goal:'沿用现行主讲。决定点名组的镜头取舍和先后。只需交代实物或过渡时设为 visual_only，保留已登记的原片画面。'}}:{}),
    ...(repairScope?.mainArbitration?{mainTeachingArbitration:task.repairContext?.teaching_main_arbitration,
     mainTeachingGoal:'先决定整片真正值得讲的买家顾虑及拍法。仅需出画面的点设为 visual_only，仍保留已登记的原片播放。短铺垫只有能承接主讲时才保留口播。'}:{}),
    ...(retainedReferenceTeaching?{editorDecisionsRetained:retainedReferenceTeaching.units.map(({unit_id,teaching_selection})=>({unit_id,decision:teaching_selection?.decision})),
     technicalContinuation:'保留编辑已确认的全部组、顺序和决定句。新发现作为原片补证或选题建议，不改已登记选材和口播。'}:{}),
    ...(rebuild?{teachingFindings:rebuild.rejected.map(({unitId,reason})=>({unitId,reason})),
     ...(rebuild.wholeFilm?{wholeFilmFinding:{reason:rebuild.wholeFilm.reason,evidenceId:rebuild.wholeFilm.evidenceId,unitIds:rebuild.wholeFilm.unitIds}}:{}),
     beforeCopy:'分析只改基线；先证明整片主线和每组的证据能回答任务，再写稿。'}:{})}:{}),
   ...(panelDraft&&task.stage==='blueprint'&&rebuild?{teachingRebuild:rebuild.affected.map(({unitId,pointIds})=>({unitId,pointIds})),
    beforeCopy:'新教学基线已核。按受影响组原子保存新口播、同文字幕、短标和画面；只换标题、说明或候选ID无法交审。保持其余组已核内容。'}:{}),
   ...((task.stage==='analysis'||task.stage==='blueprint')&&panelDraft&&!(writingFirstCopy&&usesListenerBrief(task))?{sourceObservationPlan:'宿主将在蓝图结构校验完成后，负责提交一次原片连续观察。当前先用本地抽帧和本机听写候选还原全片表达。每组的主要点是该段实际承担、达人可复用的表达作用。原作者的开场或转折若承担关键教学作用，可以成为主要点。只作过渡的片段并入同一教学关系。'+(task.stage==='analysis'&&task.input.blueprintGeneration?.claimReview?'先找改变买家理解的转折。即使画面没切，听到从顾虑转到推荐，也要在现有原声登记中保留这层关系。把已登记原声对回教学点；不教的转折在已有主次说明交代理由，过场可合并。':'')}:{}),
   ...(task.stage==='blueprint'&&task.sourceObservationUnavailableOperation?{savedObservation:{operationId:task.sourceObservationUnavailableOperation,
    instruction:'用 read_clipmentor_source_video 回读这次观察。无法取得连续视听时，依靠实际上传素材与本地画面证据完成整份蓝图。无法核实的原声、色号或动作留未知或缩窄稿件，不补写原话。优先用 set_picture_plan 逐组补齐现行稿的 phases，再分别登记片头和两种片尾。沿用已准备好的 Storyboard 及正式图片绑定。'}}:{}),
   ...(pictureOnlyRepair?{measuredExecution:await currentExecutionPreparation(doc,task.input.voice)}:{}),
   ...(fixingSelfCheck?{deliveryContract:'先修复无效旧 delivery_sections：用 set_picture_plan 保存该组的新计划，去掉未成功登记的旧无效段，并保留其口播及历史。之后可用 save_clipmentor_source_frame 保存当前原片中已经核实的商品帧供片头或片尾使用，不能把视频 ID 和秒数塞入图片字段。最终用 set_copy_candidate 同时移出正文的交付句、保留其原文并绑定 plan.delivery_sections。每项是 {section_id,kind:performance_opening 或 creator_invitation,line:{line_id,narration_ms,caption_lines,meaning_zh,labels},evidence_ids:[实际业务事实ID],picture:{asset_id,src,sha256,description},voice:{provider,voiceId,speed:1}}。业务事实必须真实且 source_ids 含实际图片 ID，可登记用户已确认的限制与用途，不能把画面推断写成用户事实。没有销量归属就只做学习过渡。'}:{}),
   ...(fixingSelfCheck?{phaseSelectionContract:'在 phases 安排原声和回看，宿主会把计划投影到回看登记。同一句要用多个镜头时可接连写同一 line_id 的解释阶段。更窄的实际选材可在对应阶段写 context_source_ranges:[{segment_id,source_range_seconds:[开始,结束],purpose}]，只能引用登记的同组真实段落。逐句 source_seconds 覆盖所选子窗但不意味着播间隙。不要只把子窗写在 picture 散文里。若两句任务不同，分别写自己的选材和短标。caption_lines 拆成同文的短意群，每项一张卡，并明确分页约定。若计划用关系卡，登记要上屏的确切短标文案；没有依据的绝对说法收窄。'}:{}),
   ...(task.repairContext?.source_evidence_import?{evidenceRepair:'已从有效原片回执按现行段落登记 source-av 证据。先读 evidence 和 source_breakdown；给确有原话的 original_claim 补准确的中文意思 meaning_zh，引用现有证据，不伪造 transcript 或人工听审。逐句对照同组已登记原话和动作，无法证实的色号、动作完成或购买邀请改成有依据的说法；无法确认的保留未知。同步实际逐句画面范围与原片拆解、画面阶段、字幕分卡。保留已登记片头片尾及实际图片。'}:{}),
   ...(repairTargets.length?{repairTargets,instruction:'只处理列出的单元。片头过渡和达人行动邀请归 plan.delivery_sections，用真实素材和业务证据绑定；正文只放教学句。无法确认销量归属时省略数字。回看可以在本组现有证据内选更窄的窗。证据确实不够时再补证。保存后回读，确认列出的缺口实际消失。'}:{}),
   ...(priorSourceOperation?{sourceObservation:{operationId:priorSourceOperation,instruction:'读已保存回执，按原片时间核实原话和动作。回执对应旧稿，只可用作同一原片的证据，不能证明现行蓝图或剪辑已通过。'}}:{}),
   ...(recoveredSourceOperation?{sourceObservation:{operationId:recoveredSourceOperation,instruction:'已完成修正后的连续原片观察。用 read_clipmentor_source_video 读取这份回执，核对现有五组；只按证据修正，不重写全部稿件。'}}:{})};
  let exemplarRead:{file:string;sha256:string}|undefined;
  // The full production manual also briefs selection, editing, layout and delivery.
  // Keep its original audience and voice paragraph for a first-copy writer.
  const guidance=writingFirstCopy&&usesListenerBrief(task)
   ? undefined
   : await loadProductionAuthorGuidance(task.stage,file=>editor.loadSkill('clipmentor',file),(file,body)=>{
   if(file===exemplarReference)exemplarRead={file,sha256:createHash('sha256').update(body).digest('hex')};
  },task.input.panelDelivery?.creatorQuality==='v1');
  const feedbackSource=!repairScope&&task.stage==='blueprint'?task.blueprintFeedback:undefined;
  const breakdownStop=new AbortController();
  const inheritsDeclaration=task.stage==='analysis'&&!!task.input.panelDelivery?.creatorReference;
  const hasNewFeedback=!!(task.feedback||task.blueprintFeedback||task.blueprintOpinions);
  const referenceSelection=task.input.panelDelivery?.blueprintQuality==='v1'||firstCopy
   ?productionReferenceSelection(editor.getDoc,task.input.sourceAssetId,breakdownStop,!inheritsDeclaration||hasNewFeedback,
    !!taskData.analysisRegistration,phaseOwnedRevisits):undefined;
  const run=createRun({projectId:task.projectId,sessionGeneration:await currentAgentSessionGeneration(task.projectId),backend:task.input.authorBackend??'api',provider:task.input.author.provider,model:task.input.author.model,context:{productionTaskId:task.taskId,stage:task.stage}});
  await flushRunPersistence(run);
  const analysisPolicyCurrent=async()=>panelBlueprintRequirementsDigest(await productionReviewRequirements(task.projectId))===baselinePolicyDigest;
  const checkpointAnalysis=async(next:ProjectDoc,recoveredWrite?:ReturnType<typeof recoveredAnalysisWrite>)=>{
   if(teachingDraftPointersDigest(next)!==analysisCopyDigest)throw Error('teaching_baseline_analysis_cannot_write_copy');
   assertReferenceRepairTeaching(retainedReferenceTeaching,next);
   const publicationDoc=retireTeachingDrafts(next);
   const analysis=publicationDoc.clipMentorAnalysis!;
   const revision=revisionOf(publicationDoc);
   const artifact={revision,analysisRevision:analysis.revision,runId:run.id,exemplarRead,
    ...(recoveredWrite?{recoveredAnalysisWrite:recoveredWrite}:{}),semantic_quality:'not_certified_by_structure'};
   const publication={baseRevision:editor.revision,revision,repairEpoch:task.repairs,
    inputDigest:teachingAnalysisAuthority(task,policy),outputDigest:digestValue(publicationDoc),artifact,analysis};
   if(!task.teachingAnalysisPublication||digestValue(task.teachingAnalysisPublication)!==digestValue(publication))await stage.checkpointTeachingAnalysis?.(publication);
   return {publicationDoc,revision,artifact};
  };
  const edits:Record<string,unknown>[]=[];
  const editBase=editor.revision;
  const previousWriteFailures=task.teachingWriteFailures;
  if((editTargets||picturePairing||firstCopy||storyboardRows)&&previousWriteFailures?.epoch===task.repairs&&previousWriteFailures.feedbackUsed===task.feedbackUsed){
   const stopped=stopTeachingWrite(previousWriteFailures);
   if(stopped)throw stopped;
  }
  const sourceObservationAllowed=!approvedOutput&&!panelDraft&&productionSourceObservationAllowed(task,recoveredSourceOperation);
  const tools=canonicalServerRunToolCatalog(false,true).filter(s=>s.name===productionReferenceTool?!!referenceSelection:
   (hostNames.has(s.name)||isExternalServerDirectTool(s.name))&&productionStageToolAllowed(task.stage,s.name,restructure)
   &&(sourceObservationAllowed||s.name!=='observe_clipmentor_source_video')).filter(s=>!finishPartner||partnerTools.has(s.name)).filter(s=>!editTargets
     ||['read_clipmentor_analysis','read_clipmentor_references','revise_clipmentor_analysis','load_skill','view_asset_frames'].includes(s.name));
  const executeTool=productionAuthorToolExecutor({task,editor,panelDraft,panelScope,pictureOnlyRepair,sourceObservationAllowed,
   source:a.source,hasQualifiedTeaching:()=>writingSelectionDigest(editor.getDoc(),!!creatorDecisions)===teachingDefinition,
   checkAnalysisEvidence:teachingAnalysis&&creatorDecisions&&referenceSelection
    ?record=>analogyEvidenceWriteFailure(editor.getDoc(),record,phaseOwnedRevisits,referenceSelection.evidenceChoices,repairScope):undefined,
   executeWithRecovery,requestObservation,preparePanelAssets});
  const writableUnits=repairScope&&writableTeachingUnits(repairScope,task.stage==='blueprint');
  const copyWrites=['set_copy_candidate','set_picture_plan','select_copy_lines'];
  const editBrief=editTargets&&taskData.narrationBrief?.groups.filter(group=>editTargets.some(target=>target.unitId===group.unit_id));
  const suppliedPresentation=taskData.teachingPresentation;
  const presentation=suppliedPresentation && typeof suppliedPresentation==='object' && 'groups' in suppliedPresentation ? suppliedPresentation : undefined;
  const editPictures=presentation?.groups.filter(group=>editTargets
   ?editTargets.some(target=>target.unitId===group.unit_id):writableUnits?.includes(group.unit_id));
  const repairDoc=editor.getDoc();
  const selectionRepair=task.stage==='analysis'&&repairScope?.stage==='blueprint'?repairScope:undefined;
  const decisionFor=repairScope&&task.stage==='blueprint'?spokenTeachingView(repairDoc,task).decisionFor:undefined;
  const scopedAuthorData=editTargets&&repairScope?{
   goal:'按整组证据和播放顺序，只提交点名句的新马来语和中文大意，或点名窗口的新起止秒数。'
    +(editPictures?'registered_evidence 给编辑核实依据。':'')+(editPictures&&!editTargets.some(t=>t.action==='set_copy_candidate')?'':shotSelectionCopy(task)),
   teachingRepair:repairReflectionInput(repairScope,repairDoc,true,decisionFor),
   groups:teachingEditMaterial(repairDoc,editTargets,decisionFor),
   ...(editTargets.some(target=>target.action==='set_copy_candidate') && taskData.filmEmphasis
    ? {filmEmphasis:taskData.filmEmphasis} : {}),
   ...(taskData.narrationBrief?.questions?{questions:taskData.narrationBrief.questions}:{}),
   ...(editPictures?{teachingPresentation:{groups:editPictures}}:{}),
   narrationBrief:editPictures?{instruction:taskData.narrationBrief!.instruction,groups:editBrief}:editBrief,
  }:repairScope?{...taskData,feedback:null,teachingRepair:repairReflectionInput(repairScope,repairDoc,task.stage==='blueprint',decisionFor),
   goal:task.stage==='analysis'?'按 teachingRepair 的退回原因和当前拍法完成点名改动，按该工具的局部格式写入。'
    :firstCopy?firstCopyGoal(task):'只修 teachingRepair 中的待修组口播、字幕及画面。按已核选题保留其他组，尚无首稿的组可首次写稿。',
   ...(taskData.narrationBrief?{narrationBrief:{...taskData.narrationBrief,groups:taskData.narrationBrief.groups.filter(group=>writableUnits?.includes(group.unit_id))}}:{}),
   ...(editPictures?{teachingPresentation:{...presentation,groups:editPictures}}:{}),
   ...(taskData.creatorQuality?{creatorQuality:{...taskData.creatorQuality,groups:taskData.creatorQuality.groups?.filter(group=>writableUnits?.includes(group.unit_id))}}:{})}:taskData;
  const authorPictures=picturePairing
   ?await prepareAuthorPictures(editor.getDoc(),picturePairing,stage.signal,writableUnits,editTargets):undefined;
  const chatSourceFrames=panelDraft&&(task.stage==='analysis'||task.stage==='blueprint')
   &&task.input.authorBackend!=='codex'&&task.input.author.provider==='openai'&&task.input.author.apiMode==='chat';
  const sourceVisualGuidance=chatSourceFrames
   ?' 本轮刚抽的原片图随工具回执显示。后续请求保留帧号和时点，需再次辨认画面时按原片位置回查。':'';
  const copyChoices=firstCopy?.choices.filter(group=>group.spokenRole==='visual_only'||!writableUnits||writableUnits.includes(group.unit_id));
  const firstRequest=firstCopy&&copyChoices?await productionFirstCopyRequest(task,scopedAuthorData,copyChoices,
   file=>editor.loadSkill('clipmentor',file),referenceSelection,taskData.deliveryRequirements,sourceVisualGuidance,guidance):undefined;
  const authorInput=firstRequest?.input??{...scopedAuthorData,...referenceAuthorFields(referenceSelection,inheritsDeclaration&&!hasNewFeedback)};
  const sentBrief='narrationBrief' in authorInput ? authorInput.narrationBrief : undefined;
  const sentLessons=sentBrief && 'groups' in sentBrief ? sentBrief.groups : undefined;
  type PictureSelections=NonNullable<ReturnType<NonNullable<typeof authorPictures>['resolve']>['selections']>;
  const pendingPictureSelections=new Map<string,PictureSelections>();
  let savedPictureSelections:PictureSelections=[];
  const recordSavedPictureSelections=(id:string,args:Record<string,unknown>,result:unknown)=>{
   const next=pendingPictureSelections.get(id);
   pendingPictureSelections.delete(id);
   if(!authorPictures||!result||typeof result!=='object'||!('saved' in result)||result.saved!==true)return;
   const draft=args.record as {line_ids?:unknown[];plan?:{phases?:Array<Record<string,unknown>>}}|undefined;
   const activeLines=draft?.line_ids;
   if(args.action==='select_copy_lines'&&Array.isArray(activeLines))
    savedPictureSelections=savedPictureSelections.filter(selection=>selection.unit_id!==args.id||activeLines.includes(selection.line_id));
   if(draft?.plan?.phases)savedPictureSelections=savedPictureSelections.map(selection=>{
    if(selection.unit_id!==args.id||!selection.line_id)return selection;
    const index=draft.plan!.phases!.findIndex(phase=>phase.mode==='explanation'&&picturePhaseLineIds(phase).includes(String(selection.line_id)));
    return index<0?selection:{...selection,phase_index:index+1};
   });
   if(!next)return;
   savedPictureSelections=savedPictureSelections.filter(selection=>selection.unit_id!==args.id
    ||args.action!=='set_copy_candidate'&&!next.some(change=>change.line_id===selection.line_id));
   savedPictureSelections.push(...next);
  };
  const authorStarted=performance.now(),authorAttempts=task.attempts.model;
  let authorElapsedMs=0,authorModelRequests=0;
  const pictureArtifact=()=>authorPictures?{authorPicturePairing:{...authorPictures.audit,selections:savedPictureSelections,
   authorElapsedMs,authorModelRequests}}:{};
  const repairArtifact=()=>({runId:run.id,...pictureArtifact(),teaching_baseline_digest:teachingDigest,
   teaching_main_point:{pointId:selectedMainPoint,operationId:selectedMainOperation}});
  await executeRun(run,{backend:task.input.authorBackend??'api',provider:task.input.author.provider,model:task.input.author.model,openAiApiMode:task.input.author.apiMode,cacheMode:'short',maxOutputTokens:8192,
   autonomousAcceptance:false,maxAcceptanceIterations:1,origin:task.input.author.origin,tools,
   messages:[finishPartner?{role:'user',content:JSON.stringify({goal:partnerGoal,task:task.input.brief,
    ...(storyboardMenu?{rows:storyboardMenu.choices,frameInstruction:storyboardRowFrameInstruction}:{}),
    inheritedWords:inheritedEndings.existing_partner,endingRequest:panelScope?.endingNarrationRequests?.existing_partner})}:firstRequest?.message??{role:'user',content:authorPictures?.content(authorInput)??JSON.stringify(authorInput)}],
   instructions:finishPartner?partnerGoal:firstRequest&&!editTargets?firstRequest.instructions:(editTargets?'读整组的拍摄决定、马来语、实际播放顺序与证据。让达人明白下一条怎么拍和为什么。只用工具清单里的局部写入格式。给出点名位置和实际改动，现行画面、字幕和证据由宿主继承或派生。可用备注说明取舍，不自行送审或宣布通过。'+sourceVisualGuidance
    :`${guidance}\n服务端制作任务；只使用可用工具。临时网关故障由系统在额度内处理；不要自行换服务或重提同一技术故障。不要等待逐阶段人工指令，不能调用本机Codex、文件脚本或自签审核。先读当前工程与现行稿，不读旧稿替代当前指针。阶段目标：${scopedAuthorData.goal}${sourceVisualGuidance}${recoveredSourceOperation?' 本轮已经完成连续观察，直接使用任务所附的只读回执。':''}${feedbackSource?' 完成本轮后，在最终回复末尾附 <feedback_summary>["位置：用户希望的效果", "另一位置：另一项要求"]</feedback_summary>。用中文归并本次意见的独立修改目标，通常2至5点，每点短句；保留范围、否定和条件，不逐句照抄口语，不添加要求或声称已解决。只用于页面显示，原始意见始终是修改与审核依据。不要为摘要追加模型调用或工具。':''}`)+spokenWritingDirection(task,pictureOnlyRepair,editTargets),
   ...(task.input.humanBlueprintReview&&task.input.authorBackend==='codex'?{localProductionCodex:true as const}:{}),
   host:{signal:teachingAnalysis||referenceSelection||editTargets||authorPictures||firstCopy||storyboardRows?AbortSignal.any([stage.signal,breakdownStop.signal]):stage.signal,
    ...(firstCopy&&task.input.authorBackend==='codex'?{codexDirectTools:true as const}:{}),
    ...(chatSourceFrames?{chatSourceFrames:true as const}:{}),
    ...(picturePairing==='images'?{prepareModelMessages:reusePairedToolFrames}:{}),
    ...(teachingAnalysis?{afterFailure:sourceBreakdownFailures(breakdownStop)}:{}),
    ...(editTargets||authorPictures||firstCopy||storyboardRows?{afterFailure:async(name,args,result,submittedArgs)=>{
     const storyboardWrite=storyboardRows&&name==='edit_asset'&&Object.hasOwn(submittedArgs,'storyboard_row');
     if(!storyboardWrite&&name!=='revise_clipmentor_analysis')return;
     pendingPictureSelections.clear();
     const firstCopyWrite=firstCopy&&copyWrites.includes(String(submittedArgs.action));
     if(!storyboardWrite&&!firstCopyWrite&&!editTargets&&!String((result as {code?:string}|undefined)?.code??'').startsWith('picture_pairing_'))return;
     const request=storyboardWrite?{...submittedArgs,action:'storyboard_row'}:
      firstCopyWrite?{...submittedArgs,id:firstCopy.groupId(submittedArgs)??args.id}:submittedArgs;
     const failure=firstCopyWrite&&result&&typeof result==='object'&&'field' in result&&typeof result.field==='string'
      ?{...result,fields:[result.field]}:result;
     const failures=recordTeachingWriteFailure(task.teachingWriteFailures,task.repairs,task.feedbackUsed,task.stage,editor.revision,request,failure);
     if(!failures)return;
     const stop=stopTeachingWrite(failures);
     if(stop)breakdownStop.abort(stop);
     try{await stage.checkpointTeachingWriteFailure?.(failures);}
     catch(error){breakdownStop.abort(error);throw error;}
     task.teachingWriteFailures=failures;
    }}:{}),
    ...(referenceSelection||editTargets||authorPictures||firstCopy||storyboardRows||selectionRepair?{modelSchema:schema=>{
     if(editTargets&&schema.name==='revise_clipmentor_analysis')return teachingEditSchema(schema,editTargets,authorPictures?.localChoices);
     const selected=referenceSelection?.modelSchema(schema)??schema;
     if(selectionRepair&&schema.name==='revise_clipmentor_analysis')return selectionRepairSchema(selected,selectionRepair);
     if(storyboardRows&&schema.name==='edit_asset')return storyboardRowSchema(selected);
     if(storyboardRows&&schema.name==='read_clipmentor_analysis'){
      const fields=selected.input_schema.properties;
      const part=fields?.boardPart as {enum:string[];description:string};
      const withRows={...selected,input_schema:{...selected.input_schema,properties:{...fields,
       boardPart:{...part,enum:[...part.enum,'draft_rows'],description:part.description+' draft_rows lists the editable rows of the separate creator Storyboard.'}}}};
      return firstCopy ? firstCopySchemaForModel(withRows,inheritedEndings,usesListenerBrief(task),scopedAuthorEvidence,firstCopy.limits) : withRows;
     }
     if(finishPartner&&schema.name==='revise_clipmentor_analysis'){
      const required=inheritedEndings.existing_partner?['action']:['action','narration_ms','meaning_zh'];
      return {...schema,description:partnerGoal,input_schema:{type:'object',properties:{action:{const:'set_picture_plan'},
       narration_ms:{type:'string',minLength:1},meaning_zh:{type:'string',minLength:1}},required,additionalProperties:false}};
     }
     if(firstCopy&&schema.name==='view_asset_frames')return firstCopyFrameSchema(selected,scopedAuthorEvidence);
     if(firstCopy)return firstCopySchemaForModel(selected,inheritedEndings,usesListenerBrief(task),scopedAuthorEvidence,firstCopy.limits);
     if(!writableUnits||schema.name!=='revise_clipmentor_analysis')return selected;
     const prior=selected.input_schema.allOf;
     return {...selected,input_schema:{...selected.input_schema,allOf:[...(Array.isArray(prior)?prior:[]),{
      if:{required:['action'],properties:{action:{enum:copyWrites}}},
      then:{required:['id'],properties:{id:{type:'string',enum:writableUnits}}},
     }]}};
    },resolveReferences:(name,args,id)=>{
     if(storyboardRows&&name==='edit_asset'&&Object.hasOwn(args,'storyboard_row')){
      const failure=storyboardRowInputFailure(args);
      return failure?{args,failure}:{args:{...args,assetId:task.input.sourceAssetId}};
     }
     if(storyboardRows&&name==='edit_asset'&&args.action==='update'&&Object.hasOwn(args,'props')&&!Object.hasOwn(args,'assetId')){
      const resolved=referenceSelection?.resolveReferences(name,args,id)??{args};
      if('failure' in resolved&&resolved.failure)return resolved;
      return {...resolved,args:{...resolved.args,assetId:task.input.sourceAssetId}};
     }
     if(storyboardRows&&name==='read_clipmentor_analysis'&&args.view==='storyboard'&&args.boardPart==='draft_rows'){
      if(Object.keys(args).some(field=>!['view','boardPart'].includes(field)))
       return {args,failure:{error:'回读待写分镜只需 view 和 boardPart。'}};
      storyboardReads.add(id);
      return {args:{view:'storyboard',boardPart:'summary'}};
     }
     if(firstCopy&&usesListenerBrief(task)&&name==='read_clipmentor_analysis'&&args.view==='draft_length')return firstCopy.prepareLengthRead(args,id);
     if(firstCopy&&name==='view_asset_frames'&&firstCopy.isWindowRequest(args))return {args};
     if(finishPartner&&panelScope&&name==='revise_clipmentor_analysis')
      return prepareMissingPartnerEnding(editor.getDoc(),args,taskData.actor,panelScope,task.input.voice,generatedPartnerPicture,inheritedEndings);
     if(firstCopy&&name==='revise_clipmentor_analysis')
      return firstCopy.resolve(args,id,taskData.actor,task.input.voice,referenceSelection?.resolveReferences,
       sentLessons?.find(group=>group.unit_id===firstCopy.groupId(args)));
     if(name==='revise_clipmentor_analysis')args=applyEndingWords(args,inheritedEndings,false);
     if(name==='revise_clipmentor_analysis'&&authorPictures){
      const pairing=authorPictures.resolve(args,editor.getDoc(),savedPictureSelections);
      if(pairing.failure)return pairing;
      args=pairing.args;
      if(pairing.selections?.length)pendingPictureSelections.set(id,pairing.selections);
     }
     return editTargets&&name==='revise_clipmentor_analysis'
      ?resolveTeachingEdit(args,editTargets,editor.getDoc(),task.input.brief,authorPictures?.localChoices)
      :referenceSelection?.resolveReferences(name,args,id)??{args};
    }}:{}),
    maxTurns:Math.max(1,task.input.budget.model-task.attempts.model),deadlineAt:productionWorkDeadline(task),
    normalizeArgs:(name,args)=>name==='load_skill'&&typeof args.limit==='number'&&Number.isSafeInteger(args.limit)&&args.limit>48000
     ?{...args,limit:48000}:args,
    beforeRequest:()=>{
     if(opinionStop)throw opinionStop;
     return stage.effect('model',`author-${task.attempts.model}`,async()=>null).then(()=>undefined);
    },
    execute:async(name,args,id)=>{
     if(firstCopy&&name==='read_clipmentor_analysis'){
      const length=firstCopy.takeLengthRead(id);
      if(length)return length;
     }
     if(firstCopy&&name==='view_asset_frames'&&firstCopy.isWindowRequest(args))
      return firstCopy.inspectWindow(args,stage.signal);
     if(name==='edit_asset'&&Object.hasOwn(args,'storyboard_row')&&!storyboardRows)
      return {error:'原片分镜行只在当前首稿写入入口可编辑。'};
     if(name==='read_clipmentor_analysis'&&storyboardReads.delete(id)){
      storyboardMenu=storyboardRowMenu(editor.getDoc());
      return {rows:storyboardMenu?.choices,instruction:storyboardRowFrameInstruction,status:'storyboard_draft',production_approved:false};
     }
     if(storyboardRows&&name==='edit_asset'&&Object.hasOwn(args,'storyboard_row')){
      const row=(args.storyboard_row as {row?:number}|undefined)?.row;
      const binding=typeof row==='number'?storyboardMenu?.bindings[row-1]:undefined;
      return executeTool(name,{...args,storyboardBinding:binding},id);
     }
     if(name===productionReferenceTool&&referenceSelection)return referenceSelection.list(args.kind as typeof productionReferenceKinds[number],
      Number(args.offset??0),args.timelineId as string|undefined,args.referenceRetry as number|undefined,args.evidenceKind as Parameters<typeof referenceSelection.list>[4]);
     if(name==='revise_clipmentor_analysis'&&authorPictures?.evidenceWriteChangesChoices(args,editor.getDoc()))
      return {error:'本次写稿已按登记证据窗口配对，保留这些组的原片窗口。',code:'picture_pairing_evidence_changed',location:'原片拆解'};
     if(editTargets&&name==='revise_clipmentor_analysis'){
      const prepared=prepareTeachingEdit(editor.getDoc(),args,editTargets,authorPictures?.localChoices);
      if('failure' in prepared)return prepared.failure;
      assertLocalTeachingWrite=prepared.assertWrite;
      try{
       const result=await executeTool(name,prepared.write,id);
       if(result&&typeof result==='object'&&'saved' in result&&result.saved===true){
        recordSavedPictureSelections(id,args,result);
        edits.push(prepared.change);
        task.repairContext={...task.repairContext,teaching_edit:{baseRevision:editBase,revision:editor.revision,changes:edits}};
        return {...result,change:prepared.change};
       }
       return result;
      }finally{assertLocalTeachingWrite=undefined;}
     }
     if(repairScope&&name==='revise_clipmentor_analysis'){
      if(task.stage==='analysis'&&repairScope.balance&&!repairScope.editable.length&&args.action!=='set_source_breakdown')
       return {error:'本轮只允许写入整片主次。'};
      if(copyWrites.includes(String(args.action))&&!writableUnits?.includes(String(args.id)))return {error:'此组已冻结，不能写入。'};
      if(args.action==='set_source_breakdown'){
       if(task.stage!=='analysis')return {error:'口播返修只能沿用已核选题。'};
       if(!args.record||typeof args.record!=='object'||Array.isArray(args.record))
        return {code:'teaching_selection_scope_invalid',error:'请把待修组的局部改动放在 record 对象中。'};
       try{args={...args,record:mergeTeachingRepairBreakdown(repairScope,editor.getDoc(),args.record as Record<string,unknown>)};}
       catch(error){return {code:'teaching_selection_scope_invalid',error:error instanceof Error?error.message:unlocatedTeachingRepair};}
      }
     }
     const result=await executeTool(name,args,id);
     recordSavedPictureSelections(id,args,result);
     if(restructure&&task.stage==='blueprint'&&name==='revise_clipmentor_analysis'
      &&copyWrites.includes(String(args.action))&&(result as {ok?:boolean}|undefined)?.ok===true
      &&writingSelectionDigest(editor.getDoc(),!!creatorDecisions)===teachingDefinition){
      try{await checkpointBlueprintRepair(editor.getDoc(),repairArtifact(),true);}
      catch(error){breakdownStop.abort(error);throw error;}
     }
     if(teachingAnalysis&&stage.checkpointTeachingAnalysis&&name==='revise_clipmentor_analysis'
       &&args.action==='set_source_breakdown'&&(result as {ok?:boolean}|undefined)?.ok===true){
      const draft=editor.getDoc();
      const analysis=draft.clipMentorAnalysis;
      const pending=selectionRepair?pendingSelectionRepair(selectionRepair,draft):[];
      if(pending.length)return {...result as object,pendingSelectionTargets:pending};
      if(isClipMentorAnalysis(analysis)&&analysis.source.asset_id===task.input.sourceAssetId
        &&analysis.points.length&&analysis.blueprint.length&&analysis.evidence.length
        &&analysis.source_breakdown?.review_scope?.kind==='full_source'&&copyPreparationReady(draft)
        &&!teachingPointGaps(baselineSource(draft),draft).length&&await analysisPolicyCurrent()){
       try{await checkpointAnalysis(draft);}
       catch(error){breakdownStop.abort(error);throw error;}
      }
     }
     if(firstCopy&&name==='revise_clipmentor_analysis'&&args.action==='set_copy_candidate'
       &&result&&typeof result==='object'&&'error' in result&&'next_step' in result&&!('issue' in result))
      return {...result,next_step:'核对本组选中的证据、口播和画面安排。仍按首稿工具格式提交，内部绑定由宿主生成。'};
     return result;
    }}});
  authorElapsedMs=Math.round(performance.now()-authorStarted);
  authorModelRequests=task.attempts.model-authorAttempts;
  if(authorPictures)attemptedAuthorPictures=pictureArtifact();
  breakdownStop.signal.throwIfAborted();
  if(opinionStop)throw opinionStop;
  if(panelDraft&&task.stage==='blueprint'&&writingSelectionDigest(editor.getDoc(),!!creatorDecisions)!==teachingDefinition){
   if(restructure)throw Error('teaching_baseline_changed_before_copy');
   const changed=newlyChangedTeaching(baselineSource(doc),baselineSource(editor.getDoc()),doc,rebuild);
   await editor.commit();
   return {artifact:{revision:editor.revision,teaching_baseline_issue:'教学选点在写稿途中改变，需重新核对后再写。',
    ...(changed?{teaching_rebuild:changed}:{})},repair:'blueprint'};
  }
  const recoveredWrite=teachingAnalysis&&run.status==='failed'&&!stage.signal.aborted
   ?recoveredAnalysisWrite(editor.getDoc(),run.events,run.error??'',baselineSource):undefined;
  if(run.status!=='completed'&&!recoveredWrite)throw new Error(run.error??'Author stage failed');
  if(recoveredWrite)await stage.assertCurrent?.();
  captureBlueprintFeedbackSummary(task,feedbackSource,run.events.filter(event=>event.type==='text-delta').map(event=>(event.data as {text?:string}).text??'').join(''));
  let next=editor.getDoc();const analysis=next.clipMentorAnalysis;
  if(repairScope)assertTeachingRepairScope(repairScope,next,task.stage!=='analysis',generatedPartnerEvidence);
  if(!isClipMentorAnalysis(analysis)||!analysis.points.length||!analysis.blueprint.length||!analysis.evidence.length)throw new Error('analysis_stage_incomplete');
  if(editTargets&&repairScope){
   const missing=uneditedTeachingTargets(editTargets,edits);
   if(missing.length)throw Error('teaching_final_narration_repair_no_progress: 点名内容未写入。'+missing.map(target=>target.location).join('、'));
   const saved=await loadOfflineStoredProject(task.projectId);
   if(saved?.revision!==editor.revision)throw Error('production_saved_readback_mismatch');
   return {artifact:{revision:saved.revision,analysisRevision:analysis.revision,runId:run.id,...pictureArtifact(),
    teaching_baseline_digest:teachingDigest,teaching_edit:{baseRevision:editBase,changes:edits,
     frozenGroups:repairScope.groups.filter(group=>!editTargets.some(target=>target.unitId===group.id)).map(group=>group.id),
     inheritedDelivery:deliverySectionsFromDoc(saved.doc).map(section=>section.section_id),
     groups:teachingEditMaterial(saved.doc,editTargets)}}};
  }
  if(task.stage==='blueprint'){
   if(restructure)return await publishBlueprintRepair(next,repairArtifact());
   if(panelDraft){
    const source=baselineSource(next);
    const stale=rebuild?staleRebuiltTeaching(source,next,rebuild,repairScope):[];
    if(stale.length){
     await editor.commit();
     return {artifact:{revision:editor.revision,teaching_baseline_issue:'仍需成组更新讲解和画面：'+stale.join(', ')},repair:'blueprint'};
    }
   }
   if(task.input.panelDelivery){
    const document=await preparePanelAssets();
    if(document.issue){await editor.commit();return {artifact:{revision:editor.revision,blueprint_structure_issue:document.issue,...pictureArtifact()},repair:'blueprint'};}
    next=editor.getDoc();
   }
   try{await prepareProductionBlueprint(next);}catch(error){
    let issue=error instanceof Error?error.message:'';
    if(panelDraft&&issue==='Invalid teaching review packet'){
     const packet=await copyTeachingPacketFromDoc(next);
     const missing=packet.units.filter(unit=>!unit.points.some(point=>point.role==='primary'));
     issue=`blueprint_stage_incomplete:${JSON.stringify(missing.length
      ?missing.map(unit=>({code:'teaching_unit_primary_point_missing',id:unit.unit_id}))
      :[{code:'teaching_review_packet_invalid',id:'analysis'}])}`;
    }
    if(!task.input.humanBlueprintReview||!repairableBlueprintIssue(issue))throw error;
    await editor.commit();
    const saved=await loadOfflineStoredProject(task.projectId);
    if(saved?.revision!==editor.revision)throw new Error('production_saved_readback_mismatch');
    return {artifact:{revision:saved.revision,blueprint_structure_issue:issue,...pictureArtifact()},repair:'blueprint'};
   }
   // Submit the full initial source once after the structural packet is usable,
   // even when the author already completed the draft using local evidence.
   if(panelDraft&&!task.attempts.observation&&!task.sourceObservationUnavailableOperation&&productionSourceObservationAllowed(task)){
    const result=await requestObservation({operationId:operation('initial-source'),maxRequests:1,expectedRevision:analysis.revision},'initial-source') as {ok?:boolean;error?:string};
    if(result.ok!==true&&!task.sourceObservationUnavailableOperation&&task.attempts.observation>0)
     throw Error(result.error??'未取得可恢复的原片观察回执');
   }
  }
  if(task.stage==='audio')await verifyProductionNarrationFiles(next,task.input.voice);
  if(teachingAnalysis){
   const pending=selectionRepair?pendingSelectionRepair(selectionRepair,next):[];
   if(pending.length)throw Error('teaching_baseline_repair_no_progress: 尚未改动 '+pending.join('、'));
   if(!await analysisPolicyCurrent())
    return {artifact:{revision:editor.revision,reason:'review_requirements_changed'},repair:'analysis'};
   const {publicationDoc,revision,artifact}=await checkpointAnalysis(next,recoveredWrite);
   if(!await analysisPolicyCurrent())
    return {artifact:{revision:editor.revision,reason:'review_requirements_changed'},repair:'analysis'};
   editor.context.commands.applyDoc(publicationDoc);
   analysisCopyDigest=teachingDraftPointersDigest(publicationDoc);
   await editor.commit();
   if((await loadOfflineStoredProject(task.projectId))?.revision!==revision)throw Error('production_saved_readback_mismatch');
   return {artifact};
  }
  let editArtifact:Record<string,unknown>|undefined;
  if(task.stage==='edit'){
   const normalized=migrateProjectDoc(next);if(!normalized)throw Error('Invalid saved project');next=normalized;
   const presentation=task.input.panelDelivery?productionTeachingPresentation(next,{apply:styleTeaching()}):{doc:next,units:[]};
   if(presentation.doc!==next){next=presentation.doc;editor.context.commands.applyDoc(next);}
   if(task.input.panelDelivery)assertProductionCanvas(next);
   let executionReport:Awaited<ReturnType<typeof productionExecutionReport>>;
   try{executionReport=await productionExecutionReport(beforeExecution!,next,task.input.voice);}catch(error){
    const diagnostic=executionMappingDiagnostic(error);
    if(!diagnostic)throw error;
    return {artifact:{revision:editor.revision,runId:run.id,execution_validation_error:diagnostic,
     instruction:'上轮草稿未发布。先读现存工程，再针对实际摆放校验指出的差异完成本轮。保留已审计划、稿件或音频。整张已审片尾卡须原样完整显示，按实际组合帧自查。宿主验证并保存后才导出。'},repair:'edit'};
   }
   assertSharedProduction(task,next);assertLocalFeedbackPreservation(beforeExecution!,next,task.repairContext?.final_feedback as Record<string,unknown>|undefined);
   editArtifact={revision:revisionOf(next),analysisRevision:analysis.revision,runId:run.id,
    blueprintReadiness:await productionBlueprintReadiness(next,task.input.voice),executionReport,semantic_quality:'not_certified_by_structure',
    ...(presentation.units.length?{teachingPresentation:presentation.units}:{})};
   await stage.checkpointEditPublication?.({baseRevision:editor.revision,repairEpoch:task.repairs,feedbackUsed:task.feedbackUsed,
    outputDigest:feedbackProjectDigest(next),requirementsDigest:digestValue(policy?.brief.doneCriteria??[]),artifact:editArtifact});
  }
  await editor.commit();
  const saved=await loadOfflineStoredProject(task.projectId);
  if(!saved||saved.revision!==editor.revision
   ||task.stage==='edit'&&feedbackProjectDigest(saved.doc)!==feedbackProjectDigest(editor.getDoc()))
   throw new Error('production_saved_readback_mismatch');
  if(editArtifact){
   if(editArtifact.revision!==saved.revision||feedbackProjectDigest(next)!==feedbackProjectDigest(saved.doc))
    throw Error('production_saved_readback_mismatch');
   return {artifact:editArtifact};
  }
  const blueprintReadiness=await productionBlueprintReadiness(saved.doc,task.input.voice);
  return {artifact:{revision:editor.revision,analysisRevision:analysis.revision,runId:run.id,blueprintReadiness,
   ...pictureArtifact(),
   ...(exemplarRead?{exemplarRead}:{}),
   ...(teachingDigest?{teaching_baseline_digest:teachingDigest}:{}),
   ...(selectedMainPoint&&selectedMainOperation?{teaching_main_point:{pointId:selectedMainPoint,operationId:selectedMainOperation}}:{}),
   semantic_quality:'not_certified_by_structure'}};
 }catch(error){
  if(attemptedAuthorPictures)task.repairContext={...task.repairContext,...attemptedAuthorPictures};
  // A later failure leaves earlier tool commits intact. Keep the draft pointer
  // only when it started current and disk still holds this editor's revision.
  if((task.stage==='audio'||task.stage==='edit'||panelDraft&&task.stage==='blueprint')
   &&task.projectRevision===openedRevision&&editor.revision!==openedRevision){
   const committed=await loadOfflineStoredProject(task.projectId);
   if(committed?.revision===editor.revision)task.projectRevision=editor.revision;
  }
  throw error;
 }finally{await editor.close();}
};

/** Only a host's located native-mapping failure is an execution repair. Review,
 * protected-media and general tool failures cannot be recast as permission. */
export function executionMappingDiagnostic(error:unknown):string|undefined{
 return error instanceof Error&&error.message.startsWith('Actual sequence mapping incomplete: ')?error.message:undefined;
}

/** A host-recorded recovery may READ one exact legacy snapshot. Every write and
 * render still uses the normal portrait guard; this is not a format exemption. */
export function isBoundCanvasReflow(task:ProductionTask,doc:ProjectDoc):boolean{
 const recovery=task.repairContext?.canvas_reflow as Record<string,unknown>|undefined;
 return task.stage==='edit'&&!!task.input.panelDelivery&&!!recovery
  &&recovery.project_revision===task.projectRevision&&recovery.project_digest===digestValue(doc)
  &&recovery.target_width===720&&recovery.target_height===1280;
}

export function assertCanvasReflowPreservation(before:ProjectDoc,after:ProjectDoc){
 const project=(doc:ProjectDoc)=>{const {timelines:_timelines,...rest}=doc;return rest;};
 if(digestValue(project(before))!==digestValue(project(after)))throw Error('canvas_reflow_changed_content_or_assets');
 const strip=(doc:ProjectDoc)=>doc.timelines.map(t=>{
  if(t.id!==before.activeTimelineId)return t;
  const {width:_width,height:_height,fit:_fit,selectedId:_selection,selectedIds:_selections,items,...rest}=t;
  return {...rest,items:items.map(i=>{
   if(i.kind==='audio')return i;
   const {width:_w,height:_h,transform:_transform,props,...fixed}=i;
   const layout=new Set(['fontSize','lineHeight','letterSpacing','textAlign','verticalAlign','width','height','maxWidth','maxHeight',
    'paddingLeft','paddingRight','paddingTop','paddingBottom','padding','paddingX','paddingY','x','y']);
   return {...fixed,...(props?{props:Object.fromEntries(Object.entries(props).filter(([key])=>!layout.has(key)))}:{})};
  })};
 });
 if(digestValue(strip(before))!==digestValue(strip(after)))throw Error('canvas_reflow_changed_timing_copy_or_audio');
}

/** The actual model message is generated from the saved plan, never from a path-only handoff. */
function productionAuthorCriteria(task:ProductionTask,policy:Awaited<ReturnType<typeof productionReviewRequirements>>,doc:ProjectDoc){
 const criteria=policy?.brief.doneCriteria??[];
 const opening=productionOpeningComparison(task,policy,doc);
 const registered=openingComparisonCriterion(criteria);
 return opening&&opening!==registered?[...criteria.filter(entry=>entry!==registered),opening]:criteria;
}
export async function productionAuthorTaskData(task:ProductionTask,doc:ProjectDoc,checked?:{
 policy:Awaited<ReturnType<typeof productionReviewRequirements>>;references:Awaited<ReturnType<typeof teachingReferenceInputs>>;
 firstCopy?:boolean;
 storyboardRows?:boolean;
 localSpeech?:Awaited<ReturnType<typeof productionLocalSpeech>>;
}){
 const spoken=task.stage==='blueprint'?spokenTeachingView(doc,task):undefined;
 if(spoken)doc=spoken.doc;
 if(task.input.panelDelivery&&!isBoundCanvasReflow(task,doc))assertProductionCanvas(doc);
 const policy=checked?checked.policy:await productionReviewRequirements(task.projectId);
 const goal=checked?.firstCopy?firstCopyGoal(task):authorStageGoal(task);if(!goal)throw new Error('production_stage_not_authoring');
 const prepared=['audio','edit'].includes(task.stage)?await currentExecutionPreparation(doc,task.input.voice):null;
 const references=['analysis','blueprint'].includes(task.stage)
  ?checked?.references??await teachingReferenceInputs(doc,boundVisualCriteria(policy),{resolve:resolveUploadFile,hash:sha256File}):[];
 const frozenTopics=['analysis','blueprint'].includes(task.stage)?frozenTeachingTopics(doc,task):undefined;
 const doneCriteria=productionAuthorCriteria(task,policy,doc);
 const openingResults=productionOpeningComparison(task,policy,doc)?.results;
 const creatorRubric=usesCreatorRubric(task.input);
 const phaseOwnedRevisits=task.input.blueprintGeneration?.revisitPolicy==='picture-phases-v1';
 const baseline=doc.clipMentorAnalysis?.source_breakdown;
 const {creatorReference:_registeredCopy,...deliveryBindings}=task.input.panelDelivery??{};
 const writingReference=task.stage==='blueprint'&&task.input.panelDelivery?.firstGlanceWriting?approvedSourcePictures(doc,task):undefined;
 const spokenRule=task.input.blueprintGeneration?.spokenReview;
 const currentVisualDraft=task.stage==='blueprint'&&task.input.blueprintGeneration?.visualReview==='candidate-frames-v1';
 const listenerBrief=usesListenerBrief(task);
 const analysis=doc.clipMentorAnalysis;
 const teachingEvidence=usesBoundTeachingWindows(spokenRule)&&analysis&&['blueprint','analysis'].includes(task.stage)
  ?teachingSourceEvidence(analysis):undefined;
 const visualWindows=analysis&&teachingEvidence?teachingVisualWindows(analysis,teachingEvidence):undefined;
 const sources=listenerBrief&&analysis&&teachingEvidence&&task.input.blueprintGeneration?.authorEvidence==='scoped-source-v1'
  &&hasCurrentTeachingSource(doc,task.input.sourceAssetId)?writingSourceSegments(analysis,teachingEvidence):undefined;
 const relationships=task.stage==='blueprint'?creatorNarrationRelationships(frozenTopics&&'guidance' in frozenTopics?frozenTopics.guidance:undefined):undefined;
 const {teaching_repair_scope:_hostRepairScope,...repairContext}=task.repairContext??{};
 const localSpeech=checked?.localSpeech;
 const data={
   ...(localSpeech?{localSpeech:{...localSpeech,...(localSpeech.status==='machine_transcript_candidate'?{
    source_id:`local-asr:${localSpeech.source_hash}`,instruction:'宿主已登记这条听写来源。仅将看得清、听写与上下文都支持的原话列为候选，source_ids 填此 source_id；不要把机器听写标为人工听审或用户确认。',
   }:{})}}:{}),
  ...(isPanelBlueprintDraft(task)?{objective:policy?.brief.objective??null}:{}),
  evidenceInspection:productionEvidenceInspection(doc,task),task:task.input.brief,stage:task.stage,goal,feedback:task.stage==='blueprint'?task.blueprintFeedback??task.feedback??null:task.feedback??null,
  repairContext:repairContext.repair?{repair:repairContext.repair,revision:repairContext.revision,final_feedback:repairContext.final_feedback??null}:task.repairContext?repairContext:null,
  ...(phaseOwnedRevisits&&['analysis','blueprint'].includes(task.stage)?{revisitPlanning:checked?.firstCopy
   ?'沿用本组已登记的回看目的，按实际播放顺序选画面窗。宿主从保存顺序派生回跳切点。'
   :'每组在 units[].revisit_purpose 用一句话写明观众回去看什么以及为什么值得看。无计划回跳时填 null。原片与讲解段落列表是候选证据，写稿时按实际播放顺序排 phases，宿主据此派生回跳切点。选定的原声窗须落在已登记的原片证据内，可以只播其中一部分。'}
   :!phaseOwnedRevisits&&task.stage==='analysis'?{legacyRevisits:
    '需要登记回看时，revisits 每条用 {from_segment_id,to_segment_id,reason}，选择本组实际原声和讲解证据段。'}:{}),
  ...(task.stage==='analysis'&&task.input.blueprintGeneration?.analysisRegistration==='source-breakdown-v1'
   &&!doc.clipMentorAnalysis?.source_breakdown&&!doc.clipMentorAnalysis?.points.length&&!doc.clipMentorAnalysis?.blueprint.length
   ?{analysisRegistration:'先登记原片证据。首次用 set_source_breakdown 一次提交 segments、points、units，代码会生成教学发现和蓝图的兼容索引。append 只登记商品、原片证据和听写。teaching_basis.evidence_ids 选本点原片证据编号。teaching_basis.exemplar 填原则 ID，creator_quality.analogy.entry 填范例卡 ID。'}:{}),
  ...(task.input.panelDelivery&&(task.stage==='blueprint'||task.stage==='edit'&&!task.sharedProduction?.prepared
   &&!task.repairContext?.final_feedback&&!isBoundCanvasReflow(task,doc))?{teachingPhasePalette:{original:stageCuePalette(undefined,'original'),explanation:stageCuePalette(undefined,'explanation')},teachingPresentation:task.stage==='blueprint'
   ?(phaseOwnedRevisits
    ?'证据窗保留为事实记录。示范压缩时在 phases 的 original 阶段写实际原声窗，由宿主同步。'
    :'证据窗保留为事实记录。需要压缩示范时用 original_playback:{mode:"selected_cuts",ranges,purpose} 登记实际原声选段，和 original 阶段保持一致。')
    +'选能讲清关系的展示顺序和大小：若细节看不清，先放大；若比较依赖同屏，先保留共同参照。读图停留交代看哪里、读出什么，按需要选择近景、标注或压缩口播。'
    +(creatorRubric?'阶段条和静帧按 creatorEditRubric 登记。':checked?.firstCopy
     ?'阶段样式由宿主应用，按工具说明填写每个阶段的提示。'
     :'用 viewer_stage_cues.layout 交接本片已认可的样式；选用贯通顶栏时填 placement:"top_strip"、可选 height_fraction。没指定颜色时用 teachingPhasePalette。')
   :'按已审原声选段和回看顺序执行。用近景、随口播出现的提示或局部放大交代读图重点。若口播逐处点名，切到被点名的部位或突出对应的格；只总结共同拍法时，用清楚的各处画面和短标举例，给总览单独的读图任务。大图与总览复用同一短标，标题、字幕和提示留出位置，保证画面主体不被盖住。仅在 viewer_stage_cues.layout 选 top_strip 时宿主应用贴顶通栏；其他版式照本片的配色和位置。用 view_timeline_frames 抽查原声切讲解、一个关键局部及总览或对照的进出点，在手机大小看字幕、焦点和留白，随后连实际配音听一次，逐词对位和听感未验时标明。'}:{}),
  ...(creatorRubric&&task.stage==='blueprint'?{creatorEditRubric:
   (checked?.firstCopy?'宿主应用顶部阶段条，按首稿工具说明提交阶段提示和讲解细节。'
    :'每组在 viewer_stage_cues.layout 用 placement:"top_strip"，省略色值即可用默认色。为定格在本句 context_source_ranges 登记源时点，purpose 对应本句的 labels 短标或对应中文标。')
   +'原片用标准蓝底白字，讲解用标准暖金底深棕字。短标指出实际要看的对象，阶段标题和同文字幕不作标注。'
   +(listenerBrief?'需要称呼买家时用 pembeli。':'用 pembeli 指买家。')
   +(usesReplayEditing(spokenRule)?'':'口播以简明第三人称解释取舍。')
   +(task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
     ?'每组优先用一两句讲清拍法与效果，必要的说明可以保留。'
     :'每组不超过两句。')+'实配时长、画面覆盖及可读性沿用成片复核。'
  }:{}),
  ...(task.input.panelDelivery?.creatorQuality==='v1'&&['analysis','blueprint'].includes(task.stage)?{
   ...(listenerBrief&&(checked?.firstCopy||task.repairContext?.teaching_repair_scope)&&doc.clipMentorAnalysis?.source_breakdown?.creator_quality?.balance
    ?{filmEmphasis:doc.clipMentorAnalysis.source_breakdown.creator_quality.balance}:{}),
   ...(!listenerBrief?{creatorQuality:creatorAuthorInstruction(doc,creatorConfirmedDecisions(doc,task),relationships,creatorRubric,usesThreeTeachingLayers(spokenRule))}:{}),
   creatorQualityFindings:task.repairContext?.creator_quality_findings,
  }:{}),
  ...(task.stage==='blueprint'&&task.repairContext?.narration_repair_findings?{narrationRepair:{
   findings:task.repairContext.narration_repair_findings,
   instruction:'对照现行口播和独立审核，逐项修正列出的口播及其同文字幕，核对当句回看是否仍匹配。保留已核选题、未点名的教学组和片头片尾。版本号、标题和短标的改动不能代替口播修订。'} }:{}),
  ...(['analysis','blueprint'].includes(task.stage)?{teachingPurpose,sourceClosing:sourceClosingPolicy(frozenTopics,doc)}:{}),
  ...(task.input.panelDelivery?.firstGlanceWriting&&['analysis','blueprint'].includes(task.stage)?{narrationBrief:{
   ...(!listenerBrief&&usesThreeTeachingLayers(spokenRule)?{questions:teachingLayerQuestions}:{}),
   groups:firstGlanceWritingUnits(baseline,task.input.panelDelivery?.blueprintQuality==='v1')
    .filter(group=>!checked?.firstCopy||!visualOnlyTeachingUnit(baseline?.units.find(unit=>unit.unit_id===group.unit_id)))
    .map(group=>{
    const unit=baseline?.units.find(unit=>unit.unit_id===group.unit_id);
    if((!currentVisualDraft&&task.stage!=='analysis')||!unit)return group;
    const points=spoken?.primaryPoints(unit)??primarySpokenPoints(baseline!,unit);
    const confirmedDecision=unit.teaching_selection?.creator_quality?.confirmed_decision_id;
    const reference=writingReference?.groups.find(item=>item.confirmedDecisionId===confirmedDecision);
    const confirmedSpoken=[...new Set(reference?.phases.flatMap(phase=>phase.narration?[phase.narration.text]:[])??[])];
    if(listenerBrief){
     const {filming_choice,...listener}=group;
     const {differences,boundaries}=groupTeachingLayers(baseline!,unit,visualWindows,true);
     const requiredRelationship=confirmedDecision&&relationships?.get(confirmedDecision);
     const segmentIds=new Set([...unit.original_segment_ids,...unit.explanation_segment_ids]);
     const sourceSegments=sources&&Array.from(segmentIds).flatMap(id=>sources.get(id)??[]).sort((a,b)=>a.range[0]-b.range[0]);
     const registrationIssues=spokenRegistrationGaps(unit,points);
     const choice=filming_choice??unit.teaching_selection?.decision;
     const learnerDecision=checked?.firstCopy&&points.length ? unit.teaching_selection?.creator_quality?.next_decision : undefined;
     const pictureOwnsRecognition=!!(confirmedDecision && frozenTopics && 'reviewViews' in frozenTopics
      && frozenTopics.reviewViewsDecisionId===confirmedDecision && (frozenTopics.reviewViews?.length??0)>1);
     const scopedFirstCopy=checked?.firstCopy && task.input.blueprintGeneration?.authorEvidence==='scoped-source-v1';
     const editorOwnsSelectionReason=pictureOwnsRecognition || scopedFirstCopy;
     const subject=firstCopyLesson(unit,points,requiredRelationship,confirmedSpoken,editorOwnsSelectionReason);
     // The spoken relationship and question are already in the brief. Only send distinct visual guidance alongside them.
     const firstGlance=scopedFirstCopy && listener.first_glance===requiredRelationship ? undefined : listener.first_glance;
     const distinctDecision=learnerDecision && !(scopedFirstCopy && points.some(point=>point.teaching_question===learnerDecision));
     return {...listener,...subject,first_glance:firstGlance,...(distinctDecision?{teachingDecision:learnerDecision}:{}),
      ...(registrationIssues.length?{registrationIssues}:{}),...(sourceSegments?{sourceSegments}:{}),
      picturePlan:{choice,...(editorOwnsSelectionReason?{omission_loss:unit.teaching_selection?.omission_loss}:{}),
       focus:unit.teaching_selection?.creator_quality?.still_focus,evidence:differences,boundaries}};
    }
    return {...group,...(usesThreeTeachingLayers(task.input.blueprintGeneration?.spokenReview)?{layers:groupTeachingLayers(baseline!,unit,visualWindows)}:{}),originalSale:points.map(point=>({buyerQuestion:point.buying_concern,productClaim:point.teaching_basis?.selling_point})),
     creatorLesson:{shotChoice:group.filming_choice,takeaway:group.first_glance,...(confirmedSpoken.length?{confirmedSpoken}:{}),
      evidence:points.map(point=>({method:point.teaching_basis?.method,whatItShows:point.teaching_basis?.connection,limit:point.teaching_basis?.claim_limit}))}};

   }),
   ...(!listenerBrief&&task.input.panelDelivery?.blueprintQuality==='v1'?{compositionRule:
    '每组选中的 teaching_selection 分开写 decision（她怎么拍，20 字以内）、first_glance（达人一眼得到什么）、omission_loss（删掉会损失什么）。按本片可见证据写。凡例只用于借鉴判断方法。逐部位讲解的每个短标都要有自己可见的原片窗；静帧写明定格，现场动作和结果用可证明的连续窗。'}:{}),
   instruction:listenerBrief
    ?(sources
     ?'first_glance 和 buyerQuestions 说明本组用途，picturePlan 用来核实画面能支撑哪些话。要断言两件东西是同一实物、两个人在同一处或当时说了什么，须有对应的原片依据。sourceSegments 分列各段画面、屏字、原声和声音的分析笔记。machineTranscripts 是机器听写，registeredClaims 保留原状态，model_av_note 是模型视听记录。缺记录或 unknown 表示尚未核到。镜头安排写在画面计划。有 requiredRelationship 时用本组马来语说清，并选出承载关系的句子。'
     :'first_glance 是听完这组该得到的发现。buyerQuestions 给出原片想回答的问题，picturePlan 供编辑选窗和核实事实。用眼前能辨认的对象和差别支撑口播，镜头如何执行记在画面安排。有 requiredRelationship 时，在本组马来语讲清这个关系，按保存工具选承载它的现行句。原片仅支持观察时，保持这个限度。')
    :task.input.panelDelivery?.blueprintQuality==='v1'
    ?task.stage==='analysis'
      ?(task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
       ?'先在 originalSale 归纳原片要回答的购买疑问。在 creatorLesson 区分原作者给了什么镜头、这个镜头能教达人作哪个拍摄选择。用本组主讲点的 teaching_basis.connection 写 first_glance。多个画面承担不同任务时，分别说清看哪里、用来判断什么。若开场先给结果、后面才认出商品或比较不同选项，沿原片先后找到引出问题、揭晓商品和建立选项参照的画面。只保留整条判断实际依赖的窗；后面的试色或使用结果不能顶替前面的认品或选项参照。对照时区分被比较的对象与共同参照。原片只能让人尝试观察时，保留这个限度。'
       :'先按原片为每组选定拍法、效果和删去的损失。')+'拆解原片钩子时，在本组 teaching_selection.hook_curiosity 写 {point_id,question} 指向本组主讲。sequence_segment_ids 仅用于至少两个不同片段的先后关系。'
      :'先从本组原片选能兑现 decision 和 first_glance 的画面，再写本组口播。先确认在所选窗里观众该看哪里、具体能看懂什么；把示范、过渡与结果分开判断。'
       +(task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
        ?(task.input.blueprintGeneration?.spokenReview==='three-layers-v4'
          ?'originalSale 与 creatorLesson 是给编辑的选镜依据。把回放中有用的发现讲给达人听。'
          :'originalSale 说明原片怎样卖货。讲解写 creatorLesson：原作者选什么镜头，观众因此能判断什么。')+'买家的问题解释选镜的用处；产品用法或商业条件只作原片背景。原片只支持查看时保留这个边界。若一句讲两个镜头各自让人看懂什么，讲解回看要分别给出这两个对象；只在原声段出现不算已经对上本句。用原片核对每个窗口进出点，已切到下一对象的帧留给对应的句或组。':'')
       +(checked?.firstCopy?'按首稿工具提交画面和短标。':'用现有 picture、context_source_ranges 和短标交接。')
       +'选题变更走现有独立核验。'
    :task.stage==='analysis'
    ?'在各有主讲口播的组选题 teaching_selection.first_glance 写一条白话，讲她怎么拍、达人一眼得到什么。确实拆解原片钩子时，在 teaching_selection.hook_curiosity 写 {point_id,question}，指到本组负责钩子的主讲点。'
    :'直接从已核 first_glance 写马来语。hook_curiosity 只负责留下这个具体问题，讲解兑现拍法和效果。返修用审核定位哪句话漏了这个意思，先替换弱句，避免把审核备注、部位或动作清单写进口播。改选题走现有分析和独立核验，写稿时不改卡迁就返修。'
  }}:{}),
  ...(task.input.panelDelivery?.selectionPolicy==='v1'&&['analysis','blueprint'].includes(task.stage)
   ?{teachingSelectionContract:'v1'}:{}),
  ...(frozenTopics?{selectionAdvice:sourceTeachingAdvice(frozenTopics,doc,task),
   selectionAdviceInstruction:'selectionAdvice 来自本任务已登记的声明，直接用作分析输入。已确认决定和事实边界保留，声明本身无需写入证据。每个教学点引用本点最能说明拍法的真实依据，分别交代各镜头能证明什么。新发现可作选题建议。收尾按 sourceClosing 处置。'
    +'若给出 approvedPictures，使用当前 sourceAssetId 回看对应窗，先看旧稿让观众看哪里、为什么能看懂，再决定本版画面。可以换同源片段；在现有画面计划里交代替代窗怎样保住读图任务。档案说明是取舍参考，不能替代对当前画面的核对。'
    +('reviewViews' in frozenTopics&&frozenTopics.reviewViews?.length?
     '同一组正式画面须覆盖 requiredReviewViews。给每处选所登记证据内的实际窗，用 labels、labels_zh 保存同一对短标。'
      +(checked?.firstCopy?'动态示范直接选用本组 required_views 给出的窄窗作为讲解主窗，同时用同一编号在 detail 绑定本句短标。需要定格时从 detail_only:still 选择实际原帧。':'在该句对应 phase.context_source_ranges 的 purpose 明确写该短标。')
      +'不同部位分别登记。不能把动作照片写成连续播放。':'')}:{}),
  ...(task.sharedProduction?.prepared?{sharedBody:{end_frame:task.sharedProduction.endFrame,
   instruction:'片头和教学主体已从同批另一版本复用，实际时间线中此前的画面、音频、字幕和样式全部保持。只为本版本补齐片尾，不能重新剪主体、重复配同文音频或改动前段。'}}:{}),
  ...(doneCriteria.length?{doneCriteria}:{}),
  ...(references.length?{teachingReferences:{references,
   instruction:'按 sectionId 定位教学组（时间线 ID 表示全部组）。用 view_asset_frames 按 reference.assetId 和 seconds 查看指定参照，再回看本片证据。先确定它改变了本组哪项选材或讲解安排，把该取舍写进现行计划和实际稿；参照只供比较。组尚未建立时按原始要求建立该组，不能改指其他组。'} }:{}),
  ...(task.input.panelDelivery?.editorialPolicy==='exemplar-v1'&&['analysis','blueprint'].includes(task.stage)?{
   teachingSelection:task.input.panelDelivery.selectionPolicy==='v1'
    ?task.stage==='analysis'
     ?'用 planning.md 的选题方法对比候选，用 source_breakdown 回读盘点提示 teaching_selection_gaps。本阶段登记选题基线。'+comparisonSelectionReview
     :'沿核验过的决定及各自源窗写句。用 current_copy 回读 teaching_replay_risks，明确需要实测或补参照的地方。'
    :task.stage==='analysis'
    ?'先按证据盘点完整原片的表达选择和对应的买家顾虑，再从有出处的卖点里选值得达人学的单元。比较最强的另一个讲法：如果选它，达人会少学或多学哪个决定？选中这条主线后，他拍同类内容时具体会改哪一步？各组怎样一起解释这个决定，哪些只作支持？根据选中的单元概括本片可学的价值，把决定、可回读的取舍及放弃备选的损失写进现有主讲点 coverage.reason，买家多得到的具体判断依据写进 teaching_basis.connection。区分创作者给出结论和让买家根据演示判断；按 sourceClosing 处理收尾。动作观察只为判定证据能否成立；本阶段只存选题基线，不写口播、字幕或逐句选材。'
    :'先按核验通过的选题说明每组需要保住的证据：静态细节、完整动作及结果、共同参照或套装与价格。先估保留这些信息所需的最短完整时段，再找逐句窗口。设想换成最接近的另一段会少哪一项判断；实际解释画面保住这个关系。原声给事实和反应，讲解说明拍法为什么有用，短标指向判断对象。优先合理回看。画面能交代的细节让画面承担，压缩口播时保留拍法成立的条件和具体效果。仍无法承载就说明缺口。普通做法与她的差异、声画配合、同框比较、先后承接可按实际证据组织。',
   ...(!listenerBrief?{teachingExemplars:(usesThreeTeachingLayers(task.input.blueprintGeneration?.spokenReview)?'按三问分析。选题明确要比较同类时，才登记 teaching_basis.category_comparison，绑定实际可见证据，缺参照时写明待核。每组选一个达人可复用、能帮助观众理解商品的决定。':'')+(spokenRule==='three-layers-v5'?'用法示范的 teaching_question 登记达人怎样让自己的观众学会一个能跟做的用法；拍摄和剪排是支持它的手段。其他组按原片的认品、比较或判断问题登记。':'每个 source_breakdown.points 的 teaching_question 说明为什么这个拍法帮助买家判断。')+'teaching_basis={selling_point,evidence_ids,method,connection,must_capture,claim_limit,exemplar,difference}；证据来自本点关联的原话候选或可见动作，范例资料只供思考。exemplar 登记本片证据适用的 principle ID，difference 说明本片成立条件与范例的差异，或说明为何本片不宜套用范例做法。清楚的听写候选可以支持原话转述，但注明未听审。纯画面例外须在 coverage.reason 说明为什么成立。',
   exemplarApplication:task.stage==='analysis'
    ?'在现有 difference 里写明借用的推理、本片的原片依据和它改变的具体教学取舍。无法迁移时交代本片缺少的成立条件。'
    :'逐主讲点回读已保存的 connection 和 difference。实际马来语口播须教出改变的拍摄决定及其作用；借用范例的推理时，用本片证据来讲。同组 S1 只从现行口播引出这个决定。纯画面教学沿用它的专用承载检查。'}:{}),
   ...(openingResults?{openingResultsInstruction:
    `马来语口播及同文字幕按同款前提、成绩提问、一次邀请的顺序。成绩用 ${openingResults.views} tontonan、${openingResults.units} unit terjual、Revenue ${openingResults.revenue}。不上创作者人数前提。收入不写佣金或商品 GMV。`,
    ...(task.input.panelDelivery?.blueprintQuality==='v1'?{openingPerformanceHeadline:openingPerformanceHeadlines(openingResults),
     openingPerformanceCardRule:'成绩截图阶段用 openingPerformanceHeadline 的三行作为 layout.headline，三项各占一行。'}:{})}:{})
  }:{}),
  ...(task.stage==='blueprint'&&task.input.panelDelivery?{deliveryRequirements:{
   ...(!task.feedbackUsed?{confirmedEndingSpeech:inheritedEndingWords(doc,task.input)}:{}),
   ...deliveryBindings,
   newContactEvidenceId:panelEndingEvidence('new_contact',[task.input.panelDelivery.ctaAssetId]).evidence_id,
   ...(partnerStoryboardRequired(task.input.panelDelivery)?{partnerEndingPicture:panelPartnerPicture(doc,task.input.panelDelivery,await currentCreatorDocument(doc))??null}:{}),
   ...(task.input.panelDelivery.audience==='new_contact'?{}:{storyboardAssetId:panelStoryboardAsset(doc,await currentCreatorDocument(doc))?.id??null,
   storyboardDocument:{source_sha256:doc.clipMentorAnalysis?.source.sourceContentHash,
    instruction:checked?.storyboardRows
     ?'用 read_clipmentor_analysis 的 view=storyboard、boardPart=draft_rows 查看分镜行。通过 edit_asset 的 storyboard_row 逐行保存镜头动作与马来语信息。'
      +storyboardRowFrameInstruction+' 已完成行直接沿用。需要改变分段时可用原整份分镜格式。没有可回读的连续原话回执时只写实际所见。宿主在完整分镜可生成后返回本片文档与已合作片尾素材。'
     :'原片 Storyboard 是另一个交付文档，不是教学蓝图。用原片证据整理逐段的镜头动作说明与原片信息，按三列 PDF 组织，不交零散听写或空白动作栏。若 storyboardAssetId 缺失，先用现有 edit_asset 更新 sourceAssetId，props 仅写 clipmentorCreatorStoryboard:{source_sha256,rows:[{source_range_seconds:[起,止],source_frames:[已核原帧],shot_ms:马来语客观动作说明,information_ms:马来语原片信息整理,visible_evidence_ids:[可见证据],claim_evidence_ids:[原话证据]}]}。各行连续覆盖完整原片，每行用半开区间内的 1–2 个原帧，至少一帧须能回读为本行所用的每条本地可见证据的支撑帧。没有可回读的连续视听原话回执时，claim_evidence_ids 保持空数组，信息栏只写实际所见；本机听写候选仍可用于蓝图的原话证据。工具会返回本片文档封面资产ID，再将它绑定到已合作片尾；不新增配音或模型调用步骤。'}}),
   instructions:(task.input.panelDelivery.audience?`本次只制作 ${task.input.panelDelivery.audience}，保留一个 performance_opening 和该达人阶段的一个 creator_invitation。`:'在现行 picture_plan.delivery_sections 登记一个 performance_opening 和两个 creator_invitation，分别使用 section_id new_contact、existing_partner。')+'每段各有独立 line_id、马来语口播、同文字幕、中文、图片绑定和对应证据。'+
   '交付段与正文句字段不同。交付段用嵌套 line:{line_id,narration_ms,caption_lines,meaning_zh,labels:[]}。picture.description 必填，voice:{provider,voiceId,speed:1}。分两次保存：先逐组补正文 phases，再用现行计划增补交付段。'+
   '片头用本片已确认的成绩和同款提问引出拍法。picture.layout={kind:original_underlay,source:{asset_id,src,sha256},range:[原片起止秒],shade:0.63,show_sales:布尔,headline:[成绩标题各行],transition:[同款提问和邀请看拍法各行]}。用本片原片压暗铺底、同款提问、接清晰原片。浮层每行不超过 '+openingMaxLineCharacters+' 字符；口播和字幕保持完整。只有冻结 salesEvidenceId 时，绑定 salesAssetId 作成绩前景并引用该证据；否则 picture 用 productAssetId 作商品身份证据，show_sales=false，headline=[]，不上商品静图或未确认数字。新建联 picture 用 ctaAssetId，evidence_ids 引用 newContactEvidenceId，默认 layout={kind:recruitment_card,poster:{asset_id:ctaAssetId,src,sha256:ctaAssetHash}}，原海报整图等比适配，不自制替代卡。只有本项目原话明确要求分裁时才用 product_commission，保留商品与佣金同屏及素材身份。参照只比较构图，不作为上屏素材或本项目业绩事实。'+newContactNarrationPurpose+
   (partnerStoryboardRequired(task.input.panelDelivery)
    ?'已合作版用 partnerEndingPicture 的 asset_id、src、sha256 和 layout 登记现成同屏图并保留独立 PDF 槽。首次未准备时，先保存本片的原片 Storyboard；根据工具返回的 partnerEndingPicture 和 partnerEndingEvidenceId 登记。证据要绑定这张合成图和实际来源，不补写未经确认的事实。'
    :task.input.panelDelivery.audience==='new_contact'?'':'制作已合作版本时，用 storyboardAssetId 展示并交本片原片拍摄参考。')+
   '邀请到货后按自己的风格开拍。将原话中文和阶段标识中文分别登记。证据只引用核实的素材及其实际用途。'+
   (task.input.panelDelivery.editorialPolicy==='exemplar-v1'?'本次新建联使用 recruitment_card，保留上传 CTA 原图整张，不得分裁；核商品和已确认佣金在完整画面可辨。':'')
  }}:{}),
  voice:task.input.voice??null,sourceAssetId:task.input.sourceAssetId,revision:doc.clipMentorAnalysis?.revision,
  frozenBlueprint:prepared?.view??null,blueprintReadiness:prepared?.readiness??await productionBlueprintReadiness(doc,task.input.voice),
  actor:{operator:'task_operator',executor:'builtin_api_agent',instruction:task.input.brief,identity:'local_declared_not_authenticated'}};
 if(!listenerBrief||!data.narrationBrief)return data;
 // Keep each group's existing visual brief alongside the writing task, outside its spoken lesson.
 const pictures=data.narrationBrief.groups.flatMap(group=>'picturePlan' in group&&group.picturePlan
  ?[{unit_id:group.unit_id,first_glance:group.first_glance,teachingDecision:group.teachingDecision,picturePlan:group.picturePlan}]:[]);
 const lessons=data.narrationBrief.groups.map(group=>{
  if(!('picturePlan' in group)||!group.picturePlan)return group;
  const {first_glance:_example,picturePlan:_pictures,teachingDecision:_suggestedShot,...lesson}=group;
  return lesson;
 });
 const pictureCriteria=visualDoneCriteria(data.doneCriteria??[]);
 return {...data,doneCriteria:data.doneCriteria?.filter(item=>!pictureCriteria.some(criterion=>criterion===item)),
  teachingPresentation:{groups:pictures,selectionAdvice:data.selectionAdvice,
   teachingReferences:data.teachingReferences,...(pictureCriteria.length?{doneCriteria:pictureCriteria}:{})},
  selectionAdvice:undefined,teachingReferences:undefined,
  selectionAdviceInstruction:undefined,teachingPhasePalette:undefined,teachingSelection:undefined,
  creatorEditRubric:undefined,narrationBrief:{...data.narrationBrief,instruction:undefined,groups:lessons}};
}

/** Completion probe, not an approval: missing audio falls through to normal authoring. */
export async function savedProductionAudioReady(doc:ProjectDoc,voice?:{provider:string;voiceId:string}){
 const gate=await checkCopyProduction(doc,'clipmentor');
 if(!gate.allowed)throw new Error('Current review no longer authorizes audio');
 try{return (await verifyProductionNarrationFiles(doc,voice)).length>0;}catch{return false;}
}
