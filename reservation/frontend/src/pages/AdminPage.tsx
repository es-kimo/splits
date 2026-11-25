import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ErrorBox, useAdminAction } from '../components/adminAction'
import { MemberGate, useClubContext, useMe } from '../components/ClubGate'
import { EventsFold, PeopleFold } from '../components/Folds'
import { PlanCalendar } from '../components/PlanCalendar'
import { QuickReport } from '../components/QuickReport'
import { ExtraReservationDetailSheet, ExtraReservationSheet, SlotSheet, type SlotSheetMode } from '../components/SlotSheet'
import { StatusLine } from '../components/StatusLine'
import { useToast } from '../components/Toast'
import { api, serverNow } from '../lib/api'
import { buildBoardView, isUnresolved, type SlotView } from '../lib/boardView'
import { copyText } from '../lib/clipboard'
import { COURTS } from '../lib/config'
import { courtPrefLabel, dateLabel, hoursLabel, kstTimeLabel } from '../lib/dates'
import { NO_ASSIGNEE_NAME, formatPlan, parsePlan, type PlanParseResult } from '../lib/planParser'
import { keys, useBoard, useServerNow } from '../lib/queries'
import { session, useSession } from '../lib/session'
import { buildPlanNotice, buildShareText } from '../lib/shareText'
import type { Board, PlanItem } from '../lib/types'

export function AdminPage() {
  const { club } = useClubContext()
  const { adminToken } = useSession()

  return (
    <>
      <header className="appbar is-wide">
        <div className="appbar-inner">
          <div className="appbar-title">
            <span>{club.name}</span>
            <b>관리자</b>
          </div>
          <Link to="/" className="appbar-btn">
            현황판으로
          </Link>
        </div>
      </header>
      {adminToken ? (
        <AdminContent />
      ) : (
        <main className="page">
          <PinForm />
        </main>
      )}
    </>
  )
}

function PinForm() {
  const [pin, setPin] = useState('')
  const { run, pending, error } = useAdminAction()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const token = await run(() => api.adminLogin(pin))
    if (token) session.setAdminToken(token)
  }

  return (
    <form className="center-screen" onSubmit={(event) => void submit(event)}>
      <h1 className="big-title">관리자 PIN을 넣어 주세요</h1>
      <p className="lead">계획과 모임원을 고칠 때만 필요해요.</p>
      <ErrorBox message={error} />
      <input
        className="input"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        aria-label="관리자 PIN"
        value={pin}
        onChange={(event) => setPin(event.target.value)}
      />
      <button type="submit" className="btn is-block" disabled={pending || pin.length < 4}>
        확인
      </button>
    </form>
  )
}

type AdminTab = 'home' | 'plan' | 'entry' | 'settings'

const ADMIN_TABS: { id: AdminTab; label: string }[] = [
  { id: 'home', label: '진행' },
  { id: 'plan', label: '배정' },
  { id: 'entry', label: '결과 입력' },
  { id: 'settings', label: '설정' },
]

/**
 * 관리자가 한 회차 동안 하는 일을 순서대로 돕는다.
 *  - 진행: 지금 어디까지 왔고 다음에 무엇을 하면 되는지
 *  - 배정: 누가 어디를 잡을지
 *  - 결과 입력: 카톡으로 받은 결과를 대신 넣기
 *  - 설정: 회차 정보, 모임원, 모임 링크
 */
