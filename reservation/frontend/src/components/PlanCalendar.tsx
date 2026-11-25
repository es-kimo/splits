import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { COURTS, SLOT_HOURS, START_HOURS } from '../lib/config'
import { courtPrefLabel, dateLabel, hoursLabel, parseDate, weekdayIndex } from '../lib/dates'
import {
  autoAssign,
  changedCount,
  countsByMember,
  defaultMonth,
  isInMonth,
  monthGrid,
  nextSlotNo,
  renumberByWhen,
  shiftMonth,
  shortName,
  sortByWhen,
} from '../lib/planDraft'
import { formatPlan } from '../lib/planParser'
import { keys } from '../lib/queries'
import type { Board, Member, PlanItem, SlotState } from '../lib/types'
import { ErrorBox, useAdminAction } from './adminAction'
import { useClubContext } from './ClubGate'
import { Sheet } from './Sheet'
import { useToast } from './Toast'

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토']

type Editing = { kind: 'new'; playDate: string; startHour: number } | { kind: 'edit'; slotNo: number } | { kind: 'fill' }

const STATE_LABEL: Record<SlotState, string> = {
  PLANNED: '',
  SECURED: '확보',
  NEED_HELP: '도움 필요',
  CLOSED: '마감',
}

function stateClass(state: SlotState | null, assigned: boolean): string {
  if (state === 'SECURED') return 'is-secured'
  if (state === 'NEED_HELP') return 'is-help'
  if (state === 'CLOSED') return 'is-closed'
  return assigned ? '' : 'is-open'
}

interface PlanCalendarProps {
  board: Board
  /** 저장하지 않은 변경이 있는지 바깥에 알린다. */
  onDirtyChange?: (dirty: boolean) => void
}

/**
 * 달력에서 날짜와 시간을 눌러 계획을 만들고 담당을 정한다.
 * 고친 내용은 초안으로만 들고 있다가 "저장"을 누를 때 한 번에 보낸다.
 */
