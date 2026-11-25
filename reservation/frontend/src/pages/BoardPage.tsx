import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useClubContext, useMe } from '../components/ClubGate'
import { CalendarLegend, MonthCalendar, type CalendarPill } from '../components/MonthCalendar'
import { Sheet } from '../components/Sheet'
import { ExtraReservationDetailSheet, ExtraReservationSheet, SlotSheet, type SlotSheetMode } from '../components/SlotSheet'
import { useToast } from '../components/Toast'
import { errorMessage, serverNow } from '../lib/api'
import { bookingLinkFor, buildBoardView, type BoardView, type SlotView } from '../lib/boardView'
import { copyText } from '../lib/clipboard'
import { countdownLabel, courtPrefLabel, dateLabel, hoursLabel, kstTimeLabel, kstToday } from '../lib/dates'
import { defaultMonth, focusDate, isInMonth, monthOf, shortName } from '../lib/planDraft'
import { useBoard, useEvents, useServerNow } from '../lib/queries'
import { session } from '../lib/session'
import { buildShareText } from '../lib/shareText'
import type { Board, Reservation, SlotState } from '../lib/types'

const STATE_BADGE: Record<SlotState, { text: string; className: string }> = {
  SECURED: { text: '확보', className: 'badge is-solid' },
  NEED_HELP: { text: '도움 필요', className: 'badge is-danger' },
  CLOSED: { text: '놓침', className: 'badge is-mute' },
  PLANNED: { text: '대기', className: 'badge' },
}

type Tab = 'mine' | 'all'

type OpenSheet =
  | { kind: 'slot'; slotId: number; mode: SlotSheetMode }
  | { kind: 'extra'; date: string | null }
  | { kind: 'extraDetail'; reservationId: number }
  | null

/**
 * 현황판. 화면은 두 가지 일만 한다.
 *  - 내 할 일: 내가 잡을 시간을 하나씩 보여주고, 아래 버튼으로 결과를 받는다.
 *  - 전체 현황: 달력으로 모임 전체를 본다.
 * 그 밖의 것(회차 바꾸기, 건수, 기록, 총무 화면)은 "더보기"에 둔다.
 */
export function BoardPage() {
  const { club } = useClubContext()
  const [roundId, setRoundId] = useState<number | null>(club.currentRoundId)
  const activeRoundId = club.rounds.some((round) => round.id === roundId) ? roundId : club.currentRoundId
  const query = useBoard(activeRoundId)
  const [moreOpen, setMoreOpen] = useState(false)
  const roundTitle = club.rounds.find((round) => round.id === activeRoundId)?.title ?? null

  return (
    <>
      <header className="appbar">
        <div className="appbar-inner">
          <div className="appbar-title">
            <span>{club.name}</span>
            <b>{roundTitle ?? '코트 예약'}</b>
          </div>
          <button type="button" className="appbar-btn" onClick={() => setMoreOpen(true)}>
            더보기
          </button>
        </div>
      </header>

      {activeRoundId === null ? (
        <main className="page">
          <div className="center-screen">
            <h1 className="big-title">아직 예약 회차가 없어요</h1>
            <p className="lead">총무가 회차와 계획을 넣으면 여기에 보여요.</p>
          </div>
        </main>
      ) : query.data ? (
        <BoardContent
          key={query.data.round.id}
          board={query.data}
          stale={query.isError}
          moreOpen={moreOpen}
          onCloseMore={() => setMoreOpen(false)}
          activeRoundId={activeRoundId}
          onRound={setRoundId}
        />
      ) : query.error ? (
        <main className="page">
          <div className="center-screen">
            <h1 className="big-title">현황을 불러오지 못했어요</h1>
            <p className="lead">{errorMessage(query.error)}</p>
            <button type="button" className="btn" onClick={() => void query.refetch()}>
              다시 시도
            </button>
          </div>
        </main>
      ) : (
        <main className="page">
          <div className="center-screen">
            <p className="lead">현황을 불러오는 중이에요.</p>
          </div>
        </main>
      )}

      {moreOpen && !query.data && (
        <MoreSheet board={null} view={null} activeRoundId={activeRoundId} onRound={setRoundId} onClose={() => setMoreOpen(false)} />
      )}
    </>
  )
}

interface BoardContentProps {
  board: Board
  stale: boolean
  moreOpen: boolean
  onCloseMore: () => void
  activeRoundId: number | null
  onRound: (roundId: number) => void
}

