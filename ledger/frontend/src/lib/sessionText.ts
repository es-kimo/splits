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
