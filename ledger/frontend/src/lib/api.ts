import type { z } from 'zod'
import { session } from './session'
import {
  AdminLoginSchema,
  AdminPersonSchema,
  BoardSchema,
  BulkResultSchema,
  ClubSchema,
  EventSchema,
  ExportSchema,
  MyAttendancesSchema,
  PersonSchema,
  SessionSchema,
  SettingsSchema,
  TodaySchema,
  type AdminPerson,
  type Board,
  type BoardEvent,
  type BulkResult,
  type Club,
  type ExportData,
  type MyAttendances,
  type Person,
  type Session,
  type Settings,
  type Today,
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
  body?: unknown
}

async function send(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
  const { clubToken, personId, adminToken } = session.get()
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (clubToken) headers['X-Club-Token'] = clubToken
  if (personId !== null) headers['X-Person-Id'] = String(personId)
  if (adminToken) headers['X-Admin-Token'] = adminToken
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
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
  if (code === 'ADMIN_TOKEN_INVALID') session.setAdminToken(null)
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

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') search.set(key, String(value))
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
  async adminLogin(pin: string): Promise<string> {
    const result = await parse(await send('POST', '/admin/login', { body: { pin } }), AdminLoginSchema)
    return result.token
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
}
