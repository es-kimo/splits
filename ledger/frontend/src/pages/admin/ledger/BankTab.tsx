import { Badge, Button, FileUpload, Skeleton, Table, Toggle, ToggleGroup, Toolbar } from '@es-kimo/design-system'
import { UploadIcon } from '@es-kimo/design-system/icons'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { MonthStepper } from '../../../components/MonthStepper'
import { EdgeSheet, FootButton } from '../../../components/Sheets'
import { useToast } from '../../../components/Toasts'
import { TreasurerOnly } from '../../../components/TreasurerOnly'
import { api, errorMessage, serverNow } from '../../../lib/api'
import { monthKey, shortDateLabel, stampLabel, todayInKst } from '../../../lib/dates'
import { signedWon, txTargetLabel, won } from '../../../lib/money'
import { useBankSummary, useBankTx, useMoneyRefresh } from '../../../lib/queries'
import { useSession } from '../../../lib/session'
import type { BankImportResult, BankTx } from '../../../lib/types'
import { useWide } from '../../../lib/viewport'
import { TxSheet } from './TxSheet'

const MAX_FILE_BYTES = 2 * 1024 * 1024

/** 토스뱅크 거래내역(xlsx)을 올린다. 올린 뒤에는 몇 건이 들어왔고 몇 건을 봐야 하는지 알려 준다. */
export function BankUpload({ size }: { size: 'sm' | 'lg' }) {
  const toast = useToast()
  const refresh = useMoneyRefresh()
  const [result, setResult] = useState<BankImportResult | null>(null)
  // 닫히는 동안에도 숫자가 남아 있게 마지막 결과를 기억한다.
  const [shown, setShown] = useState<BankImportResult | null>(null)
  if (result !== null && result !== shown) setShown(result)
  const upload = useMutation({
    mutationFn: api.importBank,
    onSuccess: (next) => {
      refresh()
      setResult(next)
    },
    onError: (error) => toast(errorMessage(error)),
  })

  return (
    <>
      <FileUpload.Root
        accept=".xlsx"
        maxSize={MAX_FILE_BYTES}
        disabled={upload.isPending}
        onFilesAccepted={(files) => upload.mutate(files[0])}
        onFilesRejected={(rejections) =>
          toast(
            rejections[0]?.reason === 'size'
              ? '파일이 2MB보다 커요. 기간을 나눠서 받아 주세요.'
              : '토스뱅크에서 받은 엑셀(xlsx) 파일을 골라 주세요.',
          )
        }
      >
        <FileUpload.Trigger render={<Button.Root variant={size === 'sm' ? 'solid' : 'soft'} size={size} loading={upload.isPending} />}>
          <UploadIcon />
          거래내역 올리기
        </FileUpload.Trigger>
      </FileUpload.Root>
      <EdgeSheet
        open={result !== null}
        onOpenChange={(open) => !open && setResult(null)}
        title="거래내역을 올렸어요"
        description={
          shown?.from && shown.to ? `${shortDateLabel(shown.from)}부터 ${shortDateLabel(shown.to)}까지의 거래예요.` : undefined
        }
        footer={<FootButton onClick={() => setResult(null)}>{shown && shown.pending > 0 ? '봐야 할 거래 보기' : '확인'}</FootButton>}
      >
        {shown && (
          <>
            <dl className="screen-receipt app-gap">
              <dt>파일의 거래</dt>
              <dd>{shown.rows}건</dd>
              <dt>이미 들어 있던 것</dt>
              <dd>{shown.duplicates}건</dd>
              <dt>새로 들어온 것</dt>
              <dd>{shown.added}건</dd>
              <dt>스스로 맞춘 것</dt>
              <dd>{shown.matched}건</dd>
              {shown.replacedManual > 0 && (
                <>
                  <dt>손으로 넣은 입금 확인과 짝지은 것</dt>
                  <dd>{shown.replacedManual}건</dd>
                </>
              )}
              <dt data-total>봐야 할 것</dt>
              <dd data-total data-strong>
                {shown.pending}건
              </dd>
            </dl>
            {shown.chainBreaks > 0 && (
              <p className="app-note app-gap" role="alert">
                통장 잔액이 이어지지 않는 곳이 {shown.chainBreaks}군데 있어요. 그 사이의 거래가 빠졌을 수 있으니, 빠진 기간의
                거래내역도 올려 주세요. 정산에서 어디인지 볼 수 있어요.
              </p>
            )}
          </>
        )}
      </EdgeSheet>
    </>
  )
}

type View = 'pending' | 'all'

