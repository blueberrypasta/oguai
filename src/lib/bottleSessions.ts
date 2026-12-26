import { feedingEndMs, type CareEntry } from './care'

type Feeding = Extract<CareEntry, { kind: 'feeding' }>
export type MixedBottle = { formula: Feeding; pumped: Feeding }

export const feedingMinute = (ms: number) => Math.floor(ms / 60_000)

/** Match only an unambiguous pair of components in the same recorded minute. */
export function mixedBottles(entries: readonly CareEntry[]): Map<number, MixedBottle> {
  const minutes = new Map<number, Feeding[]>()
  for (const entry of entries) {
    if (entry.kind !== 'feeding') continue
    const ms = Date.parse(entry.time)
    if (!Number.isFinite(ms)) continue
    const key = feedingMinute(ms)
    const minute = minutes.get(key)
    if (minute) minute.push(entry)
    else minutes.set(key, [entry])
  }
  const pairs = new Map<number, MixedBottle>()
  for (const [minute, feeds] of minutes) {
    if (feeds.length !== 2) continue
    const formula = feeds.find(entry => entry.method === 'formula')
    const pumped = feeds.find(entry => entry.method === 'pumped')
    if (formula && pumped) pairs.set(minute, { formula, pumped })
  }
  return pairs
}

function measured(amount: number | undefined): number | undefined {
  return amount !== undefined && Number.isFinite(amount) && amount > 0 ? amount : undefined
}

function ml(amount: number): string {
  return `${Math.round(amount * 10) / 10}mL`
}

export function mixedBottleDetail({ formula, pumped }: MixedBottle): string {
  const a = measured(formula.amountMl)
  const b = measured(pumped.amountMl)
  if (a === undefined && b === undefined) return '혼합 수유 · 용량 미입력'
  const parts = `분유 ${a === undefined ? '미입력' : ml(a)} + 유축유 ${b === undefined ? '미입력' : ml(b)}`
  if (a === undefined || b === undefined) return `혼합 수유 · 부분합 ${ml(a ?? b ?? 0)} · ${parts}`
  return `혼합 수유 ${ml(a + b)} · ${parts}`
}

export function sessionEndMs(entries: readonly CareEntry[]): number | null {
  let latest: number | null = null
  for (const entry of entries) {
    const endMs = feedingEndMs(entry)
    if (endMs !== null && (latest === null || endMs > latest)) latest = endMs
  }
  return latest
}

export function groupBottleSessions<T extends CareEntry>(entries: readonly T[]): {entries: T[]; time: string; endTime?: string; detail?: string}[] {
  const mixed = mixedBottles(entries)
  const byMinute = new Map<number, T[]>()
  for (const entry of entries) {
    const minute = feedingMinute(Date.parse(entry.time))
    if (entry.kind !== 'feeding' || !mixed.has(minute)) continue
    const group = byMinute.get(minute) ?? []
    group.push(entry)
    byMinute.set(minute, group)
  }
  const sessions = entries.flatMap(entry => {
    const minute = feedingMinute(Date.parse(entry.time))
    return entry.kind === 'feeding' && mixed.has(minute) ? [] : [{entries: [entry], time: entry.time}]
  })
  return [...sessions, ...Array.from(byMinute, ([minute, group]) => ({
    entries: group, time: group.reduce((latest, item) => Date.parse(item.time) > Date.parse(latest) ? item.time : latest, group[0].time),
    detail: mixedBottleDetail(mixed.get(minute)!),
  }))].map(session => {
    const endMs = sessionEndMs(session.entries)
    return endMs === null ? session : {...session,endTime:new Date(endMs).toISOString()}
  }).sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
}
