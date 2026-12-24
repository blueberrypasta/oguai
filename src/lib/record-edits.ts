import type { CareEntry } from './care'
import type { Diary } from './merge'

type Feeding = Extract<CareEntry,{kind:'feeding'}>
type Diaper = Extract<CareEntry,{kind:'diaper'}>
type CarePatch = {timeIso?: string; note?: string|null}

export function patchFeeding(entry: Feeding, patch: CarePatch & {
  method?: Feeding['method']; amountMl?: number|null; durationMin?: number|null
}): Feeding {
  const updated = {...entry, method: patch.method??entry.method, time: patch.timeIso??entry.time}
  if (patch.amountMl===null) delete updated.amountMl
  else if (patch.amountMl!==undefined) updated.amountMl=patch.amountMl
  if (patch.durationMin===null) delete updated.durationMin
  else if (patch.durationMin!==undefined) updated.durationMin=patch.durationMin
  if (patch.note===null) delete updated.note
  else if (patch.note!==undefined) updated.note=patch.note
  return updated
}

export function patchDiaper(entry: Diaper, patch: CarePatch & {
  diaperType?: Diaper['diaperType']; urineColor?: Diaper['urineColor']|null; color?: Diaper['color']|null
}): Diaper {
  const updated = {...entry, diaperType: patch.diaperType??entry.diaperType, time: patch.timeIso??entry.time}
  if (updated.diaperType==='poop'||patch.urineColor===null) delete updated.urineColor
  else if (patch.urineColor!==undefined) updated.urineColor=patch.urineColor
  if (updated.diaperType==='pee'||patch.color===null) delete updated.color
  else if (patch.color!==undefined) updated.color=patch.color
  if (patch.note===null) delete updated.note
  else if (patch.note!==undefined) updated.note=patch.note
  return updated
}

export function patchDiary(entry: Diary, patch: {
  category?: Diary['type']; leap?: number; title?: string; text?: string
}): Diary {
  return {
    ...entry, type:patch.category??entry.type, leap:patch.leap??entry.leap,
    title:patch.title??entry.title, text:patch.text??entry.text,
  }
}
