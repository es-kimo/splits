import { Badge, Button, Separator, Skeleton, Table, Toggle, ToggleGroup, Toolbar } from '@es-kimo/design-system'
import { CopyIcon } from '@es-kimo/design-system/icons'
import { useState } from 'react'
import { useClubContext } from '../../../components/ClubGate'
import { useToast } from '../../../components/Toasts'
import { errorMessage, serverNow, type LedgerFilter } from '../../../lib/api'
import { copyText } from '../../../lib/clipboard'
import { shortDateLabel, tableDateLabel, todayInKst } from '../../../lib/dates'
import { groupNotice } from '../../../lib/ledgerText'
import { memberStateLabel, signedWon, won } from '../../../lib/money'
import { useLedgerAccounts } from '../../../lib/queries'
import type { LedgerAccount } from '../../../lib/types'
import { useWide } from '../../../lib/viewport'

const FILTERS: { value: LedgerFilter; label: string; title: string; empty: string }[] = [
  { value: 'due', label: '안 낸 사람', title: '안 낸 사람', empty: '안 낸 사람이 없어요. 지난 회차까지 모두 들어왔어요.' },
  { value: 'credit', label: '미리 낸 사람', title: '미리 낸 사람', empty: '미리 낸 사람이 없어요.' },
  { value: 'all', label: '전체', title: '전체 계정', empty: '아직 요금이 매겨진 사람이 없어요.' },
]

/** 단톡방에 올릴 안내 문구를 복사한다. 이름과 금액은 넣지 않고 인원 수와 계좌만 넣는다. */
export function GroupNoticeButton({ size }: { size: 'sm' | 'lg' }) {
  const club = useClubContext()
  const toast = useToast()
  const due = useLedgerAccounts('due')
  const copy = async () => {
    if (!due.data) return
    const text = groupNotice({ people: due.data.duePeople, account: club.account })
    toast((await copyText(text)) ? '단톡방 안내 문구를 복사했어요. 이름과 금액은 들어 있지 않아요.' : '복사하지 못했어요.')
  }
  return (
    <Button.Root variant="soft" size={size} disabled={!due.data} onClick={() => void copy()}>
      <CopyIcon />
      단톡방 안내 문구 복사
    </Button.Root>
  )
}

function MemberBadge({ account }: { account: Pick<LedgerAccount, 'memberState'> }) {
  const label = memberStateLabel(account.memberState)
  if (label === null) return null
  return (
    <Badge.Root size="sm" tone={account.memberState === 'EXPIRED' ? 'warning' : 'neutral'}>
      {label}
    </Badge.Root>
  )
}

