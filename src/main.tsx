import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import App from './App.tsx'
import MobileApp from './MobileApp.tsx'

/** Build APK (npm run build:mobile) : version téléphone, chat seulement */
const IS_MOBILE = import.meta.env.VITE_MOBILE === '1'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {IS_MOBILE ? <MobileApp /> : <App />}
    </BrowserRouter>
  </StrictMode>,
)

// PWA : enregistre le service worker en production (l'app devient installable)
if ('serviceWorker' in navigator && import.meta.env.PROD && !IS_MOBILE) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* le SW est un bonus, l'app fonctionne sans */
    })
  })
}
