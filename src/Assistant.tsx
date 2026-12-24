import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ask, localGet, localSet, signInMessage } from './lib/client'
import { parseGeminiActions, photoPrompt, type GeminiAction, type Turn } from './lib/gemini'
import type { Speech } from './lib/tts'
import { mergeTranscript, useVoiceInput } from './lib/stt'
import { PhotoPicker, VoiceControls } from './VoiceInput'

export function Listen({speech, id, text, signedIn, label = '듣기'}: {speech: Speech; id: string; text: string; signedIn: boolean; label?: string}) {
  const active = speech.status.id === id && !speech.status.error
  return <div className="listen">
    <button className="secondary" type="button" onClick={() => active ? speech.stop() : void speech.play(id, text, signedIn)}>
      {active ? '멈춤' : label}
    </button>
    {active && speech.status.loading && <span role="status">음성 생성 중…</span>}
    {speech.status.id === id && speech.status.error && <small role="alert" className="error">{speech.status.error}</small>}
  </div>
}

type Answer = {id: string; question: string; text: string; saved: number; photo?:string}
export type AssistantPrefill = {id: string; text: string; photo?: string; autoSend?: boolean}

type Props = {
  signedIn: boolean; context: string; speech: Speech; openSettings: () => void
  saveActions: (actions: GeminiAction[],photo?:string,fallbackText?:string) => {count: number; undo: () => void}
  active: boolean; prefill: AssistantPrefill | null
}

export function Assistant({signedIn, context, speech, openSettings, saveActions, active, prefill}: Props) {
  const [question, setQuestion] = useState('')
  const [photo,setPhoto]=useState<string>()
  const [photoBusy,setPhotoBusy]=useState(false)
  const lastPrefillId = useRef<string | null>(null)
  const voice = useVoiceInput({signedIn, onTranscript: text => setQuestion(current => mergeTranscript(current, text))})
  const cancelVoice = voice.cancel
  useEffect(() => { if (!active) cancelVoice() }, [active, cancelVoice])
  const [answers, setAnswers] = useState<Answer[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [autoRead, setAutoRead] = useState(() => localGet('agigyeol:auto-read') === 'yes')
  const autoReadRef = useRef(autoRead)
  const pending = useRef<AbortController | null>(null)
  const saved = useRef(new Map<string, () => void>())
  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => {
    if (!active) {
      pending.current?.abort()
      pending.current = null
      setBusy(false)
    }
  }, [active])
  useEffect(() => {
    if (!active || !prefill || prefill.id === lastPrefillId.current) return
    lastPrefillId.current = prefill.id
    setQuestion(prefill.text)
    setPhoto(prefill.photo)
    if (prefill.autoSend) void send(prefill.text,prefill.photo)
  })

  function toggleAuto(value: boolean) {
    autoReadRef.current = value
    setAutoRead(value)
    try { localSet('agigyeol:auto-read', value ? 'yes' : '') } catch { /* Session preference remains usable. */ }
    if (value) speech.unlock()
  }

  function cancel() {
    pending.current?.abort()
    pending.current = null
    setBusy(false)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (voice.state !== 'idle'||photoBusy) return
    if (autoReadRef.current) speech.unlock()
    void send(question,photo)
  }

  async function send(text: string, attachedPhoto?:string) {
    const message = text.trim()||(attachedPhoto?photoPrompt:'')
    if (pending.current || !signedIn || !message) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(35000)])
    pending.current = controller
    setBusy(true)
    setError('')
    const history = answers.slice(-10).flatMap(({question, text}): Turn[] => [
      {role: 'user', text: question}, {role: 'model', text: text.slice(0, 4000)},
    ])
    try {
      const reply = await ask({message, history, babyContext: context, image:attachedPhoto}, signal)
      signal.throwIfAborted()
      const {text, actions} = parseGeminiActions(reply)
      if (!text && !actions.length) throw new Error('AI 응답이 비어 있어요. 다시 시도해 주세요.')
      const id = crypto.randomUUID()
      const commit = saveActions(actions,attachedPhoto,text)
      if (commit.count) saved.current.set(id, commit.undo)
      setAnswers(previous => [...previous, {id, question: message, text, saved: commit.count, photo:attachedPhoto}])
      setQuestion('')
      setPhoto(undefined)
      if (autoReadRef.current && text) void speech.play(id, text, true, false)
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof Error && error.name === 'Error' ? error.message : 'AI 응답을 받지 못했어요. 다시 시도해 주세요.')
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null
        setBusy(false)
      }
    }
  }

  return <section className="stack" hidden={!active}>
    <header className="page-head"><h1>AI</h1>
      <label className="read-toggle"><input type="checkbox" checked={autoRead} onChange={event => toggleAuto(event.target.checked)}/> 답변 자동 읽기</label>
    </header>
    {!signedIn ? <div className="list-card"><p>{signInMessage}</p><button className="secondary" onClick={openSettings}>설정 열기</button></div> : <>
      {answers.map(answer => <article className="list-card ai-answer" key={answer.id}>
        <h3>{answer.question}</h3>
        {answer.photo&&<img className="ai-photo" src={answer.photo} alt="보낸 사진"/>}
        {answer.text && <><p>{answer.text}</p><Listen speech={speech} id={answer.id} text={answer.text} signedIn={signedIn}/></>}
        {answer.saved > 0 && <div className="button-row">
          <span role="status">기록 {answer.saved}건을 반영했어요.</span>
          <button className="secondary" onClick={() => {
            saved.current.get(answer.id)?.()
            saved.current.delete(answer.id)
            setAnswers(previous => previous.map(item => item.id === answer.id ? {...item, saved: 0} : item))
          }}>기록 취소</button>
        </div>}
      </article>)}
      <form className="list-card ai-form" onSubmit={submit}>
        <label>질문 또는 기록<textarea maxLength={2000} rows={3} value={question} disabled={busy} onChange={event => setQuestion(event.target.value)} placeholder="예: 방금 분유 90mL 먹었어"/></label>
        <VoiceControls voice={voice} speech={speech} compact disabled={busy}/>
        <PhotoPicker photo={photo} setPhoto={setPhoto} busy={photoBusy} setBusy={setPhotoBusy} disabled={busy}/>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="button-row">
          <button className="primary" disabled={busy || photoBusy || voice.state !== 'idle' || (!question.trim()&&!photo)}>{busy ? '답변 기다리는 중…' : '보내기'}</button>
          {busy && <button className="secondary" type="button" onClick={cancel}>요청 취소</button>}
        </div>
      </form>
    </>}
  </section>
}
