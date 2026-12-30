import { useLoadingToast } from '../components/common/Toast'
import React, { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Activity, Loader2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import LanguageSwitcher from '../components/common/LanguageSwitcher'

const COUNTRY_CODES = [
  { code: '+91',  flag: '🇮🇳', name: 'India' },
  { code: '+1',   flag: '🇺🇸', name: 'USA' },
  { code: '+44',  flag: '🇬🇧', name: 'UK' },
  { code: '+61',  flag: '🇦🇺', name: 'Australia' },
  { code: '+971', flag: '🇦🇪', name: 'UAE' },
]

export default function Login() {
  const { login } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword]     = useState('')
  const [country, setCountry]       = useState('+91')
  const [showPass, setShowPass]     = useState(false)
  const [error, setError]           = useState(null)
  const [success, setSuccess]       = useState(null)
  const [loading, setLoading]       = useState(false)
  useLoadingToast(loading, t('common.loading'))

  const from = location.state?.from?.pathname || '/dashboard'

  async function handleSubmit(e) {
    e.preventDefault()
    if (loading) return
    setError(null)

    if (!identifier.trim()) { setError(t('auth.login.errorIdentifier')); return }
    if (!password.trim())   { setError(t('auth.login.errorPassword')); return }

    setLoading(true)
    try {
      await login({ identifier: identifier.trim(), country, password })
      setSuccess(t('auth.login.success'))
      setTimeout(() => navigate(from, { replace: true }), 900)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-surface-50 px-6 py-10">
      <section className="w-full max-w-[460px] rounded-2xl bg-white px-8 py-9 border border-surface-200 shadow-card">
        <div className="flex items-center justify-between gap-2.5 mb-7">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-brand-500 flex items-center justify-center">
              <Activity size={14} className="text-white" />
            </div>
            <div>
              <span className="text-[18px] font-bold text-brand-600 block leading-none">{t('common.appName')}</span>
              <span className="text-[10px] font-medium text-ink-400 uppercase tracking-wide">{t('common.taglineFull')}</span>
            </div>
          </div>
          <LanguageSwitcher />
        </div>

        <div className="mb-7">
          <h1 className="text-[26px] font-bold text-ink-900 leading-tight">{t('auth.login.title')}</h1>
          <p className="text-[13px] text-ink-500 mt-1.5">{t('auth.login.subtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-semibold text-ink-900" htmlFor="login-identifier">
              {t('auth.login.identifierLabel')}
            </label>
            <div className="flex items-stretch h-12 border border-surface-300 rounded-xl overflow-hidden bg-white focus-within:border-brand-500 focus-within:shadow-focus">
              <select
                id="login-country"
                className="h-full px-3 bg-surface-50 border-r border-surface-300 outline-none text-[14px] text-ink-900 cursor-pointer"
                value={country}
                onChange={e => setCountry(e.target.value)}
                aria-label={t('auth.countryCode')}
              >
                {COUNTRY_CODES.map(c => (
                  <option key={c.code} value={c.code}>{c.flag} {c.code}</option>
                ))}
              </select>
              <input
                id="login-identifier"
                className="flex-1 h-full px-4 border-none outline-none text-[14px] text-ink-900 bg-transparent placeholder-ink-300"
                type="text"
                autoComplete="username"
                placeholder={t('auth.login.identifierPlaceholder')}
                value={identifier}
                onChange={e => setIdentifier(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="login-password">
                {t('auth.login.passwordLabel')}
              </label>
              <Link
                to="/forgot-password"
                className="text-[12px] text-brand-500 font-medium hover:underline"
              >
                {t('auth.login.forgotPassword')}
              </Link>
            </div>
            <div className="relative flex items-stretch h-12 border border-surface-300 rounded-xl overflow-hidden bg-white focus-within:border-brand-500 focus-within:shadow-focus">
              <input
                id="login-password"
                className="flex-1 h-full px-4 pr-12 border-none outline-none text-[14px] text-ink-900 bg-transparent placeholder-ink-300"
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder={t('auth.login.passwordPlaceholder')}
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 bg-transparent border-none cursor-pointer text-base opacity-60 hover:opacity-100"
                onClick={() => setShowPass(v => !v)}
                aria-label={showPass ? t('auth.hide') : t('auth.show')}
              >
                {showPass ? '🙈' : '👁️'}
              </button>
            </div>
          </div>

          {error && (
            <div
              className="px-4 py-3 rounded-lg text-[13px] font-medium bg-danger-50 text-danger-700 border border-danger-border"
              role="alert"
            >
              {error}
            </div>
          )}
          {success && (
            <div
              className="px-4 py-3 rounded-lg text-[13px] font-medium bg-success-50 text-success-700 border border-success-border"
              role="status"
            >
              {success}
            </div>
          )}

          <button
            id="login-submit"
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-[15px] font-semibold cursor-pointer flex items-center justify-center gap-2 transition-colors disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {loading ? <Loader2 size={18} className="animate-spin" /> : t('auth.login.submit')}
          </button>
        </form>

        <p className="text-center text-[13px] text-ink-500 mt-6">
          {t('auth.login.noAccount')}{' '}
          <Link to="/register" className="text-brand-500 font-semibold hover:underline">
            {t('auth.login.createOne')}
          </Link>
        </p>
      </section>
    </main>
  )
}
