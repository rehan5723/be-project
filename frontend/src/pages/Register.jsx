import { useLoadingToast } from '../components/common/Toast'
import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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

function PasswordStrength({ password }) {
  const { t } = useTranslation()
  const score = [/.{8,}/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(password)).length
  const colors = ['', '#ef4444', '#f59e0b', '#3b82f6', '#22c55e']
  if (!password) return null
  return (
    <div className="flex items-center gap-2 mt-1.5">
      <div className="flex gap-1 flex-1">
        {[1, 2, 3, 4].map(n => (
          <div
            key={n}
            className="flex-1 h-1 rounded-full transition-colors duration-300"
            style={{ background: n <= score ? colors[score] : 'rgba(0,0,0,0.08)' }}
          />
        ))}
      </div>
      <span className="text-[11px] font-semibold min-w-[40px]" style={{ color: colors[score] }}>
        {score > 0 ? t(`auth.register.strength.${score}`) : ''}
      </span>
    </div>
  )
}

export default function Register() {
  const { register } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()

  const [name, setName]         = useState('')
  const [email, setEmail]       = useState('')
  const [mobile, setMobile]     = useState('')
  const [country, setCountry]   = useState('+91')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm]   = useState('')
  const [showPass, setShowPass] = useState(false)
  const [showConf, setShowConf] = useState(false)
  const [agreed, setAgreed]     = useState(false)
  const [error, setError]       = useState(null)
  const [success, setSuccess]   = useState(null)
  const [loading, setLoading]   = useState(false)
  useLoadingToast(loading, t('common.loading'))

  function validate() {
    if (!name.trim())    return t('auth.register.errors.name')
    if (!email.trim() || !/^[^@]+@[^@]+\.[^@]+$/.test(email)) return t('auth.register.errors.email')
    if (!mobile.trim() || !/^\d{7,15}$/.test(mobile)) return t('auth.register.errors.mobile')
    if (password.length < 8) return t('auth.register.errors.passwordLength')
    if (password !== confirm) return t('auth.register.errors.passwordMatch')
    if (!agreed) return t('auth.register.errors.terms')
    return null
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (loading) return
    setError(null)
    const msg = validate()
    if (msg) { setError(msg); return }

    setLoading(true)
    try {
      await register({ name: name.trim(), email: email.trim(), mobile: mobile.trim(), country, password })
      setSuccess(t('auth.register.success'))
      setTimeout(() => navigate('/dashboard'), 1000)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const comboWrap  = 'flex items-stretch h-12 border border-surface-300 rounded-xl overflow-hidden bg-white focus-within:border-brand-500 focus-within:shadow-focus'
  const comboInput = 'flex-1 h-full px-4 border-none outline-none text-[14px] text-ink-900 bg-transparent placeholder-ink-300'
  const soloInput  = 'h-12 w-full px-4 border border-surface-300 rounded-xl outline-none text-[14px] text-ink-900 bg-white placeholder-ink-300 focus:border-brand-500 focus-within:shadow-focus'

  return (
    <main className="min-h-screen flex items-center justify-center bg-surface-50 px-6 py-10">
      <section className="w-full max-w-[540px] rounded-2xl bg-white px-8 py-9 border border-surface-200 shadow-card">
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
          <h1 className="text-[26px] font-bold text-ink-900 leading-tight">{t('auth.register.title')}</h1>
          <p className="text-[13px] text-ink-500 mt-1.5">{t('auth.register.subtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-name">{t('auth.register.nameLabel')}</label>
              <input id="reg-name" className={soloInput} type="text" autoComplete="name"
                placeholder={t('auth.register.namePlaceholder')} value={name} onChange={e => setName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-email">{t('auth.register.emailLabel')}</label>
              <input id="reg-email" className={soloInput} type="email" autoComplete="email"
                placeholder={t('auth.register.emailPlaceholder')} value={email} onChange={e => setEmail(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-mobile">{t('auth.register.mobileLabel')}</label>
            <div className={comboWrap}>
              <select id="reg-country"
                className="h-full px-3 bg-surface-50 border-r border-surface-300 outline-none text-[14px] text-ink-900 cursor-pointer"
                value={country} onChange={e => setCountry(e.target.value)} aria-label={t('auth.countryCode')}>
                {COUNTRY_CODES.map(c => (
                  <option key={c.code} value={c.code}>{c.flag} {c.code}</option>
                ))}
              </select>
              <input id="reg-mobile" className={comboInput} type="tel" autoComplete="tel"
                placeholder={t('auth.register.mobilePlaceholder')} value={mobile} onChange={e => setMobile(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-password">{t('auth.register.passwordLabel')}</label>
              <div className={`relative ${comboWrap}`}>
                <input id="reg-password" className={`${comboInput} pr-12`}
                  type={showPass ? 'text' : 'password'} autoComplete="new-password"
                  placeholder={t('auth.register.passwordPlaceholder')} value={password} onChange={e => setPassword(e.target.value)} />
                <button type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 bg-transparent border-none cursor-pointer text-sm opacity-60 hover:opacity-100"
                  onClick={() => setShowPass(v => !v)} aria-label={t('auth.toggle')}>
                  {showPass ? '🙈' : '👁️'}
                </button>
              </div>
              <PasswordStrength password={password} />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-confirm">{t('auth.register.confirmLabel')}</label>
              <div className={`relative ${comboWrap}`}>
                <input id="reg-confirm" className={`${comboInput} pr-12`}
                  type={showConf ? 'text' : 'password'} autoComplete="new-password"
                  placeholder={t('auth.register.confirmPlaceholder')} value={confirm} onChange={e => setConfirm(e.target.value)} />
                <button type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 bg-transparent border-none cursor-pointer text-sm opacity-60 hover:opacity-100"
                  onClick={() => setShowConf(v => !v)} aria-label={t('auth.toggleConfirm')}>
                  {showConf ? '🙈' : '👁️'}
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-[13px] text-ink-500 cursor-pointer leading-snug">
            <input id="reg-terms" type="checkbox" className="mt-0.5 w-4 h-4 flex-shrink-0 cursor-pointer accent-brand-500"
              checked={agreed} onChange={e => setAgreed(e.target.checked)} />
            <span>
              {t('auth.register.agreePrefix')}{' '}
              <a href="#" className="text-brand-500 font-semibold hover:underline">{t('auth.register.terms')}</a>
              {' '}{t('auth.register.and')}{' '}
              <a href="#" className="text-brand-500 font-semibold hover:underline">{t('auth.register.privacy')}</a>
            </span>
          </label>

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
            id="register-submit"
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-[15px] font-semibold cursor-pointer flex items-center justify-center gap-2 transition-colors disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {loading ? <Loader2 size={18} className="animate-spin" /> : t('auth.register.submit')}
          </button>
        </form>

        <p className="text-center text-[13px] text-ink-500 mt-5">
          {t('auth.register.hasAccount')}{' '}
          <Link to="/login" className="text-brand-500 font-semibold hover:underline">{t('common.signIn')}</Link>
        </p>
      </section>
    </main>
  )
}
