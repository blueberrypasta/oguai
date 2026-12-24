import { useId, useState } from 'react'
import { careTrendValue, resolveAapGraphRef, type TrendMetric } from './lib/careTrend'
import type { AnalyticsPeriod, BucketStats } from './lib/analytics'
import type { Profile } from './lib/merge'
import type { WeightRecord } from './lib/weights'

const metrics = [
  {id: 'ml', label: '수유량', fullLabel: '수유량', unit: 'mL'},
  {id: 'perFeed', label: '1회량', fullLabel: '1회 수유량', unit: 'mL/회'},
  {id: 'feed', label: '횟수', fullLabel: '수유 횟수', unit: '회'},
  {id: 'pee', label: '소변', fullLabel: '소변', unit: '회'},
  {id: 'poop', label: '대변', fullLabel: '대변', unit: '회'},
] as const

export function CareTrend({buckets, period, anchor, now, profile, weights, dayTotalMl}: {
  buckets: BucketStats[]; period: AnalyticsPeriod; anchor: Date; now: Date
  profile?: Profile | null; weights?: readonly WeightRecord[]; dayTotalMl?: number
}) {
  const [metric, choose] = useState<TrendMetric>('ml')
  const [selection, select] = useState<string | null>(null)
  const heading = useId()
  const meta = metrics.find(m => m.id === metric)!
  const values = buckets.map(b => careTrendValue(b, metric, now.getTime()))
  const points = values.flatMap((value, index) => value === null ? [] : [{index, value}])
  const aap = resolveAapGraphRef({period, metric, buckets, anchor, now, profile, weights, dayTotalMl})
  const aapMax = aap.kind === 'line' ? Math.max(...aap.points.map(p => p.value))
    : aap.kind === 'band' ? aap.max : 0
  const top = Math.max(1, ...points.map(p => p.value), aapMax)
  const x = (i: number) => 32 + 268 * i / Math.max(1, buckets.length - 1)
  const y = (v: number) => 93 - 75 * v / top
  const path = points.map(({index, value}, p) => {
    const prev = p ? points[p - 1] : null
    const adjacent = prev !== null && prev.index === index - 1
    const continuousPerFeed = metric === 'perFeed' && prev !== null &&
      buckets.slice(prev.index + 1, index).every(bucket => bucket.bottleMissingCount === 0)
    return `${adjacent || continuousPerFeed ? 'L' : 'M'}${x(index)},${y(value)}`
  }).join(' ')
  const aapLinePath = aap.kind === 'line'
    ? aap.points.length === 1
      ? `M32,${y(aap.points[0].value)} L300,${y(aap.points[0].value)}`
      : aap.points.map(({index, value}, p) => `${p ? 'L' : 'M'}${x(index)},${y(value)}`).join(' ')
    : ''
  const last = points.at(-1)
  const active = points.find(p => buckets[p.index].key === selection) ?? last
  const previous = active && points.find(p => p.index === active.index - 1)
  const delta = active && previous && buckets[active.index].endMs <= now.getTime()
    ? Number((active.value - previous.value).toFixed(1)) : null
  const indexes = [...new Set([0, Math.floor((buckets.length - 1) / 2), buckets.length - 1])]
  const progressPct = aap.kind === 'daily_progress' && aap.dailyRefMl > 0
    ? Math.min(100, Math.round(aap.totalMl / aap.dailyRefMl * 100)) : 0
  return <section className="an-card an-trend" aria-labelledby={heading} data-metric={metric}>
    <h3 id={heading}>돌봄 추세</h3>
    <div className="an-seg" role="group" aria-label="추세 지표">
      {metrics.map(m => <button className="an-seg-btn" type="button" key={m.id} aria-pressed={metric === m.id}
        onClick={() => {choose(m.id); select(null)}}>{m.label}</button>)}
    </div>
    {(aap.kind === 'line' || aap.kind === 'band') && (
      <div className="an-aap-legend" role="note">
        <span className="an-aap-swatch" data-kind={aap.kind} aria-hidden="true"/>
        <strong>{aap.label}</strong>
      </div>
    )}
    {aap.kind === 'daily_progress' && (
      <div className="an-aap-bar-box" role="note" aria-label={aap.label}>
        <div className="an-aap-bar-head">
          <span><i className="an-aap-swatch" data-kind="line" aria-hidden="true"/> {aap.label}</span>
          <strong>{aap.totalMl} / {aap.dailyRefMl} mL ({progressPct}%)</strong>
        </div>
        <div className="an-aap-track" aria-hidden="true"><b style={{width: `${progressPct}%`}}/></div>
      </div>
    )}
    {!active ? <p>표시할 {meta.fullLabel} 기록이 없어요.</p> : <>
      <p aria-live="polite"><strong>{buckets[active.index].label} · {active.value} {meta.unit}</strong>
        {delta !== null && <span> · 직전 구간 대비 {delta === 0 ? '변화 없음' : `${Math.abs(delta)} ${meta.unit} ${delta > 0 ? '증가' : '감소'}`}</span>}
        {buckets[active.index].endMs > now.getTime() && <span> · 집계 중</span>}
      </p>
      <svg viewBox="0 0 312 115" role="group" aria-label={meta.fullLabel + ' 선 그래프'}>
        {[top, 0].map(v => <g key={v} className="an-trend-axis" aria-hidden="true">
          <line x1="32" x2="300" y1={y(v)} y2={y(v)}/><text x="28" y={y(v) + 4} textAnchor="end">{v}</text>
        </g>)}
        {aap.kind === 'band' && <g className="an-aap-band" aria-hidden="true">
          <rect x="32" width="268" y={y(aap.max)} height={Math.max(2, y(aap.min) - y(aap.max))} rx="4"/>
          <line x1="32" x2="300" y1={y(aap.max)} y2={y(aap.max)}/>
          <line x1="32" x2="300" y1={y(aap.min)} y2={y(aap.min)}/>
          <text x="298" y={Math.max(12, y(aap.max) - 3)} textAnchor="end">AAP {aap.min}–{aap.max}</text>
        </g>}
        {aap.kind === 'line' && <g className="an-aap-line" aria-hidden="true">
          <path d={aapLinePath}/>
          <text x="298" y={Math.max(12, y(aap.latestValue) - 4)} textAnchor="end">AAP {aap.latestValue}</text>
        </g>}
        <path key={metric} d={path} pathLength={100} className="an-trend-path" aria-hidden="true"/>
        {points.map(({index, value}) => <g key={buckets[index].key} className="an-trend-point" data-active={active.index === index} role="button" tabIndex={0}
          aria-label={`${buckets[index].label} ${value} ${meta.unit}`} aria-pressed={active.index === index}
          onClick={() => select(buckets[index].key)} onKeyDown={e => {
            if (e.key === ' ' || e.key === 'Enter') {e.preventDefault(); select(buckets[index].key)}
          }}>
          <circle cx={x(index)} cy={y(value)} r="9" fill="transparent"/>
          {active.index === index && <circle className="an-trend-halo" cx={x(index)} cy={y(value)} r="7" fill="currentColor" aria-hidden="true"/>}
          <circle cx={x(index)} cy={y(value)} r={active.index === index ? 4 : 2.7} fill="currentColor"/>
        </g>)}
        {indexes.map(i => <text key={i} className="an-trend-axis" aria-hidden="true" x={x(i)} y="112" textAnchor={i === 0 ? 'start' : i === buckets.length - 1 ? 'end' : 'middle'}>{buckets[i].label}</text>)}
      </svg>
    </>}
    <small>{aap.kind === 'hint' ? aap.text
      : (aap.kind === 'line' || aap.kind === 'band' || aap.kind === 'daily_progress') ? aap.detail
      : metric === 'ml' ? '분유와 먹인 유축유 합계예요. 용량이 빠진 구간은 비워둬요.'
      : metric === 'perFeed' ? '분유와 먹인 유축유를 합친 젖병 1회 평균 수유량이에요. 용량이 빠진 구간은 비워둬요.'
      : '기록이 없는 구간은 0으로 표시하지 않아요.'}</small>
  </section>
}