/** 통장. 서비스가 스스로 맞추지 못한 거래를 먼저 보여 주고, 달마다 모든 거래를 다시 볼 수 있다. */
export function BankTab() {
  const wide = useWide()
  const treasurer = useSession().adminRole === 'TREASURER'
  const [view, setView] = useState<View>('pending')
  const [month, setMonth] = useState<string | null>(null)
  const [picked, setPicked] = useState<BankTx | null>(null)
  // 고를 수 있는 달은 정산이 알려 준다.
  const summary = useBankSummary(null, treasurer)
  const months = summary.data?.months ?? []
  const activeMonth = month ?? months[0] ?? monthKey(todayInKst(serverNow()))
  const pending = useBankTx('pending', null, treasurer)
  const all = useBankTx('all', activeMonth, treasurer && view === 'all')
  const list = view === 'pending' ? pending : all

  if (!treasurer) {
    return (
      <TreasurerOnly>
        통장 거래를 누구 돈으로 볼지는 통장을 맞추는 총무만 정해요. 입금 확인은 미납에서 임원도 할 수 있어요.
      </TreasurerOnly>
    )
  }

  const rows = list.data ?? []
  const wait = <Skeleton.Root variant="text" />
  const pendingCount = pending.data?.length
  const pick = (value: string[]) => value.length > 0 && setView(value[value.length - 1] as View)
  const empty =
    view === 'pending'
      ? '봐야 할 거래가 없어요. 올린 거래는 모두 맞췄어요.'
      : '이 달에는 거래가 없어요. 거래내역을 올리면 여기에 쌓여요.'
  const failed =
    list.error !== null && !list.data ? (
      <p className="app-note" role="alert">
        {errorMessage(list.error)}
      </p>
    ) : null
  const state = (tx: BankTx) =>
    tx.status === 'PENDING' ? (
      <Badge.Root size="sm" tone="accent">
        봐야 해요
      </Badge.Root>
    ) : tx.source === 'MANUAL' ? (
      <Badge.Root size="sm">손으로 넣음</Badge.Root>
    ) : null
  const sheet = <TxSheet tx={picked} onClose={() => setPicked(null)} />
  const stepper = view === 'all' && <MonthStepper months={months} value={activeMonth} onChange={setMonth} />

  if (wide) {
    return (
      <>
        <Toolbar.Root aria-label="거래 도구" className="pc-tools">
          <ToggleGroup.Root size="sm" aria-label="보기" value={[view]} onValueChange={pick}>
            <Toolbar.Button render={<Toggle.Root value="pending" />}>
              봐야 할 거래{pendingCount !== undefined && ` ${pendingCount}`}
            </Toolbar.Button>
            <Toolbar.Button render={<Toggle.Root value="all" />}>전체</Toolbar.Button>
          </ToggleGroup.Root>
          {stepper}
          {list.data && <span className="pc-history-count">{rows.length}건</span>}
        </Toolbar.Root>
        <Table.Root aria-label={view === 'pending' ? '봐야 할 거래' : '전체 거래'}>
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeader>적요</Table.ColumnHeader>
              <Table.ColumnHeader>때</Table.ColumnHeader>
              <Table.ColumnHeader>처리</Table.ColumnHeader>
              <Table.ColumnHeader>메모</Table.ColumnHeader>
              <Table.ColumnHeader align="end">금액</Table.ColumnHeader>
              <Table.ColumnHeader align="end">거래 뒤 잔액</Table.ColumnHeader>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((tx) => (
              <Table.Row key={tx.id}>
                <Table.RowHeader>
                  <Table.RowTrigger onClick={() => setPicked(tx)}>{tx.summary}</Table.RowTrigger>
                </Table.RowHeader>
                <Table.Cell>{stampLabel(tx.at)}</Table.Cell>
                <Table.Cell>
                  <span className="app-name-cell">
                    {txTargetLabel(tx)}
                    {state(tx)}
                  </span>
                </Table.Cell>
                <Table.Cell>{tx.memo}</Table.Cell>
                <Table.Cell numeric>{signedWon(tx.amount)}</Table.Cell>
                <Table.Cell numeric>{tx.balanceAfter === null ? '' : won(tx.balanceAfter)}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
        {list.data && rows.length === 0 && <p className="app-note app-gap">{empty}</p>}
        {failed && <div className="app-gap">{failed}</div>}
        {sheet}
      </>
    )
  }

  return (
    <>
      <section className="screen-section">
        <p className="screen-label">봐야 할 거래</p>
        <p className="screen-figure">{pendingCount !== undefined ? `${pendingCount}건` : wait}</p>
        <div className="screen-summary-foot">이름이 같은 입금은 올릴 때 스스로 맞춰요.</div>
        <div className="screen-actions app-gap">
          <BankUpload size="lg" />
        </div>
      </section>
      <div className="screen-band" />
      <div className="screen-section-head">
        <h2>{view === 'pending' ? '봐야 할 거래' : '전체 거래'}</h2>
        {list.data && <span>{rows.length}건</span>}
      </div>
      <div className="app-search app-filter">
        <ToggleGroup.Root aria-label="보기" value={[view]} onValueChange={pick}>
          <Toggle.Root value="pending">봐야 할 거래</Toggle.Root>
          <Toggle.Root value="all">전체</Toggle.Root>
        </ToggleGroup.Root>
        {stepper}
      </div>
      <div className="screen-list">
        {failed && <div className="screen-row">{failed}</div>}
        {list.data && rows.length === 0 && (
          <div className="screen-row">
            <div className="screen-row-main">
              <div className="screen-row-meta">{empty}</div>
            </div>
          </div>
        )}
        {rows.map((tx) => (
          <button key={tx.id} type="button" className="screen-row pc-row-button" onClick={() => setPicked(tx)}>
            <div className="screen-row-main">
              <div className="screen-row-title">
                {tx.summary}
                {state(tx)}
              </div>
              <div className="screen-row-meta">
                {[stampLabel(tx.at), txTargetLabel(tx), tx.memo].filter(Boolean).join(' · ')}
              </div>
            </div>
            <div className="screen-amount">{signedWon(tx.amount)}</div>
          </button>
        ))}
      </div>
      {sheet}
    </>
  )
}
