import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { urgencyLevel } from '../components/common/ClassificationResult'
import { ArrowRight, Brain, FileText, Filter, History as HistoryIcon, Scan, Search, Stethoscope } from 'lucide-react'
import { Link } from 'react-router-dom'
import Card from '../components/common/Card'
import Badge from '../components/common/Badge'
import { PageLoader } from '../components/common/Loading'
import { useToast } from '../components/common/Toast'
import { getAnalysisHistory } from '../services/api'
import { isMRI, mriSummary } from '../services/mriDisplay'

const TYPE_CONFIG = {
  medical_report: { icon: FileText, color: 'text-brand-500', background: 'bg-brand-50', labelKey: 'nav.medicalReports' },
  imaging: { icon: Scan, color: 'text-teal-600', background: 'bg-teal-50', labelKey: 'nav.imaging' },
  mri: { icon: Brain, color: 'text-teal-600', background: 'bg-teal-50', labelKey: 'nav.brainMRI' },
  dermatology: { icon: Stethoscope, color: 'text-violet-600', background: 'bg-violet-50', labelKey: 'nav.dermatology' },
}

function formatDate(value, lang) {
  return new Intl.DateTimeFormat(lang?.startsWith('hi') ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

export default function History() {
  const { t, i18n } = useTranslation()
  const [items, setItems] = useState([])
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const { toast } = useToast()

  useEffect(() => {
    let active = true
    setFailed(false)
    getAnalysisHistory()
      .then((history) => { if (active) setItems(history) })
      .catch(() => {
        if (!active) return
        setFailed(true)
        toast({ type: 'error', title: t('history.loadError'), message: t('common.refresh') })
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [toast, t])

  function analysisTitle(label) {
    switch (label) {
      case 'Medical Report Analysis': return t('history.report')
      case 'Skin Concern Analysis': return t('history.skin')
      case 'XRAY Analysis': return t('history.xray')
      case 'MRI Analysis': return t('history.mri')
      default: return label
    }
  }

  const visibleItems = items.map((item) => {
    const mri = isMRI(item)
    return {
      ...item, mri,
      title: mri ? t('nav.brainMRI') : analysisTitle(item.label),
      summaryText: mri ? mriSummary(t, item.classification)
        : typeof item.summary === 'string' ? item.summary : (item.summary?.simple || ''),
    }
  }).filter((item) => {
    const matchesType = filter === 'all' || (item.mri ? 'mri' : item.type) === filter
    const query = search.trim().toLowerCase()
    const matchesSearch = !query || `${item.title} ${item.label} ${item.fileName} ${item.summaryText}`.toLowerCase().includes(query)
    return matchesType && matchesSearch
  })

  if (loading) return <PageLoader text={t('history.loading')} />

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      <div className="mb-8 flex items-start gap-3">
        <div className="w-11 h-11 rounded-xl bg-brand-50 border border-brand-100 flex items-center justify-center flex-shrink-0">
          <HistoryIcon size={21} className="text-brand-500" />
        </div>
        <div>
          <h1 className="text-[26px] font-extrabold text-ink-900 leading-tight">{t('history.title')}</h1>
          <p className="text-[14px] text-ink-500 mt-1">{t('history.subtitle')}</p>
        </div>
      </div>

      <Card variant="bordered" className="mb-5">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-3 text-ink-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('history.searchPlaceholder')}
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-surface-200 text-[13px] text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-brand-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter size={15} className="text-ink-400" />
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              className="h-10 px-3 rounded-xl border border-surface-200 bg-white text-[13px] text-ink-700 focus:outline-none focus:border-brand-500"
            >
              <option value="all">{t('common.all')}</option>
              <option value="medical_report">{t('nav.medicalReports')}</option>
              <option value="imaging">{t('nav.imaging')}</option>
              <option value="mri">{t('nav.brainMRI')}</option>
              <option value="dermatology">{t('nav.dermatology')}</option>
            </select>
          </div>
        </div>
      </Card>

      <div className="flex flex-col gap-3">
        {visibleItems.map((item) => {
          const config = item.mri ? TYPE_CONFIG.mri : TYPE_CONFIG[item.type] || TYPE_CONFIG.medical_report
          const Icon = config.icon
          const summaryStr = item.summaryText
          const normalXRay = !item.mri && (item.type === 'xray' || item.type === 'imaging')
            && /^normal\.?$/i.test(summaryStr.trim())
          const urgencyKey = item.mri ? 'unknown' : urgencyLevel(item.urgency)
          return (
            <Link key={item.id} to={`/analysis/${item.id}`} className="block group">
              <Card variant="bordered" hoverable className="transition-shadow">
                <div className="flex items-center gap-4">
                  <div className={`w-11 h-11 rounded-xl ${config.background} flex items-center justify-center flex-shrink-0`}>
                    <Icon size={20} className={config.color} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[14px] font-bold text-ink-900">{item.title}</h3>
                      <Badge variant={urgencyKey === 'unknown' ? 'default' : urgencyKey} dot size="sm">{urgencyKey === 'unknown' ? t('common.notAssessed') : t(`common.${urgencyKey}`)}</Badge>
                    </div>
                    {!item.mri && <p className="text-[12px] text-ink-500 mt-1 truncate">{t(config.labelKey)} · {item.fileName}</p>}
                    <p className="text-[11px] text-ink-400 mt-1">
                      {formatDate(item.date, i18n.language)}
                      {summaryStr && <> · {normalXRay ? t('imaging.normalScope') : summaryStr}</>}
                    </p>
                  </div>
                  <ArrowRight size={18} className="text-ink-300 group-hover:text-brand-500 transition-colors flex-shrink-0" />
                </div>
              </Card>
            </Link>
          )
        })}
      </div>

      {!visibleItems.length && (
        <Card variant="ghost" className="text-center py-12">
          <HistoryIcon size={28} className="mx-auto text-ink-300" />
          <h2 className="text-[15px] font-bold text-ink-900 mt-4">{failed ? t('history.loadError') : t('history.empty')}</h2>
        </Card>
      )}
    </div>
  )
}
