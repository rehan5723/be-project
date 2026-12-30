import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en.json'
import hi from './locales/hi.json'

export const LANGUAGE_STORAGE_KEY = 'swasthya_setu_lang'

function getSavedLanguage() {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY)
    return saved === 'hi' || saved === 'en' ? saved : 'en'
  } catch {
    return 'en'
  }
}

const initialLanguage = getSavedLanguage()

i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      hi: { translation: hi },
    },
    lng: initialLanguage,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
  })

if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLanguage
  document.title = i18n.t('common.appName')
}

i18n.on('languageChanged', (lng) => {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lng)
  } catch { /* ignore */ }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng
  }
})

export default i18n
