import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ErrorBox, useAdminAction } from '../components/adminAction'
import { MemberGate, useClubContext, useMe } from '../components/ClubGate'
import { EventsFold, PeopleFold } from '../components/Folds'
import { PlanCalendar } from '../components/PlanCalendar'
import { QuickReport } from '../components/QuickReport'
import { SlotSheet, type SlotSheetMode } from '../components/SlotSheet'
import { StatusLine } from '../components/StatusLine'
import { useToast } from '../components/Toast'
import { api, serverNow } from '../lib/api'
import { buildBoardView, isUnresolved, type SlotView } from '../lib/boardView'
import { copyText } from '../lib/clipboard'
import { COURTS } from '../lib/config'
import { courtPrefLabel, dateLabel, hoursLabel, kstLocalInput, kstToday } from '../lib/dates'
import { monthOf, shiftMonth, type YearMonth } from '../lib/planDraft'
import { NO_ASSIGNEE_NAME, formatPlan, parsePlan, type PlanParseResult } from '../lib/planParser'
import { keys, useBoard } from '../lib/queries'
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

type AdminTab = 'plan' | 'entry' | 'settings'

const ADMIN_TABS: { id: AdminTab; label: string }[] = [
  { id: 'plan', label: '배정' },
  { id: 'entry', label: '결과' },
  { id: 'settings', label: '설정' },
]

/**
 * 관리자가 원래 하던 일은 세 가지다. 달력에 나눠 적고, 카톡방에 올리고, 결과를 모은다.
 * 화면도 그 순서를 따른다.
 *  - 배정: 달력에서 누가 어디를 잡을지 정하고, 아래 버튼으로 계획 공지를 복사한다.
 *  - 결과: 카톡으로 받은 결과를 대신 넣고, 아래 버튼으로 결과 글을 복사한다.
 *  - 설정: 가끔 고치는 것(예약 사이트 주소, 모임원, 모임 링크).
 * 회차는 "몇 월 예약인지"만 고르면 만들어진다.
 */
function AdminContent() {
  const { club } = useClubContext()
  const [roundId, setRoundId] = useState<number | 'new' | null>(club.currentRoundId ?? 'new')
  const selected = typeof roundId === 'number' && club.rounds.some((round) => round.id === roundId) ? roundId : null
  const query = useBoard(selected)
  const board = query.data && query.data.round.id === selected ? query.data : null
  const [tab, setTab] = useState<AdminTab>('plan')
  const [dirty, setDirty] = useState(false)
  // 방금 만든 회차는 고른 달의 달력부터 보여준다.
  const [startMonth, setStartMonth] = useState<YearMonth | undefined>(undefined)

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
  }

  if (selected === null) {
    return (
      <main className="page is-wide">
        <NewRound
          canCancel={club.rounds.length > 0}
          onCancel={() => setRoundId(club.currentRoundId)}
          onCreated={(id, month) => {
            setStartMonth(month)
            setRoundId(id)
            setTab('plan')
          }}
        />
      </main>
    )
  }

  return (
    <>
      {club.rounds.length > 1 && (
        <div className="strip is-wide">
          <div className="strip-inner">
            <label className="round-pick">
              <span>회차</span>
              <select className="select" value={selected} onChange={(event) => switchRound(Number(event.target.value))}>
                {club.rounds.map((round) => (
                  <option key={round.id} value={round.id}>
                    {round.title}
                  </option>
                ))}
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
        {board === null ? (
          <p className="hint">불러오는 중이에요.</p>
        ) : (
          <>
            {tab === 'plan' && <PlanEditor key={`plan-${board.round.id}`} board={board} initialMonth={startMonth} onDirtyChange={setDirty} />}

            {tab === 'entry' && (
              <MemberGate inline>
                <AdminEntry key={`entry-${board.round.id}`} board={board} />
              </MemberGate>
            )}

            {tab === 'settings' && (
              <>
                <LinkSection />
                <RoundSection key={`round-${board.round.id}`} board={board} onSaved={setRoundId} />
                <MembersSection />
                <div className="menu">
                  <details className="menu-fold">
                    <summary>카톡 공지 글로 한 번에 넣기</summary>
                    <PlanSection key={`text-${board.round.id}`} board={board} />
                  </details>
                  <RecordFolds board={board} />
                  <button type="button" className="menu-item" onClick={() => switchRound('new')}>
                    다른 달 시작하기
                  </button>
                  <button type="button" className="menu-item" onClick={() => session.setAdminToken(null)}>
                    관리자 화면 잠그기
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </main>
    </>
  )
}

/**
 * 회차를 시작한다. 묻는 것은 "몇 월 예약인지" 하나다.
 * 이름은 "12월 예약"으로 붙이고, 예약 시작 시각과 예약 사이트 주소는 나중에 설정에서 넣는다.
 */
function NewRound({ canCancel, onCancel, onCreated }: { canCancel: boolean; onCancel: () => void; onCreated: (roundId: number, month: YearMonth) => void }) {
  const queryClient = useQueryClient()
  const { run, pending, error } = useAdminAction()
  const months = useMemo(() => {
    const today = monthOf(kstToday(serverNow()))
    return [0, 1, 2].map((offset) => shiftMonth(today, offset))
  }, [])

  const start = async (month: YearMonth) => {
    // 시작 시각을 모르는 채로 지어내지 않는다. 지금으로 넣어 두면 남은 시간 대신 확보 현황이 보인다.
    const saved = await run(() => api.createRound({ title: `${month.month}월 예약`, opensAt: kstLocalInput(serverNow()) }))
    if (!saved) return
    await queryClient.invalidateQueries({ queryKey: keys.club })
    onCreated(saved.id, month)
  }

  return (
    <div className="empty">
      <h1 className="big-title">몇 월 예약을 준비하나요?</h1>
      <p className="lead">고르면 바로 달력이 열려요. 달력에서 누가 어디를 잡을지 정하면 돼요.</p>
      <ErrorBox message={error} />
      <div className="name-grid" style={{ alignSelf: 'stretch' }}>
        {months.map((month, index) => (
          <button key={`${month.year}-${month.month}`} type="button" className="name-btn" disabled={pending} onClick={() => void start(month)}>
            {month.month}월{index === 1 && ' (다음 달)'}
          </button>
        ))}
      </div>
      {canCancel && (
        <button type="button" className="text-btn" onClick={onCancel}>
          ‹ 돌아가기
        </button>
      )}
    </div>
  )
}

/** 카톡방에 올릴 글 두 가지(계획 공지, 결과)를 복사한다. */
function useShareCopy(board: Board) {
  const { memberName } = useClubContext()
  const { clubToken } = useSession()
  const toast = useToast()

  const copy = async (text: string, done: string) => {
    const ok = await copyText(text)
    toast(ok ? done : '복사하지 못했어요. 다시 눌러 주세요.', ok ? 'info' : 'error')
  }
  return {
    copyNotice: () =>
      void copy(buildPlanNotice({ board, memberName, link: `${window.location.origin}/g/${clubToken ?? ''}` }), '계획 공지를 복사했어요. 카톡방에 붙여넣어 주세요.'),
    copyResult: () =>
      void copy(buildShareText({ board, memberName, link: window.location.origin, nowMs: serverNow() }), '결과를 복사했어요. 카톡방에 붙여넣어 주세요.'),
  }
}

type EntrySheet = { slotId: number; mode: SlotSheetMode } | null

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
  const { copyResult } = useShareCopy(board)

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

  const openSlot = sheet ? slots.find((slot) => slot.id === sheet.slotId) : undefined

  return (
    <>
      <StatusLine board={board} />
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
                  onDetail={(mode) => setSheet({ slotId: slot.id, mode })}
                />
              ))}
            </div>
          </section>
        )
      })}

      <div className="dock">
        <div className="dock-inner">
          <button type="button" className="btn is-block" onClick={copyResult}>
            카톡에 올릴 결과 복사
          </button>
        </div>
      </div>

      {sheet && openSlot && (
        <SlotSheet key={`${openSlot.id}-${sheet.mode}`} board={board} slot={openSlot} initialMode={sheet.mode} onClose={() => setSheet(null)} />
      )}
    </>
  )
}

