import {planDirectorForV2,type DirectorResult} from './director-planner';
import {solveDirectorPlan,verifySharedDirectorPlan} from './director-plan-solver';
import type {DirectorPlan} from './director-plan-types';
import {productionTaskStore} from './production-task-store';
import {assembleV2Timeline, normalizeFrameSamplingArgs} from './production-v2-assembly';
import {withWordTiming} from '../../shared/voice-word-timing';
import {handoffDigest} from '../../shared/clipmentor-handoff';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';
import {copyTeachingPacketFromDoc} from '../../src/clipmentor/production-gate';
import {isExternalServerDirectTool} from '../../src/agent/external-tool-policy';
import {executeRun} from '../agent-runs/executor';
import {createRun} from '../agent-runs/store';
import {digestValue} from '../agent-runs/store-values';
import {canonicalServerRunToolCatalog} from '../agent-runs/tool-policy';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {currentExecutionView} from './execution-view';
import {feedbackProjectDigest} from './production-feedback';
import {assertProductionCanvas} from './production-format';
import {createProductionGatewayEffects} from './production-gateway-effects';
import {productionOpeningComparison} from './production-opening-policy';
import {productionBlueprintReadiness, verifyProductionNarrationFiles} from './production-readiness';
import {productionReviewRequirements, productionTeachingBrief} from './production-review-requirements';
import {productionWorkDeadline} from './production-shared-clock';
import type {ProductionTask, StageContext, StageWorker} from './production-types';
import {
  assertProductionEditAudio, checkProductionOutputApproval, isBoundCanvasReflow, prepareProductionEditParameters,
  prepareProductionEditPublication, runProductionExport, runProductionPreviewReview, runSavedProductionAudio,
} from './stage-audio-edit-export';
import {openProductionStageProject} from './stage-project-session';
import {boundVisualCriteria} from './visual-done-criteria';
import {applyProductionCaptionCards,plannedCaptionCardY,productionCaptionTrack} from './production-caption-cards';

type Editor = Awaited<ReturnType<typeof openProductionStageProject>>['editor'];
const editTools = new Set(['read_clipmentor_analysis', 'load_skill', 'edit_item', 'edit_asset',
  'view_asset_frames', 'view_timeline_frames', 'save_clipmentor_source_frame']);
const forbiddenEditTools = new Set(['revise_clipmentor_analysis', 'submit_voice', 'observe_clipmentor_source',
  'observe_clipmentor_source_video', 'submit_render_job', 'track_export']);

const openingUnderlay = '片头 original_underlay 用已审原片正常速度铺满片头配音，在上面放独立黑色 solid（color: "#000000"，transform.opacity 等于 layout.shade），'
  + '禁用视频亮度或滤镜压暗替代。show_sales 或 show_product 为 true 时，对应的绑定成绩图或商品图放在遮罩上方；'
  + '两项都未启用时不放前景图。需要前景图且无显式 picture.display 时，两层都从第 0 帧入场，'
  + '在配音结束前约 0.8–1.5 秒同帧退场，留原片承接过渡；有显式 picture.display 时严格执行已审区间，遮罩覆盖其全部。'
  + '遮罩及前景图均不得添加 keyframes，过渡用原生淡出或干切。无成绩不放成绩卡或成绩标题。';

const mobileTeaching = '宿主按 execution.audio[].caption_cards 放置唯一的分页口播字幕层。'
  + '秒数相对对应配音起点。剪辑只另放已审短标签，不另建口播字幕轨、不把口播文字烧进图层。'
  + '为画面中下部字幕预留空间，避免原片自带字与短标签堆叠。'
  + '讲解必须执行本组 explanation.picture 的已审教学剪法，不能整段平铺静音原片。'
  + '画中画、贴图和口碑图用 save_clipmentor_source_frame 截本组证据帧，清晰停留，适度放大或用柔和边框突出，避免用箭头指敏感细节。'
  + 'action_steps 优先用两三张本组动作关键帧。只有同窗内可见状态变化才可用一段连续动态示范，单段最多 6 秒，全片最多两组，可穿插本组定格，动态段仍须用本组已审短标覆盖至少一半时长，首尾可留白。静态口播、重复构图不可充数。'
  + '短标随动作出现，同屏最多一张黄底黑字短标，与下方至多两行的白字黑描边字幕和原片文字错开。'
  + '局部放大、对照只取本组源窗。'
  + '核对原声、教学画面、已审短标签及各段配音位置。';

