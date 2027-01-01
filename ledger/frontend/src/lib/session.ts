import { useSyncExternalStore } from 'react'

/** 임원 PIN으로 들어왔는지, 총무 PIN으로 들어왔는지. */
export type AdminRole = 'OFFICER' | 'TREASURER'

/**
 * 이 기기에 남기는 것: 클럽 링크의 토큰, 고른 사람, 임원 토큰과 그 토큰의 권한.
 * 카톡 안 브라우저와 크롬은 저장소가 따로라서, 각각 한 번씩 이름을 고르게 된다.
 */
export interface Session {
  clubToken: string | null
  personId: number | null
  adminToken: string | null
  /** 임원 토큰이 없으면 늘 null. 화면을 가리는 데만 쓰고, 막는 것은 서버가 한다. */
  adminRole: AdminRole | null
}

const KEYS = {
  clubToken: 'ledger.clubToken',
  personId: 'ledger.personId',
  adminToken: 'ledger.adminToken',
  adminRole: 'ledger.adminRole',
} as const

// 사생활 보호 모드에서는 localStorage가 예외를 던진다. 그때는 탭이 열려 있는 동안만 기억한다.
const memory = new Map<string, string>()

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return memory.get(key) ?? null
  }
}

function writeRaw(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    if (value === null) memory.delete(key)
    else memory.set(key, value)
  }
}

function load(): Session {
  const personId = Number(readRaw(KEYS.personId))
  const adminToken = readRaw(KEYS.adminToken)
  return {
    clubToken: readRaw(KEYS.clubToken),
    personId: Number.isInteger(personId) && personId > 0 ? personId : null,
    adminToken,
    // 권한을 모르는 옛 토큰은 임원으로 본다. 들어온 뒤 서버에 물어 맞춘다.
    adminRole: adminToken === null ? null : readRaw(KEYS.adminRole) === 'TREASURER' ? 'TREASURER' : 'OFFICER',
  }
}

let current: Session = load()
const listeners = new Set<() => void>()

function update(next: Session): void {
  current = next
  listeners.forEach((listener) => listener())
}

export const session = {
  get: (): Session => current,

  /** 다른 클럽의 링크로 들어오면 이전 클럽에서 고른 사람과 임원 토큰은 버린다. */
  setClubToken(clubToken: string): void {
    if (current.clubToken === clubToken) return
    writeRaw(KEYS.clubToken, clubToken)
    writeRaw(KEYS.personId, null)
    writeRaw(KEYS.adminToken, null)
    writeRaw(KEYS.adminRole, null)
    update({ clubToken, personId: null, adminToken: null, adminRole: null })
  },

  setPersonId(personId: number | null): void {
    if (current.personId === personId) return
    writeRaw(KEYS.personId, personId === null ? null : String(personId))
    update({ ...current, personId })
  },

  /** 임원으로 들어오거나(토큰과 권한) 나간다(null). */
  setAdmin(admin: { token: string; role: AdminRole } | null): void {
    if (admin === null && current.adminToken === null) return
    writeRaw(KEYS.adminToken, admin?.token ?? null)
    writeRaw(KEYS.adminRole, admin?.role ?? null)
    update({ ...current, adminToken: admin?.token ?? null, adminRole: admin?.role ?? null })
  },

  /** 서버가 알려 준 권한으로 맞춘다. 임원 토큰이 없으면 아무것도 하지 않는다. */
  setAdminRole(adminRole: AdminRole): void {
    if (current.adminToken === null || current.adminRole === adminRole) return
    writeRaw(KEYS.adminRole, adminRole)
    update({ ...current, adminRole })
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

export function useSession(): Session {
  return useSyncExternalStore(session.subscribe, session.get)
}
