import { useCallback, useEffect, useRef, useState } from 'react'
import { signInMessage } from './client'
import { speechText } from './speech-text'

const silentWave = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAA'

function speechChunks(text: string) {
  const chunks: string[] = []
  let chunk = ''
  let length = 0
  for (const character of speechText(text)) {
    if (length === 1000 && character !== ' ') {
      chunks.push(chunk.trim())
      chunk = ''
      length = 0
    }
    chunk += character
    if (character !== ' ') length++
  }
  if (chunk.trim()) chunks.push(chunk.trim())
  return chunks
}

export function useSpeech() {
  const player = useRef<HTMLAudioElement | null>(null)
  const playing = useRef<AbortController | null>(null)
  const activeUrl = useRef('')
  const cache = useRef(new Map<string, Blob>())
  const [status, setStatus] = useState({id: '', loading: false, error: ''})

  const release = useCallback(() => {
    player.current?.pause()
    player.current?.removeAttribute('src')
    if (activeUrl.current) URL.revokeObjectURL(activeUrl.current)
    activeUrl.current = ''
  }, [])

  const stop = useCallback(() => {
    playing.current?.abort()
    playing.current = null
    release()
    setStatus({id: '', loading: false, error: ''})
  }, [release])

  useEffect(() => () => {
    playing.current?.abort()
    cache.current.clear()
    release()
  }, [release])

  const unlock = useCallback(() => {
    if (playing.current) return
    const audio = player.current ??= new Audio()
    audio.src = silentWave
    void audio.play().catch(() => {})
  }, [])

  async function play(id: string, text: string, signedIn: boolean, gesture = true) {
    stop()
    if (!signedIn) {
      setStatus({id, loading: false, error: signInMessage})
      return
    }
    const chunks = speechChunks(text)
    if (!chunks.length) return
    const audio = player.current ??= new Audio()
    if (gesture && !cache.current.has(chunks[0])) unlock()
    const controller = new AbortController()
    const {signal} = controller
    playing.current = controller

    try {
      for (const chunk of chunks) {
        let blob = cache.current.get(chunk)
        if (!blob) {
          setStatus({id, loading: true, error: ''})
          const response = await fetch('/api/tts', {
            method: 'POST', credentials: 'same-origin',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({text: chunk}),
            signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
          })
          if (!response.ok) {
            const error = await response.json().catch(() => null)
            throw new Error(response.status === 401 ? signInMessage : error?.error || '음성을 가져오지 못했어요.')
          }
          blob = await response.blob()
          signal.throwIfAborted()
        }
        cache.current.delete(chunk)
        cache.current.set(chunk, blob)
        if (cache.current.size > 20) cache.current.delete(cache.current.keys().next().value!)
        release()
        activeUrl.current = URL.createObjectURL(blob)
        audio.src = activeUrl.current
        setStatus({id, loading: false, error: ''})
        await new Promise<void>((resolve, reject) => {
          const finish = (error?: Error) => {
            audio.removeEventListener('ended', ended)
            audio.removeEventListener('error', failed)
            signal.removeEventListener('abort', canceled)
            if (error) reject(error)
            else resolve()
          }
          const ended = () => finish()
          const failed = () => finish(new Error('음성을 재생할 수 없어요. 다시 시도해 주세요.'))
          const canceled = () => finish(new Error('재생 취소'))
          audio.addEventListener('ended', ended)
          audio.addEventListener('error', failed)
          signal.addEventListener('abort', canceled, {once: true})
          void audio.play().catch(() => finish(new Error('재생이 시작되지 않았어요. 듣기 버튼을 다시 눌러 주세요.')))
        })
      }
      if (!signal.aborted) stop()
    } catch (error) {
      if (signal.aborted) return
      stop()
      const message = error instanceof Error && error.name === 'Error'
        ? error.message : '음성 요청에 실패했어요. 다시 시도해 주세요.'
      setStatus({id, loading: false, error: message})
    }
  }
  return {play, unlock, stop, status}
}
export type Speech = ReturnType<typeof useSpeech>
