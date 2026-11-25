import type { ReactNode } from 'react'
import { externalHref, isKakaoInApp } from '../lib/external'

/**
 * 예약 사이트로 가는 링크. 현황판 화면을 덮지 않고 항상 따로 연다.
 * 보통 브라우저에서는 새 탭, 카카오톡 안에서는 휴대폰의 기본 브라우저로 연다.
 */
export function BookingLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const userAgent = navigator.userAgent
  if (isKakaoInApp(userAgent)) {
    return (
      <a className={className} href={externalHref(href, userAgent)}>
        {children}
      </a>
    )
  }
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}
