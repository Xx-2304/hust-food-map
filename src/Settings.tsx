import { useRef } from 'react'
import { useI18n } from './i18n'

export function Settings() {
  const { language, setLanguage, t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)

  return (
    <>
      <button
        type="button"
        className="settings-trigger"
        aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 2h4l.6 2.5 1.6.9 2.5-.7 2 3.5-1.9 1.8v1.9l1.9 1.8-2 3.5-2.5-.7-1.6.9L14 22h-4l-.6-2.5-1.6-.9-2.5.7-2-3.5 1.9-1.8v-1.9L3.3 8.2l2-3.5 2.5.7 1.6-.9L10 2Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        {t('Cài đặt')}
      </button>
      <dialog ref={dialogRef} aria-labelledby="settings-title" className="settings-dialog">
        <form method="dialog">
          <h2 id="settings-title">{t('Cài đặt')}</h2>
          <label htmlFor="app-language" className="field-label">{t('Ngôn ngữ')}</label>
          <select
            id="app-language"
            className="ui-field"
            value={language}
            onChange={(event) => setLanguage(event.target.value === 'en' ? 'en' : 'vi')}
          >
            <option value="vi" lang="vi">Tiếng Việt</option>
            <option value="en" lang="en">English</option>
          </select>
          <button className="ui-button ui-button-primary mt-4 w-full" value="done">
            {t('Xong')}
          </button>
        </form>
      </dialog>
    </>
  )
}
