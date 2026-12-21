import test from 'node:test'
import assert from 'node:assert/strict'
import { canConfirmBlueprint, productionProgress, reviewableBlueprintRevision } from '../src/pages/productionPanelState.js'
test('maintenance blocks saved blueprint confirmation even if the single-review fallback is stale',()=>{
 const maintenance={stopReason:'maintenance',canConfirmBlueprint:false,canApproveBlueprint:true}
 assert.equal(canConfirmBlueprint(maintenance),false)
 assert.equal(canConfirmBlueprint({...maintenance,stopReason:undefined}),true)
 assert.equal(canConfirmBlueprint({...maintenance,dualBlueprint:true,canConfirmBlueprint:true}),false)
})
test('confirmed production hides old board but revised content remains reviewable',()=>{
const saved={status:'blocked',stage:'copy_review',revision:'v3',blueprintRevision:'v3',blueprintConfirmed:true}
assert.equal(reviewableBlueprintRevision(saved),undefined,'confirmed production must not reopen review')
assert.equal(reviewableBlueprintRevision({...saved,status:'running'}),undefined)
assert.equal(reviewableBlueprintRevision({...saved,status:'awaiting_review'}),undefined,'preview cannot show old board')
assert.equal(reviewableBlueprintRevision({...saved,status:'awaiting_blueprint'}),'v3','changed content still needs human review')
assert.equal(reviewableBlueprintRevision({...saved,blueprintConfirmed:false}),'v3','initial draft remains reviewable')
})

test('shared progress follows the body without pretending the second export started',()=>{
 const waiting={status:'waiting',stage:'copy_review',active:false}
 const source={status:'running',stage:'edit',active:true}
 assert.deepEqual(productionProgress(waiting,source).map(s=>s.state),['done','done','active','pending'])
 assert.deepEqual(productionProgress(waiting,{...source,stage:'export'}).map(s=>s.state),['done','done','done','pending'])
 assert.equal(productionProgress(waiting,{...source,active:false,stopReason:'service'})[2].state,'pending')
 assert.equal(productionProgress({...waiting,status:'running',stage:'audio',active:true},source)[1].state,'active','independent ending preparation owns its own progress')
})

import {showSharedBlueprint} from '../src/pages/productionPanelState.js'
test('one shared blueprint until production, separate outputs only after approval',()=>{
 assert.equal(showSharedBlueprint(),true)
 assert.equal(showSharedBlueprint({status:'awaiting_blueprint',stage:'copy_review'}),true)
 assert.equal(showSharedBlueprint({status:'running',stage:'blueprint'}),true)
 assert.equal(showSharedBlueprint({status:'running',stage:'audio',blueprintConfirmed:true}),false)
 assert.equal(showSharedBlueprint({status:'awaiting_review',stage:'self_check'}),false)
 assert.equal(showSharedBlueprint({status:'completed',stage:'self_check'}),false)
})

import {productionPageTitle} from '../src/pages/productionPanelState.js'
test('page phase follows human approval, not internal repair stage',()=>{
 const repaired={status:'blocked',stage:'blueprint',blueprintConfirmed:true,active:false,stopReason:'limit'}
 assert.equal(showSharedBlueprint(repaired),false)
 assert.equal(productionPageTitle(repaired),'制作视频')
 assert(!productionProgress(repaired).some(p=>p.state==='active'),'stopped task must not animate as running')
 assert.equal(showSharedBlueprint({...repaired,status:'running'}),false)
 assert.equal(showSharedBlueprint({...repaired,status:'awaiting_blueprint'}),true)
 assert.equal(productionPageTitle({...repaired,status:'awaiting_blueprint'}),'审蓝图','actual renewed human review is preserved')
 const initial={...repaired,blueprintConfirmed:false,status:'running',active:true,stopReason:undefined}
 assert.equal(productionPageTitle(initial),'生成蓝图')
 assert.deepEqual(productionProgress(initial).map(p=>p.label),['分析原片','生成蓝图','核对蓝图'])
 assert.equal(productionPageTitle({stage:'self_check',status:'awaiting_review',blueprintConfirmed:true}),'预览与下载')
 assert.equal(productionPageTitle({stage:'self_check',status:'blocked',blueprintConfirmed:true,previewPending:true}),'视频预览')
})

