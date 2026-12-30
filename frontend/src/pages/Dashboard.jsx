import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  FileText, Scan, Brain, Stethoscope, ClipboardList, CalendarDays, ChevronRight,
  ArrowRight, Activity, TrendingUp, Shield
} from 'lucide-react'
import { Link } from 'react-router-dom'
import Card from '../components/common/Card'
import Badge from '../components/common/Badge'
import { getAnalysisHistory } from '../services/api'
import { isMRI, mriSummary } from '../services/mriDisplay'

const primaryActions = [
  { to: '/medical-reports', icon: FileText, key: 'report', type: 'medical_report' },
  { to: '/imaging', icon: Scan, key: 'imaging', type: 'imaging' },
  { to: '/brain-mri', icon: Brain, key: 'brainMRI', type: 'mri' },
  { to: '/dermatology', icon: Stethoscope, key: 'dermatology', type: 'dermatology' },
]

// These are generic labels assigned by the API, not user file names.
const reportLabels = new Map([
  ['Medical report', 'analysisDetails.report'],
  ['Skin concern analysis', 'history.skin'],
  ['X-ray image', 'analysisDetails.xray'],
])

function savedAnalyses(history) {
  if (!Array.isArray(history)) throw new Error('Invalid history response')
  const items = history
    .filter((item) => typeof item?.id === 'string' && item.id.trim() && !['.', '..'].includes(item.id))
    .map((item) => {
      // Development fallback reports carry setup instructions, not a clinical priority.
      const unavailable = item.nextStep?.includes?.('GROQ_API_KEY')
      const mri = isMRI(item)
      const type = mri ? 'mri' : item.type === 'xray' ? 'imaging' : item.type
      const action = primaryActions.find(entry => entry.type === type)
      const urgency = mri || unavailable ? 'unknown' : String(item.urgency || '').toLowerCase()
      return {
        id: item.id,
        path: '/analysis/' + encodeURIComponent(item.id),
        typeKey: action && `dashboard.actions.${action.key}.title`,
        icon: action?.icon || FileText,
        mri,
        classification: item.classification,
        flaggedReport: type === 'medical_report' && item.rangeAssessment?.status === 'out_of_range',
        fileName: typeof item.fileName === 'string' ? item.fileName.trim() : '',
        date: Date.parse(item.date),
        urgency: ['low', 'moderate', 'high', 'critical'].includes(urgency) ? urgency : 'unknown',
        nextStep: !unavailable && typeof item.nextStep === 'string' ? item.nextStep.trim() : '',
      }
    })
  if (history.length && !items.length) throw new Error('Missing analysis IDs')
  return items.sort((a, b) => (b.date || 0) - (a.date || 0))
}

