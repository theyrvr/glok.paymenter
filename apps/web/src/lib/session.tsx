import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, session } from './api'
import { forgetThisDevice } from './native'

export interface User { id: string; login: string; name: string | null; email: string | null; avatar_url: string | null }
export interface Org { id: string; name: string; slug: string; logo_url?: string | null; suspended?: boolean; role: 'owner' | 'admin' | 'developer' | 'finance' | 'member' | 'viewer'; created_at?: string }

interface SessionState {
  status: 'loading' | 'anonymous' | 'authenticated'
  user: User | null
  orgs: Org[]
  org: Org | null
  mode: 'test' | 'live'
  /** bumps whenever org/mode change so pages refetch */
  epoch: number
  setOrg: (id: string) => void
  setMode: (m: 'test' | 'live') => void
  refresh: () => Promise<void>
  logout: () => Promise<void>
}

const Ctx = createContext<SessionState>(null as any)
export const useSession = () => useContext(Ctx)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionState['status']>('loading')
  const [user, setUser] = useState<User | null>(null)
  const [orgs, setOrgs] = useState<Org[]>([])
  const [orgId, setOrgId] = useState<string | null>(session.org)
  const [mode, setModeState] = useState(session.mode)
  const [epoch, setEpoch] = useState(0)

  const refresh = useCallback(async () => {
    try {
      const me = await api<{ user: User; organizations: Org[] }>('/auth/me')
      setUser(me.user)
      setOrgs(me.organizations)
      const current = me.organizations.find((o) => o.id === session.org) ?? me.organizations[0]
      session.org = current?.id ?? null
      setOrgId(session.org)
      setStatus('authenticated')
    } catch {
      setStatus('anonymous')
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const value: SessionState = {
    status, user, orgs, mode, epoch,
    org: orgs.find((o) => o.id === orgId) ?? null,
    setOrg: (id) => { session.org = id; setOrgId(id); setEpoch((e) => e + 1) },
    setMode: (m) => { session.mode = m; setModeState(m); setEpoch((e) => e + 1) },
    refresh,
    // straight to the next page: marking the session anonymous first drew the sign-in screen for a moment (the panel
    // sends anonymous people there) before the page reload drew it again
    logout: async () => { await forgetThisDevice(); await api('/auth/logout', { method: 'POST' }).catch(() => null); session.org = null; location.replace('/') },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
