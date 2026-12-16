import { describe, expect, it } from 'vitest'
import {
  autoAssign,
  changedCount,
  countsByMember,
  defaultMonth,
  focusDate,
  monthGrid,
  nextSlotNo,
  renumberByWhen,
  shiftMonth,
  shortName,
} from './planDraft'
import type { PlanItem } from './types'

function item(slotNo: number, playDate: string, startHour: number, assigneeMemberId: number | null = null, courtPref: number | null = null): PlanItem {
  return { slotNo, playDate, startHour, endHour: startHour + 2, courtPref, assigneeMemberId }
}

describe('monthGrid', () => {
  it('2026년 12월은 화요일에 시작하고 5주다', () => {
    const weeks = monthGrid({ year: 2026, month: 12 })

    expect(weeks).toHaveLength(5)
    expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(weeks[4]).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null])
  })

  it('일요일에 시작해 28일로 끝나는 달은 빈칸 없이 4주다', () => {
    // 2026년 2월 1일은 일요일이다.
    const weeks = monthGrid({ year: 2026, month: 2 })

    expect(weeks).toHaveLength(4)
    expect(weeks.flat().every((cell) => cell !== null)).toBe(true)
  })
})

describe('shiftMonth', () => {
  it('해를 넘긴다', () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftMonth({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 })
  })
})

describe('defaultMonth', () => {
  it('계획이 없으면 예약이 열리는 달의 다음 달을 보여준다', () => {
    expect(defaultMonth([], '2026-11-25T10:00:00+09:00')).toEqual({ year: 2026, month: 12 })
    expect(defaultMonth([], '2026-12-25T10:00:00+09:00')).toEqual({ year: 2027, month: 1 })
  })

  it('계획이 없고 회차 이름에 달이 있으면 그 달을 보여준다', () => {
    expect(defaultMonth([], '2026-11-25T10:00:00+09:00', '12월 예약')).toEqual({ year: 2026, month: 12 })
    expect(defaultMonth([], '2026-11-25T10:00:00+09:00', '1월 예약')).toEqual({ year: 2027, month: 1 })
    expect(defaultMonth([], '2026-11-25T10:00:00+09:00', '11월 예약')).toEqual({ year: 2026, month: 11 })
    expect(defaultMonth([], '2026-11-25T10:00:00+09:00', '겨울 예약')).toEqual({ year: 2026, month: 12 })
  })

  it('계획이 있으면 가장 이른 날짜의 달을 보여준다', () => {
    const items = [item(1, '2027-01-03', 10), item(2, '2026-12-05', 16)]

    expect(defaultMonth(items, '2026-11-25T10:00:00+09:00')).toEqual({ year: 2026, month: 12 })
  })
})

describe('focusDate', () => {
  const dates = ['2026-12-12', '2026-12-05', '2026-12-05', '2026-12-19']

  it('오늘 이후로 가장 가까운 날짜를 고른다. 오늘도 포함한다', () => {
    expect(focusDate(dates, '2026-11-25')).toBe('2026-12-05')
    expect(focusDate(dates, '2026-12-05')).toBe('2026-12-05')
    expect(focusDate(dates, '2026-12-06')).toBe('2026-12-12')
  })

  it('다 지났으면 마지막 날짜, 날짜가 없으면 null이다', () => {
    expect(focusDate(dates, '2027-01-01')).toBe('2026-12-19')
    expect(focusDate([], '2026-12-05')).toBeNull()
  })
})

describe('nextSlotNo', () => {
  it('가장 큰 번호 다음을 준다. 중간에 빈 번호는 채우지 않는다', () => {
    expect(nextSlotNo([])).toBe(1)
    expect(nextSlotNo([item(1, '2026-12-05', 16), item(4, '2026-12-06', 10)])).toBe(5)
  })
})

describe('shortName', () => {
  it('세 글자 이름은 성을 떼고, 그보다 짧으면 그대로 둔다', () => {
    expect(shortName('한가람')).toBe('가람')
    expect(shortName('가람')).toBe('가람')
    expect(shortName('Alexander')).toBe('Ale')
  })
})

