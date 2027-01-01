import { Field, Input, Separator } from '@es-kimo/design-system'
import { ChevronRightIcon, PlusIcon } from '@es-kimo/design-system/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PersonPicker } from '../../components/PersonPicker'
import { ConfirmDialog, EdgeSheet, FootButton } from '../../components/Sheets'
import { useToast } from '../../components/Toasts'
import { api, errorMessage, serverNow } from '../../lib/api'
import { addDays, isDate, periodLabel, todayInKst, yearEnd } from '../../lib/dates'
import { exceptionPhase, membershipPhase, parseWon, won } from '../../lib/money'
import { keys, useMoneyRefresh, usePersonMoney } from '../../lib/queries'
import { useSession } from '../../lib/session'
import type { FeeException, Membership, PersonMoney } from '../../lib/types'
import { useWide } from '../../lib/viewport'

/** 사람 시트에서 여는 요금 설정 하나. null이면 새로 넣는다. */
export type MoneyMode =
  | { kind: 'membership'; membership: Membership | null }
  | { kind: 'exception'; exception: FeeException | null }
  | { kind: 'payer' }

interface MoneySectionProps {
  personId: number
  onOpen: (mode: MoneyMode) => void
}

/**
 * 사람 시트의 요금 구획: 정회원 기간, 예외 요금, 대신 내는 사람, 기억한 적요.
 * 임원은 읽기만 하고, 바꾸는 것은 총무만 한다.
 */
export function MoneySection({ personId, onOpen }: MoneySectionProps) {
  const treasurer = useSession().adminRole === 'TREASURER'
  const money = usePersonMoney(personId)
  const data = money.data
  const today = todayInKst(serverNow())

  /** 총무에게는 누르는 줄, 임원에게는 읽는 줄. */
  const row = (key: string | number, label: ReactNode, meta: ReactNode, mode: MoneyMode | null) =>
    treasurer && mode ? (
      <button key={key} type="button" className="screen-row pc-row-button" data-setting onClick={() => onOpen(mode)}>
        <div className="screen-row-main">
          <div className="screen-row-label">{label}</div>
          <div className="screen-row-meta">{meta}</div>
        </div>
        <ChevronRightIcon className="screen-chevron" />
      </button>
    ) : (
      <div key={key} className="screen-row" data-setting>
        <div className="screen-row-main">
          <div className="screen-row-label">{label}</div>
          <div className="screen-row-meta">{meta}</div>
        </div>
      </div>
    )
  const add = (label: string, mode: MoneyMode) =>
    treasurer && (
      <button type="button" className="screen-row pc-row-button app-add-row" data-setting onClick={() => onOpen(mode)}>
        <PlusIcon />
        {label}
      </button>
    )
  const note = (text: string) => (
    <div className="screen-row" data-setting>
      <div className="screen-row-main">
        <div className="screen-row-meta">{text}</div>
      </div>
    </div>
  )

  return (
    <div className="app-money" aria-busy={money.isPending}>
      <section>
        <h3 className="app-sheet-title">정회원</h3>
        <div className="app-sheet-list">
          {money.error !== null && !data && note(errorMessage(money.error))}
          {data?.memberships.length === 0 && note('정회원 기간이 없어요. 비회원가로 매겨요.')}
          {data?.memberships.map((membership) =>
            row(
              membership.id,
              periodLabel(membership.startsOn, membership.endsOn),
              `연회비 ${won(membership.fee)} · ${membershipPhase(membership, today)}`,
              { kind: 'membership', membership },
            ),
          )}
          {data && add(data.memberships.length > 0 ? '한 해 더 갱신' : '정회원으로 등록', { kind: 'membership', membership: null })}
        </div>
      </section>

      <section>
        <h3 className="app-sheet-title">예외 요금</h3>
        <div className="app-sheet-list">
          {data?.exceptions.length === 0 && note('없어요. 정해 두면 이 사람 몫은 회원이든 아니든 그 금액이에요.')}
          {data?.exceptions.map((exception) =>
            row(
              exception.id,
              `${won(exception.amount)} · ${exception.reason}`,
              `${periodLabel(exception.startsOn, exception.endsOn)} · ${exceptionPhase(exception, today)}`,
              { kind: 'exception', exception },
            ),
          )}
          {data && add('예외 요금 넣기', { kind: 'exception', exception: null })}
        </div>
      </section>

      <section>
        <h3 className="app-sheet-title">같이 내기</h3>
        <div className="app-sheet-list">
          {data &&
            row(
              'payer',
              '대신 내는 사람',
              data.payer ? `${data.payer.name} 님 장부에 합쳐서 받아요.` : '없어요. 자기 이름으로 내요.',
              { kind: 'payer' },
            )}
          {data &&
            data.dependents.length > 0 &&
            row('dependents', '대신 내 주는 사람', `${data.dependents.map((person) => person.name).join(', ')} 님`, null)}
        </div>
      </section>

      {data && data.aliases.length > 0 && (
        <section>
          <h3 className="app-sheet-title">기억한 적요</h3>
          <div className="app-sheet-list">{note(`${data.aliases.join(', ')} · 통장에 이렇게 찍히면 이 사람 돈으로 봐요.`)}</div>
        </section>
      )}

      {!treasurer && <p className="app-note">요금 설정은 총무 PIN으로 들어와야 바꿀 수 있어요.</p>}
      <div className="screen-links">
        <Link className="screen-link" to={`/admin/ledger?person=${personId}`}>
          장부 보기
        </Link>
      </div>
    </div>
  )
}

