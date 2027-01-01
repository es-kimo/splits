import { Button, EmptyState } from '@es-kimo/design-system'
import { ChevronLeftIcon, CircleAlertIcon } from '@es-kimo/design-system/icons'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface HeadProps {
  title: string
  /** 뒤로 갈 곳. 없으면 뒤로 가기 자리를 비운다. */
  back?: string
  /** 머리 끝의 버튼 하나(메뉴, 더하기). */
  end?: ReactNode
  /** 돌아갈 곳이 없는 홈. 이름을 왼쪽에 크게 쓴다. */
  root?: boolean
}

export function Head({ title, back, end, root = false }: HeadProps) {
  return (
    <header className="screen-head" data-root={root ? '' : undefined}>
      {back !== undefined && (
        <Button.Root
          render={<Link to={back} />}
          nativeButton={false}
          aria-label="뒤로"
          variant="ghost"
          tone="neutral"
          className="screen-icon-button app-head-start"
        >
          <ChevronLeftIcon />
        </Button.Root>
      )}
      <h1>{title}</h1>
      {end !== undefined && <div className="app-head-end">{end}</div>}
    </header>
  )
}

/** 화면 하나를 통째로 쓰는 안내. 불러오지 못했거나 링크가 틀렸을 때. */
export function Notice({
  title,
  children,
  action,
  tone = 'neutral',
}: {
  title: string
  children?: ReactNode
  action?: ReactNode
  tone?: 'neutral' | 'danger'
}) {
  return (
    <div className="screen">
      <main className="screen-body screen-center">
        <EmptyState.Root tone={tone}>
          <EmptyState.Icon>
            <CircleAlertIcon />
          </EmptyState.Icon>
          <EmptyState.Title>{title}</EmptyState.Title>
          {children && <EmptyState.Description>{children}</EmptyState.Description>}
          {action && <EmptyState.Actions>{action}</EmptyState.Actions>}
        </EmptyState.Root>
      </main>
    </div>
  )
}
