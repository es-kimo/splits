import { describe, expect, it } from 'vitest'
import {
  adjustmentAmount,
  allowsPerson,
  balanceLabel,
  defaultTxCategory,
  exceptionPhase,
  expectedFee,
  feeBreakdown,
  memberStateLabel,
  membershipPhase,
  needsPerson,
  parseWon,
  personFeeNotes,
  PIN_PATTERN,
  rateKindLabel,
  signedWon,
  txCategoryLabel,
  txCategoryOptions,
  txTargetLabel,
  won,
} from './money'

describe('금액 표기', () => {
  it('세 자리마다 쉼표를 찍고 "원"을 붙인다', () => {
    expect(won(0)).toBe('0원')
    expect(won(12000)).toBe('12,000원')
    expect(won(1234567)).toBe('1,234,567원')
    expect(won(-3000)).toBe('-3,000원')
  })

  it('들어온 돈에는 +를 붙이고 0에는 붙이지 않는다', () => {
    expect(signedWon(12000)).toBe('+12,000원')
    expect(signedWon(-12000)).toBe('-12,000원')
    expect(signedWon(0)).toBe('0원')
  })
})

describe('금액 칸 읽기', () => {
  it('쉼표, 공백, "원"은 봐준다', () => {
    expect(parseWon('12000')).toBe(12000)
    expect(parseWon(' 12,000원 ')).toBe(12000)
    expect(parseWon('0')).toBe(0)
  })

  it('비었거나 숫자가 아니거나 음수면 null', () => {
    expect(parseWon('')).toBeNull()
    expect(parseWon('만원')).toBeNull()
    expect(parseWon('-5000')).toBeNull()
    expect(parseWon('1.5')).toBeNull()
    expect(parseWon('12345678901')).toBeNull()
  })
})

describe('오늘 낼 금액', () => {
  const member = { rate: 10000, rateKind: 'MEMBER' as const, guestPrice: 12000 }

  it('내 몫에 같이 온 사람마다 비회원가를 더한다', () => {
    expect(expectedFee(member, 0)).toBe(10000)
    expect(expectedFee(member, 2)).toBe(34000)
  })

  it('예외 요금이 0원이어도 같이 온 사람 몫은 더한다', () => {
    expect(expectedFee({ rate: 0, guestPrice: 12000 }, 1)).toBe(12000)
  })

  it('내 몫을 모르면 null', () => {
    expect(expectedFee({ rate: null, guestPrice: 12000 }, 1)).toBeNull()
    expect(feeBreakdown({ rate: null, rateKind: null, guestPrice: 12000 }, 1)).toBeNull()
  })

  it('금액이 어떻게 나왔는지 한 줄로 쓴다', () => {
    expect(feeBreakdown(member, 0)).toBe('정회원 10,000원')
    expect(feeBreakdown(member, 2)).toBe('정회원 10,000원 + 동반 2명 24,000원')
    expect(feeBreakdown({ rate: 0, rateKind: 'EXCEPTION', guestPrice: 12000 }, 0)).toBe('예외 요금 0원')
  })
})

describe('이름표', () => {
  it('요금 종류', () => {
    expect(rateKindLabel('MEMBER')).toBe('정회원')
    expect(rateKindLabel('GUEST')).toBe('비회원')
    expect(rateKindLabel('EXCEPTION')).toBe('예외 요금')
    expect(rateKindLabel('OVERRIDE')).toBe('직접 정함')
  })

  it('정회원이 아니면 표시가 없다', () => {
    expect(memberStateLabel('ACTIVE')).toBe('정회원')
    expect(memberStateLabel('EXPIRED')).toBe('기간 지남')
    expect(memberStateLabel('NONE')).toBeNull()
  })

  it('거래 분류', () => {
    expect(txCategoryLabel('RINK_FEE')).toBe('대관료')
    expect(txCategoryLabel('ANNUAL_FEE')).toBe('연회비')
    expect(txCategoryLabel('RINK_COST')).toBe('대관 사용료')
    expect(txCategoryLabel('LOCKER')).toBe('락커비')
    expect(txCategoryLabel('REFUND')).toBe('환불')
    expect(txCategoryLabel('OTHER')).toBe('기타')
  })

  it('처리한 거래가 어디로 갔는지', () => {
    expect(txTargetLabel({ category: 'RINK_FEE', personName: '가람' })).toBe('가람 님 대관료')
    expect(txTargetLabel({ category: 'LOCKER', personName: null })).toBe('락커비')
    expect(txTargetLabel({ category: null, personName: null })).toBeNull()
  })

  it('잔액을 말로', () => {
    expect(balanceLabel(-24000)).toBe('24,000원 덜 냈어요')
    expect(balanceLabel(5000)).toBe('5,000원 미리 냈어요')
    expect(balanceLabel(0)).toBe('다 냈어요')
  })
})