interface MoneyModeSheetProps {
  open: boolean
  person: { id: number; name: string }
  mode: MoneyMode
  /** 사람 시트로 돌아간다. */
  onBack: () => void
  onClose: () => void
}

/** 요금 설정 하나를 넣거나 고치는 시트. 사람 시트와 같은 자리에서 내용만 바뀐다. */
export function MoneyModeSheet({ open, person, mode, onBack, onClose }: MoneyModeSheetProps) {
  const queryClient = useQueryClient()
  const refresh = useMoneyRefresh()
  const toast = useToast()
  const done = (message: string) => (next: PersonMoney) => {
    queryClient.setQueryData(keys.money(person.id), next)
    refresh()
    toast(message)
    onBack()
  }
  const shared = { open, person, onBack, onClose, done }
  if (mode.kind === 'membership') return <MembershipForm {...shared} membership={mode.membership} />
  if (mode.kind === 'exception') return <ExceptionForm {...shared} exception={mode.exception} />
  return <PayerForm {...shared} />
}

interface FormProps {
  open: boolean
  person: { id: number; name: string }
  onBack: () => void
  onClose: () => void
  done: (message: string) => (next: PersonMoney) => void
}

function Back({ onBack }: { onBack: () => void }) {
  return (
    <FootButton variant="soft" tone="neutral" onClick={onBack}>
      돌아가기
    </FootButton>
  )
}

function Failed({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <p className="app-note" role="alert">
      {errorMessage(error)}
    </p>
  )
}

