import type { MemberState, RateKind, TodayFee, TxCategory } from './types'

/** 12000 → "12,000원". 음수는 "-12,000원". */
export function won(amount: number): string {
  const digits = Math.abs(Math.trunc(amount)).toLocaleString('en-US')
  return `${amount < 0 ? '-' : ''}${digits}원`
}

/** 들어온 돈과 나간 돈을 가른다. 12000 → "+12,000원", -3000 → "-3,000원", 0 → "0원". */
export function signedWon(amount: number): string {
  return amount > 0 ? `+${won(amount)}` : won(amount)
}

/**
 * 금액 칸에 적은 글을 원 단위 정수로. 쉼표, 공백, "원"은 봐준다.
 * 숫자가 아니거나 음수면 null.
 */
export function parseWon(text: string): number | null {
  const cleaned = text.replace(/[,\s원]/g, '')
  if (!/^\d{1,9}$/.test(cleaned)) return null
  return Number(cleaned)
}

const RATE_KIND_LABELS: Record<RateKind, string> = {
  MEMBER: '정회원',
  GUEST: '비회원',
  EXCEPTION: '예외 요금',
  OVERRIDE: '직접 정함',
}

export function rateKindLabel(kind: RateKind): string {
  return RATE_KIND_LABELS[kind]
}

/** 체크인 전에 보여주는 "오늘 낼 금액". 내 몫에 이름 없는 동반 인원 몫(비회원가)을 더한다. */
export function expectedFee(fee: Pick<TodayFee, 'rate' | 'guestPrice'>, companions: number): number | null {
  if (fee.rate === null) return null
  return fee.rate + Math.max(0, companions) * fee.guestPrice
}

/** 금액이 어떻게 나왔는지 한 줄로. "정회원 10,000원 + 동반 2명 24,000원" */
export function feeBreakdown(
  fee: Pick<TodayFee, 'rate' | 'rateKind' | 'guestPrice'>,
  companions: number,
): string | null {
  if (fee.rate === null || fee.rateKind === null) return null
  const mine = `${rateKindLabel(fee.rateKind)} ${won(fee.rate)}`
  return companions > 0 ? `${mine} + 동반 ${companions}명 ${won(companions * fee.guestPrice)}` : mine
}

/** 사람 목록과 장부에 붙이는 정회원 표시. 정회원이 아니면 null. */
export function memberStateLabel(state: MemberState): string | null {
  if (state === 'ACTIVE') return '정회원'
  if (state === 'EXPIRED') return '기간 지남'
  return null
}

const TX_CATEGORY_LABELS: Record<TxCategory, string> = {
  RINK_FEE: '대관료',
  ANNUAL_FEE: '연회비',
  RINK_COST: '대관 사용료',
  LOCKER: '락커비',
  REFUND: '환불',
  OTHER: '기타',
}

export function txCategoryLabel(category: TxCategory): string {
  return TX_CATEGORY_LABELS[category]
}

/** 대관료와 연회비는 누구 돈인지 꼭 골라야 한다. */
export function needsPerson(category: TxCategory): boolean {
  return category === 'RINK_FEE' || category === 'ANNUAL_FEE'
}

/** 환불은 누구에게 돌려줬는지 고를 수 있다. 대관 사용료, 락커비, 기타는 클럽의 돈이라 사람을 묻지 않는다. */
export function allowsPerson(category: TxCategory): boolean {
  return needsPerson(category) || category === 'REFUND'
}

const INCOME_CATEGORIES: readonly TxCategory[] = ['RINK_FEE', 'ANNUAL_FEE', 'OTHER']
const EXPENSE_CATEGORIES: readonly TxCategory[] = ['RINK_COST', 'LOCKER', 'REFUND', 'OTHER']

/**
 * 거래 하나에 고를 수 있는 분류. 들어온 돈과 나간 돈이 다르다.
 * 이미 다른 분류로 처리돼 있으면 그 분류도 고를 수 있게 앞에 둔다.
 */
export function txCategoryOptions(amount: number, current: TxCategory | null): TxCategory[] {
  const options = amount >= 0 ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  return current !== null && !options.includes(current) ? [current, ...options] : [...options]
}

/** 아직 분류하지 않은 거래에 먼저 골라 두는 분류. */
export function defaultTxCategory(amount: number): TxCategory {
  return amount >= 0 ? 'RINK_FEE' : 'RINK_COST'
}

/** 처리한 거래가 어디로 갔는지 한 줄로. "가람 님 대관료", "락커비" */
export function txTargetLabel(tx: { category: TxCategory | null; personName: string | null }): string | null {
  if (tx.category === null) return null
  const label = txCategoryLabel(tx.category)
  return tx.personName ? `${tx.personName} 님 ${label}` : label
}

/** 잔액을 말로. 음수면 덜 낸 것, 양수면 미리 낸 것. */
export function balanceLabel(balance: number): string {
  if (balance < 0) return `${won(-balance)} 덜 냈어요`
  if (balance > 0) return `${won(balance)} 미리 냈어요`
  return '다 냈어요'
}

/** 조정의 방향. 양수면 낸 것으로, 음수면 더 받을 것으로 친다. */
export type AdjustDirection = 'credit' | 'charge'

export function adjustmentAmount(direction: AdjustDirection, amount: number): number {
  return direction === 'credit' ? Math.abs(amount) : -Math.abs(amount)
}

/** 숫자 4~8자리. 임원 PIN과 총무 PIN에 같이 쓴다. */
export const PIN_PATTERN = /^\d{4,8}$/

/** 정회원 기간이 오늘 기준으로 어떤 상태인지 한 낱말로. */
export function membershipPhase(
  membership: { startsOn: string; endsOn: string; closed: boolean },
  today: string,
): string {
  if (membership.closed) return '끝냄'
  if (membership.startsOn > today) return '시작 전'
  if (membership.endsOn < today) return '기간 지남'
  return '지금'
}

/** 예외 요금이 오늘 기준으로 어떤 상태인지 한 낱말로. */
export function exceptionPhase(exception: { startsOn: string; endsOn: string | null }, today: string): string {
  if (exception.startsOn > today) return '시작 전'
  if (exception.endsOn !== null && exception.endsOn < today) return '끝남'
  return '지금'
}

/** 사람 목록의 한 줄에 붙이는 요금 메모. 예외 요금과 대신 내는 사람. */
export function personFeeNotes(person: { exceptionAmount: number | null; payerName: string | null }): string[] {
  const notes: string[] = []
  if (person.exceptionAmount !== null) notes.push(`예외 ${won(person.exceptionAmount)}`)
  if (person.payerName !== null) notes.push(`${person.payerName} 님이 내요`)
  return notes
}
