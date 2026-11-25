import { useCallback, useState } from 'react'
import { ApiError, errorMessage } from '../lib/api'
import { session } from '../lib/session'

/** 관리자 동작을 실행한다. 토큰이 만료됐으면 PIN 입력으로 돌려보낸다. */
export function useAdminAction() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    setPending(true)
    setError(null)
    try {
      return await action()
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'ADMIN_TOKEN_INVALID') session.setAdminToken(null)
      setError(errorMessage(caught))
      return undefined
    } finally {
      setPending(false)
    }
  }, [])

  return { run, pending, error }
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div className="note-box is-danger" role="alert">
      {message}
    </div>
  )
}
