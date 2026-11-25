import { describe, expect, it } from 'vitest'
import { externalHref, isKakaoInApp } from './external'

const KAKAO_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S911N) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 KAKAOTALK 10.4.5'
const SAFARI_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'

describe('externalHref', () => {
  it('보통 브라우저에서는 주소를 그대로 쓴다', () => {
    expect(isKakaoInApp(SAFARI_UA)).toBe(false)
    expect(externalHref('https://example.org/book?court=3', SAFARI_UA)).toBe('https://example.org/book?court=3')
  })

  it('카카오톡 안에서는 기본 브라우저로 넘기는 주소로 감싼다', () => {
    expect(isKakaoInApp(KAKAO_UA)).toBe(true)
    expect(externalHref('https://example.org/book?court=3&d=1', KAKAO_UA)).toBe(
      'kakaotalk://web/openExternal?url=https%3A%2F%2Fexample.org%2Fbook%3Fcourt%3D3%26d%3D1',
    )
  })
})
