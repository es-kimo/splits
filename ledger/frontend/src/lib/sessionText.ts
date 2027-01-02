import { dateLabel, openLabel } from './dates'
import type { Session, SessionState } from './types'

const STATE_LABELS: Record<SessionState, string> = {
  SCHEDULED: '예정',
  OPEN: '체크인 중',
  ENDED: '마감 전',
  CLOSED: '마감',
}

export function stateLabel(state: SessionState): string {
  return STATE_LABELS[state]
}

type StateSource = Pick<Session, 'date' | 'startTime' | 'state' | 'openedByOfficer'>

/**
 * 회차가 왜 지금 이 상태인지 한 줄로. 상태 이름표 아래에 둔다.
 * 회차는 손대지 않으면 시작 1시간 전에 열리고 3시간 뒤에 닫힌다. 임원이 열거나 마감하면 그 상태로 멈춘다.
 */
export function stateReason(session: StateSource): string {
  switch (session.state) {
    case 'SCHEDULED':
      return `${openLabel(session.date, session.startTime)}에 저절로 열려요.`
    case 'OPEN':
      return session.openedByOfficer
        ? '임원이 직접 열었어요. 마감할 때까지 열려 있어요.'
        : '시간이 되어 열렸어요. 시작 3시간 뒤에 저절로 닫혀요.'
    case 'ENDED':
      return '시간이 지나 체크인이 닫혔어요. 인원을 확인하고 마감해 주세요.'
    case 'CLOSED':
      return '임원이 마감했어요.'
  }
}

/**
 * 임원이 멈춰 둔 상태를 푸는 메뉴의 이름. 풀 것이 없으면 null이고, 메뉴에 보이지 않는다.
 * 풀면 회차는 다시 시간에 따라 열리고 닫힌다.
 */
export function releaseLabel(session: Pick<Session, 'state' | 'openedByOfficer'>): string | null {
  if (session.state === 'CLOSED') return '마감 풀기'
  if (session.state === 'OPEN' && session.openedByOfficer) return '직접 연 것 취소'
  return null
}

/** 푼 뒤에 알리는 말. 무엇을 풀었는지와, 그래서 지금 어떤 상태인지를 함께 말한다. */
export function releaseToast(before: Pick<Session, 'state'>, after: StateSource): string {
  const undone = before.state === 'CLOSED' ? '마감을 풀었어요.' : '직접 연 것을 취소했어요.'
  switch (after.state) {
    case 'SCHEDULED':
      return `${undone} ${openLabel(after.date, after.startTime)}에 저절로 열려요.`
    case 'OPEN':
      return `${undone} 지금은 체크인을 받는 시간이에요.`
    default:
      return `${undone} 체크인 시간은 지났어요.`
  }
}

/** "1월 3일 (일) 10:30" */
export function sessionTitle(session: Pick<Session, 'date' | 'startTime'>): string {
  return `${dateLabel(session.date)} ${session.startTime}`
}

/** "10:30 · 실내 빙상장". 장소가 없으면 시각만. */
export function sessionMeta(session: Pick<Session, 'startTime' | 'place'>): string {
  return session.place ? `${session.startTime} · ${session.place}` : session.startTime
}

export interface CheckinBlock {
  /** 막힌 버튼이 대신 말하는 이유 */
  button: string
  /** 그 아래 한 줄 */
  note: string
}

/** 체크인할 수 없으면 이유를, 할 수 있으면 null을 돌려준다. */
export function checkinBlock(session: Session | null): CheckinBlock | null {
  if (session === null) {
    return { button: '예정된 대관이 없어요', note: '임원이 회차를 만들면 여기에 보여요.' }
  }
  switch (session.state) {
    case 'OPEN':
      return null
    case 'SCHEDULED':
      return {
        button: `${openLabel(session.date, session.startTime)}에 열려요`,
        note: '대관 시작 1시간 전부터 체크인할 수 있어요.',
      }
    case 'ENDED':
    case 'CLOSED':
      return { button: '체크인이 끝났어요', note: '빠졌다면 임원에게 말해 주세요.' }
  }
}

/**
 * 임원 현황에 먼저 보여줄 회차.
 * 열린 회차 → 오늘 회차(마감 전, 예정, 마감 순) → 가장 가까운 예정 회차 순이다.
 * 오늘 마감한 회차도 남겨 둬야 마감한 직후에 명단을 복사하거나 다시 열 수 있다.
 */
export function pickCurrentSession(sessions: Session[], today: string): Session | null {
  const byStart = [...sessions].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
  const open = byStart.find((session) => session.state === 'OPEN')
  if (open) return open
  const todays = byStart.filter((session) => session.date === today)
  const order: SessionState[] = ['ENDED', 'SCHEDULED', 'CLOSED']
  for (const state of order) {
    const matches = todays.filter((session) => session.state === state)
    // 예정은 가장 이른 회차, 끝난 회차는 가장 늦은 회차가 지금 볼 회차다.
    if (matches.length > 0) return state === 'SCHEDULED' ? matches[0] : matches[matches.length - 1]
  }
  return byStart.find((session) => session.state === 'SCHEDULED' && session.date > today) ?? null
}

/** 받침에 맞춰 "(으)로"를 붙인다. 가람 → "가람으로", 나래 → "나래로", 한글이 아니면 "(으)로". */
export function withRo(word: string): string {
  const last = word.trim().slice(-1)
  const code = last.charCodeAt(0)
  if (Number.isNaN(code) || code < 0xac00 || code > 0xd7a3) return `${word}(으)로`
  const jong = (code - 0xac00) % 28
  // 받침이 없거나 ㄹ 받침이면 "로"
  return jong === 0 || jong === 8 ? `${word}로` : `${word}으로`
}

/** 동반 포함 인원을 말로. 0 → "", 2 → "동반 2명" */
export function companionsLabel(companions: number): string {
  return companions > 0 ? `동반 ${companions}명` : ''
}
