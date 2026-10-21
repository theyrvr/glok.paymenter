import { useState } from 'react'
import { Link } from 'react-router-dom'
import { I } from '../../web/src/components/icons'
import { Glide } from '../../web/src/ui/motion'
import { Menu } from '../../web/src/ui/overlay'
import { AI_MARKS } from './ai-marks'
import { apiUrl } from './nav'

/*
 * "Use com IA": the tools people build with, each with the way to give it SuyPay. Coding assistants connect to the MCP
 * server; app builders (Lovable, v0, Bolt, Replit) get the docs and call the API from their server side. The logos
 * are monochrome in the text color, like the providers'. Picking one moves the same pink marker as the docs' menus.
 */

type Tool = { id: string; name: string; mark: string; kind: string; how: string; lang: string; code: (o: { api: string; docs: string }) => string }

const PROMPT = (docs: string) => `Leia ${docs}/llms.txt (e ${docs}/llms-full.txt se precisar de detalhes) e integre a SuyPay neste projeto.
- Chame a API só do lado do servidor, com a chave em uma variável de ambiente SUYPAY_KEY. Nunca no navegador.
- Valores em centavos. Crie a cobrança com POST /v1/payments e mande o cliente para payment_url.
- Confirme o pagamento pelo webhook payment.succeeded (confira a assinatura), não pela tela.
- Comece com uma chave de teste (suy_test_...).`

export const TOOLS: Tool[] = [
  { id: 'claude', name: 'Claude', mark: 'claude', kind: 'Claude Code, app e Desktop', lang: 'bash',
    how: 'No Claude Code, um comando conecta o servidor MCP. No app do Claude, anexe o llms-full.txt ou use "Abrir no Claude" em qualquer página.',
    code: ({ api }) => `claude mcp add --transport http suypay ${api}/mcp \\\n  --header "Authorization: Bearer $SUYPAY_KEY"` },
  { id: 'codex', name: 'Codex', mark: 'openai', kind: 'CLI e extensão da OpenAI', lang: 'toml',
    how: 'Em ~/.codex/config.toml. A chave fica na variável SUYPAY_KEY, fora do arquivo.',
    code: ({ api }) => `[mcp_servers.suypay]\nurl = "${api}/mcp"\nbearer_token_env_var = "SUYPAY_KEY"` },
  { id: 'chatgpt', name: 'ChatGPT', mark: 'openai', kind: 'Chat', lang: 'text',
    how: 'Use "Abrir no ChatGPT" no topo de qualquer página, ou cole este pedido com o endereço das docs.',
    code: ({ docs }) => PROMPT(docs) },
  { id: 'lovable', name: 'Lovable', mark: 'lovable', kind: 'Cria apps', lang: 'text',
    how: 'Guarde a chave em Secrets (Supabase) como SUYPAY_KEY e cole este pedido no chat do projeto. A Lovable cria a Edge Function que chama a SuyPay.',
    code: ({ docs }) => PROMPT(docs) },
  { id: 'cursor', name: 'Cursor', mark: 'cursor', kind: 'Editor', lang: 'json',
    how: 'Em .cursor/mcp.json (no projeto) ou em Settings → MCP.',
    code: ({ api }) => `{\n  "mcpServers": {\n    "suypay": {\n      "url": "${api}/mcp",\n      "headers": { "Authorization": "Bearer \${env:SUYPAY_KEY}" }\n    }\n  }\n}` },
  { id: 'copilot', name: 'GitHub Copilot', mark: 'copilot', kind: 'VS Code', lang: 'json',
    how: 'Em .vscode/mcp.json. O VS Code pede a chave na primeira vez e guarda com segurança.',
    code: ({ api }) => `{\n  "inputs": [{ "id": "suypay-key", "type": "promptString", "description": "Chave da SuyPay", "password": true }],\n  "servers": {\n    "suypay": {\n      "type": "http",\n      "url": "${api}/mcp",\n      "headers": { "Authorization": "Bearer \${input:suypay-key}" }\n    }\n  }\n}` },
  { id: 'windsurf', name: 'Windsurf', mark: 'windsurf', kind: 'Editor', lang: 'json',
    how: 'Em ~/.codeium/windsurf/mcp_config.json.',
    code: ({ api }) => `{\n  "mcpServers": {\n    "suypay": {\n      "serverUrl": "${api}/mcp",\n      "headers": { "Authorization": "Bearer \${env:SUYPAY_KEY}" }\n    }\n  }\n}` },
  { id: 'gemini', name: 'Gemini', mark: 'gemini', kind: 'Gemini CLI', lang: 'json',
    how: 'Em ~/.gemini/settings.json.',
    code: ({ api }) => `{\n  "mcpServers": {\n    "suypay": {\n      "httpUrl": "${api}/mcp",\n      "headers": { "Authorization": "Bearer $SUYPAY_KEY" }\n    }\n  }\n}` },
  { id: 'v0', name: 'v0', mark: 'v0', kind: 'Cria apps', lang: 'text',
    how: 'Adicione SUYPAY_KEY nas variáveis de ambiente do projeto e cole o pedido. As rotas de API do Next.js chamam a SuyPay.',
    code: ({ docs }) => PROMPT(docs) },
  { id: 'bolt', name: 'Bolt', mark: 'bolt', kind: 'Cria apps', lang: 'text',
    how: 'Ponha SUYPAY_KEY no .env do projeto e cole o pedido.',
    code: ({ docs }) => PROMPT(docs) },
  { id: 'replit', name: 'Replit', mark: 'replit', kind: 'Cria apps', lang: 'text',
    how: 'Guarde a chave em Secrets como SUYPAY_KEY e cole o pedido no Agent.',
    code: ({ docs }) => PROMPT(docs) },
]

