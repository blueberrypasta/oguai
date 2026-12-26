import type { ReactNode } from 'react'
import { useMemo, useState, type CSSProperties } from 'react'
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Droplets,
  RotateCcw,
} from 'lucide-react'
import './analytics.css'
import { feedingDurationMin, feedingEndMs } from './lib/care'
import { CareTrend } from './CareTrend'
import { resolveAapGraphRef, summarizePerFeeding } from './lib/careTrend'
import { FormulaComparison } from './FormulaComparison'
import { PumpAnalytics } from './PumpAnalytics'
import type { Profile } from './lib/merge'
import type { PumpRecord } from './lib/pumps'
import type { WeightEntry, WeightRecord } from './lib/weights'
import {
  buildAnalytics,
  canStepForward,
  clampAnchorToNow,
  getIntakeCellState,
  getPeriodDisplay,
  isSamePeriod,
  parseLocalDateInput,
  round1,
  shiftAnchorDate,
  startOfLocalDay,
  toLocalDateInputValue,
  type AnalyticsCounts,
  type AnalyticsPeriod,
  type CareEntry,
  type IntakeCellState,
  type IntakeMetric,
} from './lib/analytics'

type AnalyticsViewMode = 'simple' | 'graph'

const VIEW_OPTIONS: readonly { id: AnalyticsViewMode; label: string }[] = [
  { id: 'simple', label: '한눈에' },
  { id: 'graph', label: '그래프' },
]

const PERIOD_OPTIONS: readonly { id: AnalyticsPeriod; label: string }[] = [
  { id: 'hour', label: '하루' },
  { id: 'day', label: '1주' },
  { id: 'week', label: '8주' },
  { id: 'month', label: '1년' },
]

const METRIC_OPTIONS: readonly { id: IntakeMetric; label: string; unit: string }[] = [
  { id: 'ml', label: 'mL', unit: 'mL' },
  { id: 'min', label: '분', unit: '분' },
  { id: 'count', label: '회', unit: '회' },
]

const SIMPLE_METRIC_OPTIONS: readonly { id: IntakeMetric; label: string; unit: string }[] = [
  { id: 'count', label: '횟수 (회)', unit: '회' },
  { id: 'ml', label: '젖병 수유 (mL)', unit: 'mL' },
  { id: 'min', label: '직수 (분)', unit: '분' },
]

function formatIntakeText(state: IntakeCellState, metric: IntakeMetric): string {
  if (state.status === 'empty' || state.status === 'none') return '—'
  if (state.status === 'missing') return '누락'
  const unit = metric === 'ml' ? ' mL' : metric === 'min' ? '분' : '회'
  return `${state.value}${unit}`
}

function shouldShowTick(period: AnalyticsPeriod, index: number): boolean {
  if (period === 'hour') return index === 0 || index === 6 || index === 12 || index === 18 || index === 23
  if (period === 'week') return index % 2 === 0 || index === 7
  return true
}

function renderMeasureCell(state: IntakeCellState, unit: string) {
  if (state.status === 'empty') {
    return <span className="an-empty-cell" title="기록 없음">—</span>
  }
  if (state.status === 'none') {
    return <span className="an-empty-cell" title="해당 수유 없음">—</span>
  }
  if (state.status === 'missing') {
    return (
      <span className="an-badge-miss" title={`미입력 ${state.missingCount}건`}>
        누락 {state.missingCount}
      </span>
    )
  }
  return (
    <>
      <span>{state.value}{unit}</span>
      {state.status === 'partial' && (
        <span className="an-badge-miss" title={`미입력 ${state.missingCount}건`} style={{ marginLeft: 4 }}>
          누락 {state.missingCount}건
        </span>
      )}
    </>
  )
}

function formatDiaperAria(counts: AnalyticsCounts): string {
  if (counts.diaperCount === 0) return '대변·소변 기록 없음'
  return `대변 ${counts.poopCount}회, 소변 ${counts.peeCount}회`
}

function getDiaperBarPct(count: number, maxDiaper: number): number {
  if (maxDiaper <= 0 || count <= 0) return 0
  return Math.max(8, Math.round((count / maxDiaper) * 100))
}

