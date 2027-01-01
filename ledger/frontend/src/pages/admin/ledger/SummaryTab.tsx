import { Alert, Button, Separator, Skeleton } from '@es-kimo/design-system'
import { Fragment, useState, type ReactNode } from 'react'
import { MonthStepper } from '../../../components/MonthStepper'
import { TreasurerOnly } from '../../../components/TreasurerOnly'
import { errorMessage, serverNow } from '../../../lib/api'
import { monthKey, monthLabel, stampLabel, todayInKst } from '../../../lib/dates'
import { signedWon, won } from '../../../lib/money'
import { useBankSummary } from '../../../lib/queries'
import { useSession } from '../../../lib/session'
import { useWide } from '../../../lib/viewport'

/** 정산. 한 달 동안 통장에 들어오고 나간 돈과, 그 달 회차에 매겨진 대관료를 나란히 놓는다. */
export function SummaryTab({ onShowBank }: { onShowBank: () => void }) {
  const wide = useWide()
  const treasurer = useSession().adminRole === 'TREASURER'
  const [month, setMonth] = useState<string | null>(null)
  const summary = useBankSummary(month, treasurer)
  // 달을 넘기는 동안에도 고를 수 있는 달이 남아 있게 마지막 목록을 기억한다.
  const [months, setMonths] = useState<string[]>([])
  if (summary.data && summary.data.months !== months) setMonths(summary.data.months)

  if (!treasurer) {
    return <TreasurerOnly>한 달의 통장과 대관료를 맞춰 보는 자리예요. 통장을 맞추는 총무만 볼 수 있어요.</TreasurerOnly>
  }

  const data = summary.data
  const activeMonth = month ?? data?.month ?? monthKey(todayInKst(serverNow()))
  const wait = <Skeleton.Root variant="text" />
  const income = data ? data.income.rinkFee + data.income.annualFee + data.income.other : 0
  const expense = data ? data.expense.rinkCost + data.expense.locker + data.expense.refund + data.expense.other : 0
  const money = (value: number | null | undefined) => (data ? (value == null ? '알 수 없어요' : won(value)) : wait)

  const alerts = data && (data.pendingCount > 0 || data.chainBreaks.length > 0) && (
    <div className="app-alerts">
      {data.pendingCount > 0 && (
        <Alert.Root tone="warning">
          <Alert.Title>봐야 할 거래가 {data.pendingCount}건 남아 있어요</Alert.Title>
          <Alert.Description>누구 돈인지 정하지 않은 거래는 아래 숫자에서 기타로 들어가 있을 수 있어요.</Alert.Description>
          <div className="app-alert-action">
            <Button.Root variant="soft" tone="neutral" size="sm" onClick={onShowBank}>
              통장에서 보기
            </Button.Root>
          </div>
        </Alert.Root>
      )}
      {data.chainBreaks.length > 0 && (
        <Alert.Root tone="danger" role="alert">
          <Alert.Title>통장 잔액이 이어지지 않는 곳이 {data.chainBreaks.length}군데 있어요</Alert.Title>
          <Alert.Description>그 사이의 거래가 빠졌어요. 빠진 기간의 거래내역을 통장에서 다시 올려 주세요.</Alert.Description>
          <ul className="app-alert-list">
            {data.chainBreaks.map((gap) => (
              <li key={`${gap.after}-${gap.before}`}>
                {stampLabel(gap.after)}과 {stampLabel(gap.before)} 사이 · {won(Math.abs(gap.diff))}이 맞지 않아요
              </li>
            ))}
          </ul>
        </Alert.Root>
      )}
    </div>
  )
  const failed =
    summary.error !== null && !data ? (
      <p className="app-note" role="alert">
        {errorMessage(summary.error)}
      </p>
    ) : null

  const groups: { title: string; rows: [string, ReactNode][]; total: [string, ReactNode] }[] = [
    {
      title: '들어온 돈',
      rows: [
        ['대관료', money(data?.income.rinkFee)],
        ['연회비', money(data?.income.annualFee)],
        ['기타', money(data?.income.other)],
      ],
      total: ['들어온 돈 모두', money(income)],
    },
    {
      title: '나간 돈',
      rows: [
        ['대관 사용료', money(data?.expense.rinkCost)],
        ['락커비', money(data?.expense.locker)],
        ['환불', money(data?.expense.refund)],
        ['기타', money(data?.expense.other)],
      ],
      total: ['나간 돈 모두', money(expense)],
    },
    {
      title: '통장',
      rows: [
        ['첫 잔액', money(data?.opening)],
        ['들어온 돈 − 나간 돈', data ? signedWon(data.net) : wait],
      ],
      total: ['끝 잔액', money(data?.closing)],
    },
    {
      title: '대관',
      rows: [
        ['회차', data ? `${data.sessionCount}회` : wait],
        ['온 사람(동반 포함)', data ? `${data.attendanceCount}명` : wait],
        ['매겨진 대관료', money(data?.charged)],
        ['들어온 대관료', money(data?.income.rinkFee)],
      ],
      total: ['들어온 것 − 매겨진 것', data ? signedWon(data.income.rinkFee - data.charged) : wait],
    },
  ]
  const receipt = (group: (typeof groups)[number]) => (
    <dl className="screen-receipt">
      {group.rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
      <dt data-total>{group.total[0]}</dt>
      <dd data-total>{group.total[1]}</dd>
    </dl>
  )
  const stepper = <MonthStepper months={months} value={activeMonth} onChange={setMonth} />

  if (wide) {
    return (
      <>
        <div className="pc-tools app-month-line">{stepper}</div>
        <div className="pc-summary">
          <div>
            <p className="screen-label">들어온 돈</p>
            <p className="screen-figure">{data ? won(income) : wait}</p>
            <div className="screen-summary-foot">{data ? `대관료 ${won(data.income.rinkFee)}` : wait}</div>
          </div>
          <Separator.Root orientation="vertical" />
          <div>
            <p className="screen-label">나간 돈</p>
            <p className="screen-figure">{data ? won(expense) : wait}</p>
            <div className="screen-summary-foot">{data ? `대관 사용료 ${won(data.expense.rinkCost)}` : wait}</div>
          </div>
          <Separator.Root orientation="vertical" />
          <div>
            <p className="screen-label">끝 잔액</p>
            <p className="screen-figure">{money(data?.closing)}</p>
            <div className="screen-summary-foot">{data ? `첫 잔액 ${data.opening === null ? '알 수 없어요' : won(data.opening)}` : wait}</div>
          </div>
        </div>
        {alerts && <div className="pc-section">{alerts}</div>}
        {failed && <div className="app-gap">{failed}</div>}
        <div className="pc-section">
          {groups.map((group) => (
            <section key={group.title} className="pc-settings-section">
              <h2>{group.title}</h2>
              <div>{receipt(group)}</div>
            </section>
          ))}
        </div>
      </>
    )
  }

  return (
    <>
      <div className="app-search app-filter">{stepper}</div>
      <section className="screen-section">
        <p className="screen-label">{monthLabel(activeMonth)} 끝 잔액</p>
        <p className="screen-figure">{money(data?.closing)}</p>
        <div className="screen-summary-foot">
          {data ? `들어온 돈 ${won(income)} · 나간 돈 ${won(expense)}` : wait}
        </div>
        {alerts}
        {failed}
      </section>
      {groups.map((group) => (
        <Fragment key={group.title}>
          <div className="screen-band" />
          <div className="screen-section-head">
            <h2>{group.title}</h2>
          </div>
          <section className="screen-section">{receipt(group)}</section>
        </Fragment>
      ))}
    </>
  )
}
