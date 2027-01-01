import type {DirectorPlanSummary} from '../../../server/clipmentor/director-plan-types'
import {useT} from '../../../src/i18n/locale'
import {openingMetricKeys, openingPerformanceShape, type OpeningEvidenceImages, type OpeningPerformanceResults} from '../../../shared/clipmentor-opening-metrics'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Check, Download, Play } from 'lucide-react'
import { BLUEPRINT_OPINION_MAX_LENGTH, BLUEPRINT_OPINION_TOTAL_MAX_LENGTH, type BlueprintOpinion, type BlueprintOpinionConfirmation, type BlueprintOpinionDifference, type BlueprintOpinionPlacement } from '../../../shared/clipmentor-blueprint-opinions'
import { sourceAsrSetupNotice, blueprintNotices, confirmedPicturesIncomplete, readReviewIssue, reviewMessages, type ConfirmedBlueprintUse, type IntakeBlueprintConfirmation, type ReviewIssue, type SelectionReviewSummary } from '../../../shared/clipmentor-review-feedback'

import { ProgressNode } from '../components/processing/ProgressNode'
import { blueprintClock, blueprintDelay, type BlueprintProgress, canConfirmBlueprint as mayConfirmBlueprint, hasPlayablePreview, previewActions, previewStatus, previewSummary, productionProgress, productionActivity, productionPageTitle, reviewableBlueprintRevision, showSharedBlueprint } from './productionPanelState'

import { projectResource, type TaskNavigation, type TaskView } from './taskNavigation'
import { useReviewDraft } from './useReviewDraft'
import {BlueprintGroupEditor,type EditorGroup,type GroupEdit} from './BlueprintGroupEditor'

export const productionEndpoint = `${__CLIPMENTOR_API_BASE_PATH__}/production`

function ConfirmationUse({confirmation}:{confirmation:ConfirmedBlueprintUse}){
  const fields=Array.isArray(confirmation.fields)?confirmation.fields.filter(field=>typeof field==='string'&&field.trim()):[]
  return <p role="status">{fields.length>0&&<>历史蓝图 {confirmation.revision} 记录了{fields.join('、')}。本次将重新生成，请以当前蓝图为准。</>}
    {(!fields.length||confirmation.pictureReferencesIncomplete)&&confirmedPicturesIncomplete}</p>
}

export type Task = {
  taskId?:string;sourceTaskId?:string
  status: string; stage: string; revision?: string; active: boolean; sequence: number
  stopReason?: 'materials' | 'limit' | 'service' | 'maintenance'; feedbackUsed: boolean; renderId?: string; hasBlueprintFeedback?:boolean; dualBlueprint?: boolean
  visualCriteria?: { digest: string }; downloadName?:string
  attachments?: {assetId:string;fileName:string}[]; attachmentUnavailable?:boolean; deliveryUnavailable?:boolean
  directorSummary?:DirectorPlanSummary
  retryOffer?:{kind?:'uncertain_submission'|'invalid_judgment_schema';renderId:string;videoSha256:string;priorOperationId:string}
  blueprintProgress?:BlueprintProgress
  viewingNotesDegraded?:boolean
  editUsage?:{turns:number;usageEvents:number;toolCalls:number;toolFailures:number;inputTokens:number;outputTokens:number}
  inheritedBlueprint?:ConfirmedBlueprintUse
  boardIdentity?:string; boardPresentation?:string; blueprintRevision?: string; canApproveBlueprint?: boolean; blueprintMessage?: string
  canSubmitBlueprintOpinions?: boolean
  blueprintOpinionDifferences?:{overall?:BlueprintOpinionDifference;groups:BlueprintOpinionDifference[]}
  productionDifferences?:Task['blueprintOpinionDifferences']
  previewExecutionOnly?:boolean
  localBlueprintEditsOnly?:boolean
  editableEndings?:Array<{audience:string;ms:string;zh:string}>
  editorGroups?:EditorGroup[]
  reviewGroups?:Array<{id:string;label:string}>
  previewChapters?:Array<{id:string;label:string;seconds:number}>
  previewCues?:{fps:number;groups:Array<{id:string;label:string;lines:Array<{
    id:string;narration:string;seconds:number;end:number;picture?:{replaySeconds:number;stillSeconds:number};cues:Array<{text:string;seconds:number}>
  }>}>,overlays:Array<{id:string;text:string;seconds:number}>}
  previewDuration?:number; previewReviewed?:boolean
  canAcceptPreview?:boolean; previewPending?:boolean; previewNeedsChanges?:boolean; previewFeedbackUnavailable?:boolean; deliveryHeld?:boolean; reviewIssue?:ReviewIssue
  canConfirmBlueprint?: boolean; audience?: 'new_contact' | 'existing_partner';blueprintConfirmed?:boolean
  confirmedAt?: number
  canContinueAnalysis?: boolean; canContinueBlueprintReview?: boolean
  selectionReview?: SelectionReviewSummary
  finalBlueprintReview?:boolean; canPauseBlueprint?:boolean; canResumeBlueprint?:boolean; canRetryBlueprintDraft?:boolean; canResumeSourcePreparation?:boolean
  blueprintPause?:'stopping'|'saved'
  blueprintChoice?:BlueprintChoice
}
export type Audience = 'new_contact' | 'existing_partner'

function SelectionReview({review,paused}:{review:SelectionReviewSummary;paused:boolean}) {
  const passed=review.groups.filter(group=>group.passed)
  const [copyResult,setCopyResult]=useState('')
  const copy=async()=>{
    const text=passed.map(group=>[`第 ${group.position} 组选题`,group.decision,group.takeaway].filter(Boolean).join('\n')).join('\n\n')
    try{await navigator.clipboard.writeText(text);setCopyResult('已复制通过的选题。')}
    catch{setCopyResult('未能复制，可以展开选题后选中文字复制。')}
  }
  return <section className="cm-selection-review" aria-label="选题进度">
    {!paused&&<p role="status">{passed.length?'可以先看已通过的选题，其余还在完善。':'正在核对选题。'}</p>}
    {paused&&review.wholeFilmIssue&&<p>{review.wholeFilmIssue}</p>}
    <ul>
      {(paused?review.groups:passed).map(({position,decision,takeaway,passed,issue,evidence})=><li key={position}>
        <details open={!passed}>
          <summary><strong>第 {position} 组{decision&&<> · {decision}</>}</strong><span>{passed?'选题通过':'待处理'}</span></summary>
          {takeaway&&<p>{takeaway}</p>}
          {!passed&&<dl>
            <div><dt>待解决的问题</dt><dd>{issue||'这组选题还需核对。'}</dd></div>
            <div><dt>原片依据</dt><dd>{evidence||'请回看这组对应的原片片段。'}</dd></div>
          </dl>}
        </details>
      </li>)}
    </ul>
    {paused&&<p>进度已保存。通过的选题可以先带走，完整蓝图还没准备好。</p>}
    {paused&&passed.length>0&&<button className="cm-button secondary" type="button" onClick={()=>void copy()}>复制已通过的选题</button>}
    {copyResult&&<p role="status">{copyResult}</p>}
  </section>
}
type BlueprintChoice = {
  id:string;selected?:string;questions?:Array<{question:string;answers:string[]}>
  options:Array<{id:string;label:string;changes:string[];answers?:string[]}>
}

function BlueprintDirectionReview({batch,pending,preview,onSelect}:{
  batch:BlueprintChoice;pending:boolean;preview:(id:string)=>string;onSelect:(id:string)=>void
}){
  const [answers,setAnswers]=useState<Record<number,string>>({})
  const matched=batch.questions&&batch.options.find(option=>option.answers?.every((answer,index)=>answers[index]===answer))
  const options=batch.questions?(matched?[matched]:[]):batch.options.filter(option=>!batch.selected||option.id===batch.selected)
  return <section className="cm-selection-review" aria-label="选择蓝图方向">
    <h3>选择这支蓝图的讲法</h3>
    {batch.questions?.map((item,index)=><fieldset key={item.question} disabled={pending}>
      <legend>{item.question}</legend>
      {item.answers.map(answer=><label key={answer}>
        <input type="radio" name={batch.id+'-'+index} checked={answers[index]===answer}
          onChange={()=>setAnswers(current=>({...current,[index]:answer}))} /> {answer}
      </label>)}
    </fieldset>)}
    {options.map(option=><article key={option.id}>
      <strong>{option.label}</strong>
      <ul>{option.changes.map((change,index)=><li key={index}>{change}</li>)}</ul>
      <div className="cm-task-actions">
        <a className="cm-button secondary" href={preview(option.id)} target="_blank" rel="noopener">查看这版的口播和画面</a>
        <button className="cm-button secondary" disabled={pending} onClick={()=>onSelect(option.id)}>
          {batch.selected?'继续采用此版':batch.options.length===1?'采用简洁版，打开蓝图':'采用此版，打开蓝图'}
        </button>
      </div>
    </article>)}
  </section>
}

export const audienceTitleFor=(audience:Audience)=>audience==='new_contact'?'新建联达人版':'已合作达人版'
const playbackTime=(seconds:number)=>`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`
const openingMetricLabels={views:'播放量',orders:'订单量',units:'商品销量',revenue:'成交额'} as const
type OpeningMetrics=
  |{status:'ready';identity:string;results:OpeningPerformanceResults;images:OpeningEvidenceImages}
  |{status:'unreadable'|'unavailable'}
type Clock = NonNullable<ReturnType<typeof blueprintClock>> & {receivedAt:number}

function BlueprintWait({clock}:{clock:Clock}){
  const t=useT()
  const [,tick]=useState(0)
  useEffect(()=>{
    const timer=setInterval(()=>tick(value=>value+1),1000)
    return ()=>clearInterval(timer)
  },[])
  const {delayed,seconds}=blueprintDelay(clock.elapsedAtRead,performance.now()-clock.receivedAt)
  if(!delayed)return null
  const labels={notes:t('原片视听分析'),draft:t('蓝图初稿'),polish:t('口播精修'),review:t('终审核验')}
  const saved=clock.completedPhases.map(phase=>labels[phase]).join(' · ')
  return <div className="cm-blueprint-wait">
    <strong>{labels[clock.currentPhase]} <span role="timer">{t('已用时 {seconds} 秒',{seconds})}</span></strong>
    <div role="status">
      {saved&&<p>{t('{phases} 已完成并自动保存。',{phases:saved})}</p>}
      <p>{t('蓝图会在后台继续生成。你可以离开此页或处理其他项目，已保存的进度不会丢失。')}</p>
    </div>
  </div>
}

type State = { task: Task | null; clock?:Clock; unavailable?: string; openingMetrics?:OpeningMetrics; confirmedBlueprint?:IntakeBlueprintConfirmation;
  outputs?: {audience:Audience}[]; outputOwner?:{taskId:string;sequence:number} }

export function matchesPanelOutput(task: Task | null | undefined, audience: Audience, sourceTaskId?: string): task is Task {
  return !!task && (sourceTaskId ? task.sourceTaskId === sourceTaskId && task.audience === audience && !!task.taskId
    : !task.audience || task.audience === audience)
}
type ActionReceipt = { accepted?: boolean; reason?: string; issue?:unknown; notesSaved?:boolean; dispatched?:boolean;
  opinionConfirmation?:BlueprintOpinionConfirmation;opinionPlacements?:BlueprintOpinionPlacement[] }
type FeedbackDraft = {key:string;text:string;target?:string;confirmed?:boolean;start?:string;end?:string;kind?:'content'|'execution'}
type OpinionDraft = {key:string;entries:BlueprintOpinion[]}
const validFeedbackDraft=(draft:FeedbackDraft)=>typeof draft.text==='string'
  &&[draft.target,draft.start,draft.end].every(value=>value===undefined||typeof value==='string')
  &&(draft.confirmed===undefined||typeof draft.confirmed==='boolean')
  &&(draft.kind===undefined||draft.kind==='content'||draft.kind==='execution')
const validOpinionDraft=(draft:OpinionDraft)=>Array.isArray(draft.entries)&&draft.entries.every(entry=>
  !!entry&&(entry.unitId===null||typeof entry.unitId==='string')&&typeof entry.text==='string')
