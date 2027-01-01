import type {BlueprintBinding} from '../../shared/clipmentor-blueprint-mode';
import type {DirectorPlanSummary} from './director-plan-types';
import type {StoryboardReviewFailure} from './v2-storyboard-review';
import type {ProductionRepairContext} from './production-repair-state';
import type {ProjectDoc} from '../../src/editor/types';
import type {AnalysisEvidence} from '../../src/clipmentor/analysis';
import type {ProjectStoreRequest} from '../../shared/project-store-transport';
import type {HandoffPolicy,OpeningComparisonCriterion,parseProductionSourceCriteria} from '../../shared/clipmentor-handoff';
import type {ReviewApiConfig} from './copy-review-api';
import type {BlueprintDirectionRequest} from './production-blueprint-choices';
import type {BlueprintOpinionRecord} from './production-blueprint-opinions';
import type {CreatorConfirmedReference} from './production-creator-quality';
import type {EditorDecisions} from './production-editor-groups';
import type {EndingRequests} from './production-ending-copy';
import type {ProductionGeneration} from './production-generation';
import type {BlueprintReviewRecord} from './production-panel-review';
import type {TeachingWriteFailures} from './production-teaching-edits';

export type EntryPreconditions=Extract<ProjectStoreRequest,{operation:'agent-runtime-write'}>['entryPreconditions'];

export type ProductionAudience='new_contact'|'existing_partner';
export type ProductionStage = 'analysis' | 'blueprint' | 'copy_review' | 'audio' | 'edit' | 'export' | 'self_check';
export type EffectKind='model'|'review'|'observation'|'tts'|'render'|'preview_review';
export interface EditPublication {
 baseRevision:string;outputDigest:string;requirementsDigest:string;repairEpoch:number;feedbackUsed:boolean;
 artifact:Record<string,unknown>;
}
export interface TeachingAnalysisPublication {
 baseRevision:string;revision:string;repairEpoch:number;inputDigest:string;outputDigest:string;artifact:Record<string,unknown>;
 analysis:NonNullable<ProjectDoc['clipMentorAnalysis']>;
}
export interface BlueprintRepairPublication {
 baseRevision:string;revision:string;repairEpoch:number;scopeDigest:string;outputDigest:string;artifact:Record<string,unknown>;
 analysis:NonNullable<ProjectDoc['clipMentorAnalysis']>;
}
export type FrozenTeachingBrief={instruction:string;objective?:string;feedback?:string;doneCriteria?:string[];sourceAdviceSeparated?:true;
 confirmedGroups?:Array<{id:string;decision?:string;firstGlance?:string;points:Array<{id:string;question:string;boundary?:string;treatment:string}>}>};
