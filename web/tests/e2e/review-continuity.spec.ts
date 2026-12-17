import {intakeSlots} from '../../../shared/clipmentor-intake'
import { expect, test, type Page, type Route } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { checkFinalReview } from '../review-controls'
import { groupOpinionField } from '../../../server/clipmentor/blueprint-review-board-opinions'
import { embeddedOpinionsScript } from '../../../server/clipmentor/blueprint-review-board-controls'

const production='**/api/clipmentor/production*'
const groups=[{id:'two',label:'第 2 组'}]
const base={active:false,feedbackUsed:false,sequence:1}
const assets=intakeSlots.map((slot,index)=>({slot,id:slot,name:slot,sourceContentHash:String(index).repeat(64)}))
const clip=await readFile(new URL('../fixtures/preflight.webm',import.meta.url))

async function stubIntake(page:Page) {
  await page.route('**/api/clipmentor/intake',route=>route.fulfill({json:{receipt:{projectId:'review-fixture',assets}}}))
}

function previewVideo(route:Route){
  const match=/^bytes=(\d+)-(\d*)$/.exec(route.request().headers()['range']??'')
  const headers={'Accept-Ranges':'bytes'}
  if(!match)return route.fulfill({contentType:'video/webm',headers,body:clip})
  const start=Number(match[1]),end=match[2]?Math.min(clip.length-1,Number(match[2])):clip.length-1
  return route.fulfill({status:206,contentType:'video/webm',headers:{...headers,'Content-Range':`bytes ${start}-${end}/${clip.length}`},
    body:clip.subarray(start,end+1)})
}

test('a fixed-project board restores both drafts and keeps confirm blocked on refresh',async({page})=>{
  await page.setViewportSize({width:360,height:780})
  const context=page.context()
  await context.route('**/api/clipmentor/intake',route=>route.fulfill({json:{receipt:{projectId:'review-fixture',assets}}}))
  let revision='board-one'
  let businessCheck=false
  await context.route(production,route=>{
    if(route.request().method()==='POST')return route.fulfill({json:{opinionPlacements:[{index:0,unitId:'two',label:'第 2 组'}]}})
    const view=new URL(route.request().url()).searchParams.get('view')
    if(view==='panel_board')return route.fulfill({contentType:'text/html',headers:{'X-ClipMentor-Board-Identity':revision},body:`
      <meta charset="UTF-8"><main>${groupOpinionField('two',1,true)}</main><dialog id="zoom"></dialog>${embeddedOpinionsScript}`})
    return route.fulfill({json:{task:{...base,taskId:'board-task',status:'awaiting_blueprint',stage:'copy_review',blueprintRevision:revision,
      boardIdentity:revision,inheritedBlueprint:{revision:'v3-57b78e4e',fields:['口播原句与对应画面','事实边界']},
      canConfirmBlueprint:!businessCheck,blueprintMessage:businessCheck?'请核对片尾的佣金等合作数字。':undefined,dualBlueprint:true,reviewGroups:groups}}})
  })
  await page.goto('/')
  await expect(page.getByText('历史蓝图 v3-57b78e4e 记录了口播原句与对应画面、事实边界。本次将重新生成，请以当前蓝图为准。',{exact:true})).toBeVisible()
  businessCheck=true
  await page.reload()
  await expect(page.getByText('请核对片尾的佣金等合作数字是否正确。',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'确认蓝图，开始制作'})).toBeDisabled()
  businessCheck=false
  await page.reload()
  const board=page.frameLocator('iframe[title="人审版蓝图"]')
  const group=board.getByRole('textbox',{name:'第 2 组意见'})
  const overall=page.getByLabel('整体意见',{exact:true})
  const confirm=page.getByRole('button',{name:'确认蓝图，开始制作'})
  await board.getByText('第 2 组意见').click()
  await group.fill('恢复第二组意见')
  await expect(page.getByRole('button',{name:'第 2 组',exact:true})).toBeVisible()
  const submit=page.getByRole('button',{name:'提交意见',exact:true})
  const button=await submit.boundingBox()
  expect.soft(button!.y+button!.height).toBeLessThanOrEqual(780)
  if(!await overall.isVisible())await page.getByText('整体意见',{exact:true,selector:'summary'}).click()
  await overall.fill('恢复整体意见')
  await page.reload()
  await expect(overall).toHaveValue('恢复整体意见')
  await expect(group).toHaveValue('恢复第二组意见')
  await expect(confirm).toBeDisabled()
  const other=await context.newPage()
  await other.goto(page.url())
  const otherGroup=other.frameLocator('iframe[title="人审版蓝图"]').getByRole('textbox',{name:'第 2 组意见'})
  await expect(otherGroup).toHaveValue('恢复第二组意见')
  await group.fill('另一窗口更新的意见')
  await expect(otherGroup).toHaveValue('另一窗口更新的意见')
  await other.close()
  await submit.click()
  await expect(page.getByRole('button',{name:'移动',exact:true})).toBeInViewport()
  await page.getByRole('button',{name:'留在原处',exact:true}).click()
  revision='board-two'
  await page.reload()
  await expect(overall).toHaveValue('')
  await expect(confirm).toBeEnabled()
})

