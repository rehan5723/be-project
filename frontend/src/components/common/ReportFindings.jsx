import React from 'react'
import { useTranslation } from 'react-i18next'

export default function ReportFindings({ result }) {
  const { t } = useTranslation()
  const findings = Array.isArray(result.morphology) ? result.morphology : []
  const conflicts = result.insights ? [] : result.parameters?.filter(row => row.unitScaleConflict) || []
  if (!findings.length && !conflicts.length) return null
  return (
    <section className="space-y-2 text-sm text-ink-700">
      {conflicts.map(row => (
        <p key={row.name} className="font-semibold text-amber-800">
          {row.name} — {t('reports.scaleConflict')}
        </p>
      ))}
      {findings.length > 0 && <h3 className="font-bold">{t('reports.morphology')}</h3>}
      {findings.map(text => <p key={text}>{text}</p>)}
    </section>
  )
}
