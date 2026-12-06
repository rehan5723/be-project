import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

/**
 * Modal — accessible dialog overlay.
 *
 * Usage:
 *   <Modal open={open} onClose={() => setOpen(false)} title="Title">
 *     content
 *   </Modal>
 *
 * size: 'sm' | 'md' | 'lg' | 'xl' | 'full'
 */

const sizes = {
  sm:   'max-w-sm',
  md:   'max-w-lg',
  lg:   'max-w-2xl',
  xl:   'max-w-4xl',
  full: 'max-w-[92vw] max-h-[92vh]',
}

export default function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnOverlay = true,
  showCloseButton = true,
  className = '',
}) {
  const firstFocusableRef = useRef(null)

  // Trap focus & handle Escape
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement
    firstFocusableRef.current?.focus()
    const handler = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', handler)
      document.body.style.overflow = ''
      prev?.focus()
    }
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Overlay */}
      <div
        className="absolute inset-0 bg-ink-900/40"
        onClick={closeOnOverlay ? onClose : undefined}
        aria-hidden="true"
      />

      {/* Panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? 'modal-title' : undefined}
        className={[
          'relative w-full bg-white rounded-2xl shadow-modal overflow-hidden flex flex-col',
          sizes[size],
          className,
        ].join(' ')}
      >
            {/* Header */}
            {(title || showCloseButton) && (
              <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-surface-200">
                <div>
                  {title && (
                    <h2
                      id="modal-title"
                      className="text-[18px] font-bold text-ink-900"
                      ref={firstFocusableRef}
                      tabIndex={-1}
                    >
                      {title}
                    </h2>
                  )}
                  {description && (
                    <p className="text-[13px] text-ink-500 mt-0.5">{description}</p>
                  )}
                </div>
                {showCloseButton && (
                  <button
                    onClick={onClose}
                    className="ml-4 p-1.5 rounded-lg text-ink-500 hover:bg-surface-100 hover:text-ink-900 transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500"
                    aria-label="Close modal"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
            )}

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">
              {children}
            </div>

            {/* Footer */}
            {footer && (
              <div className="px-6 py-4 border-t border-surface-200 bg-surface-50 flex items-center justify-end gap-3">
                {footer}
              </div>
            )}
      </div>
    </div>,
    document.body
  )
}
