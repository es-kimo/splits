import { Button, Separator, Skeleton } from '@es-kimo/design-system'
import { CheckIcon } from '@es-kimo/design-system/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useClubContext } from '../components/ClubGate'
import { CompanionStepper } from '../components/CompanionStepper'
import { Head, Notice } from '../components/Screen'
import { BottomSheet, ConfirmDialog } from '../components/Sheets'
import { useToast } from '../components/Toasts'
import { ApiError, api, errorMessage } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { clockLabel, dateLabel } from '../lib/dates'
import { TODAY_POLL_MS, keys } from '../lib/queries'
import { session, useSession } from '../lib/session'
import { checkinBlock, sessionMeta, withRo } from '../lib/sessionText'
import type { Club, Person, Session, Today } from '../lib/types'
import { FindMe } from './FindMe'

/** 참석자의 홈. 이 기기가 누구인지에 따라 이름 찾기, 체크인, 결과 가운데 하나를 보여준다. */
export function CheckinPage() {
  const club = useClubContext()
  const { personId } = useSession()
  const queryClient = useQueryClient()
  // 어느 사람으로 물어본 답인지가 키에 들어 있어야, 이름을 막 고른 직후에 옛 답을 보고 지우지 않는다.
  const todayKey = [...keys.today, personId] as const
  const today = useQuery({
    queryKey: todayKey,
    queryFn: api.getToday,
    refetchInterval: TODAY_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 0,
    retry: (failureCount, error) => !(error instanceof ApiError && error.status < 500 && error.status > 0) && failureCount < 2,
  })

  // 서버가 본 나와 기기에 저장된 나를 맞춘다. 합쳐졌으면 남은 쪽으로, 쓸 수 없으면 지운다.
  const me = today.data?.me ?? null
  useEffect(() => {
    if (!today.data || personId === null) return
    if (me === null) session.setPersonId(null)
    else if (me.id !== personId) {
      queryClient.setQueryData([...keys.today, me.id], today.data)
      session.setPersonId(me.id)
    }
  }, [today.data, me, personId, queryClient])

  if (personId === null) return <FindMe clubName={club.name} />

  if (today.error && !today.data) {
    return (
      <Notice
        title="불러오지 못했어요"
        tone="danger"
        action={
          <Button.Root variant="soft" onClick={() => void today.refetch()}>
            다시 시도
          </Button.Root>
        }
      >
        {errorMessage(today.error)}
      </Notice>
    )
  }

  const setToday = (next: Today) => queryClient.setQueryData(todayKey, next)
  if (today.data && me && today.data.attendance && today.data.session) {
    return (
      <Result
        club={club}
        me={me}
        session={today.data.session}
        attendance={today.data.attendance}
        onChange={setToday}
      />
    )
  }
  return <Checkin club={club} me={me} session={today.data?.session ?? null} loading={!today.data} onChange={setToday} />
}

function Links({ withForget }: { withForget: boolean }) {
  return (
    <div className="screen-rest">
      <div className="screen-links">
        <Link className="screen-link" to="/me">
          내 기록
        </Link>
        <Separator.Root orientation="vertical" />
        {withForget && (
          <>
            <button type="button" className="screen-link screen-link-action" onClick={() => session.setPersonId(null)}>
              내가 아니에요
            </button>
            <Separator.Root orientation="vertical" />
          </>
        )}
        <Link className="screen-link" to="/admin">
          임원
        </Link>
      </div>
    </div>
  )
}

interface CheckinProps {
  club: Club
  me: Person | null
  session: Session | null
  loading: boolean
  onChange: (today: Today) => void
}

function Checkin({ club, me, session: current, loading, onChange }: CheckinProps) {
  const [companions, setCompanions] = useState(0)
  const block = loading ? null : checkinBlock(current)
  const checkin = useMutation({
    mutationFn: () => api.checkin((current as Session).id, companions),
    onSuccess: onChange,
  })

  return (
    <div className="screen">
      <Head title={club.name} root />
      <main className="screen-body" aria-busy={loading}>
        <section className="screen-section">
          <p className="screen-label">{current?.state === 'OPEN' || loading ? '오늘 대관' : '다음 대관'}</p>
          <p className="screen-figure">
            {loading ? <Skeleton.Root variant="text" /> : current ? dateLabel(current.date) : '아직 없어요'}
          </p>
          <div className="screen-summary-foot">
            {loading ? <Skeleton.Root variant="text" /> : current ? sessionMeta(current) : block?.note}
          </div>
        </section>
        <div className="screen-band" />
        <div className="screen-list">
          <div className="screen-row" data-setting>
            <div className="screen-row-main">
              <div className="screen-row-label">이름</div>
            </div>
            <div className="screen-amount">{me ? me.name : <Skeleton.Root variant="text" />}</div>
          </div>
          <div className="screen-row" data-setting>
            <div className="screen-row-main">
              <div className="screen-row-label" id="companions-label">
                같이 온 사람
              </div>
              <div className="screen-row-meta">아이나 지인처럼 따로 체크인하지 않는 사람 수예요.</div>
            </div>
            <CompanionStepper value={companions} onChange={setCompanions} disabled={loading || block !== null} />
          </div>
        </div>
        {checkin.error && (
          <p className="screen-section app-note" role="alert">
            {errorMessage(checkin.error)}
          </p>
        )}
        {current && block && <p className="screen-section app-note">{block.note}</p>}
        <Links withForget />
      </main>
      <footer className="screen-foot screen-actions">
        <Button.Root
          size="lg"
          disabled={loading || block !== null || me === null}
          focusableWhenDisabled
          loading={checkin.isPending}
          onClick={() => checkin.mutate()}
        >
          {loading ? '오늘 대관을 불러오고 있어요' : (block?.button ?? '체크인')}
        </Button.Root>
      </footer>
    </div>
  )
}

