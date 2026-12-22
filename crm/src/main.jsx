import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'
import { applyBrand, brandForHost } from './lib/brands'
import InstallPrompt from './components/InstallPrompt'
import { startResponsiveTables } from './lib/responsiveTables'

// Antes de iniciar sesión ya se ve la marca de la clínica por la que se entra
applyBrand(brandForHost())

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
      <InstallPrompt />
    </BrowserRouter>
  </StrictMode>,
)

startResponsiveTables()

// App instalable: el service worker solo se registra en la versión publicada
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
