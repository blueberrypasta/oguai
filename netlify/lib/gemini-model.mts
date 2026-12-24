import { ThinkingLevel } from '@google/genai'

const flash = 'gemini-3.8-flash'
const latest = 'gemini-flash-latest'

export const upstreamStatus = (error: unknown) => (error as {status?: number} | null)?.status

export function lowThinking(model: string) {
  return /^gemini-[34]/.test(model) ? {thinkingConfig: {thinkingLevel: ThinkingLevel.LOW}} : {}
}

export async function generateWithFallback<T>(model: string, generate: (model: string) => Promise<T>, retryUnavailable = false) {
  try {
    return {model, result: await generate(model)}
  } catch (error) {
    const status = upstreamStatus(error)
    if (model === latest) throw error
    if (model !== flash && (status === 404 || status === 429 || (retryUnavailable && status === 503))) {
      model = flash
      try { return {model, result: await generate(model)} }
      catch (fallbackError) { if (upstreamStatus(fallbackError) !== 404) throw fallbackError }
    } else if (status !== 404) {
      throw error
    }
    return {model: latest, result: await generate(latest)}
  }
}
