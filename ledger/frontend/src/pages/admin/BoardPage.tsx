import { Badge, Button, EmptyState, Input, Menu, Skeleton } from '@es-kimo/design-system'
import { CalendarIcon, EllipsisIcon, SearchIcon, XIcon } from '@es-kimo/design-system/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AdminTabs } from '../../components/AdminTabs'
import { CompanionStepper } from '../../components/CompanionStepper'
import { Head, Notice } from '../../components/Screen'
import { SessionFormSheet } from '../../components/SessionFormSheet'
import { BottomSheet, ConfirmDialog } from '../../components/Sheets'
import { useToast } from '../../components/Toasts'
import { api, errorMessage, serverNow } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { clockLabel, stampLabel, todayInKst } from '../../lib/dates'
import { boardText } from '../../lib/exportText'
import { keys, useAdminPeople, useBoard, useSessions } from '../../lib/queries'
import { cleanName, sameName } from '../../lib/search'
import { pickCurrentSession, sessionMeta, sessionTitle, stateLabel } from '../../lib/sessionText'
import type { Attendance, Board, SessionState } from '../../lib/types'

/** 임원의 홈. 지금 봐야 할 회차의 현황을 보여준다. */
export function CurrentBoardPage() {
  const sessions = useSessions()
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
    return (
      <div className="screen">
        <Head title="현황" />
        <main className="screen-body screen-center">
          <EmptyState.Root>
            <EmptyState.Icon>
              <CalendarIcon />
            </EmptyState.Icon>
            <EmptyState.Title>예정된 회차가 없어요</EmptyState.Title>
            <EmptyState.Description>
              대관 날짜로 회차를 만들면 그날 체크인한 사람이 여기에 모여요.
            </EmptyState.Description>
            <EmptyState.Actions>
              <Button.Root render={<Link to="/admin/sessions?new=1" />} nativeButton={false} variant="soft">
                회차 만들기
              </Button.Root>
            </EmptyState.Actions>
          </EmptyState.Root>
        </main>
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
    onSuccess: (_, next) => {
      refreshBoard()
      toast(next === 'open' ? '체크인을 열었어요.' : next === 'close' ? '마감했어요.' : '시간에 맡겼어요.')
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
  const attendances = data?.attendances ?? []
  const companions = attendances.reduce((sum, attendance) => sum + attendance.companions, 0)

  const copyBoard = async () => {
    if (!data) return
    toast((await copyText(boardText(data.session, data.attendances))) ? '출석 명단을 복사했어요.' : '복사하지 못했어요.')
  }

  const menu = (
    <Menu.Root>
      <Menu.Trigger
        render={<Button.Root variant="ghost" tone="neutral" className="screen-icon-button" />}
        aria-label="회차 메뉴"
        disabled={!data}
      >
        <EllipsisIcon />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4}>
          <Menu.Popup>
            <Menu.Item onClick={() => void copyBoard()}>출석 명단 복사</Menu.Item>
            <Menu.Item onClick={() => setShowEvents(true)}>변경 기록 보기</Menu.Item>
            <Menu.Item onClick={() => setEditing(true)}>회차 고치기</Menu.Item>
            <Menu.Item onClick={() => mode.mutate('auto')}>시간에 맡기기</Menu.Item>
            <Menu.Separator />
            <Menu.Item
              tone="danger"
              disabled={attendances.length > 0}
              onClick={() => setRemoving(true)}
            >
              {attendances.length > 0 ? '출석이 있어 지울 수 없어요' : '회차 지우기'}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )

  return (
    <div className="screen">
      <Head title={title} back={back} end={menu} />
      <main className="screen-body" aria-busy={!data}>
        <section className="screen-section">
          <div className="screen-label app-label-line">
            {current ? sessionTitle(current) : <Skeleton.Root variant="text" />}
            {current && (
              <Badge.Root tone={BADGE_TONE[current.state]} size="sm">
                {stateLabel(current.state)}
              </Badge.Root>
            )}
          </div>
          <p className="screen-figure">{current ? `${current.headcount}명` : <Skeleton.Root variant="text" />}</p>
          <div className="screen-summary-foot">
            {current ? (
              `체크인 ${attendances.length}명 · 동반 ${companions}명${current.place ? ` · ${current.place}` : ''}`
            ) : (
              <Skeleton.Root variant="text" />
            )}
          </div>
          <div className="screen-actions app-gap">
            <Button.Root variant="soft" size="lg" disabled={!data} onClick={() => setAdding(true)}>
              사람 추가
            </Button.Root>
            <StateAction state={current?.state} pending={mode.isPending} onMode={(next) => mode.mutate(next)} />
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
                <div className="screen-row-meta">
                  아직 체크인한 사람이 없어요. 휴대폰을 안 쓰는 분은 "사람 추가"로 넣어 주세요.
                </div>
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
                  {attendance.source === 'OFFICER' && (
                    <Badge.Root size="sm">임원 입력</Badge.Root>
                  )}
                </div>
                <div className="screen-row-meta">
                  {[attendance.note, clockLabel(attendance.checkedInAt)].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="screen-amount">{attendance.companions + 1}명</div>
            </button>
          ))}
        </div>
      </main>
      <AdminTabs current={tab} />

      {current && (
        <>
          <AddPersonSheet
            open={adding}
            onOpenChange={setAdding}
            sessionId={current.id}
            attendances={attendances}
            onAdded={setBoard}
          />
          <AttendanceSheet
            attendance={picked}
            sessionId={current.id}
            onClose={() => setPicked(null)}
            onChanged={setBoard}
          />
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
      )}
    </div>
  )
}

