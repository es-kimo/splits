import { Button, Skeleton } from '@es-kimo/design-system'
import { useQuery } from '@tanstack/react-query'
import { Fragment, useEffect } from 'react'
import { Navigate } from 'react-router-dom'
import { Head, Notice } from '../components/Screen'
import { api, errorMessage, hasCode } from '../lib/api'
import { dateLabel, groupByMonth, monthLabel, shortDateLabel } from '../lib/dates'
import { keys } from '../lib/queries'
import { session, useSession } from '../lib/session'
import { companionsLabel, sessionMeta } from '../lib/sessionText'

/** 내 출석 기록. 횟수를 먼저, 그 아래 달마다 날짜를 쓴다. */
export function MePage() {
  const { personId } = useSession()
  const mine = useQuery({
    queryKey: [...keys.mine, personId],
    queryFn: api.getMyAttendances,
    enabled: personId !== null,
    retry: false,
  })
  const invalid = hasCode(mine.error, 'PERSON_INVALID')

  useEffect(() => {
    if (invalid) session.setPersonId(null)
  }, [invalid])

  if (personId === null || invalid) return <Navigate to="/" replace />
  if (mine.error) {
    return (
      <Notice
        title="불러오지 못했어요"
        tone="danger"
        action={
          <Button.Root variant="soft" onClick={() => void mine.refetch()}>
            다시 시도
          </Button.Root>
        }
      >
        {errorMessage(mine.error)}
      </Notice>
    )
  }

  const items = mine.data?.items ?? []
  const latest = items[0]
  return (
    <div className="screen">
      <Head title="내 기록" back="/" />
      <main className="screen-body" aria-busy={mine.isPending}>
        <section className="screen-section">
          <p className="screen-label">출석</p>
          <p className="screen-figure">{mine.data ? `${items.length}회` : <Skeleton.Root variant="text" />}</p>
          <div className="screen-summary-foot">
            {mine.data ? (
              `${mine.data.me.name} 님 · ${latest ? `마지막 출석 ${shortDateLabel(latest.date)}` : '아직 출석이 없어요'}`
            ) : (
              <Skeleton.Root variant="text" />
            )}
          </div>
        </section>
        {groupByMonth(items).map((group) => (
          <Fragment key={group.month}>
            <h2 className="screen-group">{monthLabel(group.month)}</h2>
            <div className="screen-list">
              {group.items.map((item) => (
                <div key={item.sessionId} className="screen-row">
                  <div className="screen-row-main">
                    <div className="screen-row-title">{dateLabel(item.date)}</div>
                    <div className="screen-row-meta">{sessionMeta(item)}</div>
                  </div>
                  {item.companions > 0 && <div className="app-note">{companionsLabel(item.companions)}</div>}
                </div>
              ))}
            </div>
          </Fragment>
        ))}
        <div className="screen-rest" />
      </main>
    </div>
  )
}
