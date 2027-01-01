import {requestedBlueprintMode,sameBlueprintMode} from '../../shared/clipmentor-blueprint-mode';
import { createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { revisionOf } from '../../src/agent/external-edit-session';
import { deliverySectionsFromDoc, openingMaxLineCharacters, openingPerformanceHeadlines } from '../../src/clipmentor/delivery-bindings';
import { checkCopyProduction } from '../../src/clipmentor/production-gate';
import { runProjectMigrations } from '../../src/persist/migrations';
import { handoffDigest, sourcePerformanceCriterion, type HandoffPolicy } from '../../shared/clipmentor-handoff';
import { openingPerformanceShape } from '../../shared/clipmentor-opening-metrics';
import { blueprintNotices, opinionClarificationText, reviewMessages } from '../../shared/clipmentor-review-feedback';
import { digestValue } from '../agent-runs/store-values';
import { isProjectConnected } from '../external-agent/broker';
import { previewReviewCredential } from '../keystore';
import { getStoredEntry } from '../plugins/project-store';
import { retryDraftName } from './blueprint-draft-retry';
import { checkedV2CopySubject,editedV3Ending } from './v2-doc-adapter';
import { withPictureTiming } from './blueprint-picture-timing';
import { currentGroupReviewDisposition, groupProductionHold, requiresPictureChecks } from './blueprint-review-board-disposition';
import { currentCreatorDocument } from './creator-storyboard-document';
import { handoffKey } from './handoff';
import { registeredAssets, registeredAssetsIntact } from './material-intake';
import { canContinueTeachingAnalysis, failedInitialBreakdownWrite } from './production-analysis-recovery';
import { adoptBlueprintDirection } from './production-blueprint-choices';
import { prepareBlueprintOpinions, type BlueprintOpinionRecord } from './production-blueprint-opinions';
import { canResumeFirstGlanceReview, resumeFirstGlanceReview } from './production-blueprint-recovery';
import { panelProductionBudget } from './production-budget';
import { createBlueprintContinuations } from './production-continuation';
import { assertEditorLocks, blueprintEditorLines, editedGroupAwaitingReview, editorGroupFingerprint, editorWriteUnpublished, undoEditorLine, replaceEditorLine, retainedEditorDisposition } from './production-editor-groups';
import { productionFeedbackAnchor, sharedContentFeedbackLocked } from './production-feedback';
import {sha256File} from '../../shared/node-content-hash';
import {resolveUploadFile} from '../media-dir';
import {authorizePreviewRetry} from './production-preview-retry';
import { publishedProductionParent } from './production-output-authority';
import { assertPanelDeliveryReady, declaredPanelOpening, panelDeliveryIssues, panelOpeningComparison, panelPartnerCardIssue, panelSalesEvidence } from './production-panel-delivery';
import { panelDraftRetry } from './production-panel-draft-retry';
import { bindBlueprintReview, blueprintReviewEndings, blueprintReviewGroups, panelFeedbackTarget, PanelReviewIssue } from './production-panel-review';
import { readPanelSourceCriteria, readPanelSourceIntake } from './production-panel-source-requirements';
import { panelBlueprintRequirementsDigest, productionTeachingBrief } from './production-review-requirements';
import { productionWorkDeadline } from './production-shared-clock';
import { frozenTeachingTopics } from './production-source-policy';
import { operatorBlueprintPause } from './production-stage-policy';
import {
  acceptProductionTask, acceptsDraftBlueprintFeedback, createProductionTask,
  isPanelBlueprintDraft, pendingBlueprintPause, pendingBlueprintRepairPublication,
  productionFeedback, productionOpeningComparison, publishFinalBlueprintRequest,
  queueDraftBlueprintFeedback, recordTechnicalRecovery, requestBlueprintPause,
  resolveHumanBlueprint, saveProductionControl, type ProductionTask,
} from './production-task';
import { productionTaskStore } from './production-task-store';
import { createTeachingRepairScope, type TeachingRepairScope } from './production-teaching-repair-scope';
import { assertVisualCriteriaPlan, boundVisualCriteria, visualCriteriaPlanApproved } from './visual-done-criteria';
import {
  boardPresentation, canResumeSavedAnalysis, canResumeUndispatchedAnalysis,
  combinePanelBlueprintEndings, currentPanelTask, missingPreviewReviewCredential,
  panelBlueprintProductionAvailable, panelMaterialsUnavailable,
  type PanelRequestHelpers, type PanelRuntimeDeps,
} from './production-panel-shared';

export async function handlePanelPost(
  projectId: string,
  origin: string,
  res: ServerResponse,
  readBody: () => Promise<Record<string, unknown>>,
  manifestTask: ProductionTask | undefined,
  policy: HandoffPolicy | null,
  helpers: PanelRequestHelpers,
  deps: PanelRuntimeDeps,
): Promise<void> {
  const { snapshot, send, readRequirements, draftChecked, draftAccess, boardSubject } = helpers;
  const { launch, active, deferred, reserveSlot, launchQueuedOutputs, canContinueBlueprintRepair, settings, startSettings, boards, media } = deps;
  const criteria = boundVisualCriteria(policy);
  const requirementsDigest = policy ? digestValue(policy.brief.doneCriteria) : undefined;
  let releaseSlot: (() => void) | undefined;
  try {
    const body = await readBody();
    const existing = manifestTask ? await productionTaskStore.load(projectId, manifestTask.taskId) : await currentPanelTask(projectId);
    const saved = await snapshot();
    if (body.action === 'pause_blueprint') {
      if (!existing || existing.taskId !== body.taskId) throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
      await requestBlueprintPause(existing, panelBlueprintRequirementsDigest(await readRequirements()));
      send({ accepted: true }); return;
    }
    if (body.action === 'start') {
      if (existing) throw new Error('该工程已有制作任务，请刷新查看');
      const config = await startSettings(true);
      if ('unavailable' in config) throw new Error(config.unavailable);
      if (isProjectConnected(projectId)) throw new Error('请先关闭该工程的 OpenChatCut 编辑器');
      const materials = registeredAssets(saved.doc.assets);
      if (!materials || !await registeredAssetsIntact(materials)) {
        res.statusCode = 409;
        send({ error: panelMaterialsUnavailable, reason: 'materials' });
        return;
      }
      const [source, product, sales, cta] = materials;
      if (saved.doc.clipMentorAnalysis || saved.doc.timelines.some(t => t.items.length)) throw new Error('该工程已有制作记录');
      const api = { provider: config.provider, model: config.model, apiMode: config.apiMode, origin };
      const index = (await getStoredEntry('projects')).value;
      const entry = Array.isArray(index) ? index.find(row => row?.id === projectId) : undefined;
      const name = entry?.clipMentorTask ? undefined : entry?.name;
      if (body.doneCriteria !== undefined) throw Error('source_requirements_maintenance_only');
      const { registration, confirmation } = await readPanelSourceIntake(projectId, source, sales);
      const referenceRevision = confirmation.status === 'confirmed' ? confirmation.revision : null;
      if (confirmation.status === 'unavailable')
        throw new PanelReviewIssue('binding', reviewMessages.confirmedBlueprintUnavailable);
      if (body.expectedCreatorReference !== undefined && body.expectedCreatorReference !== referenceRevision)
        throw new PanelReviewIssue('binding', reviewMessages.confirmedBlueprintChanged);
      let doneCriteria = registration?.doneCriteria;
      const creatorReference = registration?.creatorReference;
      if (sales && !sourcePerformanceCriterion(doneCriteria ?? [])) {
        const omit = body.omitOpeningMetrics === true;
        if (!omit && typeof body.confirmOpeningMetrics !== 'string')
          throw new PanelReviewIssue('content', reviewMessages.openingMetricsConfirm);
        const read = await media.readPanelOpeningMetrics(projectId, saved.revision, source, sales);
        if ((await snapshot()).revision !== saved.revision
          || (omit ? read.status === 'ready' || body.confirmOpeningMetrics !== undefined
            : read.status !== 'ready' || read.identity !== body.confirmOpeningMetrics))
          throw new PanelReviewIssue('binding', reviewMessages.openingMetricsRefresh);
        if (read.status === 'ready') {
          doneCriteria = [...(doneCriteria ?? []), {
            kind: 'source_performance', quote: panelOpeningComparison().quote, results: read.results,
            source: { assetId: source.id, sha256: source.sourceContentHash! }, evidence: { assetId: sales.id, sha256: sales.sourceContentHash! },
          }];
        }
      } else if (body.confirmOpeningMetrics !== undefined || body.omitOpeningMetrics !== undefined) {
        throw new PanelReviewIssue('binding', reviewMessages.openingMetricsRefresh);
      }
      const performance = sourcePerformanceCriterion(doneCriteria ?? []);
      const openingComparison = declaredPanelOpening(saved.doc, performance, source.id, sales?.id);
      if (performance && !openingPerformanceShape(openingComparison.results))
        throw new PanelReviewIssue('content', reviewMessages.openingPerformanceMissing);
      if (doneCriteria) frozenTeachingTopics(saved.doc, { input: { sourceAssetId: source.id, doneCriteria } });
      if (openingComparison.results && openingPerformanceHeadlines(openingComparison.results)
        .some(line => Array.from(line).length > openingMaxLineCharacters || /[\p{Cc}\p{Cf}]/u.test(line)))
        throw new PanelReviewIssue('content', reviewMessages.openingPerformanceDeclaration);
      const salesFact = sales && performance ? panelSalesEvidence(source.id, sales.id, openingComparison.results) : undefined;
      releaseSlot = reserveSlot(projectId);
      const next = await createProductionTask({
        blueprintMode: requestedBlueprintMode(body.blueprintMode===undefined?process.env.CLIPMENTOR_BLUEPRINT_MODE:body.blueprintMode),
        projectId, sourceAssetId: source.id, product: { name: typeof name === 'string' && name.trim() ? name.trim() : '当前商品', category: '待核实' },
        openingComparison, ...(doneCriteria ? { doneCriteria } : {}),
        brief: '说明原作者怎样把购买理由做成观众能看懂的动作。共用片头和教学主体，分别给已合作与新建联达人一段行动结尾。片头保留同款成绩提问意图。先交人审。',
        panelDelivery: {
          ...((registration && 'endingNarrationRequests' in registration && registration.endingNarrationRequests) ? { endingNarrationRequests: registration.endingNarrationRequests } : {}),
          productAssetId: product.id, productAssetHash: product.sourceContentHash!,
          ...(sales ? { salesAssetId: sales.id, salesAssetHash: sales.sourceContentHash! } : {}),
          ctaAssetId: cta.id, ctaAssetHash: cta.sourceContentHash!, bookends: 'layered-v1', partnerEnding: 'product_storyboard_pdf',
          ...(creatorReference ? { creatorReference } : {}),
          ...(salesFact ? { salesEvidenceId: salesFact.evidence_id, salesEvidenceSha256: createHash('sha256').update(salesFact.text).digest('hex') } : {}),
        },
        author: api, reviewer: api, ...(config.backend === 'codex' ? { authorBackend: 'codex' as const, reviewerBackend: 'codex' as const } : {}),
        voice: { provider: 'minimax', voiceId: 'Malay_female_1_v1' },
        budget: panelProductionBudget(), humanBlueprintReview: true,
      });
      launch(next);
    } else {
      if (!existing || active(existing.taskId, projectId)) throw new Error('制作任务尚未到达可操作阶段');
      await publishedProductionParent(existing);
      const paused = await pendingBlueprintPause(existing);
      const pendingDirection = existing.blueprintRequests?.direction && !existing.blueprintRequests.direction.adopted;
      if (paused && body.action !== 'resume_blueprint') throw new PanelReviewIssue('binding', reviewMessages.paused);
      if (pendingDirection && body.action !== 'choose_blueprint') throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
      if (body.action === 'retry_preview_review') {
        if (body.taskId!==existing.taskId || deferred(existing.taskId) || saved.revision!==existing.projectRevision
          || isProjectConnected(projectId) || body.chargeConfirmed!==true) throw new PanelReviewIssue('binding',reviewMessages.updated);
        if (!previewReviewCredential()) throw Error(missingPreviewReviewCredential);
        const src=existing.completed.export?.artifact.path??existing.completed.export?.artifact.downloadUrl;
        const file=typeof src==='string'&&/^\/media\/uploads\/[^/?#]+\.mp4$/.test(src)?resolveUploadFile(src.slice('/media/uploads/'.length)):null;
        if(!file)throw Error('preview_retry_export_changed');
        const next=authorizePreviewRetry(existing,body,await sha256File(file));
        next.input.author.origin=origin;
        next.input.reviewer.origin=origin;
        releaseSlot=reserveSlot(existing.blueprintApproval?.sourceProjectId??projectId);
        await saveProductionControl(existing,next,productionTaskStore,undefined,saved.doc,existing.sequence);
        launch(next);
        send({accepted:true});return;
      }
      if (body.action === 'choose_blueprint') {
        if (body.taskId !== existing.taskId || isProjectConnected(projectId)) throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
        const revision = await adoptBlueprintDirection(existing, saved, body.requestId, body.choice, body.sequence, origin);
        send({ accepted: true, revision }); return;
      } else if (body.action === 'retry_blueprint_draft' || body.action === 'resume_source_preparation') {
        if (body.taskId !== existing.taskId || body.sequence !== existing.sequence || deferred(existing.taskId))
          throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
        const prior = await panelDraftRetry(existing, saved);
        if (!prior || prior.kind !== (body.action === 'resume_source_preparation' ? 'prepare' : 'retry')
          || Date.now() >= productionWorkDeadline(existing) || isProjectConnected(projectId))
          throw new PanelReviewIssue('binding', reviewMessages.updated);
        const next = structuredClone(existing);
        if (prior.kind === 'retry') next.blueprintDraftRetry = {
          originalName: prior.originalName,
          priorOperationId: prior.priorOperationId, effectName: retryDraftName, authorizedAt: Date.now(),
        };
        next.status = 'queued';
        delete next.error;
        next.input.author.origin = origin;
        next.input.reviewer.origin = origin;
        releaseSlot = reserveSlot(projectId);
        await saveProductionControl(existing, next, productionTaskStore, undefined, saved.doc, existing.sequence);
        launch(next);
      } else if (body.action === 'resume_blueprint') {
        const marker = paused;
        const policyKey = handoffKey(projectId), policyEntry = await getStoredEntry(policyKey);
        const currentPolicy = await readRequirements();
        const repairReady = canContinueBlueprintRepair(existing, saved, currentPolicy);
        if (!marker || body.taskId !== existing.taskId || body.sequence !== existing.sequence || deferred(existing.taskId)
          || marker.requirements !== panelBlueprintRequirementsDigest(currentPolicy)
          || (policyEntry.found && digestValue(policyEntry.value) !== digestValue(currentPolicy))
          || !repairReady && existing.status !== 'awaiting_blueprint' && !(existing.status === 'blocked' && existing.error === `Error: ${operatorBlueprintPause}`)
          || Date.now() >= productionWorkDeadline(existing) || isProjectConnected(projectId)
          || (pendingBlueprintRepairPublication(existing) ? !repairReady : existing.projectRevision !== undefined && saved.revision !== existing.projectRevision)
          || registeredAssets(saved.doc.assets)?.[0].id !== existing.input.sourceAssetId)
          throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
        const materials = registeredAssets(saved.doc.assets);
        if (!materials || !await registeredAssetsIntact(materials)) throw new PanelReviewIssue('binding', reviewMessages.updated);
        const next = structuredClone(existing);
        next.operatorPauseAcknowledged = marker.id;
        if (existing.status !== 'awaiting_blueprint') {
          releaseSlot = reserveSlot(projectId);
          next.status = 'queued'; delete next.error;
          next.input.author.origin = origin; next.input.reviewer.origin = origin;
        }
        await saveProductionControl(existing, next, productionTaskStore, [{ key: policyKey, digest: policyEntry.found ? digestValue(policyEntry.value) : null }], saved.doc, existing.sequence);
        if (next.status === 'queued') launch(next);
        send({ accepted: true }); return;
      } else if (body.action === 'continue_blueprint_review') {
        if (body.taskId !== existing.taskId || body.sequence !== existing.sequence) {
          res.statusCode = 409;
          send({ reason: 'review_board_changed' }); return;
        }
        const policyKey = handoffKey(projectId), policyEntry = await getStoredEntry(policyKey), currentPolicy = await readRequirements();
        const repairReady = canContinueBlueprintRepair(existing, saved, currentPolicy);
        if (pendingBlueprintRepairPublication(existing) ? (!repairReady || policyEntry.found && digestValue(policyEntry.value) !== digestValue(currentPolicy))
          : !canResumeFirstGlanceReview(existing) || saved.revision !== existing.projectRevision)
          throw new Error('当前蓝图检查无法接续');
        releaseSlot = reserveSlot(projectId);
        if (isProjectConnected(projectId)) throw new Error('请先关闭该工程的 OpenChatCut 编辑器');
        const next = structuredClone(existing);
        if (!repairReady && !await resumeFirstGlanceReview(next)) throw new Error('蓝图检查回执无法核实');
        if (Date.now() >= productionWorkDeadline(existing)) throw new Error('当前蓝图检查无法接续');
        next.input.author.origin = origin; next.input.reviewer.origin = origin;
        next.status = 'queued';
        delete next.error;
        const guards = repairReady ? [{ key: policyKey, digest: policyEntry.found ? digestValue(policyEntry.value) : null }] : undefined;
        await saveProductionControl(existing, next, productionTaskStore, guards, saved.doc, existing.sequence);
        launch(next);
      } else if (body.action === 'continue_analysis' && existing.teachingAnalysisPublication) {
        const policyKey = handoffKey(projectId), policyEntry = await getStoredEntry(policyKey);
        if (body.taskId !== existing.taskId || body.sequence !== existing.sequence
          || !canContinueTeachingAnalysis(existing, saved, await readRequirements())
          || !await media.readableAnalysisSource(existing, saved.doc))
          throw Error('这次暂停不能从已保存的分析继续，请刷新后核对');
        releaseSlot = reserveSlot(projectId);
        if (isProjectConnected(projectId)) throw Error('请先关闭该工程的 OpenChatCut 编辑器');
        const next = structuredClone(existing);
        next.input.author.origin = origin; next.input.reviewer.origin = origin;
        next.status = 'queued';
        delete next.error;
        const guards = [{ key: policyKey, digest: policyEntry.found ? digestValue(policyEntry.value) : null }];
        await saveProductionControl(existing, next, productionTaskStore, guards, saved.doc, existing.sequence);
        launch(next);
      } else if (body.action === 'edit_blueprint_group'||body.action==='edit_blueprint_ending') {
        if (existing.productionChild || existing.productionChildren?.length || existing.blueprintApproval || !isPanelBlueprintDraft(existing)
          || !['awaiting_blueprint', 'blocked'].includes(existing.status) || existing.stage !== 'copy_review'
          || existing.taskId !== body.taskId || existing.sequence !== body.sequence || saved.revision !== body.revision
          || deferred(existing.taskId) || isProjectConnected(projectId)) throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
        const access = await draftAccess(existing, saved, policy);
        const subject = await boardSubject(saved.revision, existing, policy, access?.notice);
        const board = boards.get(projectId);
        if (!access || !board || board.identity !== subject.identity || body.boardIdentity !== subject.identity
          || body.boardPresentation !== boardPresentation(saved.doc)) throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
        await board.file; await board.assertUnchanged?.();
        if(!sameBlueprintMode(existing.input,saved.doc.clipMentorAnalysis??{}))throw Error('blueprint_mode_mismatch');
        if(body.action==='edit_blueprint_ending') {
          const {audience,ms,zh}=body;
          if(existing.input.blueprintMode!=='v3'||existing.status!=='awaiting_blueprint'||existing.projectRevision!==saved.revision
            ||existing.editorDecisions?.staged||existing.endingEdit||!draftChecked(existing,saved.revision,policy)
            ||!(await checkCopyProduction(saved.doc,'clipmentor')).allowed)throw new PanelReviewIssue('binding',reviewMessages.refreshBoard);
          if((audience!=='existing_partner'&&audience!=='new_contact')||typeof ms!=='string'||typeof zh!=='string'
            ||ms.length>4000||zh.length>4000)throw new PanelReviewIssue('content',reviewMessages.editorInvalid);
          const next=structuredClone(existing);
          next.endingEdit={audience,ms:ms.trim(),zh:zh.trim(),revision:saved.revision,localCheckAt:Date.now()};
          try {
            const changed=editedV3Ending(saved.doc,next.endingEdit);
            assertEditorLocks(changed,next);
            await checkedV2CopySubject(changed);
          }catch{throw new PanelReviewIssue('content',reviewMessages.editorInvalid);}
          const key=handoffKey(projectId),entry=await getStoredEntry(key);
          if ((entry.found && digestValue(entry.value) !== digestValue(policy))
            || panelBlueprintRequirementsDigest(await readRequirements()) !== panelBlueprintRequirementsDigest(policy)
            || boards.get(projectId) !== board)
            throw new PanelReviewIssue('binding',reviewMessages.refreshBoard);
          releaseSlot=reserveSlot(projectId);
          next.status='queued';
          next.repairs++;
          delete next.completed.copy_review;
          await saveProductionControl(existing,next,productionTaskStore,[{key,digest:entry.found?digestValue(entry.value):null}],saved.doc,existing.sequence);
          launch(next);
          send({accepted:true});
          return;
        }
        const unitId = body.unitId;
        const lines = typeof unitId === 'string' ? blueprintEditorLines(saved.doc, unitId) : [];
        if (typeof unitId !== 'string' || !lines.length) throw Error('请选择本组现行口播。');
        const pending = editedGroupAwaitingReview(existing, saved.doc, saved.revision);
        const local = saved.doc.clipMentorAnalysis?.import_origin === 'blueprint_v2';
        if (editorWriteUnpublished(existing, saved.revision) && body.operation !== 'replace')
          throw Error('上一笔原句保存未完成，请重新采用。');
        const next = structuredClone(existing);
        const decisions = next.editorDecisions ??= { locks: {} };
        const policyKey = handoffKey(projectId), policyEntry = await getStoredEntry(policyKey);
        if ((policyEntry.found && digestValue(policyEntry.value) !== digestValue(policy))
          || panelBlueprintRequirementsDigest(await readRequirements()) !== panelBlueprintRequirementsDigest(policy)) throw Error('蓝图条件已变化，请刷新。');
        const guards = [{ key: policyKey, digest: policyEntry.found ? digestValue(policyEntry.value) : null }];
        if (body.operation === 'lock' || body.operation === 'unlock') {
          if (body.operation === 'lock') {
            if (pending?.unitId === unitId || board.unreadableGroups.has(unitId) || board.timing.get(unitId)?.level === 'red' || (retainedEditorDisposition(existing, saved.doc, saved.revision, unitId)
              ?? currentGroupReviewDisposition(existing, saved.revision, unitId, lines.map(l => l.id), subject.independentReview, saved.doc)).level === 'red')
              throw new PanelReviewIssue('content', reviewMessages.groupCorrection);
            decisions.locks[unitId] = editorGroupFingerprint(saved.doc, unitId)!;
          } else delete decisions.locks[unitId];
          await saveProductionControl(existing, next, productionTaskStore, guards, saved.doc, existing.sequence);
        } else if (body.operation === 'undo') {
          if (!local || !pending || pending.unitId!==unitId) throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
          await undoEditorLine(existing,saved.doc,pending,guards);
        } else if (body.operation === 'replace') {
          if (local ? !pending && !(await checkCopyProduction(saved.doc,'clipmentor')).allowed : Date.now() >= productionWorkDeadline(existing))
            throw new PanelReviewIssue('content', reviewMessages.groupReviewUnavailable);
          if (decisions.locks[unitId]) throw new PanelReviewIssue('content', reviewMessages.unlockGroup);
          if (pending && (pending.unitId !== unitId || pending.lineId !== body.lineId)) throw new PanelReviewIssue('content', reviewMessages.groupEditPending);
          const receipt = subject.independentReview;
          const scope = pending?.scope ?? (receipt?.judgment && Array.isArray(receipt.frames)
            ? createTeachingRepairScope(saved.doc, saved.revision, panelBlueprintRequirementsDigest(policy), 'copy_review',
              receipt.judgment as TeachingRepairScope['review'], receipt.operationId, receipt.frames as TeachingRepairScope['frames'],
              [{ unitId, reason: '编辑直接采用新原句。' }], undefined, false, false) : undefined);
          const revision = await replaceEditorLine(existing, saved.doc, unitId, body.lineId, body.text, origin, scope, guards);
          send({ accepted: true, revision }); return;
        } else if (body.operation === 'review') {
          if (!pending || pending.reviewSubmitted || pending.unitId !== unitId
            || (local ? !board.timingReady || boards.get(projectId)!==board || board.unreadableGroups.has(unitId) || board.timing.has(unitId)
              : Date.now() >= productionWorkDeadline(existing)))
            throw new PanelReviewIssue('content', reviewMessages.groupReviewUnavailable);
          if (local) {
            try {
              if(!sameBlueprintMode(existing.input,saved.doc.clipMentorAnalysis??{}))throw Error('blueprint_mode_mismatch');
              await checkedV2CopySubject(saved.doc);
            }
            catch { throw new PanelReviewIssue('content', reviewMessages.editorInvalid); }
          }
          releaseSlot = reserveSlot(projectId);
          assertEditorLocks(saved.doc, existing);
          next.projectRevision = saved.revision; next.stage = 'copy_review'; next.status = 'queued';
          next.repairs++; delete next.error; delete next.completed.copy_review; delete decisions.change; decisions.staged = { ...pending, reviewSubmitted: true, ...(local?{localCheckAt:Date.now()}:{}) };
          delete next.repairContext;
          next.completed.blueprint = {
            at: local ? existing.completed.blueprint!.at : Date.now(), artifact: {
              ...existing.completed.blueprint?.artifact,
              revision: saved.revision, analysisRevision: saved.doc.clipMentorAnalysis!.revision,
              teaching_edit: { baseRevision: pending.baseRevision, changes: [{ unit_id: unitId, line_id: pending.lineId }] },
            },
          };
          if(local)delete next.completed.blueprint.artifact.lightReview;
          await saveProductionControl(existing, next, productionTaskStore, guards, saved.doc, existing.sequence);
          launch(next);
        } else throw Error('不支持的蓝图编辑操作。');
      } else if (body.action === 'continue_analysis') {
        const reuseAnalysis = canResumeSavedAnalysis(existing);
        const restartUnpublished = failedInitialBreakdownWrite(existing);
        if (!canResumeUndispatchedAnalysis(existing) && !reuseAnalysis && !restartUnpublished) throw new Error('这次暂停不能从分析入口继续');
        releaseSlot = reserveSlot(existing.blueprintApproval?.sourceProjectId ?? projectId);
        if (isProjectConnected(projectId)) throw new Error('请先关闭该工程的 OpenChatCut 编辑器');
        if (restartUnpublished) {
          const materials = registeredAssets(saved.doc.assets);
          const delivery = existing.input.panelDelivery!;
          if (saved.doc.clipMentorAnalysis || !materials || materials[0].id !== existing.input.sourceAssetId
            || materials[1].id !== delivery.productAssetId || materials[1].sourceContentHash !== delivery.productAssetHash
            || materials[2]?.id !== delivery.salesAssetId || materials[2]?.sourceContentHash !== delivery.salesAssetHash
            || materials[3].id !== delivery.ctaAssetId || materials[3].sourceContentHash !== delivery.ctaAssetHash
            || !await registeredAssetsIntact(materials))
            throw Error('已上传的原素材已变化，不能接续分析');
          await readPanelSourceCriteria(projectId, materials[0], materials[2]);
          existing.projectRevision = saved.revision;
          recordTechnicalRecovery(existing);
        }
        if ((!restartUnpublished && saved.doc.clipMentorAnalysis?.source.asset_id !== existing.input.sourceAssetId)
          || saved.doc.timelines.some(timeline => timeline.items.length)) throw new Error('工程已有新改动，请先核对');
        const config = await settings(true);
        if ('unavailable' in config) throw new Error(config.unavailable);
        if (config.backend !== 'codex' || config.model !== existing.input.author.model) throw new Error('原任务的 Codex 模型配置已变化');
        if (reuseAnalysis) {
          const analysis = saved.doc.clipMentorAnalysis;
          if (!analysis?.source_breakdown || !analysis.evidence.length) throw new Error('已保存的分析记录缺失');
          existing.projectRevision = saved.revision;
          recordTechnicalRecovery(existing);
        }
        launch(existing);
      } else if (['approve_blueprint', 'revise_blueprint', 'produce_versions'].includes(String(body.action))) {
        if (!sameBlueprintMode(existing.input,saved.doc.clipMentorAnalysis??{})) throw Error('blueprint_mode_mismatch');
        if(existing.input.blueprintMode==='v3'&&body.action==='revise_blueprint')
          throw new PanelReviewIssue('content','V3 尚未开放模型返修。已暂停，请使用原句微调和本地复核。');
        const approving = body.action === 'approve_blueprint' || body.action === 'produce_versions';
        if (editorWriteUnpublished(existing, saved.revision)) throw Error('上一笔原句保存未完成，请重新采用。');
        if (editedGroupAwaitingReview(existing, saved.doc, saved.revision)) throw Error('请先复核编辑修改的原句。');
        assertEditorLocks(saved.doc, existing);
        const dual = !!existing.input.panelDelivery && !existing.input.panelDelivery.audience;
        if (body.action === 'approve_blueprint' && dual)
          throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
        if (body.action === 'revise_blueprint' && typeof body.text !== 'string' && body.blueprintOpinions === undefined) throw new Error('请填写修改意见');
        if (body.action === 'revise_blueprint' && isPanelBlueprintDraft(existing)
          && (existing.blueprintRequests?.direction?.adopted || existing.productionChildren?.length || existing.productionChild))
          throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
        if (approving && !previewReviewCredential()) throw Error(missingPreviewReviewCredential);
        const draftFeedback = body.action === 'revise_blueprint' && acceptsDraftBlueprintFeedback(existing, saved.revision)
          && !!saved.doc.clipMentorAnalysis?.blueprint.length;
        const productionConfirmation = body.action === 'produce_versions' && dual
          && !existing.blueprintApproval && existing.status === 'awaiting_blueprint' && existing.stage === 'copy_review'
          && saved.revision === existing.projectRevision;
        if (body.action === 'produce_versions' && !productionConfirmation) throw Error('当前版本尚不能开始制作');
        if (await pendingBlueprintPause(existing)) throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
        if ((!draftFeedback && !productionConfirmation && (existing.status !== 'awaiting_blueprint' || body.revision !== existing.projectRevision)) || body.revision !== saved.revision) throw new Error('蓝图版本已变化，请重新打开审片板');
        const actionPolicy = await readRequirements();
        if (!draftChecked(existing, saved.revision, actionPolicy) || productionConfirmation && existing.repairContext?.activeRepair?.pending_blueprint_feedback)
          throw Error('蓝图尚未完成教学自检');
        const access = await draftAccess(existing, saved, actionPolicy);
        const subject = await boardSubject(saved.revision, existing, actionPolicy, access?.notice);
        const presentation = boardPresentation(saved.doc);
        if (body.boardIdentity !== subject.identity || presentation && body.boardPresentation !== presentation) {
          res.statusCode = 409; send({ reason: 'review_board_changed' }); return;
        }
        const board = boards.get(projectId);
        if (!board || board.identity !== subject.identity || board.revision !== body.revision || board.criteriaDigest !== criteria?.digest || board.requirementsDigest !== requirementsDigest) {
          res.statusCode = 409;
          send({ reason: 'review_board_reload' });
          return;
        }
        await board.file;
        await board.assertUnchanged?.();
        const latest = await snapshot();
        const latestPolicy = await readRequirements(), latestCriteria = boundVisualCriteria(latestPolicy);
        const latestRequirements = latestPolicy ? digestValue(latestPolicy.brief.doneCriteria) : undefined;
        if (latest.revision !== body.revision || !draftChecked(existing, latest.revision, latestPolicy) || (await boardSubject(latest.revision, existing, latestPolicy, access?.notice)).identity !== body.boardIdentity || latestCriteria?.digest !== board.criteriaDigest || latestRequirements !== board.requirementsDigest)
          throw new Error('蓝图版本已变化，请重新打开审片板');
        if (productionConfirmation && latest.doc.clipMentorAnalysis?.import_origin === 'blueprint_v2'
          && !(await checkCopyProduction(latest.doc, 'clipmentor')).allowed)
          throw new PanelReviewIssue('content', reviewMessages.groupCorrection);
        if (productionConfirmation && requiresPictureChecks(existing, latest.doc)) {
          if (!board.timingReady || boards.get(projectId) !== board) throw new PanelReviewIssue('binding', blueprintNotices.groupTimingPending);
          if (board.unreadableGroups.size) throw new PanelReviewIssue('content', blueprintNotices.groupPicturesUnavailable);
          const hold = groupProductionHold(blueprintReviewGroups(latest.doc).map(group => {
            const lines = blueprintEditorLines(latest.doc, group.id);
            const disposition = retainedEditorDisposition(existing, latest.doc, latest.revision, group.id)
              ?? currentGroupReviewDisposition(existing, latest.revision, group.id, lines.map(line => line.id), subject.independentReview, latest.doc);
            return { level: withPictureTiming(disposition, board.timing.get(group.id)).level, locked: !!existing.editorDecisions?.locks[group.id] };
          }));
          if (hold) throw new PanelReviewIssue('content', hold);
        }
        if (productionConfirmation && !panelBlueprintProductionAvailable(existing, latest.revision, panelBlueprintRequirementsDigest(latestPolicy)))
          throw Error('当前版本尚不能开始制作');
        const projectKey = 'project:' + projectId, policyKey = handoffKey(projectId);
        const projectEntry = await getStoredEntry(projectKey), policyEntry = await getStoredEntry(policyKey);
        const guardedDoc = projectEntry.found ? runProjectMigrations(projectEntry.value)?.doc : null;
        if (!guardedDoc || revisionOf(guardedDoc) !== latest.revision
          || (policyEntry.found && digestValue(policyEntry.value) !== digestValue(latestPolicy))
          || (await readRequirements())?.digest !== latestPolicy?.digest)
          throw Error('蓝图版本已变化，请重新打开审片板');
        const guards = [{ key: projectKey, digest: digestValue(projectEntry.value) }, { key: policyKey, digest: policyEntry.found ? digestValue(policyEntry.value) : null }];
        const reviewDoc = subject.sibling ? combinePanelBlueprintEndings(latest.doc, subject.sibling.doc) : latest.doc;
        const reviewGroups = blueprintReviewGroups(reviewDoc);
        const reviewEndings = dual && approving ? blueprintReviewEndings(reviewDoc) : [];
        if (approving && dual && reviewEndings.length !== 2)
          throw new PanelReviewIssue('binding', reviewMessages.endingMissing);
        const review = approving ? bindBlueprintReview(body.blueprintReview, {
          revision: latest.revision, boardIdentity: subject.identity, groups: reviewGroups, endings: reviewEndings,
        }) : undefined;
        if (productionConfirmation) {
          // A direct confirmation is equivalent to the first actionable visit to this board.
          if (!existing.blueprintRequests?.final) {
            const offered = structuredClone(existing);
            publishFinalBlueprintRequest(offered, Date.now());
            if (!offered.blueprintRequests?.final) throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
            await saveProductionControl(existing, offered, productionTaskStore, guards, latest.doc, existing.sequence);
            Object.assign(existing, offered);
          }
          releaseSlot = reserveSlot(projectId);
          productionOpeningComparison(existing, latestPolicy, latest.doc);
          const children = await createBlueprintContinuations(existing, latest, latestPolicy, origin, guards, review);
          launchQueuedOutputs(children, origin);
          send({ accepted: true }); return;
        }
        let feedback: string | undefined;
        let unitIds: string[] | undefined;
        let opinions: BlueprintOpinionRecord | undefined;
        if (body.action === 'revise_blueprint' && body.blueprintOpinions !== undefined) {
          let prepared: ReturnType<typeof prepareBlueprintOpinions>;
          // The board may append a read-only sibling ending for display. Bind repairs to the editable document.
          try { prepared = prepareBlueprintOpinions(latest.doc, body.blueprintOpinions, latest.revision, subject.identity); }
          catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message === 'blueprint_opinion_total_too_long') throw new PanelReviewIssue('content', reviewMessages.feedbackLength);
            if (message === '意见提到的组号不在当前蓝图。') throw new PanelReviewIssue('content', reviewMessages.invalidGroup);
            if (opinionClarificationText.test(message)) throw new PanelReviewIssue('content', message);
            throw new PanelReviewIssue('content', reviewMessages.checkBoard);
          }
          if (!prepared.record) { send({ opinionPlacements: prepared.placements }); return; }
          if (prepared.confirmation && body.opinionConfirmation !== prepared.confirmation.token) {
            send({ opinionConfirmation: prepared.confirmation }); return;
          }
          opinions = prepared.record;
          opinions.confirmed = !!prepared.confirmation;
          const changes = opinions.opinions.filter(entry => entry.edits);
          if (!changes.length) {
            await saveProductionControl(existing, { ...structuredClone(existing), blueprintOpinionNotes: opinions }, productionTaskStore, guards, undefined, existing.sequence);
            send({ accepted: true, notesSaved: true }); return;
          }
          feedback = changes.length === 1 && changes[0].unitId === null ? changes[0].text : changes.map(entry => {
            const label = entry.unitId === null ? '整体意见' : reviewGroups.find(group => group.id === entry.unitId)?.label ?? '本组意见';
            return `［${label}］${entry.text}`;
          }).join('\n');
          unitIds = changes.some(entry => entry.unitId === null) ? undefined : changes.flatMap(entry => entry.unitId ? [entry.unitId] : []);
        } else if (body.action === 'revise_blueprint' && typeof body.text === 'string') {
          feedback = body.text;
          unitIds = panelFeedbackTarget(body.feedbackTarget, reviewGroups, false).unitIds;
        }
        if (body.action === 'revise_blueprint' && unitIds?.some(id => existing.editorDecisions?.locks[id]))
          throw Error('请只选择未锁定的组，或先解除涉及组的锁定。');
        releaseSlot = reserveSlot(existing.blueprintApproval?.sourceProjectId ?? projectId);
        if (draftFeedback) {
          if (latest.doc.clipMentorAnalysis?.source.asset_id !== existing.input.sourceAssetId)
            throw Error('蓝图对应的原片已变化，请重新打开审片板');
          const result = await queueDraftBlueprintFeedback(existing, latest.revision, feedback, productionTaskStore, guards, unitIds, opinions);
          if (result === 'queued') launch(existing);
          send({ accepted: true, saved: true, dispatched: result === 'queued' || result === 'already_dispatched', ...(result === 'limit' ? { reason: 'limit' } : {}) });
          return;
        }
        if (body.action === 'approve_blueprint') {
          assertVisualCriteriaPlan(latestCriteria, deliverySectionsFromDoc(latest.doc), latest.doc.clipMentorAnalysis?.source_breakdown?.units.map(u => u.unit_id), latest.doc.activeTimelineId);
          const teachingBrief = productionTeachingBrief(existing, latestPolicy, latest.doc);
          const gate = await checkCopyProduction(latest.doc, 'clipmentor', undefined, productionOpeningComparison(existing, latestPolicy, latest.doc),
            existing.input.panelDelivery?.editorialPolicy === 'exemplar-v1', teachingBrief ? await handoffDigest(teachingBrief) : undefined);
          if (!gate.allowed || latestPolicy && existing.completed.copy_review?.artifact.requirementsDigest !== latestRequirements
            || latestCriteria && !visualCriteriaPlanApproved(latestCriteria, latest.doc.clipMentorAnalysis?.production_copy_review))
            throw new Error('当前蓝图待独立审核，暂不能进入制作。');
        }
        if (body.action === 'approve_blueprint' && existing.input.panelDelivery) {
          const content = await currentCreatorDocument(latest.doc);
          const issues = panelDeliveryIssues(latest.doc, { ...existing.input.panelDelivery, bookends: 'layered-v1' }, content);
          assertPanelDeliveryReady(issues, issues.length ? undefined : await panelPartnerCardIssue(latest.doc, existing.input.panelDelivery, content));
        }
        await resolveHumanBlueprint(existing, body.revision, saved.revision, feedback, productionTaskStore, guards, unitIds, review, opinions);
        launch(existing);
      } else if (body.action === 'revise_preview' || body.action === 'accept') {
        if (existing.status !== 'awaiting_review' || body.renderId !== existing.completed.export?.artifact.renderId) throw new Error('预览已变化，请重新核对');
        if (body.action === 'accept') {
          if (body.previewWatched !== true || body.languageConfirmed !== true)
            throw new PanelReviewIssue('content', reviewMessages.finalChecks);
          await acceptProductionTask(existing, true, productionTaskStore,
            { digest: body.visualCriteriaDigest, renderId: body.renderId, wholePreviewConfirmed: body.previewWatched, watched: body.previewWatched });
        } else {
          if (existing.feedbackUsed) throw new PanelReviewIssue('content', reviewMessages.feedbackUsed);
          const target = panelFeedbackTarget(body.feedbackTarget, blueprintReviewGroups(saved.doc), true);
          if (sharedContentFeedbackLocked(existing, target.kind)) throw new PanelReviewIssue('content', reviewMessages.sharedContentFeedbackLocked);
          if (!previewReviewCredential()) throw Error(missingPreviewReviewCredential);
          const anchor = await productionFeedbackAnchor(existing, saved.doc);
          releaseSlot = reserveSlot(existing.blueprintApproval?.sourceProjectId ?? projectId);
          await productionFeedback(existing, {
            kind: target.kind, text: body.text, preview: anchor.preview, unit_ids: target.unitIds ?? [], item_ids: [],
            ...(target.range ? { output_range_seconds: target.range } : {}),
          }, productionTaskStore, saved.doc);
          launch(existing);
        }
      } else throw new Error('不支持的制作操作');
    }
    send({ accepted: true });
  } finally {
    releaseSlot?.();
  }
}
