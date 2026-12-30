import React from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, Apple, BookOpen, CircleHelp, ClipboardCheck, Stethoscope, TriangleAlert } from 'lucide-react'
import { measurementText, referenceText } from '../../services/reportDisplay'
import Card from './Card'

function Note({ icon: Icon, title, children }) {
  return (
    <div className="flex gap-2.5">
      <Icon size={16} className="mt-0.5 shrink-0 text-brand-600" />
      <div>
        <h4 className="font-semibold text-ink-900">{title}</h4>
        {children}
      </div>
    </div>
  )
}

export default function ReportInsights({ result }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language.startsWith('hi') ? 'hi' : 'en'
  const { insights, parameters } = result
  if (!insights?.sections) return null
  const { sections, warnings, sources, within, ruleVersion } = insights
  const normal = within > 0 && within === parameters.length
  const sourceLinks = keys => keys.map(key => (
    <a key={key} href={sources[key]} target="_blank" rel="noreferrer"
      className="text-xs text-brand-700 underline underline-offset-2 hover:text-brand-500">
      {t('insights.sources.' + key)}
    </a>
  ))

  return (
    <section aria-labelledby="report-insights" className="space-y-4 text-[13px] leading-relaxed text-ink-600">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="report-insights" className="flex items-center gap-2 text-lg font-bold text-ink-900">
          <ClipboardCheck size={20} className="text-brand-600" />{t('insights.title')}
        </h2>
        <span className="text-xs text-ink-500">{t('insights.version', { version: ruleVersion })}</span>
      </div>
      <div>
        <h3 className="font-bold text-ink-900">{t('insights.findings')}</h3>
        <p>{normal ? t('insights.normal') : t('insights.compared', { within, total: parameters.length })}</p>
      </div>
      {warnings.length > 0 && (
        <Card variant="bordered" padding="sm" className="border-amber-200 bg-amber-50">
          <h3 className="flex items-center gap-2 font-bold text-amber-900">
            <TriangleAlert size={16} />{t('insights.clarify')}
          </h3>
          <ul className="mt-2 space-y-1 text-amber-950">
            {warnings.map(({ code, indexes }) => (
              <li key={code} className="break-words">
                <strong>{[...new Set(indexes.map(i => parameters[i].name))].join(', ')}</strong>
                {' — '}{t('insights.warnings.' + code)}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className={sections.length > 1 ? 'grid gap-4 xl:grid-cols-2' : 'space-y-4'}>
        {sections.map(group => (
          <Card variant="bordered" key={group.id} className="flex flex-col gap-4">
            <h3 className="flex items-center gap-2 text-base font-bold text-ink-900">
              <Activity size={18} className="text-brand-600" />{group.title[lang]}
            </h3>
            <ul className="divide-y divide-surface-200 rounded-xl bg-surface-50 px-3">
              {group.indexes.map(index => {
                const row = parameters[index]
                return (
                  <li key={index} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0 break-words">
                      <p className="font-semibold text-ink-900">{row.name}</p>
                      <p className="text-xs">{t('reports.colRange')} · {referenceText(row)}</p>
                    </div>
                    <div className="font-semibold text-ink-900">
                      {measurementText(row)} {row.unit}
                      <span className="ml-2 rounded-md bg-amber-100 px-2 py-1 text-xs text-amber-900">
                        {t('reports.statusLabels.' + row.status.toLowerCase())}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
            <Note icon={CircleHelp} title={t('insights.meaning')}><p>{group.meaning[lang]}</p></Note>
            {group.lifestyle.length > 0 && (
              <Note icon={Apple} title={t('insights.lifestyle')}>
                {group.lifestyle.map((tip, i) => <p key={i}>{tip[lang]}</p>)}
              </Note>
            )}
            <Note icon={Stethoscope} title={t('insights.discuss')}><p>{group.discuss[lang]}</p></Note>
            <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-surface-200 pt-3">
              <BookOpen size={14} aria-label={t('insights.references')} />{sourceLinks(group.references)}
            </div>
          </Card>
        ))}
      </div>
      <div className="space-y-1 rounded-xl bg-surface-50 p-4">
        <h3 className="font-semibold text-ink-900">{t('insights.limits')}</h3>
        <p>{t('insights.scope')}</p>
        {insights.highPriority && <p>{t('reports.dietUrgent')}</p>}
        {normal && <p>{t('insights.normalDiscussion')}</p>}
        {sourceLinks(['limits'])}
      </div>
    </section>
  )
}
