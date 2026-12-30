import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../context/AuthContext'
import { Bell, Check, Eye, Globe2, Lock, Save, SlidersHorizontal } from 'lucide-react'
import Card from '../components/common/Card'
import Button from '../components/common/Button'
import { useToast } from '../components/common/Toast'

function SettingToggle({ icon: Icon, title, description, checked, onChange }) {
  return (
    <label className="flex items-center justify-between gap-4 p-4 rounded-xl border border-surface-200 hover:bg-surface-50 cursor-pointer">
      <div className="flex items-start gap-3">
        <Icon size={17} className="text-brand-500 mt-0.5 flex-shrink-0" />
        <div>
          <p className="text-[13px] font-semibold text-ink-900">{title}</p>
          <p className="text-[12px] text-ink-500 mt-0.5 leading-relaxed">{description}</p>
        </div>
      </div>
      <span className={`relative w-10 h-6 rounded-full transition-colors flex-shrink-0 ${checked ? 'bg-brand-500' : 'bg-surface-300'}`}>
        <input type="checkbox" checked={checked} onChange={onChange} className="sr-only" />
        <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-5' : 'translate-x-1'}`} />
      </span>
    </label>
  )
}

export default function Settings() {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const storageKey = `swasthya_setu_settings_${user.id}`
  const [settings, setSettings] = useState(() => {
    const defaults = { emailUpdates: true, analysisAlerts: true, reminders: false, compactView: false, showHints: true }
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey))
      for (const key of Object.keys(defaults)) {
        if (typeof saved?.[key] === 'boolean') defaults[key] = saved[key]
      }
    } catch { /* Use defaults when storage is unavailable or invalid. */ }
    return defaults
  })
  const { toast } = useToast()

  const currentLang = i18n.language?.startsWith('hi') ? 'hi' : 'en'

  function toggle(name) {
    setSettings((current) => ({ ...current, [name]: !current[name] }))
  }

  function saveSettings(event) {
    event.preventDefault()
    try {
      localStorage.setItem(storageKey, JSON.stringify(settings))
    } catch {
      toast({ type: 'error', title: t('settings.saveFailed'), message: t('common.tryAgain') })
      return
    }
    toast({ type: 'success', title: t('settings.savedTitle'), message: t('settings.savedMsg') })
  }

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto">
      <div className="mb-8 flex items-start gap-3">
        <div className="w-11 h-11 rounded-xl bg-surface-100 border border-surface-200 flex items-center justify-center flex-shrink-0">
          <SlidersHorizontal size={21} className="text-ink-600" />
        </div>
        <div>
          <h1 className="text-[26px] font-extrabold text-ink-900 leading-tight">{t('settings.title')}</h1>
          <p className="text-[14px] text-ink-500 mt-1">{t('settings.subtitle')}</p>
        </div>
      </div>

      <form onSubmit={saveSettings} className="flex flex-col gap-6">
        <Card variant="bordered">
          <div className="flex items-center gap-2 mb-5">
            <Bell size={17} className="text-brand-500" />
            <div>
              <h2 className="text-[16px] font-bold text-ink-900">{t('settings.notificationsTitle')}</h2>
              <p className="text-[12px] text-ink-500 mt-1">{t('settings.notificationsDesc')}</p>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <SettingToggle icon={Bell} title={t('settings.analysisAlerts')} description={t('settings.analysisAlertsDesc')} checked={settings.analysisAlerts} onChange={() => toggle('analysisAlerts')} />
            <SettingToggle icon={Globe2} title={t('settings.emailUpdates')} description={t('settings.emailUpdatesDesc')} checked={settings.emailUpdates} onChange={() => toggle('emailUpdates')} />
            <SettingToggle icon={Check} title={t('settings.reminders')} description={t('settings.remindersDesc')} checked={settings.reminders} onChange={() => toggle('reminders')} />
          </div>
        </Card>

        <Card variant="bordered">
          <div className="flex items-center gap-2 mb-5">
            <Eye size={17} className="text-brand-500" />
            <div>
              <h2 className="text-[16px] font-bold text-ink-900">{t('settings.displayTitle')}</h2>
              <p className="text-[12px] text-ink-500 mt-1">{t('settings.displayDesc')}</p>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <SettingToggle icon={SlidersHorizontal} title={t('settings.compactView')} description={t('settings.compactViewDesc')} checked={settings.compactView} onChange={() => toggle('compactView')} />
            <SettingToggle icon={Eye} title={t('settings.showHints')} description={t('settings.showHintsDesc')} checked={settings.showHints} onChange={() => toggle('showHints')} />
            <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-surface-200">
              <div className="flex items-start gap-3">
                <Globe2 size={17} className="text-brand-500 mt-0.5" />
                <div>
                  <p className="text-[13px] font-semibold text-ink-900">{t('settings.language')}</p>
                  <p className="text-[12px] text-ink-500 mt-0.5">{t('settings.languageDesc')}</p>
                </div>
              </div>
              <select
                value={currentLang}
                onChange={(event) => i18n.changeLanguage(event.target.value)}
                className="h-9 px-3 rounded-lg border border-surface-200 bg-white text-[12px] text-ink-700 focus:outline-none focus:border-brand-500"
              >
                <option value="en">{t('settings.english')}</option>
                <option value="hi">{t('settings.hindi')}</option>
              </select>
            </div>
          </div>
        </Card>

        <Card variant="ghost">
          <div className="flex items-start gap-3">
            <Lock size={17} className="text-brand-500 mt-0.5 flex-shrink-0" />
            <div>
              <h2 className="text-[14px] font-bold text-ink-900">{t('settings.privacyTitle')}</h2>
              <p className="text-[12px] text-ink-500 leading-relaxed mt-1">{t('settings.privacyDesc')}</p>
            </div>
          </div>
        </Card>

        <div className="flex justify-end">
          <Button type="submit" leftIcon={<Save size={16} />}>{t('settings.save')}</Button>
        </div>
      </form>
    </div>
  )
}