function BoardContent({ board, stale, moreOpen, onCloseMore, activeRoundId, onRound }: BoardContentProps) {
  const { club, memberName } = useClubContext()
  const me = useMe()
  const toast = useToast()
  const view = useMemo(() => buildBoardView(board, club.members, me.id), [board, club.members, me.id])
  const [sheet, setSheet] = useState<OpenSheet>(null)
  // 맡은 일이나 도울 일이 있는 사람은 그것부터, 없는 사람은 전체 현황부터 본다.
  const [tab, setTab] = useState<Tab>(() => (view.mine.length + view.needHelp.length + view.mineDone.length > 0 ? 'mine' : 'all'))
  const [currentId, setCurrentId] = useState<number | null>(null)

  const current = view.mine.find((slot) => slot.id === currentId) ?? view.mine[0] ?? null
  const allSlots = view.byDate.flatMap((group) => group.slots)
  const openSlot = sheet?.kind === 'slot' ? allSlots.find((slot) => slot.id === sheet.slotId) : undefined
  const openReservation =
    sheet?.kind === 'extraDetail' ? board.reservations.find((reservation) => reservation.id === sheet.reservationId) : undefined
  const openSlotSheet = (slotId: number, mode: SlotSheetMode) => setSheet({ kind: 'slot', slotId, mode })

  const share = async () => {
    const text = buildShareText({ board, memberName, link: window.location.origin, nowMs: serverNow() })
    if (await copyText(text)) toast('복사했어요. 카톡방에 붙여넣어 주세요.')
    else toast('복사하지 못했어요. 다시 눌러 주세요.', 'error')
  }

  const answering = tab === 'mine' && current !== null

  return (
    <>
      <div className="strip">
        <div className="strip-inner">
          <StatusLine board={board} />
        </div>
      </div>
      <div className="subbar">
        <div className="subbar-inner">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'mine'} className={`tab${tab === 'mine' ? ' is-active' : ''}`} onClick={() => setTab('mine')}>
              내 할 일
              {view.mine.length > 0 && <span className="tab-count">{view.mine.length}</span>}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'all'} className={`tab${tab === 'all' ? ' is-active' : ''}`} onClick={() => setTab('all')}>
              전체 현황
            </button>
          </div>
        </div>
      </div>

      <main className="page">
        {stale && <div className="note-box is-danger">연결이 불안정해요. 마지막으로 받은 현황을 보여주고 있어요.</div>}

        {tab === 'mine' ? (
          <MineTab board={board} view={view} current={current} onPick={setCurrentId} onOpen={openSlotSheet} onShowAll={() => setTab('all')} />
        ) : (
          <AllTab
            board={board}
            view={view}
            onOpenSlot={(slotId) => openSlotSheet(slotId, 'menu')}
            onOpenExtra={(reservationId) => setSheet({ kind: 'extraDetail', reservationId })}
            onAddExtra={(date) => setSheet({ kind: 'extra', date })}
          />
        )}
      </main>

      <div className="dock">
        {answering ? (
          <div className="dock-inner is-pair">
            <button type="button" className="btn is-ghost" onClick={() => openSlotSheet(current.id, 'fail')}>
              못 잡았어요
            </button>
            <button type="button" className="btn is-point" onClick={() => openSlotSheet(current.id, 'secure')}>
              예약했어요
            </button>
          </div>
        ) : (
          <div className="dock-inner">
            <button type="button" className="btn is-block" onClick={() => void share()}>
              카톡에 올릴 결과 복사
            </button>
          </div>
        )}
      </div>

      {sheet?.kind === 'slot' && openSlot && (
        <SlotSheet key={`${openSlot.id}-${sheet.mode}`} board={board} slot={openSlot} initialMode={sheet.mode} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'extra' && <ExtraReservationSheet board={board} initialDate={sheet.date} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'extraDetail' && openReservation && (
        <ExtraReservationDetailSheet board={board} reservation={openReservation} onClose={() => setSheet(null)} />
      )}
      {moreOpen && (
        <MoreSheet
          board={board}
          view={view}
          activeRoundId={activeRoundId}
          onRound={onRound}
          onShare={() => {
            onCloseMore()
            void share()
          }}
          onExtra={() => {
            onCloseMore()
            setSheet({ kind: 'extra', date: null })
          }}
          onClose={onCloseMore}
        />
      )}
    </>
  )
}

