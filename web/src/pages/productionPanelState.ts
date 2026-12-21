const phases = ['notes', 'draft', 'polish', 'review'] as const
type Phase = typeof phases[number]
export type BlueprintProgress = {
 currentPhase?:Phase
 completedPhases:Phase[]
 phaseStartedAt?:number
 serverNow?:number
}

export function blueprintClock(task:{stage:string;status:string;blueprintProgress?:BlueprintProgress}, localNow:number){
 const progress=task.blueprintProgress
 if(task.stage!=='blueprint'||task.status!=='running'||!progress)return
 const {currentPhase,completedPhases,phaseStartedAt,serverNow}=progress
 if(!currentPhase||!phases.includes(currentPhase)||!Array.isArray(completedPhases)
   ||!completedPhases.every(phase=>phases.includes(phase))||completedPhases.includes(currentPhase)
   ||typeof phaseStartedAt!=='number'||!Number.isFinite(phaseStartedAt)
   ||(serverNow!==undefined&&!Number.isFinite(serverNow)))return
 return {currentPhase,completedPhases,elapsedAtRead:(serverNow??localNow)-phaseStartedAt}
}

export function blueprintDelay(elapsedAtRead:number, sinceRead:number){
 const elapsed=Math.max(0,elapsedAtRead+sinceRead)
 return {delayed:elapsed>30_000, seconds:Math.floor(elapsed/1000)}
}

type BoardTask={status:string;stage:string;revision?:string;blueprintRevision?:string;blueprintConfirmed?:boolean;previewPending?:boolean}
type BlueprintConfirmationTask={stopReason?:string;canConfirmBlueprint?:boolean;dualBlueprint?:boolean;canApproveBlueprint?:boolean}
export function canConfirmBlueprint(task?:BlueprintConfirmationTask|null){
 return !!task&&task.stopReason!=='maintenance'&&(!!task.canConfirmBlueprint||!task.dualBlueprint&&task.canApproveBlueprint===true)
}
export function reviewableBlueprintRevision(task?:BoardTask|null){
 if(!task || !['blueprint','copy_review'].includes(task.stage))return undefined
 if(task.status!=='awaiting_blueprint' && (task.blueprintConfirmed || task.status!=='blocked'))return undefined
 return task.blueprintRevision ?? (task.status==='awaiting_blueprint'?task.revision:undefined)
}

type ProgressTask={stage:string;status:string;active:boolean;stopReason?:string;blueprintConfirmed?:boolean}
export function productionProgress(task:ProgressTask,sharedTask?:ProgressTask){
 const source=task.status==='waiting'&&sharedTask?sharedTask:task
 const preparing=!source.blueprintConfirmed&&['analysis','blueprint','copy_review'].includes(source.stage)
 const labels=preparing?['分析原片','生成蓝图','核对蓝图']:['准备','配音','剪辑','片尾与预览']
 const current=preparing?['analysis','blueprint','copy_review'].indexOf(source.stage):source.stage==='audio'?1:source.stage==='edit'?2:['export','self_check'].includes(source.stage)?3:0
 const waiting=task.status==='cancelled'||task.status==='waiting'&&(!sharedTask?.active||current===3)
 return labels.map((label,index)=>({label,
  state:(index<current?'done':waiting?'pending':index===current?(source.stopReason==='maintenance'?'pending':source.stopReason?'failed':source.active?'active':'pending'):'pending') as 'done'|'pending'|'failed'|'active'
 }))
}

export function showSharedBlueprint(task?:BoardTask){
 return !task || task.status==='awaiting_blueprint' || !!reviewableBlueprintRevision(task) || !task.blueprintConfirmed && ['analysis','blueprint','copy_review'].includes(task.stage) && !['awaiting_review','completed','cancelled'].includes(task.status)
}

