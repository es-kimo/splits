import { columnLabel } from './dates'
import { sessionTitle } from './sessionText'
import type { Attendance, ExportData, Session } from './types'

/** 카톡에 붙일 한 회차 명단. */
export function boardText(session: Session, attendances: Attendance[]): string {
  const head = `${sessionTitle(session)} 대관 출석 ${session.headcount}명`
  const lines = attendances.map((attendance, index) => {
    const companions = attendance.companions > 0 ? ` (+${attendance.companions})` : ''
    return `${index + 1}. ${attendance.name}${companions}`
  })
  return [head, ...lines].join('\n')
}

/**
 * 시트에 붙여넣는 출석 표. 탭으로 칸을, 줄바꿈으로 줄을 나눈다.
 * 온 칸은 O, 동반이 있으면 O+1. 같은 이름이 둘이면 메모를 붙여 가린다.
 */
export function exportTsv(data: ExportData): string {
  const sessions = [...data.sessions].sort((a, b) =>
    (a.date + a.startTime).localeCompare(b.date + b.startTime),
  )
  const counts = new Map<string, number>()
  data.rows.forEach((row) => counts.set(row.name, (counts.get(row.name) ?? 0) + 1))

  const header = ['이름', ...sessions.map((session) => columnLabel(session.date, session.startTime))]
  const lines = data.rows.map((row) => {
    const duplicated = (counts.get(row.name) ?? 0) > 1
    const name = duplicated && row.note ? `${row.name} (${row.note})` : row.name
    const cells = sessions.map((session) => {
      const count = row.marks[String(session.id)] ?? 0
      if (count <= 0) return ''
      return count > 1 ? `O+${count - 1}` : 'O'
    })
    return [name, ...cells]
  })
  return [header, ...lines].map((cells) => cells.map(cleanCell).join('\t')).join('\n')
}

/** 칸 안의 탭과 줄바꿈은 표를 깨뜨리므로 공백으로 바꾼다. */
function cleanCell(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ')
}
