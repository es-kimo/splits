import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api, type LedgerFilter } from './api'
import { canSearch, normalizeQuery } from './search'
import type { Board } from './types'

export const keys = {
  club: ['club'] as const,
  today: ['today'] as const,
  mine: ['mine'] as const,
  search: (q: string) => ['search', q] as const,
  sessions: ['admin', 'sessions'] as const,
  board: (sessionId: number) => ['admin', 'board', sessionId] as const,
  events: (sessionId: number) => ['admin', 'events', sessionId] as const,
  people: (q: string) => ['admin', 'people', q] as const,
  allPeople: ['admin', 'people'] as const,
  settings: ['admin', 'settings'] as const,
  adminMe: ['admin', 'me'] as const,
  money: (personId: number) => ['admin', 'money', personId] as const,
  allMoney: ['admin', 'money'] as const,
  ledger: ['admin', 'ledger'] as const,
  ledgerAccounts: (filter: LedgerFilter) => ['admin', 'ledger', 'accounts', filter] as const,
  statement: (personId: number) => ['admin', 'ledger', 'statement', personId] as const,
  bank: ['admin', 'bank'] as const,
  bankTx: (status: 'pending' | 'all', month: string | null) => ['admin', 'bank', 'tx', status, month] as const,
  bankSummary: (month: string | null) => ['admin', 'bank', 'summary', month] as const,
  boards: ['admin', 'board'] as const,
}

/** 현황은 3초마다 다시 읽는다. */
export const BOARD_POLL_MS = 3000
/** 참석자 화면은 회차가 열리는 때를 놓치지 않을 만큼만 다시 읽는다. */
export const TODAY_POLL_MS = 20000

function retryUnlessRefused(failureCount: number, error: unknown): boolean {
  const refused = error instanceof ApiError && error.status >= 400 && error.status < 500
  return !refused && failureCount < 2
}

export function useClub(enabled: boolean) {
  return useQuery({
    queryKey: keys.club,
    queryFn: api.getClub,
    enabled,
    staleTime: 30_000,
    retry: retryUnlessRefused,
  })
}

/** 검색어가 [min]글자 이상일 때만 부른다. */
export function usePeopleSearch(q: string, min: number) {
  const key = normalizeQuery(q)
  return useQuery({
    queryKey: keys.search(key),
    queryFn: () => api.searchPeople(q.trim()),
    enabled: canSearch(q, min),
    staleTime: 10_000,
    retry: retryUnlessRefused,
  })
}

export function useSessions() {
  return useQuery({
    queryKey: keys.sessions,
    queryFn: api.getSessions,
    refetchOnWindowFocus: true,
    staleTime: 0,
    retry: retryUnlessRefused,
  })
}

/**
 * 현황을 주기적으로 다시 읽는다.
 * 마지막으로 본 버전을 보내고, 서버가 "그대로"(204)라고 하면 가진 것을 그대로 쓴다.
 * 화면이 가려져 있으면 쉬고, 돌아오면 바로 한 번 읽는다.
 */
export function useBoard(sessionId: number | null) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: keys.board(sessionId ?? 0),
    enabled: sessionId !== null,
    queryFn: async () => {
      const id = sessionId as number
      const previous = queryClient.getQueryData<Board>(keys.board(id))
      const next = await api.getBoard(id, previous?.version)
      if (next) return next
      if (previous) return previous
      // 가진 게 없는데 "그대로"를 받을 일은 없지만, 그래도 전체를 다시 받는다.
      return (await api.getBoard(id)) as Board
    },
    refetchInterval: BOARD_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 0,
    retry: retryUnlessRefused,
  })
}

export function useAdminPeople(q: string, enabled = true) {
  return useQuery({
    queryKey: keys.people(q.trim()),
    queryFn: () => api.getPeople(q.trim() || undefined),
    enabled,
    staleTime: 5_000,
    retry: retryUnlessRefused,
  })
}

/**
 * 돈에 닿는 것을 바꾼 뒤 부른다. 요금, 정회원 기간, 입금, 조정은 서로 물려 있어서
 * 장부, 통장, 사람 목록, 돈 설정, 현황을 한꺼번에 다시 읽게 한다.
 */
export function useMoneyRefresh(): () => void {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: keys.ledger })
    void queryClient.invalidateQueries({ queryKey: keys.bank })
    void queryClient.invalidateQueries({ queryKey: keys.allPeople })
    void queryClient.invalidateQueries({ queryKey: keys.allMoney })
    // 현황은 버전이 같으면 가진 것을 그대로 쓰니, 가진 것을 버려서 다음에 통째로 다시 받게 한다.
    queryClient.removeQueries({ queryKey: keys.boards })
  }
}

export function usePersonMoney(personId: number | null) {
  return useQuery({
    queryKey: keys.money(personId ?? 0),
    queryFn: () => api.getPersonMoney(personId as number),
    enabled: personId !== null,
    staleTime: 0,
    retry: retryUnlessRefused,
  })
}

export function useLedgerAccounts(filter: LedgerFilter) {
  return useQuery({
    queryKey: keys.ledgerAccounts(filter),
    queryFn: () => api.getLedgerAccounts(filter),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: retryUnlessRefused,
  })
}

export function useStatement(personId: number | null) {
  return useQuery({
    queryKey: keys.statement(personId ?? 0),
    queryFn: () => api.getStatement(personId as number),
    enabled: personId !== null,
    staleTime: 0,
    retry: retryUnlessRefused,
  })
}

export function useBankTx(status: 'pending' | 'all', month: string | null, enabled: boolean) {
  return useQuery({
    queryKey: keys.bankTx(status, month),
    queryFn: () => api.getBankTx(status, month ?? undefined),
    enabled,
    staleTime: 0,
    retry: retryUnlessRefused,
  })
}

export function useBankSummary(month: string | null, enabled: boolean) {
  return useQuery({
    queryKey: keys.bankSummary(month),
    queryFn: () => api.getBankSummary(month ?? undefined),
    enabled,
    staleTime: 0,
    retry: retryUnlessRefused,
  })
}