function AdminContent() {
  const { club } = useClubContext()
  const [roundId, setRoundId] = useState<number | 'new' | null>(club.currentRoundId ?? 'new')
  const selected = typeof roundId === 'number' && club.rounds.some((round) => round.id === roundId) ? roundId : null
  const query = useBoard(selected)
  const board = query.data && query.data.round.id === selected ? query.data : null
  const [tab, setTab] = useState<AdminTab>('home')
  const [dirty, setDirty] = useState(false)

  const leaveOk = () => !dirty || window.confirm('저장하지 않은 배정이 있어요. 버리고 넘어갈까요?')
  const switchTab = (next: AdminTab) => {
    if (next === tab || !leaveOk()) return
    setDirty(false)
    setTab(next)
  }
  const switchRound = (next: number | 'new') => {
    if (!leaveOk()) return
    setDirty(false)
    setRoundId(next)
    if (next === 'new') setTab('settings')
  }
  const loading = selected !== null && board === null

  return (
    <>
      {club.rounds.length > 0 && (
        <div className="strip is-wide">
          <div className="strip-inner">
            <label className="round-pick">
              <span>회차</span>
              <select className="select" value={selected ?? 'new'} onChange={(event) => switchRound(event.target.value === 'new' ? 'new' : Number(event.target.value))}>
                {club.rounds.map((round) => (
                  <option key={round.id} value={round.id}>
                    {round.title}
                  </option>
                ))}
                <option value="new">새 회차 만들기</option>
              </select>
            </label>
          </div>
        </div>
      )}
      <div className="subbar is-wide">
        <div className="subbar-inner">
          <div className="tabs" role="tablist">
            {ADMIN_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`tab${tab === item.id ? ' is-active' : ''}`}
                onClick={() => switchTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <main className="page is-wide">
        {loading ? (
          <p className="hint">회차를 불러오는 중이에요.</p>
        ) : (
          <>
            {tab === 'home' && <AdminHome key={`home-${selected}`} board={board} onGo={switchTab} />}

            {tab === 'plan' &&
              (board ? (
                <PlanEditor key={`plan-${board.round.id}`} board={board} onDirtyChange={setDirty} />
              ) : (
                <NeedRound onGo={() => switchTab('settings')} />
              ))}

            {tab === 'entry' &&
              (board ? (
                <MemberGate inline>
                  <AdminEntry key={`entry-${board.round.id}`} board={board} />
                </MemberGate>
              ) : (
                <NeedRound onGo={() => switchTab('settings')} />
              ))}

            {tab === 'settings' && (
              <>
                <RoundSection
                  key={board ? `round-${board.round.id}` : 'new'}
                  board={board}
                  onSaved={(id) => {
                    setRoundId(id)
                    if (!board) setTab('home')
                  }}
                />
                <MembersSection />
                <LinkSection />
                <button type="button" className="text-btn" onClick={() => session.setAdminToken(null)}>
                  관리자 화면 잠그기
                </button>
              </>
            )}
          </>
        )}
      </main>
    </>
  )
}

function NeedRound({ onGo }: { onGo: () => void }) {
  return (
    <div className="empty">
      <h1 className="big-title">회차를 먼저 만들어 주세요</h1>
      <p className="lead">예약이 열리는 날짜와 시각을 넣으면 시작할 수 있어요.</p>
      <button type="button" className="btn" onClick={onGo}>
        회차 만들기
      </button>
    </div>
  )
}

interface Step {
  key: string
  title: string
  detail: string
  done: boolean
  /** 아래 고정 버튼에 쓰는 말. */
  label: string
  run: () => void
}

/**
 * 진행. 한 회차는 준비(모임원, 회차, 배정, 공지) → 당일(결과 받기) → 마무리(결과 올리기) 순서로 간다.
 * 끝난 단계는 체크로, 지금 할 단계는 아래 고정 버튼으로 보여준다.
 */
function AdminHome({ board, onGo }: { board: Board | null; onGo: (tab: AdminTab) => void }) {
  const { club, memberName } = useClubContext()
  const { clubToken } = useSession()
  const toast = useToast()
  const now = useServerNow(15_000)
  const view = useMemo(() => (board ? buildBoardView(board, club.members, null) : null), [board, club.members])

  const memberCount = club.members.filter((member) => member.active).length
  const slots = board?.slots ?? []
  const unassigned = slots.filter((slot) => slot.assigneeMemberId === null).length
  const unresolved = slots.filter(isUnresolved)
  const opened = board !== null && now >= Date.parse(board.round.opensAt)

  const copy = async (text: string, done: string) => {
    const ok = await copyText(text)
    toast(ok ? done : '복사하지 못했어요. 다시 눌러 주세요.', ok ? 'info' : 'error')
  }
  const copyNotice = () => {
    if (!board) return
    void copy(buildPlanNotice({ board, memberName, link: `${window.location.origin}/g/${clubToken ?? ''}` }), '계획 공지를 복사했어요. 카톡방에 붙여넣어 주세요.')
  }
  const copyResult = () => {
    if (!board) return
    void copy(buildShareText({ board, memberName, link: window.location.origin, nowMs: serverNow() }), '결과를 복사했어요. 카톡방에 붙여넣어 주세요.')
  }

  const steps: Step[] = [
    {
      key: 'members',
      title: '모임원 넣기',
      detail: memberCount > 0 ? `${memberCount}명` : '아직 없어요',
      done: memberCount > 0,
      label: '모임원 넣으러 가기',
      run: () => onGo('settings'),
    },
    {
      key: 'round',
      title: '회차 만들기',
      detail: board
        ? `${kstTimeLabel(Date.parse(board.round.opensAt))}에 열려요${board.round.bookingUrl ? '' : ' · 예약 사이트 주소가 없어요'}`
        : '예약이 열리는 날짜와 시각을 넣어요',
      done: board !== null,
      label: '회차 만들러 가기',
      run: () => onGo('settings'),
    },
    {
      key: 'plan',
      title: '누가 어디를 잡을지 정하기',
      detail: slots.length === 0 ? '아직 계획이 없어요' : `${slots.length}건${unassigned > 0 ? ` · 담당 없음 ${unassigned}건` : ''}`,
      done: slots.length > 0 && unassigned === 0,
      label: slots.length === 0 ? '배정 시작하기' : `담당 없는 ${unassigned}건 배정하기`,
      run: () => onGo(board ? 'plan' : 'settings'),
    },
    {
      key: 'notice',
      title: '계획을 카톡방에 올리기',
      detail: '계획과 들어오는 주소를 한 번에 복사해요',
      // 올렸는지는 알 수 없다. 예약이 열렸으면 지난 단계로 본다.
      done: opened,
      label: '계획 공지 복사',
      run: copyNotice,
    },
    {
      key: 'entry',
      title: '결과 받기',
      detail: !opened ? '예약이 열리면 누가 답했는지 여기서 봐요' : unresolved.length > 0 ? `${unresolved.length}건이 아직 답이 없어요` : '모두 답했어요',
      done: opened && slots.length > 0 && unresolved.length === 0,
      label: `답 없는 ${unresolved.length}건 넣으러 가기`,
      run: () => onGo(board ? 'entry' : 'settings'),
    },
    {
      key: 'result',
      title: '결과를 카톡방에 올리기',
      detail: '확보한 시간과 놓친 시간을 정리해 복사해요',
      done: false,
      label: '카톡에 올릴 결과 복사',
      run: copyResult,
    },
  ]
  const currentIndex = steps.findIndex((step) => !step.done)
  const current = steps[currentIndex]

  // 답이 없는 계획을 담당자별로 묶는다. 누구에게 물어봐야 하는지 바로 보이게 한다.
  const waiting = useMemo(() => {
    const counts = new Map<number | null, number>()
    for (const slot of unresolved) counts.set(slot.assigneeMemberId, (counts.get(slot.assigneeMemberId) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
    // unresolved는 board.slots에서 매번 새로 만든다. 현황판이 바뀔 때만 다시 센다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.slots])

  return (
    <>
      {board && <StatusLine board={board} />}

      <section className="block" aria-label="진행 단계">
        <div className="block-head">
          <h2>이번 회차 진행</h2>
          <span className="count">
            {currentIndex + 1}/{steps.length}단계
          </span>
        </div>
        <ol className="steps">
          {steps.map((step, index) => {
            const state = step.done ? 'is-done' : index === currentIndex ? 'is-now' : 'is-todo'
            return (
              <li key={step.key}>
                <button type="button" className={`step ${state}`} onClick={step.run}>
                  <span className="step-mark" aria-hidden="true">
                    {step.done ? '✓' : index + 1}
                  </span>
                  <span className="step-main">
                    <b>{step.title}</b>
                    <span>{step.detail}</span>
                  </span>
                  {index === currentIndex && <span className="badge is-solid">지금</span>}
                </button>
              </li>
            )
          })}
        </ol>
      </section>

      {board && opened && waiting.length > 0 && (
        <section className="block" aria-label="답이 없는 사람">
          <div className="block-head">
            <h2>아직 답이 없는 사람</h2>
            <span className="count">{unresolved.length}건</span>
          </div>
          <div className="rows">
            {waiting.map(([memberId, count]) => (
              <button key={memberId ?? 'none'} type="button" className="row-btn" onClick={() => onGo('entry')}>
                <span className="row-main">
                  <b>{memberId === null ? '담당 없음' : memberName(memberId)}</b>
                </span>
                <span className="row-side">{count}건 남음</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {board && view && (
        <div className="menu">
          <PeopleFold people={view.people} />
          <EventsFold roundId={board.round.id} version={board.round.version} />
        </div>
      )}

      <div className="dock">
        <div className="dock-inner">
          <button type="button" className="btn is-point is-block" onClick={current.run}>
            {current.label}
          </button>
        </div>
      </div>
    </>
  )
}

type EntrySheet = { kind: 'slot'; slotId: number; mode: SlotSheetMode } | { kind: 'extra' } | { kind: 'extraDetail'; reservationId: number } | null

/**
 * 결과 입력. 모임원이 카톡으로 "3번 잡았어요"처럼 알려 온 것을 관리자가 대신 넣는다.
 * 담당자별로 묶어서, 코트가 정해진 계획은 한 번 눌러 끝낸다.
 */
function AdminEntry({ board }: { board: Board }) {
  const { club, memberName } = useClubContext()
  const me = useMe()
  const view = useMemo(() => buildBoardView(board, club.members, null), [board, club.members])
  const [onlyOpen, setOnlyOpen] = useState(true)
  const [sheet, setSheet] = useState<EntrySheet>(null)

  const slots = view.byDate.flatMap((group) => group.slots)
  const openCount = slots.filter(isUnresolved).length
  const shown = onlyOpen ? slots.filter(isUnresolved) : slots

  const groups = useMemo(() => {
    const map = new Map<number | null, SlotView[]>()
    for (const slot of shown) map.set(slot.assigneeMemberId, [...(map.get(slot.assigneeMemberId) ?? []), slot])
    const order = new Map(club.members.map((member, index) => [member.id, index]))
    // 담당 없는 계획은 맨 아래에 둔다.
    return [...map.entries()].sort((a, b) => (a[0] === null ? 1 : b[0] === null ? -1 : (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0)))
    // shown은 매번 새 배열이다. 현황판이나 보기 방식이 바뀔 때만 다시 묶는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.slots, onlyOpen, club.members])

  const openSlot = sheet?.kind === 'slot' ? slots.find((slot) => slot.id === sheet.slotId) : undefined
  const openReservation = sheet?.kind === 'extraDetail' ? board.reservations.find((reservation) => reservation.id === sheet.reservationId) : undefined

  return (
    <>
      <section className="block" aria-label="결과 입력">
        <p className="hint">카톡으로 받은 결과를 대신 넣어요. {me.name}님이 넣은 것으로 기록에 남아요.</p>
        <div className="chip-row" role="group" aria-label="보기">
          <button type="button" className={`chip${onlyOpen ? ' is-active' : ''}`} aria-pressed={onlyOpen} onClick={() => setOnlyOpen(true)}>
            답 없는 것 {openCount}
          </button>
          <button type="button" className={`chip${onlyOpen ? '' : ' is-active'}`} aria-pressed={!onlyOpen} onClick={() => setOnlyOpen(false)}>
            전체 {slots.length}
          </button>
        </div>
      </section>

      {groups.length === 0 && (
        <div className="empty">
          <h1 className="big-title">{slots.length === 0 ? '아직 계획이 없어요' : '모두 답했어요'}</h1>
          {slots.length > 0 && (
            <button type="button" className="btn is-ghost" onClick={() => setOnlyOpen(false)}>
              전체 보기
            </button>
          )}
        </div>
      )}

      {groups.map(([memberId, groupSlots]) => {
        const left = groupSlots.filter(isUnresolved).length
        return (
          <section key={memberId ?? 'none'} className="block" aria-label={memberId === null ? '담당 없음' : memberName(memberId)}>
            <div className="block-head">
              <h2>{memberId === null ? '담당 없음' : memberName(memberId)}</h2>
              <span className="count">{left > 0 ? `${left}건 남음` : '끝'}</span>
            </div>
            <div className="quick-list">
              {groupSlots.map((slot) => (
                <QuickReport
                  key={slot.id}
                  board={board}
                  slot={slot}
                  bookerId={slot.assigneeMemberId}
                  variant="admin"
                  onDetail={(mode) => setSheet({ kind: 'slot', slotId: slot.id, mode })}
                />
              ))}
            </div>
          </section>
        )
      })}

      {!onlyOpen && view.unplanned.length > 0 && (
        <section className="block" aria-label="계획에 없던 예약">
          <div className="block-head">
            <h2>계획에 없던 예약</h2>
            <span className="count">{view.unplanned.length}건</span>
          </div>
          <div className="rows">
            {view.unplanned.map((reservation) => (
              <button key={reservation.id} type="button" className="row-btn" onClick={() => setSheet({ kind: 'extraDetail', reservationId: reservation.id })}>
                <span className="row-main">
                  <b>
                    {dateLabel(reservation.playDate)} {hoursLabel(reservation.startHour, reservation.endHour)}
                  </b>
                  <span>
                    <strong>{memberName(reservation.bookerMemberId)}</strong> · {reservation.courtNo}번 코트
                  </span>
                </span>
                <span className="badge is-point">계획 외</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <button type="button" className="text-btn" onClick={() => setSheet({ kind: 'extra' })}>
        + 계획에 없던 예약 넣기
      </button>

      {sheet?.kind === 'slot' && openSlot && (
        <SlotSheet key={`${openSlot.id}-${sheet.mode}`} board={board} slot={openSlot} initialMode={sheet.mode} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'extra' && <ExtraReservationSheet board={board} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'extraDetail' && openReservation && (
        <ExtraReservationDetailSheet board={board} reservation={openReservation} onClose={() => setSheet(null)} />
      )}
    </>
  )
}

/** 계획을 고치는 두 가지 방법. 달력이 기본이고, 카톡 공지 글을 통째로 붙여넣는 방법은 그 아래에 둔다. */
function PlanEditor({ board, onDirtyChange }: { board: Board; onDirtyChange: (dirty: boolean) => void }) {
  const [mode, setMode] = useState<'calendar' | 'text'>('calendar')
  const [dirty, setDirty] = useState(false)

  const report = (next: boolean) => {
    setDirty(next)
    onDirtyChange(next)
  }

  if (mode === 'text') {
    return (
      <>
        <button type="button" className="text-btn is-back" onClick={() => setMode('calendar')}>
          ‹ 달력으로 돌아가기
        </button>
        <PlanSection board={board} />
      </>
    )
  }

  return (
    <>
      <PlanCalendar board={board} onDirtyChange={report} />
      <button
        type="button"
        className="text-btn"
        onClick={() => {
          if (dirty && !window.confirm('저장하지 않은 배정이 있어요. 버리고 넘어갈까요?')) return
          report(false)
          setMode('text')
        }}
      >
        카톡 공지 글을 붙여넣어 한 번에 넣기
      </button>
    </>
  )
}

function LinkSection() {
  const { clubToken } = useSession()
  const toast = useToast()
  const link = `${window.location.origin}/g/${clubToken ?? ''}`

  return (
    <section className="block" aria-label="모임 링크">
      <div className="block-head">
        <h2>모임 링크</h2>
      </div>
      <div className="stack">
        <p className="hint">이 링크로 들어온 사람은 이름을 고르고 바로 쓸 수 있어요. 모임 카톡방에만 올려 주세요.</p>
        <button
          type="button"
          className="btn is-ghost is-block"
          onClick={() => void copyText(link).then((ok) => toast(ok ? '링크를 복사했어요.' : '복사하지 못했어요.', ok ? 'info' : 'error'))}
        >
          링크 복사
        </button>
      </div>
    </section>
  )
}

function MembersSection() {
  const { club } = useClubContext()
  const queryClient = useQueryClient()
  const { run, pending, error } = useAdminAction()
  const [name, setName] = useState('')
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.club })

  const add = async (event: FormEvent) => {
    event.preventDefault()
    if ((await run(() => api.addMember(name))) !== undefined) {
      setName('')
      await refresh()
    }
  }

  const rename = async (memberId: number, current: string) => {
    const next = window.prompt('새 이름을 적어 주세요.', current)?.trim()
    if (!next || next === current) return
    if ((await run(() => api.updateMember(memberId, { name: next }))) !== undefined) await refresh()
  }

  const setActive = async (memberId: number, active: boolean) => {
    if ((await run(() => api.updateMember(memberId, { active }))) !== undefined) await refresh()
  }

  return (
    <section className="block" aria-label="모임원">
      <div className="block-head">
        <h2>모임원</h2>
        <span className="count">{club.members.filter((member) => member.active).length}명</span>
      </div>
      <div className="stack">
        <ErrorBox message={error} />
        {club.members.map((member) => (
          <div key={member.id} className="row">
            <span className="grow" style={{ fontWeight: 700, color: member.active ? undefined : 'var(--faint-2)' }}>
              {member.name}
              {!member.active && ' (빠짐)'}
            </span>
            <button type="button" className="btn is-ghost is-small" disabled={pending} onClick={() => void rename(member.id, member.name)}>
              이름 고치기
            </button>
            <button type="button" className="btn is-ghost is-small" disabled={pending} onClick={() => void setActive(member.id, !member.active)}>
              {member.active ? '빼기' : '되살리기'}
            </button>
          </div>
        ))}
        <form className="row" onSubmit={(event) => void add(event)}>
          <input className="input grow" placeholder="이름" aria-label="추가할 이름" value={name} onChange={(event) => setName(event.target.value)} />
          <button type="submit" className="btn" disabled={pending || name.trim() === ''}>
            추가
          </button>
        </form>
      </div>
    </section>
  )
}

function RoundSection({ board, onSaved }: { board: Board | null; onSaved: (roundId: number) => void }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { run, pending, error } = useAdminAction()
  const round = board?.round ?? null
  const [title, setTitle] = useState(round?.title ?? '')
  // 서버는 항상 한국 시간(+09:00)으로 내려주므로 앞 16자가 곧 입력창 값이다.
  const [opensAt, setOpensAt] = useState(round?.opensAt.slice(0, 16) ?? '')
  const [bookingUrl, setBookingUrl] = useState(round?.bookingUrl ?? '')
  const [courtLinks, setCourtLinks] = useState<Record<string, string>>(() =>
    Object.fromEntries(COURTS.map((court) => [String(court), round?.courtLinks[String(court)] ?? ''])),
  )

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const input = { title, opensAt, bookingUrl, courtLinks }
    const saved = await run(() => (round ? api.updateRound(round.id, input) : api.createRound(input)))
    if (!saved) return
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.club }),
      queryClient.invalidateQueries({ queryKey: keys.board(saved.id) }),
    ])
    toast(round ? '회차를 고쳤어요.' : '회차를 만들었어요.')
    onSaved(saved.id)
  }

  return (
    <section className="block" aria-label="회차 정보">
      <div className="block-head">
        <h2>{round ? '회차 정보' : '새 회차'}</h2>
      </div>
      <form className="stack" onSubmit={(event) => void save(event)}>
        <ErrorBox message={error} />
        <label className="field">
          <span>이름</span>
          <input className="input" placeholder="예: 1월 신정교 예약" value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="field">
          <span>예약이 열리는 일시</span>
          <input className="input" type="datetime-local" value={opensAt} onChange={(event) => setOpensAt(event.target.value)} />
        </label>
        <label className="field">
          <span>예약 사이트 주소</span>
          <input className="input" type="url" inputMode="url" placeholder="https://" value={bookingUrl} onChange={(event) => setBookingUrl(event.target.value)} />
        </label>
        {COURTS.map((court) => (
          <label key={court} className="field">
            <span>{court}번 코트 예약 페이지 주소 (없으면 비워 두세요)</span>
            <input
              className="input"
              type="url"
              inputMode="url"
              placeholder="https://"
              value={courtLinks[String(court)] ?? ''}
              onChange={(event) => setCourtLinks({ ...courtLinks, [String(court)]: event.target.value })}
            />
          </label>
        ))}
        <button type="submit" className="btn is-block" disabled={pending || title.trim() === '' || opensAt === ''}>
          {round ? '회차 정보 저장' : '회차 만들기'}
        </button>
      </form>
    </section>
  )
}

function PlanSection({ board }: { board: Board }) {
  const { club, memberName } = useClubContext()
  const queryClient = useQueryClient()
  const toast = useToast()
  const { run, pending, error } = useAdminAction()

  const initialText = useMemo(
    () =>
      formatPlan(
        board.slots.map((slot) => ({
          slotNo: slot.slotNo,
          playDate: slot.playDate,
          startHour: slot.startHour,
          endHour: slot.endHour,
          courtPref: slot.courtPref,
          assigneeName: slot.assigneeMemberId === null ? null : memberName(slot.assigneeMemberId),
        })),
      ),
    // 처음 열 때의 계획만 글로 옮긴다. 이후에는 사용자가 고치는 글이 기준이다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const [text, setText] = useState(initialText)
  const [preview, setPreview] = useState<PlanParseResult | null>(null)

  const base = useMemo(() => {
    const [year, month] = board.round.opensAt.split('-').map(Number)
    return { year, month }
  }, [board.round.opensAt])

  const idByName = useMemo(
    () => new Map(club.members.filter((member) => member.active).map((member) => [member.name, member.id])),
    [club.members],
  )
  const unknownNames = useMemo(() => {
    if (!preview) return []
    const names = preview.lines.map((line) => line.name).filter((name) => name !== NO_ASSIGNEE_NAME && !idByName.has(name))
    return [...new Set(names)]
  }, [preview, idByName])

  const addMembers = async () => {
    for (const name of unknownNames) {
      if ((await run(() => api.addMember(name))) === undefined) break
    }
    await queryClient.invalidateQueries({ queryKey: keys.club })
  }

  const save = async () => {
    if (!preview) return
    const items: PlanItem[] = preview.lines.map((line) => ({
      slotNo: line.slotNo,
      playDate: line.playDate,
      startHour: line.startHour,
      endHour: line.endHour,
      courtPref: line.courtPref,
      assigneeMemberId: idByName.get(line.name) ?? null,
    }))
    const saved = await run(() => api.savePlan(board.round.id, items))
    if (!saved) return
    queryClient.setQueryData(keys.board(board.round.id), saved)
    toast(`계획 ${items.length}건을 저장했어요.`)
    setPreview(null)
  }

  const canSave = preview !== null && preview.errors.length === 0 && unknownNames.length === 0

  return (
    <section className="block" aria-label="계획">
      <div className="block-head">
        <h2>공지 글로 넣기</h2>
        <span className="count">저장된 {board.slots.length}건</span>
      </div>
      <div className="stack">
        <p className="hint">
          카톡 공지에 쓰던 형식 그대로 붙여넣으면 돼요. 번호가 같은 줄은 고쳐지고, 여기 없는 번호는 지워져요. 이미 등록된 예약은 지워지지 않아요.
        </p>
        <textarea
          className="textarea"
          aria-label="계획"
          placeholder={'1. 이름 : [3번코트] 12/5(토) 16~18시\n2. 이름 : [아무코트] 12/27(일) 10~12시'}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setPreview(null)
          }}
        />
        <button type="button" className="btn is-ghost is-block" onClick={() => setPreview(parsePlan(text, base))}>
          읽어 보기
        </button>

        <ErrorBox message={error} />

        {preview && (
          <>
            {preview.errors.length > 0 && (
              <div className="note-box is-danger" role="alert">
                <b>읽지 못한 줄이 {preview.errors.length}개 있어요.</b>
                {preview.errors.map((item) => (
                  <p key={item.lineNo}>
                    {item.lineNo}번째 줄: {item.reason}
                  </p>
                ))}
              </div>
            )}
            {unknownNames.length > 0 && (
              <div className="note-box is-danger" role="alert">
                <p>
                  <b>모임원에 없는 이름이에요: {unknownNames.join(', ')}</b>
                </p>
                <p>오타면 위에서 고치고, 새로 온 분이면 추가해 주세요.</p>
                <button type="button" className="btn is-small" style={{ marginTop: 8 }} disabled={pending} onClick={() => void addMembers()}>
                  {unknownNames.length}명을 모임원으로 추가
                </button>
              </div>
            )}
            <table className="table">
              <thead>
                <tr>
                  <th className="num">번호</th>
                  <th>시간</th>
                  <th>코트</th>
                  <th>담당</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.map((line) => (
                  <tr key={line.slotNo}>
                    <td className="num">{line.slotNo}</td>
                    <td>
                      {dateLabel(line.playDate)} {hoursLabel(line.startHour, line.endHour)}
                      {line.warnings.map((warning) => (
                        <p key={warning} style={{ color: 'var(--danger)' }}>
                          {warning}
                        </p>
                      ))}
                    </td>
                    <td>{courtPrefLabel(line.courtPref)}</td>
                    <td>{line.name === NO_ASSIGNEE_NAME ? '없음' : line.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hint">
              {preview.lines.length}건 · 담당 {new Set(preview.lines.map((line) => line.name).filter((name) => name !== NO_ASSIGNEE_NAME)).size}명
            </p>
            <button type="button" className="btn is-point is-block" disabled={pending || !canSave} onClick={() => void save()}>
              이대로 저장
            </button>
          </>
        )}
      </div>
    </section>
  )
}
