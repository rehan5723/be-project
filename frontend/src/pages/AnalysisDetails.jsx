import ReportAssessment from '../components/common/ReportAssessment'
import { measurementText, referenceText } from '../services/reportDisplay'
import ReportFindings from '../components/common/ReportFindings'
import ReportInsights from '../components/common/ReportInsights'
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hasText, ModelScore, PriorityBadge, textItems, XRayScope } from '../components/common/ClassificationResult'
import { ArrowLeft, Brain, CheckCircle2, FileText, Info, Scan, ShieldCheck, Sparkles, Stethoscope, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ConfirmDialog from '../components/common/ConfirmDialog'
import Card from '../components/common/Card'
import Badge from '../components/common/Badge'
import Button from '../components/common/Button'
import DietaryGuidance from '../components/common/DietaryGuidance'
import { PageLoader } from '../components/common/Loading'
import { useToast } from '../components/common/Toast'
import { deleteAnalysisById, getAnalysisById } from '../services/api'
import { BrainMRIReview } from './BrainMRI'
import { isMRI } from '../services/mriDisplay'

const TYPE_CONFIG = {
  medical_report: { icon: FileText, labelKey: 'analysisDetails.report', color: 'text-brand-500', background: 'bg-brand-50' },
  xray: { icon: Scan, labelKey: 'analysisDetails.xray', color: 'text-teal-600', background: 'bg-teal-50' },
  mri: { icon: Brain, labelKey: 'analysisDetails.mri', color: 'text-teal-600', background: 'bg-teal-50' },
  dermatology: { icon: Stethoscope, labelKey: 'analysisDetails.skin', color: 'text-violet-600', background: 'bg-violet-50' },
}

function formatDate(value, lang) {
  return new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
}

function ReportDetails({ result }) {
  const { t } = useTranslation()
  const summary = result.summary && typeof result.summary === 'object' ? result.summary : {}
  const displaySummary = summary.unableToInterpret !== undefined || summary.low !== undefined
    ? summary
    : (result.parameters || []).reduce((counts, parameter) => {
      if (!parameter.referenceSource) counts.unableToInterpret += 1
      else if (parameter.status === 'Low' || parameter.status === 'low') counts.low += 1
      else if (parameter.status === 'High' || parameter.status === 'high') counts.high += 1
      else if (parameter.status === 'Normal' || parameter.status === 'normal') counts.normal += 1
      else counts.unableToInterpret += 1
      return counts
    }, { total: (result.parameters || []).length, low: 0, normal: 0, high: 0, unableToInterpret: 0 })
  const explanationText = result.explanation?.simple || (typeof result.explanation === 'string' ? result.explanation : t('analysisDetails.analyzed'))
  const statusLabel = (status) => {
    switch (String(status).toLowerCase()) {
      case 'low': return t('reports.statusLabels.low')
      case 'normal': return t('reports.statusLabels.normal')
      case 'high': return t('reports.statusLabels.high')
      default: return t('reports.statusLabels.unable')
    }
  }

  return (
    <>
      <Card variant="bordered">
        <div className="flex items-center gap-2 mb-5">
          <Info size={17} className="text-brand-500" />
          <h2 className="text-[16px] font-bold text-ink-900">{t('analysisDetails.reportSummary')}</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="p-3 rounded-xl bg-surface-50 border border-surface-200">
            <p className="text-[22px] font-extrabold text-ink-900">{displaySummary.total ?? 0}</p>
            <p className="text-[11px] text-ink-500 mt-1">{t('analysisDetails.count')}</p>
          </div>
          <div className="p-3 rounded-xl bg-success-50 border border-success-border">
            <p className="text-[22px] font-extrabold text-success-700">{displaySummary.normal ?? 0}</p>
            <p className="text-[11px] text-success-700 mt-1">{t('reports.statusLabels.normal')}</p>
          </div>
          <div className="p-3 rounded-xl bg-warning-50 border border-warning-border">
            <p className="text-[22px] font-extrabold text-warning-700">{displaySummary.low ?? 0}</p>
            <p className="text-[11px] text-warning-700 mt-1">{t('reports.statusLabels.low')}</p>
          </div>
          <div className="p-3 rounded-xl bg-danger-50 border border-danger-border">
            <p className="text-[22px] font-extrabold text-danger-700">{displaySummary.high ?? displaySummary.highPriority ?? 0}</p>
            <p className="text-[11px] text-danger-700 mt-1">{t('reports.statusLabels.high')}</p>
          </div>
          <div className="p-3 rounded-xl bg-surface-50 border border-surface-200">
            <p className="text-[22px] font-extrabold text-ink-900">{displaySummary.unableToInterpret ?? 0}</p>
            <p className="text-[11px] text-ink-500 mt-1">{t('reports.statusLabels.unable')}</p>
          </div>
        </div>
        {!result.insights && <p className="text-[13px] text-ink-600 leading-relaxed mt-5">{explanationText}</p>}
      </Card>
      <ReportAssessment result={result} />
      <Card variant="default" padding="none">
        <div className="p-6 pb-4">
          <h2 className="text-[16px] font-bold text-ink-900">{t('analysisDetails.results')}</h2>
          <p className="text-[12px] text-ink-500 mt-1">{t('analysisDetails.rangeHint')}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left">
            <thead className="bg-surface-50 border-y border-surface-200">
              <tr className="text-[11px] uppercase tracking-wide text-ink-400">
                <th className="px-6 py-3">{t('analysisDetails.parameter')}</th>
                <th className="px-4 py-3">{t('analysisDetails.value')}</th>
                <th className="px-4 py-3">{t('analysisDetails.reference')}</th>
                <th className="px-6 py-3">{t('analysisDetails.status')}</th>
                <th className="px-4 py-3">{t('analysisDetails.explanation')}</th>
                <th className="px-4 py-3">{t('analysisDetails.source')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100">
              {(result.parameters || []).map((parameter) => (
                <tr key={parameter.name} className="text-[13px] text-ink-700">
                  <td className="px-6 py-3.5 font-semibold text-ink-900">{parameter.name}</td>
                  <td className="px-4 py-3.5">{measurementText(parameter)} <span className="text-ink-400">{parameter.unit}</span></td>
                  <td className="px-4 py-3.5 text-ink-500">{parameter.referenceSource || parameter.rawReference ? referenceText(parameter) : '—'}</td>
                  <td className="px-6 py-3.5">
                    <Badge variant={parameter.referenceSource && (parameter.status === 'normal' || parameter.status === 'Normal') ? 'success' : parameter.referenceSource && (parameter.status === 'high' || parameter.status === 'High') ? 'high' : 'moderate'} dot size="sm">
                      {parameter.referenceSource ? statusLabel(parameter.status) : t('reports.statusLabels.unable')}
                    </Badge>
                  </td>
                  <td className="px-4 py-3.5 text-ink-500">{parameter.explanation || t('analysisDetails.noExplanation')}</td>
                  <td className="px-4 py-3.5 text-ink-500">
                    {parameter.referenceSourceUrl ? <span><a href={parameter.referenceSourceUrl} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">{parameter.referenceSource}</a>{parameter.referencePopulation ? ` (${parameter.referencePopulation})` : ''}</span> : parameter.referenceSource || t('analysisDetails.noRange')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <ReportFindings result={result} />
      {result.insights ? <ReportInsights result={result} /> : (
        <DietaryGuidance parameters={result.parameters || []} urgencyLevel={result.urgencyLevel} />
      )}
    </>
  )
}

function ImagingDetails({ result }) {
  const { t } = useTranslation()
  return (
    <Card variant="bordered">
      <div className="flex items-center gap-2 mb-5">
        <Scan size={17} className="text-teal-600" />
        <h2 className="text-[16px] font-bold text-ink-900">{t('imaging.observedAreas')}</h2>
      </div>
      <p className="text-[13px] text-ink-600 leading-relaxed mb-5">{result.summary}</p>
      <XRayScope result={result} />
      <div className="divide-y divide-surface-100">
        {(result.findings || []).filter((item) => hasText(item?.label) || hasText(item?.finding)).map((item) => (
          <div key={item.label} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6">
            <p className="text-[13px] font-bold text-ink-900 sm:w-40">{item.label}</p>
            <p className="text-[13px] text-ink-600 flex-1">{item.finding}</p>
            <ModelScore value={item.confidence} />
          </div>
        ))}
      </div>
    </Card>
  )
}

function DermatologyDetails({ result }) {
  const conditions = (result.possibleConditions || []).filter((item) => hasText(item?.name))
  const precautions = textItems(result.generalPrecautions)
  const { t } = useTranslation()
  return (
    <>
      <Card variant="bordered">
        <div className="flex items-center gap-2 mb-5">
          <Sparkles size={17} className="text-violet-600" />
          <h2 className="text-[16px] font-bold text-ink-900">{conditions.length ? t('dermatology.possibleMatches') : t('dermatology.noMatches')}</h2>
        </div>
        <p className="text-[13px] text-ink-600 mb-4">{t('dermatology.notADiagnosis')}</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {conditions.map((condition, idx) => (
            <div key={condition.name || idx} className="p-4 rounded-xl bg-surface-50 border border-surface-200">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[14px] font-bold text-ink-900">{condition.name}</h3>
                <ModelScore value={condition.confidence} />
              </div>
              <p className="text-[12px] text-ink-500 leading-relaxed mt-3">{condition.description}</p>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {textItems(condition.matchingSymptoms).map((symptom) => (
                  <Badge key={symptom} variant="brand" size="sm">{symptom}</Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>
      {precautions.length > 0 && (
        <Card variant="ghost">
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle2 size={17} className="text-success-500" />
            <h2 className="text-[15px] font-bold text-ink-900">{t('analysisDetails.precautions')}</h2>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {precautions.map((item) => (
              <li key={item} className="flex items-start gap-2 text-[13px] text-ink-600">
                <CheckCircle2 size={14} className="text-success-500 mt-0.5 flex-shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}

export default function AnalysisDetails() {
  const { id } = useParams()
  const { t, i18n } = useTranslation()
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [confirmingId, setConfirmingId] = useState(null)
  const { toast } = useToast()
  const navigate = useNavigate()

  async function deleteCurrentAnalysis() {
    if (confirmingId !== id) return
    try {
      await deleteAnalysisById(id)
      toast({ type: 'success', title: t('analysisDetails.deleted'), message: t('analysisDetails.removed') })
      navigate('/history', { replace: true })
    } catch {
      toast({ type: 'error', title: t('analysisDetails.deleteFailed'), message: t('analysisDetails.notRemoved') })
    } finally {
      setConfirmingId(null)
    }
  }

  useEffect(() => {
    let active = true
    setConfirmingId(null)
    setLoading(true)
    getAnalysisById(id)
      .then((analysis) => { if (active) setResult(analysis) })
      .catch(() => { if (active) { setError(true); toast({ type: 'error', title: t('analysisDetails.notFound'), message: t('analysisDetails.loadError') }) } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id, toast])

  if (loading) return <PageLoader text={t('analysisDetails.loading')} />
  if (error || !result) return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center p-8">
      <Info size={30} className="text-ink-300" />
      <h1 className="text-[20px] font-bold text-ink-900 mt-4">{t('analysisDetails.notFound')}</h1>
      <Link to="/history" className="mt-5 text-[13px] font-semibold text-brand-500 hover:underline">{t('analysisDetails.backToHistory')}</Link>
    </div>
  )

  const mri = isMRI(result)
  const config = mri ? TYPE_CONFIG.mri : TYPE_CONFIG[result.type] || TYPE_CONFIG.medical_report
  const Icon = config.icon
  const detailContent = mri ? <BrainMRIReview result={result} />
    : result.type === 'medical_report' ? <ReportDetails result={result} />
    : result.type === 'dermatology' ? <DermatologyDetails result={result} /> : <ImagingDetails result={result} />

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto">
      <Link to="/history" className="inline-flex items-center gap-2 text-[13px] font-semibold text-ink-500 hover:text-brand-500 mb-6">
        <ArrowLeft size={15} />
        {t('analysisDetails.backToHistory')}
      </Link>
      <Card variant="bordered" className="mb-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className={`w-11 h-11 rounded-xl ${config.background} flex items-center justify-center flex-shrink-0`}>
              <Icon size={21} className={config.color} />
            </div>
            <div>
              <p className={`text-[11px] font-bold uppercase tracking-widest ${config.color}`}>{t(config.labelKey)}</p>
              <h1 className="text-[24px] font-extrabold text-ink-900 mt-1">{mri ? t('nav.brainMRI') : result.fileName}</h1>
              <p className="text-[12px] text-ink-500 mt-1">{t('common.analyzedOn', { date: formatDate(result.analyzedAt, i18n.language) })}</p>
            </div>
          </div>
          {!mri && <PriorityBadge value={result.urgencyLevel} />}
        </div>
      </Card>
      {confirmingId === id && (
        <ConfirmDialog
          title={t('analysisDetails.delete')}
          description={t('analysisDetails.confirmDelete')}
          confirmLabel={t('history.delete')}
          pendingLabel={t('analysisDetails.deleting')}
          onCancel={() => setConfirmingId(null)}
          onConfirm={deleteCurrentAnalysis}
        />
      )}
      <div className="flex justify-end mb-5">
        <Button type="button" variant="outline" aria-haspopup="dialog" onClick={() => setConfirmingId(id)} leftIcon={<Trash2 size={15} />}>
          {t('analysisDetails.delete')}
        </Button>
      </div>
      <div className="flex flex-col gap-6">
        {detailContent}
        {!result.insights && hasText(result.nextStep) && (
          <Card variant="default" className="border-l-4 border-warning-500">
            <div className="flex items-start gap-3">
              <Info size={17} className="text-warning-600 mt-0.5 flex-shrink-0" />
              <div>
                <h2 className="text-[15px] font-bold text-ink-900">{t('analysisDetails.nextStep')}</h2>
                <p className="text-[13px] text-ink-600 leading-relaxed mt-2">{result.nextStep}</p>
              </div>
            </div>
          </Card>
        )}
        {!mri && hasText(result.disclaimer) && (
          <Card variant="ghost" className="flex items-start gap-3">
            <ShieldCheck size={17} className="text-brand-500 mt-0.5 flex-shrink-0" />
            <p className="text-[12px] text-ink-500 leading-relaxed">{result.disclaimer}</p>
          </Card>
        )}
      </div>
    </div>
  )
}