export function Mark({ id, size = 22 }: { id: string; size?: number }) {
  const m = AI_MARKS[id]
  if (!m) return null
  return <svg className="ai-mark" width={size} height={size} viewBox={m.viewBox} aria-hidden="true"><path d={m.d} fill="currentColor" fillRule="evenodd" /></svg>
}

/** The row of logos (docs home): each one opens the tool on the "Use com IA" page */
export function AiLogos() {
  return (
    <div className="ai-logos">
      {TOOLS.filter((t) => t.id !== 'chatgpt').map((t) => <Link key={t.id} to={`/ai?tool=${t.id}`} className="ai-logo" title={t.name}><Mark id={t.mark} /><span>{t.name}</span></Link>)}
    </div>
  )
}

export function AiTools() {
  const wanted = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('tool') : null
  const [id, setId] = useState(TOOLS.some((t) => t.id === wanted) ? wanted! : 'claude')
  const [copied, setCopied] = useState(false)
  const tool = TOOLS.find((t) => t.id === id)!
  const code = tool.code({ api: apiUrl(), docs: location.origin })
  const copy = () => { navigator.clipboard?.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1400) }
  return (
    <section className="ai-tools" aria-label="Ferramentas de IA">
      <div className="ai-pick" role="tablist">
        <Glide selector=".is-active" dep={id} axis="x" />
        {TOOLS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === id} className={t.id === id ? 'is-active' : ''} onClick={() => setId(t.id)}>
            <Mark id={t.mark} size={20} /><span>{t.name}</span>
          </button>
        ))}
      </div>
      <div className="ai-panel" key={id}>
        <div className="ai-panel-head"><b>{tool.name}</b><small>{tool.kind}</small></div>
        <p>{tool.how}</p>
        <figure className="codeblock"><figcaption><span>{tool.lang === 'text' ? 'Pedido' : tool.lang.toUpperCase()}</span><button type="button" className={copied ? 'is-ok' : ''} onClick={copy}>{copied ? 'Copiado' : 'Copiar'}</button></figcaption><pre><code>{code}</code></pre></figure>
      </div>
    </section>
  )
}

/**
 * "Copiar página" at the top of every page: the page as Markdown, or opened in a chat that reads it. The arrow opens
 * the panel's own Menu (popover on desktop, sheet on a phone), so it opens and leaves like every other menu.
 */
export function PageAi({ slug, md }: { slug: string; md: string }) {
  const [copied, setCopied] = useState(false)
  const url = `${location.origin}/${slug}.md`
  const ask = encodeURIComponent(`Leia ${url} e me ajude a usar isso com a SuyPay.`)
  const copy = () => { navigator.clipboard?.writeText(md); setCopied(true); setTimeout(() => setCopied(false), 1400) }
  const open = (href: string) => window.open(href, '_blank', 'noopener,noreferrer')
  return (
    <div className="page-ai">
      <button type="button" className="btn btn-secondary btn-sm" onClick={copy} title="Copia esta página em Markdown, para colar num assistente de IA">
        {copied ? <I.check width={14} /> : <I.copy width={14} />}{copied ? 'Copiado' : 'Copiar página'}
      </button>
      <Menu trigger={({ onClick, ref }) => <button ref={ref} type="button" className="btn btn-secondary btn-sm page-ai-more" aria-label="Mais opções para IA" onClick={onClick}><I.chevron width={14} /></button>}
        items={[
          { icon: <I.doc width={16} />, label: <>Ver em Markdown<small>Texto puro, para IAs</small></>, onSelect: () => open(url) },
          { icon: <Mark id="openai" size={16} />, label: <>Abrir no ChatGPT<small>Pergunte sobre esta página</small></>, onSelect: () => open(`https://chatgpt.com/?hints=search&q=${ask}`) },
          { icon: <Mark id="claude" size={16} />, label: <>Abrir no Claude<small>Pergunte sobre esta página</small></>, onSelect: () => open(`https://claude.ai/new?q=${ask}`) },
          { icon: <I.magic width={16} />, label: <>Conectar ao seu editor<small>MCP no Claude Code, Codex, Cursor…</small></>, onSelect: () => { location.assign('/ai') } },
        ]} />
    </div>
  )
}
