import { Badge, Button, EmptyState, Field, Input, Menu, Separator, Skeleton, Table, Toolbar, Tooltip } from '@es-kimo/design-system'
import { CalendarIcon, CopyIcon, EllipsisIcon, SearchIcon, XIcon } from '@es-kimo/design-system/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AdminTabs } from '../../components/AdminTabs'
import { CompanionStepper } from '../../components/CompanionStepper'
import { Head, Notice } from '../../components/Screen'
import { SessionFormSheet } from '../../components/SessionFormSheet'
import { PcHead, Shell } from '../../components/Shell'
import { ConfirmDialog, EdgeSheet, FootButton } from '../../components/Sheets'
import { useToast } from '../../components/Toasts'
import { api, errorMessage, serverNow } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { clockLabel, stampLabel, todayInKst } from '../../lib/dates'
import { boardText } from '../../lib/exportText'
import { parseWon, rateKindLabel, won } from '../../lib/money'
import { keys, useAdminPeople, useBoard, useSessions } from '../../lib/queries'
import { cleanName, normalizeQuery, sameName } from '../../lib/search'
import { useSession } from '../../lib/session'
import {
  companionsLabel,
  pickCurrentSession,
  releaseLabel,
  releaseToast,
  sessionMeta,
  sessionTitle,
  stateLabel,
  stateReason,
} from '../../lib/sessionText'
import type { Attendance, Board, SessionState } from '../../lib/types'
import { useWide } from '../../lib/viewport'

/** 임원의 홈. 지금 봐야 할 회차의 현황을 보여준다. */
export function CurrentBoardPage() {
  const sessions = useSessions()
  const wide = useWide()
  const [pinnedId, setPinnedId] = useState<number | null>(null)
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
  const picked = sessions.data ? pickCurrentSession(sessions.data, todayInKst(serverNow())) : null
  // 보던 회차를 마감하면 고르는 규칙에서 빠질 수 있다. 이 화면에 머무는 동안은 보던 회차를 그대로 둔다.
  const pinned = sessions.data?.find((session) => session.id === pinnedId) ?? null
  const current = pinned ?? picked
  if (picked !== null && pinnedId === null) setPinnedId(picked.id)
  if (sessions.data && current === null) {
    const empty = (
      <EmptyState.Root>
        <EmptyState.Icon>
          <CalendarIcon />
        </EmptyState.Icon>
        <EmptyState.Title>예정된 회차가 없어요</EmptyState.Title>
        <EmptyState.Description>대관 날짜로 회차를 만들면 그날 체크인한 사람이 여기에 모여요.</EmptyState.Description>
        <EmptyState.Actions>
          <Button.Root render={<Link to="/admin/sessions?new=1" />} nativeButton={false} variant="soft">
            회차 만들기
          </Button.Root>
        </EmptyState.Actions>
      </EmptyState.Root>
    )
    if (wide) {
      return (
        <Shell area="admin" current="board">
          <PcHead title="현황" />
          <div className="app-empty">{empty}</div>
        </Shell>
      )
    }
    return (
      <div className="screen">
        <Head title="현황" />
        <main className="screen-body screen-center">{empty}</main>
        <AdminTabs current="board" />
      </div>
    )
  }
  return <BoardView sessionId={current?.id ?? null} tab="board" title="현황" />
}

/** 회차 목록에서 고른 회차의 현황. */
export function SessionBoardPage() {
  const { id } = useParams()
  const sessionId = Number(id)
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    return <Notice title="회차를 찾을 수 없어요">회차 목록에서 다시 골라 주세요.</Notice>
  }
  return <BoardView sessionId={sessionId} tab="sessions" title="회차 현황" back="/admin/sessions" />
}

const BADGE_TONE: Record<SessionState, 'neutral' | 'accent'> = {
  SCHEDULED: 'neutral',
  OPEN: 'accent',
  ENDED: 'neutral',
  CLOSED: 'neutral',
}

interface BoardViewProps {
  sessionId: number | null
  tab: 'board' | 'sessions'
  title: string
  back?: string
}