type Execution=Awaited<ReturnType<typeof currentExecutionView>>;
export async function editDirectorPlan(task:ProductionTask, stage:StageContext, doc:ReturnType<Editor['getDoc']>,
  execution:Execution, plan=planDirectorForV2, store=productionTaskStore):Promise<DirectorPlan|undefined>{
  stage.signal.throwIfAborted();
  if(task.sharedProduction?.prepared){
    const shared=task.sharedProduction;
    const producer=await store.load(shared.projectId,shared.taskId);
    const artifact=producer.completed.edit?.artifact;
    stage.signal.throwIfAborted();
    if(!artifact)throw Error('director_plan_shared_digest_mismatch');
    if(artifact.directorPlan===undefined&&artifact.directorPlanSummary===undefined&&!producer.directorPlanSummary)return;
    verifySharedDirectorPlan(artifact.directorPlan,doc,execution);
    return artifact.directorPlan;
  }
  const unavailable:DirectorResult={status:'unavailable',reason:'planner_unavailable'};
  const skip=stage.remaining?.('model')===0&&!stage.hasEffect?.('model','director-plan');
  const result=skip?unavailable:await stage.effect<DirectorResult>('model','director-plan',async()=>{
    const proposal=await plan(doc,execution,task.input.author,stage.signal);
    stage.signal.throwIfAborted();
    const usage=task.editUsage??={turns:0,usageEvents:0,toolCalls:0,toolFailures:0,inputTokens:0,outputTokens:0};
    usage.turns++;
    usage.usageEvents+=proposal.requested===false?0:1;
    usage.inputTokens+=proposal.usage?.inputTokens??0;
    usage.outputTokens+=proposal.usage?.outputTokens??0;
    return proposal;
  },async()=>unavailable);
  stage.signal.throwIfAborted();
  return solveDirectorPlan(doc,execution,result,result.generated_at);
}

function publishedEdit(task:ProductionTask,artifact:Record<string,unknown>){
  if(artifact.directorPlanSummary)task.directorPlanSummary=artifact.directorPlanSummary as DirectorPlan['summary'];
  return {artifact};
}

export function recoverEditPublication(task:ProductionTask,doc:ReturnType<Editor['getDoc']>,opened:string,requirementsDigest:string){
  const pending=task.editPublication;
  if (!pending || pending.repairEpoch !== task.repairs || pending.feedbackUsed !== task.feedbackUsed
    || pending.requirementsDigest !== requirementsDigest
    || task.projectRevision !== undefined && task.projectRevision !== pending.baseRevision && task.projectRevision !== opened
    || opened !== pending.artifact.revision || feedbackProjectDigest(doc) !== pending.outputDigest) {
    throw Error('production_edit_publication_unconfirmed');
  }
  return publishedEdit(task,pending.artifact);
}

