import { Button, Field, Input, Skeleton, Toggle, ToggleGroup } from '@es-kimo/design-system'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Fragment, useEffect, useState } from 'react'
import { useClubContext } from '../../../components/ClubGate'
import { ConfirmDialog, EdgeSheet, FootButton } from '../../../components/Sheets'
import { useToast } from '../../../components/Toasts'
import { api, errorMessage, serverNow } from '../../../lib/api'
import { copyText } from '../../../lib/clipboard'
import { dottedDate, isDate, shortDateLabel, todayInKst } from '../../../lib/dates'
import { entryMeta, personalNotice } from '../../../lib/ledgerText'
import {
  adjustmentAmount,
  memberStateLabel,
  parseWon,
  signedWon,
  txCategoryLabel,
  won,
  type AdjustDirection,
} from '../../../lib/money'
import { keys, useMoneyRefresh, useStatement } from '../../../lib/queries'
import { useSession } from '../../../lib/session'
import type { LedgerEntry, LedgerStatement, TxCategory } from '../../../lib/types'
import { useWide } from '../../../lib/viewport'

type Mode = 'view' | 'pay' | 'adjust'

interface StatementSheetProps {
  /** 열 계정의 사람. 대신 내는 사람이 있으면 서버가 그 사람의 계정을 준다. */
  personId: number | null
  onClose: () => void
}

/**
 * 한 계정의 장부. 잔액, 안 낸 항목, 오래된 것부터 쓴 내역을 보여 주고,
 * 그 자리에서 입금을 확인하거나(임원) 조정한다(총무).
 */
