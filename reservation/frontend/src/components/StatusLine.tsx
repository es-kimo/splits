import { countdownLabel, kstTimeLabel } from '../lib/dates'
import { useServerNow } from '../lib/queries'
import type { Board } from '../lib/types'

/** 맨 위 한 줄. 열리기 전에는 남은 시간, 열린 뒤에는 얼마나 확보했는지. */
export function StatusLine({ board }: { board: Board }) {
  const now = useServerNow()
  const opensAt = Date.parse(board.round.opensAt)
  const remaining = opensAt - now
  const { summary } = board

  if (remaining > 0) {
    return (
      <div className="status" aria-label="예약 시작까지 남은 시간">
        <p className="status-main">
          <span>예약 열리기까지</span>
          <b className="is-point">{countdownLabel(remaining)}</b>
        </p>
        <p className="status-sub">{kstTimeLabel(opensAt)}에 열려요</p>
      </div>
    )
  }

  if (summary.total === 0) {
    return (
      <div className="status">
        <p className="status-main">
          <span>아직 계획이 없어요</span>
        </p>
      </div>
    )
  }

  const share = (count: number) => `${(count / summary.total) * 100}%`
  return (
    <div className="status" aria-label="확보 현황">
      <p className="status-main">
        <span>
          <b>{summary.secured}</b>/{summary.total} 확보
        </span>
        <span className="status-sub">
          {summary.needHelp > 0 && <em className="is-danger">도움 필요 {summary.needHelp}</em>}
          {summary.planned > 0 && <em>대기 {summary.planned}</em>}
          {summary.closed > 0 && <em>놓침 {summary.closed}</em>}
        </span>
      </p>
      <div className="bar" aria-hidden="true">
        <i className="is-secured" style={{ width: share(summary.secured) }} />
        <i className="is-help" style={{ width: share(summary.needHelp) }} />
        <i className="is-closed" style={{ width: share(summary.closed) }} />
      </div>
    </div>
  )
}