/** 맨 위 한 줄. 열리기 전에는 남은 시간, 열린 뒤에는 얼마나 확보했는지. */
function StatusLine({ board }: { board: Board }) {
  const now = useServerNow()
  const opensAt = Date.parse(board.round.opensAt)
  const remaining = opensAt - now
  const { summary } = board

  if (remaining > 0) {
    return (
      <div className="status" aria-label="예약 시작까지 남은 시간">
        <p className="status-main">
          <span>예약 열리기까지</span>
          <b className="is-point">{countdownLabel(remaining)}</b>
        </p>
        <p className="status-sub">{kstTimeLabel(opensAt)}에 열려요</p>
      </div>
    )
  }

  if (summary.total === 0) {
    return (
      <div className="status">
        <p className="status-main">
          <span>아직 계획이 없어요</span>
        </p>
      </div>
    )
  }

  const share = (count: number) => `${(count / summary.total) * 100}%`
  return (
    <div className="status" aria-label="확보 현황">
      <p className="status-main">
        <span>
          <b>{summary.secured}</b>/{summary.total} 확보
        </span>
        <span className="status-sub">
          {summary.needHelp > 0 && <em className="is-danger">도움 필요 {summary.needHelp}</em>}
          {summary.planned > 0 && <em>대기 {summary.planned}</em>}
          {summary.closed > 0 && <em>놓침 {summary.closed}</em>}
        </span>
      </p>
      <div className="bar" aria-hidden="true">
        <i className="is-secured" style={{ width: share(summary.secured) }} />
        <i className="is-help" style={{ width: share(summary.needHelp) }} />
        <i className="is-closed" style={{ width: share(summary.closed) }} />
      </div>
    </div>
  )
}

interface MineTabProps {
  board: Board
  view: BoardView
  current: SlotView | null
  onPick: (slotId: number) => void
  onOpen: (slotId: number, mode: SlotSheetMode) => void
  onShowAll: () => void
}

