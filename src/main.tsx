import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { Explore } from './discovery/Explore'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Không tìm thấy phần tử gốc #root')
}

createRoot(rootElement).render(
  <StrictMode>
    <Explore />
  </StrictMode>,
)
