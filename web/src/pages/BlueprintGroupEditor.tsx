import {useEffect, useId, useRef, useState} from 'react'

export type EditorGroup = {
  id:string
  locked:boolean
  canLock:boolean
  canReview:boolean
  needsReview:boolean
  needsReviewLineId?:string
  lines:{id:string;text:string}[]
}
export type GroupEdit =
  | {operation:'replace';unitId:string;lineId:string;text:string}
  | {operation:'lock'|'unlock'|'review';unitId:string}

export type LineAudition = {blob:Blob;windowSeconds?:number}
function SavedLineAudio({load,canAdjust,onEditLine,onPictureOpinion}:{
  load:(signal:AbortSignal)=>Promise<LineAudition>;canAdjust:boolean;onEditLine:()=>void;onPictureOpinion:()=>void
}) {
  const current=useRef<AbortController>()
  const [audio,setAudio]=useState<{url:string;windowSeconds?:number}>()
  const [measured,setMeasured]=useState<number>()
  const url=audio?.url
  const [busy,setBusy]=useState(false)
  const [failed,setFailed]=useState(false)
  useEffect(()=>()=>{current.current?.abort()},[])
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url])
  async function listen(){
    if(current.current)return
    const controller=new AbortController()
    current.current=controller
    setBusy(true)
    setFailed(false)
    try{
      const saved=await load(controller.signal)
      if(!controller.signal.aborted)setAudio({url:URL.createObjectURL(saved.blob),windowSeconds:saved.windowSeconds})
    }catch{if(!controller.signal.aborted)setFailed(true)}
    finally{
      current.current=undefined
      if(!controller.signal.aborted)setBusy(false)
    }
  }
  const excess=audio?.windowSeconds!==undefined&&measured!==undefined?measured-audio.windowSeconds:undefined
  return <div className="cm-line-audio">
    {url?<audio aria-label="本句试听" controls autoPlay src={url} onLoadedMetadata={event=>{
      const seconds=event.currentTarget.duration
      if(Number.isFinite(seconds)&&seconds>0)setMeasured(seconds)
    }} onError={()=>{setAudio(undefined);setMeasured(undefined);setFailed(true)}}/>
      :<button type="button" className="cm-button secondary" disabled={busy} onClick={listen}>{busy?'正在准备试听…':'试听已保存原句'}</button>}
    {measured!==undefined&&audio&&<p role="status">本次试读 {measured.toFixed(2)} 秒{excess!==undefined&&
      <>，画面 {audio.windowSeconds!.toFixed(2)} 秒{excess>0.005?`，长出 ${excess.toFixed(2)} 秒`:excess>0?'，两者约等长':'，可放进这段画面'}</>}。</p>}
    {excess!==undefined&&excess>0.005&&canAdjust&&<div>
      <button type="button" className="cm-button secondary" onClick={onEditLine}>调整这句口播</button>
      <button type="button" className="cm-button secondary" onClick={onPictureOpinion}>提画面调整意见</button></div>}
    {failed&&<span role="status">这句暂时无法试听，请稍后再试。</span>}
  </div>
}

export function BlueprintGroupEditor({group,label,pending,canLock,otherGroupPending,hasFeedback,onEdit,onClose,onDirtyChange,loadAudio,onPictureOpinion,error}:{
  group:EditorGroup;label:string;pending:boolean;canLock:boolean;otherGroupPending:boolean;hasFeedback:boolean;error:string
  onEdit:(edit:GroupEdit)=>void;onClose:()=>void;onDirtyChange:(dirty:boolean)=>void
  loadAudio:(lineId:string,signal:AbortSignal)=>Promise<LineAudition>;onPictureOpinion:()=>void
}){
  const panel=useRef<HTMLElement>(null)
  const heading=useId()
  const [editing,setEditing]=useState<{id:string;text:string}>()
  useEffect(()=>{panel.current?.focus({preventScroll:true})},[])
  const locked=group.locked
  const canReplace=(id:string)=>!locked&&!otherGroupPending&&(!group.needsReview||group.needsReviewLineId===id)
  const selected=group.lines.find(line=>line.id===editing?.id)
  const changed=!!editing&&editing.text!==selected?.text
  const invalidSpacing=!!editing&&editing.text!==editing.text.trim()
  useEffect(()=>{onDirtyChange(changed);return ()=>onDirtyChange(false)},[changed,onDirtyChange])
  return <aside ref={panel} role="dialog" aria-modal="false" tabIndex={-1} className="cm-group-editor" aria-labelledby={heading}
    onKeyDown={event=>{if(event.key==='Escape'&&!pending&&!changed)onClose()}}>
    <header><h2 id={heading}>{label} · 口播</h2><button type="button" className="cm-button secondary" disabled={pending||changed} onClick={onClose}>关闭</button></header>
    {group.lines.map((line,index)=><section key={line.id}>
      <h3>第 {index+1} 句</h3>
      {!locked&&editing?.id===line.id?<><textarea className="cm-line-replacement" aria-label="替换后的马来语原句" lang="ms" maxLength={4000}
        value={editing.text} disabled={pending} onChange={event=>setEditing({id:line.id,text:event.target.value})}/>
        <button type="button" className="cm-button" disabled={pending||!canReplace(line.id)||!changed||!editing.text.trim()||invalidSpacing||hasFeedback}
          onClick={()=>onEdit({operation:'replace',unitId:group.id,lineId:line.id,text:editing.text})}>原字采用</button>
        <button type="button" className="cm-button secondary" disabled={pending} onClick={()=>setEditing(undefined)}>取消改句</button>
        {invalidSpacing&&<p role="status">请去掉原句首尾的空白。</p>}</>
        :<><p lang="ms">{line.text}</p>
          {!locked&&<button type="button" className="cm-button secondary" disabled={!canReplace(line.id)||pending||changed||hasFeedback}
            onClick={()=>setEditing({id:line.id,text:line.text})}>直接改第 {index+1} 句</button>}</>}
      <SavedLineAudio key={line.text} load={signal=>loadAudio(line.id,signal)}
        canAdjust={canReplace(line.id)&&!pending&&!changed&&!hasFeedback}
        onEditLine={()=>setEditing({id:line.id,text:line.text})} onPictureOpinion={onPictureOpinion}/>
    </section>)}
    {error&&<p role="alert">{error}</p>}
    {hasFeedback&&<p role="status">已填写修改意见，请先提交或清空，再直接改句或锁定。</p>}
    {otherGroupPending&&!locked&&<p role="status">上一处改句仍待复核。完成后可继续改这组。</p>}
    {group.needsReview&&<p role="status">请核对改过的口播与本组画面。</p>}
    {group.needsReview&&!group.canReview&&<p role="status">这组暂时不能送审，改过的原句仍可查看和试听。</p>}
    <footer>{group.needsReview&&!locked&&<button type="button" className="cm-button secondary" disabled={pending||changed||hasFeedback||!group.canReview}
      onClick={()=>onEdit({operation:'review',unitId:group.id})}>只复核本组</button>}<button type="button" className="cm-button" disabled={pending||changed||(!locked&&(!canLock||hasFeedback))}
      onClick={()=>onEdit({operation:locked?'unlock':'lock',unitId:group.id})}>{locked?'解除本组锁定':'认可并锁定本组'}</button></footer>
  </aside>
}
