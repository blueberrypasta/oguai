import { saveSleepEntry, stopSleepTimers, type AppState } from '../../src/lib/merge'
import { activeSleep, type SleepEntry } from '../../src/lib/sleeps'
import { StoreError } from './store.mts'

export type SleepAction = {
  action: 'start' | 'stop' | 'toggle' | 'log'
  sleepKind?: SleepEntry['kind']
  durationMin?: number
  start?: string
  end?: string
  note?: string
}
/** Shared sleep timer logic for /api/quick (Siri) and the MCP log_sleep tool. */
export function applySleepAction(state: AppState, action: SleepAction, now: Date, id: string, source: 'shortcut' | 'mcp') {
  const running = activeSleep(state.sleeps)
  const stopping = action.action === 'stop' || (action.action === 'toggle' && running)
  if (action.action === 'log') {
    const end = action.end ?? now.toISOString()
    const start = action.start ?? (action.durationMin !== undefined ? new Date(Date.parse(end) - Math.round(action.durationMin * 60000)).toISOString() : undefined)
    if (!start || !(Date.parse(end) > Date.parse(start)) || Date.parse(end) > +now + 60000) throw new StoreError('수면 시작·종료 시각을 확인해 주세요.', 400)
    return {state: saveSleepEntry(state, id, {start, end, kind: action.sleepKind ?? 'nap', note: action.note, source}), result: {id, status: 'recorded'}}
  }
  if (stopping && !running) throw new StoreError('진행 중인 수면이 없어요.', 409)
  if (stopping && running) {
    if (action.durationMin !== undefined) throw new StoreError('종료할 때는 수면 길이를 입력하지 않아요.', 400)
    const next = stopSleepTimers(state, now, running.id, action.note)
    if (next === state) throw new StoreError('수면 시작 시각을 확인해 주세요.', 409)
    return {state: next, result: {id: running.id, status: 'stopped'}}
  }
  if (running) {
    if (action.durationMin !== undefined) throw new StoreError('진행 중인 수면을 먼저 종료해 주세요.', 409)
    return {state, result: {id: running.id, status: 'running'}}
  }
  const end = action.durationMin !== undefined ? now.toISOString() : undefined
  const start = action.start ?? new Date(+now - Math.round((action.durationMin ?? 0) * 60000)).toISOString()
  if (start === end) throw new StoreError('수면 길이를 확인해 주세요.', 400)
  return {
    state: saveSleepEntry(state, id, {start, end, kind: action.sleepKind ?? 'nap', note: action.note, source}),
    result: {id, status: end ? 'recorded' : 'started'},
  }
}
