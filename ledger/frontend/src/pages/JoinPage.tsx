import { useEffect } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { session, useSession } from '../lib/session'

/** 카톡방 링크(/g/토큰)로 들어오는 곳. 토큰을 기기에 넣고 주소에서 지운다. */
export function JoinPage() {
  const { token } = useParams()
  const { clubToken } = useSession()

  useEffect(() => {
    if (token) session.setClubToken(token)
  }, [token])

  if (!token) return <Navigate to="/" replace />
  // 저장이 끝난 뒤에 넘어가야 이전 클럽의 토큰으로 첫 요청이 나가지 않는다.
  return clubToken === token ? <Navigate to="/" replace /> : null
}
