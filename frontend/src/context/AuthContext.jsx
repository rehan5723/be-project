import i18n from '../i18n'
import React, { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { loginUser, logoutUser, registerUser, requestPasswordReset } from '../services/api'

/**
 * AuthContext — mock authentication state management.
 *
 * Persists session in localStorage so page refresh doesn't log the user out.
 * Replace the internals with real API calls when the backend is ready.
 */

const AuthContext = createContext(null)

const SESSION_KEY = 'swasthya_setu_session'

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    const session = raw ? JSON.parse(raw) : null
    return session?.user || session
  } catch {
    return null
  }
}

function saveSession(user, token) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ user, token }))
  } catch { /* ignore */ }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch { /* ignore */ }
}

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(() => loadSession())
  const [loading, setLoading] = useState(false)

  const isAuthenticated = Boolean(user)

  useEffect(() => {
    function syncSession(event) {
      if (event.key === SESSION_KEY) setUser(loadSession())
    }

    window.addEventListener('storage', syncSession)
    return () => window.removeEventListener('storage', syncSession)
  }, [])

  const login = useCallback(async ({ identifier, country, password }) => {
    if (!identifier?.trim() || !password?.trim()) {
      throw new Error(i18n.t('auth.credentials'))
    }

    setLoading(true)
    try {
      const response = await loginUser({ identifier: identifier.trim(), country, password })
      const sessionUser = response.user
      setUser(sessionUser)
      saveSession(sessionUser, response.token)
      return sessionUser
    } finally {
      setLoading(false)
    }
  }, [])

  const register = useCallback(async ({ name, email, mobile, country, password }) => {
    if (!name?.trim() || !email?.trim() || !mobile?.trim() || !password) {
      throw new Error(i18n.t('auth.required'))
    }

    setLoading(true)
    try {
      const response = await registerUser({ name: name.trim(), email: email.trim(), mobile, country, password })
      const sessionUser = response.user
      setUser(sessionUser)
      saveSession(sessionUser, response.token)
      return sessionUser
    } finally {
      setLoading(false)
    }
  }, [])

  const forgotPassword = useCallback(async ({ email }) => {
    if (!email?.trim()) throw new Error(i18n.t('auth.enterEmail'))
    return requestPasswordReset(email.trim())
  }, [])

  // ── Logout ──────────────────────────────────────────────
  const logout = useCallback(() => {
    // Start the authenticated request before clearing this browser's credentials.
    const pending = logoutUser()
    setUser(null)
    clearSession()
    return pending
  }, [])

  return (
    <AuthContext.Provider value={{ user, isAuthenticated, loading, login, register, forgotPassword, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>')
  return ctx
}
