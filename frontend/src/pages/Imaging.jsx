import { AnalysisGuide, AnalysisPage, UploadArea } from '../components/common/AnalysisUI'
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hasText, ModelScore, PriorityBadge, urgencyLevel as getUrgencyLevel, XRayScope } from '../components/common/ClassificationResult'
import {
  AlertTriangle,
  FileImage,
  Info,
  Scan,
  Brain,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import Card from '../components/common/Card'
import Button from '../components/common/Button'
import { ProcessingSteps } from '../components/common/Loading'
import { useLoadingToast, useToast } from '../components/common/Toast'
import { analyzeXRay } from '../services/api'

export function ImagingPage({ mri = false, children }) {
  const { t } = useTranslation()
  return (
    <AnalysisPage icon={mri ? Brain : Scan} title={t(mri ? 'nav.brainMRI' : 'nav.imaging')}
      description={t(mri ? 'brainMRI.subtitle' : 'imaging.subtitle')}>
      {children}
    </AnalysisPage>
  )
}

function ImagingPriorityNotice({ urgencyLevel }) {
  const { t } = useTranslation()
  const noticeConfig = {
    critical: {
      icon: AlertTriangle,
      className: 'bg-danger-50 border-danger-border text-danger-700',
      iconClassName: 'text-danger-600',
    },
    high: {
      icon: AlertTriangle,
      className: 'bg-danger-50 border-danger-border text-danger-700',
      iconClassName: 'text-danger-600',
    },
    moderate: {
      icon: Info,
      className: 'bg-warning-50 border-warning-border text-warning-700',
      iconClassName: 'text-warning-600',
    },
    low: {
      icon: ShieldCheck,
      className: 'bg-teal-50 border-teal-100 text-teal-800',
      iconClassName: 'text-teal-600',
    },
    unknown: {
      icon: Info,
      className: 'bg-surface-50 border-surface-200 text-ink-600',
      iconClassName: 'text-ink-500',
    },
  }[urgencyLevel]
  const Icon = noticeConfig.icon

  return (
    <div className={`mt-5 p-3 rounded-xl border flex items-start gap-2.5 ${noticeConfig.className}`}>
      <Icon size={16} className={`${noticeConfig.iconClassName} mt-0.5 flex-shrink-0`} />
      <p className="text-[12px] leading-relaxed">{t(`imaging.priorityNotices.${urgencyLevel}`)}</p>
    </div>
  )
}

function formatDate(value, lang) {
  return new Intl.DateTimeFormat(lang?.startsWith('hi') ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export default function Imaging() {
  const { t, i18n } = useTranslation()
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [result, setResult] = useState(null)
  const [processing, setProcessing] = useState(false)
  useLoadingToast(processing, t('imaging.reviewingTitle', { modality: t('nav.imaging') }))
  const [currentStep, setCurrentStep] = useState(0)
  const [aiProcessingConsent, setAiProcessingConsent] = useState(false)
  const urgencyLevel = getUrgencyLevel(result?.urgencyLevel)
  const findings = (result?.findings || []).filter((item) => hasText(item?.label) || hasText(item?.finding))
  const { toast } = useToast()

  const rawSteps = t('imaging.steps', { returnObjects: true })
  const stepsList = Array.isArray(rawSteps) ? rawSteps : []
  const rawTips = t('imaging.tips', { returnObjects: true })
  const tipsList = Array.isArray(rawTips) ? rawTips : []

  useEffect(() => {
    if (!file) {
      setPreviewUrl('')
      return undefined
    }

    const nextUrl = URL.createObjectURL(file)
    setPreviewUrl(nextUrl)
    return () => URL.revokeObjectURL(nextUrl)
  }, [file])

  useEffect(() => {
    if (!processing) return undefined
    const timer = setInterval(() => {
      setCurrentStep((step) => Math.min(step + 1, Math.max(0, stepsList.length - 1)))
    }, 850)
    return () => clearInterval(timer)
  }, [processing, stepsList.length])

  function selectFile(nextFile) {
    if (!nextFile) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(nextFile.type)) {
      toast({ type: 'error', title: t('imaging.toasts.unsupportedTitle'), message: t('imaging.toasts.unsupportedMsg') })
      return
    }
    if (nextFile.size > 15 * 1024 * 1024) {
      toast({ type: 'error', title: t('imaging.toasts.tooLargeTitle'), message: t('imaging.toasts.tooLargeMsg') })
      return
    }
    setFile(nextFile)
    setResult(null)
    setAiProcessingConsent(false)
  }

  async function handleAnalyze() {
    if (processing) return
    if (!file) {
      toast({ type: 'warning', title: t('imaging.toasts.uploadFirstTitle'), message: t('imaging.toasts.uploadFirstMsg') })
      return
    }
    if (!aiProcessingConsent) {
      toast({ type: 'warning', title: t('imaging.toasts.privacyTitle'), message: t('imaging.toasts.privacyMsg') })
      return
    }

    setProcessing(true)
    setCurrentStep(0)
    setResult(null)
    try {
      const analysis = await analyzeXRay(file, aiProcessingConsent)
      setResult(analysis)
      setCurrentStep(Math.max(0, stepsList.length - 1))
    } catch (error) {
      toast({ type: 'error', title: t('imaging.toasts.failedTitle'), message: error.message || t('imaging.toasts.failedMsg') })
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
    <>
      {!result && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <Card variant="bordered" padding="none" className="min-w-0 p-4 sm:p-6">
            <UploadArea title={t('imaging.dropTitle')} accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              formats={t('upload.imaging')} file={file} preview={previewUrl}
              onSelect={files => selectFile(files[0])} onRemove={clearFile} busy={processing} />
            <label className="mt-4 flex items-start gap-2.5 text-[13px] leading-5 text-ink-500">
              <input type="checkbox" disabled={processing} checked={aiProcessingConsent} onChange={(event) => setAiProcessingConsent(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-500" />
              <span>{t('imaging.consent')}</span>
            </label>
            <Button type="button" fullWidth size="lg" className="mt-5" loading={processing} onClick={handleAnalyze} leftIcon={<Scan size={17} />}>{t('imaging.analyzeButton')}</Button>
          </Card>

          <AnalysisGuide title={t('imaging.beforeUpload')} items={tipsList} note={t('imaging.urgentNote')} />
        </div>
      )}

      {processing && (
        <Card variant="bordered" className="mt-6 max-w-xl mx-auto">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center"><Scan size={18} className="text-teal-600 animate-pulse" /></div>
            <div>
              <h2 className="text-[15px] font-bold text-ink-900">{t('imaging.reviewingTitle', { modality: t('nav.imaging') })}</h2>
              <p className="text-[12px] text-ink-500 mt-0.5">{t('imaging.reviewingSubtitle')}</p>
            </div>
          </div>
          <ProcessingSteps steps={stepsList} currentStep={currentStep} />
        </Card>
      )}

      {result && !processing && (
        <div className="flex flex-col gap-6">
          <Card variant="bordered" className="border-l-4 border-l-teal-500">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-teal-600">{t('imaging.complete')}</p>
                <h2 className="break-all text-[18px] font-bold text-ink-900 mt-1">{result.fileName}</h2>
                <p className="text-[12px] text-ink-500 mt-1">{hasText(result.region) && result.region + ' · '}{t('common.analyzedOn', { date: formatDate(result.analyzedAt, i18n.language) })}</p>
              </div>
              <PriorityBadge value={urgencyLevel} />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 mt-6">
              <div className="aspect-video lg:aspect-square rounded-xl overflow-hidden bg-ink-900 flex items-center justify-center">
                {previewUrl ? <img src={previewUrl} alt={t('imaging.analyzedScan')} className="w-full h-full object-contain" /> : <FileImage size={42} className="text-ink-500" />}
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-ink-400 mb-2">{t('imaging.summaryTitle')}</p>
                <p className="text-[14px] text-ink-600 leading-relaxed">{result.summary}</p>
                <XRayScope result={result} />
                <ImagingPriorityNotice urgencyLevel={urgencyLevel} />
              </div>
            </div>
          </Card>

          {findings.length > 0 && (
            <Card variant="default">
              <div className="flex items-center gap-2 mb-4">
                <Scan size={17} className="text-teal-600" />
                <h2 className="text-[16px] font-bold text-ink-900">{t('imaging.observedAreas')}</h2>
              </div>
              <div className="divide-y divide-surface-100">
                {findings.map((item) => (
                  <div key={item.label} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6">
                    <p className="text-[13px] font-bold text-ink-900 sm:w-40 flex-shrink-0">{item.label}</p>
                    <p className="text-[13px] text-ink-600 flex-1">{item.finding}</p>
                    <ModelScore value={item.confidence} />
                  </div>
                ))}
              </div>
            </Card>
          )}

          {hasText(result.nextStep) && (
            <Card variant="default" className="border-l-4 border-warning-500">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle size={17} className="text-warning-600" />
                <h2 className="text-[15px] font-bold text-ink-900">{t('imaging.followUp')}</h2>
              </div>
              <p className="text-[13px] text-ink-600 leading-relaxed">{result.nextStep}</p>
            </Card>
          )}
          {hasText(result.disclaimer) && (
            <Card variant="ghost" className="flex items-start gap-3">
              <ShieldCheck size={17} className="text-brand-500 mt-0.5 flex-shrink-0" />
              <p className="text-[12px] text-ink-500 leading-relaxed">{result.disclaimer}</p>
            </Card>
          )}
          <div className="flex flex-col sm:flex-row justify-between gap-3">
            <Button type="button" variant="outline" size="sm" onClick={clearFile} leftIcon={<Upload size={15} />}>{t('imaging.analyzeAnother')}</Button>
            <p className="text-[11px] text-ink-400 self-center">{t('imaging.keepOriginal')}</p>
          </div>
        </div>
      )}
    </>
  )
}
