import { Badge, Button, Field, Input, Menu, Switch, Table, Textarea, Toolbar } from '@es-kimo/design-system'
import { PlusIcon, SearchIcon, XIcon } from '@es-kimo/design-system/icons'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { AdminTabs } from '../../components/AdminTabs'
import { Head } from '../../components/Screen'
import { PcHead, Shell } from '../../components/Shell'
import { ConfirmDialog, EdgeSheet, FootButton, FormSheet } from '../../components/Sheets'
import { useToast } from '../../components/Toasts'
import { api, errorMessage, hasCode } from '../../lib/api'
import { dottedDate, shortDateLabel } from '../../lib/dates'
import { memberStateLabel, personFeeNotes } from '../../lib/money'
import { keys, useAdminPeople } from '../../lib/queries'
import { cleanName, parseBulkNames } from '../../lib/search'
import type { AdminPerson } from '../../lib/types'
import { useWide } from '../../lib/viewport'
import { MoneyModeSheet, MoneySection, type MoneyMode } from './PersonMoney'

/** 이름 옆의 정회원 표시. 기간이 지났는데 끝내지 않았으면 눈에 띄게 한다. */
function MemberBadge({ person }: { person: Pick<AdminPerson, 'memberState'> }) {
  const label = memberStateLabel(person.memberState)
  if (label === null) return null
  return (
    <Badge.Root size="sm" tone={person.memberState === 'EXPIRED' ? 'warning' : 'neutral'}>
      {label}
    </Badge.Root>
  )
}

type Dialog = 'add' | 'bulk' | null

