import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, ExternalLink, Milk, SlidersHorizontal } from 'lucide-react'
import './formula.css'
import { WeightSection } from './WeightSection'
import { startOfLocalDay, toLocalDateInputValue } from './lib/analytics'
import { summarizeDayBottles, type DayBottleBreakdown } from './lib/careTrend'
import type { CareEntry } from './lib/care'
import {
  AAP_FIRST_WEEK_MAX_ML,
  AAP_FIRST_WEEK_MIN_ML,
  AAP_FORMULA_SOURCE_URL,
  AAP_USUAL_UPPER_ML,
  buildFormulaComparison,
  computeRawAapDailyMl,
  type FormulaComparisonResult,
} from './lib/formula'
import type { Profile } from './lib/merge'
import { formatWeightDate, type WeightEntry, type WeightRecord } from './lib/weights'

const ELIGIBILITY_LABEL = '만삭으로 태어나 분유만 먹고 있으며 생후 첫 주가 지났고 아직 이유식 전이에요'

function formatRightColumnHeading(selectedDate: string, isToday: boolean): string {
  if (isToday) return '우리 아기 오늘 먹인 양'
  const [, monthStr, dayStr] = selectedDate.split('-')
  return `${Number(monthStr)}월 ${Number(dayStr)}일 먹인 양`
}

function formatCardHeading(selectedDate: string, isToday: boolean): string {
  if (isToday) return '오늘 수유 · AAP 참고 비교'
  const [, monthStr, dayStr] = selectedDate.split('-')
  return `${Number(monthStr)}월 ${Number(dayStr)}일 수유 · AAP 참고 비교`
}

type SideAapRef = {
  referenceMl: number
  exceedsUpperRef: boolean
  perFeedMin: number
  perFeedMax: number
  weightKg: number
}

