import { Breadcrumb, Nav } from '@es-kimo/design-system'
import { CheckIcon, ReceiptTextIcon } from '@es-kimo/design-system/icons'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ADMIN_NAV, type AdminTab } from './AdminTabs'
import { useClubContext } from './ClubGate'

/** 참석자 화면의 항목. 좁은 화면에서는 글자 링크로 오가던 두 곳이다. */
const ATTENDEE_NAV = [
  { id: 'checkin', to: '/', label: '체크인', Icon: CheckIcon },
  { id: 'me', to: '/me', label: '내 기록', Icon: ReceiptTextIcon },
] as const

export type AttendeeTab = (typeof ATTENDEE_NAV)[number]['id']

type ShellProps = (
  | { area: 'attendee'; current?: AttendeeTab }
  | { area: 'admin'; current: AdminTab }
) & {
  busy?: boolean
  children: ReactNode
}

/**
 * 넓은 화면의 틀. 왼쪽에 내비게이션, 그 옆에 왼쪽에서 시작해 1200에서 멈추는 내용(폭은 app.css).
 * 하단 탭과 발은 쓰지 않는다.
 */
export function Shell({ area, current, busy, children }: ShellProps) {
  const club = useClubContext()
  const items = area === 'admin' ? ADMIN_NAV : ATTENDEE_NAV
  return (
    <div className="screen pc">
      <Nav.Root aria-label={area === 'admin' ? '임원 메뉴' : '주 메뉴'} orientation="vertical">
        <Nav.Title>{club.name}</Nav.Title>
        {area === 'admin' && <Nav.Label id="nav-admin">임원</Nav.Label>}
        <Nav.List aria-labelledby={area === 'admin' ? 'nav-admin' : undefined}>
          {items.map(({ id, to, label, Icon }) => (
            <Nav.Item key={id}>
              <Nav.Link render={<Link to={to} />} current={id === current}>
                <Icon />
                {label}
              </Nav.Link>
            </Nav.Item>
          ))}
        </Nav.List>
      </Nav.Root>
      <main className="pc-main" aria-busy={busy}>
        <div className="pc-content">{children}</div>
      </main>
    </div>
  )
}

interface PcHeadProps {
  title: string
  /** 지나온 길. 화면 이름 바로 위에 둔다. */
  crumbs?: { label: string; to: string }[]
  /** 머리 오른쪽의 도구와 주 행동(sm). */
  children?: ReactNode
}

/** 넓은 화면의 머리. 왼쪽에 큰 화면 이름, 오른쪽에 도구와 주 행동. 아래 선이 없다. */
export function PcHead({ title, crumbs, children }: PcHeadProps) {
  return (
    <>
      {crumbs && (
        <Breadcrumb.Root aria-label="현재 위치">
          <Breadcrumb.List>
            {crumbs.map((crumb) => (
              <Breadcrumb.Item key={crumb.to}>
                <Breadcrumb.Link render={<Link to={crumb.to} />}>{crumb.label}</Breadcrumb.Link>
              </Breadcrumb.Item>
            ))}
            <Breadcrumb.Item>
              <Breadcrumb.Page>{title}</Breadcrumb.Page>
            </Breadcrumb.Item>
          </Breadcrumb.List>
        </Breadcrumb.Root>
      )}
      <header className="pc-head">
        <h1>{title}</h1>
        {children && <div className="pc-head-actions">{children}</div>}
      </header>
    </>
  )
}
