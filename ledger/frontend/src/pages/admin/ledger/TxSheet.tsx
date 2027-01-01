import { Switch, Toggle, ToggleGroup } from '@es-kimo/design-system'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { PersonPicker } from '../../../components/PersonPicker'
import { ConfirmDialog, EdgeSheet, FootButton } from '../../../components/Sheets'
import { useToast } from '../../../components/Toasts'
import { api, errorMessage } from '../../../lib/api'
import { stampLabel } from '../../../lib/dates'
import {
  allowsPerson,
  defaultTxCategory,
  needsPerson,
  signedWon,
  txCategoryLabel,
  txCategoryOptions,
  txTargetLabel,
  won,
} from '../../../lib/money'
import { useMoneyRefresh } from '../../../lib/queries'
import type { BankTx, Person, TxCategory } from '../../../lib/types'

interface TxSheetProps {
  tx: BankTx | null
  onClose: () => void
}

/**
 * 통장 거래 하나를 누구의 무슨 돈으로 볼지 정한다.
 * 분류를 먼저 고르고, 사람이 내는 돈이면 누구인지 고른다. 처리한 거래도 같은 자리에서 다시 고친다.
 */
export function TxSheet({ tx, onClose }: TxSheetProps) {
  const toast = useToast()
  const refresh = useMoneyRefresh()
  // 닫히는 동안에도 글이 남아 있게 마지막으로 연 거래를 기억한다.
  const [shown, setShown] = useState<BankTx | null>(null)
  const [category, setCategory] = useState<TxCategory>('RINK_FEE')
  const [person, setPerson] = useState<Person | null>(null)
  const [remember, setRemember] = useState(false)
  const [removing, setRemoving] = useState(false)

  useEffect(() => {
    if (!tx) return
    setShown(tx)
    setCategory(tx.category ?? defaultTxCategory(tx.amount))
    setPerson(tx.personId !== null && tx.personName !== null ? { id: tx.personId, name: tx.personName, note: null } : null)
    setRemember(false)
  }, [tx])

  const decide = useMutation({
    mutationFn: () =>
      api.decideBankTx((shown as BankTx).id, {
        personId: allowsPerson(category) ? (person?.id ?? null) : null,
        category,
        remember,
      }),
    onSuccess: (saved) => {
      refresh()
      onClose()
      toast(`${txTargetLabel(saved) ?? txCategoryLabel(category)}로 정했어요.`)
    },
    onError: (error) => toast(errorMessage(error)),
  })
  const remove = useMutation({
    mutationFn: () => api.deleteBankTx((shown as BankTx).id),
    onSuccess: () => {
      refresh()
      onClose()
      toast('입금 확인을 지웠어요.')
    },
    onError: (error) => toast(errorMessage(error)),
  })

  const askPerson = allowsPerson(category)
  const chosen = askPerson ? person : null
  const unchanged =
    shown?.status === 'DONE' && shown.category === category && (shown.personId ?? null) === (chosen?.id ?? null) && !remember
  const why = needsPerson(category) && chosen === null ? '누구 돈인지 골라 주세요' : unchanged ? '바꾼 것이 없어요' : null
  const target = txTargetLabel({ category, personName: chosen?.name ?? null })
  const options = shown ? txCategoryOptions(shown.amount, shown.category) : []
  const manual = shown?.source === 'MANUAL'

  return (
    <>
      <EdgeSheet
        open={tx !== null}
        onOpenChange={(open) => !open && onClose()}
        title={shown?.summary ?? ''}
        description={
          shown
            ? [
                stampLabel(shown.at),
                shown.status === 'PENDING'
                  ? '아직 누구 돈인지 몰라요'
                  : shown.auto
                    ? '서비스가 스스로 맞췄어요'
                    : manual
                      ? '손으로 넣은 입금 확인이에요'
                      : '총무가 정했어요',
              ].join(' · ')
            : undefined
        }
        footer={
          <>
            {manual && (
              <FootButton variant="soft" tone="danger" loading={remove.isPending} onClick={() => setRemoving(true)}>
                지우기
              </FootButton>
            )}
            <FootButton
              disabled={why !== null}
              focusableWhenDisabled
              loading={decide.isPending}
              onClick={() => decide.mutate()}
            >
              {why ?? `${target}로 정하기`}
            </FootButton>
          </>
        }
      >
        {shown && (
          <>
            <dl className="screen-receipt app-gap">
              <dt>금액</dt>
              <dd data-strong>{signedWon(shown.amount)}</dd>
              {shown.bank && (
                <>
                  <dt>은행</dt>
                  <dd>{shown.bank}</dd>
                </>
              )}
              {shown.memo && (
                <>
                  <dt>메모</dt>
                  <dd>{shown.memo}</dd>
                </>
              )}
              {shown.balanceAfter !== null && (
                <>
                  <dt>거래 뒤 잔액</dt>
                  <dd>{won(shown.balanceAfter)}</dd>
                </>
              )}
            </dl>

            <section className="pc-sheet-section app-sheet-section">
              <h3 className="app-sheet-title" id="tx-category">
                무슨 돈인가요?
              </h3>
              <ToggleGroup.Root
                aria-labelledby="tx-category"
                value={[category]}
                onValueChange={(value) => value.length > 0 && setCategory(value[value.length - 1] as TxCategory)}
              >
                {options.map((option) => (
                  <Toggle.Root key={option} value={option}>
                    {txCategoryLabel(option)}
                  </Toggle.Root>
                ))}
              </ToggleGroup.Root>
            </section>

            {askPerson && (
              <section className="pc-sheet-section app-sheet-section">
                <h3 className="app-sheet-title">
                  {category === 'REFUND' ? '누구에게 돌려줬나요?' : '누구 돈인가요?'}
                </h3>
                {category === 'REFUND' && <p className="app-note">고르지 않아도 돼요. 고르면 그 사람의 장부에서 빠져요.</p>}
                <div className="app-gap">
                  <PersonPicker
                    key={shown.id}
                    label="사람 찾기"
                    placeholder="이름으로 찾기"
                    suggested={
                      chosen && !shown.candidates.some((candidate) => candidate.id === chosen.id)
                        ? [chosen, ...shown.candidates]
                        : shown.candidates
                    }
                    selectedId={chosen?.id ?? null}
                    hint="적요와 이름이 비슷한 사람이 없어요. 이름으로 찾아 주세요."
                    onPick={(next) => setPerson(chosen?.id === next.id && !needsPerson(category) ? null : next)}
                  />
                </div>
              </section>
            )}

            <div className="screen-row app-gap" data-setting>
              <div className="screen-row-main">
                <div className="screen-row-label" id="tx-remember">
                  다음에도 이렇게
                </div>
                <div className="screen-row-meta">적요가 "{shown.summary}"인 거래가 또 오면 묻지 않고 이렇게 처리해요.</div>
              </div>
              <Switch.Root aria-labelledby="tx-remember" checked={remember} onCheckedChange={setRemember}>
                <Switch.Thumb />
              </Switch.Root>
            </div>
          </>
        )}
      </EdgeSheet>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="이 입금 확인을 지울까요?"
        confirmLabel="지우기"
        onConfirm={() => remove.mutate()}
      >
        {shown && `${shown.personName ? `${shown.personName} 님 ` : ''}${signedWon(shown.amount)} · 장부에서도 빠져요.`}
      </ConfirmDialog>
    </>
  )
}