test('preview feedback requires an explicit choice before final confirmation',async({page})=>{
  await stubIntake(page)
  const posts:Array<{action:string;text?:string}>=[]
  let status='awaiting_review'
  let pending=true
  let failAcceptance=true
  await page.route(production,async route=>{
    const url=new URL(route.request().url())
    if(url.searchParams.get('view')==='panel_video')return previewVideo(route)
    if(url.searchParams.get('view')==='panel_download')return route.fulfill({status:200,body:'fixture'})
    if(route.request().method()==='POST'){
      posts.push(route.request().postDataJSON())
      if(failAcceptance)return route.fulfill({status:409,json:{error:'fixture rejected'}})
      status='completed';pending=false
      return route.fulfill({json:{accepted:true}})
    }
    return route.fulfill({json:{task:{...base,taskId:'preview-task',status,stage:'self_check',canAcceptPreview:true,
      renderId:'reviewed-cut',previewReviewed:true,previewDuration:111.15,reviewGroups:groups,sequence:pending?1:2}}})
  })
  await page.goto('/')
  const opinion=page.getByRole('textbox',{name:'修改意见'})
  const approve=page.getByRole('button',{name:'确认并下载成片',exact:true})
  await opinion.fill('我打算修改这一版')
  await page.getByRole('radio',{name:'时间段',exact:true}).check()
  await page.getByLabel('开始（秒）').fill('40.93')
  await page.getByLabel('结束（秒）').fill('15')
  await expect(page.getByText('结束时间要晚于开始时间。')).toBeVisible()
  await expect(page.getByRole('button',{name:'提交修改'})).toBeDisabled()
  await checkFinalReview(page)
  await expect(approve).toBeDisabled()
  expect(posts).toHaveLength(0)
  await page.getByRole('button',{name:'保留草稿并确认成片'}).click()
  await expect(page.getByText('操作还没完成，请稍后再看。')).toBeVisible()
  expect(posts).toHaveLength(1)
  await expect(opinion).toHaveValue('我打算修改这一版')
  await page.reload()
  await expect(opinion).toHaveValue('我打算修改这一版')
  await page.getByRole('button',{name:'放弃草稿'}).click()
  await expect(opinion).toHaveValue('')
  expect(posts).toHaveLength(1)
  await page.reload()
  await expect(opinion).toHaveValue('')
  await opinion.fill('我打算修改这一版')
  await checkFinalReview(page)
  failAcceptance=false
  await page.getByRole('button',{name:'保留草稿并确认成片'}).click()
  await expect(page.getByText('我打算修改这一版',{exact:true})).toBeVisible()
  expect(posts).toHaveLength(2)
  expect(posts.every(post=>post.action==='accept'&&post.text===undefined)).toBe(true)
})

