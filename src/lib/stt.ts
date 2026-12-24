import { useCallback, useEffect, useRef, useState } from 'react'
import { signInMessage } from './client'
import { maxAudioBytes, normalizeSttMime } from './stt-format'

export { normalizeSttMime }

export function pickAudioMime(isTypeSupported = globalThis.MediaRecorder?.isTypeSupported?.bind(globalThis.MediaRecorder)) {
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac'].find(type => isTypeSupported?.(type)) ?? ''
}

export function mergeTranscript(current: string, addition: string) {
  const text = addition.trim()
  return text ? [current.trimEnd(), text].filter(Boolean).join(' ').slice(0, 2000) : current
}

type Recognition = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: {resultIndex: number; results: ArrayLike<{isFinal: boolean; 0: {transcript: string}}>}) => void) | null
  onerror: ((event: {error: string}) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

const browser = globalThis as typeof globalThis & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

const noSpeech = '음성이 들리지 않았어요. 다시 말해 주세요.'
export const voiceUnsupported = '이 브라우저에서는 음성 입력을 지원하지 않아요. 직접 입력해 주세요.'
const networkError = '음성 변환에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'
const tooLong = '음성이 너무 길어요. 1분 이내로 짧게 말해 주세요.'

function micError(name: string) {
  if (name === 'NotAllowedError' || name === 'not-allowed' || name === 'service-not-allowed') return '마이크 권한을 허용해 주세요.'
  if (name === 'NotFoundError' || name === 'audio-capture') return '마이크를 찾을 수 없어요.'
  if (name === 'no-speech') return noSpeech
  if (name === 'network') return networkError
  return '마이크를 시작하지 못했어요. 다시 시도해 주세요.'
}

function readBase64(blob: Blob, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted()
    const reader = new FileReader()
    const abort = () => reader.abort()
    signal.addEventListener('abort', abort, {once: true})
    reader.onloadend = () => {
      signal.removeEventListener('abort', abort)
      if (typeof reader.result === 'string') resolve(reader.result.split(',')[1])
      else reject(reader.error ?? signal.reason)
    }
    reader.readAsDataURL(blob)
  })
}

type Session = {
  controller: AbortController
  stream?: MediaStream
  recorder?: MediaRecorder
  recognition?: Recognition
  timer?: ReturnType<typeof setInterval>
  deadline?: ReturnType<typeof setTimeout>
}

function release(session: Session) {
  clearInterval(session.timer)
  clearTimeout(session.deadline)
  const {recorder, stream, recognition} = session
  if (recorder) {
    recorder.ondataavailable = recorder.onstop = recorder.onerror = null
    if (recorder.state !== 'inactive') recorder.stop()
  }
  stream?.getTracks().forEach(track => track.stop())
  if (recognition) {
    recognition.onresult = recognition.onerror = recognition.onend = null
    recognition.abort()
  }
  session.controller.abort()
}