async function authorEdit(task: ProductionTask, stage: StageContext, editor: Editor, reflow: boolean) {
  const doc = editor.getDoc();
  const {author, authorBackend} = task.input;
  const backend = authorBackend ?? 'api';
  const execution = await currentExecutionView(doc, task.input.voice);
  const sharedEnd=task.sharedProduction?.prepared?task.sharedProduction.endFrame:undefined;
  const timeline=doc.timelines.find(entry=>entry.id===doc.activeTimelineId)!;
  const mobile = doc.clipMentorAnalysis?.import_origin === 'blueprint_v2' && !reflow
    && (sharedEnd===undefined||!!timeline.tracks?.[productionCaptionTrack]);
  const fresh = mobile && !task.repairContext?.activeRepair?.final_feedback
    && timeline.items.every(i=>i.startFrame+i.durationInFrames<=(sharedEnd??0));
  await stage.assertCurrent?.();
  if(fresh){
    const directorPlan=await editDirectorPlan(task,stage,doc,execution);
    const assembly=await assembleV2Timeline(doc,execution,async seconds=>{
      await stage.assertCurrent?.();
      const result = await editor.execute('save_clipmentor_source_frame', {assetId:execution.source.asset_id,seconds},
        'assembly-frame-'+seconds) as {asset?: typeof doc.assets[number]};
      if(!result.asset)throw Error('production_assembly_frame_missing');
      return result.asset;
    },sharedEnd,undefined,sharedEnd===undefined?directorPlan:undefined);
    editor.context.commands.applyDoc(assembly.doc);
    applyMobileCaptions(editor,execution,sharedEnd);
    return {runId:undefined,directorPlan};
  }
  const run = createRun({projectId: task.projectId, sessionGeneration: await currentAgentSessionGeneration(task.projectId),
    backend, provider: author.provider, model: author.model, context: {productionTaskId: task.taskId, stage: 'edit'}});
  const tools = canonicalServerRunToolCatalog(false, true).filter(tool =>
    !forbiddenEditTools.has(tool.name) && !(mobile&&['edit_captions','edit_track'].includes(tool.name))
    && (editTools.has(tool.name) || isExternalServerDirectTool(tool.name)));
  await executeRun(run, {backend, provider: author.provider, model: author.model, openAiApiMode: author.apiMode,
    cacheMode: 'short', maxOutputTokens: 8192, autonomousAcceptance: false, maxAcceptanceIterations: 1,
    origin: author.origin, tools, ...(authorBackend === 'codex' ? {localProductionCodex: true as const} : {}),
    instructions: '只执行已审蓝图和实测音频。源片原声正常播放，讲解回看视频静音。按现行逐句源窗、旁白时长和字幕原文组装原生实例。'
      + '配音以 execution.audio 中对应 line_id 的音频资产、实测时长和已审文字为准。仅在 speech_anchors 为 ready 时采用词级锚点，'
      + '禁止编造词级时间戳。'
      + '仅可对原片素材查询转写，禁止对生成配音调用 read_transcript 或 find_transcript。'
      + '用 edit_item 的 adds 在空时间线创建实例，用已有实例差异适配精修。各段版面竖屏清楚。片尾完整保留已审图片。'
      + '禁止独立纯字教学章卡替代证据画面。不得在片尾前复播成绩图，不得自行裁切放大片头成绩图。'
      + openingUnderlay
      + (mobile ? mobileTeaching : '')
      + '若图像时长不足，使用已登记同组证据，不慢放、循环或扩展到未审源窗。按实际组合帧自查，不改稿或自行导出。'
      + (reflow ? '保留所有实例和源窗，只将画布与排版恢复至 9:16。' : ''),
    messages: [{role: 'user', content: JSON.stringify({execution, feedback: task.repairContext?.activeRepair?.final_feedback,
      mapping: task.repairContext?.diagnostics?.execution_validation_error})}],
    host: {signal: stage.signal, maxTurns: Math.max(1, stage.remaining?.('model') ?? 1), deadlineAt: productionWorkDeadline(task),
      normalizeArgs: normalizeFrameSamplingArgs,
      beforeRequest: () => stage.effect('model', 'edit-author-' + task.attempts.model, async () => null).then(() => undefined),
      execute: (name, args, id) => editor.execute(name,args,id)},
  }).finally(()=>{
    const usage=task.editUsage??={turns:0,usageEvents:0,toolCalls:0,toolFailures:0,inputTokens:0,outputTokens:0};
    usage.turns++;
    usage.usageEvents+=run.metrics?.requests??0;
    usage.inputTokens+=run.metrics?.inputTokens??0;
    usage.outputTokens+=run.metrics?.outputTokens??0;
    usage.toolCalls+=run.events.filter(e=>e.type==='server-tool-request').length;
    usage.toolFailures+=run.events.filter(e=>e.type==='server-tool-result'&&(e.data as {success?:boolean}).success===false).length;
  });
  if (run.status !== 'completed') throw Error(run.error ?? 'production_edit_author_failed');
  if (mobile) applyMobileCaptions(editor,execution,sharedEnd);
  return {runId:run.id,directorPlan:undefined};
}

function applyMobileCaptions(editor:Editor, execution:Awaited<ReturnType<typeof currentExecutionView>>, sharedEnd?:number) {
    const doc=editor.getDoc();
    const lines = [...execution.packet.units.flatMap(unit=>unit.lines),
      ...(execution.packet.delivery_sections??[]).map(section=>section.line)];
    const captions = execution.audio.flatMap(audio => {
      if (audio.status !== 'reusable' || !audio.caption_cards) return [];
      const line = lines.find(entry=>entry.line_id===audio.line_id)!;
      return [{...audio,caption_cards:audio.caption_cards,approvedCaptions:line.caption_lines,labels:line.labels,
        y:plannedCaptionCardY(doc,execution.packet,audio.line_id)}];
    });
    editor.context.commands.applyDoc(applyProductionCaptionCards(doc,captions,sharedEnd));
}