interface ResultProps {
  club: Club
  me: Person
  session: Session
  attendance: NonNullable<Today['attendance']>
  onChange: (today: Today) => void
}

function Result({ club, me, session: current, attendance, onChange }: ResultProps) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(attendance.companions)
  const [cancelling, setCancelling] = useState(false)
  const open = current.state === 'OPEN'

  const save = useMutation({
    mutationFn: () => api.checkin(current.id, draft),
    onSuccess: (today) => {
      onChange(today)
      setEditing(false)
      toast('같이 온 사람 수를 고쳤어요.')
    },
  })
  const cancel = useMutation({
    mutationFn: () => api.cancelCheckin(current.id),
    onSuccess: (today) => {
      onChange(today)
      toast('체크인을 취소했어요.')
    },
    onError: (error) => toast(errorMessage(error)),
  })

  const copyAccount = async () => {
    if (!club.account) return
    toast((await copyText(club.account)) ? '계좌를 복사했어요.' : '복사하지 못했어요. 길게 눌러 복사해 주세요.')
  }

  return (
    <div className="screen">
      <main className="screen-body">
        <div className="screen-result app-result-end">
          <span className="screen-mark">
            <CheckIcon />
          </span>
          <h1 className="screen-result-title">체크인했어요</h1>
          <p className="screen-result-note">
            {me.name} 님, {dateLabel(current.date)} {current.startTime} 대관이에요.
          </p>
          <dl className="screen-receipt">
            <dt>이름</dt>
            <dd data-strong>{me.name}</dd>
            {current.place && (
              <>
                <dt>장소</dt>
                <dd>{current.place}</dd>
              </>
            )}
            <dt>같이 온 사람</dt>
            <dd>{attendance.companions > 0 ? `${attendance.companions}명` : '없음'}</dd>
            <dt>체크인한 시각</dt>
            <dd>{clockLabel(attendance.checkedInAt)}</dd>
          </dl>
        </div>
        {(club.notice || club.account) && (
          <>
            <div className="screen-band" />
            <div className="screen-section-head">
              <h2>입금 안내</h2>
            </div>
            <section className="screen-section">
              {club.notice && <p className="app-notice">{club.notice}</p>}
              {club.account && (
                <dl className={club.notice ? 'screen-receipt screen-sheet-receipt' : 'screen-receipt'}>
                  <dt>계좌</dt>
                  <dd>{club.account}</dd>
                </dl>
              )}
              {club.account && (
                <p className="app-note app-gap">입금할 때 보내는 분 이름을 {withRo(me.name)} 적어 주세요.</p>
              )}
            </section>
          </>
        )}
        <div className="screen-rest">
          <div className="screen-links">
            <button
              type="button"
              className="screen-link screen-link-action"
              onClick={() => {
                setDraft(attendance.companions)
                save.reset()
                setEditing(true)
              }}
            >
              같이 온 사람 고치기
            </button>
            <Separator.Root orientation="vertical" />
            <button
              type="button"
              className="screen-link screen-link-action"
              disabled={!open}
              onClick={() => setCancelling(true)}
            >
              {open ? '체크인 취소' : '취소는 임원에게 말해 주세요'}
            </button>
          </div>
          <div className="screen-links">
            <button type="button" className="screen-link screen-link-action" onClick={() => session.setPersonId(null)}>
              내가 아니에요
            </button>
            <Separator.Root orientation="vertical" />
            <Link className="screen-link" to="/admin">
              임원
            </Link>
          </div>
        </div>
      </main>
      <footer className="screen-foot screen-actions">
        {club.account ? (
          <>
            <Button.Root render={<Link to="/me" />} nativeButton={false} variant="soft" tone="neutral" size="lg">
              내 기록
            </Button.Root>
            <Button.Root size="lg" onClick={() => void copyAccount()}>
              계좌 복사
            </Button.Root>
          </>
        ) : (
          <Button.Root render={<Link to="/me" />} nativeButton={false} variant="soft" size="lg">
            내 기록 보기
          </Button.Root>
        )}
      </footer>

      <BottomSheet
        open={editing}
        onOpenChange={setEditing}
        title="같이 온 사람"
        description={open ? '아이나 지인처럼 따로 체크인하지 않는 사람 수예요.' : '체크인이 끝나서 여기서는 고칠 수 없어요. 임원에게 말해 주세요.'}
        footer={
          <Button.Root
            size="lg"
            disabled={!open}
            focusableWhenDisabled
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {open ? (draft > 0 ? `${draft}명으로 고치기` : '없음으로 고치기') : '체크인이 끝났어요'}
          </Button.Root>
        }
      >
        <div className="app-gap">
          <CompanionStepper value={draft} onChange={setDraft} disabled={!open} />
        </div>
        {save.error && (
          <p className="app-note app-gap" role="alert">
            {errorMessage(save.error)}
          </p>
        )}
      </BottomSheet>

      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="체크인을 취소할까요?"
        confirmLabel="취소하기"
        cancelLabel="그대로 두기"
        onConfirm={() => cancel.mutate()}
      >
        취소해도 체크인이 열려 있는 동안에는 다시 할 수 있어요.
      </ConfirmDialog>
    </div>
  )
}
