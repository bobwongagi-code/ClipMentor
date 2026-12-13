import {useEffect,useMemo,useState} from 'react';
import {readBlueprint} from '../../clipmentor/blueprint-lint';
import {useT} from '../../i18n/locale';
import {isArtwork,narrationText,priorArtwork,resolvePhraseSwitches,switchKey,switchOf,type PhraseSwitch} from '../../editor/phraseSwitch';
import type {MediaAsset,ProjectDoc,TimelineItem,TimelineState} from '../../editor/types';
import type {MinimaxSubtitleBinding,SpeechWordClock} from '../../../shared/voice-word-timing';
import {wordTimes} from '../../../shared/voice-word-parser';

async function legacyClock(asset:MediaAsset,text:string):Promise<SpeechWordClock|undefined>{
  const meta=asset.props?.minimaxSubtitleBinding as MinimaxSubtitleBinding|undefined;
  if(asset.props?.speechWordClock||meta?.audioSha256!==asset.sourceContentHash||!meta||
    !/^\/media\/uploads\/[a-zA-Z0-9_.-]+$/.test(meta.subtitlePath))return;
  const hash=async(bytes:BufferSource)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(await hash(new TextEncoder().encode(text))!==meta.textSha256)return;
  const response=await fetch(meta.subtitlePath);
  if(!response.ok)return;
  const bytes=await response.arrayBuffer();
  if(await hash(bytes)!==meta.subtitleSha256)return;
  return {text,audioSha256:meta.audioSha256,durationSeconds:meta.durationSeconds,
    starts:wordTimes(JSON.parse(new TextDecoder().decode(bytes)),text,meta.durationSeconds,1000).map(w=>w.start_seconds)};
}

export function PhraseSwitchControl({item,state,project,save}:{item:TimelineItem;state:TimelineState;project?:ProjectDoc;save:(key:string,value:unknown)=>void}){
  const t=useT();
  const binding=switchOf(item);
  const prev=priorArtwork(state,item);
  const assets=project?.assets??state.assets??[];
  const choices=state.items.filter(i=>i.kind==='audio'&&i.startFrame<item.startFrame+item.durationInFrames&&
    i.startFrame+i.durationInFrames>(prev[0]?.startFrame??item.startFrame)&&narrationText(assets.find(a=>a.id===i.sourceAssetId)));
  const [chosen,setChosen]=useState('');
  const [selection,setSelection]=useState('');
  const [loaded,setLoaded]=useState<{asset:MediaAsset;clock?:SpeechWordClock}>();
  const voice=choices.find(v=>v.id===(chosen||binding?.voiceId))??choices[0];
  const asset=assets.find(a=>a.id===voice?.sourceAssetId);
  const text=narrationText(asset);
  useEffect(()=>{
    if(!text||!asset||!isArtwork(item)||prev.length!==1||asset.props?.speechWordClock||!asset.props?.minimaxSubtitleBinding)return;
    let current=true;
    legacyClock(asset,text).catch(()=>undefined).then(clock=>{if(current)setLoaded({asset,clock});});
    return ()=>{current=false;};
  },[text,asset,item,prev.length]);
  const busy=!!asset?.props?.minimaxSubtitleBinding&&!asset.props?.speechWordClock&&loaded?.asset!==asset;
  const pending=useMemo(()=>binding?resolvePhraseSwitches(state,project).pending.get(item.id):undefined,[binding,item.id,state,project]);
  if(!isArtwork(item)||!binding&&(prev.length!==1||!choices.length))return null;
  function apply(){
    if(!voice||!asset||!text||!selection||prev.length!==1)return;
    const line=project?.clipMentorAnalysis?readBlueprint(project).lines.filter(l=>l.text===text):[];
    const fallback=loaded?.asset===asset?loaded.clock:undefined;
    const next:PhraseSwitch={beforeId:prev[0].id,voiceId:voice.id,phrase:selection,
      ...(line.length===1?{lineId:line[0].id}:binding?.lineId?{lineId:binding.lineId}:{}),...(fallback?{savedClock:fallback}:{})};
    save(switchKey,next);
    setSelection('');
  }
  return <details open={!!pending||undefined}><summary>{t('跟随口播切换标注')}</summary>
    {pending&&<p role="status">{pending}</p>}
    {binding&&<p lang="ms">{binding.phrase}</p>}
    {choices.length>1&&<select aria-label={t('对应口播')} value={voice?.id??''} onChange={e=>{setChosen(e.target.value);setSelection('');}}>
      {choices.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select>}
    {text&&<textarea key={text} aria-label={t('选中触发短语')} readOnly lang="ms" value={text} onSelect={e=>{
      const el=e.currentTarget;setSelection(text.slice(el.selectionStart,el.selectionEnd).trim());
    }}/>}
    <button type="button" disabled={!selection||!text?.includes(selection)||busy||prev.length!==1} onClick={apply}>{t('绑定选中短语')}</button>
    {binding&&<button type="button" disabled={busy} onClick={()=>save(switchKey,null)}>{t('恢复手动切换')}</button>}

  </details>;
}