export default function Dashboard() {
  const { t, i18n } = useTranslation()
  const [history, setHistory] = useState([])
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    let active = true
    getAnalysisHistory()
      .then(savedAnalyses)
      .then((items) => {
        if (!active) return
        setHistory(items)
        setStatus('ready')
      })
      .catch(() => { if (active) setStatus('error') })
    return () => { active = false }
  }, [])

  const dateFormat = new Intl.DateTimeFormat(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  })
  const today = new Date()
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).getTime()
  const monthCount = history.filter(item => item.date >= monthStart && item.date <= today.getTime()).length
  const rows = history.slice(0, 3).map((item) => {
    const type = item.typeKey ? t(item.typeKey) : t('common.unknown')
    const labelKey = reportLabels.get(item.fileName)
    const date = Number.isFinite(item.date) ? dateFormat.format(item.date) : ''
    return {
      ...item,
      title: item.mri ? type : labelKey ? t(labelKey) : item.fileName || type,
      subtitle: [item.mri ? mriSummary(t, item.classification) : item.fileName && type, date].filter(Boolean).join(' · '),
    }
  })
  // Do not infer findings from free-text summaries or missing priorities.
  const priorities = ['critical', 'high', 'moderate']
  const rank = item => priorities.includes(item.urgency) ? priorities.indexOf(item.urgency) : priorities.length
  const attention = rows.filter((item) => item.typeKey && (item.flaggedReport || priorities.includes(item.urgency)))
    .sort((a, b) => rank(a) - rank(b))
  const recommendation = attention[0]?.nextStep ? attention[0] : null

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:p-6 lg:p-8">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-[28px]">{t('dashboard.title')}</h1>
          <p className="mt-1 text-sm text-ink-500">{t('dashboard.subtitle')}</p>
        </div>
        {status === 'ready' && (
          <dl className="flex items-center divide-x divide-surface-200 rounded-xl border border-surface-200 bg-white py-3">
            {[[ClipboardList, 'total', history.length], [CalendarDays, 'month', monthCount]].map(([Icon, key, count]) => (
              <div key={key} className="flex flex-col gap-1 px-4 sm:px-5">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-500">
                  <Icon className="shrink-0 text-brand-500" size={15} />{t(`dashboard.${key}`)}
                </dt>
                <dd className="text-xl font-bold leading-tight tabular-nums text-ink-900">{count.toLocaleString(i18n.language)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <h2 className="mb-3 text-base font-bold text-ink-900">{t('dashboard.start')}</h2>
      <div className="mb-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {primaryActions.map(({ to, icon: Icon, key }) => (
          <Link key={to} to={to} className="group flex items-center gap-3 rounded-2xl border border-surface-200 bg-white p-4 transition-colors hover:border-brand-300 focus-visible:ring-2 focus-visible:ring-brand-500 sm:relative sm:block sm:p-5">
            <span className="inline-flex shrink-0 rounded-xl bg-brand-50 p-2.5 text-brand-600 sm:mb-3"><Icon size={22} /></span>
            <div className="flex-1">
              <h3 className="font-bold text-ink-900 group-hover:text-brand-600">{t(`dashboard.actions.${key}.title`)}</h3>
              <p className="mt-1 text-[13px] leading-5 text-ink-500">{t(`dashboard.actions.${key}.desc`)}</p>
            </div>
            <ArrowRight size={17} className="shrink-0 text-brand-500 sm:absolute sm:right-5 sm:top-6" />
          </Link>
        ))}
      </div>

      <div className={`mb-6 grid grid-cols-1 items-start gap-5 ${attention.length ? 'xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]' : ''}`}>
        <Card variant="bordered" padding="none">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-200 px-4 py-4 sm:px-6">
            <h2 className="text-base font-bold text-ink-900">{t('dashboard.recentTitle')}</h2>
            <Link to="/history" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-500 hover:underline">
              {t('common.viewAll')} <ArrowRight size={14} />
            </Link>
          </div>
          {status === 'loading' && <p role="status" className="p-6 text-sm text-ink-500">{t('history.loading')}</p>}
          {status === 'error' && <p role="alert" className="p-6 text-sm text-danger-700">{t('history.loadError')} · {t('common.refresh')}</p>}
          {status === 'ready' && !rows.length && (
            <div className="px-5 py-8 text-center">
              <ClipboardList size={26} className="mx-auto mb-3 text-brand-500" />
              <p className="text-sm font-semibold text-ink-900">{t('dashboard.empty')}</p>
              <p className="mt-1 text-[13px] text-ink-500">{t('dashboard.emptyHint')}</p>
            </div>
          )}
          <div className="divide-y divide-surface-100">
            {rows.map(({ icon: Icon, ...item }) => (
              <Link key={item.id} to={item.path} className="group flex items-center gap-3 px-4 py-4 hover:bg-surface-50 sm:px-6">
                <span className="hidden rounded-lg bg-brand-50 p-2 text-brand-600 sm:inline-flex"><Icon size={18} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink-900">{item.title}</p>
                  <p className="mt-1 break-words text-xs leading-5 text-ink-500">{item.subtitle}</p>
                </div>
                <Badge variant={item.urgency === 'unknown' ? 'default' : item.urgency} dot size="sm">
                  {item.urgency === 'unknown' ? t('common.notAssessed') : t(`common.${item.urgency}`)}
                </Badge>
                <ChevronRight size={16} className="shrink-0 text-ink-500 group-hover:text-brand-500" />
              </Link>
            ))}
          </div>
        </Card>

        {/* What Needs Your Attention */}
        {attention.length > 0 && (
          <Card variant="bordered">
            <div className="flex items-center gap-2 mb-4">
              <Activity size={16} className="text-brand-500" />
              <h2 className="text-[15px] font-bold text-ink-900">{t('dashboard.attentionTitle')}</h2>
            </div>
            <div className="flex flex-col gap-3">
              {attention.map((item) => {
                const moderate = item.urgency === 'moderate' || item.urgency === 'unknown'
                return (
                  <Link
                    key={item.id}
                    to={item.path}
                    className={`flex items-start gap-3 p-3 rounded-xl border ${moderate ? 'bg-warning-50 border-warning-border' : 'bg-danger-50 border-danger-border'}`}
                  >
                    <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${moderate ? 'bg-warning-500' : 'bg-danger-500'}`} />
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-ink-900 truncate">{item.title}</p>
                      <p className="text-[12px] text-ink-500 mt-0.5">
                        {item.flaggedReport && item.urgency === 'unknown'
                          ? t('reports.assessment.out_of_range')
                          : t('analysisDetails.priority', { level: t(`common.${item.urgency}`) })} · {item.subtitle}
                      </p>
                    </div>
                  </Link>
                )
              })}
            </div>
          </Card>
        )}
      </div>

      {/* Recommended Next Step */}
      {recommendation && (
        <Card variant="bordered" className="border-l-4 border-brand-500">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-xl bg-brand-500 flex items-center justify-center flex-shrink-0">
              <TrendingUp size={18} className="text-white" />
            </div>
            <div className="flex-1 min-w-0 break-words">
              <p className="text-[11px] font-bold uppercase tracking-widest text-brand-500 mb-1">
                {t('dashboard.nextStepLabel')}
              </p>
              <h2 className="text-[15px] font-bold text-ink-900 mb-1">
                <Link to={recommendation.path} className="hover:underline break-words">{recommendation.title}</Link>
              </h2>
              <p className="text-[13px] text-ink-500 leading-relaxed">
                {recommendation.nextStep}
              </p>
              <div className="flex items-center gap-2 mt-3">
                <Link to="/government-schemes" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-brand-500 hover:underline">
                  <Shield size={12} /> {t('dashboard.findSchemes')}
                </Link>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Disclaimer */}
      <p className="text-xs text-ink-500 mt-6 leading-relaxed text-center">
        {t('common.disclaimer')}
      </p>
    </div>
  )
}