export function productionPageTitle(task?:BoardTask){
 if(task?.previewPending)return '视频预览'
 if(task?.status==='awaiting_review'||task?.status==='completed')return '预览与下载'
 if(task?.status==='awaiting_blueprint'||reviewableBlueprintRevision(task))return '审蓝图'
 return task?.blueprintConfirmed?'制作视频':'生成蓝图'
}

export function productionActivity(task?:ProgressTask){
 if(task?.status==='queued')return '等待空位'
 if(!task?.active)return '待继续'
 if(task.blueprintConfirmed&&['blueprint','copy_review'].includes(task.stage))return '正在调整画面'
 const labels:Record<string,string>={analysis:'正在分析原片',blueprint:'正在生成蓝图',copy_review:'正在生成蓝图',audio:'正在准备配音',edit:'正在剪辑',export:'正在生成预览',self_check:'正在复核成片'}
 return labels[task.stage]??'处理中'
}

type PreviewTask=ProgressTask&{renderId?:string;previewPending?:boolean;previewNeedsChanges?:boolean;previewReviewed?:boolean;deliveryHeld?:boolean;
 deliveryUnavailable?:boolean;canAcceptPreview?:boolean}

export function hasPlayablePreview(task?:PreviewTask){
 return !!task?.renderId&&(task.previewPending===true||task.status==='awaiting_review'||task.status==='completed')
}

export function previewActions(task?:PreviewTask) {
 const watchable=hasPlayablePreview(task)
 const held=!!(task?.deliveryHeld||task?.previewNeedsChanges)
 const available=watchable&&!held&&!task?.deliveryUnavailable
 return {watchable,held,canConfirm:available&&task?.status==='awaiting_review'&&task.canAcceptPreview===true,
  canDownload:available&&task?.status==='completed',canDownloadDraft:available&&task?.previewPending===true}
}

export function previewStatus(task?:PreviewTask,readFailed=false){
 if(!task)return readFailed?'读取状态失败':'正在读取'
 if(task?.deliveryHeld||task?.previewNeedsChanges)return '需修改'
 if(task&&(task.previewPending||['awaiting_review','completed'].includes(task.status))&&!hasPlayablePreview(task))return '预览暂不可用'
 if(task?.status==='completed')return previewActions(task).canDownload?'可下载':'暂不可下载'
 if(task?.status==='awaiting_review')return previewActions(task).canConfirm?'待确认':'暂不能确认'
 if(task?.previewPending)return task.status==='blocked'?'复核已暂停':task.active&&task.stage==='self_check'?'复核中':'待复核'
 if(task?.status==='awaiting_blueprint')return '待审蓝图'
 if(task?.status==='cancelled')return '已取消'
 if(task?.status==='blocked')return '制作已暂停'
 if(task?.status==='queued')return '等待空位'
 if(task?.status==='waiting')return '等另一版剪完'
 return '制作中'
}

export function previewSummary(task:PreviewTask, playbackFailed:boolean, canWriteOpinion:boolean){
 const actions=previewActions(task)
 const status=playbackFailed||!actions.watchable?'视频暂时播不了':actions.canDownload?'成片可以下载':'可以看片'
 if(playbackFailed)return {status, action:'请重新加载视频。', wait:'加载成功后可继续。'}
 if(!actions.watchable)return {status, action:'请查看制作进度。', wait:'预览重新就绪后可以看片。'}
 if(actions.held)return {status, action:'成片需要修改。', wait:'修改完成前暂不能确认。'}
 if(task.previewPending)return {status, action:canWriteOpinion?'可以先写意见。':'可以先看当前版本。', wait:task.status==='blocked'
  ?'复核已暂停，完成复核后才能确认成片。':'复核还没完成，复核完成后才能确认成片。'}
 if(actions.canDownload)return {status, action:'请下载成片和需要的随片资料。', wait:'无需等待。'}
 if(actions.canConfirm)return {status, action:'看片、提意见，核对无误后确认成片。', wait:'无需等待。'}
 return {status, action:'请查看下方提示。', wait:'暂时不能确认成片。'}
}
