import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { useInPageLinks } from '../../web/src/lib/router'
import { setMeta } from '../../web/src/lib/seo'
import { Privacy, Terms, WalletDisclosure } from '../../web/src/pages/Legal'
import { ErrorBoundary } from '../../web/src/pages/NotFound'
import { Pay } from '../../web/src/pages/Pay'
import { startFlow } from '../../web/src/ui/flow'
import '../../web/src/styles/ui.css'
import '../../web/src/styles/app.css'

function Checkout() {
  useInPageLinks()
  useEffect(() => {
    setMeta({ title: 'Pagamento · Sarah', description: 'Página segura de pagamento por Pix, boleto ou cartão.', noindex: true })
  }, [])
  return <Routes>
    <Route path="/privacidade" element={<Privacy />} />
    <Route path="/termos" element={<Terms />} />
    <Route path="/carteira" element={<WalletDisclosure />} />
    <Route path="/:id" element={<Pay />} />
    <Route path="/pay/:id" element={<Pay />} />
    <Route path="*" element={<Pay />} />
  </Routes>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter><Checkout /></BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)
requestAnimationFrame(() => requestAnimationFrame(() => startFlow()))