const noGroups:NonNullable<Task['reviewGroups']>=[]
const sameDraft=(first:unknown,second:unknown)=>JSON.stringify(first)===JSON.stringify(second)
const serviceUnavailable = '制作暂时不可用，已保存的内容不受影响。'
const materialsUnavailable = '请确认原片、商品图和招募海报都能打开。'
const boardRequestTimeout = 30_000
const publicBlueprintNotices=new Set<string>([...Object.values(blueprintNotices),reviewMessages.commission])
const reviewCopy:Record<string,string>={
  [reviewMessages.analysisPaused]:'原片分析暂停了，素材都在，无需重传。',
  [reviewMessages.paused]:'已暂停，进度已保存，无需重新上传。',
  [reviewMessages.choicesRetained]:'现有讲解先保留。要不要换讲解的角度，由你来定。',
  [reviewMessages.openingPaused]:'片头画面不够长，制作暂停了，需要调整片头。',
  [reviewMessages.bothPreviews]:'两个版本共用的片段，改一处两边都会变，请一起核对。',
  [reviewMessages.reviewPaused]:'复核还没完成，可先看片。',
  [reviewMessages.updated]:'请刷新页面，查看最新版本。',
  [reviewMessages.sameIssue]:'这次修改暂停了，当前版本仍可查看。',
  [reviewMessages.checkBoard]:'请看一下当前蓝图，有意见就提交。',
  [reviewMessages.refreshBoard]:'蓝图有更新，请刷新后再确认。',
  [reviewMessages.emptyBoard]:'当前蓝图里还没有讲解内容可审。',
  [reviewMessages.feedbackTarget]:'请选择意见针对哪里：某一段、某一组，或整支视频。',
  [reviewMessages.endingMissing]:'片尾素材暂时显示不出来。',
  [reviewMessages.previewUnavailable]:'预览或随片资料暂时用不了，稍后再试。',
  [reviewMessages.commission]:'请核对片尾的佣金等合作数字是否正确。',
  [reviewMessages.feedbackLength]:'意见太长，请删减后再提交。',
  [reviewMessages.invalidGroup]:'蓝图里没有这一组，请核对组号。',
  [reviewMessages.finalChecks]:'请分别勾选「我已看过成片」和「我已核对口播和字幕」。',
  [reviewMessages.feedbackUsed]:'这一版的修改次数已用完，可联系维护人员。',
  [blueprintNotices.saved]:'意见已保存，正在改蓝图，无需操作。',
  [blueprintNotices.paused]:'意见已保存，但这次修改暂停了，当前版本仍可查看。',
  [blueprintNotices.service]:'制作暂时不可用，蓝图仍可查看，已有内容不受影响。',
  [blueprintNotices.checkStopped]:'核对蓝图暂停了，当前版本仍可查看。',
  [blueprintNotices.checking]:'蓝图还在核对，核对完才能开始制作。',
}
const displayReviewCopy=(message:string)=>reviewCopy[message]??message

function BlueprintOpinionChanges({differences}:{differences:NonNullable<Task['blueprintOpinionDifferences']>}) {
  const sections=[...(differences.overall?[differences.overall]:[]),...differences.groups]
  return <div className="cm-feedback-summary">
    {sections.map(section=><details key={section.label}><summary>{section.label} · 修改对照</summary>
      {section.changes.length===0&&<p>本次未改动。</p>}
      {section.changes.map((change,index)=><div key={index}><del>{change.before}</del><p>{change.after}</p></div>)}
      {section.kept.length>0&&<ul>{section.kept.map((text,index)=><li key={index}>原样 {text}</li>)}</ul>}
    </details>)}
  </div>
}

function ProductionChanges({differences}:{differences:NonNullable<Task['productionDifferences']>}) {
  return <details><summary>制作调整</summary><BlueprintOpinionChanges differences={differences} /></details>
}

function PreviewHeading({completed=false}:{completed?:boolean}){
  return <header className="cm-preview-heading">
    <h1>{completed?'成片已确认':'看片并确认'}</h1>
    <p>先看片，有意见就写，改完再看。确认后在原位下载。</p>
  </header>
}

export function resourceUrl(view: string, key: string, value: string, audience?:Audience) {
  return `${productionEndpoint}?${new URLSearchParams({ view, [key]: value, ...(audience?{audience}:{}) })}`
}

