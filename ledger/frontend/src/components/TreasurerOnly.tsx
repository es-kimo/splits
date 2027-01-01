import { Button, EmptyState } from '@es-kimo/design-system'
import { CircleAlertIcon } from '@es-kimo/design-system/icons'
import type { ReactNode } from 'react'
import { session } from '../lib/session'

/** 임원 토큰을 지운다. 임원 문(AdminGate)이 PIN을 다시 묻고, 들어오면 보던 화면으로 돌아온다. */
export function reenterAsTreasurer(): void {
  session.setAdmin(null)
}

/**
 * 총무만 보는 자리에 임원 PIN으로 들어왔을 때. 무엇이 막혔는지 말하고 다시 들어가는 길을 준다.
 * [children]에는 이 자리가 무엇을 하는 곳인지 한 문장을 쓴다.
 */
export function TreasurerOnly({ children }: { children: ReactNode }) {
  return (
    <div className="app-empty">
      <EmptyState.Root>
        <EmptyState.Icon>
          <CircleAlertIcon />
        </EmptyState.Icon>
        <EmptyState.Title>총무 PIN으로 들어와야 해요</EmptyState.Title>
        <EmptyState.Description>{children}</EmptyState.Description>
        <EmptyState.Actions>
          <Button.Root variant="soft" onClick={reenterAsTreasurer}>
            총무 PIN으로 다시 들어가기
          </Button.Root>
        </EmptyState.Actions>
      </EmptyState.Root>
    </div>
  )
}