describe('countsByMember', () => {
  it('사람별로 주중과 주말을 나눠 세고, 담당 없는 계획은 따로 모은다', () => {
    const counts = countsByMember([
      item(1, '2026-12-05', 16, 10), // 토
      item(2, '2026-12-06', 10, 10), // 일
      item(3, '2026-12-09', 8, 10), // 수
      item(4, '2026-12-12', 14, 20), // 토
      item(5, '2026-12-13', 10), // 일, 담당 없음
    ])

    expect(counts.get(10)).toEqual({ total: 3, weekday: 1, weekend: 2 })
    expect(counts.get(20)).toEqual({ total: 1, weekday: 0, weekend: 1 })
    expect(counts.get(null)).toEqual({ total: 1, weekday: 0, weekend: 1 })
  })
})

describe('autoAssign', () => {
  it('담당 없는 계획을 날짜순으로, 가장 적게 맡은 사람부터 나눈다', () => {
    const items = [item(1, '2026-12-05', 16, 10), item(2, '2026-12-12', 16), item(3, '2026-12-06', 10), item(4, '2026-12-19', 16)]

    const result = autoAssign(items, [10, 20, 30])

    // 12/6 → 20 (10은 이미 1건), 12/12 → 30, 12/19 → 모두 1건이라 넘겨받은 순서대로 10
    expect(result.map((entry) => entry.assigneeMemberId)).toEqual([10, 30, 20, 10])
  })

  it('이미 정한 담당은 바꾸지 않고, 원본도 건드리지 않는다', () => {
    const items = [item(1, '2026-12-05', 16, 10), item(2, '2026-12-06', 10)]

    const result = autoAssign(items, [20])

    expect(result[0].assigneeMemberId).toBe(10)
    expect(result[1].assigneeMemberId).toBe(20)
    expect(items[1].assigneeMemberId).toBeNull()
  })

  it('같은 날짜·시간을 이미 맡은 사람에게는 주지 않는다', () => {
    const items = [item(1, '2026-12-05', 16, 10), item(2, '2026-12-05', 16), item(3, '2026-12-05', 16)]

    const result = autoAssign(items, [10, 20])

    // 두 번째는 20에게 가고, 세 번째는 줄 사람이 없어 비워 둔다.
    expect(result.map((entry) => entry.assigneeMemberId)).toEqual([10, 20, null])
  })

  it('건수가 같으면 그날 맡은 게 없는 사람에게 먼저 준다', () => {
    const items = [item(1, '2026-12-05', 14, 10), item(2, '2026-12-12', 14, 20), item(3, '2026-12-05', 16)]

    expect(autoAssign(items, [10, 20])[2].assigneeMemberId).toBe(20)
  })

  it('고른 사람이 없으면 그대로 돌려준다', () => {
    const items = [item(1, '2026-12-05', 16)]

    expect(autoAssign(items, [])).toBe(items)
  })
})

describe('renumberByWhen', () => {
  it('날짜, 시간, 코트 순으로 1번부터 매긴다. 아무 코트는 같은 시간의 맨 뒤다', () => {
    const items = [item(7, '2026-12-12', 16, 10), item(2, '2026-12-05', 16, 20, null), item(9, '2026-12-05', 16, 30, 3), item(4, '2026-12-05', 14, 10)]

    const result = renumberByWhen(items)

    expect(result.map((entry) => [entry.slotNo, entry.playDate, entry.startHour, entry.courtPref])).toEqual([
      [1, '2026-12-05', 14, null],
      [2, '2026-12-05', 16, 3],
      [3, '2026-12-05', 16, null],
      [4, '2026-12-12', 16, null],
    ])
  })
})

describe('changedCount', () => {
  const saved = [item(1, '2026-12-05', 16, 10), item(2, '2026-12-06', 10, 20), item(3, '2026-12-12', 16)]

  it('같으면 0이다', () => {
    expect(changedCount(saved, saved.map((entry) => ({ ...entry })))).toBe(0)
  })

  it('추가, 삭제, 수정을 번호 기준으로 센다', () => {
    const draft = [
      item(1, '2026-12-05', 16, 10), // 그대로
      item(2, '2026-12-06', 10, 30), // 담당 바뀜
      item(4, '2026-12-19', 16), // 새로 생김
      // 3번은 지움
    ]

    expect(changedCount(saved, draft)).toBe(3)
  })
})
