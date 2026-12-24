import { useState } from 'react'
import { Download } from 'lucide-react'
import { GuideMedallion } from './StoryArt'
import { LeapSceneMotion } from './MotionArt'
import { TimelineDock, TimelineGroups, TimelineItem, TimelineProgress, useTimelineFocus } from './Timeline'
import { shortDate } from './views'
import { leaps } from './data/leaps'
import { babyLeapAnchorIndex, leapDates, phase, validDate, windows } from './lib/leaps'
import { daysUntilISO } from './lib/vaccines'
import type { Profile } from './lib/merge'

const tabs = [{key: 'signs', label: '징후'}, {key: 'skills', label: '능력'}, {key: 'plays', label: '놀이'}] as const
type Tab = typeof tabs[number]['key']

export function DevelopmentTimeline({profile, actual, today, diaryCounts, openDiary, settings, calendar}: {
  profile: Profile; actual: ReturnType<typeof phase>; today: string
  diaryCounts: Record<number, number>; openDiary: (leap: number) => void; settings: () => void; calendar: () => void
}) {
  const hasDue = validDate(profile.due)
  const [dateMode, setDateMode] = useState(hasDue)
  const anchor = babyLeapAnchorIndex(actual)
  const focus = useTimelineFocus(anchor, JSON.stringify([profile.birth, profile.due]))
  const ageLabel = actual.age === null ? '' : actual.age < 0 ? `출생 예정 D-${-actual.age}` : `교정 ${Math.floor(actual.age / 7)}주 ${actual.age % 7}일`
  const phaseLabel = actual.index < 0 ? '준비 중' : actual.storm ? '까다로운 시기' : '맑은 시기'
  const motionKind = actual.index < 0 ? 'prep' : actual.storm ? 'storm' : 'sunny'
  const anchorTitle = `도약 ${anchor + 1} · ${leaps[anchor].title}`
  const [tabByLeap, setTabByLeap] = useState<Record<number, Tab>>({})
  const name = profile.name.trim()
  const last = name.charCodeAt(name.length - 1)
  const babyPrefix = name ? `${name}${last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 ? '과' : '와'} 함께해요. ` : ''
  return <>
    <section className="tl-hero-card">
      <div className="tl-hero-main">
        <div className="tl-hero-lead">
          <LeapSceneMotion kind={motionKind}/>
          <div>
            {ageLabel ? <span className="tl-profile">{[name, ageLabel].filter(Boolean).join(' · ')}</span>
              : <button className="tl-soft" onClick={settings}>예정일 설정</button>}
            <h2>{actual.index < 0 && actual.remaining !== null ? `첫 도약까지 D-${actual.remaining}`
              : actual.storm ? `${anchorTitle} 진행 중` : anchorTitle}</h2>
            <span className="tl-badge" data-phase={actual.index >= 0 && !actual.storm ? 'sunny' : 'storm'}>{phaseLabel}</span>
            {actual.index >= 0 && actual.remaining !== null && <small className="tl-hero-detail">다음 변화까지 {actual.remaining}일</small>}
          </div>
        </div>
        <TimelineProgress value={anchor + 1} total={leaps.length} label="도약 단계"/>
      </div>
      <div className="tl-controls">
        <div className="tl-segments" role="group" aria-label="타임라인 표시 단위">
          <button aria-pressed={!dateMode || !hasDue} onClick={() => setDateMode(false)}>주수</button>
          <button aria-pressed={dateMode && hasDue} disabled={!hasDue} onClick={() => setDateMode(true)}>날짜</button>
        </div>
        <button disabled={!hasDue} onClick={calendar}><Download size={15} aria-hidden="true"/> .ics 캘린더 저장</button>
      </div>
    </section>
    <TimelineGroups anchor={anchor} length={leaps.length} renderItem={index => {
        const leap = leaps[index]
        const current = index === actual.index
        const tab = tabByLeap[index] ?? (current && actual.storm ? 'signs' : 'skills')
        const [start, end] = windows[index]
        const nextStart = windows[index + 1]?.[0]
        const fullDates = hasDue ? leapDates(profile.due, index) : null
        const dates = fullDates?.map(shortDate) ?? []
        const stormPercent = nextStart ? (end - start) / (nextStart - start) * 100 : 62
        const todayPercent = current && actual.age !== null
          ? Math.max(0, Math.min(100, (actual.age / 7 - start) / ((nextStart ?? end + (end - start) * .6) - start) * 100))
          : null
        const period = dateMode && hasDue ? dates.join(' – ') : `${start}–${end}주`
        const timing = hasDue
          ? `까다로운 시기 ${dates.join(' – ')} · 맑은 시기 ${dates[1]}부터`
          : `까다로운 시기 ${start}–${end}주 · 맑은 시기 ${end}주부터`
        const days = fullDates ? daysUntilISO(fullDates[0], today) : null
        return <TimelineItem key={leap.number} index={index} anchor={anchor} focus={focus}
          title={`도약 ${leap.number} · ${leap.title}`}
          badge={index !== focus.index && index === anchor && <span className="tl-badge" data-phase="storm">지금 시기</span>}
          meta={<><span className="tl-badge">{period}</span>
            {days !== null && days >= 0 && <span className="tl-badge" data-phase="storm">{days ? `D-${days}` : '오늘 시작'}</span>}</>}>
          <div className="tl-storybook">
            <figure className="tl-story-figure">
              <div className="tl-story-canvas">
                <img src={leap.image} alt={leap.sceneAlt} width={960} height={540}
                  loading={index === focus.index ? 'eager' : 'lazy'} decoding="async"/>
              </div>
              <figcaption className="tl-story-body">
                <span className="tl-story-chapter">동화 {leap.number}장 · {leap.title}</span>
                <p className="tl-story-desc">{leap.description}</p>
                <p className="tl-story-caption">{leap.storyCaption}</p>
              </figcaption>
            </figure>
          </div>
          <div className="tl-phase">
            <div className="tl-phase-track" aria-hidden="true"><b style={{width: `${stormPercent}%`}}/>
              {todayPercent !== null && <i style={{left: `${todayPercent}%`}}><span>오늘</span></i>}
            </div>
            <div className="tl-phase-legend">
              <span><i/>까다로운 시기</span><span><i/>맑은 시기</span>
            </div>
            <small>{timing}</small>
          </div>
          <div className="tl-segments tl-tabs" role="group" aria-label={`도약 ${leap.number} 그림 설명 보기`}>
            {tabs.map(({key, label}) => <button key={key} aria-pressed={tab === key} onClick={() => setTabByLeap(previous => ({...previous, [index]: key}))}>
              {label}
            </button>)}
          </div>
          <ul className="tl-guide-list">
            {leap[tab].map((item, itemIndex) => <li key={item.id} className="tl-guide-card" data-kind={tab} data-cat={'category' in item ? item.category : undefined}>
              <GuideMedallion kind={tab} category={'category' in item ? item.category : undefined} index={itemIndex}/>
              <div className="tl-guide-copy">
                <div className="tl-guide-head">
                  <strong>{item.title}</strong>
                  {'category' in item && <span className="tl-cat-pill" data-cat={item.category}>{item.category}</span>}
                </div>
                {'category' in item
                  ? <p className="tl-guide-tip">함께하는 놀이 · {leap.plays[item.play].title}</p>
                  : <p className="tl-guide-tip">{tab === 'plays' ? babyPrefix : ''}{item.tip}</p>}
              </div>
            </li>)}
          </ul>
          <button className="tl-diary" onClick={() => openDiary(leap.number)}>
            이 시기 성장 일기 보기 · 쓰기{diaryCounts[leap.number] > 0 && ` (${diaryCounts[leap.number]})`}
          </button>
        </TimelineItem>
    }}/>
    <TimelineDock focus={focus} anchor={anchor} length={leaps.length} label={`${anchor + 1}/${leaps.length}`}/>
    <p className="tl-note">예정일 기반 참고 가이드예요. 아기마다 1~2주 이상 차이가 날 수 있어요.</p>
  </>
}
