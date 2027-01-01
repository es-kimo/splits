/** 참석자가 이름을 찾을 때 필요한 글자 수. 링크만으로 명단 전체가 보이지 않게 한다. */
export const MIN_SELF_QUERY = 2

/** 공백을 모두 빼고 소문자로 맞춘다. "김 민수"와 "김민수"를 같은 검색어로 본다. */
export function normalizeQuery(query: string): string {
  return query.replace(/\s+/g, '').toLowerCase()
}

export function canSearch(query: string, min: number): boolean {
  return normalizeQuery(query).length >= min
}

/** 이름 앞뒤 공백을 지우고 사이 공백을 하나로 줄인다. */
export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

/** 같은 사람으로 볼 이름인지. 공백과 대소문자 차이는 무시한다. */
export function sameName(a: string, b: string): boolean {
  return normalizeQuery(a) === normalizeQuery(b)
}

/** 여러 줄로 붙여넣은 이름. 빈 줄을 버리고 같은 이름은 한 번만 남긴다. */
export function parseBulkNames(text: string): string[] {
  const seen = new Set<string>()
  const names: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const name = cleanName(line)
    const key = normalizeQuery(name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}
