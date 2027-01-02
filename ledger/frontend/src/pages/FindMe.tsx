import { Button, Field, Input } from '@es-kimo/design-system'
import { SearchIcon, XIcon } from '@es-kimo/design-system/icons'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Head } from '../components/Screen'
import { PcHead, Shell } from '../components/Shell'
import { FootButton, FormSheet, QuestionSheet } from '../components/Sheets'
import { api, errorMessage, hasCode } from '../lib/api'
import { usePeopleSearch } from '../lib/queries'
import { MIN_SELF_QUERY, canSearch, cleanName } from '../lib/search'
import { session } from '../lib/session'
import type { Person } from '../lib/types'
import { useWide } from '../lib/viewport'

interface FindMeProps {
  clubName: string
  /** 어디에서 이름을 묻는지. 내 출석을 보려다 온 것이면 그 화면의 이름과 이유를 보여준다. */
  purpose?: 'checkin' | 'me'
}

/** 이 기기가 누구인지 아직 모를 때. 이름을 찾거나 처음이면 등록한다. */
export function FindMe({ clubName, purpose = 'checkin' }: FindMeProps) {
  const forMe = purpose === 'me'
  const why = '이름을 고르면 내 출석이 보여요.'
  const [query, setQuery] = useState('')
  const [candidate, setCandidate] = useState<Person | null>(null)
  // 닫히는 동안에도 물음에 이름이 남아 있게 마지막으로 고른 사람을 기억한다.
  const [shown, setShown] = useState<Person | null>(null)
  if (candidate !== null && candidate !== shown) setShown(candidate)
  const [registering, setRegistering] = useState(false)
  const search = usePeopleSearch(query, MIN_SELF_QUERY)
  const ready = canSearch(query, MIN_SELF_QUERY)

  const register = useMutation({
    mutationFn: api.registerPerson,
    onSuccess: (person) => session.setPersonId(person.id),
  })
  const exists = hasCode(register.error, 'PERSON_EXISTS')

  const wide = useWide()
  const startRegister = () => {
    register.reset()
    setRegistering(true)
  }

  const searchBox = (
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
  )
  const hint = (text: string) => (
    <div className="screen-row">
      <div className="screen-row-main">
        <div className="screen-row-meta">{text}</div>
      </div>
    </div>
  )
  const results = (
    <>
      {!ready && hint('한 번만 고르면 이 기기에서는 다음부터 바로 열려요.')}
      {ready && search.isPending && hint('찾고 있어요.')}
      {ready && search.error !== null && hint(errorMessage(search.error))}
      {ready &&
        search.data?.map((person) => (
          <button key={person.id} type="button" className="screen-row pc-row-button" onClick={() => setCandidate(person)}>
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
            <div className="screen-row-meta">
              처음 오셨다면 {wide ? '위의' : '아래의'} "처음 왔어요"로 등록해 주세요.
            </div>
          </div>
        </div>
      )}
    </>
  )

  return (
    <>
      {wide ? (
        <Shell area="attendee" current={forMe ? 'me' : 'checkin'}>
          <PcHead title={forMe ? '내 출석' : '체크인'}>
            <Button.Root variant="soft" size="sm" onClick={startRegister}>
              처음 왔어요
            </Button.Root>
          </PcHead>
          <div className="pc-section-head">
            <h2>이름을 찾아 주세요</h2>
          </div>
          {forMe && <p className="pc-note app-who-note">{why}</p>}
          {/* 찾는 칸과 고를 줄은 읽기 편한 폭에서 멈춘다. 남는 자리는 비워 둔다. */}
          <div className="app-find">
            {searchBox}
            <div className="app-sheet-list" aria-live="polite">
              {results}
            </div>
          </div>
          <div className="pc-rest pc-section">
            <Link className="screen-link" to="/admin">
              임원
            </Link>
          </div>
        </Shell>
      ) : (
        <div className="screen">
          {forMe ? <Head title="내 출석" back="/" /> : <Head title={clubName} root />}
          <main className="screen-body">
            <div className="screen-section-head">
              <h2>이름을 찾아 주세요</h2>
            </div>
            {forMe && <p className="app-note app-who-note">{why}</p>}
            <div className="app-search">{searchBox}</div>
            <div className="screen-list" aria-live="polite">
              {results}
            </div>
            <div className="screen-rest">
              <Link className="screen-link" to="/admin">
                임원
              </Link>
            </div>
          </main>
          <footer className="screen-foot screen-actions">
            <Button.Root variant="soft" size="lg" onClick={startRegister}>
              처음 왔어요
            </Button.Root>
          </footer>
        </div>
      )}

      <QuestionSheet
        open={candidate !== null}
        onOpenChange={(open) => !open && setCandidate(null)}
        title={`${shown?.name ?? ''} 님이 맞나요?`}
        description={`${shown?.note ? `${shown.note} · ` : ''}이 기기에서는 다음부터 이 이름으로 바로 열려요.`}
      >
        <FootButton variant="soft" tone="neutral" onClick={() => setCandidate(null)}>
          다시 찾기
        </FootButton>
        <FootButton onClick={() => candidate && session.setPersonId(candidate.id)}>이 이름으로 할게요</FootButton>
      </QuestionSheet>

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
    </>
  )
}
