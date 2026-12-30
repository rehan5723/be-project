import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LogOut, Menu } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../components/common/Toast'
import LanguageSwitcher from '../components/common/LanguageSwitcher'

export default function TopNav({ onMenuToggle, pageTitle }) {
  const { user, logout } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { toast } = useToast()

  function handleLogout() {
    logout().catch(error => {
      if (error.status !== 401) toast({ type: 'warning', title: t('common.localLogoutOnly') })
    })
    navigate('/login')
  }

  const displayName = user?.name || t('common.user')
  const initials = displayName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()

  return (
    <header className="h-16 flex-shrink-0 flex items-center justify-between px-2 sm:px-6 bg-white border-b border-surface-200 z-10">
      {/* Left: hamburger (mobile) + page title */}
      <div className="flex items-center gap-3">
        <button
          onClick={onMenuToggle}
          className="lg:hidden p-2 rounded-lg text-ink-500 hover:bg-surface-100 transition-colors focus:outline-none"
          aria-label={t('common.menu')}
        >
          <Menu size={20} />
        </button>
        {pageTitle && (
          <span className="text-[15px] font-semibold text-ink-900 hidden sm:block">
            {pageTitle}
          </span>
        )}
      </div>

      {/* Language and account controls */}
      <div className="flex items-center gap-0 sm:gap-2">
        <LanguageSwitcher className="sm:mr-1" />

        <span className="w-px h-6 bg-surface-200 mx-1" />

        {/* User avatar */}
        <Link
          to="/profile"
          className="flex items-center gap-2.5 px-1 sm:px-3 py-1.5 rounded-xl hover:bg-surface-100 transition-colors group focus:outline-none"
          aria-label={t('common.profile')}
        >
          {/* Avatar initials */}
          <div className="w-8 h-8 rounded-full bg-brand-500 flex items-center justify-center flex-shrink-0">
            <span className="text-white text-[11px] font-bold">{initials}</span>
          </div>
          <div className="hidden sm:block text-left">
            <p className="text-[13px] font-semibold text-ink-900 leading-none">{displayName}</p>
            <p className="text-[11px] text-ink-400 mt-0.5">{t('common.patient')}</p>
          </div>
        </Link>

        {/* Logout */}
        <button
          onClick={handleLogout}
          className="p-2 rounded-lg text-ink-400 hover:bg-danger-50 hover:text-danger-500 transition-colors focus:outline-none"
          aria-label={t('common.signOut')}
          title={t('common.signOut')}
        >
          <LogOut size={18} />
        </button>
      </div>
    </header>
  )
}
