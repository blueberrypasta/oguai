import { useMemo, useState, type FormEvent } from 'react'
import { ChevronDown, ChevronUp, PenLine, Trash2 } from 'lucide-react'
import './pumps.css'
import { toLocalDateTimeInputValue } from './lib/weights'
import {
  formatPumpAmount,
  formatPumpDateTime,
  isValidPumpEntry,
  parseLocalDateTimeInput,
  parsePumpAmountInput,
  sortPumpsNewestFirst,
  summarizePumpsHome,
  type PumpEntry,
  type PumpRecord,
} from './lib/pumps'

export interface PumpSectionProps {
  pumps: readonly PumpRecord[]
  now: Date
  onSavePump?: (id: string, entry: PumpEntry) => void
  onDeletePump?: (id: string) => void
  variant?: 'home' | 'care'
}

type FormMode =
  | { kind: 'closed' }
  | { kind: 'add'; defaultTime: string }
  | { kind: 'edit'; id: string; initialEntry: PumpEntry; initialTime: string }

function formatTodaySummaryText(summary: ReturnType<typeof summarizePumpsHome>): string {
  const { count, totalMl, missingCount, status } = summary.today
  if (count === 0) return '오늘 0회'
  if (status === 'missing') return `오늘 ${count}회 · 용량 미입력`
  if (status === 'partial') return `오늘 ${count}회 · ${totalMl} mL (+${missingCount}건 미입력)`
  return `오늘 ${count}회 · ${totalMl} mL`
}

