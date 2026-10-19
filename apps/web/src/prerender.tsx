// Build-time render of the landing (see vite.config.ts → prerender). Crawlers, link previews and a slow phone all see
// the real page before any script runs; main.tsx then hydrates this same HTML. Toasts and dialogs are portals and
// start empty on the client, so they are left out here.
import './ssr-shim'
import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server'
import { App } from './App'
import { SessionProvider } from './lib/session'
import { ErrorBoundary } from './pages/NotFound'

export function render(url: string) {
  return renderToString(
    <StrictMode>
      <ErrorBoundary>
        <StaticRouter location={url}>
          <SessionProvider><App /></SessionProvider>
        </StaticRouter>
      </ErrorBoundary>
    </StrictMode>,
  )
}
