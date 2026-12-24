import { addDays, validDate } from './lib/leaps'

export function DayPicker({day, today, select}: {day: string; today: string; select: (date: string) => void}) {
  return <div className="daily-date">
    <button type="button" className="secondary" aria-label="전날" onClick={() => select(addDays(day, -1))}>‹</button>
    <label><span>{day === today ? '오늘 ' : ''}{Number(day.slice(5, 7))}월 {Number(day.slice(8))}일 ▾</span>
      <input type="date" aria-label="기록 날짜" value={day} onChange={event => {if (validDate(event.target.value)) select(event.target.value)}}/>
    </label>
    <button type="button" className="secondary" aria-label="다음 날" onClick={() => select(addDays(day, 1))}>›</button>
    {day !== today && <button className="secondary" onClick={() => select(today)}>오늘</button>}
  </div>
}
