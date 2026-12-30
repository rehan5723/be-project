import { useTranslation } from 'react-i18next'

export default function ReportAssessment({ result }) {
  const { t } = useTranslation()
  const assessment = result.rangeAssessment
  if (!assessment) return null
  const urgent = ['high', 'critical'].includes(result.urgencyLevel)
  return (
    <section className="rounded-xl border border-surface-200 bg-surface-50 p-4 text-sm text-ink-700 space-y-2">
      <h3 className="font-bold text-ink-900">{t('reports.assessment.' + assessment.status)}</h3>
      <p>{t('reports.assessment.coverage', { compared: assessment.compared, total: assessment.total })}</p>
      {assessment.usedFallback && <p>{t('reports.assessment.profile')}</p>}
      <p className="font-medium">{urgent ? result.nextStep : t('reports.assessment.urgency')}</p>
    </section>
  )
}