export function PlanCalendar({ board, onDirtyChange }: PlanCalendarProps) {
  const { club, memberName } = useClubContext()
  const queryClient = useQueryClient()
  const toast = useToast()
  const { run, pending, error } = useAdminAction()

  const saved = useMemo<PlanItem[]>(
    () =>
      board.slots.map((slot) => ({
        slotNo: slot.slotNo,
        playDate: slot.playDate,
        startHour: slot.startHour,
        endHour: slot.endHour,
        courtPref: slot.courtPref,
        assigneeMemberId: slot.assigneeMemberId,
      })),
    [board.slots],
  )
  const [draft, setDraft] = useState<PlanItem[] | null>(null)
  const items = draft ?? saved
  const changes = draft === null ? 0 : changedCount(saved, draft)
  const dirty = changes > 0

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const [month, setMonth] = useState(() => defaultMonth(saved, board.round.opensAt))
  const [selectedDate, setSelectedDate] = useState<string | null>(() => sortByWhen(saved)[0]?.playDate ?? null)
  const [editing, setEditing] = useState<Editing | null>(null)

  const update = (change: (current: PlanItem[]) => PlanItem[]) => setDraft((current) => change(current ?? saved))

  // 저장된 슬롯의 상태(확보, 도움 필요, 마감)는 날짜와 시간이 그대로일 때만 보여준다.
  const stateOf = useMemo(() => {
    const bySlotNo = new Map(board.slots.map((slot) => [slot.slotNo, slot]))
    return (item: PlanItem): SlotState | null => {
      const slot = bySlotNo.get(item.slotNo)
      return slot && slot.playDate === item.playDate && slot.startHour === item.startHour ? slot.state : null
    }
  }, [board.slots])

  const itemsByDate = useMemo(() => {
    const map = new Map<string, PlanItem[]>()
    for (const item of sortByWhen(items)) map.set(item.playDate, [...(map.get(item.playDate) ?? []), item])
    return map
  }, [items])

  const unplannedByDate = useMemo(() => {
    const map = new Map<string, Board['reservations']>()
    for (const reservation of board.reservations) {
      if (reservation.slotId !== null) continue
      map.set(reservation.playDate, [...(map.get(reservation.playDate) ?? []), reservation])
    }
    return map
  }, [board.reservations])

  const counts = useMemo(() => countsByMember(items), [items])
  const activeMembers = useMemo(() => club.members.filter((member) => member.active), [club.members])
  const unassigned = counts.get(null)?.total ?? 0
  const weeks = useMemo(() => monthGrid(month), [month])

  const save = async () => {
    if (draft === null) return
    const result = await run(() => api.savePlan(board.round.id, draft))
    if (!result) return
    queryClient.setQueryData(keys.board(board.round.id), result)
    setDraft(null)
    toast(`계획 ${draft.length}건을 저장했어요.`)
  }

  const renumber = () => {
    const hasProgress = board.slots.some((slot) => slot.state !== 'PLANNED')
    const message = hasProgress
      ? '번호를 날짜 순으로 다시 매길까요?\n이미 올린 공지와 번호가 달라지고, "못 잡았어요" 표시는 지워져요.'
      : '번호를 날짜 순으로 다시 매길까요?\n이미 올린 공지가 있으면 번호가 달라져요.'
    if (window.confirm(message)) update(renumberByWhen)
  }

  const copyPlan = async () => {
    const text = formatPlan(
      saved.map((item) => ({ ...item, assigneeName: item.assigneeMemberId === null ? null : memberName(item.assigneeMemberId) })),
    )
    const ok = await copyText(text)
    toast(ok ? '계획 글을 복사했어요. 카톡방에 붙여넣으세요.' : '복사하지 못했어요.', ok ? 'info' : 'error')
  }

  const editingItem = editing?.kind === 'edit' ? (items.find((item) => item.slotNo === editing.slotNo) ?? null) : null

  return (
    <section className="card" aria-label="달력으로 배정">
      <div className="card-head">
        <h2>달력으로 배정</h2>
        <span className="count">
          {items.length}건{unassigned > 0 && ` · 담당 없음 ${unassigned}건`}
        </span>
      </div>
      <div className="stack">
        <p className="hint">날짜를 누른 뒤 시간 옆의 "추가"로 계획을 만들어요. 다 정하고 "저장"을 눌러야 현황판에 반영돼요.</p>

        <div className="cal-nav">
          <button type="button" className="btn is-ghost is-small" aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}>
            ‹
          </button>
          <b aria-live="polite">
            {month.year}년 {month.month}월
          </b>
          <button type="button" className="btn is-ghost is-small" aria-label="다음 달" onClick={() => setMonth(shiftMonth(month, 1))}>
            ›
          </button>
        </div>

        <div className="cal" aria-label={`${month.year}년 ${month.month}월`}>
          {WEEKDAY_LABELS.map((label, index) => (
            <div key={label} className={`cal-dow${index === 0 ? ' is-sun' : index === 6 ? ' is-sat' : ''}`}>
              {label}
            </div>
          ))}
          {weeks.flat().map((date, index) => {
            if (date === null) return <div key={`blank-${index}`} className="cal-cell is-empty" />
            const dayItems = itemsByDate.get(date) ?? []
            const extra = unplannedByDate.get(date)?.length ?? 0
            const weekday = weekdayIndex(date)
            return (
              <button
                key={date}
                type="button"
                className={`cal-cell${date === selectedDate ? ' is-selected' : ''}`}
                aria-pressed={date === selectedDate}
                aria-label={`${dateLabel(date)} 계획 ${dayItems.length}건`}
                onClick={() => setSelectedDate(date)}
              >
                <span className={`cal-day${weekday === 0 ? ' is-sun' : weekday === 6 ? ' is-sat' : ''}`}>{parseDate(date).day}</span>
                {dayItems.map((item) => (
                  <span key={item.slotNo} className={`cal-pill ${stateClass(stateOf(item), item.assigneeMemberId !== null)}`}>
                    <i>{item.startHour}</i>
                    {item.assigneeMemberId === null ? '?' : shortName(memberName(item.assigneeMemberId))}
                  </span>
                ))}
                {extra > 0 && <span className="cal-extra">외 {extra}</span>}
              </button>
            )
          })}
        </div>

        <div className="cal-legend" aria-hidden="true">
          <span className="cal-pill">배정</span>
          <span className="cal-pill is-open">담당 없음</span>
          <span className="cal-pill is-secured">확보</span>
          <span className="cal-pill is-help">도움 필요</span>
          <span className="cal-pill is-closed">마감</span>
        </div>

        {selectedDate !== null && isInMonth(selectedDate, month) ? (
          <DayPanel
            date={selectedDate}
            items={itemsByDate.get(selectedDate) ?? []}
            unplanned={unplannedByDate.get(selectedDate) ?? []}
            stateOf={stateOf}
            memberName={memberName}
            onAdd={(startHour) => setEditing({ kind: 'new', playDate: selectedDate, startHour })}
            onEdit={(slotNo) => setEditing({ kind: 'edit', slotNo })}
          />
        ) : (
          <div className="note-box">달력에서 날짜를 눌러 주세요.</div>
        )}

        <PeopleTable members={club.members} counts={counts} />

        <ErrorBox message={error} />

        {unassigned > 0 && (
          <button type="button" className="btn is-ghost is-block" onClick={() => setEditing({ kind: 'fill' })}>
            담당 없는 {unassigned}건 골고루 나누기
          </button>
        )}
        <div className="btn-pair">
          <button type="button" className="btn is-ghost" disabled={items.length === 0} onClick={renumber}>
            번호 날짜순 정리
          </button>
          <button type="button" className="btn is-ghost" disabled={dirty || saved.length === 0} onClick={() => void copyPlan()}>
            계획 글 복사
          </button>
        </div>
        {dirty && <p className="hint">계획 글은 저장한 뒤에 복사할 수 있어요.</p>}
      </div>

      {dirty && (
        <div className="dock">
          <div className="dock-inner is-pair">
            <button type="button" className="btn is-ghost" disabled={pending} onClick={() => setDraft(null)}>
              되돌리기
            </button>
            <button type="button" className="btn is-point" disabled={pending} onClick={() => void save()}>
              바뀐 {changes}건 저장
            </button>
          </div>
        </div>
      )}

      {editing?.kind === 'new' && (
        <AssignSheet
          title={`${dateLabel(editing.playDate)} ${hoursLabel(editing.startHour, editing.startHour + SLOT_HOURS)}`}
          subtitle="코트를 정하고 맡을 사람을 골라 주세요."
          playDate={editing.playDate}
          items={items}
          members={activeMembers}
          initialCourt={null}
          currentAssignee={undefined}
          onPick={(assigneeMemberId, courtPref) => {
            update((current) => [
              ...current,
              {
                slotNo: nextSlotNo(current),
                playDate: editing.playDate,
                startHour: editing.startHour,
                endHour: editing.startHour + SLOT_HOURS,
                courtPref,
                assigneeMemberId,
              },
            ])
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {editing?.kind === 'edit' && editingItem && (
        <AssignSheet
          title={`${dateLabel(editingItem.playDate)} ${hoursLabel(editingItem.startHour, editingItem.endHour)}`}
          subtitle={`계획 ${editingItem.slotNo}번 · 지금 담당: ${memberName(editingItem.assigneeMemberId)}`}
          playDate={editingItem.playDate}
          items={items}
          excludeSlotNo={editingItem.slotNo}
          members={activeMembers}
          initialCourt={editingItem.courtPref}
          currentAssignee={editingItem.assigneeMemberId}
          secured={stateOf(editingItem) === 'SECURED'}
          onCourtChange={(courtPref) =>
            update((current) => current.map((item) => (item.slotNo === editingItem.slotNo ? { ...item, courtPref } : item)))
          }
          onPick={(assigneeMemberId, courtPref) => {
            update((current) => current.map((item) => (item.slotNo === editingItem.slotNo ? { ...item, assigneeMemberId, courtPref } : item)))
            setEditing(null)
          }}
          onDelete={() => {
            update((current) => current.filter((item) => item.slotNo !== editingItem.slotNo))
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {editing?.kind === 'fill' && (
        <FillSheet
          members={activeMembers}
          unassigned={unassigned}
          onFill={(memberIds) => {
            const next = autoAssign(items, memberIds)
            const filled = unassigned - (countsByMember(next).get(null)?.total ?? 0)
            update(() => next)
            setEditing(null)
            toast(filled > 0 ? `${filled}건을 나눴어요. 달력에서 확인하고 저장해 주세요.` : '나눌 수 있는 계획이 없었어요.')
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

interface DayPanelProps {
  date: string
  items: PlanItem[]
  unplanned: Board['reservations']
  stateOf: (item: PlanItem) => SlotState | null
  memberName: (memberId: number | null) => string
  onAdd: (startHour: number) => void
  onEdit: (slotNo: number) => void
}

function DayPanel({ date, items, unplanned, stateOf, memberName, onAdd, onEdit }: DayPanelProps) {
  // 글로 붙여넣은 계획에는 정해진 시간대가 아닌 것도 있을 수 있다. 그런 시간도 줄로 보여준다.
  const hours = [...new Set<number>([...START_HOURS, ...items.map((item) => item.startHour)])].sort((a, b) => a - b)

  return (
    <div className="day-panel" aria-label={`${dateLabel(date)} 계획`}>
      <h3>{dateLabel(date)}</h3>
      {hours.map((startHour) => {
        const hourItems = items.filter((item) => item.startHour === startHour)
        const endHour = hourItems[0]?.endHour ?? startHour + SLOT_HOURS
        return (
          <div key={startHour} className="hour-row">
            <span className="hour-label">{hoursLabel(startHour, endHour)}</span>
            <div className="hour-slots">
              {hourItems.map((item) => {
                const state = stateOf(item)
                return (
                  <button
                    key={item.slotNo}
                    type="button"
                    className={`plan-chip ${stateClass(state, item.assigneeMemberId !== null)}`}
                    onClick={() => onEdit(item.slotNo)}
                  >
                    <b>{item.assigneeMemberId === null ? '담당 없음' : memberName(item.assigneeMemberId)}</b>
                    <span>
                      계획 {item.slotNo}번 · {courtPrefLabel(item.courtPref)}
                      {state && STATE_LABEL[state] && ` · ${STATE_LABEL[state]}`}
                    </span>
                  </button>
                )
              })}
              <button
                type="button"
                className="plan-add"
                aria-label={`${dateLabel(date)} ${hoursLabel(startHour, endHour)}에 계획 추가`}
                onClick={() => onAdd(startHour)}
              >
                + 추가
              </button>
            </div>
          </div>
        )
      })}
      {unplanned.length > 0 && (
        <p className="hint">
          계획에 없던 예약:{' '}
          {unplanned
            .map((reservation) => `${hoursLabel(reservation.startHour, reservation.endHour)} ${reservation.courtNo}번 코트 ${memberName(reservation.bookerMemberId)}`)
            .join(', ')}
        </p>
      )}
    </div>
  )
}

function PeopleTable({ members, counts }: { members: Member[]; counts: ReturnType<typeof countsByMember> }) {
  const rows = members.filter((member) => member.active || counts.has(member.id))
  if (rows.length === 0) return null

  return (
    <details open>
      <summary>사람별 배정</summary>
      <table className="table">
        <thead>
          <tr>
            <th>이름</th>
            <th className="num">전체</th>
            <th className="num">주중</th>
            <th className="num">주말</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((member) => {
            const count = counts.get(member.id) ?? { total: 0, weekday: 0, weekend: 0 }
            return (
              <tr key={member.id} style={count.total === 0 ? { color: 'var(--faint-2)' } : undefined}>
                <td>
                  {member.name}
                  {!member.active && ' (빠짐)'}
                </td>
                <td className="num">
                  <b>{count.total}</b>
                </td>
                <td className="num">{count.weekday}</td>
                <td className="num">{count.weekend}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </details>
  )
}

interface AssignSheetProps {
  title: string
  subtitle: string
  playDate: string
  /** 건수를 셀 때 쓰는 계획 목록. */
  items: PlanItem[]
  /** 고치는 중인 계획. "이 날 몇 건"을 셀 때 자기 자신은 뺀다. */
  excludeSlotNo?: number
  members: Member[]
  initialCourt: number | null
  /** undefined면 새로 만드는 중이다. */
  currentAssignee: number | null | undefined
  secured?: boolean
  onCourtChange?: (courtPref: number | null) => void
  onPick: (assigneeMemberId: number | null, courtPref: number | null) => void
  onDelete?: () => void
  onClose: () => void
}

function AssignSheet({
  title,
  subtitle,
  playDate,
  items,
  excludeSlotNo,
  members,
  initialCourt,
  currentAssignee,
  secured = false,
  onCourtChange,
  onPick,
  onDelete,
  onClose,
}: AssignSheetProps) {
  const [courtPref, setCourtPref] = useState<number | null>(initialCourt)
  const isNew = currentAssignee === undefined
  const counts = useMemo(() => countsByMember(items), [items])
  const sameDay = (memberId: number) =>
    items.filter((item) => item.assigneeMemberId === memberId && item.playDate === playDate && item.slotNo !== excludeSlotNo).length

  const chooseCourt = (next: number | null) => {
    setCourtPref(next)
    onCourtChange?.(next)
  }

  return (
    <Sheet title={title} subtitle={subtitle} onClose={onClose}>
      <div className="field">
        <span>코트</span>
        <div className="chip-row" role="group" aria-label="코트">
          <button type="button" className={`chip${courtPref === null ? ' is-active' : ''}`} aria-pressed={courtPref === null} onClick={() => chooseCourt(null)}>
            아무 코트
          </button>
          {COURTS.map((court) => (
            <button
              key={court}
              type="button"
              className={`chip${courtPref === court ? ' is-active' : ''}`}
              aria-pressed={courtPref === court}
              onClick={() => chooseCourt(court)}
            >
              {court}번
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span>{isNew ? '맡을 사람 (누르면 바로 들어가요)' : '담당 바꾸기 (누르면 바로 바뀌어요)'}</span>
        {members.length === 0 ? (
          <div className="note-box">모임원이 없어요. 위쪽 "모임원"에서 먼저 추가해 주세요.</div>
        ) : (
          <div className="pick-grid">
            {members.map((member) => {
              const total = counts.get(member.id)?.total ?? 0
              const today = sameDay(member.id)
              return (
                <button
                  key={member.id}
                  type="button"
                  className={`pick-btn${member.id === currentAssignee ? ' is-active' : ''}`}
                  aria-pressed={member.id === currentAssignee}
                  onClick={() => onPick(member.id, courtPref)}
                >
                  <b>{member.name}</b>
                  <span>
                    {total === 0 ? '아직 없음' : `${total}건 맡음`}
                    {today > 0 && ` · 이 날 ${isNew ? '' : '다른 '}${today}건`}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {(isNew || currentAssignee !== null) && (
        <button type="button" className="btn is-ghost is-block" onClick={() => onPick(null, courtPref)}>
          {isNew ? '담당 없이 넣기' : '담당 비우기'}
        </button>
      )}
      {onDelete && (
        <>
          <button type="button" className="btn is-danger is-block" onClick={onDelete}>
            이 계획 지우기
          </button>
          {secured && <p className="hint">등록된 예약은 지워지지 않고 "계획에 없던 예약"으로 옮겨져요.</p>}
        </>
      )}
    </Sheet>
  )
}

function FillSheet({ members, unassigned, onFill, onClose }: { members: Member[]; unassigned: number; onFill: (memberIds: number[]) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set(members.map((member) => member.id)))

  const toggle = (memberId: number) => {
    const next = new Set(picked)
    if (!next.delete(memberId)) next.add(memberId)
    setPicked(next)
  }

  return (
    <Sheet title="골고루 나누기" subtitle={`담당 없는 ${unassigned}건을 이번에 참여하는 사람에게 나눠요.`} onClose={onClose}>
      <div className="field">
        <span>참여하는 사람 ({picked.size}명)</span>
        <div className="chip-row" role="group" aria-label="참여하는 사람">
          {members.map((member) => (
            <button
              key={member.id}
              type="button"
              className={`chip${picked.has(member.id) ? ' is-active' : ''}`}
              aria-pressed={picked.has(member.id)}
              onClick={() => toggle(member.id)}
            >
              {member.name}
            </button>
          ))}
        </div>
      </div>
      <p className="hint">지금까지 적게 맡은 사람부터 날짜순으로 채워요. 이미 정한 담당은 바꾸지 않아요. 저장하기 전에는 되돌릴 수 있어요.</p>
      <button
        type="button"
        className="btn is-point is-block"
        disabled={picked.size === 0}
        onClick={() => onFill(members.filter((member) => picked.has(member.id)).map((member) => member.id))}
      >
        나누기
      </button>
    </Sheet>
  )
}
