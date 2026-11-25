import { useMemo } from 'react'
import { dateLabel, parseDate, weekdayIndex } from '../lib/dates'
import { monthGrid, shiftMonth, type YearMonth } from '../lib/planDraft'

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토']

/** 달력 칸에 넣는 한 줄. tone은 색을 정하는 클래스 이름이다. */
export interface CalendarPill {
  key: string | number
  hour: number
  label: string
  tone: '' | 'is-open' | 'is-secured' | 'is-help' | 'is-closed' | 'is-extra'
}

interface MonthCalendarProps {
  month: YearMonth
  onMonthChange: (month: YearMonth) => void
  selectedDate: string | null
  onSelect: (date: string) => void
  pillsOf: (date: string) => CalendarPill[]
  /** 한국 시간 기준 오늘. 넘기면 그 칸의 날짜에 표시를 한다. */
  today?: string
}

/**
 * 한 달 달력. 날짜 칸에는 시작 시각과 이름만 짧게 넣고, 자세한 내용은 날짜를 눌렀을 때 아래에 보여준다.
 * 현황판(보기)과 관리자 배정(고치기)이 같이 쓴다.
 */
export function MonthCalendar({ month, onMonthChange, selectedDate, onSelect, pillsOf, today }: MonthCalendarProps) {
  const weeks = useMemo(() => monthGrid(month), [month])

  return (
    <div className="cal-wrap">
      <div className="cal-nav">
        <button type="button" className="cal-nav-btn" aria-label="이전 달" onClick={() => onMonthChange(shiftMonth(month, -1))}>
          ‹
        </button>
        <b aria-live="polite">
          {month.year}년 {month.month}월
        </b>
        <button type="button" className="cal-nav-btn" aria-label="다음 달" onClick={() => onMonthChange(shiftMonth(month, 1))}>
          ›
        </button>
      </div>

      <div className="cal" aria-label={`${month.year}년 ${month.month}월`}>
        {WEEKDAY_LABELS.map((label, index) => (
          <div key={label} className={`cal-dow${index === 0 ? ' is-sun' : index === 6 ? ' is-sat' : ''}`}>
            {label}
          </div>
        ))}
        {weeks.flat().map((date, index) => {
          if (date === null) return <div key={`blank-${index}`} className="cal-cell is-empty" />
          const pills = pillsOf(date)
          const weekday = weekdayIndex(date)
          return (
            <button
              key={date}
              type="button"
              className={`cal-cell${date === selectedDate ? ' is-selected' : ''}${pills.length === 0 ? ' is-quiet' : ''}`}
              aria-pressed={date === selectedDate}
              aria-label={`${dateLabel(date)} ${pills.length}건`}
              onClick={() => onSelect(date)}
            >
              <span className={`cal-day${weekday === 0 ? ' is-sun' : weekday === 6 ? ' is-sat' : ''}${date === today ? ' is-today' : ''}`}>
                {parseDate(date).day}
              </span>
              {pills.map((pill) => (
                <span key={pill.key} className={`cal-pill ${pill.tone}`}>
                  <i>{pill.hour}</i>
                  {pill.label}
                </span>
              ))}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function CalendarLegend({ items }: { items: { label: string; tone: CalendarPill['tone'] }[] }) {
  return (
    <div className="cal-legend" aria-hidden="true">
      {items.map((item) => (
        <span key={item.label} className={`cal-pill ${item.tone}`}>
          {item.label}
        </span>
      ))}
    </div>
  )
}
