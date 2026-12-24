import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { LanguageProvider } from './i18n'
import { Explore } from './discovery/Explore'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Không tìm thấy phần tử gốc #root')
}

createRoot(rootElement).render(
  <StrictMode>
    <LanguageProvider>
      <Explore />
    </LanguageProvider>
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker registration is optional when running over non-HTTPS LAN.
    })
  })
}
