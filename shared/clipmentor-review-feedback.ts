export type ReviewIssue={kind:'content'|'gate'|'binding';message:string}
export type ConfirmedBlueprintUse={revision:string;fields:string[];pictureReferencesIncomplete?:true}
export type IntakeBlueprintConfirmation=({status:'confirmed'}&ConfirmedBlueprintUse)|{status:'none'|'unavailable'}

export function supplementalWholeFilmFinding(value:{status?:unknown;finding_kind?:unknown;frozen_topic_checks?:unknown}|undefined){
  const closing=value?.frozen_topic_checks;
  return value?.status==='fix'&&value.finding_kind==='new_topic'
    &&!(closing&&typeof closing==='object'&&'closing_status' in closing&&closing.closing_status==='fail');
}

export const confirmedPicturesIncomplete='档案中的逐句画面依据或事实边界不完整。';

const groupReviewNotices={
  groupTimingPending:'打开蓝图后可核对讲解和画面的时长。',
  groupCorrection:'请先核清蓝图中待修正的组。',
  groupChoice:'请先对有取舍的组选择保留或改句。',
  groupPicturesUnavailable:'有一组画面暂时无法完整显示。',
} as const;

export type SelectionReviewSummary = {
  wholeFilmPassed: boolean
  wholeFilmIssue?: string
  groups: Array<{
    position: number
    decision: string
    takeaway: string
    passed: boolean
    issue?: string
    evidence?: string
  }>
}

export const reviewMessages={
  preview_review_receipt_unavailable:'复核没有返回有效回执。请核对服务状态，避免重复提交。',
  preview_review_timeout_unconfirmed:'复核超时，服务端结果未知。请先核实上次请求。',
  preview_review_incomplete_generation:'复核答复被截断，请联系维护人员检查生成限制。',
  preview_review_invalid_judgment_schema:'复核答复格式错误，请联系维护人员核对响应。',
  preview_review_evidence_unverified:'复核证据未通过核验，请核对原片及对应段落。',
  preview_retry_original_outcome_unavailable:'未能查到上次结果，已停止自动提交。',
  uploadUncertain:'复核传输中断，上次请求可能已计费。',
  producerUnavailable:'无法读取已合作版的制作状态，请刷新后核对。',
  preview_retry_content_review_required:'本次复核未通过，请查看成片并核对退回原因。',
  producerStopped:'共用片段的制作已停止，请先处理已合作版。',

  ...groupReviewNotices,
  unlockGroup:'请先解除本组锁定，再修改口播。',
  groupEditPending:'请先核对上次改过的句子。',
  editorInvalid:'这句未通过文字检查，请核对后修改，或撤销本次改句。',
  groupReviewUnavailable:'这次复核暂不可用，已保存的原句仍可查看和试听。',
  analysisPaused:'原片分析已暂停，已上传素材仍在。',
  analysisReferencePaused:'同一处引用补调后仍未通过。已保留回执，待维护侧核对。',
  paused:'制作已暂停，进度已保存。',
  choicesRetained:'现有讲解已保留。选题变更需由你决定。',
  openingPaused:'片头画面时长不够，制作已暂停。',
  bothPreviews:'两个版本中相同的片段需要一起核对。',
  v3PreviewExecutionOnly:'V3 暂未开放成片内容返修，请选择画面或标注调整，或在蓝图阶段微调原句。',
  sharedContentFeedbackLocked:'这两版已共用正文，当前成片不能单独修改讲解或回放安排。',
  reviewPaused:'成片复核暂未完成。',
  updated:'请刷新后查看当前版本。',
  sameIssue:'本次修改已暂停，当前版本仍可查看。',
  selectionRepairPaused:'选题复核已暂停。已通过的组保留，仅需处理仍未通过的选题。',
  repairScopeUnlocated:'无法定位返修范围，已保留审核回执，待维护侧核对。',
  categoryComparisonPending:'同类视频的参照还不足，请查看本版蓝图中待核的比较。',
  teachingEvidencePending:'有一处讲解的依据还需核对，请查看本版蓝图的审核意见。',
  endingSpeechPending:'片尾口播需要核对，请查看这一版给两类达人的合作邀请。',
  filmTeachingPending:'整片还有待核对的内容，请查看蓝图的整体审核意见。',
  checkBoard:'请查看当前蓝图，按需提交修改意见。',
  blueprintPictureRejected:'独立审核指出画面与讲解有偏差。请查看审片板上的审核原文。',
  refreshBoard:'请刷新蓝图后重新确认。',
  emptyBoard:'当前蓝图暂无讲解可供审核。',
  feedbackTarget:'请选择意见针对的片段、讲解组或整部成片。',
  openingPerformanceMissing:'请联系维护人员核实并登记成绩图中的播放量、销量和成交额。素材已保存。',
  openingMetricsConfirm:'请先核对数字，并确认各项都只统计这支原片的同一范围。',
  openingMetricsRefresh:'成绩图或识别结果已变化。请查看当前结果后重新确认。',
  confirmedBlueprintUnavailable:'未能读回这支原片的已确认蓝图。素材已保存，请联系维护人员核对。',
  confirmedBlueprintChanged:'确认蓝图登记已变化，请刷新后再开始。',
  openingPerformanceDeclaration:'成绩数字格式无法放入片头，请联系维护人员核对原片成绩声明。',
  feedbackRangeEmpty:'这段时间没有包含完整片段，请扩大时间段，或改选一组。',
  endingMissing:'片尾素材暂时无法显示。',
  previewUnavailable:'当前预览或随片资料暂不可用。',
  deliveryCheckUnavailable:'成片可以观看，暂时不能确认或下载。',
  commission:'请核对片尾的佣金等合作数字。',
  feedbackLength:'意见总字数太多，请缩短后再提交。',
  invalidGroup:'当前蓝图没有这个讲解组，请核对组号。',
  finalChecks:'请分别确认已看过成片和已核过马来语。',
  feedbackUsed:'本版修改机会已用完。',
} as const

