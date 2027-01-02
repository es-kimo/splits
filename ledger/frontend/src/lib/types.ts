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
  /** 임원이 직접 열어 두었다. 시간과 상관없이 마감할 때까지 열려 있다. 예전 서버는 이 값을 주지 않는다. */
  openedByOfficer: z.boolean().optional(),
  /** 동반 인원을 더한 수 */
  headcount: z.number(),
})
export type Session = z.infer<typeof SessionSchema>

export const RateKindSchema = z.enum(['MEMBER', 'GUEST', 'EXCEPTION', 'OVERRIDE'])
export type RateKind = z.infer<typeof RateKindSchema>

/** EXPIRED: 기간이 지났고 아직 끝내지 않음 */
export const MemberStateSchema = z.enum(['NONE', 'ACTIVE', 'EXPIRED'])
export type MemberState = z.infer<typeof MemberStateSchema>

export const AdminRoleSchema = z.enum(['OFFICER', 'TREASURER'])

export const AttendanceSchema = z.object({
  id: z.number(),
  personId: z.number(),
  name: z.string(),
  note: z.string().nullable(),
  companions: z.number(),
  source: z.enum(['SELF', 'OFFICER']),
  checkedInAt: z.string(),
  /** 이 출석에 매겨진 금액. 동반 인원 몫까지 든 전부. */
  amount: z.number(),
  rateKind: RateKindSchema,
  overrideReason: z.string().nullable(),
})
export type Attendance = z.infer<typeof AttendanceSchema>

export const TodayFeeSchema = z.object({
  memberPrice: z.number(),
  guestPrice: z.number(),
  /** 내 한 사람 몫. 나나 회차가 없으면 null. */
  rate: z.number().nullable(),
  rateKind: RateKindSchema.nullable(),
  /** 체크인했으면 그 출석에 매겨진 금액. */
  amount: z.number().nullable(),
})
export type TodayFee = z.infer<typeof TodayFeeSchema>

export const TodaySchema = z.object({
  session: SessionSchema.nullable(),
  me: PersonSchema.nullable(),
  attendance: z
    .object({ id: z.number(), companions: z.number(), checkedInAt: z.string() })
    .nullable(),
  fee: TodayFeeSchema,
  serverTime: z.string(),
})
export type Today = z.infer<typeof TodaySchema>

export const BoardSchema = z.object({
  session: SessionSchema,
  version: z.number(),
  attendances: AttendanceSchema.array(),
  /** 이 회차에 받아야 할 합계. */
  expectedTotal: z.number(),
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
      amount: z.number(),
    })
    .array(),
})
export type MyAttendances = z.infer<typeof MyAttendancesSchema>

export const AdminLoginSchema = z.object({ token: z.string(), expiresAt: z.string(), role: AdminRoleSchema })
export type AdminLogin = z.infer<typeof AdminLoginSchema>

export const AdminMeSchema = z.object({
  role: AdminRoleSchema,
  treasurerPinSet: z.boolean(),
  /** 이 기기에서 고른 사람. 변경 기록에 이름으로 남는다. */
  actor: PersonSchema.nullable(),
})
export type AdminMe = z.infer<typeof AdminMeSchema>

export const AdminPersonSchema = z.object({
  id: z.number(),
  name: z.string(),
  note: z.string().nullable(),
  active: z.boolean(),
  attendCount: z.number(),
  lastAttendedOn: z.string().nullable(),
  memberState: MemberStateSchema,
  memberUntil: z.string().nullable(),
  /** 오늘 걸려 있는 예외 금액. */
  exceptionAmount: z.number().nullable(),
  /** 대신 내는 사람. */
  payerId: z.number().nullable(),
  payerName: z.string().nullable(),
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
  memberPrice: z.number(),
  guestPrice: z.number(),
  annualFee: z.number(),
  /** 정회원 기간이 지난 뒤: 정회원가 유지 / 비회원가 */
  lapsePolicy: z.enum(['KEEP', 'GUEST']),
  treasurerPinSet: z.boolean(),
})
export type Settings = z.infer<typeof SettingsSchema>

export const EventSchema = z.object({
  at: z.string(),
  actor: z.string(),
  type: z.string(),
  detail: z.string(),
})
export type BoardEvent = z.infer<typeof EventSchema>

// 2단계: 요금, 통장, 장부

export const MembershipSchema = z.object({
  id: z.number(),
  startsOn: z.string(),
  endsOn: z.string(),
  fee: z.number(),
  closed: z.boolean(),
})
export type Membership = z.infer<typeof MembershipSchema>

export const FeeExceptionSchema = z.object({
  id: z.number(),
  amount: z.number(),
  reason: z.string(),
  startsOn: z.string(),
  endsOn: z.string().nullable(),
})
export type FeeException = z.infer<typeof FeeExceptionSchema>

