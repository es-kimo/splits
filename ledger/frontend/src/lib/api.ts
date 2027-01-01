import type { z } from 'zod'
import { session } from './session'
import {
  AdminLoginSchema,
  AdminMeSchema,
  AdminPersonSchema,
  BankImportResultSchema,
  BankSummarySchema,
  BankTxSchema,
  BoardSchema,
  BulkResultSchema,
  ClubSchema,
  EventSchema,
  ExportSchema,
  LedgerAccountsSchema,
  LedgerStatementSchema,
  MyAttendancesSchema,
  PersonMoneySchema,
  PersonSchema,
  SessionSchema,
  SettingsSchema,
  TodaySchema,
  type AdminLogin,
  type AdminMe,
  type AdminPerson,
  type BankImportResult,
  type BankSummary,
  type BankTx,
  type Board,
  type BoardEvent,
  type BulkResult,
  type Club,
  type ExportData,
  type LedgerAccounts,
  type LedgerStatement,
  type MyAttendances,
  type Person,
  type PersonMoney,
  type Session,
  type Settings,
  type Today,
  type TxCategory,
} from './types'

const BASE = '/api/v1'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/** 화면에 그대로 보여줄 문장으로 바꾼다. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return '연결이 잠시 끊겼어요. 다시 시도해 주세요.'
}

export function hasCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code
}

// "오늘"은 기기 시계가 아니라 서버 시계 기준으로 센다. 응답을 받을 때마다 차이를 다시 잰다.
let serverOffsetMs = 0

function syncClock(serverTime: string): void {
  const parsed = Date.parse(serverTime)
  if (!Number.isNaN(parsed)) serverOffsetMs = parsed - Date.now()
}

export function serverNow(): number {
  return Date.now() + serverOffsetMs
}

interface RequestOptions {
  /** JSON으로 보낼 것. FormData면 그대로(multipart) 보낸다. */
  body?: unknown
}

async function send(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
  const { clubToken, personId, adminToken } = session.get()
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (clubToken) headers['X-Club-Token'] = clubToken
  if (personId !== null) headers['X-Person-Id'] = String(personId)
  if (adminToken) headers['X-Admin-Token'] = adminToken
  // 파일은 브라우저가 경계(boundary)를 붙인 Content-Type을 스스로 정한다.
  const form = options.body instanceof FormData ? options.body : null
  if (options.body !== undefined && form === null) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      cache: 'no-store',
    })
  } catch {
    throw new ApiError(0, 'NETWORK', '연결이 잠시 끊겼어요. 다시 시도해 주세요.')
  }
  if (response.ok) return response

  let code = 'UNKNOWN'
  let message = '잠시 문제가 생겼어요. 다시 시도해 주세요.'
  try {
    const payload: unknown = await response.json()
    if (payload && typeof payload === 'object') {
      const record = payload as Record<string, unknown>
      if (typeof record.code === 'string') code = record.code
      // 스프링 기본 오류 응답에도 message가 있지만 사용자용 문장이 아니다. code가 있을 때만 믿는다.
      if (typeof record.code === 'string' && typeof record.message === 'string') message = record.message
    }
  } catch {
    // 본문이 JSON이 아니면 기본 문구를 쓴다.
  }
  // 임원 토큰이 만료됐거나 PIN이 바뀌었다. 지우면 PIN 화면으로 돌아간다.
  if (code === 'ADMIN_TOKEN_INVALID') session.setAdmin(null)
  // 총무만 할 수 있는 일을 임원 토큰으로 불렀다. 화면이 알던 권한이 낡았으니 맞춘다.
  if (code === 'TREASURER_REQUIRED') session.setAdminRole('OFFICER')
  throw new ApiError(response.status, code, message)
}

async function parse<S extends z.ZodType>(response: Response, schema: S): Promise<z.infer<S>> {
  const result = schema.safeParse(await response.json())
  if (!result.success) {
    console.error('응답 모양이 예상과 달라요', result.error)
    throw new ApiError(response.status, 'BAD_RESPONSE', '화면을 새로 고쳐 주세요. 앱이 업데이트됐을 수 있어요.')
  }
  return result.data
}

async function parseToday(response: Response): Promise<Today> {
  const today = await parse(response, TodaySchema)
  syncClock(today.serverTime)
  return today
}

function query(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}

export interface SessionInput {
  /** 2027-01-03 */
  date?: string
  /** 10:30 */
  startTime?: string
  place?: string
}

export type AttendanceInput =
  | { personId: number; companions?: number }
  | { name: string; note?: string; companions?: number }

export interface SettingsInput {
  name?: string
  notice?: string
  account?: string
  newPin?: string
  // 아래는 총무만 바꿀 수 있다.
  memberPrice?: number
  guestPrice?: number
  /** 요금이 바뀌는 날. 없으면 오늘부터. */
  priceFrom?: string
  annualFee?: number
  lapsePolicy?: 'KEEP' | 'GUEST'
  newTreasurerPin?: string
}

