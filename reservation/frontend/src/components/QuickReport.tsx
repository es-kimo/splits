import { useState } from 'react'
import { api } from '../lib/api'
import { isUnresolved, type SlotView } from '../lib/boardView'
import { COURTS } from '../lib/config'
import { courtPrefLabel, dateLabel, hoursLabel } from '../lib/dates'
import { useBoardAction } from '../lib/queries'
import type { Board, SlotState } from '../lib/types'
import { BookingLink } from './BookingLink'
import { useClubContext } from './ClubGate'
import type { SlotSheetMode } from './SlotSheet'
import { useToast } from './Toast'

const STATE_BADGE: Record<SlotState, { text: string; className: string }> = {
  SECURED: { text: '확보', className: 'badge is-solid' },
  NEED_HELP: { text: '도움 필요', className: 'badge is-danger' },
  CLOSED: { text: '놓침', className: 'badge is-mute' },
  PLANNED: { text: '대기', className: 'badge' },
}

interface QuickReportProps {
  board: Board
  slot: SlotView
  /** 누구 이름으로 예약한 것으로 넣을지. 정해지지 않았으면 창을 열어 고르게 한다. */
  bookerId: number | null
  /**
   * mine: 모임원이 자기 것을 답할 때. 버튼이 크고, 못 잡았을 때는 사정을 묻는다.
   * admin: 관리자가 대신 넣을 때. 한 줄에 담고, "놓침"은 바로 반영한다.
   */
  variant: 'mine' | 'admin'
  /** 자세히 보거나 고칠 때 여는 창. */
  onDetail: (mode: SlotSheetMode) => void
}

/**
 * 계획 한 건에 대한 답을 그 자리에서 받는 줄.
 * 코트가 정해진 계획은 한 번, "아무 코트"는 코트까지 두 번 누르면 끝난다.
 */
export function QuickReport({ board, slot, bookerId, variant, onDetail }: QuickReportProps) {
  const { memberName } = useClubContext()
  const toast = useToast()
  const { run, pending, error } = useBoardAction(board.round.id)
  const [choosingCourt, setChoosingCourt] = useState(false)

  const when = `${dateLabel(slot.playDate)} ${hoursLabel(slot.startHour, slot.endHour)}`
  const open = isUnresolved(slot)
  const badge = STATE_BADGE[slot.state]
  const directLink = slot.courtPref !== null ? board.round.courtLinks[String(slot.courtPref)] : undefined
  const link = variant === 'mine' && open ? (directLink ?? null) : null

  const secure = async (courtNo: number) => {
    if (bookerId === null) return
    const ok = await run(() =>
      api.createReservation(board.round.id, {
        slotId: slot.id,
        playDate: slot.playDate,
        startHour: slot.startHour,
        endHour: slot.endHour,
        courtNo,
        bookerMemberId: bookerId,
      }),
    )
    if (ok) {
      setChoosingCourt(false)
      toast(`${when} ${courtNo}번 코트를 확보로 넣었어요.`)
    }
  }

  const onSecure = () => {
    if (bookerId === null) onDetail('secure')
    else if (slot.courtPref === null) setChoosingCourt(true)
    else void secure(slot.courtPref)
  }

  const onFail = async () => {
    if (variant === 'mine') {
      onDetail('fail')
      return
    }
    if (await run(() => api.reportFail(board.round.id, slot.id, 'CLOSED'))) toast(`${when}을 놓침으로 넣었어요.`)
  }

  return (
    <div className={`quick is-${variant}${open ? '' : ' is-done'}`}>
      <div className="quick-top">
        <button type="button" className="quick-info" onClick={() => onDetail('menu')} aria-label={`${when} 자세히`}>
          <b>{when}</b>
          <span>
            {slot.reservation ? (
              <>
                <strong>{memberName(slot.reservation.bookerMemberId)}</strong> · {slot.reservation.courtNo}번 코트
              </>
            ) : (
              <strong>{courtPrefLabel(slot.courtPref)}</strong>
            )}
            {/* "3번"만 쓰면 계획 번호인지 코트 번호인지 헷갈린다. */}
            {' · '}계획 {slot.slotNo}번
          </span>
        </button>
        {(!open || slot.state === 'NEED_HELP') && <span className={badge.className}>{badge.text}</span>}
      </div>

      {open &&
        (choosingCourt ? (
          <div className="quick-acts" role="group" aria-label="잡은 코트">
            <span className="quick-ask">어느 코트?</span>
            {COURTS.map((court) => (
              <button key={court} type="button" className="btn is-small is-point" disabled={pending} onClick={() => void secure(court)}>
                {court}번
              </button>
            ))}
            <button type="button" className="btn is-small is-ghost" disabled={pending} onClick={() => setChoosingCourt(false)}>
              취소
            </button>
          </div>
        ) : (
          <div className="quick-acts">
            <button type="button" className={`btn is-point${variant === 'admin' ? ' is-small' : ''}`} disabled={pending} onClick={onSecure}>
              {variant === 'mine' ? '잡았어요' : '확보'}
            </button>
            <button type="button" className={`btn is-ghost${variant === 'admin' ? ' is-small' : ''}`} disabled={pending} onClick={() => void onFail()}>
              {variant === 'mine' ? '못 잡았어요' : '놓침'}
            </button>
          </div>
        ))}

      {link && (
        <BookingLink className="quick-link" href={link}>
          {slot.courtPref}번 코트 예약 페이지 열기
        </BookingLink>
      )}

      {error && (
        <p className="quick-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