export const opinionScopeText=/^(?:(?:(?:第 [1-9]\d* 组|整体意见)(?:第 [1-9]\d* 句已确认保留。|只可修改已确认的句子。))|本次意见的讲解组顺序或数量被改动。|第 [1-9]\d* 组未收到修改意见。|整体、片头或片尾未收到修改意见。)(?: 同一问题再次出现，修改已暂停。)?$/u
export const opinionClarificationText=/^(?:第 [1-9]\d* 组|整体意见)，请写清(?:希望保留和修改的内容|要改的是第几句)。$/u

const publishedMessages=new Set<string>(Object.values(reviewMessages))
const fallback={content:reviewMessages.checkBoard,gate:reviewMessages.paused,binding:reviewMessages.updated}

export function readReviewIssue(value:unknown):ReviewIssue|undefined {
  if(!value||typeof value!=='object'||!('kind' in value))return
  const {kind}=value
  if(kind!=='content'&&kind!=='gate'&&kind!=='binding')return
  const text='message' in value?value.message:undefined
  return {kind,message:typeof text==='string'&&(publishedMessages.has(text)||kind==='content'&&(opinionScopeText.test(text)||opinionClarificationText.test(text)))?text:fallback[kind]}
}

export const sourceAsrSetupNotice = '请先配置原片转写凭据和新加坡服务地址。';

export const blueprintNotices={
  ...groupReviewNotices,
  reviewTransport:'复核服务暂时未返回结果，已保留首稿。本稿暂不能制作，可提交修改意见。',
  reviewRejected:'复核建议修改，但改稿未通过检查。已保留首稿，请核对讲解并提交修改意见。',
  reviewMissing:'蓝图缺少有效复核结果，请重新送审后再制作。',
  editorPending:'已保存改句，请检查本组口播与画面，或撤销改句。',
  editorChecked:'已检查改句的文字和画面时长。请逐组确认讲解与画面相符，再开始制作。',
  saved:'意见已保存，正在修改蓝图。',
  paused:'意见已保存，本次修改已暂停。',
  service:'制作服务暂时不可用，蓝图仍可查看。',
  checkStopped:'蓝图检查已暂停，仍可查看当前版本。',
  directionsUnavailable:'蓝图备选暂时无法打开，请联系维护人员恢复已核对的方案。',
  sourceObservationStopped:'原片核对暂停了。可查看已保存的蓝图，独立审核尚未开始。',
  picturesPending:'部分画面待核。请看片确认这版画面能支撑讲解，再决定是否继续制作。',
  checking:'蓝图检查尚未完成，暂不能开始制作。',
} as const
