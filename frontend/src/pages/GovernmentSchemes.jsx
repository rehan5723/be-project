import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  FileText,
  Filter,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react'
import Card from '../components/common/Card'
import Badge from '../components/common/Badge'
import Button from '../components/common/Button'
import { getGovernmentSchemes } from '../services/api'
import en from '../locales/en.json'

// Match source text exactly so changed benefits or eligibility never show stale translations.
const catalogKeys = new Map(Object.entries(en.schemes.catalog).map(([key, text]) => [text, 'schemes.catalog.' + key]))
for (const key of ['nationwide', 'maharashtra', 'karnataka', 'tamilNadu']) {
  catalogKeys.set(en.schemes[key], 'schemes.' + key)
}

function schemeText(text, t) {
  const key = catalogKeys.get(text)
  return key ? t(key) : text
}

const CATEGORIES = [
  { value: 'all', labelKey: 'schemes.allCategories' },
  { value: 'hospitalisation', labelKey: 'schemes.hospitalisation' },
  { value: 'insurance', labelKey: 'schemes.insurance' },
  { value: 'financial_aid', labelKey: 'schemes.financialAid' },
  { value: 'state_scheme', labelKey: 'schemes.stateSchemes' },
]

function SchemeCard({ scheme, expanded, onToggle }) {
  const { t } = useTranslation()
  return (
    <Card variant="bordered" className={expanded ? 'border-amber-300 shadow-card-hover' : ''}>
      <button type="button" onClick={onToggle} className="w-full text-left focus:outline-none">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center flex-shrink-0"><Building2 size={18} className="text-amber-600" /></div>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-[15px] font-bold text-ink-900">{schemeText(scheme.name, t)}</h2><Badge variant={scheme.states === 'All India' ? 'brand' : 'moderate'} size="sm">{schemeText(scheme.states, t)}</Badge></div><p className="text-[12px] text-ink-500 mt-1">{schemeText(scheme.department, t)}</p></div>
          <span className="text-[12px] font-semibold text-amber-600 flex-shrink-0">{expanded ? t('schemes.hide') : t('schemes.details')}</span>
        </div>
        <p className="text-[13px] text-ink-600 leading-relaxed mt-4">{schemeText(scheme.description, t)}</p>
        <div className="flex flex-wrap gap-2 mt-4">{scheme.benefits.slice(0, 3).map((benefit) => <span key={benefit} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-600 bg-surface-50 border border-surface-200 rounded-full px-2.5 py-1"><CheckCircle2 size={12} className="text-success-500" />{schemeText(benefit, t)}</span>)}</div>
      </button>
      {expanded && <div className="mt-5 pt-5 border-t border-surface-200 grid grid-cols-1 md:grid-cols-3 gap-5"><div><div className="flex items-center gap-2 mb-2"><Users size={15} className="text-amber-600" /><h3 className="text-[12px] font-bold uppercase tracking-wide text-ink-500">{t('schemes.eligibility')}</h3></div><ul className="flex flex-col gap-2">{scheme.eligibility.map((item) => <li key={item} className="text-[12px] text-ink-600 flex items-start gap-2"><span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 flex-shrink-0" />{schemeText(item, t)}</li>)}</ul></div><div><div className="flex items-center gap-2 mb-2"><FileText size={15} className="text-amber-600" /><h3 className="text-[12px] font-bold uppercase tracking-wide text-ink-500">{t('schemes.documents')}</h3></div><ul className="flex flex-col gap-2">{scheme.documents.map((item) => <li key={item} className="text-[12px] text-ink-600 flex items-start gap-2"><span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 flex-shrink-0" />{schemeText(item, t)}</li>)}</ul></div><div><div className="flex items-center gap-2 mb-2"><ClipboardList size={15} className="text-amber-600" /><h3 className="text-[12px] font-bold uppercase tracking-wide text-ink-500">{t('schemes.apply')}</h3></div><p className="text-[12px] text-ink-600 leading-relaxed">{schemeText(scheme.applicationInfo, t)}</p><a href={scheme.officialUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 mt-4 text-[12px] font-semibold text-brand-500 hover:underline">{t('schemes.visit')} <ArrowUpRight size={13} /></a></div></div>}
    </Card>
  )
}

export default function GovernmentSchemes() {
  const { t, i18n } = useTranslation()
  const [state, setState] = useState('')
  const [schemes, setSchemes] = useState([])
  const [category, setCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState(null)
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    let active = true
    getGovernmentSchemes()
      .then((results) => {
        if (!active) return
        if (!Array.isArray(results)) {
          setStatus('error')
          return
        }
        setSchemes(results)
        setStatus('ready')
      })
      .catch(() => { if (active) setStatus('error') })
    return () => { active = false }
  }, [])

  const states = [...new Set(schemes.map((scheme) => scheme.states))]
    .filter((name) => name && name !== 'All India')
    .sort()
  const query = search.trim().toLowerCase()
  const translateHindi = i18n.getFixedT('hi')
  const visibleSchemes = schemes.filter((scheme) => {
    if (state && scheme.states !== 'All India' && scheme.states !== state) return false
    if (category !== 'all' && scheme.category !== category) return false
    if (!query) return true
    // Search both languages so switching the interface keeps the same results.
    return [scheme.name, scheme.description, scheme.department, ...scheme.benefits]
      .some((text) => text?.toLowerCase().includes(query) || schemeText(text, translateHindi)?.toLowerCase().includes(query))
  })

  function resetFilters() {
    setState('')
    setCategory('all')
    setSearch('')
    setExpandedId(null)
  }

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto">
      <div className="mb-8 flex items-start gap-3"><div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center flex-shrink-0"><Building2 size={21} className="text-amber-600" /></div><div><h1 className="text-[26px] font-extrabold text-ink-900 leading-tight">{t('schemes.title')}</h1><p className="text-[14px] text-ink-500 mt-1 max-w-2xl">{t('schemes.subtitle')}</p></div></div>

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-start">
        <Card variant="ghost" className="lg:sticky lg:top-6">
          <div className="flex items-center gap-2 mb-5">
            <Filter size={17} className="text-amber-600" />
            <h2 className="text-[15px] font-bold text-ink-900">{t('schemes.stateLabel')}</h2>
          </div>
          <div className="flex flex-col gap-1.5 mb-4">
            <label htmlFor="state" className="text-[13px] font-semibold text-ink-900">{t('profile.state')}</label>
            <select
              id="state"
              value={state}
              onChange={(event) => setState(event.target.value)}
              className="h-11 px-3 rounded-xl border border-surface-300 bg-white text-[14px] text-ink-900 focus:outline-none focus:border-brand-500"
            >
              <option value="">{t('schemes.allStates')}</option>
              {states.map((name) => <option key={name} value={name}>{schemeText(name, t)}</option>)}
            </select>
          </div>
          <Button type="button" fullWidth onClick={resetFilters} leftIcon={<RotateCcw size={16} />}>
            {t('schemes.reset')}
          </Button>
        </Card>

        <div><Card variant="bordered" className="mb-5"><div className="flex flex-col md:flex-row md:items-center gap-3"><div className="relative flex-1"><Search size={16} className="absolute left-3 top-3 text-ink-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('schemes.searchPlaceholder')} className="w-full h-10 pl-9 pr-3 rounded-xl border border-surface-200 text-[13px] text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-brand-500" /></div><select aria-label={t('schemes.category')} value={category} onChange={(event) => setCategory(event.target.value)} className="h-10 px-3 rounded-xl border border-surface-200 bg-white text-[13px] text-ink-700 focus:outline-none focus:border-brand-500">{CATEGORIES.map((item) => <option key={item.value} value={item.value}>{t(item.labelKey)}</option>)}</select></div></Card><div className="flex flex-col gap-4">{visibleSchemes.map((scheme) => <SchemeCard key={scheme.id} scheme={scheme} expanded={expandedId === scheme.id} onToggle={() => setExpandedId((current) => current === scheme.id ? null : scheme.id)} />)}{!visibleSchemes.length && <Card variant="ghost" className="text-center py-12"><Building2 size={28} className="mx-auto text-ink-300" /><h2 className="text-[15px] font-bold text-ink-900 mt-4">{status === 'loading' ? t('schemes.loading') : status === 'error' ? t('schemes.loadError') : t('schemes.empty')}</h2></Card>}</div></div>
      </div>
      <Card variant="ghost" className="mt-6 flex items-start gap-3"><ShieldCheck size={17} className="text-brand-500 mt-0.5 flex-shrink-0" /><p className="text-[12px] text-ink-500 leading-relaxed">{t('schemes.notice')}</p></Card>
    </div>
  )
}
