import React, { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight, CheckCircle2, CloudUpload, FileText, Info, ShieldCheck, Upload, X } from 'lucide-react'
import Button from './Button'
import Card from './Card'

export function AnalysisPage({ icon: Icon, title, description, children }) {
  const { t } = useTranslation()
  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:p-6 lg:p-8">
      <nav aria-label={t('nav.breadcrumb')} className="mb-5 flex flex-wrap items-center gap-2 text-xs text-ink-500">
        <Link to="/dashboard" className="hover:text-brand-600">{t('nav.dashboard')}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{title}</span>
      </nav>
      <div className="mb-6 flex items-start gap-3">
        <div className="rounded-xl bg-brand-50 p-3 text-brand-600"><Icon size={22} /></div>
        <div>
          <h1 className="text-2xl font-bold leading-tight text-ink-900 sm:text-[27px]">{title}</h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-500">{description}</p>
        </div>
      </div>
      {children}
    </div>
  )
}

export function UploadArea({ title, accept, formats, file, preview, onSelect, onRemove, busy, onLoad, onError }) {
  const { t } = useTranslation()
  const input = useRef(null)
  const [dragging, setDragging] = useState(false)
  function choose(files) {
    setDragging(false)
    if (!busy && files.length) onSelect(files)
  }
  return (
    <div
      onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true) }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
      onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files) }}
      className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${dragging ? 'border-brand-500 bg-brand-100' : 'border-brand-200 bg-brand-50/40'}`}
    >
      <input type="file" hidden ref={input} accept={accept} disabled={busy}
        onChange={event => { choose(event.target.files); event.target.value = '' }} />
      {file ? (
        <>
          {preview ? (
            <img key={preview} src={preview} alt={t('upload.preview')} onLoad={onLoad} onError={onError}
              className="h-52 w-full rounded-lg bg-ink-900 object-contain" />
          ) : <FileText size={38} className="mx-auto mt-4 text-brand-500" />}
          <p className="mt-3 break-all text-sm font-semibold text-ink-900">{file.name}</p>
          <p className="mt-1 text-xs text-ink-500">{t('common.readyToAnalyze', { size: (file.size / 1048576).toFixed(2) })}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-1">
            <Button type="button" size="sm" variant="outline" disabled={busy} leftIcon={<ArrowLeftRight size={15} />}
              onClick={() => input.current.click()}>{t('upload.replace')}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} leftIcon={<X size={16} />}
              onClick={onRemove}>{t('upload.remove')}</Button>
          </div>
        </>
      ) : (
        <div className="flex min-h-[182px] flex-col items-center justify-center">
          <div className="mb-3 rounded-full bg-brand-100 p-3 text-brand-600"><CloudUpload size={24} /></div>
          <h2 className="text-base font-semibold text-ink-900">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-ink-500">{formats}</p>
          <Button type="button" size="sm" variant="outline" className="mt-4 bg-white" disabled={busy}
            leftIcon={<Upload size={15} />} onClick={() => input.current.click()}>{t('upload.choose')}</Button>
        </div>
      )}
    </div>
  )
}

export function AnalysisGuide({ title, items, note }) {
  return (
    <Card variant="bordered" padding="none" className="min-w-0 p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-bold text-ink-900">
        <ShieldCheck size={19} className="shrink-0 text-brand-500" />{title}
      </h2>
      <ul className="mt-4 space-y-4">
        {items.map(([heading, detail]) => (
          <li key={heading} className="flex items-start gap-2.5">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-brand-500" />
            <div>
              <p className="text-sm font-semibold text-ink-900">{heading}</p>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-500">{detail}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex items-start gap-2 rounded-xl bg-brand-50 p-3 text-[13px] leading-5 text-brand-800">
        <Info size={16} className="mt-0.5 shrink-0" />{note}
      </div>
    </Card>
  )
}