function BoardView({ sessionId, tab, title, back }: BoardViewProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const board = useBoard(sessionId)
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<Attendance | null>(null)
  const [showEvents, setShowEvents] = useState(false)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [filter, setFilter] = useState('')
  const wide = useWide()

  const setBoard = (next: Board) => {
    queryClient.setQueryData(keys.board(next.session.id), next)
    void queryClient.invalidateQueries({ queryKey: keys.sessions })
  }
  const refreshBoard = () => {
    if (sessionId === null) return
    // 버전이 그대로여도 회차 정보가 바뀌었을 수 있으니 가진 것을 버리고 다시 받는다.
    queryClient.removeQueries({ queryKey: keys.board(sessionId) })
    void queryClient.invalidateQueries({ queryKey: keys.sessions })
  }

  const mode = useMutation({
    mutationFn: (next: 'open' | 'close' | 'auto') => api.setSessionMode(sessionId as number, next),
    onSuccess: (after, next) => {
      // 풀었을 때는 무엇을 풀었는지와 그래서 지금 어떤 상태인지를 함께 알린다.
      const before = current
      refreshBoard()
      if (next === 'open') toast('체크인을 열었어요. 마감할 때까지 열려 있어요.')
      else if (next === 'close') toast('마감했어요.')
      else toast(before ? releaseToast(before, after) : '다시 시간에 맞춰 열리고 닫혀요.')
    },
    onError: (error) => toast(errorMessage(error)),
  })
  const remove = useMutation({
    mutationFn: () => api.deleteSession(sessionId as number),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.sessions })
      toast('회차를 지웠어요.')
      void navigate('/admin/sessions', { replace: true })
    },
    onError: (error) => toast(errorMessage(error)),
  })

  if (board.error && !board.data) {
    return (
      <Notice
        title="현황을 불러오지 못했어요"
        tone="danger"
        action={
          <Button.Root variant="soft" onClick={() => void board.refetch()}>
            다시 시도
          </Button.Root>
        }
      >
        {errorMessage(board.error)}
      </Notice>
    )
  }

  const data = board.data
  const current = data?.session
  // 임원이 멈춰 둔 상태가 있을 때만 푸는 메뉴를 보여준다.
  const release = current ? releaseLabel(current) : null
  const attendances = data?.attendances ?? []
  const companions = attendances.reduce((sum, attendance) => sum + attendance.companions, 0)

  const copyBoard = async () => {
    if (!data) return
    toast((await copyText(boardText(data.session, data.attendances))) ? '출석 명단을 복사했어요.' : '복사하지 못했어요.')
  }

  // 넓은 화면의 아이콘만 있는 버튼은 가리키면 이름을 말한다. 그 말은 aria-label과 같다.
  const trigger = wide ? (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <Menu.Trigger
            render={<Button.Root variant="ghost" tone="neutral" size="sm" />}
            aria-label="회차 메뉴"
            disabled={!data}
          />
        }
      >
        <EllipsisIcon />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="bottom" sideOffset={4}>
          <Tooltip.Popup>회차 메뉴</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  ) : (
    <Menu.Trigger
      render={<Button.Root variant="ghost" tone="neutral" className="screen-icon-button" />}
      aria-label="회차 메뉴"
      disabled={!data}
    >
      <EllipsisIcon />
    </Menu.Trigger>
  )
  const menu = (
    <Menu.Root>
      {trigger}
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4}>
          <Menu.Popup>
            {/* 넓은 화면에서는 명단 복사가 표 위 도구 줄에 나와 있다. */}
            {!wide && <Menu.Item onClick={() => void copyBoard()}>출석 명단 복사</Menu.Item>}
            <Menu.Item onClick={() => setShowEvents(true)}>변경 기록 보기</Menu.Item>
            <Menu.Item onClick={() => setEditing(true)}>회차 고치기</Menu.Item>
            {release && <Menu.Item onClick={() => mode.mutate('auto')}>{release}</Menu.Item>}
            <Menu.Separator />
            <Menu.Item tone="danger" disabled={attendances.length > 0} onClick={() => setRemoving(true)}>
              {attendances.length > 0 ? '출석이 있어 지울 수 없어요' : '회차 지우기'}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )

  const wait = <Skeleton.Root variant="text" />
  const sessionLabel = (
    <div className="screen-label app-label-line">
      {current ? sessionTitle(current) : wait}
      {current && (
        <Badge.Root tone={BADGE_TONE[current.state]} size="sm">
          {stateLabel(current.state)}
        </Badge.Root>
      )}
    </div>
  )
  const nobody = '아직 체크인한 사람이 없어요. 휴대폰을 안 쓰는 분은 "사람 추가"로 넣어 주세요.'

  const sheets: ReactNode = current && (
    <>
      <AddPersonSheet
        open={adding}
        onOpenChange={setAdding}
        sessionId={current.id}
        attendances={attendances}
        onAdded={setBoard}
      />
      <AttendanceSheet attendance={picked} sessionId={current.id} onClose={() => setPicked(null)} onChanged={setBoard} />
      <EventsSheet open={showEvents} onOpenChange={setShowEvents} sessionId={current.id} />
      <SessionFormSheet
        open={editing}
        onOpenChange={setEditing}
        session={current}
        onSaved={() => {
          refreshBoard()
          toast('회차를 고쳤어요.')
        }}
      />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="이 회차를 지울까요?"
        confirmLabel="지우기"
        onConfirm={() => remove.mutate()}
      >
        {sessionMeta(current)} · 지운 뒤에는 되돌릴 수 없어요.
      </ConfirmDialog>
    </>
  )

  if (wide) {
    const officer = attendances.filter((attendance) => attendance.source === 'OFFICER').length
    const custom = attendances.filter((attendance) => attendance.rateKind === 'OVERRIDE').length
    const key = normalizeQuery(filter)
    const shown = key
      ? attendances.filter((attendance) => normalizeQuery(`${attendance.name}${attendance.note ?? ''}`).includes(key))
      : attendances
    return (
      <Shell area="admin" current={tab} busy={!data}>
        <PcHead title={title} crumbs={back ? [{ label: '회차', to: back }] : undefined}>
          {menu}
          <Button.Root variant="soft" size="sm" disabled={!data} onClick={() => setAdding(true)}>
            사람 추가
          </Button.Root>
          <StateAction size="sm" state={current?.state} pending={mode.isPending} onMode={(next) => mode.mutate(next)} />
        </PcHead>
        <div className="pc-summary">
          <div>
            {sessionLabel}
            <p className="screen-figure">{current ? `${current.headcount}명` : wait}</p>
            <div className="screen-summary-foot">{current ? (current.place ?? '장소를 적지 않았어요') : wait}</div>
            {current && <div className="screen-summary-foot app-summary-more">{stateReason(current)}</div>}
          </div>
          <Separator.Root orientation="vertical" />
          <div>
            <p className="screen-label">체크인</p>
            <p className="screen-figure">{data ? `${attendances.length}명` : wait}</p>
            <div className="screen-summary-foot">
              {data ? `직접 ${attendances.length - officer}명 · 임원 입력 ${officer}명 · 동반 ${companions}명` : wait}
            </div>
          </div>
          <Separator.Root orientation="vertical" />
          <div>
            <p className="screen-label">받을 돈</p>
            <p className="screen-figure">{data ? won(data.expectedTotal) : wait}</p>
            <div className="screen-summary-foot">
              {data ? (custom > 0 ? `${custom}명은 금액을 직접 정했어요.` : '이 회차에 매겨진 요금을 모두 더했어요.') : wait}
            </div>
          </div>
        </div>
        <section className="pc-section">
          <Toolbar.Root aria-label="명단 도구" className="pc-tools">
            <Input.Group size="sm" className="pc-history-search">
              <Input.Prefix>
                <SearchIcon />
              </Input.Prefix>
              <Toolbar.Input
                type="search"
                aria-label="체크인한 사람 찾기"
                placeholder="이름이나 소속으로 찾기"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            </Input.Group>
            {data && (
              <span className="pc-history-count">
                {key ? `${attendances.length}명 중 ${shown.length}명` : `${attendances.length}명`}
              </span>
            )}
            <Toolbar.Button data-align="end" disabled={!data} onClick={() => void copyBoard()}>
              <CopyIcon />
              출석 명단 복사
            </Toolbar.Button>
          </Toolbar.Root>
          <Table.Root aria-label="체크인한 사람">
            <Table.Header>
              <Table.Row>
                <Table.ColumnHeader>이름</Table.ColumnHeader>
                <Table.ColumnHeader>소속이나 별명</Table.ColumnHeader>
                <Table.ColumnHeader>체크인</Table.ColumnHeader>
                <Table.ColumnHeader>넣은 사람</Table.ColumnHeader>
                <Table.ColumnHeader align="end">동반</Table.ColumnHeader>
                <Table.ColumnHeader>요금</Table.ColumnHeader>
                <Table.ColumnHeader align="end">금액</Table.ColumnHeader>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {shown.map((attendance) => (
                <Table.Row key={attendance.id}>
                  <Table.RowHeader>
                    <Table.RowTrigger onClick={() => setPicked(attendance)}>{attendance.name}</Table.RowTrigger>
                  </Table.RowHeader>
                  <Table.Cell>{attendance.note}</Table.Cell>
                  <Table.Cell>{clockLabel(attendance.checkedInAt)}</Table.Cell>
                  <Table.Cell>{attendance.source === 'OFFICER' ? '임원' : '본인'}</Table.Cell>
                  <Table.Cell align="end">{attendance.companions > 0 ? `${attendance.companions}명` : ''}</Table.Cell>
                  <Table.Cell>{rateKindLabel(attendance.rateKind)}</Table.Cell>
                  <Table.Cell numeric>{won(attendance.amount)}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
          {data && attendances.length === 0 && <p className="app-note app-gap">{nobody}</p>}
          {data && attendances.length > 0 && shown.length === 0 && (
            <p className="app-note app-gap">찾는 사람이 체크인한 명단에 없어요. "사람 추가"로 넣을 수 있어요.</p>
          )}
        </section>
        {sheets}
      </Shell>
    )
  }

  return (
    <div className="screen">
      <Head title={title} back={back} end={menu} />
      <main className="screen-body" aria-busy={!data}>
        <section className="screen-section">
          {sessionLabel}
          <p className="screen-figure">{current ? `${current.headcount}명` : wait}</p>
          <div className="screen-summary-foot">
            {current
              ? `체크인 ${attendances.length}명 · 동반 ${companions}명${current.place ? ` · ${current.place}` : ''}`
              : wait}
          </div>
          <div className="screen-summary-foot app-summary-more">{data ? `받을 돈 ${won(data.expectedTotal)}` : wait}</div>
          {current && <div className="screen-summary-foot app-summary-more">{stateReason(current)}</div>}
          <div className="screen-actions app-gap">
            <Button.Root variant="soft" size="lg" disabled={!data} onClick={() => setAdding(true)}>
              사람 추가
            </Button.Root>
            <StateAction size="lg" state={current?.state} pending={mode.isPending} onMode={(next) => mode.mutate(next)} />
          </div>
        </section>
        <div className="screen-band" />
        <div className="screen-section-head">
          <h2>체크인한 사람</h2>
          {data && <span>{attendances.length}명</span>}
        </div>
        <div className="screen-list">
          {data && attendances.length === 0 && (
            <div className="screen-row">
              <div className="screen-row-main">
                <div className="screen-row-meta">{nobody}</div>
              </div>
            </div>
          )}
          {attendances.map((attendance) => (
            <button
              key={attendance.id}
              type="button"
              className="screen-row pc-row-button"
              onClick={() => setPicked(attendance)}
            >
              <div className="screen-row-main">
                <div className="screen-row-title">
                  {attendance.name}
                  {attendance.source === 'OFFICER' && <Badge.Root size="sm">임원 입력</Badge.Root>}
                </div>
                <div className="screen-row-meta">
                  {/* 오른쪽 금액이 왜 그만큼인지를 메타가 말한다. */}
                  {[
                    attendance.note,
                    clockLabel(attendance.checkedInAt),
                    rateKindLabel(attendance.rateKind),
                    companionsLabel(attendance.companions),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <div className="screen-amount">{won(attendance.amount)}</div>
            </button>
          ))}
        </div>
      </main>
      <AdminTabs current={tab} />
      {sheets}
    </div>
  )
}

/** 상태에 맞는 다음 행동 하나. 마감한 회차에는 채운 버튼을 두지 않는다. */
function StateAction({
  state,
  pending,
  onMode,
  size,
}: {
  state: SessionState | undefined
  pending: boolean
  onMode: (mode: 'open' | 'close') => void
  /** 좁은 화면의 요약 아래는 lg, 넓은 화면의 머리는 sm. */
  size: 'sm' | 'lg'
}) {
  if (state === undefined) {
    return (
      <Button.Root size={size} disabled focusableWhenDisabled>
        불러오고 있어요
      </Button.Root>
    )
  }
  if (state === 'SCHEDULED') {
    return (
      <Button.Root size={size} loading={pending} onClick={() => onMode('open')}>
        지금 열기
      </Button.Root>
    )
  }
  if (state === 'CLOSED') {
    return (
      <Button.Root variant="soft" tone="neutral" size={size} loading={pending} onClick={() => onMode('open')}>
        다시 열기
      </Button.Root>
    )
  }
  return (
    <Button.Root size={size} loading={pending} onClick={() => onMode('close')}>
      마감하기
    </Button.Root>
  )
}

interface AddPersonSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId: number
  attendances: Attendance[]
  onAdded: (board: Board) => void
}

/** 빠진 사람을 찾아 바로 넣는다. 여러 명을 이어서 넣을 수 있게 시트는 닫지 않는다. */
function AddPersonSheet({ open, onOpenChange, sessionId, attendances, onAdded }: AddPersonSheetProps) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const people = useAdminPeople(query, open)
  const name = cleanName(query)
  const present = new Set(attendances.map((attendance) => attendance.personId))
  const matches = (people.data ?? []).filter((person) => person.active)
  const exact = matches.some((person) => sameName(person.name, name))

  useEffect(() => {
    if (open) setQuery('')
  }, [open])

  const add = useMutation({
    mutationFn: (input: { personId: number; label: string } | { name: string; label: string }) =>
      api.addAttendance(sessionId, 'personId' in input ? { personId: input.personId } : { name: input.name }),
    onSuccess: (next, input) => {
      onAdded(next)
      void queryClient.invalidateQueries({ queryKey: keys.allPeople })
      toast(`${input.label} 님을 넣었어요.`)
      setQuery('')
    },
    onError: (error) => toast(errorMessage(error)),
  })

  return (
    <EdgeSheet open={open} onOpenChange={onOpenChange} title="사람 추가">
      <Input.Group>
        <Input.Prefix>
          <SearchIcon />
        </Input.Prefix>
        <Input.Root
          type="text"
          aria-label="이름 찾기"
          placeholder="이름"
          value={query}
          onValueChange={(value) => setQuery(value)}
          autoComplete="off"
        />
        {query && (
          <Input.Action aria-label="지우기" onClick={() => setQuery('')}>
            <XIcon />
          </Input.Action>
        )}
      </Input.Group>
      <div className="app-sheet-list" aria-live="polite">
        {!name && <p className="app-note app-gap">이름을 적으면 바로 아래에서 골라 넣을 수 있어요.</p>}
        {name &&
          matches.map((person) => {
            const here = present.has(person.id)
            return (
              <button
                key={person.id}
                type="button"
                className="screen-row pc-row-button"
                disabled={here || add.isPending}
                onClick={() => add.mutate({ personId: person.id, label: person.name })}
              >
                <div className="screen-row-main">
                  <div className="screen-row-title">{person.name}</div>
                  <div className="screen-row-meta">
                    {[person.note, here ? '이미 체크인했어요' : `출석 ${person.attendCount}회`].filter(Boolean).join(' · ')}
                  </div>
                </div>
                {!here && <span className="screen-done">넣기</span>}
              </button>
            )
          })}
        {name.length >= 2 && people.isSuccess && !exact && (
          <button
            type="button"
            className="screen-row pc-row-button"
            disabled={add.isPending}
            onClick={() => add.mutate({ name, label: name })}
          >
            <div className="screen-row-main">
              <div className="screen-row-title">"{name}" 새로 만들어 넣기</div>
              <div className="screen-row-meta">명단에 없는 이름이에요.</div>
            </div>
          </button>
        )}
      </div>
    </EdgeSheet>
  )
}

interface AttendanceSheetProps {
  attendance: Attendance | null
  sessionId: number
  onClose: () => void
  onChanged: (board: Board) => void
}

/** 출석 한 줄: 같이 온 사람 수를 고치거나 출석을 취소한다. 총무는 이 출석의 금액만 따로 정할 수 있다. */
function AttendanceSheet({ attendance, sessionId, onClose, onChanged }: AttendanceSheetProps) {
  const toast = useToast()
  const wide = useWide()
  const treasurer = useSession().adminRole === 'TREASURER'
  const [draft, setDraft] = useState(0)
  const [overriding, setOverriding] = useState(false)
  const [amountText, setAmountText] = useState('')
  const [reason, setReason] = useState('')
  // 닫히는 동안에도 글이 남아 있게 마지막으로 연 줄을 기억한다.
  const [shown, setShown] = useState<Attendance | null>(null)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!attendance) return
    setShown(attendance)
    setDraft(attendance.companions)
    setOverriding(false)
  }, [attendance])

  const save = useMutation({
    mutationFn: () => api.updateAttendance(sessionId, (shown as Attendance).id, draft),
    onSuccess: (next) => {
      onChanged(next)
      onClose()
      toast('같이 온 사람 수를 고쳤어요.')
    },
    onError: (error) => toast(errorMessage(error)),
  })
  const remove = useMutation({
    mutationFn: () => api.removeAttendance(sessionId, (shown as Attendance).id),
    onSuccess: (next) => {
      onChanged(next)
      onClose()
      toast(`${shown?.name} 님 출석을 취소했어요.`)
    },
    onError: (error) => toast(errorMessage(error)),
  })

  const override = useMutation({
    mutationFn: (input: { amount: number; reason: string } | null) =>
      input
        ? api.setOverride(sessionId, (shown as Attendance).id, input)
        : api.clearOverride(sessionId, (shown as Attendance).id),
    onSuccess: (next, input) => {
      onChanged(next)
      onClose()
      toast(input ? `${shown?.name} 님은 이번만 ${won(input.amount)}으로 정했어요.` : '원래 요금으로 돌렸어요.')
    },
    onError: (error) => toast(errorMessage(error)),
  })
  const startOverride = () => {
    setAmountText(shown ? String(shown.amount) : '')
    setReason(shown?.overrideReason ?? '')
    setOverriding(true)
  }

  if (overriding && shown) {
    const amount = parseWon(amountText)
    const why = amount === null ? '금액을 적어 주세요' : !reason.trim() ? '사유를 적어 주세요' : null
    return (
      <EdgeSheet
        open={attendance !== null}
        onOpenChange={(open) => !open && onClose()}
        title="이번만 금액 정하기"
        description={`${shown.name} 님의 이번 출석만 바꿔요. 적은 금액이 같이 온 사람 몫까지 든 전부예요.`}
        footer={
          <>
            <FootButton variant="soft" tone="neutral" onClick={() => setOverriding(false)}>
              돌아가기
            </FootButton>
            <FootButton
              disabled={why !== null}
              focusableWhenDisabled
              loading={override.isPending}
              onClick={() => amount !== null && override.mutate({ amount, reason: reason.trim() })}
            >
              {why ?? `${won(amount as number)}으로 정하기`}
            </FootButton>
          </>
        }
      >
        <div className={wide ? 'pc-sheet-form' : 'app-stack app-gap'}>
          <Field.Root>
            <Field.Label>이번에 낼 금액</Field.Label>
            <Input.Root
              inputMode="numeric"
              autoComplete="off"
              value={amountText}
              onValueChange={(value) => setAmountText(value)}
            />
            <Field.Description>받지 않으면 0을 적어 주세요.</Field.Description>
          </Field.Root>
          <Field.Root>
            <Field.Label>사유</Field.Label>
            <Input.Root value={reason} onValueChange={(value) => setReason(value)} maxLength={100} autoComplete="off" />
            <Field.Description>변경 기록과 장부에 남아요.</Field.Description>
          </Field.Root>
        </div>
      </EdgeSheet>
    )
  }

  return (
    <>
      <EdgeSheet
        open={attendance !== null}
        onOpenChange={(open) => !open && onClose()}
        title={shown?.name ?? ''}
        description={
          shown
            ? [shown.note, `${clockLabel(shown.checkedInAt)} 체크인`, shown.source === 'OFFICER' ? '임원 입력' : '직접 체크인']
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        footer={
          <>
            <FootButton variant="soft" tone="danger" loading={remove.isPending} onClick={() => setConfirming(true)}>
              출석 취소
            </FootButton>
            <FootButton
              disabled={draft === shown?.companions}
              focusableWhenDisabled
              loading={save.isPending}
              onClick={() => save.mutate()}
            >
              {draft === shown?.companions
                ? '바꾼 것이 없어요'
                : draft > 0
                  ? `동반 ${draft}명으로 고치기`
                  : '동반 없음으로 고치기'}
            </FootButton>
          </>
        }
      >
        <dl className="screen-receipt app-gap">
          <dt>같이 온 사람</dt>
          <dd>
            <CompanionStepper value={draft} onChange={setDraft} />
          </dd>
          {shown && (
            <>
              <dt>요금</dt>
              <dd>{rateKindLabel(shown.rateKind)}</dd>
              {shown.overrideReason && (
                <>
                  <dt>직접 정한 사유</dt>
                  <dd>{shown.overrideReason}</dd>
                </>
              )}
              <dt data-total>이번에 낼 금액</dt>
              <dd data-total>{won(shown.amount)}</dd>
            </>
          )}
        </dl>
        {draft !== shown?.companions && (
          <p className="app-note app-gap">같이 온 사람 수를 고치면 금액도 다시 매겨요.</p>
        )}
        {treasurer && shown && (
          <div className="screen-links app-gap">
            <button type="button" className="screen-link screen-link-action" onClick={startOverride}>
              {shown.rateKind === 'OVERRIDE' ? '직접 정한 금액 고치기' : '이번만 금액 정하기'}
            </button>
            {shown.rateKind === 'OVERRIDE' && (
              <>
                <Separator.Root orientation="vertical" />
                <button
                  type="button"
                  className="screen-link screen-link-action"
                  disabled={override.isPending}
                  onClick={() => override.mutate(null)}
                >
                  원래대로
                </button>
              </>
            )}
          </div>
        )}
      </EdgeSheet>
      {/* 발의 왼쪽은 다른 시트에서 "그만두기" 자리라 잘못 누르기 쉽다. 한 번 더 묻는다. */}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`${shown?.name ?? ''} 님 출석을 취소할까요?`}
        confirmLabel="취소하기"
        cancelLabel="그대로 두기"
        onConfirm={() => remove.mutate()}
      >
        체크인한 시각이 지워져요. 다시 넣으려면 "사람 추가"로 넣어야 해요.
      </ConfirmDialog>
    </>
  )
}

function EventsSheet({
  open,
  onOpenChange,
  sessionId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId: number
}) {
  const events = useQuery({
    queryKey: keys.events(sessionId),
    queryFn: () => api.getEvents(sessionId),
    enabled: open,
    staleTime: 0,
  })
  return (
    <EdgeSheet open={open} onOpenChange={onOpenChange} title="변경 기록">
      <div className="app-sheet-list">
        {events.isPending && <p className="app-note">불러오고 있어요.</p>}
        {events.error && <p className="app-note">{errorMessage(events.error)}</p>}
        {events.data?.length === 0 && <p className="app-note">아직 기록이 없어요.</p>}
        {events.data?.map((event, index) => (
          <div key={`${event.at}-${index}`} className="screen-row">
            <div className="screen-row-main">
              <div className="screen-row-label">{event.detail}</div>
              <div className="screen-row-meta">
                {event.actor} · {stampLabel(event.at)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </EdgeSheet>
  )
}
