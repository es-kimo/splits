import { Input } from '@es-kimo/design-system'
import { CheckIcon, SearchIcon, XIcon } from '@es-kimo/design-system/icons'
import { useState } from 'react'
import { errorMessage } from '../lib/api'
import { useAdminPeople } from '../lib/queries'
import { cleanName, sameName } from '../lib/search'
import type { Person } from '../lib/types'
import { useWide } from '../lib/viewport'

interface PersonPickerProps {
  /** 찾기 칸의 이름. */
  label: string
  placeholder?: string
  /** 찾기 전에 먼저 보여 줄 사람(이름이 비슷한 사람 등). */
  suggested?: Person[]
  /** 고를 수 없는 사람(자기 자신 등). */
  excludeIds?: number[]
  /** 지금 고른 사람. 줄 끝에 표시한다. */
  selectedId?: number | null
  onPick: (person: Person) => void
  /** 명단에 없는 이름을 새로 만들어 고를 수 있게 한다. */
  onCreate?: (name: string) => void
  busy?: boolean
  /** 아무것도 적지 않았고 먼저 보여 줄 사람도 없을 때의 한 줄. */
  hint?: string
  /** 화면에 펼쳐 둔 것인지, 시트의 몸에 넣은 것인지. */
  place?: 'page' | 'sheet'
  enabled?: boolean
}

/** 임원이 명단에서 한 사람을 찾아 고른다. 참석자의 이름 찾기와 달리 한 글자부터 찾는다. */
export function PersonPicker({
  label,
  placeholder = '이름',
  suggested = [],
  excludeIds = [],
  selectedId = null,
  onPick,
  onCreate,
  busy = false,
  hint,
  place = 'sheet',
  enabled = true,
}: PersonPickerProps) {
  const wide = useWide()
  const [query, setQuery] = useState('')
  const name = cleanName(query)
  const people = useAdminPeople(query, enabled && name.length > 0)
  const found = (people.data ?? []).filter((person) => person.active)
  const shown = (name ? found : suggested).filter((person) => !excludeIds.includes(person.id))
  const exact = found.some((person) => sameName(person.name, name))

  const box = (
    <Input.Group>
      <Input.Prefix>
        <SearchIcon />
      </Input.Prefix>
      <Input.Root
        type="text"
        aria-label={label}
        placeholder={placeholder}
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
  const line = (text: string) => (
    <div className="screen-row">
      <div className="screen-row-main">
        <div className="screen-row-meta">{text}</div>
      </div>
    </div>
  )
  const rows = (
    <>
      {!name && shown.length === 0 && hint && line(hint)}
      {name && people.isPending && line('찾고 있어요.')}
      {name && people.error !== null && line(errorMessage(people.error))}
      {shown.map((person) => (
        <button
          key={person.id}
          type="button"
          className="screen-row pc-row-button"
          aria-pressed={person.id === selectedId}
          disabled={busy}
          onClick={() => onPick(person)}
        >
          <div className="screen-row-main">
            <div className="screen-row-title">{person.name}</div>
            {person.note && <div className="screen-row-meta">{person.note}</div>}
          </div>
          {person.id === selectedId && (
            <span className="screen-done">
              <CheckIcon />
              골랐어요
            </span>
          )}
        </button>
      ))}
      {name && people.isSuccess && shown.length === 0 && !onCreate && line('찾는 이름이 없어요.')}
      {onCreate && name.length >= 2 && people.isSuccess && !exact && (
        <button type="button" className="screen-row pc-row-button" disabled={busy} onClick={() => onCreate(name)}>
          <div className="screen-row-main">
            <div className="screen-row-title">"{name}" 새로 만들어 고르기</div>
            <div className="screen-row-meta">명단에 없는 이름이에요.</div>
          </div>
        </button>
      )}
    </>
  )

  if (place === 'page' && !wide) {
    return (
      <>
        <div className="app-search">{box}</div>
        <div className="screen-list" aria-live="polite">
          {rows}
        </div>
      </>
    )
  }
  return (
    <div className={place === 'page' ? 'app-find' : undefined}>
      {box}
      <div className="app-sheet-list" aria-live="polite">
        {rows}
      </div>
    </div>
  )
}
