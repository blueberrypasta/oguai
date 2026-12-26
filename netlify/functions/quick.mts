import { randomUUID } from 'node:crypto'
import type { Config } from '@netlify/functions'
import { z } from 'zod'
import { careNote, careSchema, diaperFields, feedingFields, isoTime, lastFeedingText, normalizeFeedingTimes, summarizeCare } from '../../src/lib/care'
import { emptyState, liveEntries, nextStamp, savePumpEntry, saveTempEntry, type AppState } from '../../src/lib/merge'
import { pumpSchema } from '../../src/lib/pumps'
import { sleepKinds, summarizeSleep } from '../../src/lib/sleeps'
import { feverAlert, feverSpeech, tempFields } from '../../src/lib/temps'
import { applySleepAction } from '../lib/sleep-action.mts'
import { resolveConnectionKey } from '../lib/mcp-auth.mts'
import { readState, StoreError, updateState } from '../lib/store.mts'
import { json } from '../shared.mts'

export const config: Config = {path: '/api/quick', rateLimit: {windowSize: 60, windowLimit: 60, aggregateBy: ['ip', 'domain']}}
const common = {time: isoTime.optional(), note: careNote}
const actions = z.discriminatedUnion('kind', [
  z.strictObject({kind: z.literal('feeding'), ...common, ...feedingFields, method: feedingFields.method.default('formula')}),
  z.strictObject({kind: z.literal('diaper'), ...common, diaperType: diaperFields.diaperType}),
  z.strictObject({kind: z.literal('pump'), ...common, amountMl: pumpSchema.shape.amountMl}),
  z.strictObject({
    kind: z.literal('sleep'), action: z.enum(['start', 'stop', 'toggle']),
    sleepKind: z.enum(sleepKinds).optional(), durationMin: z.number().positive().max(1440).optional(), note: careNote,
  }),
  z.strictObject({kind: z.literal('temp'), ...tempFields, note: careNote, time: isoTime.optional()}),
  z.strictObject({kind: z.literal('summary')}),
])
type Dependencies = {
  resolve: typeof resolveConnectionKey
  read: typeof readState
  update: typeof updateState
  now: () => Date
}
const defaults: Dependencies = {resolve: resolveConnectionKey, read: readState, update: updateState, now: () => new Date()}

export function quickHandler(deps: Dependencies = defaults) {
  return async (request: Request) => {
    if (request.method !== 'POST') return new Response(null, {status: 405, headers: {Allow: 'POST', 'Cache-Control': 'no-store'}})
    const secret = /^Bearer (agk_[A-Za-z0-9_-]{43})$/i.exec(request.headers.get('Authorization') ?? '')?.[1]
    if (!secret) return json({error: '연결 키를 확인해 주세요.'}, 401)
    try {
      const email = await deps.resolve(secret)
      if (!email) return json({error: '연결 키를 확인해 주세요.'}, 401)
      const body = await request.text()
      if (new TextEncoder().encode(body).length > 16384) return json({error: '요청이 너무 커요.'}, 413)
      let payload: unknown
      try { payload = JSON.parse(body) } catch { return json({error: 'JSON 형식을 확인해 주세요.'}, 400) }
      const parsed = actions.safeParse(payload)
      if (!parsed.success) return json({error: '기록 항목을 확인해 주세요.'}, 400)
      const action = parsed.data
      if (action.kind === 'temp' && action.tempC === undefined && action.medicine === undefined) return json({error: '체온이나 약 이름을 입력해 주세요.'}, 400)
      const now = deps.now()
      if (action.kind === 'summary') {
        const saved = await deps.read(email)
        const state = saved?.data ?? emptyState()
        const zone = state.profile.value?.timeZone ?? saved?.timeZone ?? 'UTC'
        const care = summarizeCare(liveEntries(state.care ?? {}).map(([, entry]) => entry), now, zone)
        const sleep = summarizeSleep(state.sleeps, now, zone)
        const previous = care.lastFeeding ? `마지막 수유는 ${lastFeedingText(care).split(' · ')[0]}이에요.` : '아직 수유 기록이 없어요.'
        let speech = `오늘 젖병 수유는 ${care.totalMl}밀리리터, 모유 수유는 ${care.breastCount}회예요. ${previous} 소변 ${care.pee}회, 대변 ${care.poop}회, 수면은 ${Math.floor(sleep.totalMin / 60)}시간 ${sleep.totalMin % 60}분이에요.`
        const fever = feverAlert(state.temps, now)
        if (fever) speech = `${feverSpeech(fever)} ${speech}`
        return json({speech})
      }
      const feeding = action.kind === 'feeding'
        ? careSchema.safeParse(normalizeFeedingTimes({...action, time:action.time ?? now.toISOString(), source:'shortcut'}))
        : undefined
      if (feeding && !feeding.success) return json({error: feeding.error.issues[0].message}, 400)
      const id = randomUUID()
      let result: {id: string; status?: string} = {id}
      await deps.update(email, (state: AppState) => {
        if (action.kind === 'pump') {
          return savePumpEntry(state, id, {time: action.time ?? now.toISOString(), amountMl: action.amountMl, note: action.note})
        }
        if (action.kind === 'sleep') {
          const applied = applySleepAction(state, action, now, id, 'shortcut')
          result = applied.result
          return applied.state
        }
        if (action.kind === 'temp') {
          const {kind: _kind, time, ...fields} = action
          return saveTempEntry(state, id, {...fields, time: time ?? now.toISOString(), source: 'shortcut'})
        }
        const value = feeding?.data ?? {...action, time: action.time ?? now.toISOString(), source: 'shortcut' as const}
        return {...state, care: {...state.care, [id]: {at: nextStamp(state), value}}}
      })
      return json({ok: true, ...result})
    } catch (error) {
      if (error instanceof StoreError) return json({error: error.message}, error.status)
      return json({error: '잠시 후 다시 시도해 주세요.'}, 503)
    }
  }
}

export default quickHandler()