import {productionActivity} from '../src/pages/productionPanelState.js'
test('shared waiting text uses the same approved production activity',()=>{
 assert.equal(productionActivity({stage:'blueprint',status:'running',active:true,blueprintConfirmed:true}),'正在调整画面')
 assert.equal(productionActivity({stage:'blueprint',status:'blocked',active:false,blueprintConfirmed:true}),'待继续')
 assert.equal(productionActivity({stage:'blueprint',status:'running',active:true}),'正在生成蓝图')
})

import {hasPlayablePreview,previewActions,previewStatus} from '../src/pages/productionPanelState.js'
test('playable, reviewed and downloadable are separate preview states',()=>{
 const paused={status:'blocked',stage:'self_check',active:false,renderId:'the-movie',previewPending:true}
 assert.equal(hasPlayablePreview(paused),true)
 assert.equal(previewStatus(paused),'复核已暂停')
 assert.equal(previewActions(paused).canConfirm,false)
 assert.equal(previewActions(paused).canDownloadDraft,true)
 const held={...paused,status:'completed',previewPending:false,previewReviewed:true,deliveryHeld:true}
 assert.equal(previewStatus(held),'需修改')
 assert.equal(previewActions(held).canDownload,false)
 assert.equal(previewStatus({...held,deliveryHeld:false}),'可下载')
 assert.equal(previewStatus({...held,deliveryHeld:false,renderId:undefined}),'预览暂不可用')
 const awaiting={...paused,status:'awaiting_review',previewPending:false}
 assert.equal(previewStatus(awaiting),'暂不能确认')
 assert.equal(previewStatus({...awaiting,canAcceptPreview:false}),'暂不能确认')
 assert.equal(previewStatus({...awaiting,canAcceptPreview:true}),'待确认')
})

import {blueprintClock,blueprintDelay} from '../src/pages/productionPanelState.js'
test('blueprint delay uses the server clock, a strict threshold and a monotonic local interval',()=>{
 const progress={currentPhase:'draft' as const,completedPhases:['notes' as const],phaseStartedAt:1000,serverNow:30_999}
 const task={stage:'blueprint',status:'running',blueprintProgress:progress}
 const clock=blueprintClock(task,9_000_000)!
 assert.equal(clock.elapsedAtRead,29_999)
 assert.equal(blueprintDelay(clock.elapsedAtRead,0).delayed,false)
 assert.equal(blueprintDelay(clock.elapsedAtRead,1).delayed,false)
 assert.equal(blueprintDelay(clock.elapsedAtRead,2).delayed,true)
 const refresh=blueprintClock({...task,blueprintProgress:{...progress,serverNow:41_000}},0)!
 assert.deepEqual(blueprintDelay(refresh.elapsedAtRead,1000),{delayed:true,seconds:41})
 const ahead=blueprintClock({...task,blueprintProgress:{...progress,serverNow:500}},10_000)!
 assert.deepEqual(blueprintDelay(ahead.elapsedAtRead,100),{delayed:false,seconds:0})
 assert.equal(blueprintClock({...task,blueprintProgress:{...progress,serverNow:undefined}},5000)?.elapsedAtRead,4000)
 for(const status of ['queued','blocked','failed','cancelled'])assert.equal(blueprintClock({...task,status},0),undefined)
 assert.equal(blueprintClock({...task,stage:'copy_review'},0),undefined)
 assert.equal(blueprintClock({...task,blueprintProgress:undefined},0),undefined)
 assert.equal(blueprintClock({...task,blueprintProgress:{...progress,phaseStartedAt:undefined}},0),undefined)
 assert.equal(blueprintClock({...task,blueprintProgress:{...progress,phaseStartedAt:NaN}},0),undefined)
})