function LeftReferenceColumn({
  comparison,
  sideAap,
  isMixed,
  canEdit,
  onOpenAddWeight,
}: {
  comparison: FormulaComparisonResult
  sideAap: SideAapRef | null
  isMixed: boolean
  canEdit: boolean
  onOpenAddWeight: () => void
}) {
  const { mode, earliestWeight } = comparison

  if (sideAap) {
    return (
      <div className="fc-col fc-col-ref" aria-label="AAP 하루 참고 기준">
        <span className="fc-col-title">AAP 하루 참고</span>
        <strong className="fc-col-val">약 {sideAap.referenceMl} mL</strong>
        <span className="fc-col-perfeed">1회 약 {sideAap.perFeedMin}–{sideAap.perFeedMax} mL</span>
        <span className={`fc-col-badge${sideAap.exceedsUpperRef ? ' is-upper' : ''}`}>
          {sideAap.exceedsUpperRef
            ? '하루 통상 상한'
            : isMixed
              ? `분유 기준 · ${sideAap.weightKg}kg`
              : `체중 ${sideAap.weightKg}kg 기준`}
        </span>
      </div>
    )
  }

  if (mode === 'first_week') {
    return (
      <div className="fc-col fc-col-ref" aria-label="AAP 1회 참고 기준">
        <span className="fc-col-title">AAP 1회 참고</span>
        <strong className="fc-col-val is-range">
          {AAP_FIRST_WEEK_MIN_ML}–{AAP_FIRST_WEEK_MAX_ML} mL
        </strong>
        <span className="fc-col-badge">생후 첫 주</span>
        <span className="fc-col-sub">1회 상한 참고치 · 목표 아님</span>
      </div>
    )
  }

  if (mode === 'before_birth') {
    return (
      <div className="fc-col fc-col-ref is-placeholder" aria-label="AAP 하루 참고 기준">
        <span className="fc-col-title">AAP 하루 참고</span>
        <strong className="fc-col-placeholder">출산일 이전</strong>
        <span className="fc-col-sub">기준 미표시</span>
      </div>
    )
  }

  if (mode === 'over_six_months') {
    return (
      <div className="fc-col fc-col-ref is-placeholder" aria-label="AAP 하루 참고 기준">
        <span className="fc-col-title">AAP 하루 참고</span>
        <strong className="fc-col-placeholder">6개월 이후</strong>
        <span className="fc-col-sub">이유식 병행 시기</span>
      </div>
    )
  }

  if (mode === 'earlier_than_measured') {
    const earliestDate = earliestWeight ? formatWeightDate(earliestWeight.entry.time) : ''
    return (
      <div className="fc-col fc-col-ref is-placeholder" aria-label="AAP 하루 참고 기준">
        <span className="fc-col-title">AAP 하루 참고</span>
        <strong className="fc-col-placeholder">해당일 체중 없음</strong>
        <span className="fc-col-sub">
          {earliestDate ? `${earliestDate} 첫 기록 이전` : '이전 체중 기록 없음'}
        </span>
        {canEdit && (
          <button type="button" className="fc-col-cta" onClick={onOpenAddWeight}>
            체중 기록
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="fc-col fc-col-ref is-placeholder" aria-label="AAP 하루 참고 기준">
      <span className="fc-col-title">AAP 하루 참고</span>
      <strong className="fc-col-placeholder">체중 미등록</strong>
      <span className="fc-col-sub">체중을 입력하면 표시돼요</span>
      {canEdit && (
        <button type="button" className="fc-col-cta" onClick={onOpenAddWeight}>
          체중 입력
        </button>
      )}
    </div>
  )
}

function RightIntakeColumn({
  comparison,
  bottles,
  isToday,
}: {
  comparison: FormulaComparisonResult
  bottles: DayBottleBreakdown
  isToday: boolean
}) {
  const { day, mode } = comparison
  const title = formatRightColumnHeading(day.selectedDate, isToday)
  const isFirstWeek = mode === 'first_week'
  const hasBottles = bottles.sessionCount > 0
  const allMissing = hasBottles && bottles.measuredSessions === 0

  const breakdown = [
    bottles.formulaMl > 0 ? `분유 ${bottles.formulaMl}` : '',
    bottles.pumpedMl > 0 ? `유축유 ${bottles.pumpedMl}` : '',
  ].filter(Boolean).join(' + ')

  return (
    <div className="fc-col fc-col-intake" aria-label={title}>
      <span className="fc-col-title">{title}</span>
      {!hasBottles && bottles.breastCount === 0 && (
        <>
          <strong className="fc-col-placeholder">기록 없음</strong>
          <span className="fc-col-sub">{isToday ? '아직 수유 기록 전' : '수유 기록 없음'}</span>
        </>
      )}
      {!hasBottles && bottles.breastCount > 0 && (
        <>
          <strong className="fc-col-val">직수 {bottles.breastCount}회</strong>
          <span className="fc-col-sub">{bottles.breastMin > 0 ? `총 ${bottles.breastMin}분` : '젖병 기록 없음'}</span>
        </>
      )}
      {allMissing && (
        <>
          <strong className="fc-col-placeholder is-warn">용량 미입력</strong>
          <span className="fc-badge-miss">{bottles.missingSessions}회 미입력</span>
        </>
      )}
      {hasBottles && !allMissing && (
        <>
          <strong className="fc-col-val">
            {isFirstWeek && bottles.perFeedAvgMl !== null ? `${bottles.perFeedAvgMl} mL` : `${bottles.totalMl} mL`}
          </strong>
          {bottles.perFeedAvgMl !== null && (
            <span className="fc-col-perfeed">
              {isFirstWeek
                ? `1회 평균 · 총 ${bottles.totalMl} mL`
                : `1회 평균 ${bottles.perFeedAvgMl} mL (${bottles.measuredSessions}회)`}
            </span>
          )}
          {bottles.missingSessions > 0 && (
            <span className="fc-badge-miss">미입력 {bottles.missingSessions}회 제외</span>
          )}
          <span className="fc-col-sub">
            {bottles.isMixed
              ? [breakdown ? `${breakdown} mL` : '', bottles.breastCount > 0 ? `직수 ${bottles.breastCount}회` : ''].filter(Boolean).join(' · ')
              : isToday ? '분유 단독 · 지금까지 합계' : '분유 단독 · 하루 합계'}
          </span>
        </>
      )}
    </div>
  )
}

export function FormulaComparison({
  entries,
  selectedDay,
  now,
  profile,
  weights,
  onSaveWeight,
  onDeleteWeight,
  onToggleEligibility,
}: {
  entries: readonly CareEntry[]
  selectedDay: Date
  now: Date
  profile?: Profile
  weights?: readonly WeightRecord[]
  onSaveWeight?: (id: string, entry: WeightEntry) => void
  onDeleteWeight?: (id: string) => void
  onToggleEligibility?: (eligible: boolean) => void
}) {
  const [showSettings, setShowSettings] = useState(false)
  const [openAddKey, setOpenAddKey] = useState(0)

  const comparison = useMemo(
    () => buildFormulaComparison({ entries, selectedDay, now, profile, weights }),
    [entries, selectedDay, now, profile, weights]
  )
  const bottles = useMemo(
    () => summarizeDayBottles(entries, selectedDay, now),
    [entries, selectedDay, now]
  )

  const todayLocal = toLocalDateInputValue(startOfLocalDay(now))
  const { day, mode, activeWeight, earliestWeight, eligible } = comparison
  const isToday = day.selectedDate === todayLocal
  const cardHeading = formatCardHeading(day.selectedDate, isToday)
  const canManage = Boolean(onSaveWeight || onDeleteWeight || onToggleEligibility)

  const sideAap: SideAapRef | null = useMemo(() => {
    if (!activeWeight) return null
    if (mode === 'before_birth' || mode === 'first_week' || mode === 'over_six_months') return null
    const raw = computeRawAapDailyMl(activeWeight.entry.weightKg)
    const exceedsUpperRef = raw > AAP_USUAL_UPPER_ML
    const referenceMl = exceedsUpperRef ? AAP_USUAL_UPPER_ML : Math.round(raw)
    return {
      referenceMl,
      exceedsUpperRef,
      perFeedMin: Math.round(referenceMl / 8),
      perFeedMax: Math.round(referenceMl / 6),
      weightKg: activeWeight.entry.weightKg,
    }
  }, [activeWeight, mode])

  const activeWeightDate = activeWeight ? formatWeightDate(activeWeight.entry.time) : ''
  const earliestWeightDate = earliestWeight ? formatWeightDate(earliestWeight.entry.time) : ''
  const vsMax = sideAap ? Math.max(sideAap.referenceMl, bottles.totalMl, 1) : 1
  const vsPct = sideAap && sideAap.referenceMl > 0 ? Math.round((bottles.totalMl / sideAap.referenceMl) * 100) : 0

  function toggleSettingsPanel() {
    if (showSettings) {
      setShowSettings(false)
      setOpenAddKey(0)
    } else {
      setOpenAddKey(0)
      setShowSettings(true)
    }
  }

  function openAddWeightPanel() {
    setShowSettings(true)
    setOpenAddKey((k) => k + 1)
  }

  return (
    <section className="fc-card" aria-label={cardHeading}>
      <div className="fc-head">
        <div className="fc-title-wrap">
          <Milk size={15} className="fc-title-icon" aria-hidden="true" />
          <h2 className="fc-title">{cardHeading}</h2>
        </div>
        {canManage && (
          <button
            type="button"
            className="fc-toggle-btn"
            aria-expanded={showSettings}
            onClick={toggleSettingsPanel}
          >
            <SlidersHorizontal size={12} aria-hidden="true" />
            <span>몸무게 기록</span>
            {showSettings ? (
              <ChevronUp size={13} aria-hidden="true" />
            ) : (
              <ChevronDown size={13} aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <p className="fc-aap-explain">
        {mode === 'first_week'
          ? `미국소아과학회(AAP) 참고 기준 · 생후 첫 주 1회 약 ${AAP_FIRST_WEEK_MIN_ML}–${AAP_FIRST_WEEK_MAX_ML} mL`
          : '미국소아과학회(AAP) 참고 기준 · 체중 453g당 하루 약 75 mL (최대 960 mL)'}
      </p>

      <div className="fc-compare-grid">
        <LeftReferenceColumn
          comparison={comparison}
          sideAap={sideAap}
          isMixed={bottles.isMixed}
          canEdit={canManage}
          onOpenAddWeight={openAddWeightPanel}
        />
        <RightIntakeColumn
          comparison={comparison}
          bottles={bottles}
          isToday={isToday}
        />
      </div>

      {sideAap && (
        <div className="fc-vs-bars" aria-label="AAP 참고치와 우리 아기 섭취량 비교 막대">
          <div className="fc-vs-row">
            <span className="fc-vs-label">AAP 참고</span>
            <span className="fc-vs-track" aria-hidden="true">
              <b className="fc-vs-fill is-aap" style={{ width: `${Math.round((sideAap.referenceMl / vsMax) * 100)}%` }} />
            </span>
            <strong className="fc-vs-num">약 {sideAap.referenceMl} mL</strong>
          </div>
          <div className="fc-vs-row">
            <span className="fc-vs-label">우리 아기</span>
            <span className="fc-vs-track" aria-hidden="true">
              <b className="fc-vs-fill is-baby" style={{ width: `${bottles.totalMl > 0 ? Math.max(4, Math.round((bottles.totalMl / vsMax) * 100)) : 0}%` }} />
            </span>
            <strong className="fc-vs-num">{bottles.totalMl} mL ({vsPct}%)</strong>
          </div>
        </div>
      )}

      {mode === 'first_week' && (
        <div className="fc-first-week">
          {day.formulaFeeds.length > 0 && (
            <ul className="fc-feeds-list" aria-label="생후 첫 주 회별 분유 기록">
              {day.formulaFeeds.map((feed, idx) => (
                <li
                  key={`${feed.timeMs}-${idx}`}
                  className={`fc-feed-chip${feed.amountMl === null ? ' is-miss' : ''}`}
                >
                  {feed.timeLabel} · {feed.amountMl === null ? '미입력' : `${feed.amountMl} mL`}
                </li>
              ))}
            </ul>
          )}
          <p className="fc-note">
            생후 첫 주 AAP 1회 참고 범위는 약 {AAP_FIRST_WEEK_MIN_ML}–{AAP_FIRST_WEEK_MAX_ML} mL예요. 목표량이 아니며 아기 신호와 소아과 안내가 우선이에요.
          </p>
        </div>
      )}

      {mode === 'over_six_months' && (
        <p className="fc-note">생후 6개월 이후는 이유식과 함께 먹어 AAP 분유 하루 참고치를 표시하지 않아요.</p>
      )}

      {mode === 'before_birth' && (
        <p className="fc-note">출산일 이전 날짜에는 참고량을 표시하지 않아요.</p>
      )}

      {!sideAap && mode === 'unconfigured' && !showSettings && (
        <p className="fc-note">아기 체중을 기록하면 왼쪽에 AAP 하루·1회 참고치가 바로 표시돼요.</p>
      )}

      {!sideAap && mode === 'earlier_than_measured' && earliestWeight && (
        <p className="fc-note">
          {earliestWeightDate}에 기록한 체중({earliestWeight.entry.weightKg} kg)이라 그전 날짜에는 적용하지 않아요.
        </p>
      )}

      {sideAap && (
        <p className="fc-ref-disclaimer">
          {bottles.isMixed
            ? `AAP는 분유 단독 기준 참고치예요(체중 ${activeWeight?.entry.weightKg}kg · ${activeWeightDate}). 우리 아기는 유축유·직수가 함께 있어 총 젖병량과 참고용으로 나란히 보여드려요.`
            : `체중 ${activeWeight?.entry.weightKg}kg(${activeWeightDate}) 기준 하루 참고치이며 목표가 아니에요. 아기 신호와 소아과 안내가 우선이에요.`}
        </p>
      )}

      {showSettings && canManage && (
        <div className="fc-settings-panel" aria-label="체중 및 분유 기준 설정">
          {onToggleEligibility && (
            <label className="fc-check">
              <input
                type="checkbox"
                checked={eligible}
                onChange={(e) => onToggleEligibility(e.target.checked)}
              />
              <span>{ELIGIBILITY_LABEL}</span>
            </label>
          )}

          <WeightSection
            variant="formula"
            weights={weights ?? []}
            now={now}
            onSaveWeight={onSaveWeight}
            onDeleteWeight={onDeleteWeight}
            activeWeightId={activeWeight?.id ?? null}
            openAddKey={openAddKey}
          />
        </div>
      )}

      <div className="fc-foot">
        <span className="fc-note">
          {bottles.isMixed ? '분유 + 유축유 젖병 합산 · 참고용' : '분유 기준 · 참고용 (목표 아님)'}
        </span>
        <a
          className="fc-source-link"
          href={AAP_FORMULA_SOURCE_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>AAP 출처</span>
          <ExternalLink size={11} aria-hidden="true" />
        </a>
      </div>
    </section>
  )
}
