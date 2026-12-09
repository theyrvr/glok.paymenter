import { useEffect, useRef, useState } from 'react'
import { Button } from '../ui'
import { turnstileSiteKey } from '../lib/password-auth-ui'

type Widget = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string
  remove: (id: string) => void
}
declare global { interface Window { turnstile?: Widget } }

const scriptUrl = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

export function Turnstile({ action, onToken }: { action: string; onToken: (token: string) => void }) {
  const element = useRef<HTMLDivElement>(null)
  const onTokenRef = useRef(onToken)
  onTokenRef.current = onToken
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    let widget: string | undefined
    let script: HTMLScriptElement | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    onTokenRef.current('')
    setError(false)
    const fail = () => { if (alive) { onTokenRef.current(''); setError(true) } }
    const render = () => {
      if (!alive || widget || !element.current) return
      if (!window.turnstile) return fail()
      if (timer) clearTimeout(timer)
      try {
        widget = window.turnstile.render(element.current, {
          sitekey: turnstileSiteKey, action, theme: 'auto', size: 'flexible',
          callback: (token: string) => { if (alive) { setError(false); onTokenRef.current(token) } },
          'expired-callback': fail,
          'error-callback': () => { fail(); return true },
          'timeout-callback': fail,
        })
      } catch { fail() }
    }
    if (!turnstileSiteKey) fail()
    else if (window.turnstile) render()
    else {
      script = document.querySelector<HTMLScriptElement>(`script[src="${scriptUrl}"]`)
      if (!script) {
        script = document.createElement('script')
        script.src = scriptUrl
        script.async = true
        document.head.appendChild(script)
      }
      script.addEventListener('load', render)
      script.addEventListener('error', fail)
      timer = setTimeout(fail, 15000)
    }
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
      script?.removeEventListener('load', render)
      script?.removeEventListener('error', fail)
      if (widget) window.turnstile?.remove(widget)
    }
  }, [action, attempt])

  return <div className="auth-challenge">
    <div ref={element} />
    {error && <div role="alert"><p>Não foi possível carregar a verificação. Confira sua conexão e tente novamente.</p>
      <Button type="button" variant="secondary" onClick={() => {
        if (!window.turnstile) document.querySelector(`script[src="${scriptUrl}"]`)?.remove()
        setAttempt((value) => value + 1)
      }}>Tentar novamente</Button></div>}
  </div>
}