export interface MembershipInput {
  startsOn?: string
  endsOn?: string
  fee?: number
}

export interface ExceptionInput {
  amount?: number
  reason?: string
  startsOn?: string
  /** null을 보내면 끝을 없앤다. */
  endsOn?: string | null
}

export type LedgerFilter = 'due' | 'credit' | 'all'

export interface TxDecision {
  personId: number | null
  category: TxCategory
  /** 같은 적요를 다음부터 같게 처리한다. */
  remember?: boolean
}

export const api = {
  // 참석자
  async getClub(): Promise<Club> {
    const club = await parse(await send('GET', '/club'), ClubSchema)
    syncClock(club.serverTime)
    return club
  },

  async getToday(): Promise<Today> {
    return parseToday(await send('GET', '/today'))
  },

  async searchPeople(q: string): Promise<Person[]> {
    return parse(await send('GET', `/people/search${query({ q })}`), PersonSchema.array())
  },

  async registerPerson(input: { name: string; note?: string }): Promise<Person> {
    return parse(await send('POST', '/people', { body: input }), PersonSchema)
  },

  async checkin(sessionId: number, companions: number): Promise<Today> {
    return parseToday(await send('POST', `/sessions/${sessionId}/checkin`, { body: { companions } }))
  },

  async cancelCheckin(sessionId: number): Promise<Today> {
    return parseToday(await send('DELETE', `/sessions/${sessionId}/checkin`))
  },

  async getMyAttendances(): Promise<MyAttendances> {
    return parse(await send('GET', '/me/attendances'), MyAttendancesSchema)
  },

  // 임원
  async adminLogin(pin: string): Promise<AdminLogin> {
    return parse(await send('POST', '/admin/login', { body: { pin } }), AdminLoginSchema)
  },

  async getAdminMe(): Promise<AdminMe> {
    return parse(await send('GET', '/admin/me'), AdminMeSchema)
  },

  async getSessions(): Promise<Session[]> {
    return parse(await send('GET', '/admin/sessions'), SessionSchema.array())
  },

  async createSession(input: SessionInput): Promise<Session> {
    return parse(await send('POST', '/admin/sessions', { body: input }), SessionSchema)
  },

  async updateSession(sessionId: number, input: SessionInput): Promise<Session> {
    return parse(await send('PATCH', `/admin/sessions/${sessionId}`, { body: input }), SessionSchema)
  },

  async setSessionMode(sessionId: number, mode: 'open' | 'close' | 'auto'): Promise<Session> {
    return parse(await send('POST', `/admin/sessions/${sessionId}/${mode}`), SessionSchema)
  },

  async deleteSession(sessionId: number): Promise<void> {
    await send('DELETE', `/admin/sessions/${sessionId}`)
  },

  /** 바뀐 게 없으면 null. */
  async getBoard(sessionId: number, since?: number): Promise<Board | null> {
    const response = await send('GET', `/admin/sessions/${sessionId}/board${query({ since })}`)
    return response.status === 204 ? null : parse(response, BoardSchema)
  },

  async addAttendance(sessionId: number, input: AttendanceInput): Promise<Board> {
    return parse(await send('POST', `/admin/sessions/${sessionId}/attendances`, { body: input }), BoardSchema)
  },

  async updateAttendance(sessionId: number, attendanceId: number, companions: number): Promise<Board> {
    return parse(
      await send('PATCH', `/admin/sessions/${sessionId}/attendances/${attendanceId}`, { body: { companions } }),
      BoardSchema,
    )
  },

  async removeAttendance(sessionId: number, attendanceId: number): Promise<Board> {
    return parse(await send('DELETE', `/admin/sessions/${sessionId}/attendances/${attendanceId}`), BoardSchema)
  },

  async getEvents(sessionId: number): Promise<BoardEvent[]> {
    return parse(await send('GET', `/admin/sessions/${sessionId}/events`), EventSchema.array())
  },

  async getPeople(q?: string): Promise<AdminPerson[]> {
    return parse(await send('GET', `/admin/people${query({ q })}`), AdminPersonSchema.array())
  },

  async createPerson(input: { name: string; note?: string }): Promise<Person> {
    return parse(await send('POST', '/admin/people', { body: input }), PersonSchema)
  },

  async createPeople(names: string[]): Promise<BulkResult> {
    return parse(await send('POST', '/admin/people/bulk', { body: { names } }), BulkResultSchema)
  },

  async updatePerson(personId: number, patch: { name?: string; note?: string; active?: boolean }): Promise<Person> {
    return parse(await send('PATCH', `/admin/people/${personId}`, { body: patch }), PersonSchema)
  },

  async mergePerson(personId: number, intoId: number): Promise<Person> {
    return parse(await send('POST', `/admin/people/${personId}/merge`, { body: { intoId } }), PersonSchema)
  },

  async getExport(from: string, to: string): Promise<ExportData> {
    return parse(await send('GET', `/admin/export${query({ from, to })}`), ExportSchema)
  },

  async getSettings(): Promise<Settings> {
    return parse(await send('GET', '/admin/settings'), SettingsSchema)
  },

  async updateSettings(input: SettingsInput): Promise<Settings> {
    return parse(await send('PATCH', '/admin/settings', { body: input }), SettingsSchema)
  },

  // 2단계: 요금
  async setOverride(sessionId: number, attendanceId: number, input: { amount: number; reason: string }): Promise<Board> {
    return parse(
      await send('PUT', `/admin/sessions/${sessionId}/attendances/${attendanceId}/override`, { body: input }),
      BoardSchema,
    )
  },

  async clearOverride(sessionId: number, attendanceId: number): Promise<Board> {
    return parse(
      await send('DELETE', `/admin/sessions/${sessionId}/attendances/${attendanceId}/override`),
      BoardSchema,
    )
  },

  async getPersonMoney(personId: number): Promise<PersonMoney> {
    return parse(await send('GET', `/admin/people/${personId}/money`), PersonMoneySchema)
  },

  async addMembership(personId: number, input: MembershipInput): Promise<PersonMoney> {
    return parse(await send('POST', `/admin/people/${personId}/memberships`, { body: input }), PersonMoneySchema)
  },

  async updateMembership(membershipId: number, input: MembershipInput): Promise<PersonMoney> {
    return parse(await send('PATCH', `/admin/memberships/${membershipId}`, { body: input }), PersonMoneySchema)
  },

  async closeMembership(membershipId: number): Promise<PersonMoney> {
    return parse(await send('POST', `/admin/memberships/${membershipId}/close`), PersonMoneySchema)
  },

  async deleteMembership(membershipId: number): Promise<PersonMoney> {
    return parse(await send('DELETE', `/admin/memberships/${membershipId}`), PersonMoneySchema)
  },

  async addException(personId: number, input: ExceptionInput): Promise<PersonMoney> {
    return parse(await send('POST', `/admin/people/${personId}/exceptions`, { body: input }), PersonMoneySchema)
  },

  async updateException(exceptionId: number, input: ExceptionInput): Promise<PersonMoney> {
    return parse(await send('PATCH', `/admin/exceptions/${exceptionId}`, { body: input }), PersonMoneySchema)
  },

  async deleteException(exceptionId: number): Promise<PersonMoney> {
    return parse(await send('DELETE', `/admin/exceptions/${exceptionId}`), PersonMoneySchema)
  },

  async setPayer(personId: number, payerId: number | null): Promise<PersonMoney> {
    return parse(await send('PUT', `/admin/people/${personId}/payer`, { body: { payerId } }), PersonMoneySchema)
  },

  // 2단계: 장부
  async getLedgerAccounts(filter: LedgerFilter): Promise<LedgerAccounts> {
    return parse(await send('GET', `/admin/ledger/accounts${query({ filter })}`), LedgerAccountsSchema)
  },

  async getStatement(personId: number): Promise<LedgerStatement> {
    return parse(await send('GET', `/admin/ledger/accounts/${personId}`), LedgerStatementSchema)
  },

  async addAdjustment(personId: number, input: { amount: number; reason: string; date?: string }): Promise<LedgerStatement> {
    return parse(await send('POST', `/admin/people/${personId}/adjustments`, { body: input }), LedgerStatementSchema)
  },

  async deleteAdjustment(adjustmentId: number): Promise<LedgerStatement> {
    return parse(await send('DELETE', `/admin/adjustments/${adjustmentId}`), LedgerStatementSchema)
  },

  // 2단계: 통장
  async importBank(file: File): Promise<BankImportResult> {
    const form = new FormData()
    form.append('file', file)
    return parse(await send('POST', '/admin/bank/import', { body: form }), BankImportResultSchema)
  },

  async getBankTx(status: 'pending' | 'all', month?: string): Promise<BankTx[]> {
    return parse(await send('GET', `/admin/bank/tx${query({ status, month })}`), BankTxSchema.array())
  },

  async decideBankTx(txId: number, input: TxDecision): Promise<BankTx> {
    return parse(await send('PATCH', `/admin/bank/tx/${txId}`, { body: input }), BankTxSchema)
  },

  async addManualPayment(input: { personId: number; amount: number; date?: string; category?: TxCategory }): Promise<BankTx> {
    return parse(await send('POST', '/admin/bank/manual', { body: input }), BankTxSchema)
  },

  async deleteBankTx(txId: number): Promise<void> {
    await send('DELETE', `/admin/bank/tx/${txId}`)
  },

  async getBankSummary(month?: string): Promise<BankSummary> {
    return parse(await send('GET', `/admin/bank/summary${query({ month })}`), BankSummarySchema)
  },
}