/** 한 사람의 돈 설정. */
export const PersonMoneySchema = z.object({
  person: PersonSchema,
  memberState: MemberStateSchema,
  /** 최신순 */
  memberships: MembershipSchema.array(),
  /** 최신순 */
  exceptions: FeeExceptionSchema.array(),
  payer: PersonSchema.nullable(),
  /** 이 사람이 대신 내 주는 사람들 */
  dependents: PersonSchema.array(),
  /** 이 사람으로 기억한 통장 적요 */
  aliases: z.string().array(),
})
export type PersonMoney = z.infer<typeof PersonMoneySchema>

export const LedgerAccountSchema = z.object({
  personId: z.number(),
  name: z.string(),
  note: z.string().nullable(),
  memberState: MemberStateSchema,
  memberUntil: z.string().nullable(),
  dependents: PersonSchema.array(),
  charged: z.number(),
  paid: z.number(),
  adjusted: z.number(),
  /** 음수면 덜 낸 것, 양수면 미리 낸 것 */
  balance: z.number(),
  /** 오늘 전 날짜의 요금 중 아직 안 낸 금액 */
  due: z.number(),
  oldestUnpaidOn: z.string().nullable(),
  lastPaidOn: z.string().nullable(),
})
export type LedgerAccount = z.infer<typeof LedgerAccountSchema>

export const LedgerAccountsSchema = z.object({
  accounts: LedgerAccountSchema.array(),
  dueTotal: z.number(),
  duePeople: z.number(),
  creditTotal: z.number(),
})
export type LedgerAccounts = z.infer<typeof LedgerAccountsSchema>

export const LedgerEntrySchema = z.object({
  kind: z.enum(['SESSION', 'ANNUAL_FEE', 'PAYMENT', 'ADJUSTMENT']),
  refId: z.number(),
  date: z.string(),
  label: z.string(),
  detail: z.string().nullable(),
  personName: z.string(),
  /** 요금은 음수, 입금은 양수 */
  amount: z.number(),
  balanceAfter: z.number(),
  /** 손으로 찍은 입금 확인과 조정만 지울 수 있다 */
  removable: z.boolean(),
})
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>

export const UnpaidItemSchema = z.object({
  date: z.string(),
  label: z.string(),
  personName: z.string(),
  amount: z.number(),
})
export type UnpaidItem = z.infer<typeof UnpaidItemSchema>

export const LedgerStatementSchema = z.object({
  account: LedgerAccountSchema,
  /** 오래된 것부터 */
  entries: LedgerEntrySchema.array(),
  unpaid: UnpaidItemSchema.array(),
})
export type LedgerStatement = z.infer<typeof LedgerStatementSchema>

export const TxCategorySchema = z.enum(['RINK_FEE', 'ANNUAL_FEE', 'RINK_COST', 'LOCKER', 'REFUND', 'OTHER'])
export type TxCategory = z.infer<typeof TxCategorySchema>

export const BankTxSchema = z.object({
  id: z.number(),
  at: z.string(),
  /** 적요 */
  summary: z.string(),
  /** 입금 양수, 출금 음수 */
  amount: z.number(),
  balanceAfter: z.number().nullable(),
  bank: z.string().nullable(),
  memo: z.string().nullable(),
  source: z.enum(['FILE', 'MANUAL']),
  /** PENDING: 사람이 봐야 해요 */
  status: z.enum(['PENDING', 'DONE']),
  auto: z.boolean(),
  category: TxCategorySchema.nullable(),
  personId: z.number().nullable(),
  personName: z.string().nullable(),
  candidates: PersonSchema.array(),
})
export type BankTx = z.infer<typeof BankTxSchema>

export const BankImportResultSchema = z.object({
  rows: z.number(),
  added: z.number(),
  duplicates: z.number(),
  matched: z.number(),
  pending: z.number(),
  replacedManual: z.number(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  chainBreaks: z.number(),
})
export type BankImportResult = z.infer<typeof BankImportResultSchema>

export const BankSummarySchema = z.object({
  month: z.string(),
  /** 거래나 회차가 있는 달, 최신순 */
  months: z.string().array(),
  opening: z.number().nullable(),
  closing: z.number().nullable(),
  income: z.object({ rinkFee: z.number(), annualFee: z.number(), other: z.number() }),
  expense: z.object({ rinkCost: z.number(), locker: z.number(), refund: z.number(), other: z.number() }),
  net: z.number(),
  charged: z.number(),
  sessionCount: z.number(),
  attendanceCount: z.number(),
  pendingCount: z.number(),
  chainBreaks: z.object({ after: z.string(), before: z.string(), diff: z.number() }).array(),
})
export type BankSummary = z.infer<typeof BankSummarySchema>