/** 상태에 맞는 다음 행동 하나. 마감한 회차에는 채운 버튼을 두지 않는다. */
function StateAction({
  state,
  pending,
  onMode,
}: {
  state: SessionState | undefined
  pending: boolean
  onMode: (mode: 'open' | 'close') => void
}) {
  if (state === undefined) {
    return (
      <Button.Root size="lg" disabled focusableWhenDisabled>
        불러오고 있어요
      </Button.Root>
    )
  }
  if (state === 'SCHEDULED') {
    return (
      <Button.Root size="lg" loading={pending} onClick={() => onMode('open')}>
        지금 열기
      </Button.Root>
    )
  }
  if (state === 'CLOSED') {
    return (
      <Button.Root variant="soft" tone="neutral" size="lg" loading={pending} onClick={() => onMode('open')}>
        다시 열기
      </Button.Root>
    )
  }
  return (
    <Button.Root size="lg" loading={pending} onClick={() => onMode('close')}>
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
    <BottomSheet open={open} onOpenChange={onOpenChange} title="사람 추가">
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
    </BottomSheet>
  )
}

interface AttendanceSheetProps {
  attendance: Attendance | null
  sessionId: number
  onClose: () => void
  onChanged: (board: Board) => void
}

/** 출석 한 줄: 같이 온 사람 수를 고치거나 출석을 취소한다. */
function AttendanceSheet({ attendance, sessionId, onClose, onChanged }: AttendanceSheetProps) {
  const toast = useToast()
  const [draft, setDraft] = useState(0)
  // 닫히는 동안에도 글이 남아 있게 마지막으로 연 줄을 기억한다.
  const [shown, setShown] = useState<Attendance | null>(null)

  useEffect(() => {
    if (!attendance) return
    setShown(attendance)
    setDraft(attendance.companions)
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

  return (
    <BottomSheet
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
          <Button.Root variant="soft" tone="danger" size="lg" loading={remove.isPending} onClick={() => remove.mutate()}>
            출석 취소
          </Button.Root>
          <Button.Root
            size="lg"
            disabled={draft === shown?.companions}
            focusableWhenDisabled
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {draft === shown?.companions ? '바꾼 것이 없어요' : draft > 0 ? `동반 ${draft}명으로 고치기` : '동반 없음으로 고치기'}
          </Button.Root>
        </>
      }
    >
      <dl className="screen-receipt app-gap">
        <dt>같이 온 사람</dt>
        <dd>
          <CompanionStepper value={draft} onChange={setDraft} />
        </dd>
      </dl>
    </BottomSheet>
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
    <BottomSheet open={open} onOpenChange={onOpenChange} title="변경 기록">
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
    </BottomSheet>
  )
}