export function StatementSheet({ personId, onClose }: StatementSheetProps) {
  const club = useClubContext()
  const toast = useToast()
  const wide = useWide()
  const queryClient = useQueryClient()
  const refresh = useMoneyRefresh()
  const treasurer = useSession().adminRole === 'TREASURER'
  const statement = useStatement(personId)
  // 닫히는 동안에도 글이 남아 있게 마지막으로 본 장부를 기억한다.
  const [shown, setShown] = useState<LedgerStatement | null>(null)
  if (statement.data && statement.data !== shown) setShown(statement.data)
  const [mode, setMode] = useState<Mode>('view')
  const [removing, setRemoving] = useState<LedgerEntry | null>(null)

  // 입금 확인 폼
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState('')
  const [payCategory, setPayCategory] = useState<TxCategory>('RINK_FEE')
  // 조정 폼
  const [direction, setDirection] = useState<AdjustDirection>('credit')
  const [adjustAmount, setAdjustAmount] = useState('')
  const [reason, setReason] = useState('')

  useEffect(() => {
    // 다른 계정을 열면 보던 것과 적던 것을 버린다.
    setMode('view')
    setRemoving(null)
    if (personId !== null) setShown(null)
  }, [personId])

  const data = personId !== null && statement.data ? statement.data : shown
  const account = data?.account
  const today = todayInKst(serverNow())
  const apply = (next: LedgerStatement) => {
    if (personId !== null) queryClient.setQueryData(keys.statement(personId), next)
    refresh()
  }

  const pay = useMutation({
    mutationFn: (input: { amount: number; date: string; category: TxCategory }) =>
      api.addManualPayment({ personId: (account as NonNullable<typeof account>).personId, ...input }),
    onSuccess: (_, input) => {
      refresh()
      setMode('view')
      toast(`${won(input.amount)} 입금을 확인했어요.`)
    },
  })
  const adjust = useMutation({
    mutationFn: (input: { amount: number; reason: string }) =>
      api.addAdjustment((account as NonNullable<typeof account>).personId, input),
    onSuccess: (next) => {
      apply(next)
      setMode('view')
      toast('조정을 넣었어요.')
    },
  })
  const remove = useMutation({
    mutationFn: async (entry: LedgerEntry) => {
      if (entry.kind === 'ADJUSTMENT') return api.deleteAdjustment(entry.refId)
      await api.deleteBankTx(entry.refId)
      return null
    },
    onSuccess: (next, entry) => {
      if (next) apply(next)
      else refresh()
      toast(entry.kind === 'ADJUSTMENT' ? '조정을 지웠어요.' : '입금 확인을 지웠어요.')
    },
    onError: (error) => toast(errorMessage(error)),
  })

  const startPay = () => {
    if (!account) return
    const owed = account.due > 0 ? account.due : Math.max(0, -account.balance)
    setPayAmount(owed > 0 ? String(owed) : '')
    setPayDate(today)
    setPayCategory('RINK_FEE')
    pay.reset()
    setMode('pay')
  }
  const startAdjust = () => {
    setDirection('credit')
    setAdjustAmount('')
    setReason('')
    adjust.reset()
    setMode('adjust')
  }
  const copyNotice = async () => {
    if (!data || !account) return
    const text = personalNotice({ name: account.name, unpaid: data.unpaid, account: club.account })
    toast((await copyText(text)) ? `${account.name} 님께 보낼 안내 문구를 복사했어요.` : '복사하지 못했어요.')
  }

  const open = personId !== null
  const close = (next: boolean) => !next && onClose()
  const back = (
    <FootButton variant="soft" tone="neutral" onClick={() => setMode('view')}>
      돌아가기
    </FootButton>
  )
  const fields = wide ? 'pc-sheet-form' : 'app-stack app-gap'

  if (mode === 'pay' && account) {
    const amount = parseWon(payAmount)
    const why = amount === null || amount === 0 ? '금액을 적어 주세요' : !isDate(payDate) ? '날짜를 골라 주세요' : null
    return (
      <EdgeSheet
        open={open}
        onOpenChange={close}
        title="입금 확인"
        description={`${account.name} 님이 보낸 돈을 통장에서 확인했을 때 눌러 주세요. 나중에 거래내역을 올리면 같은 입금과 짝지어져요.`}
        footer={
          <>
            {back}
            <FootButton
              disabled={why !== null}
              focusableWhenDisabled
              loading={pay.isPending}
              onClick={() => amount && pay.mutate({ amount, date: payDate, category: payCategory })}
            >
              {why ?? `${won(amount as number)} 입금 확인`}
            </FootButton>
          </>
        }
      >
        <div className={fields}>
          <Field.Root>
            <Field.Label>금액</Field.Label>
            <Input.Root
              inputMode="numeric"
              autoComplete="off"
              value={payAmount}
              onValueChange={(value) => setPayAmount(value)}
            />
            <Field.Description>
              {account.due > 0 ? `지금 안 낸 돈은 ${won(account.due)}이에요.` : '안 낸 돈이 없어서, 넣으면 미리 낸 돈이 돼요.'}
            </Field.Description>
          </Field.Root>
          <Field.Root>
            <Field.Label>들어온 날</Field.Label>
            <Input.Root type="date" max={today} value={payDate} onValueChange={(value) => setPayDate(value)} />
          </Field.Root>
          <Field.Root>
            <Field.Label>무슨 돈인가요?</Field.Label>
            <ToggleGroup.Root
              aria-label="무슨 돈인가요?"
              value={[payCategory]}
              onValueChange={(value) => value.length > 0 && setPayCategory(value[value.length - 1] as TxCategory)}
            >
              <Toggle.Root value="RINK_FEE">{txCategoryLabel('RINK_FEE')}</Toggle.Root>
              <Toggle.Root value="ANNUAL_FEE">{txCategoryLabel('ANNUAL_FEE')}</Toggle.Root>
            </ToggleGroup.Root>
          </Field.Root>
          {pay.error && (
            <p className="app-note" role="alert">
              {errorMessage(pay.error)}
            </p>
          )}
        </div>
      </EdgeSheet>
    )
  }

  if (mode === 'adjust' && account) {
    const amount = parseWon(adjustAmount)
    const why = amount === null || amount === 0 ? '금액을 적어 주세요' : !reason.trim() ? '사유를 적어 주세요' : null
    return (
      <EdgeSheet
        open={open}
        onOpenChange={close}
        title="조정"
        description={`통장과 상관없이 ${account.name} 님의 장부를 맞출 때 써요. 사유가 내역에 남아요.`}
        footer={
          <>
            {back}
            <FootButton
              disabled={why !== null}
              focusableWhenDisabled
              loading={adjust.isPending}
              onClick={() =>
                amount && adjust.mutate({ amount: adjustmentAmount(direction, amount), reason: reason.trim() })
              }
            >
              {why ?? (direction === 'credit' ? `${won(amount as number)} 낸 것으로 하기` : `${won(amount as number)} 더 받기`)}
            </FootButton>
          </>
        }
      >
        <div className={fields}>
          <Field.Root>
            <Field.Label>어느 쪽으로 맞출까요?</Field.Label>
            <ToggleGroup.Root
              aria-label="어느 쪽으로 맞출까요?"
              value={[direction]}
              onValueChange={(value) => value.length > 0 && setDirection(value[value.length - 1] as AdjustDirection)}
            >
              <Toggle.Root value="credit">낸 것으로 하기</Toggle.Root>
              <Toggle.Root value="charge">더 받기</Toggle.Root>
            </ToggleGroup.Root>
            <Field.Description>
              {direction === 'credit' ? '현금으로 받았거나 깎아 줄 때예요.' : '빠진 요금을 더 받아야 할 때예요.'}
            </Field.Description>
          </Field.Root>
          <Field.Root>
            <Field.Label>금액</Field.Label>
            <Input.Root
              inputMode="numeric"
              autoComplete="off"
              value={adjustAmount}
              onValueChange={(value) => setAdjustAmount(value)}
            />
          </Field.Root>
          <Field.Root>
            <Field.Label>사유</Field.Label>
            <Input.Root value={reason} onValueChange={(value) => setReason(value)} maxLength={100} autoComplete="off" />
          </Field.Root>
          {adjust.error && (
            <p className="app-note" role="alert">
              {errorMessage(adjust.error)}
            </p>
          )}
        </div>
      </EdgeSheet>
    )
  }

  const wait = <Skeleton.Root variant="text" />
  const member = account ? memberStateLabel(account.memberState) : null
  const description = account
    ? [
        account.note,
        member && account.memberUntil ? `${member} · ${dottedDate(account.memberUntil)}까지` : member,
        account.dependents.length > 0 ? `${account.dependents.map((person) => person.name).join(', ')} 님 몫 포함` : null,
      ]
        .filter(Boolean)
        .join(' · ') || undefined
    : undefined
  /** 지울 수 있는 줄. 조정은 총무가, 입금 확인은 임원이 지운다(파일에서 온 입금은 서버가 막는다). */
  const removable = (entry: LedgerEntry) => entry.removable && (entry.kind === 'PAYMENT' || treasurer)

  return (
    <>
      <EdgeSheet
        open={open}
        onOpenChange={close}
        title={account?.name ?? '장부'}
        description={description}
        footer={
          <>
            <FootButton
              variant="soft"
              tone="neutral"
              disabled={!account || account.due === 0}
              focusableWhenDisabled
              onClick={() => void copyNotice()}
            >
              안내 문구 복사
            </FootButton>
            <FootButton disabled={!account} onClick={startPay}>
              입금 확인
            </FootButton>
          </>
        }
      >
        {statement.error && !data ? (
          <p className="app-note app-gap" role="alert">
            {errorMessage(statement.error)}
          </p>
        ) : (
          <>
            <div className="app-gap app-sheet-figure">
              <p className="screen-label">
                {account ? (account.balance < 0 ? '덜 낸 돈' : account.balance > 0 ? '미리 낸 돈' : '잔액') : wait}
              </p>
              <p className="screen-figure">{account ? won(Math.abs(account.balance)) : wait}</p>
              <div className="screen-summary-foot">
                {account
                  ? `매겨진 돈 ${won(account.charged)} · 들어온 돈 ${won(account.paid)}${account.adjusted !== 0 ? ` · 조정 ${signedWon(account.adjusted)}` : ''}`
                  : wait}
              </div>
            </div>

            {data && data.unpaid.length > 0 && (
              <section className="pc-sheet-section app-sheet-section">
                <h3 className="app-sheet-title">안 낸 항목</h3>
                <dl className="screen-receipt">
                  {data.unpaid.map((item, index) => (
                    <Fragment key={`${item.date}-${index}`}>
                      <dt>
                        {/\d+월/.test(item.label) ? item.label : `${shortDateLabel(item.date)} ${item.label}`}
                        {item.personName !== account?.name && ` (${item.personName})`}
                      </dt>
                      <dd>{won(item.amount)}</dd>
                    </Fragment>
                  ))}
                  <dt data-total>오늘 전까지 안 낸 돈</dt>
                  <dd data-total data-strong>
                    {won(account?.due ?? 0)}
                  </dd>
                </dl>
              </section>
            )}

            <section className="pc-sheet-section app-sheet-section">
              <div className="app-sheet-head">
                <h3 className="app-sheet-title">내역</h3>
                {treasurer && (
                  <Button.Root variant="soft" tone="neutral" size="sm" disabled={!account} onClick={startAdjust}>
                    조정
                  </Button.Root>
                )}
              </div>
              <div className="app-sheet-list">
                {data?.entries.length === 0 && <p className="app-note">아직 요금도 입금도 없어요.</p>}
                {data?.entries.map((entry) => {
                  const body = (
                    <>
                      <div className="screen-row-main">
                        <div className="screen-row-label">{entry.label}</div>
                        <div className="screen-row-meta">{entryMeta(entry, account?.name ?? '')}</div>
                      </div>
                      <div className="screen-amount">{signedWon(entry.amount)}</div>
                    </>
                  )
                  const key = `${entry.kind}-${entry.refId}`
                  return removable(entry) ? (
                    <button
                      key={key}
                      type="button"
                      className="screen-row pc-row-button"
                      aria-label={`${entry.label} ${signedWon(entry.amount)} 지우기`}
                      onClick={() => setRemoving(entry)}
                    >
                      {body}
                    </button>
                  ) : (
                    <div key={key} className="screen-row">
                      {body}
                    </div>
                  )
                })}
              </div>
              {data && data.entries.some(removable) && (
                <p className="app-note app-gap">
                  {treasurer ? '입금과 조정은 줄을 누르면 지울 수 있어요.' : '잘못 누른 입금 확인은 줄을 누르면 지울 수 있어요.'}
                </p>
              )}
            </section>
          </>
        )}
      </EdgeSheet>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(next) => !next && setRemoving(null)}
        title={removing?.kind === 'ADJUSTMENT' ? '이 조정을 지울까요?' : '이 입금 확인을 지울까요?'}
        confirmLabel="지우기"
        onConfirm={() => removing && remove.mutate(removing)}
      >
        {removing &&
          (removing.kind === 'ADJUSTMENT'
            ? `${signedWon(removing.amount)}${removing.detail ? ` · ${removing.detail}` : ''}`
            : `${shortDateLabel(removing.date)} ${signedWon(removing.amount)} · 손으로 넣은 입금 확인만 지울 수 있어요. 거래내역 파일에서 온 입금은 통장에서 고쳐 주세요.`)}
      </ConfirmDialog>
    </>
  )
}
