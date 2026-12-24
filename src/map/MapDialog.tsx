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
        <form
          className="map-search-form"
          onSubmit={(event) => {
            event.preventDefault()
            onSearch(draft)
          }}
        >
          <label className="search-field">
            <span className="sr-only">{t('Tìm món hoặc quán')}</span>
            <input
              type="search"
              enterKeyHint="search"
              placeholder={t('Tìm món hoặc quán')}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          {draft.trim() !== query.trim() && (
            <button type="submit" className="ui-button ui-button-primary">
              {t('Tìm', 'Search')}
            </button>
          )}
        </form>
      </header>
      {children}
    </dialog>
  )
}
