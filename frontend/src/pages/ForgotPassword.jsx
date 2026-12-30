import { useLoadingToast } from '../components/common/Toast'
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Activity, Mail, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import LanguageSwitcher from '../components/common/LanguageSwitcher'

export default function ForgotPassword() {
  const { forgotPassword } = useAuth()
  const { t } = useTranslation()

  const [email, setEmail]     = useState('')
  const [loading, setLoading] = useState(false)
  useLoadingToast(loading, t('common.loading'))
  const [error, setError]     = useState(null)
  const [sent, setSent]       = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (loading) return
    setError(null)

    if (!email.trim() || !/^[^@]+@[^@]+\.[^@]+$/.test(email)) {
      setError(t('auth.forgot.invalidEmail'))
      return
    }

    setLoading(true)
    try {
      await forgotPassword({ email: email.trim() })
      setSent(true)
    } catch (err) {
      setError(err.message || t('auth.forgot.genericError'))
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

        {sent ? (
          <div className="flex flex-col items-center text-center py-2">
            <div className="w-14 h-14 rounded-full bg-success-50 border border-success-border flex items-center justify-center mb-4">
              <CheckCircle2 size={28} className="text-success-500" />
            </div>
            <h1 className="text-[22px] font-bold text-ink-900 mb-2">{t('auth.forgot.sentTitle')}</h1>
            <p className="text-[14px] text-ink-500 leading-relaxed mb-6">
              {t('auth.forgot.sentDesc', { email })}
            </p>
            <div className="flex flex-col gap-2 w-full">
              <Link
                to="/login"
                className="w-full h-12 rounded-xl flex items-center justify-center bg-brand-500 hover:bg-brand-600 text-white font-semibold text-[14px] transition-colors"
              >
                {t('common.backToSignIn')}
              </Link>
              <button
                onClick={() => { setSent(false); setEmail('') }}
                className="text-[13px] text-ink-400 hover:text-ink-700 transition-colors mt-1"
              >
                {t('auth.forgot.tryAnother')}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-[13px] text-ink-500 hover:text-ink-900 transition-colors mb-5"
            >
              <ArrowLeft size={14} />
              {t('common.backToSignIn')}
            </Link>

            <div className="mb-6">
              <h1 className="text-[24px] font-bold text-ink-900 leading-tight">{t('auth.forgot.title')}</h1>
              <p className="text-[13px] text-ink-500 mt-1.5 leading-relaxed">
                {t('auth.forgot.subtitle')}
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="forgot-email" className="text-[13px] font-semibold text-ink-900">
                  {t('auth.forgot.emailLabel')}
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-300 pointer-events-none" />
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    placeholder={t('auth.forgot.emailPlaceholder')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-12 w-full pl-11 pr-4 border border-surface-300 rounded-xl outline-none text-[14px] text-ink-900 bg-white placeholder-ink-300 focus:border-brand-500 focus:shadow-focus"
                  />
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

              <button
                type="submit"
                disabled={loading}
                className="h-12 w-full rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-[15px] font-semibold cursor-pointer flex items-center justify-center gap-2 transition-colors disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : t('auth.forgot.submit')}
              </button>

              <p className="text-center text-[13px] text-ink-500">
                {t('auth.forgot.remember')}{' '}
                <Link to="/login" className="text-brand-500 font-semibold hover:underline">
                  {t('common.signIn')}
                </Link>
              </p>
            </form>
          </div>
        )}
      </section>
    </main>
  )
}
