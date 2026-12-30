import { useTranslation } from 'react-i18next'
import React, { useEffect, useState } from 'react'
import { Navigate, useLocation, Outlet } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { PageLoader } from './Loading'
import { getUserProfile } from '../../services/api'

/**
 * ProtectedRoute — layout route that requires authentication.
 * Uses <Outlet /> so React Router nested children render correctly.
 * If not authenticated, redirects to /login and preserves the intended path.
 */
export function ProtectedRoute() {
  const { t } = useTranslation()
  const { isAuthenticated, loading } = useAuth()
  const location = useLocation()

  if (loading) return <PageLoader text={t('common.session')} />

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  // Render the matched child route via Outlet
  return <Outlet />
}

export function ProfileCompletionGate() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const location = useLocation()
  const isProfilePage = location.pathname === '/profile'
  const [status, setStatus] = useState({ userId: null, loading: true, complete: false, error: false })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (isProfilePage) return undefined

    let active = true
    const userId = user?.id
    setStatus({ userId, loading: true, complete: false, error: false })
    getUserProfile()
      .then((profile) => {
        if (active) setStatus({ userId, loading: false, complete: Boolean(profile.profileComplete), error: false })
      })
      .catch(() => {
        if (active) setStatus({ userId, loading: false, complete: false, error: true })
      })

    return () => { active = false }
  }, [isProfilePage, retry, user?.id])

  if (isProfilePage) return <Outlet />
  if (status.userId !== user?.id || status.loading) return <PageLoader text={t('common.checkingProfile')} />

  if (status.error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-50 px-6">
        <div className="max-w-md rounded-2xl bg-white border border-surface-200 p-6 text-center shadow-card">
          <h1 className="text-[17px] font-bold text-ink-900">{t('common.profileUnavailable')}</h1>
          <p className="text-[13px] text-ink-500 mt-2">{t('common.verifyProfile')}</p>
          <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-4 text-[13px] font-semibold text-brand-600 hover:underline">
            {t('common.retry')}
          </button>
        </div>
      </div>
    )
  }

  if (!status.complete) {
    return <Navigate to="/profile" state={{ from: location, onboarding: true }} replace />
  }

  return <Outlet />
}
