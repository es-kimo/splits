import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ErrorBox, useAdminAction } from '../components/adminAction'
import { useClubContext } from '../components/ClubGate'
import { PlanCalendar } from '../components/PlanCalendar'
import { useToast } from '../components/Toast'
import { api } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { COURTS } from '../lib/config'
import { courtPrefLabel, dateLabel, hoursLabel } from '../lib/dates'
import { NO_ASSIGNEE_NAME, formatPlan, parsePlan, type PlanParseResult } from '../lib/planParser'
import { keys, useBoard } from '../lib/queries'
import { session, useSession } from '../lib/session'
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
            <b>총무 관리</b>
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
      <h1 className="big-title">총무 PIN을 넣어 주세요</h1>
      <p className="lead">계획과 모임원을 고칠 때만 필요해요.</p>
      <ErrorBox message={error} />
      <input
        className="input"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        aria-label="총무 PIN"
        value={pin}
        onChange={(event) => setPin(event.target.value)}
      />
      <button type="submit" className="btn is-block" disabled={pending || pin.length < 4}>
        확인
      </button>
    </form>
  )
}

type AdminTab = 'plan' | 'round' | 'club'

/**
 * 총무가 하는 일을 세 갈래로 나눈다.
 *  - 배정: 누가 어디를 잡을지 (가장 자주 쓴다)
 *  - 회차: 예약이 열리는 시각과 예약 사이트 주소
 *  - 모임: 모임원과 모임 링크
 */
function AdminContent() {
  const { club } = useClubContext()
  const [roundId, setRoundId] = useState<number | 'new' | null>(club.currentRoundId ?? 'new')
  const selected = typeof roundId === 'number' && club.rounds.some((round) => round.id === roundId) ? roundId : null
  const board = useBoard(selected).data
  const activeMembers = club.members.filter((member) => member.active).length
  // 처음 쓰는 총무는 모임원 → 회차 → 배정 순서로 채워야 한다. 비어 있는 단계부터 보여준다.
  const [tab, setTab] = useState<AdminTab>(() => (activeMembers === 0 ? 'club' : club.currentRoundId === null ? 'round' : 'plan'))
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
    if (next === 'new') setTab('round')
  }

  const tabs: { id: AdminTab; label: string }[] = [
    { id: 'plan', label: '배정' },
    { id: 'round', label: '회차' },
    { id: 'club', label: '모임' },
  ]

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
            {tabs.map((item) => (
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
        {tab === 'plan' &&
          (selected === null ? (
            <div className="empty">
              <h1 className="big-title">회차를 먼저 만들어 주세요</h1>
              <p className="lead">예약이 열리는 날짜와 시각을 넣으면 배정을 시작할 수 있어요.</p>
              <button type="button" className="btn" onClick={() => switchTab('round')}>
                회차 만들기
              </button>
            </div>
          ) : board && board.round.id === selected ? (
            <PlanEditor key={`plan-${selected}`} board={board} onDirtyChange={setDirty} />
          ) : (
            <p className="hint">회차를 불러오는 중이에요.</p>
          ))}

        {tab === 'round' &&
          (selected === null ? (
            <RoundSection
              key="new"
              board={null}
              onSaved={(id) => {
                setRoundId(id)
                setTab('plan')
              }}
            />
          ) : board && board.round.id === selected ? (
            <RoundSection key={`round-${selected}`} board={board} onSaved={setRoundId} />
          ) : (
            <p className="hint">회차를 불러오는 중이에요.</p>
          ))}

        {tab === 'club' && (
          <>
            <MembersSection />
            <LinkSection />
            <button type="button" className="text-btn" onClick={() => session.setAdminToken(null)}>
              총무 화면 잠그기
            </button>
          </>
        )}
      </main>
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
