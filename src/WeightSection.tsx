import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ChevronDown, ChevronUp, PenLine, Plus, Scale, Trash2 } from 'lucide-react'
import './weights.css'
import { round1, startOfLocalDay, toLocalDateInputValue } from './lib/analytics'
import { kgToLb, lbToKg, parseWeightInput, roundKg, type WeightUnit } from './lib/formula'
import {
  formatWeightDate,
  formatWeightDateTime,
  isValidWeightEntry,
  sortWeightsNewestFirst,
  toLocalDateTimeInputValue,
  type WeightEntry,
  type WeightRecord,
} from './lib/weights'

export interface WeightSectionProps {
  weights: readonly WeightRecord[]
  now: Date
  onSaveWeight?: (id: string, entry: WeightEntry) => void
  onDeleteWeight?: (id: string) => void
  variant?: 'care' | 'formula'
  activeWeightId?: string | null
  openAddKey?: number
}

type FormMode =
  | { kind: 'closed' }
  | { kind: 'add'; defaultTime: string }
  | { kind: 'edit'; id: string; initialEntry: WeightEntry; initialTime: string }

export function WeightSection({
  weights,
  now,
  onSaveWeight,
  onDeleteWeight,
  variant = 'care',
  activeWeightId = null,
  openAddKey = 0,
}: WeightSectionProps) {
  const [showHistory, setShowHistory] = useState(variant === 'formula')
  const [formMode, setFormMode] = useState<FormMode>({ kind: 'closed' })
  const [unit, setUnit] = useState<WeightUnit>('kg')
  const [weightInput, setWeightInput] = useState('')
  const [timeInput, setTimeInput] = useState('')
  const [noteInput, setNoteInput] = useState('')
  const [formError, setFormError] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const sorted = useMemo(() => sortWeightsNewestFirst(weights), [weights])
  const todayIso = toLocalDateInputValue(startOfLocalDay(now))
  const latest = sorted[0] ?? null

  function openAddForm() {
    const defaultTime = toLocalDateTimeInputValue(new Date())
    setUnit('kg')
    setWeightInput('')
    setTimeInput(defaultTime)
    setNoteInput('')
    setFormError('')
    setDeletingId(null)
    setFormMode({ kind: 'add', defaultTime })
  }

  function openEditForm(record: WeightRecord) {
    const ms = Date.parse(record.entry.time)
    const initialTime = Number.isFinite(ms)
      ? toLocalDateTimeInputValue(new Date(ms))
      : toLocalDateTimeInputValue(new Date())
    setUnit('kg')
    setWeightInput(String(record.entry.weightKg))
    setTimeInput(initialTime)
    setNoteInput(record.entry.note ?? '')
    setFormError('')
    setDeletingId(null)
    setFormMode({
      kind: 'edit',
      id: record.id,
      initialEntry: record.entry,
      initialTime,
    })
  }

  function closeForm() {
    setFormMode({ kind: 'closed' })
    setFormError('')
  }

  useEffect(() => {
    if (openAddKey > 0 && onSaveWeight) {
      openAddForm()
    }
  }, [openAddKey])

  function handleUnitChange(nextUnit: WeightUnit) {
    if (nextUnit === unit) return
    const parsed = Number(weightInput.trim())
    if (weightInput.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
      const converted = nextUnit === 'lb' ? round1(kgToLb(parsed)) : roundKg(lbToKg(parsed))
      setWeightInput(String(converted))
    }
    setUnit(nextUnit)
    setFormError('')
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!onSaveWeight || formMode.kind === 'closed') return

    const weightKg = parseWeightInput(weightInput, unit)
    if (weightKg === null) {
      setFormError(
        unit === 'kg'
          ? '0.5~30 kg 범위의 체중을 입력해 주세요.'
          : '1.1~66 lb 범위의 체중을 입력해 주세요.'
      )
      return
    }

    const currentMs = Date.now()
    let resolvedTime = ''
    if (formMode.kind === 'add' && timeInput === formMode.defaultTime) {
      resolvedTime = new Date(currentMs).toISOString()
    } else if (formMode.kind === 'edit' && timeInput === formMode.initialTime) {
      resolvedTime = formMode.initialEntry.time
    } else {
      const parsedDate = new Date(timeInput)
      if (!timeInput || !Number.isFinite(parsedDate.getTime())) {
        setFormError('측정 날짜와 시각을 확인해 주세요.')
        return
      }
      if (parsedDate.getTime() > currentMs) {
        setFormError('미래 시각은 기록할 수 없어요.')
        return
      }
      resolvedTime = parsedDate.toISOString()
    }

    const trimmedNote = noteInput.trim()
    const entry: WeightEntry = trimmedNote
      ? { weightKg, time: resolvedTime, note: trimmedNote }
      : { weightKg, time: resolvedTime }

    if (!isValidWeightEntry(entry)) {
      setFormError('체중, 시각 또는 메모를 확인해 주세요.')
      return
    }

    const id = formMode.kind === 'edit' ? formMode.id : crypto.randomUUID()
    onSaveWeight(id, entry)
    setFormMode({ kind: 'closed' })
    setFormError('')
    setShowHistory(true)
  }

  const latestDate = latest ? formatWeightDate(latest.entry.time) : ''
  const latestDateLabel = latestDate === todayIso ? '오늘' : latestDate

  return (
    <section
      className={`wt-card ${variant === 'care' ? 'is-care' : 'is-formula'}`}
      aria-label="몸무게 기록"
    >
      <div className="wt-bar">
        <div className="wt-summary">
          <span className="wt-label-wrap">
            <Scale size={14} className="wt-label-icon" aria-hidden="true" />
            <span>몸무게</span>
          </span>
          {latest ? (
            <span className="wt-latest">
              <span>{latest.entry.weightKg} kg</span>
              <span className="wt-latest-date">· {latestDateLabel}</span>
            </span>
          ) : (
            <span className="wt-empty-inline">기록 없음</span>
          )}
        </div>

        <div className="wt-bar-actions">
          {onSaveWeight && (
            <button
              type="button"
              className="wt-btn-add"
              aria-expanded={formMode.kind === 'add'}
              onClick={() => {
                if (formMode.kind === 'add') closeForm()
                else openAddForm()
              }}
            >
              <Plus size={13} aria-hidden="true" />
              <span>기록</span>
            </button>
          )}
          <button
            type="button"
            className="wt-btn-hist"
            aria-expanded={showHistory}
            onClick={() => setShowHistory((v) => !v)}
          >
            <span>내역 {sorted.length}</span>
            {showHistory ? (
              <ChevronUp size={13} aria-hidden="true" />
            ) : (
              <ChevronDown size={13} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {formMode.kind !== 'closed' && onSaveWeight && (
        <form className="wt-form" onSubmit={handleSubmit}>
          <p className="wt-form-title">
            {formMode.kind === 'edit' ? '몸무게 기록 수정' : '새 몸무게 기록'}
          </p>

          <div className="wt-input-row">
            <input
              type="number"
              inputMode="decimal"
              step={unit === 'kg' ? '0.01' : '0.1'}
              min={unit === 'kg' ? '0.5' : '1.1'}
              max={unit === 'kg' ? '30' : '66'}
              className="wt-input"
              aria-label={`체중 (${unit})`}
              placeholder={unit === 'kg' ? '체중 (예: 4.53)' : '체중 (예: 10.0)'}
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
            />
            <div className="wt-unit-seg" role="group" aria-label="체중 단위">
              {(['kg', 'lb'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  className="wt-unit-btn"
                  aria-pressed={unit === u}
                  onClick={() => handleUnitChange(u)}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>

          <label className="wt-field">
            <span>측정 날짜 · 시각</span>
            <input
              type="datetime-local"
              className="wt-input"
              max={toLocalDateTimeInputValue(new Date())}
              value={timeInput}
              onChange={(e) => setTimeInput(e.target.value)}
            />
          </label>

          <label className="wt-field">
            <span>메모 (선택)</span>
            <input
              type="text"
              className="wt-input"
              maxLength={2000}
              placeholder="예: 소아과 측정, 목욕 전"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
          </label>

          {formError && (
            <p className="wt-error" role="alert">
              {formError}
            </p>
          )}

          <div className="wt-form-actions">
            <button type="submit" className="wt-btn wt-btn-primary">
              {formMode.kind === 'edit' ? '수정 저장' : '저장'}
            </button>
            <button type="button" className="wt-btn wt-btn-secondary" onClick={closeForm}>
              취소
            </button>
          </div>
        </form>
      )}

      {showHistory && (
        sorted.length > 0 ? (
          <ul className="wt-list" aria-label="몸무게 기록 내역">
            {sorted.map((record) => {
              const isApplied = activeWeightId !== null && activeWeightId === record.id
              const isDeleting = deletingId === record.id
              return (
                <li
                  key={record.id}
                  className={`wt-item${isApplied ? ' is-active' : ''}`}
                >
                  <div className="wt-item-top">
                    <div className="wt-item-val-wrap">
                      <span className="wt-item-val">{record.entry.weightKg} kg</span>
                      {isApplied && <span className="wt-active-pill">선택일 적용</span>}
                    </div>
                    {(onSaveWeight || onDeleteWeight) && (
                      <div className="wt-item-actions">
                        {onSaveWeight && (
                          <button
                            type="button"
                            className="wt-icon-btn"
                            aria-label={`${record.entry.weightKg}kg 기록 수정`}
                            onClick={() => openEditForm(record)}
                          >
                            <PenLine size={11} aria-hidden="true" />
                            <span>수정</span>
                          </button>
                        )}
                        {onDeleteWeight && (
                          <button
                            type="button"
                            className="wt-icon-btn is-warn"
                            aria-label={`${record.entry.weightKg}kg 기록 삭제`}
                            onClick={() => setDeletingId(isDeleting ? null : record.id)}
                          >
                            <Trash2 size={11} aria-hidden="true" />
                            <span>삭제</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="wt-item-sub">
                    {formatWeightDateTime(record.entry.time, todayIso)}
                  </p>
                  {record.entry.note && <p className="wt-item-note">{record.entry.note}</p>}
                  {isDeleting && onDeleteWeight && (
                    <div className="wt-confirm" role="group" aria-label="체중 기록 삭제 확인">
                      <span className="wt-confirm-text">이 체중 기록을 삭제할까요?</span>
                      <div className="wt-item-actions">
                        <button
                          type="button"
                          className="wt-btn wt-btn-secondary"
                          onClick={() => setDeletingId(null)}
                        >
                          취소
                        </button>
                        <button
                          type="button"
                          className="wt-btn wt-btn-danger"
                          onClick={() => {
                            onDeleteWeight(record.id)
                            if (formMode.kind === 'edit' && formMode.id === record.id) {
                              closeForm()
                            }
                            setDeletingId(null)
                          }}
                        >
                          삭제 확인
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="wt-empty-box">아직 몸무게 기록이 없어요. + 기록으로 남겨 보세요.</p>
        )
      )}
    </section>
  )
}
