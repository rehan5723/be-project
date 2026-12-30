import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react'

const ToastContext = createContext(null)
let nextId = 0

const variants = {
  success: { icon: CheckCircle2, color: 'bg-success-50 text-success-700' },
  error: { icon: XCircle, color: 'bg-danger-50 text-danger-700' },
  warning: { icon: AlertTriangle, color: 'bg-warning-50 text-warning-700' },
  info: { icon: Info, color: 'bg-brand-50 text-brand-600' },
  loading: { icon: Loader2, color: 'bg-brand-50 text-brand-600' },
}

function ToastItem({ id, type, title, message, duration, leaving, dismiss, remove }) {
  const { t } = useTranslation()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const { icon: Icon, color } = variants[type] || variants.info

  useEffect(() => {
    if (leaving) {
      const timer = setTimeout(() => remove(id), 180)
      return () => clearTimeout(timer)
    }
    if (duration > 0 && !hovered && !focused) {
      const timer = setTimeout(() => dismiss(id), duration)
      return () => clearTimeout(timer)
    }
  }, [id, duration, leaving, hovered, focused, dismiss, remove])

  return (
    <div
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onKeyDown={event => { if (event.key === 'Escape') dismiss(id) }}
      className={`notification ${leaving ? 'notification-exit' : ''} pointer-events-auto flex items-start gap-3 rounded-xl border border-surface-200 bg-white p-3 shadow-card-hover`}
    >
      <span className={`shrink-0 rounded-lg p-2 ${color}`} aria-hidden="true">
        <Icon size={18} className={type === 'loading' ? 'motion-safe:animate-spin' : ''} />
      </span>
      <div className="min-w-0 flex-1 self-center break-words" role={type === 'error' ? 'alert' : 'status'} aria-atomic="true">
        {title && <p className="text-sm font-semibold leading-5 text-ink-900">{title}</p>}
        {message && <p className="mt-0.5 text-[13px] leading-5 text-ink-500">{message}</p>}
      </div>
      <button type="button" onClick={() => dismiss(id)} aria-label={t('common.dismiss')}
        className="shrink-0 rounded-lg p-2 text-ink-500 hover:bg-surface-100 focus-visible:ring-2 focus-visible:ring-brand-500">
        <X size={16} />
      </button>
    </div>
  )
}

export function ToastProvider({ children }) {
  const { t } = useTranslation()
  const [toasts, setToasts] = useState([])
  const remove = useCallback(id => setToasts(items => items.filter(item => item.id !== id)), [])
  const dismiss = useCallback(id => {
    setToasts(items => items.map(item => item.id === id ? { ...item, leaving: true } : item))
  }, [])

  const toast = useCallback(({ type = 'info', title, message, duration }) => {
    const id = ++nextId
    const timeout = duration ?? (type === 'loading' ? 0 : type === 'error' ? 8000 : 5000)
    setToasts(items => {
      const others = items.filter(item => type === 'loading' || item.type !== type ||
        item.title !== title || item.message !== message)
      return [...others, { id, type, title, message, duration: timeout }]
    })
    return id
  }, [])

  return (
    <ToastContext.Provider value={{ toast, dismiss }}>
      {children}
      {createPortal(
        <section aria-label={t('common.notifications')}
          className="pointer-events-none fixed inset-x-3 top-3 z-[80] flex max-h-[85dvh] flex-col gap-2 overflow-y-auto p-1 sm:left-auto sm:right-4 sm:top-4 sm:w-96">
          {toasts.map(item => <ToastItem key={item.id} {...item} dismiss={dismiss} remove={remove} />)}
        </section>, document.body
      )}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used within <ToastProvider>')
  return context
}

// Avoid flashing a second indicator for fast requests. Never leave a stale
// loading notification after navigation, rejection or completion.
export function useLoadingToast(pending, title) {
  const { toast, dismiss } = useToast()
  useEffect(() => {
    if (!pending) return
    let id
    const timer = setTimeout(() => { id = toast({ type: 'loading', title }) }, 600)
    return () => {
      clearTimeout(timer)
      if (id) dismiss(id)
    }
  }, [pending, title, toast, dismiss])
}
