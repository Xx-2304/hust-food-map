import { useEffect, useRef, useState } from 'react'
import { useI18n } from './i18n'

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua)
  return isIos && isSafari
}

export function PwaInstallButton() {
  const { t } = useI18n()
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(isStandaloneMode)
  const [iosGuide, setIosGuide] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (installed) return
    setIosGuide(isIosSafari())

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setDeferredPrompt(event as BeforeInstallPromptEvent)
    }
    const onAppInstalled = () => {
      setInstalled(true)
      setDeferredPrompt(null)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [installed])

  if (installed || (!deferredPrompt && !iosGuide)) return null

  async function handleClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt()
      const choice = await deferredPrompt.userChoice
      if (choice.outcome === 'accepted') {
        setInstalled(true)
      }
      setDeferredPrompt(null)
      return
    }
    dialogRef.current?.showModal()
  }

  return (
    <>
      <button
        type="button"
        className="settings-trigger pwa-install-trigger"
        onClick={() => void handleClick()}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12m0 0-4-4m4 4 4-4" />
          <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </svg>
        <span>{t('Cài app', 'Install')}</span>
      </button>
      {iosGuide && (
        <dialog ref={dialogRef} aria-labelledby="pwa-ios-title" className="settings-dialog">
          <form method="dialog">
            <h2 id="pwa-ios-title">{t('Cài Bách khoa Food Map', 'Install Bách khoa Food Map')}</h2>
            <p className="text-sm text-[var(--muted)]">
              {t(
                'Trên Safari (iPhone/iPad), bạn có thể thêm ứng dụng ra màn hình chính:',
                'On Safari (iPhone/iPad), add this app to your Home Screen:',
              )}
            </p>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">
              <li>{t('Chạm nút Chia sẻ (biểu tượng mũi tên lên) ở thanh dưới cùng.', 'Tap the Share button at the bottom of Safari.')}</li>
              <li>{t('Chọn "Thêm vào MH chính" (Add to Home Screen).', 'Select "Add to Home Screen".')}</li>
              <li>{t('Bấm "Thêm" để mở như ứng dụng độc lập.', 'Tap "Add" to launch it like a native app.')}</li>
            </ol>
            <button className="ui-button ui-button-primary mt-4 w-full" value="done">
              {t('Đã hiểu', 'Got it')}
            </button>
          </form>
        </dialog>
      )}
    </>
  )
}
