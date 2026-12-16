import { isWeekend, parseDate, toIsoDate } from './dates'
import type { PlanItem } from './types'

// 관리자가 달력에서 고치는 계획 초안을 다루는 순수 함수 모음.
// 초안은 저장 전까지 화면에만 있고, 계획 한 건은 번호(slotNo)로 구분한다.

export interface YearMonth {
  year: number
  month: number
}

/** 한 달을 일요일부터 시작하는 주 단위로 나눈다. 그 달이 아닌 칸은 null. */
export function monthGrid({ year, month }: YearMonth): (string | null)[][] {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: (string | null)[] = Array.from({ length: firstWeekday }, () => null)
  for (let day = 1; day <= lastDay; day += 1) cells.push(toIsoDate({ year, month, day }))
  while (cells.length % 7 !== 0) cells.push(null)

  const weeks: (string | null)[][] = []
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7))
  return weeks
}

export function shiftMonth({ year, month }: YearMonth, delta: number): YearMonth {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export function isInMonth(iso: string, { year, month }: YearMonth): boolean {
  const date = parseDate(iso)
  return date.year === year && date.month === month
}

/**
 * 달력을 처음 열 때 보여줄 달.
 *  1. 계획이 있으면 가장 이른 날짜의 달.
 *  2. 없으면 회차 이름에 적힌 달("1월 예약" → 1월). 예약이 열리는 달보다 앞선 숫자면 다음 해로 본다.
 *  3. 이름에 달이 없으면 예약이 열리는 달의 다음 달(11월에 12월분을 예약한다).
 */
export function defaultMonth(items: PlanItem[], opensAt: string, title = ''): YearMonth {
  if (items.length > 0) {
    const earliest = items.map((item) => item.playDate).sort()[0]
    const { year, month } = parseDate(earliest)
    return { year, month }
  }
  const [year, month] = opensAt.split('-').map(Number)
  const named = /(\d{1,2})\s*월/.exec(title)
  const namedMonth = named ? Number(named[1]) : 0
  if (namedMonth >= 1 && namedMonth <= 12) return { year: namedMonth >= month ? year : year + 1, month: namedMonth }
  return shiftMonth({ year, month }, 1)
}

/**
 * 달력을 열 때 먼저 고를 날짜. 오늘 이후로 가장 가까운 날짜, 다 지났으면 마지막 날짜.
 * 날짜가 하나도 없으면 null.
 */
export function focusDate(dates: string[], today: string): string | null {
  const sorted = [...new Set(dates)].sort()
  if (sorted.length === 0) return null
  return sorted.find((date) => date >= today) ?? sorted[sorted.length - 1]
}

export function monthOf(iso: string): YearMonth {
  const { year, month } = parseDate(iso)
  return { year, month }
}

export function nextSlotNo(items: PlanItem[]): number {
  return items.reduce((max, item) => Math.max(max, item.slotNo), 0) + 1
}

/** 달력 칸에 넣을 짧은 이름. 세 글자 이름은 성을 뗀다. */
export function shortName(name: string): string {
  const chars = [...name.trim()]
  if (chars.length <= 2) return chars.join('')
  if (chars.length === 3) return chars.slice(1).join('')
  return chars.slice(0, 3).join('')
}

export interface MemberCount {
  total: number
  weekday: number
  weekend: number
}

/** 사람별 배정 건수. 담당이 없는 계획은 null 키에 모인다. */
export function countsByMember(items: PlanItem[]): Map<number | null, MemberCount> {
  const counts = new Map<number | null, MemberCount>()
  for (const item of items) {
    const count = counts.get(item.assigneeMemberId) ?? { total: 0, weekday: 0, weekend: 0 }
    count.total += 1
    if (isWeekend(item.playDate)) count.weekend += 1
    else count.weekday += 1
    counts.set(item.assigneeMemberId, count)
  }
  return counts
}

function byWhen(a: PlanItem, b: PlanItem): number {
  return (
    a.playDate.localeCompare(b.playDate) ||
    a.startHour - b.startHour ||
    (a.courtPref ?? Number.MAX_SAFE_INTEGER) - (b.courtPref ?? Number.MAX_SAFE_INTEGER) ||
    a.slotNo - b.slotNo
  )
}

export function sortByWhen(items: PlanItem[]): PlanItem[] {
  return [...items].sort(byWhen)
}

/**
 * 담당이 없는 계획을 고른 사람들에게 나눈다.
 * 날짜순으로 보면서 그때까지 가장 적게 맡은 사람에게 준다. 건수가 같으면 그날 맡은 게 없는 사람, 그다음은 넘겨받은 순서다.
 * 같은 날짜·시간을 이미 맡은 사람은 건너뛴다. 줄 사람이 없으면 비워 둔다.
 */
export function autoAssign(items: PlanItem[], memberIds: number[]): PlanItem[] {
  if (memberIds.length === 0) return items
  const result = items.map((item) => ({ ...item }))
  const order = new Map(memberIds.map((id, index) => [id, index]))

  for (const target of sortByWhen(result.filter((item) => item.assigneeMemberId === null))) {
    const total = (id: number) => result.filter((item) => item.assigneeMemberId === id).length
    const sameDay = (id: number) => result.filter((item) => item.assigneeMemberId === id && item.playDate === target.playDate).length
    const sameTime = (id: number) =>
      result.some((item) => item.assigneeMemberId === id && item.playDate === target.playDate && item.startHour === target.startHour)

    const candidates = memberIds
      .filter((id) => !sameTime(id))
      .sort((a, b) => total(a) - total(b) || sameDay(a) - sameDay(b) || (order.get(a) ?? 0) - (order.get(b) ?? 0))
    if (candidates.length === 0) continue
    // target은 result 안의 같은 객체라서 여기서 바꾸면 다음 차례의 건수에 반영된다.
    target.assigneeMemberId = candidates[0]
  }
  return result
}

/** 번호를 날짜·시간 순으로 1번부터 다시 매긴다. */
export function renumberByWhen(items: PlanItem[]): PlanItem[] {
  return sortByWhen(items).map((item, index) => ({ ...item, slotNo: index + 1 }))
}

function sameItem(a: PlanItem, b: PlanItem): boolean {
  return (
    a.playDate === b.playDate &&
    a.startHour === b.startHour &&
    a.endHour === b.endHour &&
    a.courtPref === b.courtPref &&
    a.assigneeMemberId === b.assigneeMemberId
  )
}

/** 저장된 계획과 초안이 몇 건 다른지. 새로 생긴 것, 지운 것, 내용이 바뀐 것을 번호 기준으로 센다. */
export function changedCount(saved: PlanItem[], draft: PlanItem[]): number {
  const savedByNo = new Map(saved.map((item) => [item.slotNo, item]))
  const draftNos = new Set(draft.map((item) => item.slotNo))
  let count = saved.filter((item) => !draftNos.has(item.slotNo)).length
  for (const item of draft) {
    const before = savedByNo.get(item.slotNo)
    if (!before || !sameItem(before, item)) count += 1
  }
  return count
}