export function PumpSection({
  pumps,
  now,
  onSavePump,
  onDeletePump,
  variant = 'home',
}: PumpSectionProps) {
  const [showHistory, setShowHistory] = useState(false)
  const [formMode, setFormMode] = useState<FormMode>({ kind: 'closed' })
  const [timeInput, setTimeInput] = useState('')
  const [amountInput, setAmountInput] = useState('')
  const [noteInput, setNoteInput] = useState('')
  const [formError, setFormError] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const sorted = useMemo(() => sortPumpsNewestFirst(pumps), [pumps])
  const homeSummary = useMemo(() => summarizePumpsHome(pumps, now), [pumps, now])

  function openAddForm() {
    const defaultTime = toLocalDateTimeInputValue(new Date())
    setTimeInput(defaultTime)
    setAmountInput('')
    setNoteInput('')
    setFormError('')
    setDeletingId(null)
    setFormMode({ kind: 'add', defaultTime })
  }

  function openEditForm(record: PumpRecord) {
    const ms = Date.parse(record.entry.time)
    const initialTime = Number.isFinite(ms)
      ? toLocalDateTimeInputValue(new Date(ms))
      : toLocalDateTimeInputValue(new Date())
    setTimeInput(initialTime)
    setAmountInput(record.entry.amountMl !== undefined ? String(record.entry.amountMl) : '')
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

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!onSavePump || formMode.kind === 'closed') return

    const amountResult = parsePumpAmountInput(amountInput)
    if (!amountResult.ok) {
      setFormError(amountResult.error)
      return
    }

    const currentMs = Date.now()
    let resolvedTime = ''
    if (formMode.kind === 'add' && timeInput === formMode.defaultTime) {
      resolvedTime = new Date(currentMs).toISOString()
    } else if (formMode.kind === 'edit' && timeInput === formMode.initialTime) {
      resolvedTime = formMode.initialEntry.time
    } else {
      const parsedDate = parseLocalDateTimeInput(timeInput)
      if (!parsedDate) {
        setFormError('날짜와 시각을 확인해 주세요.')
        return
      }
      if (parsedDate.getTime() > currentMs) {
        setFormError('미래 시각은 기록할 수 없어요.')
        return
      }
      resolvedTime = parsedDate.toISOString()
    }

    const trimmedNote = noteInput.trim()
    const entry: PumpEntry = {
      time: resolvedTime,
      ...(formMode.kind === 'edit' ? { side: formMode.initialEntry.side } : {}),
      ...(amountResult.value !== undefined ? { amountMl: amountResult.value } : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    }

    if (!isValidPumpEntry(entry)) {
      setFormError('시각, 유축량 또는 메모를 확인해 주세요.')
      return
    }

    const id = formMode.kind === 'edit' ? formMode.id : crypto.randomUUID()
    onSavePump(id, entry)
    setFormMode({ kind: 'closed' })
    setFormError('')
  }

  return (
    <section
      className={`pm-card ${variant === 'care' ? 'is-care' : 'is-home'}`}
      aria-label="유축 기록"
    >
      <div className="pm-bar">
        <div className="pm-summary">
          <span className="pm-label">유축</span>
          <span className="pm-today-pill">{formatTodaySummaryText(homeSummary)}</span>
        </div>

        <div className="pm-bar-actions">
          {onSavePump && (
            <button
              type="button"
              className="pm-btn-add"
              aria-expanded={formMode.kind === 'add'}
              onClick={() => {
                if (formMode.kind === 'add') closeForm()
                else openAddForm()
              }}
            >
              +유축
            </button>
          )}
          <button
            type="button"
            className="pm-btn-hist"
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

      <div className="pm-times">
        {homeSummary.latest && homeSummary.next ? (
          <>
            <span className="pm-time-chip">
              <span className="pm-time-k">마지막</span>
              <strong>
                {homeSummary.latest.dateLabel ? `${homeSummary.latest.dateLabel} ` : ''}
                {homeSummary.latest.timeText}
              </strong>
            </span>
            <span className="pm-time-sep" aria-hidden="true">·</span>
            <span className="pm-time-chip">
              <span className="pm-time-k">다음 (+3시간)</span>
              <strong>
                {homeSummary.next.dateLabel ? `${homeSummary.next.dateLabel} ` : ''}
                {homeSummary.next.timeText}
              </strong>
              {homeSummary.next.isPast && <span className="pm-past-tag">지남</span>}
            </span>
          </>
        ) : (
          <span className="pm-empty-inline">아직 유축 기록이 없어요</span>
        )}
      </div>

      {formMode.kind !== 'closed' && onSavePump && (
        <form className="pm-form" onSubmit={handleSubmit}>
          <p className="pm-form-title">
            {formMode.kind === 'edit' ? '유축 기록 수정' : '새 유축 기록'}
          </p>

          <div className="pm-form-grid">
            <label className="pm-field">
              <span>유축 날짜 · 시각</span>
              <input
                type="datetime-local"
                className="pm-input"
                aria-label="유축 날짜 및 시각"
                max={toLocalDateTimeInputValue(new Date())}
                value={timeInput}
                onChange={(e) => setTimeInput(e.target.value)}
              />
            </label>

            <label className="pm-field">
              <span>유축량 (mL · 선택)</span>
              <input
                type="text"
                inputMode="decimal"
                className="pm-input"
                aria-label="유축량 (mL)"
                placeholder="비우면 미입력 (0 입력 가능)"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
              />
            </label>
          </div>

          <label className="pm-field">
            <span>메모 (선택)</span>
            <input
              type="text"
              className="pm-input"
              maxLength={2000}
              placeholder="예: 양쪽 15분"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
          </label>

          {formError && (
            <p className="pm-error" role="alert">
              {formError}
            </p>
          )}

          <div className="pm-form-actions">
            <button type="submit" className="pm-btn pm-btn-primary">
              {formMode.kind === 'edit' ? '수정 저장' : '저장'}
            </button>
            <button type="button" className="pm-btn pm-btn-secondary" onClick={closeForm}>
              취소
            </button>
          </div>
        </form>
      )}

      {showHistory && (
        sorted.length > 0 ? (
          <ul className="pm-list" aria-label="유축 기록 내역">
            {sorted.map((record) => {
              const isDeleting = deletingId === record.id
              const isMissing = record.entry.amountMl === undefined
              return (
                <li key={record.id} className="pm-item">
                  <div className="pm-item-top">
                    <div className="pm-item-val-wrap">
                      <span className={`pm-item-val${isMissing ? ' is-missing' : ''}`}>
                        {formatPumpAmount(record.entry.amountMl)}
                      </span>
                      <span className="pm-item-time">
                        {formatPumpDateTime(record.entry.time, now)}
                      </span>
                    </div>
                    {(onSavePump || onDeletePump) && (
                      <div className="pm-item-actions">
                        {onSavePump && (
                          <button
                            type="button"
                            className="pm-icon-btn"
                            aria-label={`${formatPumpDateTime(record.entry.time, now)} 유축 수정`}
                            onClick={() => openEditForm(record)}
                          >
                            <PenLine size={12} aria-hidden="true" />
                            <span>수정</span>
                          </button>
                        )}
                        {onDeletePump && (
                          <button
                            type="button"
                            className="pm-icon-btn is-warn"
                            aria-label={`${formatPumpDateTime(record.entry.time, now)} 유축 삭제`}
                            onClick={() => setDeletingId((cur) => (cur === record.id ? null : record.id))}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                            <span>삭제</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {record.entry.note && <p className="pm-item-note">{record.entry.note}</p>}

                  {isDeleting && onDeletePump && (
                    <div className="pm-confirm" role="alert">
                      <span className="pm-confirm-text">이 유축 기록을 삭제할까요?</span>
                      <div className="pm-item-actions">
                        <button
                          type="button"
                          className="pm-btn pm-btn-secondary"
                          onClick={() => setDeletingId(null)}
                        >
                          취소
                        </button>
                        <button
                          type="button"
                          className="pm-btn pm-btn-danger"
                          onClick={() => {
                            onDeletePump(record.id)
                            setDeletingId(null)
                          }}
                        >
                          삭제
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="pm-empty-box">아직 유축 기록이 없어요. +유축으로 기록해 보세요.</p>
        )
      )}
    </section>
  )
}
