import {handoffDigest} from '../../shared/clipmentor-handoff';
import {sha256File} from '../../shared/node-content-hash';
import {deliverySectionsFromDoc, isFixedRecruitmentPoster} from '../../src/clipmentor/delivery-bindings';
import {digestValue} from '../agent-runs/store-values';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {openHeadlessEditor} from './headless-editor';
import {assertEditorLocks} from './production-editor-groups';
import {assertProductionCanvas} from './production-format';
import {productionOpeningComparison} from './production-opening-policy';
import {assertConfirmedReviewGroups, panelBlueprintRequirementsDigest, productionReviewRequirements, productionTeachingBrief} from './production-review-requirements';
import type {StageWorker} from './production-types';
import {generateV2Blueprint, type V2Revision} from './v2-blueprint-generator';
import {adaptV2Blueprint, bindV2CopyReceipt, readV2Blueprint} from './v2-doc-adapter';
import {prepareV2SourceDossier, v2UploadPath} from './v2-source-dossier';

export const runV2BlueprintStage: StageWorker = async (task, stage) => {
  const editor = await openHeadlessEditor({
    projectId: task.projectId, runId: task.taskId, origin: task.input.author.origin, review: task.input.reviewer,
    signal: stage.signal, assertCurrent: stage.assertCurrent,
    effect: (kind, key, work, recover) => stage.effect(kind, key, work, recover),
  });
  try {
    const doc = editor.getDoc();
    const fileSource = doc.assets.find(asset => asset.kind === 'video' && asset.id === task.input.sourceAssetId);
    if (!fileSource) throw Error('blueprint_source_missing');
    if (task.projectRevision && editor.revision !== task.projectRevision) throw Error('production_project_revision_conflict');
    if (task.input.panelDelivery) assertProductionCanvas(doc);
    const digest = await sha256File(v2UploadPath(fileSource));
    if (fileSource.sourceContentHash && digest !== fileSource.sourceContentHash) throw Error('blueprint_source_hash_changed');
    const admittedHash = task.completed.analysis?.artifact.source_sha256;
    if (admittedHash && admittedHash !== digest) throw Error('blueprint_source_hash_changed');
    const source = {...fileSource, sourceContentHash: digest};
    if (task.stage === 'analysis') return {artifact: {revision: editor.revision, source_sha256: digest}};
    const policy = await productionReviewRequirements(task.projectId);
    const opening = productionOpeningComparison(task, policy, doc);
    const brief = productionTeachingBrief(task, policy, doc);
    const endingPictureRequired = task.input.panelDelivery?.editorialPolicy === 'exemplar-v1';
    const receiptInputs = {taskId: task.taskId, now: Date.now(), opening, endingPictureRequired,
      ...(brief ? {teachingBriefDigest: await handoffDigest(brief)} : {})};
    let candidate = doc;
    let generation: Awaited<ReturnType<typeof generateV2Blueprint>> | undefined;
    if (task.stage === 'blueprint') {
      candidate = {...doc, assets: doc.assets.map(asset => asset.id === source.id ? source : asset)};
      const dossier = await prepareV2SourceDossier({source, metrics: opening?.results ?? null,
        signal: stage.signal, previous: doc.clipMentorAnalysis?.source_transcription});
      let revision: V2Revision | undefined;
      if (task.blueprintFeedback && task.blueprintFeedbackRepair === task.repairs) {
        const current = await readV2Blueprint(doc);
        const locked = doc.clipMentorAnalysis!.blueprint.flatMap((unit, index) =>
          task.editorDecisions?.locks[unit.unit_id] || task.blueprintFeedbackUnitIds && !task.blueprintFeedbackUnitIds.includes(unit.unit_id)
            ? [index] : []);
        revision = {feedback: task.blueprintFeedback, current, locked};
      }
      generation = await stage.effect('model', 'blueprint-v2', () => generateV2Blueprint({
        dossier, product: task.input.product, brief: task.input.brief, signal: stage.signal, revision,
      }));
      candidate = await adaptV2Blueprint({doc: candidate, task, source, dossier, result: generation, retainedIndexes: revision?.locked});
    }
    assertConfirmedReviewGroups(task, candidate);
    const scope = task.input.panelDelivery;
    if (scope && scope.audience !== 'existing_partner') {
      const poster = deliverySectionsFromDoc(candidate).find(section => section.section_id === 'new_contact');
      const asset = candidate.assets.find(asset => asset.id === scope.ctaAssetId);
      if (!poster || !isFixedRecruitmentPoster(poster) || !asset || poster.picture.asset_id !== asset.id
        || poster.picture.sha256 !== scope.ctaAssetHash || await sha256File(v2UploadPath(asset)) !== scope.ctaAssetHash) {
        throw Error('blueprint_recruitment_poster_binding_changed');
      }
    }
    assertEditorLocks(candidate, task);
    const prior = candidate.clipMentorAnalysis?.production_copy_review;
    const review = generation?.review.status ?? prior?.blueprint_validation?.light_review ?? 'unavailable';
    const bound = await bindV2CopyReceipt({doc: candidate, review, ...receiptInputs,
      now: !generation && prior ? prior.reviewed_at : receiptInputs.now});
    await stage.assertCurrent?.();
    if (digestValue(bound.doc) !== digestValue(doc)) {
      editor.context.commands.applyDoc(bound.doc);
      await editor.commit();
    }
    const saved = await loadOfflineStoredProject(task.projectId);
    if (saved?.revision !== editor.revision || digestValue(saved.doc.clipMentorAnalysis) !== digestValue(bound.doc.clipMentorAnalysis)) {
      throw Error('production_saved_readback_mismatch');
    }
    const panelDraft = !!scope && !scope.audience && !task.blueprintApproval;
    return {artifact: {revision: saved.revision, blueprint_digest: bound.digest, gate: bound.gate,
      requirementsDigest: panelDraft ? panelBlueprintRequirementsDigest(policy) : digestValue(policy?.brief.doneCriteria ?? []),
      authorSelfCheck: 'passed', panelDeliveryVerified: true, modelToolCalls: 0,
      author_self_check_source_digest: digest, teaching_baseline_digest: bound.digest,
      sourceCriteriaDigest: digestValue(task.input.doneCriteria ?? []),
      ...(generation ? {lightReview: generation.review, generation_timeout_retries: generation.generationRetries} : {}),
    }};
  } finally {
    await editor.close();
  }
};
