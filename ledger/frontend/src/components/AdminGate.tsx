import { Button, Field, Form, PasswordField } from '@es-kimo/design-system'
import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { api, errorMessage } from '../lib/api'
import { session, useSession } from '../lib/session'
import { useWide } from '../lib/viewport'
import { Head } from './Screen'
import { PcHead, Shell } from './Shell'

/** 임원 토큰이 있는 기기에만 안쪽 화면을 보여준다. 없으면 PIN을 묻는다. */
export function AdminGate({ children }: { children: ReactNode }) {
  const { adminToken } = useSession()
  const login = useMutation({
    mutationFn: api.adminLogin,
    onSuccess: (token) => session.setAdminToken(token),
  })

  const wide = useWide()

  if (adminToken) return <>{children}</>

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
      <Field.Description>한 번 들어오면 이 기기에서는 30일 동안 묻지 않아요.</Field.Description>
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
