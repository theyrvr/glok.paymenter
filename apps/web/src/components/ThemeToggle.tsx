import { useEffect, useState } from 'react'
import { I } from './icons'

/** Dark is the default; light is opt-in and remembered. */
export function ThemeToggle() {
  // starts as the default and reads the page after mount, so the prerendered landing hydrates without a mismatch
  const [theme, setTheme] = useState('dark')
  useEffect(() => setTheme(document.documentElement.dataset.theme ?? 'dark'), [])
  const flip = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('suypay-theme', next) } catch { /* private mode */ }
    setTheme(next)
  }
  return <button className="icon-btn theme-toggle" onClick={flip} aria-label="Alternar tema" title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}><span key={theme} className="theme-ic">{theme === 'dark' ? <I.sun /> : <I.moon />}</span></button>
}
