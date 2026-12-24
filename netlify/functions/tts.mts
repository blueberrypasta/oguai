import { GoogleGenAI } from '@google/genai'
import type { Config } from '@netlify/functions'
import { account, json, ttsModel, ttsReady } from '../shared.mts'
import { pcmToWav } from '../lib/wav.mts'
import { speechText } from '../../src/lib/speech-text'

export const config: Config = {
  path: '/api/tts', method: 'POST',
  rateLimit: { windowSize: 60, windowLimit: 20, aggregateBy: ['ip', 'domain'] },
}

export function ttsHandler(auth = account) {
  return async (request: Request) => {
    try {
      const email = await auth()
      if (typeof email !== 'string') return email
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
        return json({error: 'JSON 요청이 필요해요.'}, 415)
      }
      const raw = await request.text()
      if (raw.length > 16000) return json({error: '읽을 내용이 너무 길어요.'}, 413)
      let input: unknown
      try { input = JSON.parse(raw) } catch { return json({error: 'JSON을 확인해 주세요.'}, 400) }
      const text = speechText(input && typeof input === 'object' && 'text' in input && typeof input.text === 'string' ? input.text : '')
      if (!text || Array.from(text.replace(/\s/gu, '')).length > 1000) {
        return json({error: '읽을 내용을 공백 제외 1~1000자로 입력해 주세요.'}, 400)
      }
      if (!ttsReady()) return json({error: '서버 음성 설정이 필요해요.'}, 503)
      const ai = new GoogleGenAI({apiVersion: 'v1beta'})
      const result = await ai.models.generateContent({
        model: ttsModel(),
        contents: [{role: 'user', parts: [{text: `다음 내용을 한국어로 그대로 읽어 주세요.\n\n${text}`}]}],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {voiceConfig: {prebuiltVoiceConfig: {voiceName: 'Kore'}}},
        },
      })
      const audio = result.candidates?.[0]?.content?.parts?.find(part => part.inlineData?.data)?.inlineData
      if (!audio?.data || !audio.mimeType) return json({error: '재생할 음성을 받지 못했어요.'}, 502)
      const pcm = Buffer.from(audio.data, 'base64')
      const mime = audio.mimeType.split(';')[0].trim().toLowerCase()
      if (mime === 'audio/l16' || mime === 'audio/pcm') {
        const rate = Number(/;\s*rate\s*=\s*(\d+)/i.exec(audio.mimeType)?.[1] ?? 24000)
        const channels = Number(/;\s*channels\s*=\s*(\d+)/i.exec(audio.mimeType)?.[1] ?? 1)
        if (!pcm.length || pcm.length % 2 || channels !== 1 || rate < 8000 || rate > 192000) {
          return json({error: '음성 형식을 확인할 수 없어요.'}, 502)
        }
        return new Response(pcmToWav(pcm, rate), {headers: {'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store'}})
      }
      const types: Record<string, string> = {'audio/wav': 'audio/wav', 'audio/x-wav': 'audio/wav', 'audio/mpeg': 'audio/mpeg', 'audio/mp3': 'audio/mpeg', 'audio/ogg': 'audio/ogg'}
      if (!Object.hasOwn(types, mime)) return json({error: '음성 형식을 확인할 수 없어요.'}, 502)
      return new Response(Uint8Array.from(pcm), {headers: {'Content-Type': types[mime], 'Cache-Control': 'private, no-store'}})
    } catch (error) {
      if ((error as {status?: number})?.status === 429) return json({error: '음성 요청이 많아요. 잠시 후 다시 시도해 주세요.'}, 429)
      return json({error: '음성을 가져오지 못했어요. 잠시 후 다시 시도해 주세요.'}, 502)
    }
  }
}
export default ttsHandler()
