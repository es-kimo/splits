import { Nav } from '@es-kimo/design-system'
import { CalendarIcon, HouseIcon, ReceiptTextIcon, SettingsIcon, UsersIcon } from '@es-kimo/design-system/icons'
import { Link } from 'react-router-dom'

export type AdminTab = 'board' | 'sessions' | 'people' | 'ledger' | 'settings'

/** 임원 화면의 항목. 좁은 화면의 하단 탭과 넓은 화면의 왼쪽 내비게이션이 같은 항목을 같은 순서로 쓴다. */
export const ADMIN_NAV = [
  { id: 'board', to: '/admin', label: '현황', Icon: HouseIcon },
  { id: 'sessions', to: '/admin/sessions', label: '회차', Icon: CalendarIcon },
  { id: 'people', to: '/admin/people', label: '사람', Icon: UsersIcon },
  { id: 'ledger', to: '/admin/ledger', label: '장부', Icon: ReceiptTextIcon },
  { id: 'settings', to: '/admin/settings', label: '설정', Icon: SettingsIcon },
] as const

/** 임원 화면의 하단 탭. 발 자리에 둔다. */
export function AdminTabs({ current }: { current: AdminTab }) {
  return (
    <Nav.Root aria-label="임원 메뉴" className="screen-nav">
      <Nav.List>
        {ADMIN_NAV.map(({ id, to, label, Icon }) => (
          <Nav.Item key={id}>
            <Nav.Link render={<Link to={to} />} current={id === current}>
              <Icon />
              {label}
            </Nav.Link>
          </Nav.Item>
        ))}
      </Nav.List>
    </Nav.Root>
  )
}
