import { z } from 'zod'

export const SessionStateSchema = z.enum(['SCHEDULED', 'OPEN', 'ENDED', 'CLOSED'])
export type SessionState = z.infer<typeof SessionStateSchema>

export const PersonSchema = z.object({
  id: z.number(),
  name: z.string(),
  note: z.string().nullable(),
})
export type Person = z.infer<typeof PersonSchema>

export const SessionSchema = z.object({
  id: z.number(),
  /** 2027-01-03 */
  date: z.string(),
  /** 10:30 */
  startTime: z.string(),
  place: z.string().nullable(),
  state: SessionStateSchema,
  /** 동반 인원을 더한 수 */
  headcount: z.number(),
})
export type Session = z.infer<typeof SessionSchema>

export const AttendanceSchema = z.object({
  id: z.number(),
  personId: z.number(),
  name: z.string(),
  note: z.string().nullable(),
  companions: z.number(),
  source: z.enum(['SELF', 'OFFICER']),
  checkedInAt: z.string(),
})
export type Attendance = z.infer<typeof AttendanceSchema>

export const TodaySchema = z.object({
  session: SessionSchema.nullable(),
  me: PersonSchema.nullable(),
  attendance: z
    .object({ id: z.number(), companions: z.number(), checkedInAt: z.string() })
    .nullable(),
  serverTime: z.string(),
})
export type Today = z.infer<typeof TodaySchema>

export const BoardSchema = z.object({
  session: SessionSchema,
  version: z.number(),
  attendances: AttendanceSchema.array(),
})
export type Board = z.infer<typeof BoardSchema>

export const ClubSchema = z.object({
  name: z.string(),
  notice: z.string().nullable(),
  account: z.string().nullable(),
  serverTime: z.string(),
})
export type Club = z.infer<typeof ClubSchema>

export const MyAttendancesSchema = z.object({
  me: PersonSchema,
  items: z
    .object({
      sessionId: z.number(),
      date: z.string(),
      startTime: z.string(),
      place: z.string().nullable(),
      companions: z.number(),
    })
    .array(),
})
export type MyAttendances = z.infer<typeof MyAttendancesSchema>

export const AdminLoginSchema = z.object({ token: z.string(), expiresAt: z.string() })

export const AdminPersonSchema = z.object({
  id: z.number(),
  name: z.string(),
  note: z.string().nullable(),
  active: z.boolean(),
  attendCount: z.number(),
  lastAttendedOn: z.string().nullable(),
})
export type AdminPerson = z.infer<typeof AdminPersonSchema>

export const BulkResultSchema = z.object({ created: z.number(), skipped: z.string().array() })
export type BulkResult = z.infer<typeof BulkResultSchema>

export const ExportSchema = z.object({
  sessions: SessionSchema.array(),
  rows: z
    .object({
      personId: z.number(),
      name: z.string(),
      note: z.string().nullable(),
      /** 회차 번호 → 동반 포함 인원 */
      marks: z.record(z.string(), z.number()),
    })
    .array(),
})
export type ExportData = z.infer<typeof ExportSchema>

export const SettingsSchema = z.object({
  name: z.string(),
  notice: z.string().nullable(),
  account: z.string().nullable(),
})
export type Settings = z.infer<typeof SettingsSchema>

export const EventSchema = z.object({
  at: z.string(),
  actor: z.string(),
  type: z.string(),
  detail: z.string(),
})
export type BoardEvent = z.infer<typeof EventSchema>