type OriginalEffectKind=Exclude<EffectKind,'preview_review'>;
type EffectCounts=Record<OriginalEffectKind,number>&Partial<Record<'preview_review',number>>;
export interface ProductionInput extends BlueprintBinding {
 projectId:string;sourceAssetId:string;product:{name:string;category:string};brief:string;
 openingComparison?:OpeningComparisonCriterion;
 doneCriteria?:ReturnType<typeof parseProductionSourceCriteria>;
 sourceClosingRegistration?:true;
 author:ReviewApiConfig;reviewer:ReviewApiConfig;
 voice?:{provider:string;voiceId:string};
 humanBlueprintReview?:true;
 gatewayRecovery?:'bounded'|'none';
 blueprintGeneration?:ProductionGeneration;
 /** Internal, first-pass comparison only. The workbench does not set it. */
 authorPicturePairing?:'text'|'images';
 panelDelivery?:{productAssetId:string;productAssetHash:string;salesAssetId?:string;ctaAssetId:string;ctaAssetHash:string;
  endingNarrationRequests?:EndingRequests;bookends?:'layered-v1';partnerEnding?:'product_storyboard_pdf';editorialPolicy?:'exemplar-v1';selectionPolicy?:'v1';firstGlanceWriting?:true;blueprintQuality?:'v1';creatorQuality?:'v1';creatorReference?:CreatorConfirmedReference;salesAssetHash?:string;salesEvidenceId?:string;salesEvidenceSha256?:string;audience?:ProductionAudience};
 authorBackend?:'codex';
 reviewerBackend?:'codex';
 budget:EffectCounts&{maxElapsedMs:number;maxRepairs:number;routine?:EffectCounts;firstPassOnly?:true};
}
export interface BlueprintRequest {
 incompleteFirstAttempt?:true;requestedModel?:string;modelVersion?:string;bodySha256?:string;ttftMs?:number;usage?:Record<string,number>;finishReason?:string;
 phase:'cutplan'|'mentor'|'final'|'translation'|'notes'|'draft'|'review'|'polish'; route:'text'|'r2'|'inline_video'|'inline_audio'|'frames';
 requestId:string; attempt:number; startedAt:string; elapsedMs?:number; status?:number;
 outcome:'pending'|'cancelled'|'timeout'|'http_error'|'unsupported_media'|'invalid_payload'|'response_parsed'|'request_failed';
}
export interface ProductionTask {
 endingEdit?:{audience:'existing_partner'|'new_contact';ms:string;zh:string;revision:string;localCheckAt:number};
 directorPlanSummary?: DirectorPlanSummary;
 productionChild?:{projectId:string;taskId:string;audience:ProductionAudience};
 productionChildren?:Array<{projectId:string;taskId:string;audience:ProductionAudience}>;
 sharedProduction?:{projectId:string;taskId:string;prepared?:true;endFrame?:number;digest?:string;workStartedAt?:number};
 blueprintCheckpoint?:import('./v2-stage-checkpoints').BlueprintCheckpoint;
 blueprintDraftRetry?:{priorOperationId:string;originalName:'blueprint-v2'|'blueprint-v2-revise-copy';
  effectName:'blueprint-v2-retry-1';authorizedAt:number};
 editUsage?:{turns:number;usageEvents:number;toolCalls:number;toolFailures:number;inputTokens:number;outputTokens:number};
 previewReviewRetry?:{operationId:string;priorOperationId:string;renderId:string;videoSha256:string;reason:string;authorizedAt:number;readOnly?:true;chargeConfirmed?:true};
 sourceObservationContinuation?:{priorOperationId:string;analysisRevision:number;reason:string}&(
  {operationId:string;localEvidence?:never}|{operationId?:never;localEvidence:Array<{segmentId:string;evidence:AnalysisEvidence}>});
 blueprintApproval?:{sourceProjectId:string;sourceTaskId:string;sourceRevision:string;digest:string;requirementsDigest:string;requirements?:HandoffPolicy;teachingBrief?:FrozenTeachingBrief;confirmedTeachingDigest?:string;openingPictureAdjustment?:{before:string;after:string};confirmedAt:number};
 blueprintReview?:BlueprintReviewRecord;
 blueprintRequests?:{direction?:BlueprintDirectionRequest;final?:{offeredAt:number}};
 operatorPauseAcknowledged?:string;
 finalAcceptance?:{renderId:string;watched:true;malayReviewed:true;confirmedAt:number};
 version:1;taskId:string;projectId:string;input:ProductionInput;stage:ProductionStage;
 status:'queued'|'running'|'blocked'|'awaiting_blueprint'|'awaiting_review'|'completed'|'cancelled';
 blueprintFeedback?:string;
 editorDecisions?:EditorDecisions;
 blueprintOpinions?:BlueprintOpinionRecord;
 blueprintOpinionNotes?:BlueprintOpinionRecord;
 blueprintFeedbackEpoch?:number;
 blueprintFeedbackRevision?:string;
 blueprintFeedbackUnitIds?:string[];
 blueprintFeedbackRepair?:number;
 manualBlueprintRepairs?:number;
 blueprintFeedbackSummary?:{sourceDigest:string;points:string[]};
 previousBlueprintTeaching?:{revision:string;selection?:string;narration?:string};
 executionGenerations?:Array<ProductionGeneration&{loadedCreatorRules?:ProductionGeneration['creatorRules'];checkpoint:number;repairEpoch:number;stage:ProductionStage;kind:'start'|'resume'}>;
 productionQueuedAt?:number;
 visualAcceptance?:{criteriaDigest:string;renderId:string;confirmedIds:string[];scope?:'whole_preview'};
 createdAt:number;updatedAt:number;sequence:number;feedback?:string;feedbackUsed:boolean;repairs:number;technicalRecoveryEpochs?:number[];focusedBlueprintIssues?:string[];deliveryDraftRecoveryUsed?:true;sourceEvidenceRecoveryOperation?:string;sourceObservationUnavailableOperation?:string;focusedAuthorChecks?:string[];authorCheckContractRevision?:number;focusedIndependentUnits?:string[];
 completed:Partial<Record<ProductionStage,{at:number;artifact:Record<string,unknown>}>>;
 effects:Record<string,{kind:EffectKind;operationId:string;status:'reserved'|'completed'|'failed';submission?:unknown;requests?:BlueprintRequest[];
  unreviewedDraft?:import('./v2-blueprint-generator').V2Blueprint;result?:unknown;error?:string;storyboardReviewFailures?:StoryboardReviewFailure[];transportUnsubmitted?:true}>;
 attempts:EffectCounts;error?:string;projectRevision?:string;repairContext?:ProductionRepairContext;
 teachingWriteFailures?:TeachingWriteFailures;
 approvedSourceReadRecovered?:true;
 editPublication?:EditPublication;
 teachingAnalysisPublication?:TeachingAnalysisPublication;
 blueprintRepairPublication?:BlueprintRepairPublication;
 /** Read checkpoints published before both repair modes used the same journal. */
 groupPlaybackPublication?:BlueprintRepairPublication;
}

export interface TaskStore {save(task:ProductionTask,entryPreconditions?:EntryPreconditions):Promise<void>;load(projectId:string,id:string):Promise<ProductionTask>}

export interface StageContext {
 saveBlueprintCheckpoint?(checkpoint:import('./v2-stage-checkpoints').BlueprintCheckpoint):Promise<void>;
 recordBlueprintRequest?(operationId:string,request:BlueprintRequest):Promise<void>;
 effect<T>(kind:EffectKind,key:string,work:(operationId:string)=>Promise<T>,recover?:(operationId:string)=>Promise<T>,submission?:unknown):Promise<T>;
 signal:AbortSignal;
 assertCurrent?():Promise<void>;
 remaining?(kind:EffectKind):number;
 hasEffect?(kind:EffectKind,key:string):boolean;
 checkpointEditPublication?(publication:EditPublication):Promise<void>;
}
export interface StageResult {artifact:Record<string,unknown>;repair?:'analysis'|'blueprint'|'edit'|'copy_review';pause?:string}
export type StageWorker=(task:ProductionTask,ctx:StageContext)=>Promise<StageResult>;
