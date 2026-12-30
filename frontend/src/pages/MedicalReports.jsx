import ReportAssessment from '../components/common/ReportAssessment'
import { AnalysisGuide, AnalysisPage, UploadArea } from '../components/common/AnalysisUI'
import { measurementText, referenceText } from '../services/reportDisplay'
import ReportFindings from '../components/common/ReportFindings'
import ReportInsights from '../components/common/ReportInsights'
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  FileText,
  Info,
  ScanLine,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import Card from '../components/common/Card'
import Badge from '../components/common/Badge'
import Button from '../components/common/Button'
import DietaryGuidance from '../components/common/DietaryGuidance'
import { ProcessingSteps } from '../components/common/Loading'
import { useLoadingToast, useToast } from '../components/common/Toast'
import { analyzeMedicalReport } from '../services/api'

const STATUS_LABELS = {
  Low: { key: 'reports.statusLabels.low', variant: 'moderate' },
  Normal: { key: 'reports.statusLabels.normal', variant: 'success' },
  High: { key: 'reports.statusLabels.high', variant: 'high' },
  'Unable to Interpret': { key: 'reports.statusLabels.unable', variant: 'info' },
}

function formatDate(value, lang) {
  return new Intl.DateTimeFormat(lang?.startsWith('hi') ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function StatusBadge({ status }) {
  const { t } = useTranslation()
  const label = String(status || '').toLowerCase()
  const config = STATUS_LABELS[label.charAt(0).toUpperCase() + label.slice(1)] || STATUS_LABELS['Unable to Interpret']
  return <Badge variant={config.variant} dot size="sm">{t(config.key)}</Badge>
}

function SummaryMetric({ value, label, tone }) {
  const styles = {
    neutral: 'bg-surface-50 border-surface-200 text-ink-900',
    success: 'bg-success-50 border-success-border text-success-700',
    warning: 'bg-warning-50 border-warning-border text-warning-700',
    danger: 'bg-danger-50 border-danger-border text-danger-700',
  }

  return (
    <div className={`rounded-xl border p-4 ${styles[tone]}`}>
      <p className="text-[24px] font-extrabold leading-none">{value}</p>
      <p className="text-[12px] font-medium mt-2 opacity-80">{label}</p>
    </div>
  )
}

export default function MedicalReports() {
  const { t, i18n } = useTranslation()
  const processingSteps = t('reports.steps', { returnObjects: true })
  const stepsList = Array.isArray(processingSteps) ? processingSteps : []
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  useEffect(() => {
    if (!file || file.type === 'application/pdf') {
      setPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  const [result, setResult] = useState(null)
  const [processing, setProcessing] = useState(false)
  useLoadingToast(processing, t('reports.analyzingTitle'))
  const [currentStep, setCurrentStep] = useState(0)
  const [aiProcessingConsent, setAiProcessingConsent] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    if (!processing) return undefined

    const timer = setInterval(() => {
      setCurrentStep((step) => Math.min(step + 1, Math.max(0, stepsList.length - 1)))
    }, 850)

    return () => clearInterval(timer)
  }, [processing, stepsList.length])

  function selectFile(nextFile) {
    if (!nextFile) return
    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png']
    if (!allowedTypes.includes(nextFile.type)) {
      toast({ type: 'error', title: t('reports.toasts.unsupportedTitle'), message: t('reports.toasts.unsupportedMsg') })
      return
    }
    if (nextFile.size > 10 * 1024 * 1024) {
      toast({ type: 'error', title: t('reports.toasts.tooLargeTitle'), message: t('reports.toasts.tooLargeMsg') })
      return
    }
    setFile(nextFile)
    setResult(null)
    setAiProcessingConsent(false)
  }

  async function handleAnalyze() {
    if (processing) return
    if (!file) {
      toast({ type: 'warning', title: t('reports.toasts.uploadFirstTitle'), message: t('reports.toasts.uploadFirstMsg') })
      return
    }
    if (!aiProcessingConsent) {
      toast({ type: 'warning', title: t('reports.toasts.privacyTitle'), message: t('reports.toasts.privacyMsg') })
      return
    }

    setProcessing(true)
    setCurrentStep(0)
    setResult(null)
    try {
      const analysis = await analyzeMedicalReport(file, { aiProcessingConsent })
      setResult(analysis)
      setCurrentStep(Math.max(0, stepsList.length - 1))
    } catch (error) {
      const unreadableReport = error?.code === 'REPORT_TEXT_UNREADABLE'
      toast({
        type: 'error',
        title: t(unreadableReport ? 'reports.toasts.ocrFailedTitle' : 'reports.toasts.failedTitle'),
        message: t(unreadableReport ? 'reports.toasts.ocrFailedMsg' : 'reports.toasts.failedMsg'),
      })
    } finally {
      setProcessing(false)
    }
  }

  function clearFile() {
    setFile(null)
    setResult(null)
    setAiProcessingConsent(false)
  }

  return (
    <AnalysisPage icon={FileText} title={t('reports.title')} description={t('reports.subtitle')}>
      {!result && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <Card variant="bordered" padding="none" className="min-w-0 p-4 sm:p-6">
            <UploadArea title={t('reports.dropTitle')} accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              formats={t('upload.reports')} file={file} preview={previewUrl}
              onSelect={files => selectFile(files[0])} onRemove={clearFile} busy={processing} />
            {file && (
              <label className="mt-4 flex items-start gap-2.5 text-[13px] leading-5 text-ink-500">
                <input type="checkbox" disabled={processing} checked={aiProcessingConsent} onChange={(event) => setAiProcessingConsent(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-500" />
                <span>{t('reports.aiConsentCheckbox')}</span>
              </label>
            )}

            <Button type="button" fullWidth size="lg" className="mt-5" loading={processing} onClick={handleAnalyze} leftIcon={<ScanLine size={17} />}>
              {t('reports.analyzeButton')}
            </Button>
          </Card>

          <AnalysisGuide title={t('reports.whatYouReceive')} items={t('reports.benefits', { returnObjects: true })} note={t('reports.infoBox')} />
        </div>
      )}

      {processing && (
        <Card variant="bordered" className="mt-6 max-w-xl mx-auto">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-brand-50 flex items-center justify-center">
              <ScanLine size={18} className="text-brand-500 animate-pulse" />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-ink-900">{t('reports.analyzingTitle')}</h2>
              <p className="text-[12px] text-ink-500 mt-0.5">{t('reports.analyzingSubtitle')}</p>
            </div>
          </div>
          <ProcessingSteps steps={stepsList} currentStep={currentStep} />
        </Card>
      )}

      {result && !processing && (
        <div className="flex flex-col gap-6">
          <Card variant="bordered" className="border-l-4 border-l-brand-500">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-brand-500">{t('reports.analysisComplete')}</p>
                <h2 className="break-all text-[18px] font-bold text-ink-900 mt-1">{result.fileName}</h2>
                <p className="text-[12px] text-ink-500 mt-1">{t('common.analyzedOn', { date: formatDate(result.analyzedAt, i18n.language) })}</p>
              </div>
              <Badge variant="info" dot>{t('common.informationalOnly')}</Badge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6">
              <SummaryMetric value={result.summary?.total ?? 0} label={t('reports.metrics.total')} tone="neutral" />
              <SummaryMetric value={result.summary?.low ?? 0} label={t('reports.metrics.low')} tone="warning" />
              <SummaryMetric value={result.summary?.normal ?? 0} label={t('reports.metrics.normal')} tone="success" />
              <SummaryMetric value={result.summary?.high ?? 0} label={t('reports.metrics.high')} tone="danger" />
              <SummaryMetric value={result.summary?.unableToInterpret ?? 0} label={t('reports.metrics.unable')} tone="neutral" />
            </div>
          </Card>

          <ReportAssessment result={result} />

          <Card variant="default" padding="none">
            <div className="p-6 pb-4 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-[16px] font-bold text-ink-900">{t('reports.tableTitle')}</h2>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead className="bg-surface-50 border-y border-surface-200">
                  <tr className="text-[11px] uppercase tracking-wide text-ink-400">
                    <th className="px-6 py-3 font-bold">{t('reports.colParameter')}</th>
                    <th className="px-4 py-3 font-bold">{t('reports.colValue')}</th>
                    <th className="px-4 py-3 font-bold">{t('reports.colRange')}</th>
                    <th className="px-6 py-3 font-bold">{t('reports.colStatus')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100">
                  {(result.parameters || []).map((parameter) => (
                    <tr key={parameter.name} className="text-[13px] text-ink-700">
                      <td className="px-6 py-3.5 font-semibold text-ink-900">
                        {parameter.name}
                      </td>
                      <td className="px-4 py-3.5">
                        {measurementText(parameter)} <span className="text-ink-400">{parameter.unit}</span>
                      </td>
                      <td className="px-4 py-3.5 text-ink-500">{referenceText(parameter)}
                        {parameter.referenceSourceUrl && <span className="block text-xs">{parameter.referenceSource}</span>}
                      </td>
                      <td className="px-6 py-3.5"><StatusBadge status={parameter.status} /></td>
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
          {!result.insights && <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card variant="default">
              <div className="flex items-center gap-2 mb-4">
                <Info size={17} className="text-brand-500" />
                <h2 className="text-[15px] font-bold text-ink-900">{t('reports.simpleLanguage')}</h2>
              </div>
              <p className="text-[13px] text-ink-600 leading-relaxed">{result.explanation?.simple || (typeof result.explanation === 'string' ? result.explanation : t('reports.defaultExplanation'))}</p>
            </Card>
            <Card variant="default" className="border-l-4 border-warning-500">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle size={17} className="text-warning-600" />
                <h2 className="text-[15px] font-bold text-ink-900">{t('reports.nextStep')}</h2>
              </div>
              <p className="text-[13px] text-ink-600 leading-relaxed">{result.nextStep}</p>
            </Card>
          </div>}

          <Card variant="ghost" className="flex items-start gap-3">
            <ShieldCheck size={17} className="text-brand-500 mt-0.5 flex-shrink-0" />
            <p className="text-[12px] text-ink-500 leading-relaxed">{result.disclaimer}</p>
          </Card>

          <div className="flex flex-col sm:flex-row justify-between gap-3">
            <Button type="button" variant="outline" size="sm" onClick={clearFile} leftIcon={<Upload size={15} />}>{t('reports.analyzeAnother')}</Button>
            <p className="text-[11px] text-ink-400 self-center">{t('reports.keepOriginal')}</p>
          </div>
        </div>
      )}
    </AnalysisPage>
  )
}
