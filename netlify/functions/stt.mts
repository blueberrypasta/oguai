import { GoogleGenAI } from '@google/genai'
import type { Config } from '@netlify/functions'
import { account, geminiModel, json, serverReady } from '../shared.mts'
import { generateWithFallback, lowThinking, upstreamStatus } from '../lib/gemini-model.mts'
import { maxAudioBytes, normalizeSttMime } from '../../src/lib/stt-format.ts'

export const config: Config = {
  path: '/api/stt', method: 'POST',
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ['ip', 'domain'] },
}

const instruction = '이 음성을 한국어(영어 단어나 브랜드가 섞여 있으면 그대로)로 정확하게 받아 적어 주세요. 육아 용어(모유, 분유, 유축, mL, 소변, 대변, 원더윅스, 도약, 칭얼거림 등)와 숫자·단위를 자연스럽게 표기하고, 설명·따옴표·마크다운 없이 받아 적은 문장만 출력하세요. 알아들을 수 있는 말이 없으면 빈 문자열만 출력하세요.'
const audioTypes = new Set(['audio/webm', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/mpeg'])

async function transcribeAudio(audioBase64: string, mimeType: string, model: string) {
  const ai = new GoogleGenAI({})
  const response = await ai.models.generateContent({
    model,
    contents: [{role: 'user', parts: [{inlineData: {data: audioBase64, mimeType}}, {text: instruction}]}],
    config: {temperature: 0, maxOutputTokens: 500, ...lowThinking(model)},
  })
  return response.text ?? ''
}

export function sttHandler(auth = account, transcribe = transcribeAudio) {
  return async (request: Request) => {
    try {
      const email = await auth()
      if (typeof email !== 'string') return email
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
        return json({error: 'JSON 요청이 필요해요.'}, 415)
      }
      const raw = await request.arrayBuffer()
      if (raw.byteLength > 5_600_000) return json({error: '음성이 너무 길어요. 1분 이내로 짧게 말해 주세요.'}, 413)
      let input: unknown
      try { input = JSON.parse(new TextDecoder().decode(raw)) }
      catch { return json({error: 'JSON을 확인해 주세요.'}, 400) }
      if (!input || typeof input !== 'object' || !('audioBase64' in input) || typeof input.audioBase64 !== 'string'
        || !('mimeType' in input) || typeof input.mimeType !== 'string') {
        return json({error: '음성 요청 형식을 확인해 주세요.'}, 400)
      }
      const mime = normalizeSttMime(input.mimeType)
      if (!audioTypes.has(mime)) return json({error: '지원하지 않는 음성 형식이에요.'}, 400)
      const audio = input.audioBase64.replace(/\s/g, '')
      const decoded = Buffer.from(audio, 'base64')
      if (decoded.length < 100 || decoded.length > maxAudioBytes || decoded.toString('base64') !== audio) {
        return json({error: '음성 데이터를 확인해 주세요.'}, 400)
      }
      if (!serverReady()) return json({error: '서버 음성 인식 설정이 필요해요.'}, 503)
      const {model,result:text} = await generateWithFallback(geminiModel(), model => transcribe(audio, mime, model), true)
      return json({text: text.trim(), model})
    } catch (error) {
      if (upstreamStatus(error) === 429) return json({error: '음성 요청이 많아요. 잠시 후 다시 시도해 주세요.'}, 429)
      return json({error: '음성을 변환하지 못했어요. 잠시 후 다시 시도해 주세요.'}, 502)
    }
  }
}

export default sttHandler()