export function productionVoiceArgs(voice:NonNullable<ProductionTask['input']['voice']>,
  line:{narration_ms:string;line_id:string}) {
  return withWordTiming({...voice, text: line.narration_ms, name: line.line_id, speed: 1, languageBoost: 'Malay'});
}

async function synthesizeMissingAudio(task: ProductionTask, editor: Editor) {
  const voice = task.input.voice;
  if (!voice) throw Error('production_audio_voice_required');
  const packet = await copyTeachingPacketFromDoc(editor.getDoc());
  const lines = [...packet.units.flatMap(unit => unit.lines), ...(packet.delivery_sections ?? []).map(section => section.line)];
  for (const line of lines) {
    const result = await editor.execute('submit_voice', productionVoiceArgs(voice, line), 'voice-' + line.line_id);
    if (result && typeof result === 'object' && 'error' in result) throw Error(String(result.error));
  }
  const doc = editor.getDoc();
  await verifyProductionNarrationFiles(doc, voice);
  return {artifact: {revision: editor.revision, analysisRevision: doc.clipMentorAnalysis!.revision,
    blueprintReadiness: await productionBlueprintReadiness(doc, voice)}};
}

export const runProductionOutputStage: StageWorker = async (task, stage) => {
  const {editor, locks, styleTeaching} = await openProductionStageProject(task, stage);
  editor.context.getAgentRunSignal = () => stage.signal;
  const opened = editor.revision;
  try {
    const doc = editor.getDoc();
    const policy = await productionReviewRequirements(task.projectId);
    const criteria = boundVisualCriteria(policy);
    if (task.stage === 'edit' && task.editPublication) {
      return recoverEditPublication(task,doc,opened,digestValue(policy?.brief.doneCriteria ?? []));
    }
    if (task.input.panelDelivery && !isBoundCanvasReflow(task, doc)) assertProductionCanvas(doc);
    const analysis = doc.clipMentorAnalysis;
    if (!analysis || analysis.source.asset_id !== task.input.sourceAssetId) throw Error('production_source_binding_changed');
    if (task.projectRevision && opened !== task.projectRevision) throw Error('production_project_revision_conflict');
    const openingComparison = productionOpeningComparison(task, policy, doc);
    const teachingBrief = productionTeachingBrief(task, policy, doc);
    const recheck = await checkProductionOutputApproval({task, doc, revision: opened, policy, criteria, openingComparison,
      strictEditorial: task.input.panelDelivery?.editorialPolicy === 'exemplar-v1',
      ...(teachingBrief ? {teachingBriefDigest: await handoffDigest(teachingBrief)} : {})});
    if (recheck) return recheck;
    switch (task.stage) {
      case 'audio': return await runSavedProductionAudio(task, editor, doc, analysis.revision) ?? await synthesizeMissingAudio(task, editor);
      case 'edit': {
        await assertProductionEditAudio(task, doc);
        const reflow = isBoundCanvasReflow(task, doc);
        if (reflow) locks.reflowBaseline = structuredClone(doc);
        await prepareProductionEditParameters(task, editor, doc, reflow);
        const {runId,directorPlan} = await authorEdit(task, stage, editor, reflow);
        const publication = await prepareProductionEditPublication({task, editor, stage, next: editor.getDoc(),
          beforeExecution: doc, analysisRevision: analysis.revision, runId, directorPlan, policy, styleTeaching});
        if (publication.kind === 'repair') return publication.result;
        await editor.commit();
        const saved = await loadOfflineStoredProject(task.projectId);
        if (!saved || saved.revision !== publication.artifact.revision
          || feedbackProjectDigest(saved.doc) !== feedbackProjectDigest(publication.doc)) throw Error('production_saved_readback_mismatch');
        return publishedEdit(task,publication.artifact);
      }
      case 'export': return await runProductionExport(task, editor, doc, stage.signal);
      case 'self_check': return await runProductionPreviewReview({task, editor, doc, stage, policy, criteria,
        ...createProductionGatewayEffects(task, stage, editor)});
      default: throw Error('production_output_stage_invalid');
    }
  } catch (error) {
    if ((task.stage === 'audio' || task.stage === 'edit') && task.projectRevision === opened && editor.revision !== opened) {
      const saved = await loadOfflineStoredProject(task.projectId);
      if (saved?.revision === editor.revision) task.projectRevision = editor.revision;
    }
    throw error;
  } finally {
    await editor.close();
  }
};
