import { Button, Field, Form, PasswordField } from '@es-kimo/design-system'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { api, errorMessage } from '../lib/api'
import { keys } from '../lib/queries'
import { session, useSession } from '../lib/session'
import { useWide } from '../lib/viewport'
import { PersonPicker } from './PersonPicker'
import { Head } from './Screen'
import { PcHead, Shell } from './Shell'
import { useToast } from './Toasts'

/**
 * 임원 토큰이 있는 기기에만 안쪽 화면을 보여준다. 없으면 PIN을 묻는다.
 * PIN 뒤에 이 기기가 누구인지 모르면 이름을 한 번 고르게 한다. 변경 기록에 이름이 남는다.
 */
export function AdminGate({ children }: { children: ReactNode }) {
  const { adminToken, adminRole, personId } = useSession()
  const login = useMutation({
    mutationFn: api.adminLogin,
    onSuccess: ({ token, role }) => session.setAdmin({ token, role }),
  })
  // 서버가 본 권한과 행위자로 기기에 남은 것을 맞춘다. 총무 PIN이 생기거나 사람이 합쳐졌을 수 있다.
  const me = useQuery({
    queryKey: [...keys.adminMe, adminToken, personId],
    queryFn: api.getAdminMe,
    enabled: adminToken !== null,
    staleTime: 60_000,
    retry: false,
  })
  useEffect(() => {
    if (!me.data) return
    if (me.data.role !== adminRole) session.setAdminRole(me.data.role)
    if (personId === null) return
    if (me.data.actor === null) session.setPersonId(null)
    else if (me.data.actor.id !== personId) session.setPersonId(me.data.actor.id)
  }, [me.data, adminRole, personId])

  const wide = useWide()

  if (adminToken && personId !== null) return <>{children}</>
  if (adminToken) return <WhoAreYou />

  const field = (
    <Field.Root
      name="pin"
      orientation={wide ? 'horizontal' : 'vertical'}
      validate={(value) => (String(value ?? '') ? null : 'PIN을 적어 주세요.')}
    >
      <Field.Label>임원 PIN</Field.Label>
      <PasswordField.Root>
        <PasswordField.Group>
          <PasswordField.Input inputMode="numeric" autoComplete="off" />
          <PasswordField.Toggle>
            <PasswordField.ToggleIndicator />
          </PasswordField.Toggle>
        </PasswordField.Group>
      </PasswordField.Root>
      <Field.Description>
        통장과 요금을 맞추는 분은 총무 PIN을 적어 주세요. 한 번 들어오면 이 기기에서는 30일 동안 묻지 않아요.
      </Field.Description>
      <Field.Error />
    </Field.Root>
  )
  const form = {
    errors: login.error ? { pin: errorMessage(login.error) } : undefined,
    onFormSubmit: (values: Record<string, unknown>) => login.mutate(String(values.pin ?? '')),
  }

  if (wide) {
    return (
      <Shell area="attendee">
        <PcHead title="임원" />
        <Form.Root className="pc-form" {...form}>
          {field}
          <div className="screen-actions pc-form-actions">
            <Button.Root type="submit" loading={login.isPending}>
              들어가기
            </Button.Root>
          </div>
        </Form.Root>
      </Shell>
    )
  }
  return (
    <div className="screen">
      <Head title="임원" back="/" />
      <main className="screen-body">
        <Form.Root id="admin-login" className="screen-form" {...form}>
          {field}
        </Form.Root>
      </main>
      <footer className="screen-foot screen-actions">
        <Button.Root type="submit" form="admin-login" size="lg" loading={login.isPending}>
          들어가기
        </Button.Root>
      </footer>
    </div>
  )
}

/** PIN은 맞았지만 이 기기가 누구인지 모를 때. 한 번 고르면 참석자 화면에서도 그 이름으로 열린다. */
function WhoAreYou() {
  const wide = useWide()
  const toast = useToast()
  const create = useMutation({
    mutationFn: (name: string) => api.createPerson({ name }),
    onSuccess: (person) => session.setPersonId(person.id),
    onError: (error) => toast(errorMessage(error)),
  })
  const why = '누가 고쳤는지 변경 기록에 이름으로 남기려는 거예요. 이 기기에서 한 번만 고르면 돼요.'
  const picker = (
    <PersonPicker
      place="page"
      label="내 이름 찾기"
      placeholder="내 이름"
      hint="이름을 적으면 아래에서 고를 수 있어요."
      busy={create.isPending}
      onPick={(person) => session.setPersonId(person.id)}
      onCreate={(name) => create.mutate(name)}
    />
  )
  const leave = (
    <button type="button" className="screen-link screen-link-action" onClick={() => session.setAdmin(null)}>
      임원 나가기
    </button>
  )

  if (wide) {
    return (
      <Shell area="attendee">
        <PcHead title="임원" />
        <div className="pc-section-head">
          <h2>누구세요?</h2>
        </div>
        <p className="pc-note app-who-note">{why}</p>
        {picker}
        <div className="pc-rest pc-section">{leave}</div>
      </Shell>
    )
  }
  return (
    <div className="screen">
      <Head title="임원" back="/" />
      <main className="screen-body">
        <div className="screen-section-head">
          <h2>누구세요?</h2>
        </div>
        <p className="app-note app-who-note">{why}</p>
        {picker}
        <div className="screen-rest">{leave}</div>
      </main>
    </div>
  )
}
