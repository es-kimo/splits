import { describe, expect, it } from 'vitest'
import {
  addDays,
  clockLabel,
  columnLabel,
  dateLabel,
  dottedDate,
  groupByMonth,
  isDate,
  longDateLabel,
  monthKey,
  monthLabel,
  monthRange,
  openLabel,
  periodLabel,
  shortDateLabel,
  stampLabel,
  tableDateLabel,
  todayInKst,
  yearEnd,
} from './dates'

describe('날짜 표기', () => {
  it('요일까지 쓴다', () => {
    expect(dateLabel('2027-01-03')).toBe('1월 3일 (일)')
    expect(dateLabel('2026-12-24')).toBe('12월 24일 (목)')
    expect(shortDateLabel('2027-01-03')).toBe('1월 3일')
  })

  it('표의 날짜 칸은 해가 다를 때만 해를 쓴다', () => {
    expect(longDateLabel('2026-12-24')).toBe('2026년 12월 24일 (목)')
    expect(tableDateLabel('2027-01-03', '2027-01-01')).toBe('1월 3일 (일)')
    expect(tableDateLabel('2026-12-27', '2027-01-01')).toBe('2026년 12월 27일 (일)')
  })

  it('시트의 열 이름은 지금 쓰는 시트와 같은 모양이다', () => {
    expect(columnLabel('2027-01-03', '10:30')).toBe('1월3일(10:30)')
  })

  it('달을 묶고 그 달의 첫날과 끝날을 구한다', () => {
    expect(monthKey('2027-01-03')).toBe('2027-01')
    expect(monthLabel('2027-01')).toBe('2027년 1월')
    expect(monthRange('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' })
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(monthRange('2027-12')).toEqual({ from: '2027-12-01', to: '2027-12-31' })
  })
})

describe('한국 시간', () => {
  it('기기 시간대와 상관없이 한국 날짜를 구한다', () => {
    // 한국 시간 1월 3일 00:30 = UTC 1월 2일 15:30
    expect(todayInKst(Date.UTC(2027, 0, 2, 15, 30))).toBe('2027-01-03')
    expect(todayInKst(Date.UTC(2027, 0, 2, 14, 59))).toBe('2027-01-02')
  })

  it('ISO 시각을 한국 시각으로 쓴다', () => {
    expect(clockLabel('2027-01-03T10:12:00+09:00')).toBe('10:12')
    expect(clockLabel('2027-01-03T01:12:00Z')).toBe('10:12')
    expect(stampLabel('2027-01-03T10:12:00+09:00')).toBe('1월 3일 10:12')
    expect(clockLabel('모름')).toBe('')
  })
})

describe('체크인이 열리는 때', () => {
  it('시작 1시간 전이다', () => {
    expect(openLabel('2027-01-03', '10:30')).toBe('1월 3일 9시 30분')
    expect(openLabel('2027-01-03', '07:00')).toBe('1월 3일 6시')
  })

  it('자정을 넘겨 앞당겨지면 전날이다', () => {
    expect(openLabel('2027-01-01', '00:30')).toBe('12월 31일 23시 30분')
  })
})

describe('달마다 묶기', () => {
  it('받은 순서를 지키며 같은 달을 한 묶음으로 만든다', () => {
    const groups = groupByMonth([{ date: '2027-02-07' }, { date: '2027-01-17' }, { date: '2027-01-03' }])
    expect(groups.map((group) => [group.month, group.items.length])).toEqual([
      ['2027-02', 1],
      ['2027-01', 2],
    ])
  })
})

describe('날짜 칸', () => {
  it('실제로 있는 날짜만 받는다', () => {
    expect(isDate('2027-01-03')).toBe(true)
    expect(isDate('2028-02-29')).toBe(true)
    expect(isDate('2027-02-29')).toBe(false)
    expect(isDate('2027-13-01')).toBe(false)
    expect(isDate('2027-1-3')).toBe(false)
    expect(isDate('')).toBe(false)
  })
})

describe('날짜 더하기', () => {
  it('달과 해를 넘긴다', () => {
    expect(addDays('2027-01-03', -1)).toBe('2027-01-02')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('2027-01-31', 1)).toBe('2027-02-01')
  })
})

describe('정회원 기간의 기본 끝', () => {
  it('시작일에서 1년 뒤 하루 전', () => {
    expect(yearEnd('2027-01-03')).toBe('2028-01-02')
    expect(yearEnd('2027-01-01')).toBe('2027-12-31')
    expect(yearEnd('2027-03-01')).toBe('2028-02-29')
  })

  it('윤일에 시작하면 다음 해 2월 말에 끝난다', () => {
    expect(yearEnd('2028-02-29')).toBe('2029-02-28')
  })
})

describe('기간 표기', () => {
  it('해까지 짧게 쓴다', () => {
    expect(dottedDate('2027-01-03')).toBe('2027. 1. 3.')
    expect(periodLabel('2027-01-03', '2028-01-02')).toBe('2027. 1. 3. ~ 2028. 1. 2.')
  })

  it('끝이 없으면 "부터"', () => {
    expect(periodLabel('2027-01-03', null)).toBe('2027. 1. 3.부터')
  })
})
