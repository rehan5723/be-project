import { useLoadingToast } from '../components/common/Toast'
import { UploadArea } from '../components/common/AnalysisUI'
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Brain, Info } from 'lucide-react'
import Button from '../components/common/Button'
import Card from '../components/common/Card'
import { analyzeBrainMRI, getUserProfile } from '../services/api'
import { PriorityBadge } from '../components/common/ClassificationResult'

import { mriClasses } from '../services/mriDisplay'
const previewTypes = ['image/jpeg', 'image/png']

export function BrainMRIReview({ processing, error, result }) {
  const { t } = useTranslation()
  const valid = mriClasses.includes(result?.classification)

  return (
    <Card variant="bordered" padding="none" className="p-4 sm:p-6" aria-live="polite" aria-busy={processing}>
      {processing ? (
        <p className="flex items-center gap-2 text-sm font-semibold text-brand-700">
          <Brain size={18} className="animate-pulse" />{t('brainMRI.processing')}
        </p>
      ) : error || (result && !valid) ? (
        <p role="alert" className="text-sm text-danger-700">{t(error ? 'brainMRI.failed' : 'brainMRI.noClassification')}</p>
      ) : valid ? (
        <>
          <h2 className="text-sm font-semibold text-ink-700">{t('brainMRI.possible')}</h2>
          <p className="mt-1 text-xl font-bold text-ink-900">{t(`brainMRI.classes.${result.classification}`)}</p>
          <div className="mt-4 flex flex-wrap gap-3 items-center text-xs text-ink-700">
            <span>{t('brainMRI.noConfidence')}</span>
            <PriorityBadge value="unknown" />
          </div>
        </>
      ) : (
        <>
          <h2 className="text-[15px] font-bold text-ink-900">{t('brainMRI.scope')}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {mriClasses.map((key) => (
              <li key={key} className="rounded-xl bg-surface-50 border border-surface-200 p-3 text-[13px] font-semibold text-ink-700">
                {t(`brainMRI.classes.${key}`)}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-5 text-[13px] leading-relaxed text-ink-700">{t('brainMRI.disclaimer')}</p>
      <div className="mt-4 flex items-start gap-2 rounded-xl p-3 bg-brand-50 text-brand-800">
        <Info size={16} className="mt-0.5 shrink-0" />
        <p className="text-[13px] leading-relaxed">{t('brainMRI.limit')}</p>
      </div>
    </Card>
  )
}

export default function BrainMRI() {
  const { t } = useTranslation()
  const [enabled, setEnabled] = useState(false)
  const [consent, setConsent] = useState(false)
  const [processing, setProcessing] = useState(false)
  useLoadingToast(processing, t('brainMRI.processing'))
  const [result, setResult] = useState(null)

  useEffect(() => {
    let active = true
    getUserProfile().then(profile => {
      if (active) setEnabled(profile.mriDemo === true)
    }).catch(() => {})
    return () => { active = false }
  }, [])
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview.url)
  }, [preview])

  function clear(message = '') {
    setResult(null)
    setConsent(false)
    setPreview(null)
    setLoading(false)
    setError(message)
  }

  async function analyze() {
    if (!enabled || !preview || loading || processing || !consent || result) return
    setError('')
    setProcessing(true)
    try {
      setResult(await analyzeBrainMRI(preview.file, consent))
    } catch (err) {
      setError(err.status === 422 ? 'brainMRI.unverified'
        : err.code === 'MRI_UNAVAILABLE' ? 'brainMRI.offline' : 'brainMRI.failed')
    } finally {
      setProcessing(false)
    }
  }

  function select(files) {
    if (processing || !files.length) return
    setResult(null)
    setConsent(false)
    const file = files[0]
    if (files.length !== 1 || !previewTypes.includes(file.type)) return clear('brainMRI.unsupported')
    if (file.size > 10 * 1024 * 1024) return clear('brainMRI.tooLarge')
    setError('')
    setLoading(true)
    setPreview({ file, url: URL.createObjectURL(file) })
  }

  return (
    <section aria-label={t('nav.brainMRI')} className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <Card variant="bordered" padding="none" className="min-w-0 p-4 sm:p-6">
        <p className="mb-4 text-sm leading-relaxed text-ink-500">{t('brainMRI.instructions')}</p>
        <UploadArea title={t('brainMRI.drop')} accept={previewTypes.join(',')} formats={t('upload.brainMRI')}
          file={preview?.file} preview={preview?.url} busy={processing} onRemove={() => clear()}
          onSelect={select} onLoad={() => setLoading(false)} onError={() => clear('brainMRI.unreadable')} />
        {loading && <p role="status" className="mt-3 text-sm text-ink-500">{t('brainMRI.loading')}</p>}
        {error && <p className="mt-3 text-sm text-danger-700" role="alert">{t(error)}</p>}
        {enabled ? (
          <label className="mt-4 flex items-start gap-2.5 text-[13px] leading-5 text-ink-500">
            <input type="checkbox" checked={consent} disabled={processing || !preview || Boolean(result)}
              onChange={event => setConsent(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-500" />
            <span>{t('brainMRI.consent')}</span>
          </label>
        ) : <p className="mt-4 text-[13px] leading-relaxed text-ink-700">{t('brainMRI.unavailable')}</p>}
        <Button type="button" fullWidth size="lg" onClick={analyze} leftIcon={<Brain size={17} />} className="mt-5"
          disabled={!enabled || !preview || loading || processing || !consent || Boolean(result)}>
          {t(processing ? 'brainMRI.processing' : 'brainMRI.analyze')}
        </Button>
      </Card>
      <BrainMRIReview result={result} processing={processing} />
    </section>
  )
}