function getHorizontalBarPct(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0
  return Math.max(10, Math.round((value / max) * 100))
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function formatLocalTimeHHMM(ms: number): string {
  const d = new Date(ms)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function formatWeekRangeLabel(startMs: number): string {
  const start = new Date(startMs)
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
  return `${start.getMonth() + 1}.${pad2(start.getDate())} ~ ${end.getMonth() + 1}.${pad2(end.getDate())}`
}

interface BucketEventItem {
  id: string
  ms: number
  timeText: string
  label: string
  kindClass: 'intake' | 'poop' | 'pee' | 'both'
  isMissing: boolean
}

function formatFeedingMethodLabel(method: string): string {
  if (method === 'formula') return '분유'
  if (method === 'pumped') return '유축유'
  if (method === 'breast_left') return '직수(왼)'
  if (method === 'breast_right') return '직수(오른)'
  if (method === 'breast_both') return '직수(양쪽)'
  return '직수'
}

function toBucketEventItem(entry: CareEntry, ms: number, index: number): BucketEventItem {
  const endMs = feedingEndMs(entry)
  const timeText = endMs === null ? formatLocalTimeHHMM(ms) : `${formatLocalTimeHHMM(ms)}~${formatLocalTimeHHMM(endMs)}`
  if (entry.kind === 'feeding') {
    const methodLabel = formatFeedingMethodLabel(entry.method)
    if (entry.method === 'formula' || entry.method === 'pumped') {
      const amountMl = entry.amountMl
      const hasAmount = typeof amountMl === 'number' && Number.isFinite(amountMl) && amountMl > 0
      return {
        id: `${ms}-f-${index}`,
        ms,
        timeText,
        label: hasAmount ? `${methodLabel} ${round1(amountMl)} mL` : `${methodLabel} (용량 누락)`,
        kindClass: 'intake',
        isMissing: !hasAmount,
      }
    }
    const durationMin = feedingDurationMin(entry)
    const hasDuration = durationMin !== undefined
    return {
      id: `${ms}-f-${index}`,
      ms,
      timeText,
      label: hasDuration ? `${methodLabel} ${round1(durationMin)}분` : `${methodLabel} (시간 누락)`,
      kindClass: 'intake',
      isMissing: !hasDuration,
    }
  }
  if (entry.diaperType === 'both') {
    return {
      id: `${ms}-d-${index}`,
      ms,
      timeText,
      label: '대변 · 소변',
      kindClass: 'both',
      isMissing: false,
    }
  }
  if (entry.diaperType === 'poop') {
    return {
      id: `${ms}-d-${index}`,
      ms,
      timeText,
      label: '대변',
      kindClass: 'poop',
      isMissing: false,
    }
  }
  return {
    id: `${ms}-d-${index}`,
    ms,
    timeText,
    label: '소변',
    kindClass: 'pee',
    isMissing: false,
  }
}

function getPeriodColumnTitle(period: AnalyticsPeriod): string {
  if (period === 'hour') return '시간'
  if (period === 'day') return '날짜'
  if (period === 'week') return '주간'
  return '월'
}

function renderDiaperCell(counts: AnalyticsCounts, kind: 'poop' | 'pee') {
  if (counts.diaperCount === 0) {
    return <span className="an-empty-cell" title="기록 없음">—</span>
  }
  const value = kind === 'poop' ? counts.poopCount : counts.peeCount
  return <span>{value}회</span>
}

export function Analytics({
  entries,
  now,
  profile,
  weights,
  pumps = [],
  onSaveWeight,
  onDeleteWeight,
  onToggleEligibility,
  pattern,
  growth,
}: {
  entries: CareEntry[]
  now: Date
  profile?: Profile
  weights?: readonly WeightRecord[]
  pumps?: readonly PumpRecord[]
  onSaveWeight?: (id: string, entry: WeightEntry) => void
  onDeleteWeight?: (id: string) => void
  onToggleEligibility?: (eligible: boolean) => void
  pattern?: ReactNode
  growth?: ReactNode
}) {
  const [viewMode, setViewMode] = useState<AnalyticsViewMode>('simple')
  const [period, setPeriod] = useState<AnalyticsPeriod>('hour')
  const [simpleMetric, setSimpleMetric] = useState<IntakeMetric>('count')
  const [intakeMetric, setIntakeMetric] = useState<IntakeMetric>('ml')
  const [anchor, setAnchor] = useState<Date>(() => startOfLocalDay(now))
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [showTable, setShowTable] = useState<boolean>(false)

  const effectiveAnchor = useMemo(() => clampAnchorToNow(anchor, now), [anchor, now])
  const summary = useMemo(() => buildAnalytics(entries, period, effectiveAnchor), [entries, period, effectiveAnchor])

  const intakeStates = useMemo(
    () => summary.buckets.map((b) => getIntakeCellState(b, intakeMetric)),
    [summary.buckets, intakeMetric]
  )

  const nonEmptyBuckets = useMemo(
    () => summary.buckets.filter((b) => b.feedingCount > 0 || b.diaperCount > 0),
    [summary.buckets]
  )

  const simpleIntakeStates = useMemo(
    () => nonEmptyBuckets.map((b) => getIntakeCellState(b, simpleMetric)),
    [nonEmptyBuckets, simpleMetric]
  )

  const totalMlState = useMemo(() => getIntakeCellState(summary.totals, 'ml'), [summary.totals])
  const totalMinState = useMemo(() => getIntakeCellState(summary.totals, 'min'), [summary.totals])
  const perFeeding = useMemo(
    () => summarizePerFeeding(entries, summary.rangeStartMs, summary.rangeEndMs, now.getTime()),
    [entries, summary.rangeStartMs, summary.rangeEndMs, now]
  )

  const maxIntake = useMemo(() => {
    let max = 0
    for (const s of intakeStates) {
      if (s.value > max) max = s.value
    }
    return max
  }, [intakeStates])

  const aapBarRef = useMemo(
    () => intakeMetric === 'ml'
      ? resolveAapGraphRef({ period, metric: 'ml', buckets: summary.buckets, anchor: effectiveAnchor, now, profile, weights, dayTotalMl: summary.totals.bottleMl })
      : { kind: 'none' as const },
    [intakeMetric, period, summary.buckets, summary.totals.bottleMl, effectiveAnchor, now, profile, weights]
  )
  const barChartMaxIntake = useMemo(() => {
    const aapVal = aapBarRef.kind === 'line' ? aapBarRef.latestValue : aapBarRef.kind === 'band' ? aapBarRef.max : 0
    return Math.max(maxIntake, aapVal)
  }, [maxIntake, aapBarRef])

  const maxSimpleIntake = useMemo(() => {
    let max = 0
    for (const s of simpleIntakeStates) {
      if (s.value > max) max = s.value
    }
    return max
  }, [simpleIntakeStates])

  const maxDiaper = useMemo(() => {
    let max = 0
    for (const b of summary.buckets) {
      if (b.poopCount > max) max = b.poopCount
      if (b.peeCount > max) max = b.peeCount
    }
    return max
  }, [summary.buckets])

  const eventsByBucketKey = useMemo(() => {
    const map = new Map<string, BucketEventItem[]>()
    if (period !== 'hour') return map
    entries.forEach((entry, idx) => {
      const ms = Date.parse(entry.time)
      if (!Number.isFinite(ms) || ms < summary.rangeStartMs || ms >= summary.rangeEndMs) return
      const hourBucket = summary.buckets[new Date(ms).getHours()]
      if (!hourBucket) return
      const list = map.get(hourBucket.key)
      const item = toBucketEventItem(entry, ms, idx)
      if (list) {
        list.push(item)
      } else {
        map.set(hourBucket.key, [item])
      }
    })
    for (const list of map.values()) {
      list.sort((a, b) => a.ms - b.ms)
    }
    return map
  }, [entries, period, summary])

  const isDense = summary.buckets.length >= 24
  const isAllEmpty = summary.totals.feedingCount === 0 && summary.totals.diaperCount === 0

  const atNow = isSamePeriod(effectiveAnchor, now, period)
  const canGoNext = canStepForward(effectiveAnchor, period, now)
  const periodMeta = useMemo(
    () => getPeriodDisplay(effectiveAnchor, period, now, summary),
    [effectiveAnchor, period, now, summary]
  )
  const metricMeta = METRIC_OPTIONS.find((m) => m.id === intakeMetric) ?? METRIC_OPTIONS[0]
  const simpleMetricMeta = SIMPLE_METRIC_OPTIONS.find((m) => m.id === simpleMetric) ?? SIMPLE_METRIC_OPTIONS[0]
  const colsStyle = { ['--cols' as string]: summary.buckets.length } as CSSProperties

  const selectedBucket = useMemo(
    () => summary.buckets.find((b) => b.key === selectedKey) ?? null,
    [summary.buckets, selectedKey]
  )

  const handlePeriodChange = (next: AnalyticsPeriod) => {
    setPeriod(next)
    setSelectedKey(null)
    setExpandedKey(null)
  }

  const handleStep = (delta: number) => {
    if (delta > 0 && !canGoNext) return
    setAnchor((prev) => clampAnchorToNow(shiftAnchorDate(clampAnchorToNow(prev, now), period, delta), now))
    setSelectedKey(null)
    setExpandedKey(null)
  }

  const handleDateChange = (raw: string) => {
    const parsed = parseLocalDateInput(raw)
    if (!parsed) return
    setAnchor(clampAnchorToNow(parsed, now))
    setSelectedKey(null)
    setExpandedKey(null)
  }

  const handleResetNow = () => {
    setAnchor(startOfLocalDay(now))
    setSelectedKey(null)
    setExpandedKey(null)
  }

  const maxDateValue = toLocalDateInputValue(startOfLocalDay(now))

  return (
    <section className="analytics" aria-label="돌봄 분석">
      {period === 'hour' && pattern}
      <div className="an-card an-controls">
        <div className="an-seg" role="group" aria-label="집계 기간 단위">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="an-seg-btn"
              aria-pressed={period === opt.id}
              onClick={() => handlePeriodChange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="an-nav">
          <button
            type="button"
            className="an-step-btn"
            aria-label={periodMeta.prevLabel}
            onClick={() => handleStep(-1)}
          >
            <ChevronLeft size={20} aria-hidden="true" />
            <span className="an-step-text">이전</span>
          </button>

          <label className="an-date-trigger">
            <Calendar size={15} aria-hidden="true" />
            <span className="an-date-label">{periodMeta.primaryLabel}</span>
            {periodMeta.badge && <span className="an-today-badge">{periodMeta.badge}</span>}
            <input
              type="date"
              className="an-date-input"
              aria-label="기준 날짜 선택"
              value={toLocalDateInputValue(effectiveAnchor)}
              max={maxDateValue}
              onChange={(e) => handleDateChange(e.target.value)}
            />
          </label>

          <button
            type="button"
            className="an-step-btn"
            disabled={!canGoNext}
            aria-label={periodMeta.nextLabel}
            onClick={() => handleStep(1)}
          >
            <span className="an-step-text">다음</span>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="an-range-row">
          <p className="an-range-title">{periodMeta.subtitle}</p>
          <button
            type="button"
            className="an-today-btn"
            disabled={atNow}
            aria-label="오늘로 이동"
            onClick={handleResetNow}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>오늘</span>
          </button>
        </div>
      </div>

      <div className="an-kpis" aria-label="기간 합계 요약">
        <div className="an-kpi">
          <span className="an-kpi-label">수유 횟수</span>
          <span className="an-kpi-val">
            {summary.totals.feedingCount > 0 ? `${summary.totals.feedingCount}회` : '—'}
          </span>
          <span className="an-kpi-sub">
            {summary.totals.feedingCount > 0
              ? [
                  ['혼합', summary.totals.mixedCount],
                  ['분유', summary.totals.formulaCount - summary.totals.mixedCount],
                  ['유축유', summary.totals.pumpedCount - summary.totals.mixedCount],
                  ['직수', summary.totals.breastCount],
                ].filter(([, count]) => Number(count) > 0).map(([label, count]) => `${label} ${count}회`).join(' · ')
              : '기록 없음'}
          </span>
        </div>

        <div className="an-kpi">
          <span className="an-kpi-label">
            <Droplets size={12} aria-hidden="true" />
            젖병 섭취 합계
          </span>
          <span className="an-kpi-val">
            {totalMlState.status === 'empty' || totalMlState.status === 'none'
              ? '—'
              : totalMlState.status === 'missing'
                ? '누락'
                : `${totalMlState.value} mL`}
          </span>
          <span className="an-kpi-sub">
            {totalMlState.status === 'empty' || totalMlState.status === 'none'
              ? '기록 없음'
              : totalMlState.missingCount > 0
                ? `분유 ${round1(summary.totals.formulaMl)} mL · 유축유 ${round1(summary.totals.pumpedMl)} mL · 누락 ${totalMlState.missingCount}건`
                : `분유 ${round1(summary.totals.formulaMl)} mL · 유축유 ${round1(summary.totals.pumpedMl)} mL`}
          </span>
        </div>

        <div className="an-kpi an-kpi-wide">
          <div className="an-kpi-wide-main">
            <span className="an-kpi-label">
              <Droplets size={12} aria-hidden="true" />
              1회 수유량 (평균)
            </span>
            <span className="an-kpi-val">
              {perFeeding.avgMl !== null
                ? `${perFeeding.avgMl} mL`
                : perFeeding.missingCount > 0
                  ? '누락'
                  : '—'}
            </span>
            <span className="an-kpi-sub">
              {perFeeding.count > 0
                ? `젖병 ${perFeeding.count}회 기준${perFeeding.missingCount > 0 ? ` · 누락 ${perFeeding.missingCount}건 제외` : ''}`
                : perFeeding.missingCount > 0
                  ? `용량 미입력 ${perFeeding.missingCount}건`
                  : '기록 없음'}
            </span>
          </div>
          {perFeeding.count >= 2 && perFeeding.minMl !== null && perFeeding.maxMl !== null && (
            <span className="an-kpi-range">
              최소 {perFeeding.minMl} · 최대 {perFeeding.maxMl} mL
            </span>
          )}
        </div>

        <div className="an-kpi">
          <span className="an-kpi-label">
            <Clock size={12} aria-hidden="true" />
            직수 시간
          </span>
          <span className="an-kpi-val">
            {totalMinState.status === 'empty' || totalMinState.status === 'none'
              ? '—'
              : totalMinState.status === 'missing'
                ? '누락'
                : `${totalMinState.value}분`}
          </span>
          <span className="an-kpi-sub">
            {totalMinState.status === 'empty' || totalMinState.status === 'none'
              ? '기록 없음'
              : totalMinState.missingCount > 0
                ? `${summary.totals.breastCount}회 중 ${totalMinState.missingCount}건 누락`
                : `${summary.totals.breastCount}회 합산`}
          </span>
        </div>

        <div className="an-kpi">
          <span className="an-kpi-label">대변 · 소변</span>
          {summary.totals.diaperCount > 0 ? (
            <div className="an-kpi-diaper-pair">
              <span className="an-kpi-diaper-item">
                <span className="an-kpi-diaper-tag poop">대변</span>
                <span className="an-kpi-diaper-num">{summary.totals.poopCount}회</span>
              </span>
              <span className="an-kpi-diaper-item">
                <span className="an-kpi-diaper-tag pee">소변</span>
                <span className="an-kpi-diaper-num">{summary.totals.peeCount}회</span>
              </span>
            </div>
          ) : (
            <span className="an-kpi-val">—</span>
          )}
          <span className="an-kpi-sub">
            {summary.totals.diaperCount > 0
              ? `총 ${summary.totals.diaperCount}건${
                  summary.totals.bothCount > 0 ? ` (둘 다 ${summary.totals.bothCount}건)` : ''
                }`
              : '기록 없음'}
          </span>
        </div>
      </div>

      <CareTrend
        key={summary.rangeStartMs + ':' + period}
        buckets={summary.buckets}
        period={period}
        anchor={effectiveAnchor}
        now={now}
        profile={profile}
        weights={weights}
        dayTotalMl={summary.totals.bottleMl}
      />

      {period === 'hour' && (
        <FormulaComparison
          entries={entries}
          selectedDay={effectiveAnchor}
          now={now}
          profile={profile}
          weights={weights}
          onSaveWeight={onSaveWeight}
          onDeleteWeight={onDeleteWeight}
          onToggleEligibility={onToggleEligibility}
        />
      )}

      <PumpAnalytics
        pumps={pumps}
        period={period}
        anchor={effectiveAnchor}
        now={now}
      />

      <div className="an-card" role="region" aria-label={viewMode === 'simple' ? '수유 및 배변 한눈에 보기' : '섭취와 대변·소변 비교 막대 차트'}>
        <div className="an-view-head">
          <h2 className="an-section-title">
            {viewMode === 'simple' ? '기록 한눈에 보기' : '섭취 · 대변·소변 비교'}
          </h2>
          <div className="an-view-seg" role="group" aria-label="차트 보기 방식">
            {VIEW_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="an-view-btn"
                aria-pressed={viewMode === opt.id}
                onClick={() => setViewMode(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {viewMode === 'simple' ? (
          <div className="an-simple">
            <div className="an-simple-toolbar">
              <span className="an-simple-toolbar-label" id="an-simple-metric-label">
                수유 표시
              </span>
              <div className="an-simple-metric-seg" role="group" aria-labelledby="an-simple-metric-label">
                {SIMPLE_METRIC_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="an-simple-metric-btn"
                    aria-pressed={simpleMetric === opt.id}
                    onClick={() => setSimpleMetric(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {nonEmptyBuckets.length === 0 ? (
              <div className="an-empty-state" role="status">
                <AlertCircle size={20} className="an-empty-icon" aria-hidden="true" />
                <p className="an-empty-title">이 기간에 기록이 아직 없어요</p>
                <p className="an-empty-desc">
                  날짜를 바꾸거나 위에서 1주·8주·1년 기간을 선택해 기록을 확인해 보세요.
                </p>
              </div>
            ) : (
              <>
                <div className="an-simple-cols-head" aria-hidden="true">
                  <span className="an-simple-col-title is-time">{getPeriodColumnTitle(period)}</span>
                  <span className="an-simple-col-title">
                    <span className="an-col-dot intake" />
                    수유
                  </span>
                  <span className="an-simple-col-title">
                    <span className="an-col-dot poop" />
                    대변
                  </span>
                  <span className="an-simple-col-title">
                    <span className="an-col-dot pee" />
                    소변
                  </span>
                </div>

                <div className="an-simple-list">
                  {nonEmptyBuckets.map((bucket, idx) => {
                    const state = simpleIntakeStates[idx]
                    const isExpanded = expandedKey === bucket.key
                    const intakePct = getHorizontalBarPct(state.value, maxSimpleIntake)
                    const poopPct = getHorizontalBarPct(bucket.poopCount, maxDiaper)
                    const peePct = getHorizontalBarPct(bucket.peeCount, maxDiaper)
                    const intakeDesc = formatIntakeText(state, simpleMetric)
                    const missDesc = state.missingCount > 0 ? ` (누락 ${state.missingCount}건)` : ''
                    const bucketEvents = eventsByBucketKey.get(bucket.key) ?? []

                    return (
                      <div key={bucket.key} className={`an-simple-item${isExpanded ? ' is-expanded' : ''}`}>
                        <button
                          type="button"
                          className="an-simple-row"
                          aria-expanded={isExpanded}
                          aria-label={`${bucket.label} 수유 ${intakeDesc}${missDesc}, ${formatDiaperAria(bucket)}`}
                          onClick={() => setExpandedKey((cur) => (cur === bucket.key ? null : bucket.key))}
                        >
                          <span className="an-simple-time">
                            <span className="an-simple-time-text">{bucket.label}</span>
                            {isExpanded ? (
                              <ChevronUp size={14} className="an-simple-chevron" aria-hidden="true" />
                            ) : (
                              <ChevronDown size={14} className="an-simple-chevron" aria-hidden="true" />
                            )}
                          </span>

                          <span className="an-simple-cell">
                            {state.status === 'empty' ? (
                              <span className="an-simple-dash" aria-label="기록 없음">—</span>
                            ) : state.status === 'none' ? (
                              <span className="an-simple-absent">
                                <span className="an-simple-dash">—</span>
                                <span className="an-simple-absent-sub">
                                  {simpleMetric === 'ml'
                                    ? `직수 ${bucket.breastCount}회`
                                    : `젖병 수유 ${bucket.bottleCount}회`}
                                </span>
                              </span>
                            ) : state.status === 'missing' ? (
                              <span className="an-simple-metric-body">
                                <span className="an-simple-miss-text">누락</span>
                                <span className="an-simple-sub-tag">{state.missingCount}건 미입력</span>
                                <span className="an-hbar-track" aria-hidden="true">
                                  <span className="an-hbar missing" />
                                </span>
                              </span>
                            ) : (
                              <span className="an-simple-metric-body">
                                <span className="an-simple-val-line">
                                  <strong className="an-simple-num">{state.value}</strong>
                                  <span className="an-simple-unit">{simpleMetricMeta.unit}</span>
                                </span>
                                {state.status === 'partial' && (
                                  <span className="an-simple-partial-tag">+{state.missingCount}건 누락</span>
                                )}
                                <span className="an-hbar-track" aria-hidden="true">
                                  <span
                                    className={`an-hbar intake${state.status === 'partial' ? ' is-partial' : ''}`}
                                    style={{ width: `${intakePct}%` }}
                                  />
                                </span>
                              </span>
                            )}
                          </span>

                          <span className="an-simple-cell">
                            {bucket.poopCount === 0 ? (
                              <span className="an-simple-dash" aria-label="대변 없음">—</span>
                            ) : (
                              <span className="an-simple-metric-body">
                                <span className="an-simple-val-line">
                                  <strong className="an-simple-num">{bucket.poopCount}</strong>
                                  <span className="an-simple-unit">회</span>
                                </span>
                                <span className="an-hbar-track" aria-hidden="true">
                                  <span className="an-hbar poop" style={{ width: `${poopPct}%` }} />
                                </span>
                              </span>
                            )}
                          </span>

                          <span className="an-simple-cell">
                            {bucket.peeCount === 0 ? (
                              <span className="an-simple-dash" aria-label="소변 없음">—</span>
                            ) : (
                              <span className="an-simple-metric-body">
                                <span className="an-simple-val-line">
                                  <strong className="an-simple-num">{bucket.peeCount}</strong>
                                  <span className="an-simple-unit">회</span>
                                </span>
                                <span className="an-hbar-track" aria-hidden="true">
                                  <span className="an-hbar pee" style={{ width: `${peePct}%` }} />
                                </span>
                              </span>
                            )}
                          </span>
                        </button>

                        {isExpanded && (
                          <div className="an-simple-expand" role="region" aria-label={`${bucket.label} 상세 내역`}>
                            {period === 'week' && (
                              <div className="an-expand-period-note">
                                {formatWeekRangeLabel(bucket.startMs)} 주간 합계
                              </div>
                            )}

                            <div className="an-expand-chips">
                              {bucket.feedingCount > 0 ? (
                                <>
                                  {bucket.mixedCount > 0 && (
                                    <span className="an-expand-chip">혼합 수유 {bucket.mixedCount}회</span>
                                  )}
                                  {bucket.formulaCount > 0 && (
                                    <span className="an-expand-chip">
                                      분유{bucket.mixedCount === 0 ? ` ${bucket.formulaCount}회` : ''}
                                      {bucket.formulaMl > 0 ? ` · ${round1(bucket.formulaMl)} mL` : ''}
                                    </span>
                                  )}
                                  {bucket.pumpedCount > 0 && (
                                    <span className="an-expand-chip">
                                      유축유{bucket.mixedCount === 0 ? ` ${bucket.pumpedCount}회` : ''}
                                      {bucket.pumpedMl > 0 ? ` · ${round1(bucket.pumpedMl)} mL` : ''}
                                    </span>
                                  )}
                                  {bucket.breastCount > 0 && (
                                    <span className="an-expand-chip">
                                      직수 {bucket.breastCount}회
                                      {bucket.breastMin > 0 ? ` · ${round1(bucket.breastMin)}분` : ''}
                                    </span>
                                  )}
                                  {bucket.bottleMissingCount > 0 && (
                                    <span className="an-expand-chip is-warn">
                                      용량 누락 {bucket.bottleMissingCount}건
                                    </span>
                                  )}
                                  {bucket.breastMissingCount > 0 && (
                                    <span className="an-expand-chip is-warn">
                                      직수시간 누락 {bucket.breastMissingCount}건
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="an-expand-chip is-muted">수유 없음</span>
                              )}

                              {bucket.diaperCount > 0 ? (
                                <span className="an-expand-chip">
                                  대변 {bucket.poopCount}회 · 소변 {bucket.peeCount}회
                                  {bucket.bothCount > 0 ? ` (동시 ${bucket.bothCount}회)` : ''}
                                </span>
                              ) : (
                                <span className="an-expand-chip is-muted">대변·소변 없음</span>
                              )}
                            </div>

                            {period === 'hour' && bucketEvents.length > 0 && (
                              <ul className="an-event-list" aria-label={`${bucket.label} 실제 기록 시간`}>
                                {bucketEvents.map((ev) => (
                                  <li key={ev.id} className="an-event-item">
                                    <span className={`an-event-dot ${ev.kindClass}`} aria-hidden="true" />
                                    <span className="an-event-time">{ev.timeText}</span>
                                    <span className={`an-event-desc${ev.isMissing ? ' is-warn' : ''}`}>
                                      {ev.label}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                <p className="an-simple-foot">
                  행 선택 시 세부 내역 표시{maxDiaper > 0 ? ` · 대변·소변 막대 동일 기준(최대 ${maxDiaper}회)` : ''} · — 기록 없음
                </p>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="an-chart-head">
              <span className="an-graph-sublabel">섭취 지표</span>
              <div className="an-metric-tabs" role="group" aria-label="섭취 지표 선택">
                {METRIC_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="an-metric-btn"
                    aria-pressed={intakeMetric === opt.id}
                    onClick={() => setIntakeMetric(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {isAllEmpty && (
              <div className="an-empty-inline" role="status">
                <AlertCircle size={15} aria-hidden="true" />
                <span>이 기간에 기록된 수유·배변이 없어 막대가 비어 있어요. 날짜나 기간 단위를 바꿔 보세요.</span>
              </div>
            )}

            <div className="an-panel" role="group" aria-label={`섭취 지표 (${metricMeta.label})`}>
              <div className="an-axis-meta">
                <span>
                  {intakeMetric === 'ml'
                    ? '젖병 수유 (mL)'
                    : intakeMetric === 'min'
                      ? '직수 시간 (분)'
                      : '수유 횟수 (회)'}
                </span>
                <span>최대 {barChartMaxIntake > 0 ? `${barChartMaxIntake}${metricMeta.unit}` : '0'}</span>
              </div>

              <div className={`an-bars-grid${isDense ? ' is-dense' : ''}`} style={colsStyle}>
                {aapBarRef.kind === 'line' && barChartMaxIntake > 0 && (() => {
                  const aapPct = Math.min(96, Math.round((aapBarRef.latestValue / barChartMaxIntake) * 100))
                  return (
                    <span
                      className="an-bar-aap-line"
                      data-high={aapPct > 78}
                      style={{ bottom: `${aapPct}%` }}
                      aria-hidden="true"
                    >
                      <b>AAP {aapBarRef.latestValue}mL</b>
                    </span>
                  )
                })()}
                {summary.buckets.map((bucket, idx) => {
                  const state = intakeStates[idx]
                  const pct = barChartMaxIntake > 0 && state.value > 0 ? Math.max(6, Math.round((state.value / barChartMaxIntake) * 100)) : 0
                  const isSelected = selectedKey === bucket.key
                  const intakeDesc = formatIntakeText(state, intakeMetric)
                  const missDesc = state.missingCount > 0 ? ` (누락 ${state.missingCount}건)` : ''
                  return (
                    <button
                      key={bucket.key}
                      type="button"
                      className="an-col-btn"
                      aria-pressed={isSelected}
                      aria-label={`${bucket.label} 섭취 ${intakeDesc}${missDesc}, ${formatDiaperAria(bucket)}`}
                      onClick={() => setSelectedKey((cur) => (cur === bucket.key ? null : bucket.key))}
                    >
                      <span className="an-bar-track">
                        {state.status === 'partial' && <span className="an-miss-dot" aria-hidden="true" />}
                        {state.status === 'missing' ? (
                          <span className="an-bar missing-only" />
                        ) : pct > 0 ? (
                          <span className="an-bar intake" style={{ height: `${pct}%` }} />
                        ) : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="an-panel" role="group" aria-label="대변·소변 횟수 차트">
              <div className="an-axis-meta">
                <span>대변·소변 횟수 (둘 다 포함)</span>
                <span>최대 {maxDiaper > 0 ? `${maxDiaper}회` : '0'}</span>
              </div>

              <div className={`an-bars-grid${isDense ? ' is-dense' : ''}`} style={colsStyle}>
                {summary.buckets.map((bucket) => {
                  const poopPct = getDiaperBarPct(bucket.poopCount, maxDiaper)
                  const peePct = getDiaperBarPct(bucket.peeCount, maxDiaper)
                  const isSelected = selectedKey === bucket.key
                  return (
                    <button
                      key={bucket.key}
                      type="button"
                      className="an-col-btn"
                      aria-pressed={isSelected}
                      aria-label={`${bucket.label} ${formatDiaperAria(bucket)}`}
                      onClick={() => setSelectedKey((cur) => (cur === bucket.key ? null : bucket.key))}
                    >
                      <span className="an-bar-track an-bar-track-pair">
                        <span className="an-bar-slot">
                          {poopPct > 0 ? <span className="an-bar poop" style={{ height: `${poopPct}%` }} /> : null}
                        </span>
                        <span className="an-bar-slot">
                          {peePct > 0 ? <span className="an-bar pee" style={{ height: `${peePct}%` }} /> : null}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>

              <div className={`an-x-grid${isDense ? ' is-dense' : ''}`} style={colsStyle} aria-hidden="true">
                {summary.buckets.map((bucket, idx) => (
                  <span
                    key={bucket.key}
                    className={`an-x-tick${selectedKey === bucket.key ? ' is-selected' : ''}`}
                  >
                    {shouldShowTick(period, idx) ? bucket.shortLabel : ''}
                  </span>
                ))}
              </div>
            </div>

            <div className="an-legend">
              <span className="an-legend-item">
                <span className="an-swatch intake" />
                섭취
              </span>
              <span className="an-legend-item">
                <span className="an-swatch poop" />
                대변
              </span>
              <span className="an-legend-item">
                <span className="an-swatch pee" />
                소변
              </span>
              <span className="an-legend-item">
                <span className="an-swatch missing" />
                수유량·시간 누락
              </span>
              <span className="an-legend-item">빈 칸 — 기록 없음</span>
            </div>

            {selectedBucket ? (
              <div className="an-detail" role="status">
                <strong>{selectedBucket.label}</strong>
                {' · '}
                {selectedBucket.feedingCount === 0 && selectedBucket.diaperCount === 0
                  ? '기록 없음'
                  : `수유 ${selectedBucket.feedingCount}회 · 젖병 수유 ${formatIntakeText(
                      getIntakeCellState(selectedBucket, 'ml'),
                      'ml'
                    )}${selectedBucket.bottleMissingCount > 0 ? ` (누락 ${selectedBucket.bottleMissingCount})` : ''} · 직수 ${formatIntakeText(
                      getIntakeCellState(selectedBucket, 'min'),
                      'min'
                    )}${selectedBucket.breastMissingCount > 0 ? ` (누락 ${selectedBucket.breastMissingCount})` : ''} · 대변 ${
                      selectedBucket.diaperCount === 0 ? '—' : `${selectedBucket.poopCount}회`
                    } · 소변 ${selectedBucket.diaperCount === 0 ? '—' : `${selectedBucket.peeCount}회`}${
                      selectedBucket.bothCount > 0 ? ` (둘 다 ${selectedBucket.bothCount})` : ''
                    }`}
              </div>
            ) : (
              <div className="an-detail">
                <AlertCircle size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} aria-hidden="true" />
                막대를 누르면 해당 구간의 세부 수치를 볼 수 있어요.
              </div>
            )}
          </>
        )}
      </div>

      <div className="an-card" role="region" aria-label="구간별 상세 표">
        <button
          type="button"
          className="an-collapse-btn"
          aria-expanded={showTable}
          aria-controls="an-full-table-panel"
          onClick={() => setShowTable((prev) => !prev)}
        >
          <span className="an-collapse-title-wrap">
            <span className="an-section-title">구간별 기록표</span>
            <span className="an-collapse-meta">전체 {summary.buckets.length}개 구간</span>
          </span>
          <span className="an-collapse-action">
            <span>{showTable ? '접기' : '펼치기'}</span>
            {showTable ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
          </span>
        </button>

        {showTable && (
          <div id="an-full-table-panel" className="an-collapse-body">
            <span className="an-sub-note">— 기록 없음 · 누락: 미입력 · 대변 괄호: 동시 소변</span>

            <div className="an-table-wrap">
              <table className="an-table">
                <caption className="sr-only">구간별 수유, 젖병 수유, 직수, 대변, 소변 합계표</caption>
                <thead>
                  <tr>
                    <th scope="col">구간</th>
                    <th scope="col">수유</th>
                    <th scope="col">젖병 수유</th>
                    <th scope="col">직수</th>
                    <th scope="col">대변</th>
                    <th scope="col">소변</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.buckets.map((bucket) => {
                    const isEmptyRow = bucket.feedingCount === 0 && bucket.diaperCount === 0
                    const mlState = getIntakeCellState(bucket, 'ml')
                    const minState = getIntakeCellState(bucket, 'min')
                    return (
                      <tr
                        key={bucket.key}
                        className={`${isEmptyRow ? 'is-empty-row' : ''}${
                          selectedKey === bucket.key ? ' is-selected-row' : ''
                        }`.trim()}
                      >
                        <th scope="row">{bucket.label}</th>
                        <td>
                          {bucket.feedingCount > 0 ? (
                            `${bucket.feedingCount}회`
                          ) : (
                            <span className="an-empty-cell">—</span>
                          )}
                        </td>
                        <td>{renderMeasureCell(mlState, ' mL')}</td>
                        <td>{renderMeasureCell(minState, '분')}</td>
                        <td>
                          {renderDiaperCell(bucket, 'poop')}
                          {bucket.bothCount > 0 && <span className="an-sub-note">({bucket.bothCount})</span>}
                        </td>
                        <td>{renderDiaperCell(bucket, 'pee')}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">합계</th>
                    <td>{summary.totals.feedingCount > 0 ? `${summary.totals.feedingCount}회` : '—'}</td>
                    <td>{renderMeasureCell(totalMlState, ' mL')}</td>
                    <td>{renderMeasureCell(totalMinState, '분')}</td>
                    <td>
                      {renderDiaperCell(summary.totals, 'poop')}
                      {summary.totals.bothCount > 0 && (
                        <span className="an-sub-note">({summary.totals.bothCount})</span>
                      )}
                    </td>
                    <td>{renderDiaperCell(summary.totals, 'pee')}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </div>
      {growth}
    </section>
  )
}
