import { describe, expect, it } from 'vitest'
import { boardText, exportTsv } from './exportText'
import type { Attendance, ExportData, Session } from './types'

const first: Session = { id: 11, date: '2027-01-03', startTime: '10:30', place: null, state: 'CLOSED', headcount: 4 }
const second: Session = { id: 12, date: '2027-01-17', startTime: '07:30', place: null, state: 'SCHEDULED', headcount: 0 }

function attendance(id: number, name: string, companions = 0): Attendance {
  return {
    id,
    personId: id,
    name,
    note: null,
    companions,
    source: 'SELF',
    checkedInAt: '2027-01-03T10:05:00+09:00',
    amount: 12000 * (companions + 1),
    rateKind: 'GUEST',
    overrideReason: null,
  }
}

describe('회차 명단 글', () => {
  it('인원과 체크인한 순서대로 이름을 쓴다', () => {
    const text = boardText(first, [attendance(1, '가람'), attendance(2, '나래', 2), attendance(3, '다온')])
    expect(text).toBe(['1월 3일 (일) 10:30 대관 출석 4명', '1. 가람', '2. 나래 (+2)', '3. 다온'].join('\n'))
  })
})

describe('시트에 붙여넣는 출석 표', () => {
  const data: ExportData = {
    // 서버가 최신순으로 줘도 표는 날짜순이다.
    sessions: [second, first],
    rows: [
      { personId: 1, name: '가람', note: null, marks: { '11': 1, '12': 1 } },
      { personId: 2, name: '나래', note: '빙상 모임', marks: { '11': 3 } },
      { personId: 3, name: '다온', note: null, marks: {} },
    ],
  }

  it('머리 줄은 이름과 날짜 열이다', () => {
    expect(exportTsv(data).split('\n')[0]).toBe('이름\t1월3일(10:30)\t1월17일(07:30)')
  })

  it('온 칸은 O, 동반이 있으면 O+명수, 안 온 칸은 비운다', () => {
    const lines = exportTsv(data).split('\n')
    expect(lines[1]).toBe('가람\tO\tO')
    expect(lines[2]).toBe('나래\tO+2\t')
    expect(lines[3]).toBe('다온\t\t')
  })

  it('같은 이름이 둘이면 메모를 붙여 가린다', () => {
    const tsv = exportTsv({
      sessions: [first],
      rows: [
        { personId: 1, name: '가람', note: '빙상 모임', marks: { '11': 1 } },
        { personId: 2, name: '가람', note: null, marks: {} },
      ],
    })
    expect(tsv.split('\n').slice(1)).toEqual(['가람 (빙상 모임)\tO', '가람\t'])
  })

  it('이름 안의 탭과 줄바꿈이 표를 깨뜨리지 않는다', () => {
    const tsv = exportTsv({ sessions: [first], rows: [{ personId: 1, name: '가\t람', note: null, marks: {} }] })
    expect(tsv.split('\n')[1]).toBe('가 람\t')
  })
})
