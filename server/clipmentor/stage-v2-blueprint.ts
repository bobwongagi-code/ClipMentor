import type {runSingleTrack} from './v3-blueprint';
import {withViewingTrace} from './v2-viewing-trace';
import {handoffDigest} from '../../shared/clipmentor-handoff';
import {sha256File} from '../../shared/node-content-hash';
import {checkCopyProduction, copyReviewSubject, type V2CopyAttempt} from '../../src/clipmentor/production-gate';
import type {ProjectDoc} from '../../src/editor/types';
import {deliverySectionsFromDoc, isFixedRecruitmentPoster} from '../../src/clipmentor/delivery-bindings';
import {digestValue} from '../agent-runs/store-values';
import {loadOfflineProjectVersion, loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {openHeadlessProjectSession} from './headless-project-session';
import {assertEditorLocks} from './production-editor-locks';
import {assertProductionCanvas} from './production-format';
import {productionOpeningComparison} from './production-opening-policy';
import {assertPanelStoryboardReady} from './production-panel-delivery';
import {assertConfirmedReviewGroups, panelBlueprintRequirementsDigest, productionReviewRequirements, productionTeachingBrief} from './production-review-requirements';
import type {ProductionTask, StageWorker} from './production-types';
import {maxViewingSeconds} from './v2-viewing-media';
import {blueprintRetries,sameBlueprintMode,stageCheckpoints} from './v2-stage-checkpoints';
import {generateV2Blueprint, type V2Generation, type V2Revision} from './v2-blueprint-generator';
import {editedV3Ending,readV2Bookends, adaptV2Blueprint, bindV2CopyReceipt, checkedV2CopySubject, prepareV2Delivery, readV2Blueprint} from './v2-doc-adapter';
import {prepareV2SourceDossier, readV2ProductReference, v2UploadPath, type V2SourceDossier} from './v2-source-dossier';
import {currentDraftRetry, draftEffectKey} from './blueprint-draft-retry';
import {runV2StoryboardEffect} from './v2-storyboard-effect';
import {creatorDocumentFromSourceAsset} from './creator-storyboard-document';
import type {V2Storyboard} from './v2-storyboard-plan';
import {reviewedReplayEnd} from './v2-replay-end';
import {boundVisualCriteria, plannedVisualCriteria, visualCriteriaPlanApproved} from './visual-done-criteria';
import {matchesV2VisualPlan, prepareV2VisualPlanReview, type V2VisualPlanBinding} from './v2-visual-plan';

export async function v2RevisionForTask(task: ProductionTask, doc: ProjectDoc): Promise<V2Revision | undefined> {
  const final = task.repairContext?.activeRepair?.final_feedback;
  const preview = final?.kind === 'content';
  const feedback = preview ? final.text ?? task.feedback :
    task.blueprintFeedbackRepair === task.repairs ? task.blueprintFeedback : undefined;
  if (!feedback) return;
  const requested = preview ? final.unit_ids : task.blueprintFeedbackUnitIds;
  const targets = requested?.length ? requested : undefined;
  const current = await readV2Blueprint(doc);
  const units = doc.clipMentorAnalysis!.blueprint;
  if (preview && targets?.some(id => !units.some(unit => unit.unit_id === id))) {
    throw Error('blueprint_final_feedback_targets_required');
  }
  const locked = units.flatMap((unit, index) =>
    task.editorDecisions?.locks[unit.unit_id] || targets && !targets.includes(unit.unit_id) ? [index] : []);
  if (preview && locked.length === units.length) throw Error('blueprint_final_feedback_targets_locked');
  const opinions = task.blueprintOpinions?.opinions;
  const replayEnds = (opinions ?? []).flatMap(entry => {
    const group = units.findIndex(unit => unit.unit_id === entry.unitId);
    if (preview || group < 0 || !entry.edits || locked.includes(group)) return [];
    const seconds = reviewedReplayEnd(entry.change);
    return seconds === undefined ? [] : [{group,seconds}];
  });
  const groupOpinionsOnly = !preview && opinions?.length && opinions.every(entry => entry.unitId !== null);
  return {feedback, current, locked, ...(groupOpinionsOnly ? {groupOpinionsOnly:true} : {}),
    ...(replayEnds.length ? {replayEnds} : {}), ...(preview ? {preserveDelivery: true} : {})};
}

export function v2CopyAttempt(task: ProductionTask): V2CopyAttempt {
  if (task.stage !== 'blueprint' && task.stage !== 'copy_review') throw Error('blueprint_v2_stage_invalid');
  return {
    ...(task.input.blueprintMode==='v3'?{blueprintMode:'v3',protocolHash:task.input.protocolHash}:{}),
    stage: task.stage, base_revision: task.projectRevision ?? null, repairs: task.repairs,
    feedback_used: task.feedbackUsed,
    feedback_digest: digestValue({
      blueprint: task.blueprintFeedback, units: task.blueprintFeedbackUnitIds,
      final: task.repairContext?.activeRepair?.final_feedback, text: task.feedback,
      locks: task.editorDecisions?.locks, ...(task.endingEdit?{endingEdit:task.endingEdit}:{}),
    }),
  };
}

export async function isSavedV2StageResult(task: ProductionTask, doc: ProjectDoc, sourceHash?: string) {
  const analysis = doc.clipMentorAnalysis;
  const receipt = analysis?.production_copy_review;
  const attempt = receipt?.blueprint_validation?.attempt;
  if ((task.stage !== 'blueprint' && task.stage !== 'copy_review') || !sourceHash
    || !sameBlueprintMode(task.input,analysis??{})
    || analysis?.import_origin !== 'blueprint_v2' || receipt?.blueprint_validation?.method !== 'structured-output'
    || receipt.author_run_id !== task.taskId || !attempt || digestValue(attempt) !== digestValue(v2CopyAttempt(task))
    || analysis.source.asset_id !== task.input.sourceAssetId || analysis.source.sourceContentHash !== sourceHash) return false;
  try {
    const subject = await copyReviewSubject(doc);
    return subject.revision === receipt.analysis_revision && subject.digest === receipt.content_digest;
  } catch {
    return false;
  }
}

export async function checkV2ProjectRevision(task: ProductionTask, revision: string, doc: ProjectDoc, sourceHash?: string) {
  if (!task.projectRevision || revision === task.projectRevision) return false;
  if (!await isSavedV2StageResult(task, doc, sourceHash)) throw Error('production_project_revision_conflict');
  return true;
}

async function reviewedVisualPlan(
  doc: ProjectDoc, criteria: V2VisualPlanBinding['criteria'],
): Promise<V2VisualPlanBinding['previous']> {
  const receipt = doc.clipMentorAnalysis?.production_copy_review;
  if (!receipt || !visualCriteriaPlanApproved(criteria, receipt)) return;
  const subject = await copyReviewSubject(doc);
  if (subject.revision !== receipt.analysis_revision || subject.digest !== receipt.content_digest) return;
  return {criteria, sections: deliverySectionsFromDoc(doc), receipt};
}

async function previousVisualPlan(task: ProductionTask, doc: ProjectDoc, criteria: V2VisualPlanBinding['criteria']) {
  const current = await reviewedVisualPlan(doc, criteria);
  if (current || task.stage !== 'copy_review') return current;
  const copyEdit = task.editorDecisions?.staged;
  if (copyEdit?.reviewSubmitted) {
    const before = await loadOfflineProjectVersion(task.projectId, copyEdit.baseRevision);
    if (before) return reviewedVisualPlan(before, criteria);
  }
  const approval = task.blueprintApproval;
  if (!approval) return;
  const original = await loadOfflineStoredProject(approval.sourceProjectId);
  if (original?.revision !== approval.sourceRevision) return;
  const parentCriteria = plannedVisualCriteria(boundVisualCriteria(await productionReviewRequirements(approval.sourceProjectId)));
  if (parentCriteria) return reviewedVisualPlan(original.doc, parentCriteria);
}

export const blueprintStageWith = (single?:typeof runSingleTrack):StageWorker => (task, stage) => withViewingTrace(task.taskId,async () => {
  if(!!single!==(task.input.blueprintMode==='v3'))throw Error('blueprint_mode_mismatch');
  const finalFeedback = task.repairContext?.activeRepair?.final_feedback;
  const editor = await openHeadlessProjectSession({
    projectId: task.projectId,
    signal: stage.signal,
    assertCurrent: stage.assertCurrent,
    finalFeedback: task.stage === 'blueprint' && finalFeedback?.kind === 'content' ? finalFeedback : undefined,
  });
  try {
    const doc = editor.getDoc();
    if(task.stage==='copy_review'&&!sameBlueprintMode(task.input,doc.clipMentorAnalysis??{}))throw Error('blueprint_mode_mismatch');
    const fileSource = doc.assets.find(asset => asset.kind === 'video' && asset.id === task.input.sourceAssetId);
    const conflict = await checkV2ProjectRevision(task, editor.revision, doc, fileSource?.sourceContentHash);
    if (!fileSource) throw Error('blueprint_source_missing');
    if (task.stage==='analysis') {
      const fps=doc.timelines.find(t=>t.id===doc.activeTimelineId)?.fps;
      if (fps && fileSource.durationInFrames>maxViewingSeconds*fps) throw Error('blueprint_viewing_duration_limit');
    }
    if (task.input.panelDelivery) assertProductionCanvas(doc);
    let digest: string;
    try {digest = await sha256File(v2UploadPath(fileSource));}
    catch (error) {
      if (conflict) throw Error('production_project_revision_conflict', {cause: error});
      throw error;
    }
    const admittedHash = task.completed.analysis?.artifact.source_sha256;
    if (fileSource.sourceContentHash && digest !== fileSource.sourceContentHash || admittedHash && admittedHash !== digest) {
      throw Error(conflict ? 'production_project_revision_conflict' : 'blueprint_source_hash_changed');
    }
    const source = {...fileSource, sourceContentHash: digest};
    if (task.stage === 'analysis') return {artifact: {revision: editor.revision, source_sha256: digest}};
    const policy = await productionReviewRequirements(task.projectId);
    const opening = productionOpeningComparison(task, policy, doc);
    const brief = productionTeachingBrief(task, policy, doc);
    const endingPictureRequired = task.input.panelDelivery?.editorialPolicy === 'exemplar-v1';
    const teachingBriefDigest = brief ? await handoffDigest(brief) : undefined;
    const criteria = plannedVisualCriteria(boundVisualCriteria(policy));
    const scope = task.input.panelDelivery;
    const panelDraft = !!scope && !scope.audience && !task.blueprintApproval;
    const artifact = (revision: string, blueprintDigest: string, gate: Awaited<ReturnType<typeof checkCopyProduction>>,
      generation?: Awaited<ReturnType<typeof generateV2Blueprint>>) => ({
      revision, blueprint_digest: blueprintDigest, gate,
      requirementsDigest: panelDraft ? panelBlueprintRequirementsDigest(policy) : digestValue(policy?.brief.doneCriteria ?? []),
      authorSelfCheck: 'passed', panelDeliveryVerified: true, modelToolCalls: 0,
      author_self_check_source_digest: digest, teaching_baseline_digest: blueprintDigest,
      sourceCriteriaDigest: digestValue(task.input.doneCriteria ?? []),
      ...(generation?.v3Evidence?{v3Evidence:generation.v3Evidence}:{}),
      ...(generation ? {stage_trace:generation.stage_trace,viewingNotesDegraded:generation.viewingNotesDegraded,lightReview: generation.review, generation_timeout_retries: generation.generationRetries} : {}),
    });
    let candidate = doc;
    let generation: Awaited<ReturnType<typeof generateV2Blueprint>> | undefined;
    const previous = criteria && !conflict ? await previousVisualPlan(task, doc, criteria) : undefined;
    if (!conflict && task.stage === 'blueprint') {
      if(single&&(finalFeedback?.kind==='content'||task.blueprintFeedback||task.blueprintOpinions||Object.keys(task.editorDecisions?.locks??{}).length))
        return {artifact:{revision:editor.revision},pause:'V3 尚未开放模型返修，请在审稿板微调原句。'};
      const revision = await v2RevisionForTask(task, doc);
      const needsStoryboard=!!single||!!scope&&scope.audience!=='new_contact'&&!revision?.preserveDelivery;
      candidate = {...doc, assets: doc.assets.map(asset => asset.id === source.id ? source : asset)};
      let bookends:Awaited<ReturnType<typeof readV2Bookends>>|undefined;
      let background:V2SourceDossier['background'];
      const prepare = async () => {
        const productReference = scope && await readV2ProductReference(doc.assets,scope);
        const dossier = await prepareV2SourceDossier({taskId:task.taskId, projectId:task.projectId, source,
          metrics:opening?.results??null, signal:stage.signal, previous:doc.clipMentorAnalysis?.source_transcription, needsStoryboard,
          // A previously approved storyboard must be matched before choosing a copy-only operation.
          singleTrack:!!single,deferBackground:!single&&!document,
          verifyAssets:scope&&!revision?.preserveDelivery ? async active=>{
            bookends=await readV2Bookends(draftDoc,scope,opening?.results??null,active);
          }:undefined});
        background=dossier.background;
        dossier.productReference=productReference;
        return dossier;
      };
      const draftDoc = candidate;
      const generate=(dossier:V2SourceDossier,frozenBlueprint?:V2Generation,reviewedStoryboard?:V2Storyboard,operationId?:string)=>{
        const plannedSections=async(draft:Pick<V2Generation,'blueprint'|'storyboard'>)=>
          (await prepareV2Delivery(draftDoc,task,source,dossier,draft,stage.signal,bookends)).sections;
        return generateV2Blueprint({
          dossier,product:task.input.product,brief:task.input.brief,signal:stage.signal,revision,frozenBlueprint,copyOnly:!!reviewedStoryboard,
          checkpoints:stageCheckpoints(task,stage.saveBlueprintCheckpoint,operationId,digest,()=>({
            attempt:v2CopyAttempt(task),revision,criteria,scope,product:task.input.product,brief:task.input.brief,
            frozenBlueprint,reviewedStoryboard,plan:dossier.storyboardPlan,frames:dossier.frames,
            words:dossier.transcription.words,sentences:dossier.sentences,metrics:dossier.metrics,
            duration:dossier.transcription.duration_seconds,fps:dossier.transcription.fps,
          })),
          policy:{allowRetry:blueprintRetries(task.input),
            record:stage.recordBlueprintRequest&&operationId ? entry=>stage.recordBlueprintRequest!(operationId,entry) : undefined},
          reviewedStoryboard,
          visualReview:criteria&&!revision?.preserveDelivery?async draft=>{
            const plan=await prepareV2VisualPlanReview(await plannedSections(draft),criteria,stage.signal,scope?.ctaAssetHash);
            return plan&&{...plan,accepts:async candidate=>matchesV2VisualPlan(
              await plannedSections(candidate),criteria,plan.planDigest)};
          }:undefined,
        });
      };
      const priorReview = doc.clipMentorAnalysis?.production_copy_review;
      const document = needsStoryboard && revision && priorReview?.verdict === 'pass' &&
        priorReview.blueprint_validation?.method === 'structured-output'
        ? creatorDocumentFromSourceAsset(doc) : undefined;
      const prior = task.effects[draftEffectKey(task,'blueprint-v2')];
      const reuse = document ? {document, rejectedStoryboard: prior?.status === 'failed' &&
        !!prior.error?.startsWith('Error: blueprint_storyboard_review_unverified:')} : undefined;
      const retry=currentDraftRetry(task);
      const produce=async()=>{
        if(single)return single(task,stage,draftDoc,v2UploadPath(source),digest,prepare);
        if (needsStoryboard) return runV2StoryboardEffect(stage,digest,prepare,generate,reuse,retry);
        const dossier=await prepare();
        return {dossier,generation:await stage.effect('model',retry?.effectName ?? 'blueprint-v2',id=>generate(dossier,undefined,undefined,id))};
      };
      const receipt=await produce().finally(()=>background?.close());
      generation=receipt.generation;
      candidate=await adaptV2Blueprint({doc:draftDoc,task,source,dossier:receipt.dossier,result:generation,revision,signal:stage.signal});
    }
    assertConfirmedReviewGroups(task, candidate);
    if (scope && scope.audience !== 'existing_partner') {
      const poster = deliverySectionsFromDoc(candidate).find(section => section.section_id === 'new_contact');
      const asset = candidate.assets.find(asset => asset.id === scope.ctaAssetId);
      if (!poster || !isFixedRecruitmentPoster(poster) || !asset || poster.picture.asset_id !== asset.id
        || poster.picture.sha256 !== scope.ctaAssetHash || await sha256File(v2UploadPath(asset)) !== scope.ctaAssetHash) {
        throw Error('blueprint_recruitment_poster_binding_changed');
      }
    }
    await assertPanelStoryboardReady(candidate, scope, stage.signal);
    assertEditorLocks(candidate, task);
    if (conflict) {
      await checkedV2CopySubject(doc);
      const receipt = doc.clipMentorAnalysis!.production_copy_review!;
      const gate = await checkCopyProduction(doc, 'clipmentor', undefined, opening, endingPictureRequired, teachingBriefDigest);
      if ((!gate.allowed && gate.code !== 'copy_review_incomplete') || criteria && !visualCriteriaPlanApproved(criteria, receipt)) {
        throw Error('production_project_revision_conflict');
      }
      await stage.assertCurrent?.();
      return {artifact: artifact(editor.revision, receipt.content_digest, gate),
        ...(task.stage==='copy_review'&&!gate.allowed ? {pause:gate.code} : {})};
    }
    const prior = candidate.clipMentorAnalysis?.production_copy_review;
    let validation = prior?.blueprint_validation;
    const shared = task.sharedProduction;
    const approved = task.completed.blueprint?.artifact;
    // A shared rebase removes the old whole-document receipt. Only the verified producer owns the new body.
    if (!prior && task.stage==='copy_review' && task.blueprintApproval && shared?.prepared
      && approved?.sharedFromProject===shared.projectId && approved.sharedFromTask===shared.taskId
      && approved.revision===editor.revision && approved.ownEndingPreserved===true) {
      const producer=await loadOfflineStoredProject(shared.projectId);
      if (!producer || producer.revision!==approved.sharedSourceRevision || !(await checkCopyProduction(producer.doc,'clipmentor')).allowed)
        throw Error('shared_producer_review_changed');
      validation=producer.doc.clipMentorAnalysis?.production_copy_review?.blueprint_validation;
    }
    const change = task.stage==='copy_review' ? task.editorDecisions?.staged : undefined;
    if (change?.reviewSubmitted && (change.revision!==editor.revision || !validation || validation.light_review==='unavailable')) {
      throw Error('blueprint_editor_base_review_missing');
    }
    if (!generation && !change?.reviewSubmitted && !task.blueprintApproval && prior) {
      const current = await copyReviewSubject(candidate);
      if (prior.analysis_revision!==current.revision || prior.content_digest!==current.digest) throw Error('copy_review_stale');
      // Keep the original author checkpoint readable while the review is incomplete.
      if (task.stage==='copy_review' && validation?.light_review==='unavailable') {
        const gate=await checkCopyProduction(candidate,'clipmentor',undefined,opening,endingPictureRequired,teachingBriefDigest);
        await stage.assertCurrent?.();
        return {artifact:artifact(editor.revision,current.digest,gate),pause:gate.code};
      }
    }
    if(task.endingEdit){
      if(!single||task.stage!=='copy_review'||task.endingEdit.revision!==editor.revision||task.blueprintApproval||change
        ||!prior||!validation||validation.light_review==='unavailable')throw Error('blueprint_ending_binding_changed');
      candidate=editedV3Ending(candidate,task.endingEdit);
      assertEditorLocks(candidate,task);
    }
    // Invitation edits have their own scope. Never claim a teaching group was edited for them.
    const editorEndings=single&&!generation?[...new Set([...(validation?.editor_endings??[]),
      ...(task.endingEdit?[task.endingEdit.audience]:[])])].filter(id=>!scope?.audience||scope.audience===id):undefined;
    const review = change?.reviewSubmitted ? 'editor_checked'
      : generation?.review.status ?? validation?.light_review ?? 'unavailable';
    const editorUnits = change?.reviewSubmitted ? [...new Set([...(validation?.editor_units??[]),change.unitId])]
      : !generation ? validation?.editor_units : undefined;
    const issue = generation ? generation.review.issue : validation?.issue;
    const bound = await bindV2CopyReceipt({doc: candidate, taskId: task.taskId, review, issue, editorUnits, editorEndings, opening, endingPictureRequired,
      teachingBriefDigest, attempt: v2CopyAttempt(task), now: !generation && prior && !change?.reviewSubmitted && !task.endingEdit ? prior.reviewed_at : Date.now(),
      visualPlan: criteria ? {criteria, previous, review: generation?.visualReview,
        poster: scope && {assetId: scope.ctaAssetId, sha256: scope.ctaAssetHash}} : undefined});
    await stage.assertCurrent?.();
    if (digestValue(bound.doc) !== digestValue(doc)) {
      editor.applyDoc(bound.doc);
      await editor.commit();
    }
    const saved = await loadOfflineStoredProject(task.projectId);
    if (saved?.revision !== editor.revision || digestValue(saved.doc.clipMentorAnalysis) !== digestValue(bound.doc.clipMentorAnalysis)) {
      throw Error('production_saved_readback_mismatch');
    }
    return {artifact: artifact(saved.revision, bound.digest, bound.gate, generation),
      ...(task.stage==='copy_review'&&!bound.gate.allowed ? {pause:bound.gate.code} : {})};
  } finally {
    await editor.close();
  }
});

export const runV2BlueprintStage=blueprintStageWith();
