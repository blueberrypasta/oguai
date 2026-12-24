import { groupBottleSessions } from './bottleSessions'
import type { CareEntry } from './care'
import { daysBetween, validDate } from './leaps'
import type { Profile } from './merge'

export function formatMinutes(minutes: number | null) {
  if (minutes === null) return '—'
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours ? `${hours}시간${rest ? ' ' + rest + '분' : ''}` : `${rest}분`
}

export function averageFeedingGap(entries: readonly CareEntry[]) {
  const times = groupBottleSessions(entries.filter(entry => entry.kind === 'feeding')).map(session => Date.parse(session.time))
  return times.length < 2 ? null : Math.round((times[times.length - 1] - times[0]) / (times.length - 1) / 60000)
}

export function babyDay(profile: Profile, day: string) {
  if (!validDate(profile.birth)) return null
  const age = daysBetween(profile.birth, day)
  return age >= 0 ? `D+${age}` : null
}
