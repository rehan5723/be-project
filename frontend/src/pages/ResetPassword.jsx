import { useLoadingToast } from '../components/common/Toast'
import React, { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Activity, Loader2 } from 'lucide-react'
import { resetPassword } from '../services/api'
import LanguageSwitcher from '../components/common/LanguageSwitcher'

export default function ResetPassword() {
  const [searchParams] = useSearchParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(false)
  useLoadingToast(loading, t('common.loading'))

  async function handleSubmit(event) {
    event.preventDefault()
    if (loading || status?.type === 'success') return
    setStatus(null)
    if (password.length < 8) return setStatus({ type: 'error', message: t('auth.reset.errorLength') })
    if (password !== confirm) return setStatus({ type: 'error', message: t('auth.reset.errorMatch') })
    if (!searchParams.get('token')) return setStatus({ type: 'error', message: t('auth.reset.errorToken') })

    setLoading(true)
    try {
      await resetPassword({ token: searchParams.get('token'), password })
      setStatus({ type: 'success', message: t('auth.reset.success') })
      setTimeout(() => navigate('/login'), 1200)
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-surface-50 px-6 py-10">
      <section className="w-full max-w-[460px] rounded-2xl bg-white px-8 py-9 border border-surface-200 shadow-card">
        <div className="flex items-center justify-between gap-2.5 mb-8">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-brand-500 flex items-center justify-center"><Activity size={14} className="text-white" /></div>
            <div><span className="text-[18px] font-bold text-brand-600 block leading-none">{t('common.appName')}</span><span className="text-[10px] text-ink-400 uppercase tracking-wide">{t('common.taglineFull')}</span></div>
          </div>
          <LanguageSwitcher />
        </div>
        <h1 className="text-[26px] font-bold text-ink-900">{t('auth.reset.title')}</h1>
        <p className="text-[13px] text-ink-500 mt-2 mb-7">{t('auth.reset.subtitle')}</p>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-900">{t('auth.reset.newPassword')}<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 px-4 rounded-xl border border-surface-300 outline-none font-normal focus:border-brand-500 focus:shadow-focus" /></label>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-900">{t('auth.reset.confirmPassword')}<input type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} className="h-12 px-4 rounded-xl border border-surface-300 outline-none font-normal focus:border-brand-500 focus:shadow-focus" /></label>
          {status && <p role={status.type === 'error' ? 'alert' : 'status'} className={`px-4 py-3 rounded-lg text-[13px] font-medium ${status.type === 'error' ? 'bg-danger-50 text-danger-700 border border-danger-border' : 'bg-success-50 text-success-700 border border-success-border'}`}>{status.message}</p>}
          <button type="submit" disabled={loading || status?.type === 'success'} className="h-12 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-70 transition-colors">{loading ? <Loader2 size={18} className="animate-spin" /> : t('auth.reset.submit')}</button>
        </form>
        <Link to="/login" className="block text-center mt-5 text-[13px] text-brand-500 font-semibold hover:underline">{t('common.backToSignIn')}</Link>
      </section>
    </main>
  )
}
