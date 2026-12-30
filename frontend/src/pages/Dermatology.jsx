import { AnalysisGuide, AnalysisPage, UploadArea } from '../components/common/AnalysisUI'
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hasScore, hasText, ModelScore, PriorityBadge, textItems } from '../components/common/ClassificationResult'
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Stethoscope,
  Upload,
} from 'lucide-react'
import Card from '../components/common/Card'
import Badge from '../components/common/Badge'
import Button from '../components/common/Button'
import { ProcessingSteps } from '../components/common/Loading'
import { useLoadingToast, useToast } from '../components/common/Toast'
import { analyzeDermatologyImage, analyzeDermatologySymptoms } from '../services/api'

function formatDate(value, lang) {
  return new Intl.DateTimeFormat(lang?.startsWith('hi') ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

export default function Dermatology() {
  const { t, i18n } = useTranslation()
  const [mode, setMode] = useState('image')
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [symptoms, setSymptoms] = useState('')
  const [result, setResult] = useState(null)
  const [processing, setProcessing] = useState(false)
  useLoadingToast(processing, t('dermatology.reviewingTitle'))
  const [currentStep, setCurrentStep] = useState(0)
  const [aiProcessingConsent, setAiProcessingConsent] = useState(false)
  const { toast } = useToast()

  const conditions = (result?.possibleConditions || []).filter((item) => hasText(item?.name))
  const precautions = textItems(result?.generalPrecautions)
  const avoid = textItems(result?.thingsToAvoid)
  const guidance = hasText(result?.whenToSeek) ? result.whenToSeek : result?.nextStep
  const rawSteps = t('dermatology.steps', { returnObjects: true })
  const stepsList = Array.isArray(rawSteps) ? rawSteps : []
  const rawTips = t('dermatology.tips', { returnObjects: true })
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
    }, 700)
    return () => clearInterval(timer)
  }, [processing, stepsList.length])

  function selectFile(nextFile) {
    if (!nextFile) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(nextFile.type)) {
      toast({ type: 'error', title: t('dermatology.toasts.unsupportedTitle'), message: t('dermatology.toasts.unsupportedMsg') })
      return
    }
    if (nextFile.size > 10 * 1024 * 1024) {
      toast({ type: 'error', title: t('dermatology.toasts.tooLargeTitle'), message: t('dermatology.toasts.tooLargeMsg') })
      return
    }
    setFile(nextFile)
    setResult(null)
    setAiProcessingConsent(false)
  }

  async function handleAnalyze() {
    if (processing) return
    if (mode === 'image' && !file) {
      toast({ type: 'warning', title: t('dermatology.toasts.uploadFirstTitle'), message: t('dermatology.toasts.uploadFirstMsg') })
      return
    }
    if (mode === 'symptoms' && symptoms.trim().length < 12) {
      toast({ type: 'warning', title: t('dermatology.toasts.addDetailTitle'), message: t('dermatology.toasts.addDetailMsg') })
      return
    }
    if (!aiProcessingConsent) {
      toast({ type: 'warning', title: t('dermatology.toasts.privacyTitle'), message: t('dermatology.toasts.privacyMsg') })
      return
    }

    setProcessing(true)
    setCurrentStep(0)
    setResult(null)
    try {
      const analysis = mode === 'image'
        ? await analyzeDermatologyImage(file, aiProcessingConsent)
        : await analyzeDermatologySymptoms(symptoms.trim(), aiProcessingConsent)
      setResult(analysis)
      setCurrentStep(Math.max(0, stepsList.length - 1))
    } catch (error) {
      toast({ type: 'error', title: t('dermatology.toasts.failedTitle'), message: error.message || t('dermatology.toasts.failedMsg') })
    } finally {
      setProcessing(false)
    }
  }

  function clearInput() {
    setFile(null)
    setSymptoms('')
    setResult(null)
    setAiProcessingConsent(false)
  }

  return (
    <AnalysisPage icon={Stethoscope} title={t('dermatology.title')} description={t('dermatology.subtitle')}>
      {!result && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <Card variant="bordered" padding="none" className="min-w-0 p-4 sm:p-6">
            <div className="flex p-1 rounded-xl bg-surface-100 mb-6">
              {[['image', t('dermatology.uploadMode')], ['symptoms', t('dermatology.symptomsMode')]].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  disabled={processing} aria-pressed={mode === value}
                  onClick={() => { setMode(value); setResult(null); setAiProcessingConsent(false) }}
                  className={`flex-1 h-10 rounded-lg text-[13px] font-semibold transition-colors ${mode === value ? 'bg-white text-brand-600 shadow-sm' : 'text-ink-500 hover:text-ink-900'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === 'image' ? (
              <UploadArea title={t('dermatology.dropTitle')} accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                formats={t('upload.dermatology')} file={file} preview={previewUrl}
                onSelect={files => selectFile(files[0])} onRemove={clearInput} busy={processing} />
            ) : (
              <div>
                <label htmlFor="symptoms" className="text-[13px] font-semibold text-ink-900">{t('dermatology.symptomsLabel')}</label>
                <p className="text-[12px] text-ink-500 mt-1">{t('dermatology.symptomsHint')}</p>
                <textarea
                  id="symptoms" disabled={processing}
                  value={symptoms}
                  onChange={(event) => { setSymptoms(event.target.value); setAiProcessingConsent(false) }}
                  rows={9}
                  maxLength={1200}
                  placeholder={t('dermatology.symptomsPlaceholder')}
                  className="mt-4 w-full rounded-xl border border-surface-200 bg-white px-4 py-3 text-[13px] text-ink-900 placeholder:text-ink-300 resize-none focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                />
                <p className="text-right text-[11px] text-ink-400 mt-1">{symptoms.length}/1200</p>
              </div>
            )}

            <label className="mt-4 flex items-start gap-2.5 text-[13px] leading-5 text-ink-500">
              <input type="checkbox" disabled={processing} checked={aiProcessingConsent} onChange={(event) => setAiProcessingConsent(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-500" />
              <span>{t('dermatology.consent')}</span>
            </label>
            <Button type="button" fullWidth size="lg" className="mt-5" loading={processing} onClick={handleAnalyze} leftIcon={<Stethoscope size={17} />}>{t('dermatology.submitButton')}</Button>
          </Card>

          <AnalysisGuide title={t('dermatology.helpfulContext')} items={tipsList} note={t('dermatology.privacyNote')} />
        </div>
      )}

      {processing && (
        <Card variant="bordered" className="mt-6 max-w-xl mx-auto">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-violet-50 flex items-center justify-center"><Stethoscope size={18} className="text-violet-600 animate-pulse" /></div>
            <div>
              <h2 className="text-[15px] font-bold text-ink-900">{t('dermatology.reviewingTitle')}</h2>
              <p className="text-[12px] text-ink-500 mt-0.5">{t('dermatology.reviewingSubtitle')}</p>
            </div>
          </div>
          <ProcessingSteps steps={stepsList} currentStep={currentStep} />
        </Card>
      )}

      {result && !processing && (
        <div className="flex flex-col gap-6">
          <Card variant="bordered" className="border-l-4 border-l-violet-500">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-violet-600">{t('dermatology.complete')}</p>
                <h2 className="text-[18px] font-bold text-ink-900 mt-1">{conditions.length ? t('dermatology.possibleMatches') : t('dermatology.noMatches')}</h2>
                <p className="text-[12px] text-ink-500 mt-1">{result.method === 'image' ? file?.name || t('dermatology.image') : t('dermatology.symptomsMode')} · {t('common.analyzedOn', { date: formatDate(result.analyzedAt, i18n.language) })}</p>
              </div>
              <PriorityBadge value={result.urgencyLevel} />
            </div>
            <p className="text-[13px] text-ink-600 leading-relaxed mt-5">{t('dermatology.notADiagnosis')}</p>
          </Card>

          {conditions.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {conditions.map((condition, index) => (
                <Card key={condition.name || index} variant={index === 0 ? 'elevated' : 'bordered'} className={index === 0 ? 'border-t-4 border-violet-500' : ''}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-ink-400">{t('dermatology.matchLabel', { num: index + 1 })}</p>
                      <h2 className="text-[16px] font-bold text-ink-900 mt-1">{condition.name}</h2>
                    </div>
                    <ModelScore value={condition.confidence} />
                  </div>
                  {hasScore(condition.confidence) && (
                    <div className="h-2 rounded-full bg-surface-100 overflow-hidden mt-4">
                      <div className="h-full rounded-full bg-violet-500" style={{ width: `${condition.confidence * 100}%` }} />
                    </div>
                  )}
                  <p className="text-[12px] text-ink-500 leading-relaxed mt-4">{condition.description}</p>
                  <div className="flex flex-wrap gap-1.5 mt-4">
                    {textItems(condition.matchingSymptoms).map((item) => <Badge key={item} variant="brand" size="sm">{item}</Badge>)}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {(precautions.length > 0 || avoid.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {precautions.length > 0 && (
                <Card variant="default">
                  <div className="flex items-center gap-2 mb-4">
                    <CheckCircle2 size={17} className="text-success-500" />
                    <h2 className="text-[15px] font-bold text-ink-900">{t('dermatology.precautions')}</h2>
                  </div>
                  <ul className="flex flex-col gap-3">
                    {precautions.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-[13px] text-ink-600">
                        <CheckCircle2 size={15} className="text-success-500 mt-0.5 flex-shrink-0" />{item}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {avoid.length > 0 && (
                <Card variant="default" className="border-l-4 border-warning-500">
                  <div className="flex items-center gap-2 mb-4">
                    <AlertTriangle size={17} className="text-warning-600" />
                    <h2 className="text-[15px] font-bold text-ink-900">{t('dermatology.avoid')}</h2>
                  </div>
                  <ul className="flex flex-col gap-3">
                    {avoid.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-[13px] text-ink-600">
                        <AlertTriangle size={15} className="text-warning-600 mt-0.5 flex-shrink-0" />{item}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          )}

          {hasText(guidance) && (
            <Card variant="ghost" className="flex items-start gap-3">
              <AlertTriangle size={17} className="text-danger-500 mt-0.5 flex-shrink-0" />
              <div>
                <h2 className="text-[14px] font-bold text-ink-900">{hasText(result.whenToSeek) ? t('dermatology.whenToSeek') : t('analysisDetails.nextStep')}</h2>
                <p className="text-[12px] text-ink-500 leading-relaxed mt-1">{guidance}</p>
              </div>
            </Card>
          )}
          {hasText(result.disclaimer) && (
            <Card variant="ghost" className="flex items-start gap-3">
              <ShieldCheck size={17} className="text-brand-500 mt-0.5 flex-shrink-0" />
              <p className="text-[12px] text-ink-500 leading-relaxed">{result.disclaimer}</p>
            </Card>
          )}
          <div className="flex flex-col sm:flex-row justify-between gap-3">
            <Button type="button" variant="outline" size="sm" onClick={clearInput} leftIcon={<Upload size={15} />}>{t('dermatology.startAnother')}</Button>
            <p className="text-[11px] text-ink-400 self-center">{t('dermatology.clinicianNote')}</p>
          </div>
        </div>
      )}
    </AnalysisPage>
  )
}
