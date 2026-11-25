import { courtPrefLabel, dateLabel, kstTimeLabel } from './dates'
import { formatPlan } from './planParser'
import type { Board, Slot } from './types'

const STATE_TEXT: Record<Slot['state'], string> = {
  PLANNED: '보고 없음',
  SECURED: '확보',
  NEED_HELP: '도움 필요',
  CLOSED: '놓침',
}

export interface ShareTextInput {
  board: Board
  memberName: (memberId: number | null) => string
  /** 현황판 주소. 글 끝에 붙인다. 모임 토큰이 들어간 주소는 넣지 않는다. */
  link: string
  nowMs: number
}

/**
 * 카톡방에 붙여넣을 결과 글.
 * 관리자가 예약이 끝난 뒤 손으로 만들던 표를 대신한다.
 */
export function buildShareText({ board, memberName, link, nowMs }: ShareTextInput): string {
  const { summary } = board
  const reservationById = new Map(board.reservations.map((reservation) => [reservation.id, reservation]))

  const header = [
    `[${board.round.title}] ${kstTimeLabel(nowMs)} 기준`,
    [
      `확보 ${summary.secured}/${summary.total}`,
      summary.needHelp > 0 ? `도움 필요 ${summary.needHelp}` : null,
      summary.closed > 0 ? `놓침 ${summary.closed}` : null,
      summary.planned > 0 ? `보고 없음 ${summary.planned}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
  ]

  const slotLines = [...board.slots]
    .sort((a, b) => a.playDate.localeCompare(b.playDate) || a.startHour - b.startHour || a.slotNo - b.slotNo)
    .map((slot) => {
      const when = `${dateLabel(slot.playDate)} ${slot.startHour}~${slot.endHour}`
      const reservation = slot.reservationId === null ? null : reservationById.get(slot.reservationId)
      if (reservation) {
        const booker = memberName(reservation.bookerMemberId)
        const assignee = slot.assigneeMemberId !== reservation.bookerMemberId ? `, 담당 ${memberName(slot.assigneeMemberId)}` : ''
        return `${when} ${reservation.courtNo}코트 → 확보 (${booker}${assignee})`
      }
      return `${when} ${courtPrefLabel(slot.courtPref)} → ${STATE_TEXT[slot.state]} (담당 ${memberName(slot.assigneeMemberId)})`
    })

  const unplanned = board.reservations
    .filter((reservation) => reservation.slotId === null)
    .sort((a, b) => a.playDate.localeCompare(b.playDate) || a.startHour - b.startHour || a.courtNo - b.courtNo)
    .map(
      (reservation) =>
        `${dateLabel(reservation.playDate)} ${reservation.startHour}~${reservation.endHour} ${reservation.courtNo}코트 (${memberName(reservation.bookerMemberId)})`,
    )

  return [
    ...header,
    '',
    ...slotLines,
    ...(unplanned.length > 0 ? ['', `계획에 없던 예약 ${unplanned.length}건`, ...unplanned] : []),
    '',
    link,
  ].join('\n')
}

export interface PlanNoticeInput {
  board: Board
  memberName: (memberId: number | null) => string
  /** 모임 링크. 계획 공지는 모임 카톡방에 올리는 글이라 들어오는 주소를 같이 적는다. */
  link: string
}

/** 예약이 열리기 전에 카톡방에 올리는 계획 공지. 누가 어느 시간을 잡는지와 들어오는 주소를 적는다. */
export function buildPlanNotice({ board, memberName, link }: PlanNoticeInput): string {
  const lines = formatPlan(
    board.slots.map((slot) => ({
      slotNo: slot.slotNo,
      playDate: slot.playDate,
      startHour: slot.startHour,
      endHour: slot.endHour,
      courtPref: slot.courtPref,
      assigneeName: slot.assigneeMemberId === null ? null : memberName(slot.assigneeMemberId),
    })),
  )
  return [
    `[${board.round.title}] 예약 계획`,
    `예약 시작: ${kstTimeLabel(Date.parse(board.round.opensAt))}`,
    '',
    lines,
    '',
    '잡았으면 아래 주소에서 알려 주세요. 못 잡았을 때도 눌러 주세요.',
    link,
  ].join('\n')
}

