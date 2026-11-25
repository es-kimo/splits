/** 카카오톡 안에서 연 화면인지. 카카오톡은 링크를 자기 안의 브라우저로 연다. */
export function isKakaoInApp(userAgent: string): boolean {
  return /KAKAOTALK/i.test(userAgent)
}

/**
 * 바깥 사이트를 열 주소.
 * 카카오톡 안에서는 새 탭이 없어서 같은 화면이 덮인다. 이때는 휴대폰의 기본 브라우저로 넘기는 주소를 쓴다.
 * 그러면 현황판은 카카오톡에, 예약 사이트는 브라우저에 따로 남는다.
 */
export function externalHref(url: string, userAgent: string): string {
  return isKakaoInApp(userAgent) ? `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}` : url
}
