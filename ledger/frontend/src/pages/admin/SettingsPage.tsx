import { Button, Field, Input, PasswordField, Separator, Textarea } from '@es-kimo/design-system'
import { ChevronRightIcon, CopyIcon } from '@es-kimo/design-system/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AdminTabs } from '../../components/AdminTabs'
import { Head, Notice } from '../../components/Screen'
import { PcHead, Shell } from '../../components/Shell'
import { FormSheet } from '../../components/Sheets'
import { useToast } from '../../components/Toasts'
import { api, errorMessage, type SettingsInput } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { keys } from '../../lib/queries'
import { session, useSession } from '../../lib/session'
import { useWide } from '../../lib/viewport'

type Editing = 'name' | 'notice' | 'account' | 'pin' | null

const PIN_PATTERN = /^\d{4,8}$/

/** 클럽 설정. 줄을 누르면 그 값만 고치는 시트가 열리고, 고치면 바로 저장된다. */
export function SettingsPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { clubToken } = useSession()
  const [editing, setEditing] = useState<Editing>(null)
  const wide = useWide()
  const settings = useQuery({ queryKey: keys.settings, queryFn: api.getSettings, retry: false })

  const save = useMutation({
    mutationFn: (input: SettingsInput & { done: string }) => {
      const { done: _done, ...patch } = input
      return api.updateSettings(patch)
    },
    onSuccess: (saved, input) => {
      queryClient.setQueryData(keys.settings, saved)
      void queryClient.invalidateQueries({ queryKey: keys.club })
      setEditing(null)
      toast(input.done)
    },
  })

  const openSheet = (next: Editing) => {
    save.reset()
    setEditing(next)
  }
  const copyLink = async () => {
    if (!clubToken) return
    const link = `${window.location.origin}/g/${clubToken}`
    toast((await copyText(link)) ? '참석자용 링크를 복사했어요.' : '복사하지 못했어요. 다시 눌러 주세요.')
  }

  if (settings.error && !settings.data) {
    return (
      <Notice
        title="불러오지 못했어요"
        tone="danger"
        action={
          <Button.Root variant="soft" onClick={() => void settings.refetch()}>
            다시 시도
          </Button.Root>
        }
      >
        {errorMessage(settings.error)}
      </Notice>
    )
  }

  const data = settings.data
  const sheet = {
    open: true,
    onOpenChange: (open: boolean) => !open && setEditing(null),
    pending: save.isPending,
    error: save.error ? errorMessage(save.error) : null,
  }

  const clubRows = (
    <>
      <Row label="클럽 이름" value={data?.name} onClick={() => openSheet('name')} />
      <Row
        label="입금 안내"
        value={data ? (data.notice ? data.notice.split('\n')[0] : '적지 않았어요') : undefined}
        onClick={() => openSheet('notice')}
      />
      <Row label="계좌" value={data ? (data.account ?? '적지 않았어요') : undefined} onClick={() => openSheet('account')} />
    </>
  )
  const entryRows = (
    <>
      <button type="button" className="screen-row pc-row-button" data-setting onClick={() => void copyLink()}>
        <div className="screen-row-main">
          <div className="screen-row-label">참석자용 링크 복사</div>
          <div className="screen-row-meta">카톡방 공지에 올려 두면 누르는 것만으로 열려요.</div>
        </div>
        <CopyIcon className="screen-chevron" />
      </button>
      <Row label="임원 PIN 바꾸기" onClick={() => openSheet('pin')} />
    </>
  )
  const links = (
    <div className="screen-links">
      <Link className="screen-link" to="/">
        참석자 화면으로
      </Link>
      <Separator.Root orientation="vertical" />
      <button type="button" className="screen-link screen-link-action" onClick={() => session.setAdminToken(null)}>
        임원 로그아웃
      </button>
    </div>
  )
  const sheets = (
    <>
      {editing === 'name' && (
        <FormSheet
          {...sheet}
          title="클럽 이름"
          submitLabel="고치기"
          onSubmit={(values) => save.mutate({ name: values.name.trim(), done: '클럽 이름을 고쳤어요.' })}
        >
          <Field.Root name="name" validate={(value) => (String(value ?? '').trim() ? null : '이름을 적어 주세요.')}>
            <Field.Label>클럽 이름</Field.Label>
            <Input.Root defaultValue={data?.name ?? ''} maxLength={40} autoComplete="off" />
            <Field.Error />
          </Field.Root>
        </FormSheet>
      )}
      {editing === 'notice' && (
        <FormSheet
          {...sheet}
          title="입금 안내"
          description="체크인을 마친 화면에 그대로 보여요."
          submitLabel="고치기"
          onSubmit={(values) => save.mutate({ notice: values.notice.trim(), done: '입금 안내를 고쳤어요.' })}
        >
          <Field.Root name="notice">
            <Field.Label>안내 글</Field.Label>
            <Textarea.Root defaultValue={data?.notice ?? ''} rows={6} maxLength={1000} />
            <Field.Description>금액이나 입금 기한처럼 매번 묻는 것을 적어 주세요.</Field.Description>
          </Field.Root>
        </FormSheet>
      )}
      {editing === 'account' && (
        <FormSheet
          {...sheet}
          title="계좌"
          description="체크인을 마친 화면에서 한 번에 복사돼요."
          submitLabel="고치기"
          onSubmit={(values) => save.mutate({ account: values.account.trim(), done: '계좌를 고쳤어요.' })}
        >
          <Field.Root name="account">
            <Field.Label>은행과 계좌번호</Field.Label>
            <Input.Root defaultValue={data?.account ?? ''} maxLength={80} autoComplete="off" />
            <Field.Description>한 줄로 적어 주세요. 비우면 계좌 복사 버튼이 사라져요.</Field.Description>
          </Field.Root>
        </FormSheet>
      )}
      {editing === 'pin' && (
        <FormSheet
          {...sheet}
          title="임원 PIN 바꾸기"
          description="바꾸면 다른 임원 기기는 새 PIN으로 다시 들어와야 해요."
          submitLabel="바꾸기"
          onSubmit={(values) => save.mutate({ newPin: values.newPin, done: '임원 PIN을 바꿨어요.' })}
        >
          <Field.Root
            name="newPin"
            validate={(value) => (PIN_PATTERN.test(String(value ?? '')) ? null : '숫자 4~8자리로 적어 주세요.')}
          >
            <Field.Label>새 PIN</Field.Label>
            <PasswordField.Root>
              <PasswordField.Group>
                <PasswordField.Input inputMode="numeric" autoComplete="off" maxLength={8} />
                <PasswordField.Toggle>
                  <PasswordField.ToggleIndicator />
                </PasswordField.Toggle>
              </PasswordField.Group>
            </PasswordField.Root>
            <Field.Description>숫자 4~8자리예요.</Field.Description>
            <Field.Error />
          </Field.Root>
        </FormSheet>
      )}
    </>
  )

  if (wide) {
    return (
      <Shell area="admin" current="settings" busy={settings.isPending}>
        <PcHead title="설정" />
        <section className="pc-settings-section">
          <h2>클럽</h2>
          <div>{clubRows}</div>
        </section>
        <section className="pc-settings-section">
          <h2>들어오는 길</h2>
          <div>{entryRows}</div>
        </section>
        <div className="pc-rest">{links}</div>
        {sheets}
      </Shell>
    )
  }

  return (
    <div className="screen">
      <Head title="설정" />
      <main className="screen-body" aria-busy={settings.isPending}>
        <h2 className="screen-overline">클럽</h2>
        <div className="screen-list">{clubRows}</div>
        <div className="screen-band" />
        <h2 className="screen-overline">들어오는 길</h2>
        <div className="screen-list">{entryRows}</div>
        <div className="screen-rest">{links}</div>
      </main>
      <AdminTabs current="settings" />
      {sheets}
    </div>
  )
}

function Row({ label, value, onClick }: { label: string; value?: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="screen-row pc-row-button" data-setting onClick={onClick}>
      <div className="screen-row-main">
        <div className="screen-row-label">{label}</div>
        {value !== undefined && <div className="screen-row-meta">{value}</div>}
      </div>
      <ChevronRightIcon className="screen-chevron" />
    </button>
  )
}
