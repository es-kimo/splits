import { describe, expect, it } from 'vitest'
import {
  checkinBlock,
  companionsLabel,
  pickCurrentSession,
  releaseLabel,
  releaseToast,
  sessionMeta,
  sessionTitle,
  stateLabel,
  stateReason,
  withRo,
} from './sessionText'
import type { Session, SessionState } from './types'

function session(id: number, date: string, state: SessionState, startTime = '10:30'): Session {
  return { id, date, startTime, place: null, state, headcount: 0 }
}

describe('회차 글', () => {
  it('제목과 설명 한 줄', () => {
    expect(sessionTitle(session(1, '2027-01-03', 'OPEN'))).toBe('1월 3일 (일) 10:30')
    expect(sessionMeta({ startTime: '10:30', place: '실내 빙상장' })).toBe('10:30 · 실내 빙상장')
    expect(sessionMeta({ startTime: '10:30', place: null })).toBe('10:30')
    expect(stateLabel('ENDED')).toBe('마감 전')
  })
})

describe('회차가 그 상태인 이유와 푸는 메뉴', () => {
  const opened = { ...session(1, '2027-01-03', 'OPEN'), openedByOfficer: true }

  it('시간에 따라 움직일 때는 다음에 일어날 일을 말한다', () => {
    expect(stateReason(session(1, '2027-01-03', 'SCHEDULED'))).toBe('1월 3일 9시 30분에 저절로 열려요.')
    expect(stateReason(session(1, '2027-01-03', 'OPEN'))).toContain('시작 3시간 뒤에 저절로 닫혀요')
    expect(stateReason(session(1, '2027-01-03', 'ENDED'))).toContain('마감해 주세요')
  })

  it('임원이 멈춰 둔 상태는 그렇게 말한다', () => {
    expect(stateReason(opened)).toContain('임원이 직접 열었어요')
    expect(stateReason(session(1, '2027-01-03', 'CLOSED'))).toBe('임원이 마감했어요.')
  })

  it('풀 것이 있을 때만 메뉴 이름이 있다', () => {
    expect(releaseLabel(session(1, '2027-01-03', 'CLOSED'))).toBe('마감 풀기')
    expect(releaseLabel(opened)).toBe('직접 연 것 취소')
    expect(releaseLabel(session(1, '2027-01-03', 'OPEN'))).toBeNull()
    expect(releaseLabel(session(1, '2027-01-03', 'SCHEDULED'))).toBeNull()
    expect(releaseLabel(session(1, '2027-01-03', 'ENDED'))).toBeNull()
  })

  it('푼 뒤에는 무엇을 풀었고 지금 어떤지 말한다', () => {
    const closed = session(1, '2027-01-03', 'CLOSED')
    expect(releaseToast(closed, session(1, '2027-01-03', 'ENDED'))).toBe('마감을 풀었어요. 체크인 시간은 지났어요.')
    expect(releaseToast(closed, session(1, '2027-01-03', 'OPEN'))).toBe('마감을 풀었어요. 지금은 체크인을 받는 시간이에요.')
    expect(releaseToast(opened, session(1, '2027-01-03', 'SCHEDULED'))).toBe(
      '직접 연 것을 취소했어요. 1월 3일 9시 30분에 저절로 열려요.',
    )
  })
})

describe('체크인을 막는 이유', () => {
  it('열려 있으면 막지 않는다', () => {
    expect(checkinBlock(session(1, '2027-01-03', 'OPEN'))).toBeNull()
  })

  it('예정이면 열리는 때를 말한다', () => {
    expect(checkinBlock(session(1, '2027-01-03', 'SCHEDULED'))?.button).toBe('1월 3일 9시 30분에 열려요')
  })

  it('끝났으면 임원에게 보낸다', () => {
    expect(checkinBlock(session(1, '2027-01-03', 'ENDED'))?.button).toBe('체크인이 끝났어요')
    expect(checkinBlock(session(1, '2027-01-03', 'CLOSED'))?.note).toContain('임원')
  })

  it('회차가 없으면 없다고 말한다', () => {
    expect(checkinBlock(null)?.button).toBe('예정된 대관이 없어요')
  })
})

describe('임원 현황에 먼저 보여줄 회차', () => {
  const today = '2027-01-10'

  it('열린 회차가 가장 먼저다', () => {
    const sessions = [session(3, '2027-01-17', 'SCHEDULED'), session(2, '2027-01-10', 'OPEN'), session(1, '2027-01-03', 'CLOSED')]
    expect(pickCurrentSession(sessions, today)?.id).toBe(2)
  })

  it('오늘 끝났지만 마감하지 않은 회차가 다음이다', () => {
    const sessions = [session(3, '2027-01-17', 'SCHEDULED'), session(2, '2027-01-10', 'ENDED')]
    expect(pickCurrentSession(sessions, today)?.id).toBe(2)
  })

  it('그다음은 가장 가까운 예정 회차다', () => {
    const sessions = [
      session(4, '2027-01-24', 'SCHEDULED'),
      session(3, '2027-01-17', 'SCHEDULED'),
      session(1, '2027-01-03', 'ENDED'),
    ]
    expect(pickCurrentSession(sessions, today)?.id).toBe(3)
  })

  it('오늘 마감한 회차는 다음 주 예정 회차보다 먼저다', () => {
    const sessions = [session(3, '2027-01-17', 'SCHEDULED'), session(2, '2027-01-10', 'CLOSED')]
    expect(pickCurrentSession(sessions, today)?.id).toBe(2)
  })

  it('오늘 회차가 둘이면 마감한 아침 회차보다 예정된 저녁 회차가 먼저다', () => {
    const sessions = [session(2, '2027-01-10', 'CLOSED', '07:00'), session(3, '2027-01-10', 'SCHEDULED', '19:00')]
    expect(pickCurrentSession(sessions, today)?.id).toBe(3)
  })

  it('지난 회차만 있으면 고르지 않는다', () => {
    expect(pickCurrentSession([session(1, '2027-01-03', 'CLOSED')], today)).toBeNull()
  })
})

describe('조사와 인원', () => {
  it('받침에 맞춰 (으)로를 붙인다', () => {
    expect(withRo('가람')).toBe('가람으로')
    expect(withRo('나래')).toBe('나래로')
    expect(withRo('한별')).toBe('한별로')
    expect(withRo('Dawn')).toBe('Dawn(으)로')
  })

  it('동반이 없으면 쓰지 않는다', () => {
    expect(companionsLabel(0)).toBe('')
    expect(companionsLabel(2)).toBe('동반 2명')
  })
})
