import { Button, Field, Input, Sheet } from '@es-kimo/design-system'
import { SearchIcon, XIcon } from '@es-kimo/design-system/icons'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Head } from '../components/Screen'
import { FormSheet } from '../components/Sheets'
import { api, errorMessage, hasCode } from '../lib/api'
import { usePeopleSearch } from '../lib/queries'
import { MIN_SELF_QUERY, canSearch, cleanName } from '../lib/search'
import { session } from '../lib/session'
import type { Person } from '../lib/types'

/** 이 기기가 누구인지 아직 모를 때. 이름을 찾거나 처음이면 등록한다. */
export function FindMe({ clubName }: { clubName: string }) {
  const [query, setQuery] = useState('')
  const [candidate, setCandidate] = useState<Person | null>(null)
  const [registering, setRegistering] = useState(false)
  const search = usePeopleSearch(query, MIN_SELF_QUERY)
  const ready = canSearch(query, MIN_SELF_QUERY)

  const register = useMutation({
    mutationFn: api.registerPerson,
    onSuccess: (person) => session.setPersonId(person.id),
  })
  const exists = hasCode(register.error, 'PERSON_EXISTS')

  return (
    <div className="screen">
      <Head title={clubName} root />
      <main className="screen-body">
        <div className="screen-section-head">
          <h2>이름을 찾아 주세요</h2>
        </div>
        <div className="app-search">
          <Input.Group>
            <Input.Prefix>
              <SearchIcon />
            </Input.Prefix>
            <Input.Root
              type="text"
              aria-label="이름 찾기"
              placeholder="이름 두 글자부터"
              value={query}
              onValueChange={(value) => setQuery(value)}
              autoComplete="off"
            />
            {query && (
              <Input.Action aria-label="지우기" onClick={() => setQuery('')}>
                <XIcon />
              </Input.Action>
            )}
          </Input.Group>
        </div>
        <div className="screen-list" aria-live="polite">
          {!ready && (
            <div className="screen-row">
              <div className="screen-row-main">
                <div className="screen-row-meta">한 번만 고르면 이 기기에서는 다음부터 바로 열려요.</div>
              </div>
            </div>
          )}
          {ready && search.isPending && (
            <div className="screen-row">
              <div className="screen-row-main">
                <div className="screen-row-meta">찾고 있어요.</div>
              </div>
            </div>
          )}
          {ready && search.error !== null && (
            <div className="screen-row">
              <div className="screen-row-main">
                <div className="screen-row-meta">{errorMessage(search.error)}</div>
              </div>
            </div>
          )}
          {ready &&
            search.data?.map((person) => (
              <button
                key={person.id}
                type="button"
                className="screen-row pc-row-button"
                onClick={() => setCandidate(person)}
              >
                <div className="screen-row-main">
                  <div className="screen-row-title">{person.name}</div>
                  {person.note && <div className="screen-row-meta">{person.note}</div>}
                </div>
              </button>
            ))}
          {ready && search.data?.length === 0 && (
            <div className="screen-row">
              <div className="screen-row-main">
                <div className="screen-row-title">찾는 이름이 없어요</div>
                <div className="screen-row-meta">처음 오셨다면 아래에서 등록해 주세요.</div>
              </div>
            </div>
          )}
        </div>
        <div className="screen-rest">
          <Link className="screen-link" to="/admin">
            임원
          </Link>
        </div>
      </main>
      <footer className="screen-foot screen-actions">
        <Button.Root
          variant="soft"
          size="lg"
          onClick={() => {
            register.reset()
            setRegistering(true)
          }}
        >
          처음 왔어요
        </Button.Root>
      </footer>

      <Sheet.Root open={candidate !== null} onOpenChange={(open) => !open && setCandidate(null)}>
        <Sheet.Portal>
          <Sheet.Backdrop />
          <Sheet.Viewport>
            <Sheet.Popup>
              <Sheet.Content>
                <Sheet.Title>{candidate?.name} 님이 맞나요?</Sheet.Title>
                <Sheet.Description>
                  {candidate?.note ? `${candidate.note} · ` : ''}이 기기에서는 다음부터 이 이름으로 바로 열려요.
                </Sheet.Description>
                <div className="screen-actions app-gap">
                  <Sheet.Close render={<Button.Root variant="soft" tone="neutral" size="lg" />}>다시 찾기</Sheet.Close>
                  <Button.Root size="lg" onClick={() => candidate && session.setPersonId(candidate.id)}>
                    이 이름으로 할게요
                  </Button.Root>
                </div>
              </Sheet.Content>
            </Sheet.Popup>
          </Sheet.Viewport>
        </Sheet.Portal>
      </Sheet.Root>

      <FormSheet
        open={registering}
        onOpenChange={setRegistering}
        title="처음 왔어요"
        description="이름과 출석 기록을 클럽 운영에 써요. 전화번호는 받지 않아요."
        submitLabel="등록하고 계속하기"
        pending={register.isPending}
        error={register.error && !exists ? errorMessage(register.error) : null}
        fieldErrors={exists ? { name: errorMessage(register.error) } : undefined}
        onSubmit={(values) => {
          const note = cleanName(values.note ?? '')
          register.mutate({ name: cleanName(values.name ?? ''), ...(note ? { note } : {}) })
        }}
      >
        <Field.Root name="name" validate={(value) => (cleanName(String(value ?? '')) ? null : '이름을 적어 주세요.')}>
          <Field.Label>이름</Field.Label>
          <Input.Root defaultValue={cleanName(query)} autoComplete="off" maxLength={40} />
          <Field.Error />
        </Field.Root>
        <Field.Root name="note">
          <Field.Label>소속이나 별명</Field.Label>
          <Input.Root autoComplete="off" maxLength={40} />
          <Field.Description>적지 않아도 돼요. 같은 이름이 있을 때 가리는 데 써요.</Field.Description>
        </Field.Root>
      </FormSheet>
    </div>
  )
}
