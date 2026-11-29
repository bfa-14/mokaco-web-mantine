import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { AuthContext } from './authContext'
import type { AuthContextValue } from './authContext'
import { tokenStorage } from './tokenStorage'
import { permissionCheck } from './fullAccess'
import * as authService from '../services/authService'
import { isGateError } from '../api/gateResponse'
import { isRateLimited } from '../api/refreshThrottle'
import type { LoginRequest, User } from '../types/auth'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)

  /**
   * "Initialising" means THERE IS A TOKEN AND WE ARE ASKING WHO IT BELONGS TO. With no token there
   * is nothing to ask and nothing to wait for, so this starts false and the very first paint is the
   * redirect to /login — no spinner, no flash of a shell that is about to be replaced.
   *
   * It was unconditionally true, which meant a fresh tab always painted the full-screen loader for
   * one frame before discovering there was nothing to restore. Computed lazily so sessionStorage is
   * read once, at mount, and never again on re-render.
   */
  const [isInitializing, setIsInitializing] = useState(
    () => tokenStorage.getAccessToken() !== null,
  )

  // On mount, restore the session if a token is already stored.
  useEffect(() => {
    let cancelled = false

    async function restoreSession() {
      // No token: return WITHOUT calling the API. This is the "fresh tab" path, and it must not
      // produce a single request — a 401 here is exactly the console noise this change removes.
      if (!tokenStorage.getAccessToken()) {
        setIsInitializing(false)
        return
      }
      let reloadingForGate = false
      try {
        const current = await authService.fetchCurrentUser()
        if (!cancelled) {
          setUser(current)
        }
      } catch (err) {
        // The Google sign-in gate's 401 says nothing about the token: the session is KEPT, so it is
        // still in this tab when Google lets the reload back in. While that reload is underway the
        // loader stays up — going to /login now could only change the address being reloaded.
        // A refresh the server only rate-limited (429, after the client has waited once) is not the
        // session ending either (QA3 SEC-6): the tokens stay, so a reload a minute later is signed in.
        if (isGateError(err)) reloadingForGate = err.data.reloading
        else if (!isRateLimited(err)) tokenStorage.clear()
      } finally {
        if (!cancelled && !reloadingForGate) {
          setIsInitializing(false)
        }
      }
    }

    void restoreSession()
    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async (credentials: LoginRequest) => {
    await authService.login(credentials)
    try {
      setUser(await authService.fetchCurrentUser())
    } catch {
      // Session is valid (tokens stored) even if /me is unavailable;
      // fall back to a minimal user derived from the submitted username.
      setUser({ username: credentials.username })
    }
  }, [])

  const logout = useCallback(async () => {
    await authService.logout()
    setUser(null)
  }, [])

  // A Set inside, so pages can ask this on every render without a linear scan each time.
  // An absent permissions array (the /me fallback path in login) yields an empty set,
  // which makes hasPermission fail closed — see AuthContextValue.hasPermission.
  // The Owner and the Admin (fullAccess from /me, script 126) pass every code, one /me did not list included.
  const hasPermission = useMemo(() => permissionCheck(user), [user])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isInitializing,
      hasPermission,
      login,
      logout,
    }),
    [user, isInitializing, hasPermission, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
