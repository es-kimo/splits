import { describe, expect, it } from 'vitest'
import { canSearch, cleanName, normalizeQuery, parseBulkNames, sameName } from './search'

describe('검색어', () => {
  it('공백과 대소문자를 무시한다', () => {
    expect(normalizeQuery(' 가 람 ')).toBe('가람')
    expect(normalizeQuery('Dawn Kim')).toBe('dawnkim')
    expect(sameName('가 람', '가람')).toBe(true)
  })

  it('공백을 뺀 글자 수로 검색할 수 있는지 본다', () => {
    expect(canSearch('가', 2)).toBe(false)
    expect(canSearch('가 ', 2)).toBe(false)
    expect(canSearch('가람', 2)).toBe(true)
    expect(canSearch('가', 1)).toBe(true)
    expect(canSearch('  ', 1)).toBe(false)
  })
})

describe('이름 정리', () => {
  it('앞뒤 공백을 지우고 사이 공백을 하나로 줄인다', () => {
    expect(cleanName('  가람   한  ')).toBe('가람 한')
  })

  it('여러 줄에서 빈 줄과 같은 이름을 버린다', () => {
    expect(parseBulkNames('가람\n\n 나래 \r\n가 람\n다온')).toEqual(['가람', '나래', '다온'])
  })
})