async function readApiJson<T>(response: Response): Promise<T | undefined> {
  if (response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') return undefined
  return response.json().catch(() => undefined)
}

async function readBoardPage(response: Response, expectedIdentity?: string) {
  const identity = response.headers.get('X-ClipMentor-Board-Identity') ?? undefined
  if (!response.ok || response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'text/html'
    || (expectedIdentity && identity !== expectedIdentity)) throw new Error('Board unavailable')
  const html = await response.text()
  if (!html.trim()) throw new Error('Board unavailable')
  return { identity, html }
}

function validOpinionDifference(value:BlueprintOpinionDifference){
  return value&&typeof value.label==='string'
    &&Array.isArray(value.changes)&&value.changes.every(change=>change&&typeof change.before==='string'&&typeof change.after==='string')
    &&Array.isArray(value.kept)&&value.kept.every(text=>typeof text==='string')
}

export async function readPanelState(response: Response): Promise<State | undefined> {
  if (!response.ok) return
  const data = await readApiJson<State>(response)
  if (!data || typeof data !== 'object' || !('task' in data)) return
  if (data.task !== null && (typeof data.task?.status !== 'string' || !Number.isSafeInteger(data.task.sequence))) return
  const metrics=data.openingMetrics
  const confirmation=data.confirmedBlueprint
  if(confirmation!==undefined&&(!confirmation||data.task!==null||
    (confirmation.status==='confirmed'?typeof confirmation.revision!=='string'||!confirmation.revision
      :confirmation.status!=='none'&&confirmation.status!=='unavailable')))return
  if(metrics!==undefined&&(!metrics||data.task!==null||
    (metrics.status==='ready'?(typeof metrics.identity!=='string'||!metrics.identity
      ||!openingPerformanceShape(metrics.results)
      ||[...openingMetricKeys,'elapsed' as const].some(field=>metrics.results[field]!==undefined
        && (typeof metrics.images?.[field]!=='string'||!metrics.images[field].startsWith('data:image/png;base64,'))))
     :metrics.status!=='unreadable'&&metrics.status!=='unavailable')))return
  if (data.outputs !== undefined && (!data.outputOwner || data.task !== null || !Array.isArray(data.outputs) ||
    data.outputs.length === 0 || data.outputs.some(output => output?.audience !== 'new_contact' && output?.audience !== 'existing_partner') ||
    new Set(data.outputs.map(output => output.audience)).size !== data.outputs.length)) return
  if (data.outputOwner !== undefined && (!data.outputOwner || typeof data.outputOwner.taskId !== 'string' || !data.outputOwner.taskId
    || !Number.isSafeInteger(data.outputOwner.sequence))) return
  if(data.task){
    const {reviewGroups,attachments,blueprintOpinionDifferences,productionDifferences}=data.task
    if(reviewGroups!==undefined&&(!Array.isArray(reviewGroups)||!reviewGroups.every(group=>
      group&&typeof group.id==='string'&&typeof group.label==='string')))return
    if(data.task.editorGroups!==undefined&&(!Array.isArray(data.task.editorGroups)||!data.task.editorGroups.every(group=>
      group&&typeof group.id==='string'&&typeof group.locked==='boolean'&&typeof group.needsReview==='boolean'
      &&typeof group.canLock==='boolean'&&typeof group.canReview==='boolean'&&Array.isArray(group.lines)&&group.lines.every(line=>line&&typeof line.id==='string'&&typeof line.text==='string'))))return
    if(attachments!==undefined&&(!Array.isArray(attachments)||!attachments.every(file=>
      file&&typeof file.assetId==='string'&&typeof file.fileName==='string')))return
    if([blueprintOpinionDifferences,productionDifferences].some(value=>value!==undefined&&(!value
      ||!Array.isArray(value.groups)||!value.groups.every(validOpinionDifference)
      ||value.overall!==undefined&&!validOpinionDifference(value.overall))))return
    const length=data.task.previewDuration
    const duration=typeof length==='number'&&Number.isFinite(length)&&length>0?length:undefined
    const ids=new Set<string>()
    const chapters=Array.isArray(data.task.previewChapters)?data.task.previewChapters.filter(chapter=>{
      if(typeof chapter?.id!=='string'||ids.has(chapter.id)||typeof chapter.label!=='string'
        ||!Number.isFinite(chapter.seconds)||chapter.seconds<0||duration!==undefined&&chapter.seconds>=duration)return false
      ids.add(chapter.id)
      return true
    }):undefined
    const notice=data.task.blueprintMessage
    const cues=data.task.previewCues
    const time=(seconds:unknown):seconds is number=>typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>=0&&(duration===undefined||seconds<duration)
    const previewCues=cues&&Number.isFinite(cues.fps)&&cues.fps>0&&Array.isArray(cues.groups)
      &&Array.isArray(cues.overlays)&&cues.overlays.every(cue=>cue&&typeof cue.id==='string'&&typeof cue.text==='string'&&time(cue.seconds))
      &&cues.groups.every(group=>group&&typeof group.id==='string'&&typeof group.label==='string'&&Array.isArray(group.lines)
        &&group.lines.every(line=>line&&typeof line.id==='string'&&typeof line.narration==='string'&&time(line.seconds)
          &&Number.isFinite(line.end)&&line.end>line.seconds&&(duration===undefined||line.end<=duration)
          &&Array.isArray(line.cues)&&line.cues.every(cue=>cue&&typeof cue.text==='string'&&time(cue.seconds))))?cues:undefined
    const selection=data.task.selectionReview
    const selectionReview=selection&&typeof selection.wholeFilmPassed==='boolean'
      &&(selection.wholeFilmIssue===undefined||typeof selection.wholeFilmIssue==='string')
      &&Array.isArray(selection.groups)&&selection.groups.length
      &&selection.groups.every((group,index)=>group?.position===index+1&&typeof group.passed==='boolean'
        &&typeof group.decision==='string'&&typeof group.takeaway==='string'
        &&(group.issue===undefined||typeof group.issue==='string')&&(group.evidence===undefined||typeof group.evidence==='string'))
      ?selection:undefined
    data.task={...data.task,selectionReview,previewDuration:duration,previewChapters:chapters,previewCues,reviewIssue:readReviewIssue(data.task.reviewIssue),
      blueprintMessage:typeof notice==='string'?(publicBlueprintNotices.has(notice)?notice:blueprintNotices.checking):undefined}
  }
  // Anchor each snapshot to the server clock once. Polling or remounting must not restart the phase.
  const clock=data.task && blueprintClock(data.task,Date.now())
  data.clock=clock ? {...clock,receivedAt:performance.now()} : undefined
  return data
}

export default function ProductionPanel({ assets, intakeReady, requestApi, outputAudience, sourceTaskId, sharedTask, onTask, unifiedBlueprint = false, mediaRefresh, showPreview = true, projectId, reviewProjectId, slotsFull = false, requestedAudience, onAudienceChange, onPreviewTask, workspaceView, navigateTask }: {
  assets:{id:string;title:string;name:string}[]; intakeReady:boolean; requestApi:(url:string, init?:RequestInit)=>Promise<Response>
  outputAudience?:Audience; sourceTaskId?:string; sharedTask?:Task; onTask?:(task:Task|undefined, failed:boolean)=>void; unifiedBlueprint?:boolean
  mediaRefresh?:number; showPreview?:boolean; projectId?:string; reviewProjectId?:string; slotsFull?:boolean
  requestedAudience?:Audience; workspaceView?:TaskView; navigateTask?:TaskNavigation; onAudienceChange?:(audience:Audience)=>void; onPreviewTask?:(task:Task|undefined)=>void
}) {
  const t=useT()
  const endpoint = projectResource(outputAudience ? `${productionEndpoint}?audience=${outputAudience}` : productionEndpoint, projectId)
  const assetUrl=(view:string,key:string,value:string)=>projectResource(resourceUrl(view,key,value,outputAudience),projectId)
  const audienceTitle=outputAudience?audienceTitleFor(outputAudience):undefined
  const tabsId=useId()
  const overallOpinionId=useId()
  const blueprintFormId=useId()
  const video=useRef<HTMLVideoElement>(null)
  const mediaColumn=useRef<HTMLDivElement>(null)
  const playback=useRef<{key:string;time:number}>()
  const queuedSeek=useRef<{key:string;time:number}>()
  const localPlayback=useRef<{key:string;end:number}>()
  const [videoFailure,setVideoFailure]=useState<string>()
  const [videoReload,setVideoReload]=useState(0)
  const [visibleTime,setVisibleTime]=useState<{key:string;second:number}>()
  const [loadedVideo,setLoadedVideo]=useState<string>()
  const [state, setState] = useState<State>()
  const [error, setError] = useState('')
  const [readError, setReadError] = useState('')
  const [actionIssue,setActionIssue]=useState<{key:string;issue:ReviewIssue}>()
  const [pendingAction, setPendingAction] = useState<{key:string;controller:AbortController}>()
  const [board, setBoard] = useState<{ key:string; revision: string; identity?:string; presentation?:string; html: string }>()
  const [boardError, setBoardError] = useState('')
  const [boardReload, setBoardReload] = useState(0)
  const [boardReadyRefresh, setBoardReadyRefresh] = useState(0)
  const [opinionReview,setOpinionReview]=useState<{key:string;draft?:OpinionDraft;entries:BlueprintOpinion[];confirmation?:BlueprintOpinionConfirmation;placement?:BlueprintOpinionPlacement}>()
  const [lineDraft,setLineDraft]=useState<{key:string;unitId:string;id:string;text:string}>()
  const [selectedEditor,setSelectedEditor]=useState<{taskId:string;unitId:string}>()
  const [opinionNotice,setOpinionNotice]=useState<{key:string;message:string}>()
  const [confirmation, setConfirmation] = useState<{key:string;watched?:boolean;language?:boolean;acknowledged?:boolean}>()
  const previewBar=useRef<HTMLDivElement>(null)
  const previewVisible=useRef(showPreview)
  previewVisible.current=showPreview
  const boardFrame = useRef<HTMLIFrameElement>(null)
  const overallDetails = useRef<HTMLDetailsElement>(null)
  const opinionPrompt = useRef<HTMLDivElement>(null)
  const nextRead = useRef(0)
  const latestRead = useRef(0)
  function remember(next: State, read: number) {
    if(read < latestRead.current)return
    latestRead.current=read
    setState(current => {
      const previousOwner=current?.outputOwner??current?.task
      const nextOwner=next.outputOwner??next.task
      if(previousOwner?.taskId&&previousOwner.taskId===nextOwner?.taskId
        &&previousOwner.sequence>nextOwner.sequence)return current
      if(next.outputs)return next
      if(current?.outputs&&current.outputOwner&&current.outputOwner.taskId===next.task?.taskId)return current
      if(!current?.task)return next
      if(!next.task)return next
      if(current.task.taskId&&next.task.taskId&&current.task.taskId!==next.task.taskId){
        if(current.task.sourceTaskId===next.task.taskId)return current
        return next
      }
      return current.task.sequence>next.task.sequence?current:next
    })
  }
  const owner=state?.outputOwner?.taskId??''
  const [outputs,setOutputs]=useState<Partial<Record<Audience,{owner:string;task?:Task;failed:boolean}>>>({})
  const [selected,setSelected]=useState<{owner:string;audience:Audience}>()
  const reportPartner=useCallback((task:Task|undefined,failed:boolean)=>setOutputs(current=>({...current,existing_partner:{owner,
    task:task&&{...task,audience:'existing_partner'},failed}})),[owner])
  const reportContact=useCallback((task:Task|undefined,failed:boolean)=>setOutputs(current=>({...current,new_contact:{owner,
    task:task&&{...task,audience:'new_contact'},failed}})),[owner])
  const outputState=(audience:Audience)=>outputs[audience]?.owner===owner?outputs[audience]:undefined
  const outputTask=(audience:Audience)=>outputState(audience)?.task
  const sharedProgress=outputTask('existing_partner')
  const preferredAudience=state?.outputs?.map(output=>output.audience).find(audience=>hasPlayablePreview(outputTask(audience)))
  const activeOutput=state?.outputs?.find(output=>output.audience===requestedAudience)?.audience
    ??(selected?.owner===owner?selected.audience:undefined)??preferredAudience??state?.outputs?.[0]?.audience
  useEffect(()=>{
    if(!preferredAudience||state?.outputs?.some(output=>output.audience===requestedAudience))return
    setSelected(current=>current?.owner===owner?current:{owner,audience:preferredAudience})
  },[owner,preferredAudience,requestedAudience,state?.outputs])
  const task = state?.task
  useEffect(()=>{onTask?.(task??undefined,!!readError)},[task,onTask,readError])
  const activePreview=activeOutput?outputTask(activeOutput):task??undefined
  const previewAvailable=hasPlayablePreview(activePreview)
  const showingVersions=state?.outputs?.some(({audience})=>hasPlayablePreview(outputTask(audience))||outputTask(audience)?.feedbackUsed===true)===true
  useEffect(()=>{
    if(activeOutput&&previewAvailable&&activeOutput!==requestedAudience)onAudienceChange?.(activeOutput)
  },[activeOutput,previewAvailable,requestedAudience,onAudienceChange])
  useEffect(()=>{onPreviewTask?.(activePreview)},[activePreview,onPreviewTask])
  const visual = task?.visualCriteria
  const visualKey = `${task?.taskId}:${task?.renderId}:${visual?.digest}`
  const languageConfirmed = Boolean(confirmation?.key === visualKey && confirmation.language)
  const previewWatched = Boolean(confirmation?.key === visualKey && confirmation.watched)
  function setPreviewConfirmation(field:'watched'|'language',value:boolean){
    setConfirmation(current=>({...(current?.key===visualKey?current:{key:visualKey}),[field]:value}))
  }
  const awaitingAcceptance = Boolean(confirmation?.key === visualKey && confirmation.acknowledged)
  const pollingActive = task?.active === true
  const waitingForBoard = useRef(false)
  waitingForBoard.current = task?.blueprintMessage === blueprintNotices.groupTimingPending
    || task?.blueprintMessage === blueprintNotices.groupPicturesUnavailable
  const boardRevision = reviewableBlueprintRevision(task)
  const boardIdentity=task?.boardIdentity
  const boardPresentation=task?.boardPresentation
  const boardKey=JSON.stringify([endpoint,task?.taskId,boardRevision,boardIdentity])
  const boardUrl=useCallback((revision:string,identity?:string)=>projectResource(resourceUrl('panel_board','revision',revision,outputAudience),projectId)
    +(identity?`&${new URLSearchParams({boardIdentity:identity})}`:'')
    +(boardPresentation?`&${new URLSearchParams({boardPresentation})}`:''),[outputAudience,projectId,boardPresentation])
  const currentBoard=board?.key===boardKey&&board.presentation===boardPresentation?board:undefined
  const metrics=state?.openingMetrics
  const metricsIdentity=metrics?.status==='ready'?metrics.identity:undefined
  const confirmedBlueprint=state?.confirmedBlueprint
  const expectedCreatorReference=confirmedBlueprint?.status==='confirmed'?confirmedBlueprint.revision
    :confirmedBlueprint?.status==='none'?null:undefined
  const actionKey=JSON.stringify([boardKey,boardPresentation,task?.renderId,visual?.digest,state?.outputOwner?.taskId,metricsIdentity,confirmedBlueprint])
  const feedbackKey=JSON.stringify([endpoint,task?.taskId,task?.renderId])
  const videoKey=JSON.stringify([feedbackKey,videoReload])
  const draftProject=reviewProjectId??task?.taskId
  const [feedbackDraft,setFeedbackDraft,readFeedbackDraft,feedbackInMemory]=useReviewDraft<FeedbackDraft>(
    draftProject,`preview:${outputAudience??'single'}`,task?.renderId?feedbackKey:undefined,validFeedbackDraft)
  const [opinionDraft,setOpinionDraft,readOpinionDraft,opinionsInMemory,externalOpinions]=useReviewDraft<OpinionDraft>(
    draftProject,`blueprint:${outputAudience??'shared'}`,boardRevision?boardKey:undefined,validOpinionDraft)
  const executionOnly=task?.previewExecutionOnly===true
  const savedDraft:FeedbackDraft=typeof feedbackDraft?.text==='string'?feedbackDraft:{key:feedbackKey,text:''}
  // Preserve the text of a retired whole-film draft, but require a new target.
  const draft:FeedbackDraft=executionOnly?{...savedDraft,kind:'execution',confirmed:false,
    target:savedDraft.target==='whole'?undefined:savedDraft.target}:savedDraft
  const groupKind=executionOnly?'execution':draft.kind??'content'
  const feedback=draft.text
  const groups=task?.reviewGroups??noGroups
  const opinionEntries=Array.isArray(opinionDraft?.entries)?opinionDraft.entries:undefined
  const editorGroup=selectedEditor&&selectedEditor.taskId===task?.taskId
    ?task?.editorGroups?.find(group=>group.id===selectedEditor.unitId):undefined
  const editing = lineDraft?.key===boardKey && lineDraft.unitId===editorGroup?.id ? lineDraft : undefined
  const [endingDraft,setEndingDraft]=useState<{key:string;audience:string;ms:string;zh:string}>()
  const currentEnding=endingDraft?.key===boardKey?endingDraft:undefined
  const editorDirty = !!currentEnding || !!editing && editing.text!==editorGroup?.lines.find(line=>line.id===editing.id)?.text
  const editorGroups=task?.editorGroups
  const openGroup=useCallback((unitId:string)=>{
    if(!task?.taskId||actionController.current||editorDirty)return
    if(editorGroup?.id===unitId)boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:show-editor-group',unitId},'*')
    else setSelectedEditor({taskId:task.taskId,unitId})
  },[task?.taskId,editorDirty,editorGroup?.id])
  const blockedGroups=currentBoard&&(task?.blueprintMessage===blueprintNotices.groupCorrection
    ||task?.blueprintMessage===blueprintNotices.groupPicturesUnavailable)
    ?editorGroups?.filter(group=>group.blockedReason) : undefined
  const pendingOpinion=opinionReview?.key===actionKey&&sameDraft(opinionReview.draft,opinionDraft)?opinionReview:undefined
  useEffect(()=>{
    if(pendingOpinion)opinionPrompt.current?.focus()
  },[pendingOpinion])
  const hasOpinionDraft=!task?.localBlueprintEditsOnly&&!task?.finalBlueprintReview&&opinionEntries?.some(entry=>entry.text.trim())===true
  const filledGroups=groups.filter(group=>opinionEntries?.some(entry=>entry.unitId===group.id&&entry.text.trim()))
  const overallFilled=opinionEntries?.some(entry=>entry.unitId===null&&entry.text.trim())===true
  useEffect(()=>{
    if(overallFilled&&overallDetails.current)overallDetails.current.open=true
  },[boardKey,overallFilled,workspaceView,showPreview])
  const start=Number(draft.start),end=Number(draft.end)
  const localDuration=loadedVideo===videoKey?video.current?.duration:undefined
  const duration=task?.previewDuration??(localDuration&&Number.isFinite(localDuration)?localDuration:undefined)
  const startEntered=!!draft.start?.trim(),endEntered=!!draft.end?.trim()
  const rangeIssue=draft.target!=='range'?undefined
    :startEntered&&(!Number.isFinite(start)||start<0)?'开始时间不能早于 0 秒。'
    :endEntered&&(!Number.isFinite(end)||end<0)?'结束时间不能早于 0 秒。'
    :startEntered&&endEntered&&end<=start?'结束时间要晚于开始时间。'
    :duration&&(startEntered&&start>=duration||endEntered&&end>duration)?'时间段不能超出视频时长。'
    :startEntered&&endEntered&&!duration?'暂时无法确认视频时长，请先重新加载视频。'
    :undefined
  const feedbackTarget=draft.target==='whole'&&draft.confirmed?{scope:'whole',confirmed:true}
    :draft.target==='range'&&startEntered&&endEntered&&!rangeIssue
      ?{scope:'range',start,end}
      :groups.some(group=>group.id===draft.target?.slice(6))&&draft.target?.startsWith('group:')
        ?{scope:'group',unitId:draft.target.slice(6),kind:groupKind}:undefined
  const reviewIssue=(actionIssue?.key===actionKey?actionIssue.issue:undefined)??task?.reviewIssue
  const currentAction=useRef({key:actionKey,sequence:task?.sequence})
  currentAction.current={key:actionKey,sequence:task?.sequence}
  const actionController=useRef<AbortController>()
  const pending=(pendingAction?.key===actionKey && !pendingAction.controller.signal.aborted) || awaitingAcceptance
  const hasPreviewDraft=feedback.trim().length>0
  const discardPreviewDraft=()=>setFeedbackDraft(current=>sameDraft(current,feedbackDraft)?undefined:current)
  const capabilities=previewActions(task??undefined)
  const canAccept=capabilities.canConfirm&&!pending&&previewWatched&&languageConfirmed
  useEffect(()=>()=>{actionController.current?.abort();actionController.current=undefined},[actionKey])
  useLayoutEffect(()=>{
    const column=mediaColumn.current
    if(!showPreview||!task?.renderId||!column)return
    function fit(){
      if(!column)return
      const bounds=column.getBoundingClientRect()
      const top=bounds.top+window.scrollY
      const bar=previewBar.current
      const footerHeight=bar&&getComputedStyle(bar).position==='fixed'?bar.getBoundingClientRect().height:0
      // The standalone preview keeps its chapters and opinion entry above the fixed bar.
      const player=video.current
      const clearance=!projectId&&player?bounds.bottom-player.getBoundingClientRect().bottom+6:8
      const height=Math.max(136,window.innerHeight-top-footerHeight-clearance)
      const width=`${height*9/16}px`
      if(column.style.getPropertyValue('--cm-fit-width')!==width)column.style.setProperty('--cm-fit-width',width)
    }
    fit()
    const observer=new ResizeObserver(fit)
    observer.observe(document.body)
    if(!projectId)observer.observe(column)
    if(previewBar.current)observer.observe(previewBar.current)
    window.addEventListener('resize',fit)
    return ()=>{observer.disconnect();window.removeEventListener('resize',fit)}
  },[showPreview,task?.renderId,boardRevision,workspaceView,projectId])

  const writeOpinion=useCallback((unitId:string|null,text:string)=>{
    if(task?.finalBlueprintReview)return
    setOpinionDraft(current=>{
      const entries=Array.isArray(current?.entries)?current.entries:[]
      return {key:boardKey,entries:[...entries.filter(entry=>entry.unitId!==unitId),{unitId,text}]}
    })
    setOpinionReview(undefined)
    setOpinionNotice(undefined)
    setError('')
  },[boardKey,setOpinionDraft,task?.finalBlueprintReview])

  useLayoutEffect(()=>{
    if(currentBoard&&editorGroup)boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:show-editor-group',unitId:editorGroup.id},'*')
  },[currentBoard,editorGroup?.id])
  function syncGroupOpinions() {
    if(editorGroup)boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:show-editor-group',unitId:editorGroup.id},'*')
    boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:blueprint-viewport',height:window.innerHeight},'*')
    boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:blueprint-opinion-draft',entries:opinionEntries??[],opinionsEnabled:!task?.localBlueprintEditsOnly&&!task?.finalBlueprintReview,editorGroups:editorGroups?.map(({id,locked})=>({id,locked}))??[],pending:pending||editorDirty},'*')
  }

  useEffect(()=>{
    boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:blueprint-opinion-draft',editorGroups:editorGroups?.map(({id,locked})=>({id,locked}))??[],opinionsEnabled:!task?.localBlueprintEditsOnly&&!task?.finalBlueprintReview,pending:pending||editorDirty},'*')
  },[currentBoard,pending,editorGroups,editorDirty,task?.localBlueprintEditsOnly,task?.finalBlueprintReview])

  useEffect(()=>{
    if(externalOpinions&&!task?.finalBlueprintReview)boardFrame.current?.contentWindow?.postMessage({
      type:'clipmentor:blueprint-opinion-draft',entries:externalOpinions.value?.entries??[],pending:!!actionController.current,
    },'*')
  },[externalOpinions,task?.finalBlueprintReview])

  function resolvePlacement(move:boolean){
    if(!pendingOpinion?.placement)return
    if(!sameDraft(readOpinionDraft(),opinionDraft)){
      setOpinionReview(undefined)
      setError('草稿在另一页更新了，请核对后再操作。')
      return
    }
    const {index,unitId}=pendingOpinion.placement
    const conflicting=pendingOpinion.entries[index]
    if(!conflicting)return
    const rest=pendingOpinion.entries.filter((_,position)=>position!==index)
    const target=rest.find(entry=>entry.unitId===unitId)
    const combined=[target?.text,conflicting.text].filter(Boolean).join('\n')
    if(move&&combined.length>BLUEPRINT_OPINION_MAX_LENGTH){
      setError('合并后意见太长，请缩短后再移动。')
      return
    }
    setError('')
    const entries=move?[...rest.filter(entry=>entry.unitId!==unitId),{unitId,text:combined}]:[...rest,{...conflicting,keepPlacement:true as const}]
    setOpinionDraft({key:boardKey,entries})
    setOpinionReview(undefined)
    boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:blueprint-opinion-draft',entries,pending:false},'*')
  }

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let failures = 0
    async function read() {
      const readId=++nextRead.current
      try {
        const response = await requestApi(endpoint, { signal: AbortSignal.any([controller.signal,AbortSignal.timeout(15_000)]) })
        const outputUnavailable=outputAudience&&response.status===409
          &&(await readApiJson<{reason?:string}>(response))?.reason==='output_unavailable'
        const data = outputUnavailable?{task:null}:await readPanelState(response)
        if (!data) throw new Error('暂时无法读取制作状态')
        if (!controller.signal.aborted) {
          if(readId>=latestRead.current){
            // The parent and its outputs are polled independently. A sibling
            // response belongs here only while its source task still matches.
            const mismatched=outputAudience&&!matchesPanelOutput(data.task,outputAudience,sourceTaskId)
            remember(mismatched?{task:null}:data,readId)
            failures=0
            setReadError(mismatched?'进度暂时没更新，正在重连，稍后请再看一下。':'')
          }
          timer = setTimeout(read, data.task?.active ? 2000 : 8000)
        }
      } catch {
        if (!controller.signal.aborted) {
          if (readId>=latestRead.current&&(++failures === 3 || latestRead.current===0)) setReadError('进度暂时没更新，正在重连，稍后请再看一下。')
          timer = setTimeout(read, 8000)
        }
      }
    }
    void read()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [pollingActive, endpoint, requestApi, outputAudience, sourceTaskId, boardReadyRefresh])

  useEffect(() => {
    setBoard(undefined)
    setBoardError('')
    const revision = boardRevision
    if (!revision||!showPreview||workspaceView==='film') return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function readBoard(revision: string, attempt: number) {
      try {
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(boardRequestTimeout)])
        const response = await requestApi(boardUrl(revision,boardIdentity), { signal })
        const page = await readBoardPage(response, boardIdentity)
        if (controller.signal.aborted) return
        setBoard({ key:boardKey, revision, presentation:boardPresentation, ...page })
        // Loading the board can change picture checks without advancing the task sequence.
        if (waitingForBoard.current) setBoardReadyRefresh(value => value + 1)
      } catch {
        if (controller.signal.aborted) return
        if (attempt < 2) timer = setTimeout(() => void readBoard(revision, attempt + 1), 2000)
        else setBoardError('蓝图暂时打不开。')
      }
    }
    void readBoard(revision, 0)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [boardKey, boardRevision, boardIdentity, boardPresentation, boardUrl, requestApi, boardReload, mediaRefresh, showPreview, workspaceView])

  useEffect(() => {
    if (!currentBoard) return
    const frame = boardFrame.current
    const revision = currentBoard.revision
    const identity = currentBoard.identity
    const controller = new AbortController()
    let pending = false
    const receive = async (event: MessageEvent) => {
      if (frame!==boardFrame.current || !frame?.contentWindow || event.source !== frame.contentWindow || event.origin !== 'null') return
      if(event.data?.type==='clipmentor:blueprint-height'){
        const {height}=event.data
        if(Number.isSafeInteger(height)&&height>0&&height<=100_000&&frame.style.height!==`${height}px`)frame.style.height=`${height}px`
        return
      }
      if(event.data?.type==='clipmentor:editor-group-position'){
        const top=event.data.top
        if(editorGroup?.id===event.data.unitId&&Number.isFinite(top)&&top>=0&&top<frame.offsetHeight){
          const nav=frame.parentElement?.closest('section')?.querySelector('.cm-blueprint-opinion-nav')
          const inset=nav&&getComputedStyle(nav).position==='sticky'?nav.getBoundingClientRect().height:0
          window.scrollBy({top:frame.getBoundingClientRect().top+top-inset-12})
        }
        return
      }
      if(event.data?.type==='clipmentor:edit-blueprint-group'){
        const unitId=event.data.unitId
        if(editorGroups?.some(group=>group.id===unitId))openGroup(unitId)
        return
      }
      if(event.data?.type==='clipmentor:blueprint-opinion'){
        const {unitId,text}=event.data
        if(!actionController.current&&typeof text==='string'&&text.length<=BLUEPRINT_OPINION_MAX_LENGTH&&groups.some(group=>group.id===unitId)&&!editorGroups?.some(group=>group.id===unitId&&group.locked))writeOpinion(unitId,text)
        return
      }
      if (event.data?.type !== 'clipmentor:request-teaching-excerpt' || pending || !identity) return
      pending = true
      const source = frame.contentWindow
      let bytes: ArrayBuffer | undefined
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(50_000)])
        const response = await requestApi(boardUrl(revision, identity) + '&excerpt=1', { signal })
        if (!response.ok || response.headers.get('Content-Type') !== 'video/mp4'
          || response.headers.get('X-ClipMentor-Board-Identity') !== identity) throw new Error('Excerpt unavailable')
        bytes = await response.arrayBuffer()
        if (!bytes.byteLength || bytes.byteLength > 2 * 1024 * 1024) bytes = undefined
      } catch {
        bytes = undefined
      } finally {
        pending = false
      }
      if (!controller.signal.aborted && frame === boardFrame.current && frame.contentWindow === source) {
        source.postMessage({ type: 'clipmentor:teaching-excerpt', bytes }, '*', bytes ? [bytes] : [])
      }
    }
    const resize=()=>frame?.contentWindow?.postMessage({type:'clipmentor:blueprint-viewport',height:window.innerHeight},'*')
    window.addEventListener('message', receive)
    window.addEventListener('resize', resize)
    resize()
    return () => {
      controller.abort()
      window.removeEventListener('message', receive)
      window.removeEventListener('resize', resize)
    }
  }, [currentBoard, boardUrl, requestApi, groups, writeOpinion, editorGroups,openGroup,editorGroup?.id])

  async function action(name: string, opinions?:BlueprintOpinion[], opinionConfirmation?:string, keepPreviewDraft=false,groupEdit?:GroupEdit,choice?:string,ending?:{audience:string;ms:string;zh:string}) {
    if (actionController.current || awaitingAcceptance) return
    if(ending){
      if(!currentBoard||!currentEnding||pending||currentEnding.audience!==ending.audience)return
    }else if(currentEnding||editorDirty&&!groupEdit)return
    if(name==='retry_preview_review'){
      if(!task?.retryOffer||task.retryOffer.renderId!==task.renderId)return
      const prompt=task.retryOffer.kind==='invalid_judgment_schema'
        ?t('上次复核返回格式错误，确认消耗一次新复核额度重新复核当前已导出文件？')
        :t('确认上次结果未知，仍使用一次新复核额度，可能重复计费。只复核当前已导出文件。')
      if(!window.confirm(prompt))return
    }
    if(name==='accept'&&!canAccept)return
    if(name==='edit_blueprint_group'&&(!currentBoard||!groupEdit||!task?.taskId||!editorGroup||editorGroup.id!==groupEdit.unitId))return
    const latestFeedback=readFeedbackDraft()
    const approveBlueprint=name==='produce_versions'||name==='approve_blueprint'
    if(approveBlueprint&&!confirmationAllowed.current)return
    if((approveBlueprint||name==='revise_blueprint')&&!currentBoard)return
    function draftIsCurrent() {
      const latestOpinions=readOpinionDraft()
      const blocked=(name==='accept'&&!keepPreviewDraft&&!!latestFeedback?.text.trim())
        ||((name==='revise_preview'||name==='accept'&&keepPreviewDraft)&&!sameDraft(latestFeedback,feedbackDraft))
        ||(name==='revise_blueprint'&&!sameDraft(latestOpinions,opinionDraft))
        ||(groupEdit&&!task?.finalBlueprintReview&&groupEdit.operation!=='unlock'&&latestOpinions?.entries.some(entry=>entry.text.trim()))
        ||(approveBlueprint&&!task?.finalBlueprintReview&&latestOpinions?.entries.some(entry=>entry.text.trim()))
      if(blocked){
        setOpinionReview(undefined)
        setError('草稿在另一页更新了，请核对后再操作。')
      }
      return !blocked
    }
    if(!draftIsCurrent())return
    const controller=new AbortController()
    actionController.current=controller
    const signal=controller.signal
    const stillCurrent=()=>currentAction.current.key===actionKey&&!signal.aborted
    setPendingAction({key:actionKey,controller})
    setError('')
    setActionIssue(undefined)
    try {
      const revision = currentBoard?.revision
      const identity = currentBoard?.identity
      const subjectKey=boardKey
      const submit = () => requestApi(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal:AbortSignal.any([signal,AbortSignal.timeout(30_000)]),
        body: JSON.stringify({action:name,revision,boardIdentity:identity,boardPresentation:currentBoard?.presentation,renderId:task?.renderId,
          ...(name==='retry_preview_review'?{taskId:task?.taskId,sequence:task?.sequence,
            priorOperationId:task?.retryOffer?.priorOperationId,videoSha256:task?.retryOffer?.videoSha256,renderId:task?.retryOffer?.renderId,
            confirmed:true,chargeConfirmed:true,reason:'Operator authorized one additional review for the existing export'}:{}),
          ...(name==='edit_blueprint_ending'?{taskId:task?.taskId,sequence:task?.sequence,...ending}:{}),
          ...(name==='edit_blueprint_group'?{taskId:task?.taskId,sequence:task?.sequence,...groupEdit}:{}),
          ...(name==='start'&&metrics?(metricsIdentity?{confirmOpeningMetrics:metricsIdentity}:{omitOpeningMetrics:true}):{}),
          ...(name==='start'?{expectedCreatorReference}:{}),
          ...(['continue_blueprint_review','continue_analysis','pause_blueprint','resume_blueprint','retry_blueprint_draft','resume_source_preparation','choose_blueprint'].includes(name)?{taskId:task?.taskId,sequence:task?.sequence}:{}),
          ...(name==='choose_blueprint'?{requestId:task?.blueprintChoice?.id,choice}:{}),
          ...(name==='accept'?{previewWatched,languageConfirmed,visualCriteriaDigest:visual?.digest}:{}),
          ...(['approve_blueprint','produce_versions'].includes(name)?{blueprintReview:{scope:'whole_blueprint'}}:{}),
          ...(name==='revise_preview'?{text:feedback,feedbackTarget}:{}),
          ...(name==='revise_blueprint'?{blueprintOpinions:opinions,opinionConfirmation}:{})}),
      })
      let response = await submit()
      let result = await readApiJson<ActionReceipt>(response)
      if(!stillCurrent())return
      if (response.status === 409 && result?.reason === 'review_board_reload' && revision
        && (['approve_blueprint','revise_blueprint','produce_versions'].includes(name))) {
        // This response is returned before any mutation. Restore exactly the
        // board the reviewer acted on before sending the same action once.
        if(!stillCurrent())return
        const refreshed = await requestApi(boardUrl(revision,identity),{signal:AbortSignal.any([signal,AbortSignal.timeout(boardRequestTimeout)])})
        if (refreshed.ok) {
          const page = await readBoardPage(refreshed, identity)
          if(!stillCurrent())return
          setBoard({ key:subjectKey, revision, presentation:boardPresentation, ...page })
          if(!draftIsCurrent())return
          if(approveBlueprint&&!confirmationAllowed.current)return
          response = await submit()
          result = await readApiJson<ActionReceipt>(response)
        }
      }
      if(!stillCurrent())return
      if (!response.ok) {
        const messages: Record<string,string> = {
          materials:materialsUnavailable,
          capacity:'同时制作已满 5 个，有空位后可以继续。',
          review_board_changed:reviewMessages.refreshBoard,
        }
        const issue=readReviewIssue(result?.issue)
        if(issue)setActionIssue({key:actionKey,issue})
        else if(result?.reason==='review_board_changed')setActionIssue({key:actionKey,issue:{kind:'binding',message:messages.review_board_changed}})
        else setError(messages[result?.reason ?? ''] ?? '操作还没完成，请稍后再看。')

        return
      }
      if(name==='revise_blueprint'&&opinions&&(result?.opinionConfirmation||result?.opinionPlacements?.length)){
        if(draftIsCurrent())setOpinionReview({key:actionKey,draft:opinionDraft,entries:opinions,confirmation:result.opinionConfirmation,placement:result.opinionPlacements?.[0]})
        return
      }
      if (result?.accepted !== true) throw new Error('Missing production acknowledgement')
      if(groupEdit?.operation==='replace')setLineDraft(undefined)
      if(name==='start')navigateTask?.('materials')
      if(name==='approve_blueprint'||name==='produce_versions')navigateTask?.('blueprint')
      if(name==='revise_preview')navigateTask?.('film')
      if(name==='revise_blueprint'){
        setOpinionDraft(current=>sameDraft(current,opinionDraft)?undefined:current)
        setOpinionReview(undefined)
        // The board must stay locked until the readback releases the current action.
        boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:blueprint-opinion-draft',entries:readOpinionDraft()?.entries??[],pending:true},'*')
        if(result.dispatched===false||result.notesSaved)setOpinionNotice({key:boardKey,
          message:result.dispatched===false?blueprintNotices.paused:'意见已记录。'})
      }
      if(name==='revise_preview'){
        setFeedbackDraft(current=>sameDraft(current,latestFeedback)?undefined:current)
      }
      if (name === 'accept') {
        setConfirmation(current => current?.key === visualKey ? { ...current, acknowledged: true } : current)
      }
      const readId=++nextRead.current
      const next = await requestApi(endpoint,{signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)])}).catch(() => undefined)
      const readback=next?await readPanelState(next):undefined
      const latest=outputAudience&&readback&&!matchesPanelOutput(readback.task,outputAudience,sourceTaskId)?{task:null}:readback
      if(!stillCurrent()||readId<latestRead.current)return
      const confirmed = latest?.task?.status === 'completed' && !latest.task.deliveryUnavailable && !latest.task.deliveryHeld
        && !!task?.taskId && latest.task.taskId === task.taskId && latest.task.renderId === task.renderId
        && latest.task.sequence >= (currentAction.current.sequence ?? task.sequence)
      if(name==='revise_blueprint'||name==='revise_preview'){
        setConfirmation(current=>current?.key===visualKey?undefined:current)
      }
      if (name==='accept' && confirmed) {
        setConfirmation(current => current?.key === visualKey ? undefined : current)
      }
      if (name === 'accept' && task?.renderId && confirmed && !projectId && previewVisible.current) {
        const link=document.createElement('a')
        link.href=assetUrl('panel_download','renderId',task.renderId)
        link.download=task.downloadName ?? ''
        document.body.appendChild(link);link.click();link.remove()
      }
      if(latest)remember(latest,readId)
    } catch {
      if(stillCurrent())setError('还没收到结果，页面会自动刷新，无需重复点。')
    } finally {
      if(actionController.current===controller){
        actionController.current=undefined
        setPendingAction(undefined)
      }
    }
  }

  function revise(event: FormEvent) {
    event.preventDefault()
    if (task?.status==='awaiting_review'&&!task.previewFeedbackUnavailable&&!task.previewNeedsChanges&&!task.deliveryHeld
      &&!task.feedbackUsed&&task.renderId&&feedback.trim()&&feedbackTarget) void action('revise_preview')
  }

  function seek(seconds:number){
    localPlayback.current=undefined
    const player=video.current
    if(!player||!Number.isFinite(seconds)||seconds<0)return
    if(player.readyState&&Number.isFinite(player.duration)&&seconds>=player.duration)return
    playback.current={key:feedbackKey,time:seconds}
    queuedSeek.current=playback.current
    if(!player.readyState||!Number.isFinite(player.duration))return
    if(!player.seeking&&player.currentTime===seconds)queuedSeek.current=undefined
    else player.currentTime=seconds
  }

  function compareFrame(direction:number,fps:number){
    const player=video.current
    if(!player?.readyState||!Number.isFinite(player.duration))return
    player.pause()
    const frame=Math.max(0,Math.min(Math.ceil(player.duration*fps)-1,
      Math.floor(player.currentTime*fps+1e-6)+direction))
    seek(Math.min((frame+0.5)/fps,Math.max(0,player.duration-0.001)))
  }

  function playNear(seconds:number,end:number){
    const player=video.current
    if(!player?.readyState||!Number.isFinite(player.duration)||seconds>=player.duration)return
    seek(Math.max(0,seconds-0.5))
    const segment={key:videoKey,end:Math.min(player.duration,end+0.5)}
    localPlayback.current=segment
    player.playbackRate=1
    void player.play().catch(()=>{if(localPlayback.current===segment)localPlayback.current=undefined})
  }

  function showPlaybackSecond(time:number){
    const second=Math.floor(time)
    setVisibleTime(previous=>previous?.key===feedbackKey&&previous.second===second?previous:{key:feedbackKey,second})
  }

  function setRangeFromPlayback(field:'start'|'end'){
    const player=video.current
    if(!player?.readyState)return
    if(field==='start')player.pause()
    const seconds=queuedSeek.current?.key===feedbackKey?queuedSeek.current.time:player.currentTime
    if(!Number.isFinite(seconds))return
    // Round inward at the end of the file so a prefilled value can be sent
    // as an exact boundary, without including footage beyond the render.
    const value=String(Math.floor(seconds*100)/100)
    setFeedbackDraft({...draft,target:'range',...(field==='start'&&draft.start!==value?{end:undefined}:{}),[field]:value})
  }

  function submitBlueprintOpinions(event:FormEvent) {
    event.preventDefault()
    if(!currentBoard||pending||pendingOpinion)return
    const entries=readOpinionDraft()?.entries?.filter(entry=>entry.text.trim())
    if((entries?.reduce((total,entry)=>total+entry.text.length,0)??0)>BLUEPRINT_OPINION_TOTAL_MAX_LENGTH){
      setError('意见太长，请删减后再提交。')
      return
    }
    if(entries?.length&&!pendingOpinion)void action('revise_blueprint',entries)
  }

  const awaitingPreview = task?.status === 'awaiting_review'
  const pendingPreview = task?.previewPending === true
  const completed = task?.status === 'completed'
  const canWritePreviewOpinion=(awaitingPreview||pendingPreview)&&!task.feedbackUsed&&!task.deliveryHeld&&!task.previewNeedsChanges&&!!task.renderId
  const stopMessage = task?.blueprintMessage===blueprintNotices.directionsUnavailable ? task.blueprintMessage
    : task?.canResumeSourcePreparation ? '转写配置已就绪，可以继续制作。'
    : task?.canRetryBlueprintDraft ? '可在本轮任务上重试起草。'
    :task?.stopReason === 'materials' ? '读不到已上传的原片，请核对素材。'
    : task?.stopReason === 'limit' || task?.stopReason === 'maintenance' ? displayReviewCopy(reviewMessages.paused)
    : task?.stopReason === 'service' ? serviceUnavailable : undefined
  const canConfirm = mayConfirmBlueprint(task)
  const confirmationAllowed=useRef(canConfirm)
  confirmationAllowed.current=canConfirm
  const showBoard=workspaceView!=='film'&&showPreview
  const showFilm=workspaceView!=='blueprint'&&showPreview
  const Title=projectId?'h2':'h1'
  if(!state)return <p className="cm-caption" role="status">{readError || '正在获取进度…'}</p>
  if(state.outputs){
    const audiences=state.outputs.map(output=>output.audience)
    const primary=audiences.includes('existing_partner')?'existing_partner':audiences[0]
    const requestedTask=requestedAudience&&audiences.includes(requestedAudience)?outputTask(requestedAudience):undefined
    const requestedBoard=requestedTask&&(reviewableBlueprintRevision(requestedTask)
      ||(requestedTask.status==='blocked'&&!requestedTask.blueprintConfirmed&&['analysis','blueprint','copy_review'].includes(requestedTask.stage)))
    const reviewableAudience=audiences.find(audience=>!!reviewableBlueprintRevision(outputTask(audience)))
    const blueprintAudience=requestedBoard&&requestedAudience?requestedAudience:reviewableBlueprintRevision(outputTask(primary))?primary
      :reviewableAudience??primary
    const blueprintTab=workspaceView==='blueprint'
    const tabbed=!blueprintTab&&(showingVersions||workspaceView==='film')
    const sharedBlueprint=blueprintTab||!tabbed&&showSharedBlueprint(outputTask(primary)??audiences.map(outputTask).find(Boolean))
    const hiddenBlueprint=blueprintTab&&showingVersions&&!requestedBoard&&!reviewableBlueprintRevision(outputTask(blueprintAudience))
    const current=activeOutput??audiences[0]
    const currentTask=outputTask(current)
    const pausedAudience=tabbed&&projectId&&hasPlayablePreview(currentTask)
      ?audiences.find(audience=>{
        const sibling=outputTask(audience)
        return audience!==current&&sibling?.status==='blocked'&&['audio','edit','export','self_check'].includes(sibling.stage)
      }):undefined
    const pausedTask=pausedAudience&&outputTask(pausedAudience)
    function selectOutput(audience:Audience){
      setSelected({owner,audience})
      onAudienceChange?.(audience)
    }
    function moveTab(event:KeyboardEvent<HTMLButtonElement>,index:number){
      const next=event.key==='Home'?0:event.key==='End'?audiences.length-1
        :event.key==='ArrowRight'?(index+1)%audiences.length:event.key==='ArrowLeft'?(index-1+audiences.length)%audiences.length:-1
      if(next<0)return
      event.preventDefault()
      const audience=audiences[next]
      selectOutput(audience)
      document.getElementById(`${tabsId}-${audience}`)?.focus()
    }
    return <>
    {hiddenBlueprint&&<div className="cm-panel">
      <p role="status">蓝图已进入制作，成片和随片资料可在「成片」查看。</p>
      {navigateTask&&<button className="cm-button secondary" onClick={()=>navigateTask('blueprint','film')}>去看片</button>}
    </div>}
    <div className={tabbed?'cm-preview-page':undefined} hidden={hiddenBlueprint}>
      {tabbed&&!projectId?<PreviewHeading completed={currentTask?.status==='completed'}/>
        :!tabbed&&!reviewableBlueprintRevision(outputTask(blueprintAudience))&&<div className="cm-heading"><Title>{productionPageTitle(sharedProgress)}</Title></div>}
      {tabbed&&<div className="cm-preview-tabs" role="tablist" aria-label="查看成片版本">
        {audiences.map((audience,index)=>{
          const output=outputTask(audience)
          const status=previewStatus(output,outputState(audience)?.failed)
          const label=output?.previewPending&&hasPlayablePreview(output)&&!output.deliveryHeld&&!output.previewNeedsChanges?'可以看片'
            :status==='制作已暂停'?'暂停，进度已保存':status
          return <button type="button" role="tab" key={audience} id={`${tabsId}-${audience}`}
          aria-selected={audience===current} aria-controls={`${tabsId}-panel-${audience}`} tabIndex={audience===current?0:-1}
          onClick={()=>selectOutput(audience)} onKeyDown={event=>moveTab(event,index)}>
          <strong>{audienceTitleFor(audience)}</strong><span title={status}> · {label}</span>
        </button>})}
      </div>}
      <div className="cm-output-list">
      {state.outputs.map(({audience})=>{
        const visible=showPreview&&!hiddenBlueprint&&(tabbed?current===audience:!sharedBlueprint||audience===blueprintAudience)
        return <section key={`${owner}:${audience}`} id={`${tabsId}-panel-${audience}`} hidden={!visible}
        role={tabbed?'tabpanel':undefined} aria-label={sharedBlueprint?'共用蓝图':audienceTitleFor(audience)}>
        <ProductionPanel assets={assets} intakeReady={intakeReady} requestApi={requestApi} mediaRefresh={mediaRefresh} unifiedBlueprint={sharedBlueprint}
          projectId={projectId} reviewProjectId={reviewProjectId} slotsFull={slotsFull} outputAudience={audience} sourceTaskId={state.outputOwner?.taskId} sharedTask={sharedProgress} showPreview={visible} workspaceView={workspaceView} navigateTask={navigateTask}
          onTask={audience==='existing_partner'?reportPartner:reportContact} />
      </section>})}
      </div>
      {pausedAudience&&pausedTask&&<section className="cm-preview-card cm-preview-sibling-pause">
        <h2>{audienceTitleFor(pausedAudience)} · 已暂停</h2>
        <p>停在「{productionActivity({...pausedTask,active:true}).replace(/^正在/u,'')}」这一步。</p>
        <button type="button" className="cm-button secondary" onClick={()=>{
          selectOutput(pausedAudience)
          document.getElementById(`${tabsId}-${pausedAudience}`)?.focus()
        }}>查看原因</button>
      </section>}
    </div></>
  }
  if(task&&((boardRevision&&!showBoard)||(!boardRevision&&(awaitingPreview||completed||pendingPreview)&&!showFilm))){
    return showPreview?<div className="cm-panel">
      <p role="status">{showBoard?'蓝图已进入制作，成片和随片资料可在「成片」查看。':'这一版有蓝图需要审核。'}</p>
      {navigateTask&&<button className="cm-button secondary" onClick={()=>
        showBoard?navigateTask('blueprint','film',outputAudience):navigateTask('film','blueprint',outputAudience)
      }>{showBoard?'去看片':'去审蓝图'}</button>}
    </div>:null
  }
  if(!task&&!outputAudience&&intakeReady&&workspaceView&&workspaceView!=='materials'){
    return <div className="cm-panel">
      <p role="status">素材已保存，请先开始制作。</p>
      <button className="cm-button secondary" onClick={()=>navigateTask?.(workspaceView,'materials')}>去素材页</button>
    </div>
  }
  const summary=task&&previewSummary(task,videoFailure===videoKey,canWritePreviewOpinion)
  const draftRetry = (task?.canRetryBlueprintDraft || task?.canResumeSourcePreparation) && showBoard && <div className="cm-footer cm-action-bar">
    <p>{task.canResumeSourcePreparation?'转写服务已配置，将使用已上传的素材继续。':'本轮起草请求未完成。将重新看片并再次调用模型，本轮仅限一次。'}</p>
    <button className="cm-button" disabled={pending||slotsFull} onClick={()=>void action(task.canResumeSourcePreparation?'resume_source_preparation':'retry_blueprint_draft')}>
      {task.canResumeSourcePreparation?'继续准备原片':'重试本轮起草'}</button>
  </div>
  const selectionReview=showBoard&&!boardRevision?task?.selectionReview:undefined
  return <>
    {draftRetry}
    {task?.viewingNotesDegraded&&<p role="status" className="cm-caption">{t('未能完整分析原片，请对照原片核对蓝图。')}</p>}
    {task?.retryOffer&&<button className="cm-button secondary" disabled={pending||slotsFull}
      onClick={()=>void action('retry_preview_review')}>{t('授权一次新复核')}</button>}
    {!task ? outputAudience?<p role="status" className="cm-panel">这个版本的制作状态暂时无法获取。</p>:intakeReady&&<>
      <div className="cm-heading"><Title>素材已上传</Title><p>所选素材都已保存。</p></div>
      <section className="cm-panel">
        <ul className="cm-saved-assets">{assets.map(asset => <li key={asset.id}>
          <Check size={17} aria-hidden="true" /> <strong>{asset.title}</strong><span>{asset.name}</span>
        </li>)}</ul>
        {confirmedBlueprint?.status==='confirmed'&&<ConfirmationUse confirmation={confirmedBlueprint}/>}
        {confirmedBlueprint?.status==='none'&&<p role="status">这支原片暂无已确认蓝图。</p>}
        {metrics?.status==='ready'&&<div className="cm-opening-metrics" role="group" aria-label="核对成绩图">
          {openingMetricKeys.filter(field=>metrics.results[field]!==undefined).map(field=><figure key={field}>
            <figcaption>{openingMetricLabels[field]} <strong>{metrics.results[field]}</strong></figcaption>
            <img src={metrics.images[field]} alt={openingMetricLabels[field]+'原图局部'}/>
          </figure>)}
          {metrics.results.elapsed&&<figure>
            <figcaption>发布后统计周期 <strong>{metrics.results.elapsed.relation==='less_than'?'不到':''}{metrics.results.elapsed.days} 天</strong></figcaption>
            <img src={metrics.images.elapsed} alt="统计周期原图局部"/>
          </figure>}
        </div>}
        {(error||reviewIssue)&&<p className="cm-upload-error" role="alert">{error||displayReviewCopy(reviewIssue?.message??'')}</p>}
        <div className="cm-footer cm-action-bar">
          <p>{confirmedBlueprint?.status==='unavailable'?reviewMessages.confirmedBlueprintUnavailable
            :state?.unavailable ? (state.unavailable===sourceAsrSetupNotice?state.unavailable:serviceUnavailable) : metrics?.status==='unreadable'?'没有读清成绩数字，可以不使用成绩开始制作。'
            :metrics?.status==='unavailable'?'当前无法识别成绩图，素材已保存。'
            :metrics?.status==='ready'?'请核对数字，并确认各项数字和所示周期都属于这支原片的同一统计范围。'
            :state?'蓝图生成后请你审核，确认了才开始剪辑。':'正在获取进度…'}</p>
          <button className="cm-button" disabled={!state||!!state.unavailable||confirmedBlueprint?.status==='unavailable'||pending||slotsFull} onClick={() => void action('start')}>
            <Play size={17} /> {slotsFull?'等待空位':metricsIdentity?'确认成绩并开始':metrics?'不使用成绩，开始制作':'开始制作'}
          </button>
        </div>
      </section>
    </> : boardRevision || awaitingPreview || completed || pendingPreview ? <>
      {!boardRevision&&!outputAudience&&!projectId&&<PreviewHeading completed={completed}/>}
      {boardRevision&&<section className="cm-panel cm-work">
        <header className="cm-blueprint-heading">
          <Title>审蓝图</Title>
          <p>给想拍同类产品的达人看的拆解。有意见就写，没意见可不填。</p>
          {task?.inheritedBlueprint&&<ConfirmationUse confirmation={task.inheritedBlueprint}/>}
          <div className="cm-blueprint-legend"><span>蓝条 原片</span><span>金条 讲解</span></div>
        </header>
        {task.localBlueprintEditsOnly&&<p role="status">V3 支持本地微调口播、锁组和复核。暂未开放模型返修。</p>}
        {!task.localBlueprintEditsOnly&&!task.finalBlueprintReview&&<nav className="cm-blueprint-opinion-nav" aria-label="蓝图意见">
          <span>已填意见：{filledGroups.length===0&&!overallFilled&&'无'}</span>
          {filledGroups.map(group=><button key={group.id} type="button" onClick={()=>{
            const frame=boardFrame.current
            frame?.scrollIntoView({block:'nearest'})
            frame?.contentWindow?.postMessage({type:'clipmentor:open-blueprint-opinion',unitId:group.id},'*')
          }}>{group.label}</button>)}
          {overallFilled&&<a className="cm-opinion-filled" href={`#${overallOpinionId}-section`} onClick={()=>{if(overallDetails.current)overallDetails.current.open=true}}>整体</a>}
          <a className="cm-opinion-write" href={`#${overallOpinionId}-section`} onClick={()=>{if(overallDetails.current)overallDetails.current.open=true}}>填写整体意见</a>
        </nav>}
        {opinionsInMemory&&hasOpinionDraft&&<p role="status">本机未能保存草稿，刷新前请提交或复制。</p>}
        {!task.finalBlueprintReview&&pendingOpinion&&<div className="cm-opinion-prompt" ref={opinionPrompt} tabIndex={-1}>
          {pendingOpinion.placement&&<div role="status" className="cm-opinion-action">
            <span>{pendingOpinion.placement.multiple?'这条意见提到多个位置，可分别填写。':`要把这条意见移到${pendingOpinion.placement.label}吗？`}</span>
            {!pendingOpinion.placement.multiple&&<button type="button" className="cm-button secondary" disabled={pending} onClick={()=>resolvePlacement(true)}>移动</button>}
            <button type="button" className="cm-button secondary" disabled={pending} onClick={()=>resolvePlacement(false)}>留在原处</button>
          </div>}
          {pendingOpinion.confirmation&&<div className="cm-opinion-confirmation">
            {pendingOpinion.confirmation.rows.map(item=><div key={item.label}>
              <strong>{item.label}</strong>
              <ul>{item.keep.map(text=><li key={text}>保留 {text}</li>)}<li>修改 {item.change}</li></ul>
            </div>)}
            <button type="button" className="cm-button secondary" disabled={pending||!currentBoard} onClick={()=>void action('revise_blueprint',pendingOpinion.entries,pendingOpinion.confirmation?.token)}>确认并修改</button>
          </div>}
        </div>}
        {opinionNotice?.key===boardKey&&opinionNotice.message!==task.blueprintMessage&&<p role="status">{displayReviewCopy(opinionNotice.message)}</p>}
        {error&&<p className="cm-upload-error" role="alert">{error}</p>}
        <div className={editorGroup&&currentBoard?'cm-board-editor-layout editing':'cm-board-editor-layout'}>
        {boardRevision && (currentBoard?.revision === boardRevision
          ? <iframe key={`${boardKey}:${currentBoard.presentation??''}`} ref={boardFrame} title="人审版蓝图" className="cm-review-board" sandbox="allow-scripts" srcDoc={currentBoard.html} onLoad={syncGroupOpinions} />
          : boardError ? <div className="cm-footer"><p role="status">{boardError}</p>
            <button className="cm-button secondary" onClick={() => setBoardReload(attempt => attempt + 1)}>重新打开蓝图</button>
          </div> : <p role="status">正在打开蓝图…</p>)}
        {currentBoard&&editorGroup&&<BlueprintGroupEditor key={boardKey+editorGroup.id}
          group={editorGroup} label={groups.find(group=>group.id===editorGroup.id)?.label??'本组'}
          pending={pending} canLock={editorGroup.canLock} otherGroupPending={!!editorGroups?.some(group=>group.id!==editorGroup.id&&group.needsReview)} hasFeedback={hasOpinionDraft}
          error={error||(actionIssue?.key===actionKey?displayReviewCopy(actionIssue.issue.message):'')}
          onClose={()=>setSelectedEditor(undefined)} editing={editing} setEditing={value=>setLineDraft(value?{...value,key:boardKey,unitId:editorGroup.id}:undefined)}
          onEdit={change=>void action('edit_blueprint_group',undefined,undefined,false,change)}
          onPictureOpinion={task.finalBlueprintReview?undefined:()=>{
            setSelectedEditor(undefined)
            boardFrame.current?.contentWindow?.postMessage({type:'clipmentor:open-blueprint-opinion',unitId:editorGroup.id},'*')
          }}
          loadAudio={async(lineId,signal)=>{
            const query=new URLSearchParams({boardIdentity:currentBoard.identity??'',unitId:editorGroup.id,lineId})
            if(currentBoard.presentation)query.set('boardPresentation',currentBoard.presentation)
            const response=await requestApi(assetUrl('panel_line_audio','revision',currentBoard.revision)+'&'+query,
              {signal:AbortSignal.any([signal,AbortSignal.timeout(30_000)])})
            if(!response.ok||!/^audio\//i.test(response.headers.get('content-type')??'')||
              response.headers.get('X-ClipMentor-Board-Identity')!==currentBoard.identity)throw Error('Audio unavailable')
            const blob=await response.blob()
            if(!blob.size)throw Error('Audio unavailable')
            const seconds=Number(response.headers.get('X-ClipMentor-Window-Seconds'))
            return {blob,windowSeconds:Number.isFinite(seconds)&&seconds>0?seconds:undefined}
          }}/>}
        </div>
        {currentBoard&&task.editableEndings?.map(ending=>{
          const editingHere=currentEnding?.audience===ending.audience
          const value=editingHere?currentEnding:ending
          return <details className="cm-overall-opinion" key={boardKey+ending.audience}>
            <summary>{ending.audience==='existing_partner'?'已合作':'新建联'}版片尾微调</summary>
            <form className="cm-feedback" onSubmit={event=>{
              event.preventDefault()
              if(editingHere)void action('edit_blueprint_ending',undefined,undefined,false,undefined,undefined,
                {audience:ending.audience,ms:value.ms,zh:value.zh})
            }}>
              <fieldset disabled={pending||hasOpinionDraft||(editorDirty&&!editingHere)}>
                <label>马来语口播<textarea required maxLength={4000} value={value.ms}
                  onChange={e=>setEndingDraft({...value,key:boardKey,ms:e.target.value})}/></label>
                <label>中文大意<textarea required maxLength={4000} value={value.zh}
                  onChange={e=>setEndingDraft({...value,key:boardKey,zh:e.target.value})}/></label>
                <button className="cm-button secondary" disabled={!editingHere}>保存片尾并本地复核</button>
                {editingHere&&<button type="button" className="cm-button secondary" onClick={()=>setEndingDraft(undefined)}>取消修改</button>}
              </fieldset>
            </form>
          </details>
        })}
        {task.productionDifferences&&<ProductionChanges differences={task.productionDifferences} />}
        {boardRevision&&!task.localBlueprintEditsOnly&&!task.finalBlueprintReview&&<form id={blueprintFormId} className="cm-feedback" onSubmit={submitBlueprintOpinions}>
          {task.hasBlueprintFeedback&&!task.blueprintOpinionDifferences&&!task.blueprintMessage&&<p role="status">上次修改意见已保存。</p>}
          {task.blueprintOpinionDifferences && <BlueprintOpinionChanges differences={task.blueprintOpinionDifferences} />}
          <details className="cm-overall-opinion" id={`${overallOpinionId}-section`} ref={overallDetails}><summary>整体意见</summary>
          <textarea id={overallOpinionId} disabled={pending} maxLength={BLUEPRINT_OPINION_MAX_LENGTH} placeholder="不属于某一组的意见"
            value={opinionEntries?.find(entry=>entry.unitId===null)?.text??''} onChange={event=>writeOpinion(null,event.target.value)} aria-label="整体意见" />
          </details>
        </form>}
        {task.status==='blocked'&&!draftRetry&&!task.canContinueBlueprintReview&&!task.canContinueAnalysis&&<details className="cm-stop-reason">
          <summary>查看原因</summary><p>{displayReviewCopy(reviewIssue?.message??stopMessage??'暂时不能继续，请联系维护人员。')}</p>
        </details>}
        <div className="cm-footer cm-action-bar">
          {blockedGroups?.length ? <div className="cm-footer" style={{marginTop:0}}>
            {blockedGroups.map(group=>{
              const label=groups.find(item=>item.id===group.id)?.label
              const reason=group.blockedReason==='duration'?t('口播偏长')
                :group.blockedReason==='picture'?t('画面未完整显示'):t('讲解待核对')
              return <button key={group.id} type="button" className="cm-button secondary" disabled={pending||editorDirty}
                onClick={()=>openGroup(group.id)}>
                {label} · {reason} · {t('去处理')}
              </button>
            })}
          </div> : <p>{slotsFull&&canConfirm?'同时制作已满 5 个，有空位后可以继续。'
            :task.blueprintMessage?displayReviewCopy(task.blueprintMessage)
            :!canConfirm?displayReviewCopy(stopMessage??'蓝图还在核对，核对完才能开始制作。')
            :hasOpinionDraft?`已填 ${filledGroups.length+Number(overallFilled)} 处意见`:task.localBlueprintEditsOnly?'请核对口播与两版片尾。':'意见可不填'}</p>}
          <div className="cm-task-actions">
          {!task.localBlueprintEditsOnly&&!task.finalBlueprintReview&&<button type="submit" form={blueprintFormId} className="cm-button secondary"
            disabled={pending||editorDirty||!!pendingOpinion||!hasOpinionDraft||!currentBoard||task.canSubmitBlueprintOpinions===false}>提交意见</button>}
            {task.canResumeBlueprint?<button className="cm-button" disabled={pending||slotsFull} onClick={()=>void action('resume_blueprint')}>从已保存的位置继续</button>
              :!canConfirm&&task.canContinueBlueprintReview
              ?<button className="cm-button" disabled={pending||slotsFull} onClick={()=>void action('continue_blueprint_review')}>继续核对蓝图</button>
              :<button className="cm-button" disabled={pending || editorDirty || (!!pendingOpinion&&!task.finalBlueprintReview) || hasOpinionDraft || currentBoard?.revision !== boardRevision || !canConfirm || slotsFull} onClick={() => void action(task.canConfirmBlueprint?'produce_versions':'approve_blueprint')}>确认蓝图，开始制作</button>}
          </div>
        </div>
      </section>}
      {!boardRevision&&showFilm&&summary&&<>
        <div className="cm-preview-layout">
        <div className="cm-preview-media" ref={mediaColumn}>
          {task.renderId ? <>
            <video key={videoKey} ref={video} aria-label={audienceTitle??'成片预览'} className="cm-final-video" controls playsInline
              controlsList="nodownload" preload="metadata" src={assetUrl('panel_video','renderId',task.renderId)}
              onError={()=>setVideoFailure(videoKey)}
              onTimeUpdate={({currentTarget:player})=>{
                if(player===video.current&&!player.seeking&&queuedSeek.current?.key!==feedbackKey){
                  if(localPlayback.current?.key===videoKey&&player.currentTime>=localPlayback.current.end){
                    localPlayback.current=undefined
                    player.pause()
                  }
                  playback.current={key:feedbackKey,time:player.currentTime}
                  showPlaybackSecond(player.currentTime)
                }
              }}
              onSeeking={({currentTarget:player})=>{
                if(player!==video.current||!player.seeking||!Number.isFinite(player.currentTime))return
                const requested=queuedSeek.current
                if(requested?.key!==feedbackKey||Math.abs(requested.time-player.currentTime)>0.002)
                  localPlayback.current=undefined
                // A native scrub takes over from an earlier requested chapter.
                playback.current={key:feedbackKey,time:player.currentTime}
                queuedSeek.current=playback.current
              }}
              onSeeked={({currentTarget:player})=>{
                if(player!==video.current||player.seeking)return
                const requested=queuedSeek.current
                if(requested?.key===feedbackKey&&Math.abs(player.currentTime-requested.time)>.04)return
                queuedSeek.current=undefined
                playback.current={key:feedbackKey,time:player.currentTime}
                showPlaybackSecond(player.currentTime)
              }}
              onPause={({currentTarget:player})=>{if(player===video.current)localPlayback.current=undefined}}
              onLoadedMetadata={event=>{
                const player=event.currentTarget
                if(player!==video.current)return
                const last=playback.current
                queuedSeek.current=undefined
                if(last?.key===feedbackKey&&last.time>0&&last.time<player.duration)seek(last.time)
                setLoadedVideo(videoKey)
              }} />
            {videoFailure===videoKey&&<div className="cm-preview-media-error" role="alert">
              <p>视频暂时播不了。</p><button type="button" className="cm-button secondary" onClick={()=>setVideoReload(n=>n+1)}>重新加载</button>
            </div>}
            {!!task.previewChapters?.length&&<nav className="cm-preview-chapters" aria-label="视频章节">
              {task.previewChapters.map(chapter=><button type="button" key={chapter.id} disabled={videoFailure===videoKey}
                onClick={()=>seek(chapter.seconds)} title={playbackTime(chapter.seconds)}>{chapter.label}</button>)}
            </nav>}
            {task.previewCues&&<details className="cm-preview-cues">
              <summary>逐句核对</summary>
              <nav className="cm-preview-chapters" aria-label="逐帧定位">
                <button type="button" disabled={loadedVideo!==videoKey||videoFailure===videoKey} onClick={()=>compareFrame(-1,task.previewCues!.fps)}>上一帧</button>
                <button type="button" disabled={loadedVideo!==videoKey||videoFailure===videoKey} onClick={()=>compareFrame(1,task.previewCues!.fps)}>下一帧</button>
              </nav>
              {!!task.previewCues.overlays.length&&<nav className="cm-preview-chapters" aria-label="画面标注">
                {task.previewCues.overlays.map(cue=><button type="button" key={cue.id}
                  disabled={loadedVideo!==videoKey||videoFailure===videoKey}
                  onClick={()=>{video.current?.pause();seek(cue.seconds)}} title={playbackTime(cue.seconds)}>{cue.text}</button>)}
              </nav>}
              {task.previewCues.groups.map(group=><section key={group.id} aria-label={group.label}>
                <strong>{group.label}</strong>
                {group.lines.map(line=><div className="cm-preview-cue" key={line.id}>
                  <p lang="ms">{line.narration}</p>
                  <small>配音 {(line.end-line.seconds).toFixed(2)} 秒{line.picture&&Number.isFinite(line.picture.replaySeconds)&&Number.isFinite(line.picture.stillSeconds)
                    &&` · 原片回放 ${line.picture.replaySeconds.toFixed(2)} 秒${line.picture.stillSeconds>0?` · 原片定格 ${line.picture.stillSeconds.toFixed(2)} 秒`:''}`}</small>
                  <div className="cm-preview-chapters">
                    <button type="button" disabled={loadedVideo!==videoKey||videoFailure===videoKey}
                      onClick={()=>playNear(line.seconds,line.end)}>看片段 {playbackTime(line.seconds)}</button>
                    {line.cues.map(cue=><button type="button" key={cue.text+'/'+cue.seconds}
                      disabled={loadedVideo!==videoKey||videoFailure===videoKey}
                      onClick={()=>{video.current?.pause();seek(cue.seconds)}} lang="ms"
                      title={playbackTime(cue.seconds)}>{cue.text}</button>)}
                  </div>
                </div>)}
              </section>)}
            </details>}
            {canWritePreviewOpinion&&<button type="button" className="cm-button secondary cm-on-video-opinion" disabled={pending||loadedVideo!==videoKey||videoFailure===videoKey}
                  aria-label="在这里提意见"
                  onClick={()=>{
                    setRangeFromPlayback('start')
                    requestAnimationFrame(()=>{
                      const field=document.getElementById(`${tabsId}-feedback`)
                      field?.scrollIntoView({block:'center'})
                      field?.focus({preventScroll:true})
                    })
                  }}>在这里提意见{loadedVideo===videoKey&&visibleTime?.key===feedbackKey&&`（${playbackTime(visibleTime.second)}）`}</button>}
          </> : <p className="cm-preview-placeholder" role="status">视频暂时播不了。</p>}
        </div>
        <div className="cm-preview-side">
        <div className="cm-preview-card cm-review-summary" role="status">
          <p><span className="cm-preview-status">{summary.status} · {previewStatus(task)}</span></p>
          <p>{summary.action} {summary.wait}</p>
          {task.status==='blocked'&&<details className="cm-stop-reason"><summary>查看原因</summary>
            <p>{displayReviewCopy(reviewIssue?.message??stopMessage??'复核暂时无法继续，请联系维护人员。')}</p></details>}
          {capabilities.watchable&&<div className="cm-review-summary-lists">
            <div><strong>已核</strong><p data-complete={task.previewReviewed||undefined}>{task.previewReviewed?'成片复核已完成':'暂无可显示的复核结果'}</p></div>
            <div><strong>未核</strong><p data-incomplete={!task.previewReviewed||undefined}>{task.previewReviewed?'无':'成片复核尚未完成'}</p></div>
          </div>}
          {capabilities.watchable&&task.directorSummary&&<dl className="cm-director-summary">
            <div><dt>节拍降级</dt><dd>{task.directorSummary.degraded
              ?`是（${task.directorSummary.degraded_reason==='planner_unavailable'?'导演规划不可用，已按规则编排':task.directorSummary.degraded_reason??'按规则编排'}）`:'否'}</dd></div>
            <div><dt>最长静帧</dt><dd>{task.directorSummary.max_static_seconds.toFixed(1)}s（{task.directorSummary.static_safe?'安全':'⚠️ 建议检查'}）</dd></div>
            <div><dt>短标对齐度</dt><dd>{task.directorSummary.label_alignment_pct}% · {task.directorSummary.label_alignment_note}</dd></div>
          </dl>}
        </div>
          {canWritePreviewOpinion&&
            <form id={`${tabsId}-preview-form`} className="cm-preview-card cm-preview-feedback" onSubmit={revise}>
              <h2><label htmlFor={`${tabsId}-feedback`}>修改意见</label></h2>
              {executionOnly&&<p>请选一组或一个时间段，调整画面或标注。</p>}
              <fieldset className="cm-preview-scope-choices" aria-label="意见针对哪里" disabled={pending}>
                {[...(executionOnly?[]:[{value:'whole',label:'整体'}]),{value:'range',label:startEntered&&Number.isFinite(start)&&start>=0?`当前时间点 ${playbackTime(start)}`:'时间段'},
                  ...groups.map(group=>({value:`group:${group.id}`,label:group.label}))].map(({value,label})=>
                  <label key={value}>
                    <input type="radio" name={`${tabsId}-scope`} value={value} checked={draft.target===value}
                      onChange={()=>{
                        if(value==='range'&&!startEntered&&loadedVideo===videoKey&&video.current?.readyState)setRangeFromPlayback('start')
                        else setFeedbackDraft({...draft,target:value,confirmed:false})
                      }}/>
                    <span>{label}</span>
                  </label>)}
              </fieldset>
              {draft.target==='whole'&&<label className="cm-preview-check"><input type="checkbox" disabled={pending} checked={draft.confirmed===true}
                onChange={event=>setFeedbackDraft({...draft,confirmed:event.target.checked})} /> 这条意见针对整支视频</label>}
              {draft.target==='range'&&<fieldset className="cm-review-field cm-preview-range" disabled={pending}><legend>成片时间段</legend>
                <label>开始（秒）<input type="number" min={0} max={duration} step="any" value={draft.start??''} onChange={event=>setFeedbackDraft({...draft,start:event.target.value})} /></label>
                <label>结束（秒）<input type="number" min={0} max={duration} step="any" value={draft.end??''} onChange={event=>setFeedbackDraft({...draft,end:event.target.value})} /></label>
                {rangeIssue&&<p className="cm-preview-range-error" role="alert">{rangeIssue}</p>}
                {startEntered&&!endEntered&&<p className="cm-range-hint">请填写结束时间。</p>}
                <button type="button" className="cm-button secondary" disabled={loadedVideo!==videoKey||videoFailure===videoKey} onClick={()=>setRangeFromPlayback('end')}>用当前时间作结束</button>
              </fieldset>}
              {draft.target?.startsWith('group:')&&<label className="cm-preview-scope"><span>改什么</span><select disabled={pending} value={groupKind}
                onChange={event=>setFeedbackDraft({...draft,kind:event.target.value as 'content'|'execution'})}>
                {!executionOnly&&<option value="content">改讲解和画面安排</option>}
                <option value="execution">改成片里的画面或标注</option>
              </select></label>}
              <textarea id={`${tabsId}-feedback`} disabled={pending} value={feedback} onChange={event=>setFeedbackDraft({...draft,text:event.target.value})}
                maxLength={8000} placeholder="写下哪里要改、想改成什么样（可不填）" />
              {(draft.target==='range'||draft.target?.startsWith('group:'))&&<p className="cm-feedback-scope-hint">选了时间段或某一组，只改对应部分。</p>}
              {feedbackInMemory&&hasPreviewDraft&&<p role="status">本机未能保存草稿，刷新前请提交或复制。</p>}
              {task.previewFeedbackUnavailable?<p>意见可先保存为草稿。</p>:pendingPreview&&<p>复核完成后才能提交。</p>}
            </form>}
          {(task.feedbackUsed||task.productionDifferences)&&<section className="cm-preview-card" aria-label="本版对照与当前状态">
            <h2>本版对照与当前状态</h2>
            {task.feedbackUsed&&<><p>意见已提交。</p>{task.renderId&&<p>改后的预览已生成。<span>这一版的修改次数已用完，可联系维护人员。</span></p>}</>}
            {task.productionDifferences&&<ProductionChanges differences={task.productionDifferences} />}
          </section>}
          <section className="cm-preview-card" aria-label="随片资料">
            <h2>随片资料</h2>
            {task.renderId&&task.attachments?.length
              ? <div className="cm-preview-actions cm-delivery-files">{task.attachments.map(file=><a key={file.assetId}
                className="cm-button secondary"
                href={`${assetUrl('panel_attachment','renderId',task.renderId!)}&${new URLSearchParams({assetId:file.assetId})}`}
                download={file.fileName}><Download size={17} /> 下载原片分镜（Storyboard PDF）</a>)}</div>
              : <p>{task.attachmentUnavailable?'原片分镜暂时下载不了。':'本版暂无随片分镜。'}</p>}
          </section>
          {(awaitingPreview||completed||task.audience==='new_contact')&&
          <section className="cm-preview-card" aria-label="确认成片">
            <h2>确认成片</h2>
            {awaitingPreview&&<>
              <fieldset className="cm-preview-confirm" disabled={pending||!task.renderId||task.deliveryHeld} aria-label="成片确认">
                <label className="cm-preview-check"><input type="checkbox" checked={previewWatched} onChange={event=>setPreviewConfirmation('watched',event.target.checked)} /> 我已看过成片</label>
                <label className="cm-preview-check"><input type="checkbox" checked={languageConfirmed} onChange={event=>setPreviewConfirmation('language',event.target.checked)} /> 我已核对口播和字幕</label>
              </fieldset>
              {awaitingAcceptance&&<p role="status">已收到，正在更新状态。</p>}
            </>}
            {awaitingPreview&&hasPreviewDraft&&<div className="cm-draft-options">
              <p>这条修改意见尚未提交。</p>
              <div className="cm-preview-actions">
                {canWritePreviewOpinion&&<a href={`#${tabsId}-feedback`}>返回修改意见</a>}
                <button type="button" className="cm-button secondary" disabled={pending} onClick={discardPreviewDraft}>放弃草稿</button>
                <button type="button" className="cm-button secondary" disabled={!canAccept||feedbackInMemory}
                  onClick={()=>void action('accept',undefined,undefined,true)}>保留草稿并确认成片</button>
              </div>
            </div>}
            {completed&&hasPreviewDraft&&<div className="cm-draft-options">
              <h3>保留的草稿</h3>
              <p className="cm-draft-text">{feedback}</p>
              <button type="button" className="cm-button secondary" onClick={discardPreviewDraft}>放弃草稿</button>
            </div>}
            {task.audience==='new_contact'&&<p>请核对佣金等合作数字是否正确。</p>}
          </section>}
        </div>
      </div>
      <div className="cm-footer cm-action-bar cm-preview-action-bar" ref={previewBar}>
        <p>{pendingPreview?'复核未完成，暂不能确认':summary.wait}{hasPreviewDraft&&<> · 已填意见：<strong>{
          draft.target==='whole'?'整体':draft.target==='range'?'时间段':groups.find(group=>`group:${group.id}`===draft.target)?.label??'草稿'
        }</strong></>}</p>
        <div className="cm-task-actions">
          {capabilities.canDownloadDraft&&task.renderId&&<a className="cm-button secondary cm-draft-download" href={assetUrl('panel_draft_download','renderId',task.renderId)} download>先下未复核版 <span>（文件名带「未复核」）</span></a>}
          {canWritePreviewOpinion&&<button form={`${tabsId}-preview-form`} className="cm-button secondary" disabled={pending||!awaitingPreview||task.previewFeedbackUnavailable||!feedbackTarget||!feedback.trim()}>提交修改</button>}
          {capabilities.canDownload&&task.renderId
            ?<a className="cm-button" href={assetUrl('panel_download','renderId',task.renderId)} download={task.downloadName}><Download size={17}/> 下载成片</a>
            :<button className="cm-button" disabled={!canAccept||hasPreviewDraft}
              onClick={()=>void action('accept')}>{projectId?'确认成片':'确认并下载成片'}</button>}
        </div>
      </div>
      </>}
    </> : <>
      <section className="cm-panel cm-production-progress" aria-label={outputAudience?audienceTitle:'制作进度'}>
        <div className="cm-output-heading"><h2>{selectionReview?'选题复核':unifiedBlueprint?'蓝图进度':outputAudience?audienceTitle:productionPageTitle(task)}</h2>
          <span role="status">{task.blueprintPause==='stopping'?'正在停止，会保留已保存的内容':task.blueprintPause==='saved'?'本轮已停止，进度已保存':stopMessage || (task.status==='cancelled'?'制作已取消':task.status==='waiting'?'等另一版剪完':productionActivity(task))}</span>
        </div>
        {state.clock&&!task.blueprintPause&&<BlueprintWait clock={state.clock}/>}
        {selectionReview?<SelectionReview review={selectionReview} paused={!task.active&&(task.status==='blocked'||task.blueprintPause==='saved')} />:<div className="cm-production-track" aria-label="制作阶段">
          {productionProgress(task,sharedTask).map(({label,state})=><ProgressNode key={label} label={label} state={state} />)}
        </div>}
        {task.blueprintChoice&&<BlueprintDirectionReview key={task.blueprintChoice.id} batch={task.blueprintChoice} pending={pending}
          preview={id=>assetUrl('panel_board','revision',id)+'&'+new URLSearchParams({boardIdentity:task.blueprintChoice!.id})}
          onSelect={id=>void action('choose_blueprint',undefined,undefined,false,undefined,id)} />}
        {task.canPauseBlueprint&&<div className="cm-footer cm-action-bar">
          <p>停止继续生成，保留已保存的选题和稿件。</p>
          <button className="cm-button secondary" disabled={pending} onClick={()=>void action('pause_blueprint')}>停止本轮</button>
        </div>}
        {task.canResumeBlueprint&&<div className="cm-footer cm-action-bar">
          <button className="cm-button" disabled={pending||slotsFull} onClick={()=>void action('resume_blueprint')}>从已保存的位置继续</button>
        </div>}
        {task.canContinueAnalysis&&<div className="cm-footer cm-action-bar"><button className="cm-button" disabled={pending||slotsFull} onClick={()=>void action('continue_analysis')}>{slotsFull?'等待空位':'继续分析'}</button></div>}
        {task.canContinueBlueprintReview&&<div className="cm-footer cm-action-bar"><button className="cm-button" disabled={pending||slotsFull} onClick={()=>void action('continue_blueprint_review')}>{slotsFull?'等待空位':'继续检查蓝图'}</button></div>}
        {task.status==='blocked'&&!draftRetry&&!selectionReview&&!task.canContinueAnalysis&&!task.canContinueBlueprintReview&&<details className="cm-stop-reason">
          <summary>查看原因</summary><p>{displayReviewCopy((actionIssue?.key===actionKey?reviewIssue?.message:task.reviewIssue?.message)??'暂时不能继续，请联系维护人员。')}</p>
        </details>}
        {task.feedbackUsed&&<p className="cm-caption">意见已提交。</p>}
        {task.productionDifferences&&<ProductionChanges differences={task.productionDifferences} />}
      </section>
    </>}
    {reviewIssue&&(!selectionReview||actionIssue?.key===actionKey)&&<p className="cm-caption cm-upload-error" data-issue={reviewIssue.kind} role="alert">
      {pendingPreview&&task.renderId&&videoFailure!==videoKey&&reviewIssue.message===reviewMessages.reviewPaused
        ?'成片已保存，可以先看。':t(displayReviewCopy(reviewIssue.message))}</p>}
    {((!boardRevision&&error) || readError) && <p className="cm-caption cm-upload-error" role="alert">{(!boardRevision&&error) || readError}</p>}
  </>
}