test('a late media update cannot undo a chapter jump during an immediate version switch',async({page})=>{
  await page.setViewportSize({width:320,height:640})
  await stubIntake(page)
  await page.route(production,route=>{
    const url=new URL(route.request().url())
    const audience=url.searchParams.get('audience')
    if(url.searchParams.get('view')==='panel_video')return previewVideo(route)
    return route.fulfill({json:audience?{task:{...base,taskId:audience,sourceTaskId:'parent',audience,stage:'self_check',blueprintConfirmed:true,
      status:audience==='existing_partner'?'awaiting_review':'blocked',renderId:audience==='existing_partner'?'preview-cut':undefined,
      previewChapters:[{id:'two',label:'第 2 组',seconds:.12}]}}
      :{task:null,outputOwner:{taskId:'parent',sequence:1},outputs:[{audience:'existing_partner'},{audience:'new_contact'}]}})
  })
  await page.goto('/')
  const video=page.locator('video')
  await expect.poll(()=>video.evaluate(media=>Number.isFinite((media as HTMLVideoElement).duration))).toBe(true)
  const player=await video.boundingBox()
  expect.soft(player!.y+player!.height).toBeLessThanOrEqual(640)
  await page.evaluate(()=>{
    const player=document.querySelector('video')!
    const time=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime')!
    Object.defineProperty(player,'currentTime',{get:()=>time.get!.call(player),set:value=>{
      // Make Chromium deliver the previous position before the new seek settles.
      player.dispatchEvent(new Event('timeupdate',{bubbles:true}))
      time.set!.call(player,value)
    }})
    document.querySelector<HTMLButtonElement>('.cm-preview-chapters button')!.click()
    document.querySelector<HTMLButtonElement>('button[role=tab][id$=new_contact]')!.click()
  })
  await expect(page.getByRole('tab',{name:/新建联达人版/})).toHaveAttribute('aria-selected','true')
  await page.getByRole('tab',{name:/已合作达人版/}).click()
  await expect.poll(()=>video.evaluate(media=>(media as HTMLVideoElement).currentTime)).toBeCloseTo(.12,2)
})

test('preview cues seek to the saved mark and step without covering the player',async({page})=>{
  await page.setViewportSize({width:360,height:780})
  await stubIntake(page)
  await page.route(production,route=>{
    const url=new URL(route.request().url())
    if(url.searchParams.get('view')==='panel_video')return previewVideo(route)
    return route.fulfill({json:{task:{...base,taskId:'cue-test',status:'awaiting_review',stage:'self_check',
      renderId:'cue-render',canAcceptPreview:true,previewDuration:.2,
      previewCues:{fps:25,overlays:[{id:'underline',text:'Type-C underline',seconds:.08}],
        groups:[{id:'one',label:'第 1 组',lines:[{id:'line',narration:'Tunjuk kepala kabel.',seconds:0,end:.12,picture:{replaySeconds:.08,stillSeconds:.04},cues:[{text:'Type-C',seconds:.08}]}]}]}}}})
  })
  await page.goto('/')
  const video=page.locator('video')
  const time=()=>video.evaluate(media=>(media as HTMLVideoElement).currentTime)
  await page.getByText('逐句核对',{exact:true}).click()
  await expect(page.getByText('配音 0.12 秒 · 原片回放 0.08 秒 · 原片定格 0.04 秒')).toBeVisible()
  const next=page.getByRole('button',{name:'下一帧'})
  await expect(next).toBeEnabled()
  await page.getByRole('button',{name:'Type-C',exact:true}).click()
  await expect.poll(time).toBeCloseTo(.08,2)
  await next.click()
  await expect.poll(time).toBeCloseTo(.14,2)
  await page.getByRole('button',{name:'上一帧'}).click()
  await expect.poll(time).toBeCloseTo(.10,2)
  const clip=await video.boundingBox()
  const button=await next.boundingBox()
  expect(button!.y).toBeGreaterThan(clip!.y+clip!.height)
  expect(button!.x+button!.width).toBeLessThanOrEqual(360)
})

