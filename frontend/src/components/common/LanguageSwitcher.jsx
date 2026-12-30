import React from 'react'
import { useTranslation } from 'react-i18next'

export default function LanguageSwitcher({ className = '' }) {
  const { t, i18n } = useTranslation()
  const current = i18n.language?.startsWith('hi') ? 'hi' : 'en'

  return (
    <div
      className={`inline-flex items-center rounded-xl border border-surface-200 bg-surface-50 p-0.5 text-[12px] font-semibold ${className}`}
      role="group"
      aria-label={t('common.selector')}
    >
      <button
        type="button"
        onClick={() => i18n.changeLanguage('en')}
        className={`px-2.5 py-1 rounded-lg transition-colors ${
          current === 'en'
            ? 'bg-white text-brand-600 shadow-sm'
            : 'text-ink-500 hover:text-ink-900'
        }`}
        aria-pressed={current === 'en'}
      >
        English
      </button>
      <button
        type="button"
        onClick={() => i18n.changeLanguage('hi')}
        className={`px-2.5 py-1 rounded-lg transition-colors ${
          current === 'hi'
            ? 'bg-white text-brand-600 shadow-sm'
            : 'text-ink-500 hover:text-ink-900'
        }`}
        aria-pressed={current === 'hi'}
      >
        हिन्दी
      </button>
    </div>
  )
}
