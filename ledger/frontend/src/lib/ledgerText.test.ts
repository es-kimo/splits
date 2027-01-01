import { describe, expect, it } from 'vitest'
import { entryMeta, groupNotice, personalNotice } from './ledgerText'

describe('개별 안내 문구', () => {
  const unpaid = [
    { date: '2027-01-03', label: '1월 3일 (일) 대관', personName: '가람', amount: 12000 },
    { date: '2027-01-10', label: '1월 10일 (일) 대관', personName: '다온', amount: 12000 },
    { date: '2027-01-01', label: '연회비', personName: '가람', amount: 30000 },
  ]

  it('이름, 안 낸 날짜와 금액, 합계, 계좌를 쓴다', () => {
    const text = personalNotice({ name: '가람', unpaid, account: '토스뱅크 1000-0000-0000 단풍클럽' })
    expect(text).toBe(
      [
        '가람 님, 아직 들어오지 않은 대관료가 있어 알려 드려요.',
        '',
        '- 1월 3일 (일) 대관 12,000원',
        '- 1월 10일 (일) 대관 (다온) 12,000원',
        '- 1월 1일 연회비 30,000원',
        '',
        '합계 54,000원',
        '계좌 토스뱅크 1000-0000-0000 단풍클럽',
        '',
        '입금할 때 보내는 분 이름을 가람으로 적어 주세요. 이미 보내셨다면 알려 주세요.',
      ].join('\n'),
    )
  })

  it('계좌를 적지 않은 클럽은 계좌 줄을 뺀다', () => {
    const text = personalNotice({ name: '나래', unpaid: [unpaid[0]], account: null })
    expect(text).not.toContain('계좌')
    expect(text).toContain('합계 12,000원')
    expect(text).toContain('나래로 적어 주세요')
  })
})

describe('단톡방 안내 문구', () => {
  it('이름과 금액 없이 인원 수와 계좌만 쓴다', () => {
    const text = groupNotice({ people: 3, account: '토스뱅크 1000-0000-0000 단풍클럽' })
    expect(text).toBe(
      [
        '대관료가 아직 들어오지 않은 분이 3명 있어요. 확인하고 입금 부탁드려요.',
        '계좌 토스뱅크 1000-0000-0000 단풍클럽',
        '입금할 때 보내는 분 이름을 본인 이름으로 적어 주세요. 따로 연락받으신 분은 그 금액대로 보내 주시면 돼요.',
      ].join('\n'),
    )
    expect(text).not.toMatch(/\d{1,3},\d{3}원/)
  })

  it('안 낸 사람이 없으면 인원 수를 말하지 않는다', () => {
    const text = groupNotice({ people: 0, account: null })
    expect(text.split('\n')[0]).toBe('대관료 입금을 확인해 주세요.')
    expect(text).not.toContain('계좌')
  })
})

describe('장부 내역의 아랫줄', () => {
  it('이름표에 날짜가 있으면 날짜를 다시 쓰지 않는다', () => {
    expect(
      entryMeta(
        { date: '2027-01-03', label: '1월 3일 (일) 대관', detail: '동반 1명', personName: '가람', balanceAfter: -24000 },
        '가람',
      ),
    ).toBe('동반 1명 · 잔액 -24,000원')
  })

  it('입금처럼 날짜가 없는 이름표에는 날짜를 붙인다', () => {
    expect(
      entryMeta({ date: '2027-01-05', label: '입금', detail: '가람', personName: '가람', balanceAfter: 0 }, '가람'),
    ).toBe('1월 5일 · 가람 · 잔액 0원')
  })

  it('대신 내 주는 사람의 몫이면 이름을 쓴다', () => {
    expect(
      entryMeta(
        { date: '2027-01-03', label: '1월 3일 (일) 대관', detail: null, personName: '다온', balanceAfter: -12000 },
        '가람',
      ),
    ).toBe('다온 님 몫 · 잔액 -12,000원')
  })
})