function MembershipForm({ open, person, onBack, onClose, done, membership }: FormProps & { membership: Membership | null }) {
  const wide = useWide()
  const toast = useToast()
  const today = todayInKst(serverNow())
  const settings = useQuery({ queryKey: keys.settings, queryFn: api.getSettings, retry: false })
  const latest = openMembership(usePersonMoney(person.id).data)
  // 갱신이면 지난 기간이 끝난 다음 날부터, 처음이면 오늘부터.
  const firstStart = membership?.startsOn ?? (latest ? addDays(latest.endsOn, 1) : today)
  const [startsOn, setStartsOn] = useState(firstStart)
  const [endsOn, setEndsOn] = useState(membership?.endsOn ?? yearEnd(firstStart))
  // 끝나는 날을 손대기 전에는 시작일을 따라 "1년 뒤 하루 전"으로 움직인다.
  const [endTouched, setEndTouched] = useState(membership !== null)
  const [fee, setFee] = useState<string | null>(membership ? String(membership.fee) : null)
  const [asking, setAsking] = useState<'close' | 'delete' | null>(null)
  const feeText = fee ?? (settings.data ? String(settings.data.annualFee) : '')
  const amount = parseWon(feeText)

  const save = useMutation({
    mutationFn: () => {
      const input = { startsOn, endsOn, ...(amount !== null ? { fee: amount } : {}) }
      return membership ? api.updateMembership(membership.id, input) : api.addMembership(person.id, input)
    },
    onSuccess: done(membership ? '정회원 기간을 고쳤어요.' : `${person.name} 님을 정회원으로 넣었어요.`),
  })
  const close = useMutation({
    mutationFn: () => api.closeMembership((membership as Membership).id),
    onSuccess: done('정회원을 끝냈어요.'),
    onError: (error) => toast(errorMessage(error)),
  })
  const remove = useMutation({
    mutationFn: () => api.deleteMembership((membership as Membership).id),
    onSuccess: done('정회원 기간을 지웠어요.'),
    onError: (error) => toast(errorMessage(error)),
  })

  const why = !isDate(startsOn)
    ? '시작일을 골라 주세요'
    : !isDate(endsOn) || endsOn < startsOn
      ? '끝나는 날을 골라 주세요'
      : feeText !== '' && amount === null
        ? '연회비를 숫자로 적어 주세요'
        : null

  return (
    <>
      <EdgeSheet
        open={open}
        onOpenChange={(next) => !next && onClose()}
        title={membership ? '정회원 기간 고치기' : latest ? '정회원 갱신' : '정회원 등록'}
        description={`${person.name} 님 · 이 기간의 회차는 정회원가로 매기고, 연회비가 장부에 한 번 올라가요.`}
        footer={
          <>
            <Back onBack={onBack} />
            <FootButton disabled={why !== null} focusableWhenDisabled loading={save.isPending} onClick={() => save.mutate()}>
              {why ?? (membership ? '고치기' : latest ? '갱신하기' : '정회원으로 등록하기')}
            </FootButton>
          </>
        }
      >
        <div className={wide ? 'pc-sheet-form' : 'app-stack app-gap'}>
          <Field.Root>
            <Field.Label>시작일</Field.Label>
            <Input.Root
              type="date"
              value={startsOn}
              onValueChange={(value) => {
                setStartsOn(value)
                if (!endTouched && isDate(value)) setEndsOn(yearEnd(value))
              }}
            />
          </Field.Root>
          <Field.Root>
            <Field.Label>끝나는 날</Field.Label>
            <Input.Root
              type="date"
              min={startsOn}
              value={endsOn}
              onValueChange={(value) => {
                setEndsOn(value)
                setEndTouched(true)
              }}
            />
            <Field.Description>고치지 않으면 시작일에서 1년 뒤 하루 전이에요.</Field.Description>
          </Field.Root>
          <Field.Root>
            <Field.Label>연회비</Field.Label>
            <Input.Root inputMode="numeric" autoComplete="off" value={feeText} onValueChange={(value) => setFee(value)} />
            <Field.Description>비워 두면 클럽 연회비로 넣어요. 받지 않으면 0을 적어 주세요.</Field.Description>
          </Field.Root>
          <Failed error={save.error} />
          {membership && (
            <div className="screen-links">
              {!membership.closed && (
                <>
                  <button type="button" className="screen-link screen-link-action" onClick={() => setAsking('close')}>
                    정회원 끝내기
                  </button>
                  <Separator.Root orientation="vertical" />
                </>
              )}
              <button type="button" className="screen-link screen-link-action" onClick={() => setAsking('delete')}>
                잘못 넣었으면 지우기
              </button>
            </div>
          )}
        </div>
      </EdgeSheet>
      <ConfirmDialog
        open={asking === 'close'}
        onOpenChange={(next) => !next && setAsking(null)}
        title={`${person.name} 님의 정회원을 끝낼까요?`}
        confirmLabel="끝내기"
        onConfirm={() => close.mutate()}
      >
        끝나는 날이 오늘보다 뒤면 오늘로 당겨져요. 그 뒤 회차부터는 비회원가로 매겨요.
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'delete'}
        onOpenChange={(next) => !next && setAsking(null)}
        title="이 정회원 기간을 지울까요?"
        confirmLabel="지우기"
        onConfirm={() => remove.mutate()}
      >
        이 기간의 연회비도 장부에서 사라지고, 이 기간의 회차는 다시 비회원가로 매겨요.
      </ConfirmDialog>
    </>
  )
}