test('原字采用只提交本句，重开试听读现行稿，认可后冻结本组',async({page})=>{
  await stubIntake(page)
  const before='Biar dia tunjuk dulu.'
  const exact='Biarkan dia sebut, “inilah yang saya pakai.”'
  let text=before, locked=false, needsReview=false, sequence=1
  let revision='r1'
  let audioQuery:URLSearchParams|undefined
  // 1 s of silent PCM. Browser metadata, rather than a token estimate, drives the comparison.
  const wav=Buffer.alloc(44+16000)
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
  wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34)
  wav.write('data',36);wav.writeUInt32LE(16000,40)
  const posts:Array<Record<string,unknown>>=[]
  await page.route(production,async route=>{
    const request=route.request(), query=new URL(request.url()).searchParams
    const headers={'X-ClipMentor-Board-Identity':revision}
    if(query.get('view')==='panel_board')return route.fulfill({contentType:'text/html',headers,body:`
      <meta charset="UTF-8"><main>${groupOpinionField('two',1,true)}</main><dialog id="zoom"></dialog>${embeddedOpinionsScript}`})
    if(query.get('view')==='panel_line_audio'){
      audioQuery=query
      return route.fulfill({contentType:'audio/wav',headers:{...headers,'X-ClipMentor-Window-Seconds':'0.60'},body:wav})
    }
    if(request.method()==='POST'){
      const data=request.postDataJSON()
      posts.push(data)
      expect(data.action).toBe('edit_blueprint_group')
      expect(data.unitId).toBe('two')
      expect(data.sequence).toBe(sequence)
      expect(data.boardIdentity).toBe(revision)
      switch(data.operation){
        case 'replace':
          expect(data.lineId).toBe('line-2')
          expect(data.text).toBe(exact)
          text=data.text
          needsReview=true
          revision='r2'
          break
        case 'review': needsReview=false;break
        case 'lock':locked=true;break
        case 'unlock':locked=false;break
        default:throw Error('unexpected operation')
      }
      sequence++
      return route.fulfill({json:{accepted:true}})
    }
    return route.fulfill({json:{task:{...base,taskId:'actual-board',status:'awaiting_blueprint',stage:'copy_review',sequence,
      blueprintRevision:revision,boardIdentity:revision,reviewGroups:groups,editorGroups:[{id:'two',locked,canLock:!needsReview,canUndo:needsReview,canReview:needsReview,needsReview,needsReviewLineId:needsReview?'line-2':undefined,
        lines:[{id:'line-1',text:'Tengok dulu.'},{id:'line-2',text}]}],canConfirmBlueprint:!needsReview}}})
  })
  await page.goto('/')
  const frame=page.frameLocator('iframe[title="人审版蓝图"]')
  await frame.getByRole('button',{name:'编辑本组'}).click()
  let dialog=page.getByRole('dialog')
  await dialog.getByRole('button',{name:'直接改第 2 句'}).click()
  await dialog.getByRole('textbox').fill(exact)
  await expect(dialog.getByRole('button',{name:'认可并锁定本组'})).toBeDisabled()
  await dialog.getByRole('button',{name:'原字采用'}).click()
  await expect(dialog.getByText(exact,{exact:true})).toBeVisible()
  await page.reload()
  await frame.getByRole('button',{name:'编辑本组'}).click()
  dialog=page.getByRole('dialog')
  await expect(dialog.getByText('Tengok dulu.',{exact:true})).toBeVisible()
  await expect(dialog.getByText(exact,{exact:true})).toBeVisible()
  await expect(dialog.getByRole('button',{name:'直接改第 1 句'})).toBeDisabled()
  await dialog.getByRole('button',{name:'试听已保存原句'}).nth(1).click()
  await expect.poll(()=>[audioQuery?.get('boardIdentity'),audioQuery?.get('revision'),audioQuery?.get('lineId')]).toEqual(['r2','r2','line-2'])
  expect(audioQuery?.toString()).not.toContain('Biarkan')
  await expect(dialog.getByRole('status').filter({hasText:'本次试读'})).toHaveText('本次试读 1.00 秒。')
  await expect(dialog.getByRole('button',{name:'提画面调整意见'})).toHaveCount(0)
  await expect(dialog.getByRole('button',{name:'撤销本次改句'})).toBeEnabled()
  await expect(dialog.getByText(/系统只检查文字与画面时长/)).toBeVisible()
  await dialog.getByRole('button',{name:'检查本组口播与画面'}).click()
  await dialog.getByRole('button',{name:'认可并锁定本组'}).click()
  await expect(dialog.getByRole('button',{name:'直接改第 2 句'})).toHaveCount(0)
  await dialog.getByRole('button',{name:'关闭'}).click()
  await frame.locator('summary').filter({hasText:'第 2 组意见'}).click()
  await expect(frame.getByRole('textbox',{name:'第 2 组意见'})).toBeDisabled()
  await frame.getByRole('button',{name:'已锁定 · 查看本组'}).click()
  await dialog.getByRole('button',{name:'解除本组锁定'}).click()
  await expect(dialog.getByRole('button',{name:'直接改第 2 句'})).toBeEnabled()
  expect(posts.map(post=>post.operation)).toEqual(['replace','review','lock','unlock'])
})

