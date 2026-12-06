import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Activity, Loader2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

const COUNTRY_CODES = [
  { code: '+91',  flag: '🇮🇳', name: 'India' },
  { code: '+1',   flag: '🇺🇸', name: 'USA' },
  { code: '+44',  flag: '🇬🇧', name: 'UK' },
  { code: '+61',  flag: '🇦🇺', name: 'Australia' },
  { code: '+971', flag: '🇦🇪', name: 'UAE' },
]

function PasswordStrength({ password }) {
  const score = [/.{8,}/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(password)).length
  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong']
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
        {labels[score]}
      </span>
    </div>
  )
}

export default function Register() {
  const { register } = useAuth()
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

  function validate() {
    if (!name.trim())    return 'Full name is required.'
    if (!email.trim() || !/^[^@]+@[^@]+\.[^@]+$/.test(email)) return 'Enter a valid email address.'
    if (!mobile.trim() || !/^\d{7,15}$/.test(mobile)) return 'Enter a valid mobile number (digits only).'
    if (password.length < 8) return 'Password must be at least 8 characters.'
    if (password !== confirm) return 'Passwords do not match.'
    if (!agreed) return 'You must accept the Terms & Privacy Policy.'
    return null
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    const msg = validate()
    if (msg) { setError(msg); return }

    setLoading(true)
    try {
      await register({ name: name.trim(), email: email.trim(), mobile: mobile.trim(), country, password })
      setSuccess('Account created! Redirecting to dashboard…')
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
        <div className="flex items-center gap-2.5 mb-7">
          <div className="w-8 h-8 rounded-xl bg-brand-500 flex items-center justify-center">
            <Activity size={14} className="text-white" />
          </div>
          <div>
            <span className="text-[18px] font-bold text-brand-600 block leading-none">Swasthya Setu</span>
            <span className="text-[10px] font-medium text-ink-400 uppercase tracking-wide">AI-Powered Healthcare</span>
          </div>
        </div>

        <div className="mb-7">
          <h1 className="text-[26px] font-bold text-ink-900 leading-tight">Create your account</h1>
          <p className="text-[13px] text-ink-500 mt-1.5">Join Swasthya Setu for smarter, connected care</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-name">Full name</label>
              <input id="reg-name" className={soloInput} type="text" autoComplete="name"
                placeholder="Aarav Sharma" value={name} onChange={e => setName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-email">Email address</label>
              <input id="reg-email" className={soloInput} type="email" autoComplete="email"
                placeholder="aarav@example.com" value={email} onChange={e => setEmail(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-mobile">Mobile number</label>
            <div className={comboWrap}>
              <select id="reg-country"
                className="h-full px-3 bg-surface-50 border-r border-surface-300 outline-none text-[14px] text-ink-900 cursor-pointer"
                value={country} onChange={e => setCountry(e.target.value)} aria-label="Country code">
                {COUNTRY_CODES.map(c => (
                  <option key={c.code} value={c.code}>{c.flag} {c.code}</option>
                ))}
              </select>
              <input id="reg-mobile" className={comboInput} type="tel" autoComplete="tel"
                placeholder="9876543210" value={mobile} onChange={e => setMobile(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-password">Password</label>
              <div className={`relative ${comboWrap}`}>
                <input id="reg-password" className={`${comboInput} pr-12`}
                  type={showPass ? 'text' : 'password'} autoComplete="new-password"
                  placeholder="Create password" value={password} onChange={e => setPassword(e.target.value)} />
                <button type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 bg-transparent border-none cursor-pointer text-sm opacity-60 hover:opacity-100"
                  onClick={() => setShowPass(v => !v)} aria-label="Toggle password">
                  {showPass ? '🙈' : '👁️'}
                </button>
              </div>
              <PasswordStrength password={password} />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[13px] font-semibold text-ink-900" htmlFor="reg-confirm">Confirm password</label>
              <div className={`relative ${comboWrap}`}>
                <input id="reg-confirm" className={`${comboInput} pr-12`}
                  type={showConf ? 'text' : 'password'} autoComplete="new-password"
                  placeholder="Repeat password" value={confirm} onChange={e => setConfirm(e.target.value)} />
                <button type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 bg-transparent border-none cursor-pointer text-sm opacity-60 hover:opacity-100"
                  onClick={() => setShowConf(v => !v)} aria-label="Toggle confirm">
                  {showConf ? '🙈' : '👁️'}
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-[13px] text-ink-500 cursor-pointer leading-snug">
            <input id="reg-terms" type="checkbox" className="mt-0.5 w-4 h-4 flex-shrink-0 cursor-pointer accent-brand-500"
              checked={agreed} onChange={e => setAgreed(e.target.checked)} />
            <span>
              I agree to the{' '}
              <a href="#" className="text-brand-500 font-semibold hover:underline">Terms of Service</a>
              {' '}and{' '}
              <a href="#" className="text-brand-500 font-semibold hover:underline">Privacy Policy</a>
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
            {loading ? <Loader2 size={18} className="animate-spin" /> : 'Create Account'}
          </button>
        </form>

        <p className="text-center text-[13px] text-ink-500 mt-5">
          Already have an account?{' '}
          <Link to="/login" className="text-brand-500 font-semibold hover:underline">Sign in</Link>
        </p>
      </section>
    </main>
  )
}