function MineTab({ board, view, current, onPick, onOpen, onShowAll }: MineTabProps) {
  const me = useMe()
  const rest = view.mine.filter((slot) => slot.id !== current?.id)

  return (
    <>
      {current ? (
        <NowBlock board={board} slot={current} position={view.mine.indexOf(current) + 1} total={view.mine.length} name={me.name} />
      ) : (
        <div className="empty">
          <h1 className="big-title">{view.mineDone.length > 0 ? '맡은 시간을 모두 끝냈어요' : '이번에 맡은 시간이 없어요'}</h1>
          <p className="lead">
            {view.needHelp.length > 0 ? '아래에 도움이 필요한 시간이 있어요.' : '다른 분들 상황은 전체 현황에서 볼 수 있어요.'}
          </p>
          {view.needHelp.length === 0 && (
            <button type="button" className="btn is-ghost" onClick={onShowAll}>
              전체 현황 보기
            </button>
          )}
        </div>
      )}

      {rest.length > 0 && (
        <section className="block" aria-label="남은 일">
          <div className="block-head">
            <h2>그다음</h2>
            <span className="count">{rest.length}건</span>
          </div>
          <div className="rows">
            {rest.map((slot) => (
              <button key={slot.id} type="button" className="row-btn" onClick={() => onPick(slot.id)}>
                <span className="row-main">
                  <b>
                    {dateLabel(slot.playDate)} {hoursLabel(slot.startHour, slot.endHour)}
                  </b>
                  <span>{courtPrefLabel(slot.courtPref)}</span>
                </span>
                <span className="row-side">먼저 하기</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {view.needHelp.length > 0 && (
        <section className="block" aria-label="도움 필요">
          <div className="block-head">
            <h2>도와주세요</h2>
            <span className="count">{view.needHelp.length}건</span>
          </div>
          <p className="hint">맡은 분이 못 잡는 시간이에요. 여유가 있으면 대신 잡아 주세요.</p>
          <div className="rows">
            {view.needHelp.map((slot) => (
              <div key={slot.id} className="row-split">
                <button type="button" className="row-btn" onClick={() => onOpen(slot.id, 'menu')}>
                  <span className="row-main">
                    <b>
                      {dateLabel(slot.playDate)} {hoursLabel(slot.startHour, slot.endHour)}
                    </b>
                    <span>{courtPrefLabel(slot.courtPref)}</span>
                  </span>
                </button>
                <button type="button" className="btn is-small is-point" onClick={() => onOpen(slot.id, 'secure')}>
                  제가 잡았어요
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {view.mineDone.length > 0 && (
        <section className="block" aria-label="끝낸 일">
          <div className="block-head">
            <h2>끝낸 일</h2>
            <span className="count">{view.mineDone.length}건</span>
          </div>
          <div className="rows">
            {view.mineDone.map((slot) => (
              <SlotRow key={slot.id} slot={slot} onOpen={() => onOpen(slot.id, 'menu')} />
            ))}
          </div>
        </section>
      )}
    </>
  )
}

/** 지금 할 일 하나. 답은 화면 아래 고정 버튼으로 받는다. */
function NowBlock({ board, slot, position, total, name }: { board: Board; slot: SlotView; position: number; total: number; name: string }) {
  const link = bookingLinkFor(board, slot.courtPref)
  const direct = slot.courtPref !== null && Boolean(board.round.courtLinks[String(slot.courtPref)])

  return (
    <section className="now" aria-label="지금 할 일">
      <p className="now-over">
        {name}님이 잡을 시간{total > 1 && ` · ${total}건 중 ${position}번째`}
      </p>
      <p className="now-when">
        {dateLabel(slot.playDate)}
        <br />
        {hoursLabel(slot.startHour, slot.endHour)}
      </p>
      <p className="now-where">
        <b>{courtPrefLabel(slot.courtPref)}</b>
        {/* "3번"만 쓰면 계획 번호인지 코트 번호인지 헷갈린다. */}
        <span> · 계획 {slot.slotNo}번</span>
      </p>
      {slot.state === 'NEED_HELP' && <p className="now-note">도움을 요청해 둔 시간이에요. 직접 잡았으면 "예약했어요"를 눌러 주세요.</p>}
      {link && (
        <a className="btn is-light is-block" href={link} target="_blank" rel="noopener noreferrer">
          {direct ? `${slot.courtPref}번 코트 예약 페이지 열기` : '예약 사이트 열기'}
        </a>
      )}
      <p className="now-hint">잡았는지 아래 버튼으로 알려 주세요.</p>
    </section>
  )
}

interface AllTabProps {
  board: Board
  view: BoardView
  onOpenSlot: (slotId: number) => void
  onOpenExtra: (reservationId: number) => void
  onAddExtra: (date: string | null) => void
}

function AllTab({ board, view, onOpenSlot, onOpenExtra, onAddExtra }: AllTabProps) {
  const { memberName } = useClubContext()

  const dates = useMemo(
    () => [...view.byDate.map((group) => group.playDate), ...view.unplanned.map((reservation) => reservation.playDate)],
    [view.byDate, view.unplanned],
  )
  const [selectedDate, setSelectedDate] = useState<string | null>(() => focusDate(dates, kstToday(serverNow())))
  const [month, setMonth] = useState(() => (selectedDate ? monthOf(selectedDate) : defaultMonth([], board.round.opensAt)))

  const slotsOf = (date: string) => view.byDate.find((group) => group.playDate === date)?.slots ?? []
  const extrasOf = (date: string) => view.unplanned.filter((reservation) => reservation.playDate === date)

  const pillsOf = (date: string): CalendarPill[] => [
    ...slotsOf(date).map((slot) => ({
      key: slot.id,
      hour: slot.startHour,
      label: slot.reservation
        ? shortName(memberName(slot.reservation.bookerMemberId))
        : slot.assigneeMemberId === null
          ? '?'
          : shortName(memberName(slot.assigneeMemberId)),
      tone: slotTone(slot),
    })),
    ...extrasOf(date).map((reservation) => ({
      key: `r${reservation.id}`,
      hour: reservation.startHour,
      label: shortName(memberName(reservation.bookerMemberId)),
      tone: 'is-extra' as const,
    })),
  ]

  const showDay = selectedDate !== null && isInMonth(selectedDate, month)
  const daySlots = showDay ? slotsOf(selectedDate) : []
  const dayExtras = showDay ? extrasOf(selectedDate) : []

  return (
    <>
      {dates.length === 0 && <div className="note-box">아직 계획이 없어요. 총무가 계획을 넣으면 달력에 보여요.</div>}

      <MonthCalendar
        month={month}
        onMonthChange={setMonth}
        selectedDate={selectedDate}
        onSelect={setSelectedDate}
        pillsOf={pillsOf}
        today={kstToday(serverNow())}
      />
      <CalendarLegend
        items={[
          { label: '대기', tone: '' },
          { label: '확보', tone: 'is-secured' },
          { label: '도움 필요', tone: 'is-help' },
          { label: '놓침', tone: 'is-closed' },
          { label: '계획 외', tone: 'is-extra' },
        ]}
      />

      {showDay ? (
        <section className="block" aria-label={`${dateLabel(selectedDate)} 예약`}>
          <div className="block-head">
            <h2>{dateLabel(selectedDate)}</h2>
            <span className="count">{daySlots.length + dayExtras.length}건</span>
          </div>
          {daySlots.length + dayExtras.length === 0 ? (
            <p className="hint">이 날은 잡을 계획이 없어요.</p>
          ) : (
            <div className="rows">
              {daySlots.map((slot) => (
                <SlotRow key={slot.id} slot={slot} hideDate onOpen={() => onOpenSlot(slot.id)} />
              ))}
              {dayExtras.map((reservation) => (
                <ExtraRow key={reservation.id} reservation={reservation} onOpen={() => onOpenExtra(reservation.id)} />
              ))}
            </div>
          )}
          <button type="button" className="text-btn" onClick={() => onAddExtra(selectedDate)}>
            + 이 날 다른 시간을 잡았어요
          </button>
        </section>
      ) : (
        <p className="hint">날짜를 누르면 그날 예약이 아래에 보여요.</p>
      )}
    </>
  )
}

function slotTone(slot: SlotView): CalendarPill['tone'] {
  if (slot.state === 'SECURED') return 'is-secured'
  if (slot.state === 'NEED_HELP') return 'is-help'
  if (slot.state === 'CLOSED') return 'is-closed'
  return slot.assigneeMemberId === null ? 'is-open' : ''
}

function SlotRow({ slot, hideDate = false, onOpen }: { slot: SlotView; hideDate?: boolean; onOpen: () => void }) {
  const { memberName } = useClubContext()
  const badge = STATE_BADGE[slot.state]
  const when = `${hideDate ? '' : `${dateLabel(slot.playDate)} `}${hoursLabel(slot.startHour, slot.endHour)}`

  return (
    <button type="button" className="row-btn" onClick={onOpen}>
      <span className="row-main">
        <b>{when}</b>
        <span>
          {slot.reservation ? (
            <>
              <strong>{memberName(slot.reservation.bookerMemberId)}</strong> · {slot.reservation.courtNo}번 코트
              {slot.assigneeMemberId !== slot.reservation.bookerMemberId && <> · 담당 {memberName(slot.assigneeMemberId)}</>}
            </>
          ) : (
            <>
              <strong>{slot.assigneeMemberId === null ? '담당 없음' : memberName(slot.assigneeMemberId)}</strong> · {courtPrefLabel(slot.courtPref)}
            </>
          )}
          {' · '}계획 {slot.slotNo}번
        </span>
      </span>
      <span className={badge.className}>{badge.text}</span>
    </button>
  )
}

function ExtraRow({ reservation, onOpen }: { reservation: Reservation; onOpen: () => void }) {
  const { memberName } = useClubContext()
  return (
    <button type="button" className="row-btn" onClick={onOpen}>
      <span className="row-main">
        <b>{hoursLabel(reservation.startHour, reservation.endHour)}</b>
        <span>
          <strong>{memberName(reservation.bookerMemberId)}</strong> · {reservation.courtNo}번 코트
        </span>
      </span>
      <span className="badge is-point">계획 외</span>
    </button>
  )
}

interface MoreSheetProps {
  board: Board | null
  view: BoardView | null
  activeRoundId: number | null
  onRound: (roundId: number) => void
  onShare?: () => void
  onExtra?: () => void
  onClose: () => void
}

/** 자주 쓰지 않는 것들을 모아 둔 창. */
function MoreSheet({ board, view, activeRoundId, onRound, onShare, onExtra, onClose }: MoreSheetProps) {
  const { club } = useClubContext()
  const me = useMe()

  return (
    <Sheet title="더보기" subtitle={`${me.name}님으로 보고 있어요`} onClose={onClose}>
      {club.rounds.length > 1 && (
        <label className="field">
          <span>회차</span>
          <select
            className="select"
            value={activeRoundId ?? ''}
            onChange={(event) => {
              onRound(Number(event.target.value))
              onClose()
            }}
          >
            {club.rounds.map((round) => (
              <option key={round.id} value={round.id}>
                {round.title}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="menu">
        {onShare && (
          <button type="button" className="menu-item" onClick={onShare}>
            카톡에 올릴 결과 복사
          </button>
        )}
        {onExtra && (
          <button type="button" className="menu-item" onClick={onExtra}>
            계획에 없던 예약 넣기
          </button>
        )}
        {view && (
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
                {view.people.map((person) => (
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
        )}
        {board && <EventsFold roundId={board.round.id} version={board.round.version} />}
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            if (window.confirm(`${me.name}님이 아니신가요? 이름을 다시 고를게요.`)) session.setMemberId(null)
          }}
        >
          이름 다시 고르기
        </button>
        <Link to="/admin" className="menu-item">
          총무 관리 화면
        </Link>
      </div>
    </Sheet>
  )
}

function EventsFold({ roundId, version }: { roundId: number; version: number }) {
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
