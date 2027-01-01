/** 날짜와 시각은 모두 한국 시간 기준이고, 기기 시간대에 기대지 않는다. */

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const
const KST_OFFSET_MS = 9 * 60 * 60 * 1000

interface Ymd {
  year: number
  month: number
  day: number
}

function parseYmd(date: string): Ymd {
  const [year, month, day] = date.split('-').map(Number)
  return { year, month, day }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function weekdayOf({ year, month, day }: Ymd): string {
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
}

/** 2027-01-03 → "1월 3일 (일)" */
export function dateLabel(date: string): string {
  const ymd = parseYmd(date)
  return `${ymd.month}월 ${ymd.day}일 (${weekdayOf(ymd)})`
}

/** 2027-01-03 → "1월 3일" */
export function shortDateLabel(date: string): string {
  const { month, day } = parseYmd(date)
  return `${month}월 ${day}일`
}

/** 2027-01-03 → "2027년 1월 3일 (일)". 달력의 트리거처럼 해까지 말해야 하는 자리에 쓴다. */
export function longDateLabel(date: string): string {
  return `${parseYmd(date).year}년 ${dateLabel(date)}`
}

/**
 * 표의 날짜 칸. 달로 묶지 않은 목록에서 해가 바뀌면 해를 같이 쓴다.
 * [today]와 같은 해면 "1월 3일 (일)", 다른 해면 "2026년 12월 27일 (일)".
 */
export function tableDateLabel(date: string, today: string): string {
  return parseYmd(date).year === parseYmd(today).year ? dateLabel(date) : longDateLabel(date)
}

/** 시트의 열 이름. 2027-01-03, 10:30 → "1월3일(10:30)" */
export function columnLabel(date: string, startTime: string): string {
  const { month, day } = parseYmd(date)
  return `${month}월${day}일(${startTime})`
}

/** 2027-01-03 → "2027-01" */
export function monthKey(date: string): string {
  return date.slice(0, 7)
}

/** "2027-01" → "2027년 1월" */
export function monthLabel(month: string): string {
  const [year, value] = month.split('-').map(Number)
  return `${year}년 ${value}월`
}

/** "2027-02" → 2027-02-01 ~ 2027-02-28 */
export function monthRange(month: string): { from: string; to: string } {
  const [year, value] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, value, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${pad(last)}` }
}

function toYmdText(value: Date): string {
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`
}

/** 날짜 칸에 적은 글이 실제로 있는 날짜인지. "2027-02-30"은 아니다. */
export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const { year, month, day } = parseYmd(text)
  return toYmdText(new Date(Date.UTC(year, month - 1, day))) === text
}

/** 2027-01-03, -1 → 2027-01-02 */
export function addDays(date: string, days: number): string {
  const { year, month, day } = parseYmd(date)
  return toYmdText(new Date(Date.UTC(year, month - 1, day + days)))
}

/** 정회원 기간의 기본 끝: 시작일에서 1년 뒤 하루 전. 2027-01-03 → 2028-01-02 */
export function yearEnd(startsOn: string): string {
  const { year, month, day } = parseYmd(startsOn)
  return toYmdText(new Date(Date.UTC(year + 1, month - 1, day - 1)))
}

/** 해까지 짧게. 2027-01-03 → "2027. 1. 3." */
export function dottedDate(date: string): string {
  const { year, month, day } = parseYmd(date)
  return `${year}. ${month}. ${day}.`
}

/** 기간을 한 줄로. 끝이 없으면 "2027. 1. 3.부터". */
export function periodLabel(startsOn: string, endsOn: string | null): string {
  return endsOn === null ? `${dottedDate(startsOn)}부터` : `${dottedDate(startsOn)} ~ ${dottedDate(endsOn)}`
}

/** 지금이 한국 날짜로 며칠인지. */
export function todayInKst(nowMs: number): string {
  const kst = new Date(nowMs + KST_OFFSET_MS)
  return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())}`
}

/** ISO 시각 → 한국 시간 "10:12". 읽을 수 없으면 빈 글. */
export function clockLabel(iso: string): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return ''
  const kst = new Date(parsed + KST_OFFSET_MS)
  return `${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`
}

/** ISO 시각 → "1월 3일 10:12" */
export function stampLabel(iso: string): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return ''
  const kst = new Date(parsed + KST_OFFSET_MS)
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`
}

/** 체크인은 시작 1시간 전에 열린다. */
export const OPEN_BEFORE_MINUTES = 60

/**
 * 체크인이 열리는 때를 말로. 2027-01-03, 10:30 → "1월 3일 9시 30분".
 * 자정을 넘겨 앞당겨지면 날짜도 하루 앞이다.
 */
export function openLabel(date: string, startTime: string): string {
  const { year, month, day } = parseYmd(date)
  const [hour, minute] = startTime.split(':').map(Number)
  const opens = new Date(Date.UTC(year, month - 1, day, hour, minute - OPEN_BEFORE_MINUTES))
  const clock = opens.getUTCMinutes() === 0 ? `${opens.getUTCHours()}시` : `${opens.getUTCHours()}시 ${opens.getUTCMinutes()}분`
  return `${opens.getUTCMonth() + 1}월 ${opens.getUTCDate()}일 ${clock}`
}

/** 날짜가 있는 줄을 달마다 묶는다. 받은 순서를 그대로 지킨다. */
export function groupByMonth<T extends { date: string }>(items: T[]): { month: string; items: T[] }[] {
  const groups: { month: string; items: T[] }[] = []
  for (const item of items) {
    const month = monthKey(item.date)
    const last = groups[groups.length - 1]
    if (last && last.month === month) last.items.push(item)
    else groups.push({ month, items: [item] })
  }
  return groups
}
