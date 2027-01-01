import { Button, Spinner } from '@es-kimo/design-system'
import { createContext, useContext, type ReactNode } from 'react'
import { errorMessage, hasCode } from '../lib/api'
import { useClub } from '../lib/queries'
import { useSession } from '../lib/session'
import type { Club } from '../lib/types'
import { Notice } from './Screen'

const ClubContext = createContext<Club | null>(null)

export function useClubContext(): Club {
  const value = useContext(ClubContext)
  if (!value) throw new Error('ClubGate 안에서만 쓸 수 있어요.')
  return value
}

/** 클럽 링크로 들어온 사람에게만 안쪽 화면을 보여준다. */
export function ClubGate({ children }: { children: ReactNode }) {
  const { clubToken } = useSession()
  const query = useClub(clubToken !== null)

  if (clubToken === null) {
    return <Notice title="클럽 링크로 들어와 주세요">카톡방 공지에 올라온 링크를 누르면 바로 열려요.</Notice>
  }
  if (query.data) return <ClubContext.Provider value={query.data}>{children}</ClubContext.Provider>

  if (query.error) {
    if (hasCode(query.error, 'CLUB_TOKEN_INVALID')) {
      return (
        <Notice title="링크가 맞지 않아요" tone="danger">
          카톡방 공지의 링크를 다시 눌러 주세요.
        </Notice>
      )
    }
    return (
      <Notice
        title="불러오지 못했어요"
        tone="danger"
        action={
          <Button.Root variant="soft" onClick={() => void query.refetch()}>
            다시 시도
          </Button.Root>
        }
      >
        {errorMessage(query.error)}
      </Notice>
    )
  }
  return (
    <div className="screen">
      <main className="screen-body screen-center">
        <Spinner.Root size="lg" aria-label="불러오고 있어요" />
      </main>
    </div>
  )
}
