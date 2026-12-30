import React from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  LayoutDashboard,
  FileText,
  Scan,
  Brain,
  Stethoscope,
  Building2,
  History,
  User,
  Settings,
  ChevronLeft,
  ChevronRight,
  Activity,
} from 'lucide-react'

const navItems = [
  {
    groupKey: 'nav.groups.main',
    items: [
      { to: '/dashboard',          icon: LayoutDashboard, labelKey: 'nav.dashboard' },
    ],
  },
  {
    groupKey: 'nav.groups.analysis',
    items: [
      { to: '/medical-reports',    icon: FileText,        labelKey: 'nav.medicalReports' },
      { to: '/imaging',            icon: Scan,            labelKey: 'nav.imaging' },
      { to: '/brain-mri',          icon: Brain,           labelKey: 'nav.brainMRI' },
      { to: '/dermatology',        icon: Stethoscope,     labelKey: 'nav.dermatology' },
      { to: '/government-schemes', icon: Building2,       labelKey: 'nav.govtSchemes' },
    ],
  },
  {
    groupKey: 'nav.groups.account',
    items: [
      { to: '/history',            icon: History,         labelKey: 'nav.history' },
      { to: '/profile',            icon: User,            labelKey: 'nav.profile' },
      { to: '/settings',           icon: Settings,        labelKey: 'nav.settings' },
    ],
  },
]

export default function Sidebar({ collapsed, onToggle, onNavigate }) {
  const location = useLocation()
  const { t } = useTranslation()

  return (
    <aside
      style={{ width: collapsed ? 72 : 240 }}
      className="relative flex-shrink-0 flex flex-col bg-white border-r border-surface-200 h-screen overflow-hidden z-20 sidebar-transition"
    >
      {/* Logo area */}
      <div className="flex items-center gap-3 px-4 h-16 border-b border-surface-200 overflow-hidden flex-shrink-0">
        <div className="flex-shrink-0 w-9 h-9 rounded-xl bg-brand-500 flex items-center justify-center">
          <Activity size={18} className="text-white" />
        </div>
        {!collapsed && (
          <div className="overflow-hidden whitespace-nowrap">
            <span className="text-[15px] font-bold text-brand-600 tracking-tight">
              {t('common.appName')}
            </span>
            <p className="text-[10px] font-medium text-ink-400 uppercase tracking-wider mt-[-1px]">
              {t('common.tagline')}
            </p>
          </div>
        )}
      </div>

      {/* Nav groups */}
      <nav className="flex-1 overflow-y-auto py-4 scrollbar-thin">
        {navItems.map((group) => (
          <div key={group.groupKey} className="mb-4">
            {!collapsed && (
              <p className="px-4 mb-1 text-[10px] font-bold uppercase tracking-widest text-ink-300">
                {t(group.groupKey)}
              </p>
            )}

            {group.items.map(({ to, icon: Icon, labelKey }) => {
              const active = location.pathname === to
              const label = t(labelKey)
              return (
                <NavLink
                  key={to}
                  to={to}
                  onClick={onNavigate}
                  title={collapsed ? label : undefined}
                  className={[
                    'flex items-center gap-3 mx-2 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all duration-150 overflow-hidden',
                    active
                      ? 'bg-brand-50 text-brand-600'
                      : 'text-ink-500 hover:bg-surface-100 hover:text-ink-900',
                  ].join(' ')}
                >
                  <Icon
                    size={18}
                    className={`flex-shrink-0 ${active ? 'text-brand-500' : ''}`}
                  />
                  {!collapsed && (
                    <span className="overflow-hidden whitespace-nowrap">
                      {label}
                    </span>
                  )}

                  {/* Active indicator dot */}
                  {active && !collapsed && (
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-brand-500 flex-shrink-0" />
                  )}
                </NavLink>
              )
            })}
          </div>
        ))}
      </nav>

      {/* Collapse toggle */}
      <button
        onClick={onToggle}
        className="flex items-center justify-center h-12 border-t border-surface-200 text-ink-400 hover:text-ink-700 hover:bg-surface-50 transition-colors focus:outline-none"
        aria-label={collapsed ? t('common.expand') : t('common.collapse')}
      >
        {collapsed
          ? <ChevronRight size={18} />
          : <ChevronLeft size={18} />
        }
      </button>
    </aside>
  )
}
