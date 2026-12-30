import { useTranslation } from 'react-i18next'
import React from 'react'
import { Info } from 'lucide-react'
import Card from './Card'

export default function DietaryGuidance({ parameters = [], urgencyLevel }) {
  const { t } = useTranslation()
  const items = parameters.flatMap((parameter) =>
    (Array.isArray(parameter.dietaryGuidance) ? parameter.dietaryGuidance : [])
      .map((guidance) => ({ parameterName: parameter.name, ...guidance }))
  )

  if (!items.length) {
    const urgency = String(urgencyLevel || '').toLowerCase()
    if (urgency === 'high' || urgency === 'critical') {
      return (
        <Card variant="ghost">
          <p className="text-[13px] text-ink-600">
            {t('reports.dietUrgent')}
          </p>
        </Card>
      )
    }

    if (parameters.some((parameter) => parameter.status === 'High' || parameter.status === 'high')) {
      return (
        <Card variant="ghost">
          <p className="text-[13px] text-ink-600">
            {t('reports.dietUnavailable')}
          </p>
        </Card>
      )
    }

    return null
  }

  return (
    <Card variant="bordered" className="border-l-4 border-l-success-500">
      <div className="flex items-center gap-2 mb-3">
        <Info size={17} className="text-success-600" />
        <h2 className="text-[15px] font-bold text-ink-900">{t('reports.dietTitle')}</h2>
      </div>
      <p className="text-[12px] text-ink-500 mb-4">
        {t('reports.dietIntro')}
      </p>
      <ul className="flex flex-col gap-4">
        {items.map((item, index) => (
          <li key={`${item.parameterName}-${item.id}-${index}`} className="text-[13px] text-ink-600 leading-relaxed">
            <span className="font-semibold text-ink-900">{item.parameterName}: </span>
            {item.text}
            {' '}
            <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">
              {item.source}
            </a>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-ink-500 mt-4">
        {t('reports.dietWarning')}
      </p>
    </Card>
  )
}