/** 목록에서 그 계정을 한 줄로 설명한다. */
function accountMeta(account: LedgerAccount): string {
  return [
    account.note,
    account.dependents.length > 0 ? `${account.dependents.map((person) => person.name).join(', ')} 님 몫 포함` : null,
    account.oldestUnpaidOn ? `${shortDateLabel(account.oldestUnpaidOn)}부터` : null,
    account.lastPaidOn ? `마지막 입금 ${shortDateLabel(account.lastPaidOn)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** 미납. 위에 안 들어온 돈의 합과 사람 수를 쓰고, 많이 밀린 순서로 계정을 늘어놓는다. */
export function DueTab({ onOpen }: { onOpen: (personId: number) => void }) {
  const wide = useWide()
  const [filter, setFilter] = useState<LedgerFilter>('due')
  const accounts = useLedgerAccounts(filter)
  const data = accounts.data
  const rows = data?.accounts ?? []
  const current = FILTERS.find((item) => item.value === filter) ?? FILTERS[0]
  const wait = <Skeleton.Root variant="text" />
  const failed =
    accounts.error !== null && !data ? (
      <p className="app-note" role="alert">
        {errorMessage(accounts.error)}
      </p>
    ) : null
  const pick = (value: string[]) => value.length > 0 && setFilter(value[value.length - 1] as LedgerFilter)
  /** 줄 끝의 금액. 안 낸 사람 보기에서는 안 낸 돈, 나머지는 잔액. */
  const figure = (account: LedgerAccount) => (filter === 'due' ? won(account.due) : signedWon(account.balance))

  if (wide) {
    const today = todayInKst(serverNow())
    return (
      <>
        <div className="pc-summary">
          <div>
            <p className="screen-label">아직 안 들어온 돈</p>
            <p className="screen-figure">{data ? won(data.dueTotal) : wait}</p>
            <div className="screen-summary-foot">지난 회차까지 매겨진 요금 가운데 안 들어온 돈이에요.</div>
          </div>
          <Separator.Root orientation="vertical" />
          <div>
            <p className="screen-label">안 낸 사람</p>
            <p className="screen-figure">{data ? `${data.duePeople}명` : wait}</p>
            <div className="screen-summary-foot">안내는 한 사람씩 따로 해요.</div>
          </div>
          <Separator.Root orientation="vertical" />
          <div>
            <p className="screen-label">미리 받은 돈</p>
            <p className="screen-figure">{data ? won(data.creditTotal) : wait}</p>
            <div className="screen-summary-foot">다음 요금에서 먼저 빠져요.</div>
          </div>
        </div>
        <section className="pc-section">
          <Toolbar.Root aria-label="계정 도구" className="pc-tools">
            <ToggleGroup.Root size="sm" aria-label="보기" value={[filter]} onValueChange={pick}>
              {FILTERS.map((item) => (
                <Toolbar.Button key={item.value} render={<Toggle.Root value={item.value} />}>
                  {item.label}
                </Toolbar.Button>
              ))}
            </ToggleGroup.Root>
            {data && <span className="pc-history-count">{rows.length}명</span>}
          </Toolbar.Root>
          <Table.Root aria-label={current.title}>
            <Table.Header>
              <Table.Row>
                <Table.ColumnHeader>이름</Table.ColumnHeader>
                <Table.ColumnHeader>소속이나 별명</Table.ColumnHeader>
                <Table.ColumnHeader>같이 내는 사람</Table.ColumnHeader>
                <Table.ColumnHeader>밀린 날</Table.ColumnHeader>
                <Table.ColumnHeader>마지막 입금</Table.ColumnHeader>
                <Table.ColumnHeader align="end">안 낸 돈</Table.ColumnHeader>
                <Table.ColumnHeader align="end">잔액</Table.ColumnHeader>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {rows.map((account) => (
                <Table.Row key={account.personId}>
                  <Table.RowHeader>
                    <span className="app-name-cell">
                      <Table.RowTrigger onClick={() => onOpen(account.personId)}>{account.name}</Table.RowTrigger>
                      <MemberBadge account={account} />
                    </span>
                  </Table.RowHeader>
                  <Table.Cell>{account.note}</Table.Cell>
                  <Table.Cell>{account.dependents.map((person) => person.name).join(', ')}</Table.Cell>
                  <Table.Cell>{account.oldestUnpaidOn ? tableDateLabel(account.oldestUnpaidOn, today) : ''}</Table.Cell>
                  <Table.Cell>{account.lastPaidOn ? tableDateLabel(account.lastPaidOn, today) : ''}</Table.Cell>
                  <Table.Cell numeric>{account.due > 0 ? won(account.due) : ''}</Table.Cell>
                  <Table.Cell numeric>{signedWon(account.balance)}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
          {data && rows.length === 0 && <p className="app-note app-gap">{current.empty}</p>}
          {failed && <div className="app-gap">{failed}</div>}
        </section>
      </>
    )
  }

  return (
    <>
      <section className="screen-section">
        <p className="screen-label">아직 안 들어온 돈</p>
        <p className="screen-figure">{data ? won(data.dueTotal) : wait}</p>
        <div className="screen-summary-foot">
          {data ? `안 낸 사람 ${data.duePeople}명 · 미리 받은 돈 ${won(data.creditTotal)}` : wait}
        </div>
        <div className="screen-actions app-gap">
          <GroupNoticeButton size="lg" />
        </div>
      </section>
      <div className="screen-band" />
      <div className="screen-section-head">
        <h2>{current.title}</h2>
        {data && <span>{rows.length}명</span>}
      </div>
      <div className="app-search">
        <ToggleGroup.Root aria-label="보기" value={[filter]} onValueChange={pick}>
          {FILTERS.map((item) => (
            <Toggle.Root key={item.value} value={item.value}>
              {item.label}
            </Toggle.Root>
          ))}
        </ToggleGroup.Root>
      </div>
      <div className="screen-list">
        {failed && <div className="screen-row">{failed}</div>}
        {data && rows.length === 0 && (
          <div className="screen-row">
            <div className="screen-row-main">
              <div className="screen-row-meta">{current.empty}</div>
            </div>
          </div>
        )}
        {rows.map((account) => (
          <button
            key={account.personId}
            type="button"
            className="screen-row pc-row-button"
            onClick={() => onOpen(account.personId)}
          >
            <div className="screen-row-main">
              <div className="screen-row-title">
                {account.name}
                <MemberBadge account={account} />
              </div>
              {accountMeta(account) && <div className="screen-row-meta">{accountMeta(account)}</div>}
            </div>
            <div className="screen-amount">{figure(account)}</div>
          </button>
        ))}
      </div>
    </>
  )
}
