import { Tabs } from '@es-kimo/design-system'
import { useSearchParams } from 'react-router-dom'
import { AdminTabs } from '../../components/AdminTabs'
import { Head } from '../../components/Screen'
import { PcHead, Shell } from '../../components/Shell'
import { useSession } from '../../lib/session'
import { useWide } from '../../lib/viewport'
import { BankTab, BankUpload } from './ledger/BankTab'
import { DueTab, GroupNoticeButton } from './ledger/DueTab'
import { StatementSheet } from './ledger/StatementSheet'
import { SummaryTab } from './ledger/SummaryTab'

type LedgerTab = 'due' | 'bank' | 'summary'

function parseTab(value: string | null): LedgerTab {
  return value === 'bank' || value === 'summary' ? value : 'due'
}

/**
 * 장부. 누가 덜 냈는지(미납), 통장 거래를 누구 돈으로 볼지(통장), 한 달의 돈이 맞는지(정산).
 * 보는 자리와 열어 둔 계정은 주소에 남겨서, 사람 화면의 "장부 보기"가 바로 그 계정을 연다.
 */
export function LedgerPage() {
  const wide = useWide()
  const treasurer = useSession().adminRole === 'TREASURER'
  const [params, setParams] = useSearchParams()
  const tab = parseTab(params.get('tab'))
  const personParam = Number(params.get('person'))
  const personId = Number.isInteger(personParam) && personParam > 0 ? personParam : null

  const change = (edit: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params)
    edit(next)
    setParams(next, { replace: true })
  }
  const setTab = (next: LedgerTab) => change((search) => (next === 'due' ? search.delete('tab') : search.set('tab', next)))
  const openStatement = (id: number | null) =>
    change((search) => (id === null ? search.delete('person') : search.set('person', String(id))))

  const list = (
    <Tabs.List aria-label="장부 보기">
      <Tabs.Tab value="due">미납</Tabs.Tab>
      <Tabs.Tab value="bank">통장</Tabs.Tab>
      <Tabs.Tab value="summary">정산</Tabs.Tab>
      <Tabs.Indicator />
    </Tabs.List>
  )
  const panels = (
    <>
      <Tabs.Panel value="due" className="app-tab-panel">
        <DueTab onOpen={openStatement} />
      </Tabs.Panel>
      <Tabs.Panel value="bank" className="app-tab-panel">
        <BankTab />
      </Tabs.Panel>
      <Tabs.Panel value="summary" className="app-tab-panel">
        <SummaryTab onShowBank={() => setTab('bank')} />
      </Tabs.Panel>
    </>
  )
  const sheet = <StatementSheet personId={personId} onClose={() => openStatement(null)} />

  if (wide) {
    return (
      <Shell area="admin" current="ledger">
        <PcHead title="장부">
          {tab === 'due' && <GroupNoticeButton size="sm" />}
          {tab === 'bank' && treasurer && <BankUpload size="sm" />}
        </PcHead>
        <Tabs.Root value={tab} onValueChange={(value) => setTab(parseTab(String(value)))}>
          {list}
          {panels}
        </Tabs.Root>
        {sheet}
      </Shell>
    )
  }
  return (
    <div className="screen">
      <Head title="장부" />
      <main className="screen-body">
        <Tabs.Root className="app-tabs" value={tab} onValueChange={(value) => setTab(parseTab(String(value)))}>
          <div className="screen-tabs">{list}</div>
          {panels}
        </Tabs.Root>
      </main>
      <AdminTabs current="ledger" />
      {sheet}
    </div>
  )
}
