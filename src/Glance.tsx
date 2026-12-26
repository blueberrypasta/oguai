import { useState } from 'react'
import { ChevronDown, ChevronUp, Droplets, Milk } from 'lucide-react'
import type { CareEntry } from './lib/care'
import { buildGlance, type GlanceLast } from './lib/glance'
import './glance.css'

function GlanceCard({ kind, label, item }: { kind: 'mint' | 'amber' | 'blue'; label: string; item: GlanceLast | null }) {
  const Icon = kind === 'mint' ? Milk : Droplets
  return (
    <div className={`glance-panel glance-panel-${kind}`}>
      <div className="glance-label">
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
      </div>
      {item ? (
        <>
          <div className="glance-time-row">
            <strong className="glance-time">{item.time}</strong>
            {item.endTime && <span className="glance-end-time">~{item.endTime}</span>}
            {item.dateLabel && <span className="glance-date">{item.dateLabel}</span>}
          </div>
          <div className="glance-elapsed">{item.elapsed}</div>
          <div className="glance-card-detail">{item.detail}</div>
        </>
      ) : (
        <div className="glance-card-empty">기록 없음</div>
      )}
    </div>
  )
}

export function Glance({ entries, now }: { entries: CareEntry[]; now: Date }) {
  const [expanded, setExpanded] = useState(false)
  const { lastFeeding, lastStool, lastPee, today } = buildGlance(entries, now)
  const visible = expanded ? today : today.slice(0, 3)
  const extra = today.length - 3

  return (
    <>
      <div className="glance-grid">
        <GlanceCard kind="mint" label="마지막 수유" item={lastFeeding} />
        <GlanceCard kind="amber" label="마지막 대변" item={lastStool} />
        <GlanceCard kind="blue" label="마지막 소변" item={lastPee} />
      </div>
      <div className="glance-today">
        <div className="glance-today-head">
          <span>오늘 기록</span>
          {today.length > 0 && <span className="glance-count">{today.length}건</span>}
        </div>
        {today.length === 0 ? (
          <p className="glance-empty">오늘 수유·기저귀 기록이 아직 없어요.</p>
        ) : (
          <>
            <ul className="glance-list">
              {visible.map((item, i) => (
                <li key={`${item.entry.time}-${item.kind}-${i}`} className="glance-row">
                  <time className="glance-row-time" dateTime={item.entry.time}>{item.endTime ? `${item.time}~${item.endTime}` : item.time}</time>
                  <span className={`glance-cat glance-cat-${item.kind}`}>{item.category}</span>
                  <span className="glance-detail">{item.detail}</span>
                </li>
              ))}
            </ul>
            {extra > 0 && (
              <button
                type="button"
                className="glance-more"
                aria-expanded={expanded}
                onClick={() => setExpanded(v => !v)}
              >
                {expanded ? (
                  <>접기 <ChevronUp size={14} aria-hidden="true" /></>
                ) : (
                  <>{extra}건 더 보기 <ChevronDown size={14} aria-hidden="true" /></>
                )}
              </button>
            )}
          </>
        )}
      </div>
    </>
  )
}
