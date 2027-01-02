import { Button, Separator, Skeleton, Table } from '@es-kimo/design-system'
import { useQuery } from '@tanstack/react-query'
import { Fragment, useEffect } from 'react'
import { useClubContext } from '../components/ClubGate'
import { Head, Notice } from '../components/Screen'
import { PcHead, Shell } from '../components/Shell'
import { api, errorMessage, hasCode, serverNow } from '../lib/api'
import { dateLabel, groupByMonth, monthLabel, shortDateLabel, tableDateLabel, todayInKst } from '../lib/dates'
import { won } from '../lib/money'
import { keys } from '../lib/queries'
import { session, useSession } from '../lib/session'
import { companionsLabel, sessionMeta } from '../lib/sessionText'
import { useWide } from '../lib/viewport'
import { FindMe } from './FindMe'

/** 내 출석. 횟수를 먼저, 그 아래 달마다 날짜를 쓴다. */
export function MePage() {
  const club = useClubContext()
  const { personId } = useSession()
  const wide = useWide()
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

  // 이름을 아직 고르지 않았으면 말없이 돌려보내지 않고, 여기서 바로 이름을 묻는다.
  if (personId === null || invalid) return <FindMe clubName={club.name} purpose="me" />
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
  const wait = <Skeleton.Root variant="text" />

  if (wide) {
    const today = todayInKst(serverNow())
    return (
      <Shell area="attendee" current="me" busy={mine.isPending}>
        <PcHead title="내 출석" />
        <div className="pc-summary">
          <div>
            <p className="screen-label">출석</p>
            <p className="screen-figure">{mine.data ? `${items.length}회` : wait}</p>
            <div className="screen-summary-foot">{mine.data ? `${mine.data.me.name} 님` : wait}</div>
          </div>
          <Separator.Root orientation="vertical" />
          <div>
            <p className="screen-label">마지막 출석</p>
            <p className="screen-figure">{mine.data ? (latest ? shortDateLabel(latest.date) : '아직 없어요') : wait}</p>
            <div className="screen-summary-foot">
              {mine.data ? (latest ? sessionMeta(latest) : '체크인하면 여기에 쌓여요.') : wait}
            </div>
          </div>
        </div>
        {items.length > 0 && (
          <section className="pc-section">
            <Table.Root aria-label="출석 기록">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeader>날짜</Table.ColumnHeader>
                  <Table.ColumnHeader>시작</Table.ColumnHeader>
                  <Table.ColumnHeader>장소</Table.ColumnHeader>
                  <Table.ColumnHeader align="end">같이 온 사람</Table.ColumnHeader>
                  <Table.ColumnHeader align="end">금액</Table.ColumnHeader>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {items.map((item) => (
                  <Table.Row key={item.sessionId}>
                    <Table.RowHeader>{tableDateLabel(item.date, today)}</Table.RowHeader>
                    <Table.Cell>{item.startTime}</Table.Cell>
                    <Table.Cell>{item.place}</Table.Cell>
                    <Table.Cell align="end">{item.companions > 0 ? `${item.companions}명` : ''}</Table.Cell>
                    <Table.Cell numeric>{won(item.amount)}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
          </section>
        )}
      </Shell>
    )
  }

  return (
    <div className="screen">
      <Head title="내 출석" back="/" />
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
                    <div className="screen-row-meta">
                      {[sessionMeta(item), companionsLabel(item.companions)].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <div className="screen-amount">{won(item.amount)}</div>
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
