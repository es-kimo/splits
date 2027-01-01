import { Badge, Button, EmptyState, Menu, Skeleton, Table, Toggle, ToggleGroup, Toolbar } from '@es-kimo/design-system'
import { CalendarIcon, ChevronDownIcon, ChevronRightIcon, PlusIcon } from '@es-kimo/design-system/icons'
import { useMutation } from '@tanstack/react-query'
import { Fragment, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminTabs } from '../../components/AdminTabs'
import { Head, Notice } from '../../components/Screen'
import { SessionFormSheet } from '../../components/SessionFormSheet'
import { PcHead, Shell } from '../../components/Shell'
import { useToast } from '../../components/Toasts'
import { api, errorMessage, serverNow } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { dateLabel, groupByMonth, monthLabel, monthRange, tableDateLabel, todayInKst } from '../../lib/dates'
import { exportTsv } from '../../lib/exportText'
import { useSessions } from '../../lib/queries'
import { sessionMeta, stateLabel } from '../../lib/sessionText'
import { useWide } from '../../lib/viewport'

type Scope = 'all' | 'upcoming' | 'past'

/** 회차 목록. 달마다 묶고, 그 달의 출석 표를 시트에 붙일 글로 복사한다. */
export function SessionsPage() {
  const sessions = useSessions()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState(false)
  const [scope, setScope] = useState<Scope>('all')
  const wide = useWide()

  // 현황의 빈 화면에서 "회차 만들기"로 넘어오면 바로 시트를 연다.
  useEffect(() => {
    if (params.get('new') !== '1') return
    setCreating(true)
    setParams({}, { replace: true })
  }, [params, setParams])

  const exportMonth = useMutation({
    mutationFn: async (month: string) => {
      const { from, to } = monthRange(month)
      const data = await api.getExport(from, to)
      return { month, copied: await copyText(exportTsv(data)) }
    },
    onSuccess: ({ month, copied }) =>
      toast(copied ? `${monthLabel(month)} 출석 표를 복사했어요.` : '복사하지 못했어요. 다시 눌러 주세요.'),
    onError: (error) => toast(errorMessage(error)),
  })

  if (sessions.error && !sessions.data) {
    return (
      <Notice
        title="불러오지 못했어요"
        tone="danger"
        action={
          <Button.Root variant="soft" onClick={() => void sessions.refetch()}>
            다시 시도
          </Button.Root>
        }
      >
        {errorMessage(sessions.error)}
      </Notice>
    )
  }

  const sorted = [...(sessions.data ?? [])].sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))
  const groups = groupByMonth(sorted)
  const empty = sessions.data?.length === 0
  const emptyState = (
    <EmptyState.Root>
      <EmptyState.Icon>
        <CalendarIcon />
      </EmptyState.Icon>
      <EmptyState.Title>아직 회차가 없어요</EmptyState.Title>
      <EmptyState.Description>대관 날짜와 시작 시각으로 회차를 만들어 주세요.</EmptyState.Description>
      <EmptyState.Actions>
        <Button.Root variant="soft" onClick={() => setCreating(true)}>
          회차 만들기
        </Button.Root>
      </EmptyState.Actions>
    </EmptyState.Root>
  )
  const form = <SessionFormSheet open={creating} onOpenChange={setCreating} onSaved={() => toast('회차를 만들었어요.')} />

  if (wide) {
    const today = todayInKst(serverNow())
    // 마감하지 않은 회차는 날짜가 지났어도 아직 할 일이 남은 회차다.
    const shown = sorted.filter((session) =>
      scope === 'all' ? true : scope === 'upcoming' ? session.state !== 'CLOSED' : session.state === 'CLOSED',
    )
    return (
      <Shell area="admin" current="sessions" busy={sessions.isPending}>
        <PcHead title="회차">
          <Button.Root size="sm" onClick={() => setCreating(true)}>
            <PlusIcon />새 회차
          </Button.Root>
        </PcHead>
        {empty ? (
          <div className="app-empty">{emptyState}</div>
        ) : (
          <>
            <Toolbar.Root aria-label="회차 도구" className="pc-tools">
              <ToggleGroup.Root
                size="sm"
                aria-label="보기"
                value={[scope]}
                onValueChange={(value) => value.length > 0 && setScope(value[value.length - 1] as Scope)}
              >
                <Toolbar.Button render={<Toggle.Root value="all" />}>전체</Toolbar.Button>
                <Toolbar.Button render={<Toggle.Root value="upcoming" />}>마감 전</Toolbar.Button>
                <Toolbar.Button render={<Toggle.Root value="past" />}>마감</Toolbar.Button>
              </ToggleGroup.Root>
              {sessions.data && <span className="pc-history-count">{shown.length}회</span>}
              {/* 달마다 묶던 목록이 표 하나가 됐으니, 달을 고르는 일은 메뉴가 맡는다. */}
              <Menu.Root>
                <Menu.Trigger
                  render={<Toolbar.Button data-align="end" />}
                  disabled={groups.length === 0 || exportMonth.isPending}
                >
                  출석 표 복사
                  <ChevronDownIcon />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner align="end" sideOffset={4}>
                    <Menu.Popup>
                      {groups.map((group) => (
                        <Menu.Item key={group.month} onClick={() => exportMonth.mutate(group.month)}>
                          {monthLabel(group.month)} 표 복사
                        </Menu.Item>
                      ))}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            </Toolbar.Root>
            <Table.Root aria-label="회차">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeader>날짜</Table.ColumnHeader>
                  <Table.ColumnHeader>시작</Table.ColumnHeader>
                  <Table.ColumnHeader>장소</Table.ColumnHeader>
                  <Table.ColumnHeader>상태</Table.ColumnHeader>
                  <Table.ColumnHeader align="end">인원</Table.ColumnHeader>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {shown.map((session) => (
                  <Table.Row key={session.id}>
                    <Table.RowHeader>
                      <Table.RowTrigger render={<Link to={`/admin/sessions/${session.id}`} />}>
                        {tableDateLabel(session.date, today)}
                      </Table.RowTrigger>
                    </Table.RowHeader>
                    <Table.Cell>{session.startTime}</Table.Cell>
                    <Table.Cell>{session.place}</Table.Cell>
                    <Table.Cell>
                      <Badge.Root size="sm" tone={session.state === 'OPEN' ? 'accent' : 'neutral'}>
                        {stateLabel(session.state)}
                      </Badge.Root>
                    </Table.Cell>
                    <Table.Cell numeric>{session.headcount}명</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
            {sessions.data && shown.length === 0 && (
              <p className="app-note app-gap">
                {scope === 'upcoming' ? '마감하지 않은 회차가 없어요.' : '마감한 회차가 아직 없어요.'}
              </p>
            )}
          </>
        )}
        {form}
      </Shell>
    )
  }

  return (
    <div className="screen">
      <Head
        title="회차"
        end={
          <Button.Root
            aria-label="새 회차"
            variant="ghost"
            tone="neutral"
            className="screen-icon-button"
            onClick={() => setCreating(true)}
          >
            <PlusIcon />
          </Button.Root>
        }
      />
      <main className={empty ? 'screen-body screen-center' : 'screen-body'} aria-busy={sessions.isPending}>
        {sessions.isPending && (
          <div className="screen-list">
            {[0, 1, 2].map((row) => (
              <div key={row} className="screen-row">
                <div className="screen-row-main">
                  <Skeleton.Root variant="text" />
                  <Skeleton.Root variant="text" />
                </div>
              </div>
            ))}
          </div>
        )}
        {empty && emptyState}
        {groups.map((group, index) => (
          <Fragment key={group.month}>
            {index > 0 && <div className="screen-band" />}
            <div className="screen-section-head">
              <h2>{monthLabel(group.month)}</h2>
              <Button.Root
                variant="soft"
                size="sm"
                loading={exportMonth.isPending && exportMonth.variables === group.month}
                onClick={() => exportMonth.mutate(group.month)}
              >
                출석 표 복사
              </Button.Root>
            </div>
            <div className="screen-list">
              {group.items.map((session) => (
                <Link key={session.id} className="screen-row" to={`/admin/sessions/${session.id}`}>
                  <div className="screen-row-main">
                    <div className="screen-row-title">
                      {dateLabel(session.date)}
                      {session.state !== 'CLOSED' && (
                        <Badge.Root size="sm" tone={session.state === 'OPEN' ? 'accent' : 'neutral'}>
                          {stateLabel(session.state)}
                        </Badge.Root>
                      )}
                    </div>
                    <div className="screen-row-meta">{sessionMeta(session)}</div>
                  </div>
                  <div className="screen-amount">{session.headcount}명</div>
                  <ChevronRightIcon className="screen-chevron" />
                </Link>
              ))}
            </div>
          </Fragment>
        ))}
      </main>
      <AdminTabs current="sessions" />
      {form}
    </div>
  )
}
