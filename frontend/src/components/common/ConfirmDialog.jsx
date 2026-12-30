import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle } from 'lucide-react'
import Button from './Button'

export default function ConfirmDialog({ title, description, confirmLabel, pendingLabel, onCancel, onConfirm }) {
  const { t } = useTranslation()
  const titleId = useId()
  const descriptionId = useId()
  const dialog = useRef(null)
  const cancel = useRef(null)
  const submitting = useRef(false)
  const [pending, setPending] = useState(false)

  useLayoutEffect(() => {
    const element = dialog.current
    const trigger = document.activeElement
    element.showModal()
    cancel.current.focus()
    return () => {
      element.close()
      if (trigger?.isConnected) trigger.focus()
    }
  }, [])

  function cancelAction() {
    if (!submitting.current) onCancel()
  }

  async function confirmAction() {
    if (submitting.current) return
    submitting.current = true
    setPending(true)
    try {
      await onConfirm()
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={event => { event.preventDefault(); cancelAction() }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-surface-200 bg-white p-0 text-ink-900 shadow-card-hover backdrop:bg-ink-900/40">
      <div className="flex items-start gap-3 p-5 sm:p-6">
        <span className="shrink-0 rounded-xl bg-danger-50 p-2.5 text-danger-700" aria-hidden="true">
          <AlertTriangle size={21} />
        </span>
        <div>
          <h2 id={titleId} className="text-lg font-bold leading-6">{title}</h2>
          <p id={descriptionId} className="mt-2 text-sm leading-relaxed text-ink-500">{description}</p>
        </div>
      </div>
      <div className="flex flex-col gap-2 border-t border-surface-200 bg-surface-50 p-4 sm:flex-row sm:justify-end">
        <button type="button" ref={cancel} onClick={cancelAction} disabled={pending}
          className="h-11 rounded-xl px-5 text-sm font-semibold text-ink-700 hover:bg-surface-100 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60">
          {t('common.cancel')}
        </button>
        <Button type="button" variant="danger" loading={pending} onClick={confirmAction}>
          {pending ? pendingLabel : confirmLabel}
        </Button>
        <span className="sr-only" role="status">{pending ? pendingLabel : ''}</span>
      </div>
    </dialog>, document.body
  )
}