/** 아직 끝내지 않은 가장 최근 기간. 갱신의 시작일을 정하는 데 쓴다. */
function openMembership(money: PersonMoney | undefined): Membership | null {
  return money?.memberships.find((membership) => !membership.closed) ?? null
}

function ExceptionForm({ open, person, onBack, onClose, done, exception }: FormProps & { exception: FeeException | null }) {
  const wide = useWide()
  const toast = useToast()
  const today = todayInKst(serverNow())
  const [amountText, setAmountText] = useState(exception ? String(exception.amount) : '')
  const [reason, setReason] = useState(exception?.reason ?? '')
  const [startsOn, setStartsOn] = useState(exception?.startsOn ?? today)
  const [endsOn, setEndsOn] = useState(exception?.endsOn ?? '')
  const [asking, setAsking] = useState<'end' | 'delete' | null>(null)
  const amount = parseWon(amountText)
  const yesterday = addDays(today, -1)

  const save = useMutation({
    mutationFn: () => {
      const input = { amount: amount as number, reason: reason.trim(), startsOn, endsOn: endsOn || null }
      return exception
        ? api.updateException(exception.id, input)
        : api.addException(person.id, { ...input, endsOn: endsOn || undefined })
    },
    onSuccess: done(exception ? '예외 요금을 고쳤어요.' : '예외 요금을 넣었어요.'),
  })
  const end = useMutation({
    mutationFn: () => api.updateException((exception as FeeException).id, { endsOn: yesterday }),
    onSuccess: done('예외 요금을 끝냈어요.'),
    onError: (error) => toast(errorMessage(error)),
  })
  const remove = useMutation({
    mutationFn: () => api.deleteException((exception as FeeException).id),
    onSuccess: done('예외 요금을 지웠어요.'),
    onError: (error) => toast(errorMessage(error)),
  })

  const why =
    amount === null
      ? '금액을 적어 주세요'
      : !reason.trim()
        ? '사유를 적어 주세요'
        : !isDate(startsOn)
          ? '시작일을 골라 주세요'
          : endsOn !== '' && (!isDate(endsOn) || endsOn < startsOn)
            ? '끝나는 날을 다시 골라 주세요'
            : null
  // 어제 전에 이미 끝났거나 아직 시작하지 않은 예외는 끝낼 것이 없다.
  const canEnd = exception !== null && exception.startsOn <= yesterday && (exception.endsOn === null || exception.endsOn > yesterday)

  return (
    <>
      <EdgeSheet
        open={open}
        onOpenChange={(next) => !next && onClose()}
        title={exception ? '예외 요금 고치기' : '예외 요금 넣기'}
        description={`${person.name} 님 몫을 이 기간에는 늘 이 금액으로 매겨요. 무료면 0을 적어 주세요.`}
        footer={
          <>
            <Back onBack={onBack} />
            <FootButton disabled={why !== null} focusableWhenDisabled loading={save.isPending} onClick={() => save.mutate()}>
              {why ?? (exception ? '고치기' : `${won(amount as number)}으로 넣기`)}
            </FootButton>
          </>
        }
      >
        <div className={wide ? 'pc-sheet-form' : 'app-stack app-gap'}>
          <Field.Root>
            <Field.Label>한 번에 낼 금액</Field.Label>
            <Input.Root inputMode="numeric" autoComplete="off" value={amountText} onValueChange={(value) => setAmountText(value)} />
          </Field.Root>
          <Field.Root>
            <Field.Label>사유</Field.Label>
            <Input.Root value={reason} onValueChange={(value) => setReason(value)} maxLength={100} autoComplete="off" />
            <Field.Description>"보호자와 같이 오는 자녀"처럼 나중에 봐도 알 수 있게 적어 주세요.</Field.Description>
          </Field.Root>
          <Field.Root>
            <Field.Label>시작일</Field.Label>
            <Input.Root type="date" value={startsOn} onValueChange={(value) => setStartsOn(value)} />
            <Field.Description>이날부터의 회차에 적용돼요. 지난 회차는 그대로예요.</Field.Description>
          </Field.Root>
          <Field.Root>
            <Field.Label>끝나는 날</Field.Label>
            <Input.Root type="date" min={startsOn} value={endsOn} onValueChange={(value) => setEndsOn(value)} />
            <Field.Description>비워 두면 끝낼 때까지 이어져요.</Field.Description>
          </Field.Root>
          <Failed error={save.error} />
          {exception && (
            <div className="screen-links">
              {canEnd && (
                <>
                  <button type="button" className="screen-link screen-link-action" onClick={() => setAsking('end')}>
                    오늘부터 끝내기
                  </button>
                  <Separator.Root orientation="vertical" />
                </>
              )}
              <button type="button" className="screen-link screen-link-action" onClick={() => setAsking('delete')}>
                잘못 넣었으면 지우기
              </button>
            </div>
          )}
        </div>
      </EdgeSheet>
      <ConfirmDialog
        open={asking === 'end'}
        onOpenChange={(next) => !next && setAsking(null)}
        title="이 예외 요금을 끝낼까요?"
        confirmLabel="끝내기"
        onConfirm={() => end.mutate()}
      >
        어제까지로 끝나요. 오늘 회차부터는 원래 요금으로 매기고, 지난 회차는 그대로예요.
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'delete'}
        onOpenChange={(next) => !next && setAsking(null)}
        title="이 예외 요금을 지울까요?"
        confirmLabel="지우기"
        onConfirm={() => remove.mutate()}
      >
        처음부터 없던 것이 돼서, 이 기간의 지난 회차도 원래 요금으로 다시 매겨요.
      </ConfirmDialog>
    </>
  )
}

