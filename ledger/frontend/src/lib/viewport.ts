import { useSyncExternalStore } from 'react'

/**
 * 넓은 화법을 쓰는 폭. 디자인 시스템의 기본값(1024)을 그대로 쓴다.
 * app.css의 미디어 쿼리와 같은 값이어야 한다.
 */
export const WIDE_QUERY = '(min-width: 1024px)'

function subscribe(listener: () => void): () => void {
  const media = window.matchMedia(WIDE_QUERY)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

/** 컴포넌트는 폭에 따라 스스로 바뀌지 않는다. 화면이 이 값으로 좁은 배치와 넓은 배치 가운데 하나를 그린다. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(WIDE_QUERY).matches)
}