describe('거래 분류 고르기', () => {
  it('들어온 돈과 나간 돈의 보기가 다르다', () => {
    expect(txCategoryOptions(12000, null)).toEqual(['RINK_FEE', 'ANNUAL_FEE', 'OTHER'])
    expect(txCategoryOptions(-300000, null)).toEqual(['RINK_COST', 'LOCKER', 'REFUND', 'OTHER'])
  })

  it('이미 다른 분류로 처리돼 있으면 그 분류를 앞에 둔다', () => {
    expect(txCategoryOptions(12000, 'REFUND')).toEqual(['REFUND', 'RINK_FEE', 'ANNUAL_FEE', 'OTHER'])
    expect(txCategoryOptions(12000, 'ANNUAL_FEE')).toEqual(['RINK_FEE', 'ANNUAL_FEE', 'OTHER'])
  })

  it('먼저 골라 두는 분류', () => {
    expect(defaultTxCategory(12000)).toBe('RINK_FEE')
    expect(defaultTxCategory(-300000)).toBe('RINK_COST')
  })

  it('대관료와 연회비는 사람을 꼭 고르고, 환불은 골라도 되고, 나머지는 묻지 않는다', () => {
    expect(needsPerson('RINK_FEE')).toBe(true)
    expect(needsPerson('ANNUAL_FEE')).toBe(true)
    expect(needsPerson('REFUND')).toBe(false)
    expect(allowsPerson('REFUND')).toBe(true)
    expect(allowsPerson('RINK_COST')).toBe(false)
    expect(allowsPerson('LOCKER')).toBe(false)
    expect(allowsPerson('OTHER')).toBe(false)
  })
})

describe('조정', () => {
  it('낸 것으로 하면 양수, 더 받으면 음수', () => {
    expect(adjustmentAmount('credit', 5000)).toBe(5000)
    expect(adjustmentAmount('charge', 5000)).toBe(-5000)
    expect(adjustmentAmount('charge', -5000)).toBe(-5000)
  })
})

describe('기간의 상태', () => {
  const today = '2027-01-03'

  it('정회원 기간', () => {
    expect(membershipPhase({ startsOn: '2026-02-01', endsOn: '2027-01-31', closed: false }, today)).toBe('지금')
    expect(membershipPhase({ startsOn: '2026-01-01', endsOn: '2026-12-31', closed: false }, today)).toBe('기간 지남')
    expect(membershipPhase({ startsOn: '2026-01-01', endsOn: '2026-12-31', closed: true }, today)).toBe('끝냄')
    expect(membershipPhase({ startsOn: '2027-02-01', endsOn: '2028-01-31', closed: false }, today)).toBe('시작 전')
    // 끝나는 날 당일까지는 정회원이다.
    expect(membershipPhase({ startsOn: '2026-01-04', endsOn: '2027-01-03', closed: false }, today)).toBe('지금')
  })

  it('예외 요금', () => {
    expect(exceptionPhase({ startsOn: '2026-03-01', endsOn: null }, today)).toBe('지금')
    expect(exceptionPhase({ startsOn: '2026-03-01', endsOn: '2027-01-02' }, today)).toBe('끝남')
    expect(exceptionPhase({ startsOn: '2027-02-01', endsOn: null }, today)).toBe('시작 전')
  })
})

describe('사람 목록의 요금 메모', () => {
  it('예외 요금과 대신 내는 사람을 쓴다', () => {
    expect(personFeeNotes({ exceptionAmount: 0, payerName: '나래' })).toEqual(['예외 0원', '나래 님이 내요'])
    expect(personFeeNotes({ exceptionAmount: null, payerName: null })).toEqual([])
  })
})

describe('PIN', () => {
  it('숫자 4~8자리만 받는다', () => {
    expect(PIN_PATTERN.test('1234')).toBe(true)
    expect(PIN_PATTERN.test('12345678')).toBe(true)
    expect(PIN_PATTERN.test('123')).toBe(false)
    expect(PIN_PATTERN.test('123456789')).toBe(false)
    expect(PIN_PATTERN.test('12a4')).toBe(false)
  })
})
