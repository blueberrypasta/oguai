import { useRef, useState } from 'react'
import { Camera, Mic, Square, X } from 'lucide-react'
import { compressedPhoto, signInMessage } from './lib/client'
import { mergeTranscript, useVoiceInput, voiceUnsupported } from './lib/stt'
import type { Speech } from './lib/tts'

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function VoiceControls({voice, speech, compact = false, disabled = false, onStart}: {
  voice: ReturnType<typeof useVoiceInput>; speech: Speech; compact?: boolean; disabled?: boolean; onStart?: () => void
}) {
  const {state, elapsedSec, interimText, supported, error} = voice
  const recording = state === 'recording'
  const label = recording ? compact ? '완료' : `듣는 중 · 눌러서 완료 (${clock(elapsedSec)})`
    : state === 'transcribing' ? '음성 변환 중…' : '말로 입력'
  const Icon = recording ? Square : Mic
  return <>
    <div className="voice-controls">
      <button type="button" className="voice-toggle" data-recording={recording} disabled={disabled || !supported || state === 'transcribing'}
        onClick={() => {
          if (recording) voice.stop()
          else {
            speech.stop()
            onStart?.()
            void voice.start()
          }
        }}><Icon size={18} aria-hidden="true"/>{label}</button>
      {state !== 'idle' && <button type="button" className="secondary" onClick={voice.cancel}>취소</button>}
    </div>
    {interimText && <p className="voice-hint" role="status">{interimText}</p>}
    {!supported && <p className="voice-hint">{voiceUnsupported}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </>
}

export function PhotoPicker({photo,setPhoto,disabled,busy,setBusy}: {
  photo?: string; setPhoto: (photo?: string) => void; disabled?: boolean
  busy:boolean; setBusy:(busy:boolean)=>void
}) {
  const input=useRef<HTMLInputElement>(null)
  const [error,setError]=useState('')
  return <div className="photo-picker">
    <input ref={input} type="file" accept="image/*" hidden disabled={disabled||busy} onChange={async event=>{
      const file=event.currentTarget.files?.[0]
      event.currentTarget.value=''
      if (!file) return
      setBusy(true)
      setError('')
      try { setPhoto(await compressedPhoto(file)) }
      catch { setError('사진을 읽을 수 없어요.') }
      finally { setBusy(false) }
    }}/>
    <button type="button" className="secondary photo-add" disabled={disabled||busy} onClick={()=>input.current?.click()}>
      <Camera size={18} aria-hidden="true"/>{busy?'사진 처리 중…':'사진 추가'}
    </button>
    {photo&&<div className="photo-preview">
      <img src={photo} alt="첨부 사진 미리보기"/>
      <button type="button" className="icon" aria-label="첨부 사진 삭제" disabled={disabled||busy} onClick={()=>{setPhoto();setError('')}}>
        <X size={16} aria-hidden="true"/>
      </button>
    </div>}
    {error&&<p role="alert" className="error">{error}</p>}
  </div>
}

export function HomeVoice({signedIn, speech, openSettings, send, save}: {
  signedIn: boolean; speech: Speech; openSettings: () => void; send: (text: string, photo?: string) => void; save: (text: string, photo?: string) => void
}) {
  const [draft, setDraft] = useState('')
  const [photo,setPhoto]=useState<string>()
  const [photoBusy,setPhotoBusy]=useState(false)
  const [notice, setNotice] = useState<'login' | 'saved' | ''>('')
  const voice = useVoiceInput({signedIn, onTranscript: text => setDraft(current => mergeTranscript(current, text))})
  const text = draft.trim()
  const disabled = (!text&&!photo) || photoBusy || voice.state !== 'idle'
  const status = voice.state === 'recording' ? `녹음 중 ${clock(voice.elapsedSec)}`
    : voice.state === 'transcribing' ? '텍스트 변환 중…' : '말로 입력'

  return <section className="voice-card" aria-labelledby="home-voice-title">
    <header className="voice-head">
      <h2 id="home-voice-title"><Mic size={17} aria-hidden="true"/>지금 상황 바로 입력</h2>
      <span className="voice-pill">{status}</span>
    </header>
    <VoiceControls voice={voice} speech={speech} onStart={() => setNotice('')}/>
    <PhotoPicker photo={photo} setPhoto={value=>{setPhoto(value);setNotice('')}} busy={photoBusy} setBusy={setPhotoBusy}/>
    <textarea rows={2} maxLength={2000} value={draft} aria-label="지금 상황"
      placeholder="지금 아기 상태나 수유·기저귀 내용을 말하거나 적어 보세요"
      onChange={event => {setDraft(event.target.value); setNotice('')}}/>
    {notice === 'login' && <div className="voice-login">
      <p className="error" role="alert">{signInMessage}</p>
      <button type="button" className="secondary" onClick={openSettings}>설정 열기</button>
    </div>}
    {notice === 'saved' && <p className="voice-hint" role="status">일기에 저장했어요.</p>}
    <div className="voice-actions">
      <button type="button" className="primary" disabled={disabled} onClick={() => {
        if (!signedIn) return setNotice('login')
        speech.unlock()
        setDraft('')
        send(text,photo)
        setPhoto(undefined)
      }}>AI에게 보내기</button>
      <button type="button" className="secondary" disabled={disabled} onClick={() => {
        save(text,photo)
        setPhoto(undefined)
        setDraft('')
        voice.clearError()
        setNotice('saved')
      }}>일기로 저장</button>
    </div>
  </section>
}