/** 명단. 찾고, 더하고, 고치고, 같은 사람을 합친다. */
export function PeoplePage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [pickedId, setPickedId] = useState<number | null>(null)
  const wide = useWide()
  const people = useAdminPeople(query)
  const list = people.data ?? []
  const picked = list.find((person) => person.id === pickedId) ?? null

  const refresh = () => void queryClient.invalidateQueries({ queryKey: keys.allPeople })

  const add = useMutation({
    mutationFn: api.createPerson,
    onSuccess: (person) => {
      refresh()
      setDialog(null)
      toast(`${person.name} 님을 추가했어요.`)
    },
  })
  const bulk = useMutation({
    mutationFn: api.createPeople,
    onSuccess: (result) => {
      refresh()
      setDialog(null)
      toast(
        result.skipped.length > 0
          ? `${result.created}명 추가, ${result.skipped.length}명은 이미 있어요.`
          : `${result.created}명을 추가했어요.`,
      )
    },
  })
  const addExists = hasCode(add.error, 'PERSON_EXISTS')

  const openAdd = () => {
    add.reset()
    setDialog('add')
  }
  const openBulk = () => {
    bulk.reset()
    setDialog('bulk')
  }
  const lastSeen = (person: AdminPerson) =>
    person.lastAttendedOn ? shortDateLabel(person.lastAttendedOn) : '출석 없음'
  const nobody = query.trim()
    ? `찾는 이름이 없어요. ${wide ? '"한 명 추가"로' : '위의 더하기 버튼으로'} 추가할 수 있어요.`
    : '아직 아무도 없어요. 명단을 한꺼번에 붙여넣을 수 있어요.'

  const sheets = (
    <>
      <FormSheet
        open={dialog === 'add'}
        onOpenChange={(open) => !open && setDialog(null)}
        title="한 명 추가"
        submitLabel="추가하기"
        pending={add.isPending}
        error={add.error && !addExists ? errorMessage(add.error) : null}
        fieldErrors={addExists ? { name: errorMessage(add.error) } : undefined}
        onSubmit={(values) => {
          const note = cleanName(values.note ?? '')
          add.mutate({ name: cleanName(values.name ?? ''), ...(note ? { note } : {}) })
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
          <Field.Description>같은 이름이 있으면 꼭 적어 주세요.</Field.Description>
        </Field.Root>
        </FormSheet>

        <FormSheet
        open={dialog === 'bulk'}
        onOpenChange={(open) => !open && setDialog(null)}
        title="여러 명 한꺼번에 넣기"
        description="한 줄에 한 명씩 적어 주세요. 이미 있는 이름은 건너뛰어요."
        submitLabel="넣기"
        pending={bulk.isPending}
        error={bulk.error ? errorMessage(bulk.error) : null}
        onSubmit={(values) => bulk.mutate(parseBulkNames(values.names ?? ''))}
      >
        <Field.Root
          name="names"
          validate={(value) => (parseBulkNames(String(value ?? '')).length > 0 ? null : '이름을 한 명 이상 적어 주세요.')}
        >
          <Field.Label>이름</Field.Label>
          <Textarea.Root rows={8} autoComplete="off" />
          <Field.Error />
        </Field.Root>
        </FormSheet>

        <PersonSheet
        person={picked}
        onClose={() => setPickedId(null)}
        onChanged={(message) => {
          refresh()
          toast(message)
        }}
      />
    </>
  )

  if (wide) {
    return (
      <Shell area="admin" current="people" busy={people.isPending}>
        <PcHead title="사람">
          <Button.Root variant="soft" size="sm" onClick={openBulk}>
            여러 명 넣기
          </Button.Root>
          <Button.Root size="sm" onClick={openAdd}>
            <PlusIcon />한 명 추가
          </Button.Root>
        </PcHead>
        <Toolbar.Root aria-label="명단 도구" className="pc-tools">
          <Input.Group size="sm" className="pc-history-search">
            <Input.Prefix>
              <SearchIcon />
            </Input.Prefix>
            <Toolbar.Input
              type="search"
              aria-label="이름 찾기"
              placeholder="이름으로 찾기"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </Input.Group>
          {people.data && <span className="pc-history-count">{list.length}명</span>}
        </Toolbar.Root>
        <Table.Root aria-label={query.trim() ? '찾은 사람' : '모든 사람'}>
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeader>이름</Table.ColumnHeader>
              <Table.ColumnHeader>소속이나 별명</Table.ColumnHeader>
              <Table.ColumnHeader>정회원 기간</Table.ColumnHeader>
              <Table.ColumnHeader>요금</Table.ColumnHeader>
              <Table.ColumnHeader>마지막 출석</Table.ColumnHeader>
              <Table.ColumnHeader align="end">출석</Table.ColumnHeader>
            </Table.Row>
          </Table.Header>
          <Table.Body aria-live="polite">
            {list.map((person) => (
              <Table.Row key={person.id}>
                <Table.RowHeader>
                  <span className="app-name-cell">
                    <Table.RowTrigger onClick={() => setPickedId(person.id)}>{person.name}</Table.RowTrigger>
                    <MemberBadge person={person} />
                    {!person.active && <Badge.Root size="sm">쓰지 않음</Badge.Root>}
                  </span>
                </Table.RowHeader>
                <Table.Cell>{person.note}</Table.Cell>
                <Table.Cell>{person.memberUntil ? `${dottedDate(person.memberUntil)}까지` : ''}</Table.Cell>
                <Table.Cell>{personFeeNotes(person).join(' · ')}</Table.Cell>
                <Table.Cell>{lastSeen(person)}</Table.Cell>
                <Table.Cell numeric>{person.attendCount}회</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
        {people.error !== null && (
          <p className="app-note app-gap" role="alert">
            {errorMessage(people.error)}
          </p>
        )}
        {people.data && list.length === 0 && <p className="app-note app-gap">{nobody}</p>}
        {sheets}
      </Shell>
    )
  }

  return (
    <div className="screen">
      <Head
        title="사람"
        end={
          <Menu.Root>
            <Menu.Trigger
              render={<Button.Root variant="ghost" tone="neutral" className="screen-icon-button" />}
              aria-label="사람 추가"
            >
              <PlusIcon />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner align="end" sideOffset={4}>
                <Menu.Popup>
                  <Menu.Item onClick={openAdd}>한 명 추가</Menu.Item>
                  <Menu.Item onClick={openBulk}>여러 명 한꺼번에 넣기</Menu.Item>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        }
      />
      <main className="screen-body" aria-busy={people.isPending}>
        <div className="app-search">
          <Input.Group>
            <Input.Prefix>
              <SearchIcon />
            </Input.Prefix>
            <Input.Root
              type="text"
              aria-label="이름 찾기"
              placeholder="이름"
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
        <div className="screen-section-head">
          <h2>{query.trim() ? '찾은 사람' : '모든 사람'}</h2>
          {people.data && <span>{list.length}명</span>}
        </div>
        <div className="screen-list" aria-live="polite">
          {people.error !== null && (
            <div className="screen-row">
              <div className="screen-row-main">
                <div className="screen-row-meta">{errorMessage(people.error)}</div>
              </div>
            </div>
          )}
          {people.data && list.length === 0 && (
            <div className="screen-row">
              <div className="screen-row-main">
                <div className="screen-row-meta">{nobody}</div>
              </div>
            </div>
          )}
          {list.map((person) => (
            <button
              key={person.id}
              type="button"
              className="screen-row pc-row-button"
              onClick={() => setPickedId(person.id)}
            >
              <div className="screen-row-main">
                <div className="screen-row-title">
                  {person.name}
                  <MemberBadge person={person} />
                  {!person.active && <Badge.Root size="sm">쓰지 않음</Badge.Root>}
                </div>
                <div className="screen-row-meta">
                  {[
                    person.note,
                    ...personFeeNotes(person),
                    person.lastAttendedOn ? `마지막 출석 ${lastSeen(person)}` : lastSeen(person),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <div className="screen-amount">{person.attendCount}회</div>
            </button>
          ))}
        </div>
      </main>
      <AdminTabs current="people" />

      {sheets}
    </div>
  )
}

interface PersonSheetProps {
  person: AdminPerson | null
  onClose: () => void
  onChanged: (message: string) => void
}

/** 한 사람: 이름과 메모를 고치고, 쓰지 않게 하고, 다른 사람과 합치고, 요금 설정을 본다. */
function PersonSheet({ person, onClose, onChanged }: PersonSheetProps) {
  // 닫히는 동안에도 글이 남아 있게 마지막으로 연 사람을 기억한다.
  const [shown, setShown] = useState<AdminPerson | null>(null)
  const [merging, setMerging] = useState(false)
  const [mergeQuery, setMergeQuery] = useState('')
  const [target, setTarget] = useState<AdminPerson | null>(null)
  const [moneyMode, setMoneyMode] = useState<MoneyMode | null>(null)
  const candidates = useAdminPeople(mergeQuery, merging && mergeQuery.trim().length > 0)

  useEffect(() => {
    if (person) setShown(person)
  }, [person])
  useEffect(() => {
    if (person === null) {
      setMerging(false)
      setMergeQuery('')
      setMoneyMode(null)
    }
  }, [person])

  const save = useMutation({
    mutationFn: (patch: { name?: string; note?: string; active?: boolean }) =>
      api.updatePerson((shown as AdminPerson).id, patch),
  })
  const merge = useMutation({
    mutationFn: (into: AdminPerson) => api.mergePerson((shown as AdminPerson).id, into.id),
    onSuccess: (kept) => {
      onChanged(`${kept.name} 님으로 합쳤어요.`)
      onClose()
    },
    onError: (error) => onChanged(errorMessage(error)),
  })
  useEffect(() => {
    if (person) save.reset()
    // 다른 사람을 열 때 지난 오류를 지운다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person?.id])

  const exists = hasCode(save.error, 'PERSON_EXISTS')
  const open = person !== null

  if (moneyMode && shown) {
    return (
      <MoneyModeSheet
        open={open}
        person={shown}
        mode={moneyMode}
        onBack={() => setMoneyMode(null)}
        onClose={onClose}
      />
    )
  }

  if (merging) {
    const others = (candidates.data ?? []).filter((candidate) => candidate.id !== shown?.id && candidate.active)
    return (
      <>
        <EdgeSheet
          open={open}
          onOpenChange={(next) => !next && onClose()}
          title="누구와 합칠까요?"
          description={`${shown?.name} 님의 출석이 고른 사람에게 옮겨지고, ${shown?.name} 님은 명단에서 빠져요.`}
          footer={
            <FootButton variant="soft" tone="neutral" onClick={() => setMerging(false)}>
              돌아가기
            </FootButton>
          }
        >
          <div className="app-gap">
            <Input.Group>
              <Input.Prefix>
                <SearchIcon />
              </Input.Prefix>
              <Input.Root
                type="text"
                aria-label="남길 사람 찾기"
                placeholder="남길 사람 이름"
                value={mergeQuery}
                onValueChange={(value) => setMergeQuery(value)}
                autoComplete="off"
              />
            </Input.Group>
          </div>
          <div className="app-sheet-list" aria-live="polite">
            {mergeQuery.trim() && candidates.isSuccess && others.length === 0 && (
              <p className="app-note app-gap">찾는 이름이 없어요.</p>
            )}
            {mergeQuery.trim() &&
              others.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  className="screen-row pc-row-button"
                  onClick={() => setTarget(candidate)}
                >
                  <div className="screen-row-main">
                    <div className="screen-row-title">{candidate.name}</div>
                    <div className="screen-row-meta">
                      {[candidate.note, `출석 ${candidate.attendCount}회`].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </button>
              ))}
          </div>
        </EdgeSheet>
        <ConfirmDialog
          open={target !== null}
          onOpenChange={(next) => !next && setTarget(null)}
          title={`${shown?.name} 님을 ${target?.name} 님과 합칠까요?`}
          confirmLabel="합치기"
          onConfirm={() => target && merge.mutate(target)}
        >
          출석 {shown?.attendCount}회가 {target?.name} 님에게 옮겨져요. 합친 뒤에는 되돌릴 수 없어요.
        </ConfirmDialog>
      </>
    )
  }

  return (
    <FormSheet
      key={shown?.id}
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={shown?.name ?? ''}
      description={
        shown
          ? `출석 ${shown.attendCount}회${shown.lastAttendedOn ? ` · 마지막 출석 ${shortDateLabel(shown.lastAttendedOn)}` : ''}`
          : undefined
      }
      submitLabel="고치기"
      pending={save.isPending}
      error={save.error && !exists ? errorMessage(save.error) : null}
      fieldErrors={exists ? { name: errorMessage(save.error) } : undefined}
      onSubmit={(values) =>
        save.mutate(
          { name: cleanName(values.name ?? ''), note: cleanName(values.note ?? '') },
          {
            onSuccess: (saved) => {
              onChanged(`${saved.name} 님 정보를 고쳤어요.`)
              onClose()
            },
          },
        )
      }
      secondary={
        <FootButton variant="soft" tone="neutral" onClick={() => setMerging(true)}>
          합치기
        </FootButton>
      }
    >
      <Field.Root name="name" validate={(value) => (cleanName(String(value ?? '')) ? null : '이름을 적어 주세요.')}>
        <Field.Label>이름</Field.Label>
        <Input.Root defaultValue={shown?.name ?? ''} autoComplete="off" maxLength={40} />
        <Field.Error />
      </Field.Root>
      <Field.Root name="note">
        <Field.Label>소속이나 별명</Field.Label>
        <Input.Root defaultValue={shown?.note ?? ''} autoComplete="off" maxLength={40} />
      </Field.Root>
      <div className="screen-row" data-setting>
        <div className="screen-row-main">
          <div className="screen-row-label" id="person-active">
            이름 찾기에 보이기
          </div>
          <div className="screen-row-meta">끄면 참석자의 이름 찾기에 나오지 않아요. 기록은 그대로 남아요.</div>
        </div>
        <Switch.Root
          aria-labelledby="person-active"
          checked={shown?.active ?? true}
          onCheckedChange={(active) =>
            save.mutate(
              { active },
              {
                onSuccess: (saved) => {
                  setShown((previous) => (previous ? { ...previous, active } : previous))
                  onChanged(active ? `${saved.name} 님을 다시 보이게 했어요.` : `${saved.name} 님을 쓰지 않게 했어요.`)
                },
              },
            )
          }
        >
          <Switch.Thumb />
        </Switch.Root>
      </div>
      {shown && <MoneySection personId={shown.id} onOpen={setMoneyMode} />}
    </FormSheet>
  )
}