function PayerForm({ open, person, onBack, onClose, done }: FormProps) {
  const toast = useToast()
  const money = usePersonMoney(person.id)
  const payer = money.data?.payer ?? null
  const set = useMutation({
    mutationFn: (next: { id: number; name: string } | null) => api.setPayer(person.id, next?.id ?? null),
    onSuccess: (saved, next) =>
      done(next ? `${next.name} 님이 대신 내는 것으로 했어요.` : '대신 내는 사람을 없앴어요.')(saved),
    onError: (error) => toast(errorMessage(error)),
  })
  return (
    <EdgeSheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="누가 대신 내나요?"
      description={`${person.name} 님의 요금이 고른 사람의 장부에 합쳐져요. 가족처럼 한 사람이 모아서 보낼 때 써요.`}
      footer={
        <>
          <Back onBack={onBack} />
          {payer && (
            <FootButton variant="soft" tone="danger" loading={set.isPending} onClick={() => set.mutate(null)}>
              대신 내는 사람 없애기
            </FootButton>
          )}
        </>
      }
    >
      <div className="app-gap">
        <PersonPicker
          label="대신 내는 사람 찾기"
          placeholder="대신 내는 사람 이름"
          suggested={payer ? [payer] : []}
          excludeIds={[person.id]}
          selectedId={payer?.id ?? null}
          busy={set.isPending}
          hint="이름을 적으면 아래에서 고를 수 있어요."
          onPick={(next) => (next.id === payer?.id ? onBack() : set.mutate(next))}
        />
      </div>
    </EdgeSheet>
  )
}
