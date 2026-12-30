import React from 'react'
import { useTranslation } from 'react-i18next'
import Badge from './Badge'

export function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

export function textItems(values) {
  return Array.isArray(values) ? values.filter(hasText) : []
}

export function urgencyLevel(value) {
  const level = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return ['low', 'moderate', 'high', 'critical'].includes(level) ? level : 'unknown'
}

export function PriorityBadge({ value }) {
  const { t } = useTranslation()
  const level = urgencyLevel(value)
  if (level === 'unknown') return <Badge variant="default">{t('common.notAssessed')}</Badge>
  return <Badge variant={level} dot>{t('analysisDetails.priority', { level: t(`common.${level}`) })}</Badge>
}

// Older records may contain a numeric model score. Missing scores have no numeric equivalent.
export function hasScore(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1
}

export function ModelScore({ value }) {
  const { t } = useTranslation()
  if (!hasScore(value)) return null
  const percent = value * 100
  const score = percent > 0 && percent < 1 ? '<1' : percent > 99 && percent < 100 ? '>99' : Math.round(percent)
  return <Badge variant="info" size="sm">{t('analysisDetails.modelScore', { score })}</Badge>
}

export function XRayScope({ result }) {
  const { t } = useTranslation()
  if (result.type === 'mri') return null
  const normal = result.findings?.some((item) => hasText(item?.label) && item.label.trim().toLowerCase() === 'normal')
    || /^normal\.?$/i.test(result.summary?.trim?.())
  return (
    <p className="text-[12px] text-ink-500 leading-relaxed mt-3">
      {t(normal ? 'imaging.normalScope' : 'imaging.classificationScope')}
    </p>
  )
}