export function useVoiceInput({signedIn, onTranscript}: {signedIn: boolean; onTranscript: (text: string) => void}) {
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  const engine = signedIn && typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
    ? 'server' : Recognition ? 'browser' : 'none'
  const active = useRef<Session | null>(null)
  const transcript = useRef(onTranscript)
  transcript.current = onTranscript
  const [state, setState] = useState<'idle' | 'recording' | 'transcribing'>('idle')
  const [elapsedSec, setElapsed] = useState(0)
  const [interimText, setInterim] = useState('')
  const [error, setError] = useState('')

  const dispose = useCallback(() => {
    const session = active.current
    active.current = null
    if (session) release(session)
  }, [])
  useEffect(() => dispose, [dispose])

  const cancel = useCallback(() => {
    dispose()
    setState('idle')
    setElapsed(0)
    setInterim('')
  }, [dispose])
  useEffect(() => { cancel() }, [engine, cancel])

  function stop() {
    const session = active.current
    if (!session) return
    clearInterval(session.timer)
    clearTimeout(session.deadline)
    if (session.recorder?.state === 'recording') {
      setState('transcribing')
      session.recorder.stop()
    } else if (session.recognition) {
      setState('transcribing')
      session.recognition.stop()
      session.deadline = setTimeout(() => {
        if (active.current !== session) return
        cancel()
        setError(noSpeech)
      }, 35000)
    } else if (!session.recorder) cancel()
  }

  async function start() {
    if (active.current) return
    setError('')
    if (engine === 'none') {
      setError(voiceUnsupported)
      return
    }
    const session: Session = {controller: new AbortController()}
    active.current = session
    const isActive = () => active.current === session
    function finish(text: string, message = '') {
      if (!isActive()) return
      cancel()
      if (text.trim()) transcript.current(text.trim())
      else setError(message || noSpeech)
    }
    function tick() {
      const started = Date.now()
      session.timer = setInterval(() => setElapsed(Math.min(60, Math.floor((Date.now() - started) / 1000))), 250)
      session.deadline = setTimeout(stop, 60000)
    }
    setState('recording')
    try {
      if (engine === 'browser' && Recognition) {
        const recognition = session.recognition = new Recognition()
        let finalText = ''
        recognition.lang = 'ko-KR'
        recognition.interimResults = true
        recognition.continuous = false
        recognition.onresult = event => {
          if (!isActive()) return
          let interim = ''
          for (let index = event.resultIndex; index < event.results.length; index++) {
            const result = event.results[index]
            if (result.isFinal) finalText = mergeTranscript(finalText, result[0].transcript)
            else interim = mergeTranscript(interim, result[0].transcript)
          }
          setInterim(interim)
          if (finalText) finish(finalText)
        }
        recognition.onend = () => finish(finalText)
        recognition.onerror = event => finish('', micError(event.error))
        recognition.start()
        tick()
        return
      }
      const stream = await navigator.mediaDevices.getUserMedia({audio: true})
      if (!isActive()) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      session.stream = stream
      const mimeType = pickAudioMime()
      const recorder = session.recorder = new MediaRecorder(stream, {
        audioBitsPerSecond: 64000, ...(mimeType ? {mimeType} : {}),
      })
      const chunks: Blob[] = []
      let bytes = 0
      recorder.ondataavailable = ({data}) => {
        if (!data.size) return
        bytes += data.size
        if (bytes > maxAudioBytes) finish('', tooLong)
        else chunks.push(data)
      }
      recorder.onerror = () => finish('', '음성을 녹음하지 못했어요. 다시 시도해 주세요.')
      recorder.onstop = async () => {
        if (!isActive()) return
        stream.getTracks().forEach(track => track.stop())
        clearInterval(session.timer)
        clearTimeout(session.deadline)
        setState('transcribing')
        const mime = normalizeSttMime(recorder.mimeType || chunks[0]?.type || mimeType)
        const blob = new Blob(chunks, {type: mime})
        if (blob.size < 100) return finish('')
        const {signal} = session.controller
        session.deadline = setTimeout(() => finish('', '음성 변환 시간이 초과됐어요. 다시 시도해 주세요.'), 35000)
        try {
          const audioBase64 = await readBase64(blob, signal)
          const response = await fetch('/api/stt', {
            method: 'POST', headers: {'Content-Type': 'application/json'}, signal,
            body: JSON.stringify({audioBase64, mimeType: mime}),
          })
          const data = await response.json().catch(() => null)
          if (response.status === 401 || response.status === 403) return finish('', signInMessage)
          if (response.status === 429) return finish('', '음성 요청이 많아요. 잠시 후 다시 시도해 주세요.')
          if (!response.ok) return finish('', data?.error || '음성을 변환하지 못했어요. 다시 시도해 주세요.')
          finish(typeof data?.text === 'string' ? data.text : '')
        } catch {
          finish('', networkError)
        }
      }
      recorder.start(1000)
      tick()
    } catch (cause) {
      finish('', micError(cause instanceof Error ? cause.name : ''))
    }
  }

  return {supported: engine !== 'none', state, engine, elapsedSec, interimText, error, start, stop, cancel, clearError: () => setError('')}
}