/** 접어 두는 기록: 사람별 예약 건수와 변경 기록. */
function RecordFolds({ board }: { board: Board }) {
  const { club } = useClubContext()
  const view = useMemo(() => buildBoardView(board, club.members, null), [board, club.members])
  return (
    <>
      <PeopleFold people={view.people} />
      <EventsFold roundId={board.round.id} version={board.round.version} />
    </>
  )
}

/** 배정. 달력에서 정하고, 고칠 것이 없을 때는 아래 버튼으로 계획 공지를 복사한다. */
function PlanEditor({ board, initialMonth, onDirtyChange }: { board: Board; initialMonth?: YearMonth; onDirtyChange: (dirty: boolean) => void }) {
  const { copyNotice } = useShareCopy(board)
  return <PlanCalendar board={board} onDirtyChange={onDirtyChange} initialMonth={initialMonth} idleAction={{ label: '카톡에 올릴 계획 복사', run: copyNotice }} />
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

function RoundSection({ board, onSaved }: { board: Board; onSaved: (roundId: number) => void }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { run, pending, error } = useAdminAction()
  const { round } = board
  const [title, setTitle] = useState(round.title)
  // 서버는 항상 한국 시간(+09:00)으로 내려주므로 앞 16자가 곧 입력창 값이다.
  const [opensAt, setOpensAt] = useState(round.opensAt.slice(0, 16))
  const [bookingUrl, setBookingUrl] = useState(round.bookingUrl ?? '')
  const [courtLinks, setCourtLinks] = useState<Record<string, string>>(() =>
    Object.fromEntries(COURTS.map((court) => [String(court), round.courtLinks[String(court)] ?? ''])),
  )

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const saved = await run(() => api.updateRound(round.id, { title, opensAt, bookingUrl, courtLinks }))
    if (!saved) return
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.club }),
      queryClient.invalidateQueries({ queryKey: keys.board(saved.id) }),
    ])
    toast('저장했어요.')
    onSaved(saved.id)
  }

  return (
    <section className="block" aria-label="예약 정보">
      <div className="block-head">
        <h2>예약 정보</h2>
      </div>
      <form className="stack" onSubmit={(event) => void save(event)}>
        <ErrorBox message={error} />
        <label className="field">
          <span>예약 사이트 주소</span>
          <input className="input" type="url" inputMode="url" placeholder="https://" value={bookingUrl} onChange={(event) => setBookingUrl(event.target.value)} />
        </label>
        <p className="hint">넣어 두면 모임원 화면 아래에 "예약 사이트 열기" 버튼이 생겨요.</p>
        <label className="field">
          <span>예약이 열리는 일시</span>
          <input className="input" type="datetime-local" value={opensAt} onChange={(event) => setOpensAt(event.target.value)} />
        </label>
        <p className="hint">앞날로 넣으면 모임원 화면에 남은 시간이 보여요.</p>
        <details className="menu-fold">
          <summary>이름과 코트별 주소</summary>
          <div className="stack">
            <label className="field">
              <span>이름</span>
              <input className="input" value={title} onChange={(event) => setTitle(event.target.value)} />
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
          </div>
        </details>
        <button type="submit" className="btn is-block" disabled={pending || title.trim() === '' || opensAt === ''}>
          저장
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
    <section className="block" aria-label="공지 글로 넣기">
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
