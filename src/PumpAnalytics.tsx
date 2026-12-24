import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { AlertCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { round1, type AnalyticsPeriod } from './lib/analytics'
import {
  buildPumpAnalytics,
  formatPumpAmount,
  formatPumpDateTime,
  getPumpCellState,
  type PumpBucketStats,
  type PumpCellState,
  type PumpMetric,
  type PumpRecord,
} from './lib/pumps'

const PUMP_METRIC_OPTIONS: readonly { id: PumpMetric; label: string; unit: string }[] = [
  { id: 'ml', label: 'mL', unit: ' mL' },
  { id: 'count', label: '회', unit: '회' },
]

function shouldShowTick(period: AnalyticsPeriod, index: number): boolean {
  if (period === 'hour') return index === 0 || index === 6 || index === 12 || index === 18 || index === 23
  if (period === 'week') return index % 2 === 0 || index === 7
  return true
}

function formatPumpCellText(state: PumpCellState, metric: PumpMetric): string {
  if (state.status === 'empty') return '—'
  if (state.status === 'missing') return '용량 미입력'
  if (metric === 'count') return `${state.value}회`
  if (state.status === 'partial') return `${state.value} mL (+${state.missingCount}건 미입력)`
  return `${state.value} mL`
}

function periodBadgeLabel(period: AnalyticsPeriod): string {
  if (period === 'hour') return '시간대별'
  if (period === 'day') return '일별'
  if (period === 'week') return '8주간'
  return '월별'
}

export function PumpAnalytics({
  pumps,
  period,
  anchor,
  now,
}: {
  pumps: readonly PumpRecord[]
  period: AnalyticsPeriod
  anchor: Date
  now: Date
}) {
  const [metric, setMetric] = useState<PumpMetric>('ml')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [showDetails, setShowDetails] = useState(false)

  const summary = useMemo(
    () => buildPumpAnalytics(pumps, period, anchor),
    [pumps, period, anchor]
  )

  useEffect(() => {
    setSelectedKey(null)
  }, [period, summary.rangeStartMs])

  const cellStates = useMemo(
    () => summary.buckets.map((b) => getPumpCellState(b, metric)),
    [summary.buckets, metric]
  )

  const totalMlState = useMemo(() => getPumpCellState(summary.totals, 'ml'), [summary.totals])

  const maxValue = useMemo(() => {
    let max = 0
    for (const s of cellStates) {
      if (s.value > max) max = s.value
    }
    return max
  }, [cellStates])

  const hasExplicitZero = useMemo(
    () => metric === 'ml' && cellStates.some((s) => s.status === 'ok' && s.value === 0),
    [metric, cellStates]
  )

  const nonEmptyBuckets = useMemo(
    () => summary.buckets.filter((b) => b.count > 0),
    [summary.buckets]
  )

  const selectedBucket: PumpBucketStats | null = useMemo(
    () => summary.buckets.find((b) => b.key === selectedKey) ?? null,
    [summary.buckets, selectedKey]
  )

  const isDense = summary.buckets.length >= 24
  const colsStyle = { ['--cols' as string]: summary.buckets.length } as CSSProperties
  const metricMeta = PUMP_METRIC_OPTIONS.find((opt) => opt.id === metric) ?? PUMP_METRIC_OPTIONS[0]

  return (
    <div className="an-card pm-analytics" role="region" aria-label="유축 통계">
      <div className="an-view-head">
        <div className="pm-an-title-wrap">
          <h2 className="an-section-title">유축 통계</h2>
          <span className="an-collapse-meta">{periodBadgeLabel(period)}</span>
        </div>

        <div className="an-metric-tabs" role="group" aria-label="유축 지표 선택">
          {PUMP_METRIC_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="an-metric-btn"
              aria-pressed={metric === opt.id}
              onClick={() => setMetric(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pm-an-kpis" aria-label="유축 기간 합계">
        <div className="pm-an-kpi">
          <span className="an-kpi-label">유축 횟수</span>
          <span className="an-kpi-val">
            {summary.totals.count > 0 ? `${summary.totals.count}회` : '—'}
          </span>
          <span className="an-kpi-sub">
            {summary.totals.count > 0
              ? summary.totals.missingCount > 0
                ? `용량 입력 ${summary.totals.measuredCount}건`
                : '수유 섭취와 별도 집계'
              : '기록 없음'}
          </span>
        </div>

        <div className="pm-an-kpi">
          <span className="an-kpi-label">총 유축량</span>
          <span className="an-kpi-val">
            {totalMlState.status === 'empty'
              ? '—'
              : totalMlState.status === 'missing'
                ? '미입력'
                : `${totalMlState.value} mL`}
          </span>
          <span className="an-kpi-sub">
            {totalMlState.status === 'empty'
              ? '기록 없음'
              : totalMlState.status === 'missing'
                ? `${totalMlState.missingCount}건 용량 미입력`
                : totalMlState.status === 'partial'
                  ? `회당 평균 ${round1(totalMlState.value / totalMlState.measuredCount)} mL · 누락 ${totalMlState.missingCount}건`
                  : `회당 평균 ${round1(totalMlState.value / totalMlState.measuredCount)} mL`}
          </span>
        </div>
      </div>

      {summary.totals.count === 0 && (
        <div className="an-empty-inline" role="status">
          <AlertCircle size={15} aria-hidden="true" />
          <span>이 기간에 유축 기록이 없어요.</span>
        </div>
      )}

      <div className="an-panel" role="group" aria-label={`유축 ${metricMeta.label} 막대 그래프`}>
        <div className="an-axis-meta">
          <span>{metric === 'ml' ? '유축량 (mL)' : '유축 횟수 (회)'}</span>
          <span>
            최대{' '}
            {maxValue > 0
              ? `${maxValue}${metricMeta.unit}`
              : hasExplicitZero
                ? '0 mL'
                : '0'}
          </span>
        </div>

        <div className={`an-bars-grid${isDense ? ' is-dense' : ''}`} style={colsStyle}>
          {summary.buckets.map((bucket, idx) => {
            const state = cellStates[idx]
            const pct =
              maxValue > 0 && state.value > 0
                ? Math.max(6, Math.round((state.value / maxValue) * 100))
                : 0
            const isSelected = selectedKey === bucket.key
            const desc = formatPumpCellText(state, metric)
            return (
              <button
                key={bucket.key}
                type="button"
                className="an-col-btn"
                aria-pressed={isSelected}
                aria-label={`${bucket.label} 유축 ${bucket.count}회 · ${desc}`}
                onClick={() => setSelectedKey((cur) => (cur === bucket.key ? null : bucket.key))}
              >
                <span className="an-bar-track">
                  {state.status === 'partial' && <span className="an-miss-dot" aria-hidden="true" />}
                  {state.status === 'missing' ? (
                    <span className="an-bar missing-only" />
                  ) : state.status === 'ok' && metric === 'ml' && state.value === 0 ? (
                    <span className="an-bar pm-bar-zero" />
                  ) : pct > 0 ? (
                    <span className="an-bar pm-bar" style={{ height: `${pct}%` }} />
                  ) : null}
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
          <span className="an-swatch pm-swatch" />
          유축
        </span>
        <span className="an-legend-item">
          <span className="an-swatch missing" />
          용량 미입력
        </span>
        <span className="an-legend-item">빈 칸 — 기록 없음</span>
      </div>

      {selectedBucket ? (
        <div className="an-detail" role="status">
          <div>
            <strong>{selectedBucket.label}</strong>
            {' · '}
            {selectedBucket.count === 0
              ? '기록 없음'
              : `유축 ${selectedBucket.count}회 · ${formatPumpCellText(
                  getPumpCellState(selectedBucket, 'ml'),
                  'ml'
                )}${
                  selectedBucket.measuredCount > 0
                    ? ` · 평균 ${round1(selectedBucket.totalMl / selectedBucket.measuredCount)} mL`
                    : ''
                }`}
          </div>
          {selectedBucket.events.length > 0 && (
            <ul className="an-event-list" aria-label={`${selectedBucket.label} 유축 상세`}>
              {selectedBucket.events.map((ev) => {
                const isMissing = ev.amountMl === undefined
                return (
                  <li key={ev.id} className="an-event-item">
                    <span className="an-event-dot pm-dot" aria-hidden="true" />
                    <span className="an-event-time">
                      {period === 'hour'
                        ? ev.timeText
                        : formatPumpDateTime(new Date(ev.ms).toISOString(), now)}
                    </span>
                    <span className={`an-event-desc${isMissing ? ' is-warn' : ''}`}>
                      {formatPumpAmount(ev.amountMl)}
                      {ev.note ? ` · ${ev.note}` : ''}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className="an-detail">
          <AlertCircle size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} aria-hidden="true" />
          막대를 누르면 해당 구간의 유축량·횟수 상세를 볼 수 있어요.
        </div>
      )}

      {nonEmptyBuckets.length > 0 && (
        <div className="pm-an-collapse-wrap">
          <button
            type="button"
            className="an-collapse-btn"
            aria-expanded={showDetails}
            onClick={() => setShowDetails((v) => !v)}
          >
            <span className="an-collapse-title-wrap">
              <span className="an-section-title">구간별 유축 내역</span>
              <span className="an-collapse-meta">
                {nonEmptyBuckets.length}개 구간 · {summary.totals.count}회
              </span>
            </span>
            <span className="an-collapse-action">
              <span>{showDetails ? '접기' : '펼치기'}</span>
              {showDetails ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </span>
          </button>

          {showDetails && (
            <div className="an-collapse-body">
              <ul className="pm-an-detail-list" aria-label="구간별 유축 상세 내역">
                {nonEmptyBuckets.map((bucket) => {
                  const mlState = getPumpCellState(bucket, 'ml')
                  return (
                    <li key={bucket.key} className="pm-an-detail-row">
                      <div className="pm-an-detail-head">
                        <strong>{bucket.label}</strong>
                        <span>
                          {bucket.count}회 · {formatPumpCellText(mlState, 'ml')}
                        </span>
                      </div>
                      {period === 'hour' && bucket.events.length > 0 && (
                        <div className="pm-an-detail-sub">
                          {bucket.events
                            .map((ev) => `${ev.timeText} ${formatPumpAmount(ev.amountMl)}`)
                            .join(' · ')}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
