import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookingLink } from '../components/BookingLink'
import { useClubContext, useMe } from '../components/ClubGate'
import { EventsFold, PeopleFold } from '../components/Folds'
import { CalendarLegend, MonthCalendar, type CalendarPill } from '../components/MonthCalendar'
import { QuickReport } from '../components/QuickReport'
import { Sheet } from '../components/Sheet'
import { StatusLine } from '../components/StatusLine'
import { ExtraReservationDetailSheet, ExtraReservationSheet, SlotSheet, type SlotSheetMode } from '../components/SlotSheet'
import { useToast } from '../components/Toast'
import { errorMessage, serverNow } from '../lib/api'
import { buildBoardView, type BoardView, type SlotView } from '../lib/boardView'
import { copyText } from '../lib/clipboard'
import { courtPrefLabel, dateLabel, hoursLabel, kstToday } from '../lib/dates'
import { defaultMonth, focusDate, isInMonth, monthOf, shortName } from '../lib/planDraft'
import { useBoard } from '../lib/queries'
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
 * 모임원이 보는 현황판. 화면은 두 가지 일만 한다.
 *  - 내 할 일: 내가 잡을 시간을 한꺼번에 보여주고, 잡고 돌아와서 그 자리에서 답한다.
 *  - 전체 현황: 달력으로 모임 전체를 본다.
 * 그 밖의 것(회차 바꾸기, 건수, 기록, 관리자 화면)은 "더보기"에 둔다.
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
            <p className="lead">관리자가 회차와 계획을 넣으면 여기에 보여요.</p>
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
          <MineTab board={board} view={view} onOpen={openSlotSheet} onShowAll={() => setTab('all')} />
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

      {/* 모임원이 이 화면 밖에서 할 일은 예약 사이트에 가는 것 하나다. 항상 따로 열어서 이 화면이 남아 있게 한다. */}
      {board.round.bookingUrl && (
        <div className="dock">
          <div className="dock-inner">
            <BookingLink className="btn is-block" href={board.round.bookingUrl}>
              예약 사이트 열기
            </BookingLink>
          </div>
        </div>
      )}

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

interface MineTabProps {
  board: Board
  view: BoardView
  onOpen: (slotId: number, mode: SlotSheetMode) => void
  onShowAll: () => void
}

function bySchedule(a: SlotView, b: SlotView): number {
  return a.playDate.localeCompare(b.playDate) || a.startHour - b.startHour || a.slotNo - b.slotNo
}

function MineTab({ board, view, onOpen, onShowAll }: MineTabProps) {
  const me = useMe()
  // 잡을 것과 끝낸 것을 한 목록에 날짜순으로 둔다. 예약 사이트에 가기 전에 전부를 한눈에 봐야 한다.
  const mine = useMemo(() => [...view.mine, ...view.mineDone].sort(bySchedule), [view.mine, view.mineDone])

  return (
    <>
      {mine.length > 0 ? (
        <section className="mine" aria-label="내가 잡을 시간">
          <div className="mine-head">
            <p>{me.name}님이 잡을 시간</p>
            <b>{view.mine.length > 0 ? `${mine.length}건 중 ${view.mine.length}건 남았어요` : `${mine.length}건을 모두 끝냈어요`}</b>
          </div>
          <div className="quick-list">
            {mine.map((slot) => (
              <QuickReport key={slot.id} board={board} slot={slot} bookerId={me.id} variant="mine" onDetail={(mode) => onOpen(slot.id, mode)} />
            ))}
          </div>
          {view.mine.length > 0 && <p className="mine-hint">예약 사이트에서 잡고 돌아와, 잡은 것마다 눌러 주세요.</p>}
        </section>
      ) : (
        <div className="empty">
          <h1 className="big-title">이번에 맡은 시간이 없어요</h1>
          <p className="lead">{view.needHelp.length > 0 ? '아래에 도움이 필요한 시간이 있어요.' : '다른 분들 상황은 전체 현황에서 볼 수 있어요.'}</p>
          {view.needHelp.length === 0 && (
            <button type="button" className="btn is-ghost" onClick={onShowAll}>
              전체 현황 보기
            </button>
          )}
        </div>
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
    </>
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
      {dates.length === 0 && <div className="note-box">아직 계획이 없어요. 관리자가 계획을 넣으면 달력에 보여요.</div>}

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
                <SlotRow key={slot.id} slot={slot} onOpen={() => onOpenSlot(slot.id)} />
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

function SlotRow({ slot, onOpen }: { slot: SlotView; onOpen: () => void }) {
  const { memberName } = useClubContext()
  const badge = STATE_BADGE[slot.state]

  return (
    <button type="button" className="row-btn" onClick={onOpen}>
      <span className="row-main">
        <b>{hoursLabel(slot.startHour, slot.endHour)}</b>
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
        {onExtra && (
          <button type="button" className="menu-item" onClick={onExtra}>
            계획에 없던 예약 넣기
          </button>
        )}
        {onShare && (
          <button type="button" className="menu-item" onClick={onShare}>
            카톡에 올릴 결과 복사
          </button>
        )}
        {view && <PeopleFold people={view.people} />}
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
          관리자 화면
        </Link>
      </div>
    </Sheet>
  )
}