async function openGroupBoard(page:Page,locked:boolean,blockedReason?:'duration') {
  await stubIntake(page)
  await page.route(production,route=>{
    if(new URL(route.request().url()).searchParams.get('view')==='panel_board')return route.fulfill({
      contentType:'text/html',headers:{'X-ClipMentor-Board-Identity':'r1'},body:`<main>${groupOpinionField('two',1,true)}</main>${embeddedOpinionsScript}`})
    return route.fulfill({json:{task:{...base,taskId:'board-task',status:'awaiting_blueprint',stage:'copy_review',
      blueprintRevision:'r1',boardIdentity:'r1',canConfirmBlueprint:false,dualBlueprint:true,reviewGroups:groups,
      blueprintMessage:blockedReason?'请先核清蓝图中待修正的组。':undefined,
      editUsage:{turns:2,usageEvents:4,toolCalls:5,toolFailures:1,inputTokens:500,outputTokens:100},
      editorGroups:[{id:'two',locked,canLock:false,canReview:false,needsReview:false,blockedReason,
        lines:[{id:'line-2',text:'Tengok dulu.'}]}]}}})
  })
  await page.goto('/')
  return page.getByRole('dialog',{name:/第 2 组/})
}

test('blocked groups open the right editor without showing internal diagnostics',async({page})=>{
  const editor=await openGroupBoard(page,false,'duration')
  await page.getByRole('button',{name:/第 2 组.*口播偏长/}).click()
  await expect(editor.getByText(/请缩短口播/)).toBeVisible()
  await expect(editor.getByRole('button',{name:'提画面调整意见'})).toBeEnabled()
  await expect(editor.getByRole('button',{name:'直接改第 1 句'})).toBeEnabled()
  await expect(page.getByRole('button',{name:'确认蓝图，开始制作'})).toBeDisabled()
  await expect(page.getByText(/剪辑调度|模型用量事件|tokens/)).toHaveCount(0)
})

test('locked groups show the duration issue and require unlocking before edits',async({page})=>{
  const editor=await openGroupBoard(page,true,'duration')
  await page.getByRole('button',{name:/第 2 组.*口播偏长.*去处理/}).click()
  await expect(editor.getByRole('status')).toContainText('画面结束时口播还没说完，请缩短口播。')
  await expect(editor.getByRole('status')).toContainText('请先解除本组锁定再修改。')
  await expect(editor.getByRole('button',{name:'解除本组锁定'})).toBeEnabled()
  await expect(editor.getByRole('button',{name:'提画面调整意见'})).toHaveCount(0)
  await expect(editor.getByRole('button',{name:'直接改第 1 句'})).toHaveCount(0)
})

test('pending timing checks do not ask users to review the narration',async({page})=>{
  const editor=await openGroupBoard(page,false)
  await page.frameLocator('iframe[title="人审版蓝图"]').getByRole('button',{name:'编辑本组'}).click()
  await expect(editor).toBeVisible()
  await expect(editor.getByText('请对照画面核对本组讲解。')).toHaveCount(0)
})
