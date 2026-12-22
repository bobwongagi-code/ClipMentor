import { useRef, useState } from 'react'
import { Settings2, X } from 'lucide-react'

const states = {
  empty: '未配置 Astra 密钥',
  saved: '已加密保存至本机钥匙串',
  managed: '由服务端管理。请在服务端更新密钥和网关。',
  incomplete: '服务端配置不完整。请在服务端检查密钥和网关地址。',
  unsupported: '本机没有 macOS 钥匙串。请由服务端配置独立密钥。',
}
type State = keyof typeof states

export default function AstraSettings() {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<State>()
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState('')
  const editable = state === 'empty' || state === 'saved'

  function clear() {
    if (input.current) input.current.value = ''
    setRemoving(false)
  }

  async function settings(change?: {apiKey:string} | {remove:true}) {
    setBusy(true)
    setError('')
    clear()
    try {
      const response = await fetch('/api/clipmentor/astra-settings', {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000),
        ...(change && {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(change)}),
      })
      const result = await response.json()
      if (response.status === 400) {
        setError('密钥格式有误，请检查后重新输入。')
        return
      }
      if (!response.ok || !Object.keys(states).includes(result.state)) throw Error()
      setState(result.state)
    } catch {
      setState(undefined)
      setError('无法确认保存状态。请检查本机服务和钥匙串，再重新读取。')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <button className="cm-button secondary" disabled={busy} onClick={() => {
      dialog.current?.showModal()
      setState(undefined)
      void settings()
    }}><Settings2 size={16}/>模型设置</button>
    <dialog ref={dialog} onClose={clear} aria-labelledby="cm-astra-title" className="cm-astra-settings">
      <header><h2 id="cm-astra-title">模型设置</h2>
        <button aria-label="关闭" onClick={() => dialog.current?.close()}><X size={20}/></button></header>
      <p>原片观察只用 Gemini。未配置 Astra 时，全流程使用 Gemini。配置后，文案精修默认使用 Astra，超时或遇到可切换的故障时会尝试 Gemini。初稿和终审默认使用 Gemini，遇到可切换的故障时会尝试 Astra。</p>
      <section>
        <strong>Astra 模型 · gpt-6.3-astra</strong>
        <p role="status">{busy ? '处理中…' : state && states[state]}</p>
        {editable && <>
          <p>网关固定为 rootifyaiapi.rootifyglobal.com。请使用 ClipMentor 独立密钥，仅对当前配置生效。</p>
          {removing ? <>
            <strong>移除后，新蓝图将全部使用 Gemini，不再调用 Astra。</strong>
            <footer>
              <button className="cm-button secondary" onClick={clear}>取消</button>
              <button className="cm-button" onClick={() => void settings({remove:true})}>确认移除</button>
            </footer>
          </> : <form autoComplete="off" onSubmit={event => {
            event.preventDefault()
            if (!busy) void settings({apiKey:input.current!.value.trim()})
          }}>
            <label>{state === 'saved' ? '新 API Key' : 'API Key'}
              <input ref={input} type="password" autoComplete="off" required disabled={busy} spellCheck={false}/>
            </label>
            <footer>
              {state === 'saved' && <button type="button" className="cm-button secondary" disabled={busy}
                onClick={() => setRemoving(true)}>移除密钥</button>}
              <button className="cm-button" disabled={busy}>{state === 'saved' ? '替换密钥' : '加密保存'}</button>
            </footer>
          </form>}
        </>}
        {error && <p role="alert">{error}</p>}
        {!state && !busy && <button className="cm-button secondary" onClick={() => void settings()}>重新读取</button>}
      </section>
    </dialog>
  </>
}
