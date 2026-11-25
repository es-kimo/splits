import { useState } from 'react'
import type { PersonSummary } from '../lib/boardView'
import { kstTimeLabel } from '../lib/dates'
import { useEvents } from '../lib/queries'

/** 접어 두는 표: 사람별 예약 건수. */
export function PeopleFold({ people }: { people: PersonSummary[] }) {
  return (
    <details className="menu-fold">
      <summary>사람별 예약 건수</summary>
      <table className="table">
        <thead>
          <tr>
            <th>이름</th>
            <th className="num">주말</th>
            <th className="num">주중</th>
          </tr>
        </thead>
        <tbody>
          {people.map((person) => (
            <tr key={person.memberId}>
              <td>{person.name}</td>
              <td className="num">{person.weekend}건</td>
              <td className="num">{person.weekday}건</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">예약 사이트에서 예약한 사람 기준이에요.</p>
    </details>
  )
}

/** 접어 두는 목록: 변경 기록. 펼칠 때 읽어 온다. */
export function EventsFold({ roundId, version }: { roundId: number; version: number }) {
  const [open, setOpen] = useState(false)
  const query = useEvents(roundId, open)

  return (
    <details
      className="menu-fold"
      onToggle={(event) => {
        const next = event.currentTarget.open
        setOpen(next)
        if (next) void query.refetch()
      }}
    >
      <summary>변경 기록</summary>
      {/* 현황판 버전이 바뀌면 key가 바뀌어 목록을 다시 그린다. */}
      <div key={version} className="event-list">
        {query.data?.length === 0 && <p className="hint">아직 기록이 없어요.</p>}
        {query.data?.map((event) => (
          <div key={event.id}>
            <time>{kstTimeLabel(Date.parse(event.createdAt))}</time> · <b>{event.actorName}</b>
            <br />
            {event.detail}
          </div>
        ))}
        {query.isLoading && <p className="hint">불러오는 중이에요.</p>}
        {query.isError && <p className="hint">기록을 불러오지 못했어요.</p>}
      </div>
    </details>
  )
}
