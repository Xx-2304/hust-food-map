import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'

export function MapDialog({
  children,
  query,
  onSearch,
  onClose,
}: {
  children: ReactNode
  query: string
  onSearch: (query: string) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const composingRef = useRef(false)
  const [draft, setDraft] = useState(query)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-label={t('Bản đồ các quán', 'Map of food places')}
      className="map-dialog"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <header className="map-toolbar">
        <button type="button" className="ui-button ui-button-secondary gap-1.5" onClick={onClose} autoFocus>
          <span aria-hidden="true">←</span>
          {t('Quay lại', 'Back')}
        </button>
        <label className="search-field">
          <span className="sr-only">{t('Tìm món hoặc quán')}</span>
          <input
            type="search"
            placeholder={t('Tìm món hoặc quán')}
            value={draft}
            onCompositionStart={() => { composingRef.current = true }}
            onCompositionEnd={(event) => {
              composingRef.current = false
              onSearch(event.currentTarget.value)
            }}
            onChange={(event) => {
              const value = event.target.value
              setDraft(value)
              if (!composingRef.current) onSearch(value)
            }}
          />
        </label>
      </header>
      {children}
    </dialog>
  )
}
