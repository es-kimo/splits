import { shortDateLabel } from './dates'
import { signedWon, won } from './money'
import { withRo } from './sessionText'

export interface UnpaidLine {
  /** 2027-01-03 */
  date: string
  label: string
  /** 누구 몫인지. 대신 내 주는 사람의 요금이면 그 사람 이름. */
  personName: string
  amount: number
}

export interface PersonalNoticeInput {
  /** 받는 사람(계정의 주인) */
  name: string
  unpaid: UnpaidLine[]
  /** 클럽 계좌 한 줄. 없으면 계좌 줄을 빼고 쓴다. */
  account: string | null
}

/** 안 낸 항목 한 줄. 날짜가 든 이름표는 그대로 쓰고, 없으면 날짜를 앞에 붙인다. */
function unpaidLine(owner: string, line: UnpaidLine): string {
  const what = /\d+월/.test(line.label) ? line.label : `${shortDateLabel(line.date)} ${line.label}`
  const whose = line.personName && line.personName !== owner ? ` (${line.personName})` : ''
  return `- ${what}${whose} ${won(line.amount)}`
}

/**
 * 한 사람에게 따로 보내는 안내 문구. 이름, 안 낸 날짜와 금액, 합계, 계좌를 쓴다.
 * 개별 연락이 원칙이라 이 문구에만 이름과 금액이 들어간다.
 * 합계는 적힌 줄을 더한 값이다. 오늘 회차가 줄에 있으면 합계에도 들어가야 받는 사람이 헷갈리지 않는다.
 */
export function personalNotice({ name, unpaid, account }: PersonalNoticeInput): string {
  const due = unpaid.reduce((sum, line) => sum + line.amount, 0)
  const lines = [`${name} 님, 아직 들어오지 않은 대관료가 있어 알려 드려요.`, '']
  unpaid.forEach((line) => lines.push(unpaidLine(name, line)))
  if (unpaid.length > 0) lines.push('')
  lines.push(`합계 ${won(due)}`)
  if (account) lines.push(`계좌 ${account}`)
  lines.push('', `입금할 때 보내는 분 이름을 ${withRo(name)} 적어 주세요. 이미 보내셨다면 알려 주세요.`)
  return lines.join('\n')
}

export interface GroupNoticeInput {
  /** 아직 안 낸 사람 수 */
  people: number
  account: string | null
}

/**
 * 단톡방에 올리는 안내 문구. 누가 얼마를 안 냈는지는 쓰지 않고, 인원 수와 계좌만 쓴다.
 */
export function groupNotice({ people, account }: GroupNoticeInput): string {
  const lines = [
    people > 0
      ? `대관료가 아직 들어오지 않은 분이 ${people}명 있어요. 확인하고 입금 부탁드려요.`
      : '대관료 입금을 확인해 주세요.',
  ]
  if (account) lines.push(`계좌 ${account}`)
  lines.push('입금할 때 보내는 분 이름을 본인 이름으로 적어 주세요. 따로 연락받으신 분은 그 금액대로 보내 주시면 돼요.')
  return lines.join('\n')
}

export interface EntryLine {
  date: string
  label: string
  detail: string | null
  personName: string
  balanceAfter: number
}

/**
 * 장부 내역 한 줄의 아랫줄. 이름표에 날짜가 없으면 날짜를, 계정 주인이 아닌 사람의 몫이면 이름을 쓰고,
 * 끝에 그 줄까지의 잔액을 쓴다.
 */
export function entryMeta(entry: EntryLine, owner: string): string {
  return [
    /\d+월/.test(entry.label) ? null : shortDateLabel(entry.date),
    entry.personName && entry.personName !== owner ? `${entry.personName} 님 몫` : null,
    entry.detail,
    `잔액 ${signedWon(entry.balanceAfter)}`,
  ]
    .filter(Boolean)
    .join(' · ')
}
