# Sarah — arquitetura

## Visão geral

| Serviço | Pasta | Host | Papel |
|---|---|---|---|
| Web | `apps/web` | `www.`, `dash.`, `oauth.` | landing, painel do usuário, login, convite, páginas legais, pagamento legado |
| Admin | `apps/admin` | `admin.` | operação privada da plataforma |
| Docs | `apps/docs` | `docs.` | guias e referência da API |
| Checkout | `apps/checkout` | `checkout.`, `pay.` | página pública de pagamento |
| API | `server/` | `api.`, `/api/*`, `/mcp` | REST, MCP, webhooks, cron, integrações |
| Vault | `vault/` | `vault.`, `vault-test.` | cofre de cartões, banco/chaves/processos próprios |

O navegador fala com `api.<domínio>`; o cookie de sessão é compartilhado em `.<domínio>`. O admin tem sessão host-only e CSRF próprio. `scripts/dev.ts` sobe web, docs, admin, API e vault em **um processo, uma porta**, roteando por Host.

## Fronteiras que não podem ser quebradas

- `server/` não é importado pelo `vault/`.
- Dados de cartão só entram no iframe do cofre.
- Admin nunca aceita sessão de empresa.
- Webhooks antigos em `/api/*` continuam respondendo.
- `pay.` continua abrindo links antigos; `checkout.` é o host novo.
- Nenhuma alteração de cobrança, split, assinatura, saque ou permissão sem preservar idempotência, validação e auditoria.

## Backend

- Entrada: `server/index.ts`; app Hono em `server/app.ts`.
- Rotas: `server/routes/`; MCP: `server/mcp/`.
- Serviços de domínio: `server/services/` (billing, wallet, disputes, reconciliation, etc.).
- Provedores: `server/providers/` com `capabilities`, erros normalizados e verificação de webhook.
- Banco: schema `suypay`, migrações idempotentes em `scripts/migrate*.ts`.
- Redis: sessão, idempotência, rate limit e circuit breaker.
- Segredos: AES-256-GCM; chaves de API em hash SHA-256; cofre separado.

## Frontend

- React 18 + Vite + React Router; sem framework de estado global.
- UI compartilhada: `apps/web/src/ui/` (primitives, form, overlay, data, motion, date, brand).
- Formatação: `apps/web/src/lib/format.ts`; API: `lib/api.ts`; dados: `lib/useApi.ts`.
- Painel: `apps/web/src/pages/app/`; site: `pages/` + `pages/landing/`.
- Admin importa a UI de `apps/web`; CSS próprio só para layout.
- Docs: Markdown em `apps/docs/src/content/` + `nav.ts`; build gera `llms.txt`.
- Pré-render do site em `apps/web/src/prerender.tsx`.

## Dados e contratos

- Valores em centavos na API; reais na tela.
- Listas paginam com `limit` (1–100) e `page` ou `starting_after`.
- Eventos: `apps/web/src/lib/events.ts` espelha `EVENT_TYPES` do servidor.
- Permissões: `server/auth.ts` é a fonte; `apps/web/src/lib/perms.ts` é a cópia de UI.
- Planos: fonte central em `server/services/billing-plans.ts` (objetivo da Fase 2 é expor a mesma fonte ao site, sem duplicar preços).
- SEO: `apps/web/seo.ts` no build; `apps/web/src/lib/seo.ts` em navegação.

## Ambiente

- Node 20.19+ ou 22.12+; npm workspaces.
- `.env` não versionado; sem ele o backend não inicia (`DATABASE_URL` é obrigatório).
- Termux: um processo, sem navegador; ver `docs/TERMUX.md`.
- Produção: VPS + Cloudflare Tunnel; Vercel continua compatível.
