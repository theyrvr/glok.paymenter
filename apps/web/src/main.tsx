import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { onCheckoutHost } from './lib/router'
import { App } from './App'
import { SessionProvider } from './lib/session'
import { ErrorBoundary } from './pages/NotFound'
import { ConfirmProvider, ToastProvider } from './ui'
import { startFlow } from './ui/flow'
import { API } from './lib/api'
import { isDesktopApp, isNativeApp, startAppShell, startDesktopShell } from './lib/native'
import './styles/ui.css'
import './styles/app.css'

const root = document.getElementById('root')!
const tree = (
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {onCheckoutHost() ? <App /> : <SessionProvider>
          <ToastProvider>
            <ConfirmProvider>
              <App />
            </ConfirmProvider>
          </ToastProvider>
        </SessionProvider>}
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>
)

// The landing is prerendered at build (src/prerender.tsx): pick up that HTML instead of drawing it again,
// so nothing blinks or replays when the script arrives. Every other screen starts empty and renders here.
if (root.dataset.prerendered === '/' && location.pathname === '/') hydrateRoot(root, tree)
else createRoot(root).render(tree)

// From the first frame on, whatever appears or leaves the screen animates (ui/flow.ts). Started after the first
// render, so the screen that opens is the still frame.
requestAnimationFrame(() => requestAnimationFrame(() => startFlow()))

// Inside the phone app: links out open in the browser, sign-in comes back from it, splash and status bar (lib/native.ts)
if (isNativeApp()) void startAppShell(API)
// Inside the computer app: the same, plus the Discord status (lib/native.ts, desktop/)
if (isDesktopApp()) startDesktopShell(API)
