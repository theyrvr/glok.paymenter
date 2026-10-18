# Glok — Payment Orchestration Platform

Uma API para todos os gateways. O Glok conecta **Mercado Pago, Asaas, Efí, Stripe, Appmax e Woovi**, roteia cada cobrança (Pix, boleto ou cartão) para o gateway mais barato ou mais disponível, faz failover automático, unifica os webhooks e concilia tudo.

```
apps/web     Dashboard + landing (Vite + React)            →  /, /app/*
apps/docs    Documentação (Vite + React + Markdown)        →  docs.<domínio>
api/index.ts Vercel Function: API REST (Hono)              →  /api/*
api/mcp.ts   Vercel Function: servidor MCP (Hono)          →  /mcp
server/      Código do backend (rotas, serviços, adapters)
design/      Tokens e regras de design (DESIGN.md)
```

Um único projeto Vercel: `vercel.json` publica 2 backends (functions) e 2 frontends (montados em `dist/` por `scripts/assemble.mjs`).

## Rodando local

```bash
npm install
cp .env.example .env   # preencha
npm run db:migrate     # cria o schema "glok" (idempotente)
npm run dev            # um único processo, uma porta
```

- Painel e site: http://localhost:5173
- Documentação: http://docs.localhost:5173 (o navegador já resolve `*.localhost`)
- API e MCP: http://localhost:5173/api e http://localhost:5173/mcp

> **Termux/Android:** `npm run dev` roda tudo num único processo Node (`scripts/dev.ts`), roteando pelo host. Isso evita o *phantom process killer* do Android, que mata com signal 9 quando há processos demais. O backend não recarrega sozinho: reinicie depois de editar `server/`.

## Deploy na Vercel

1. `vercel link`
2. Configure as variáveis do `.env.example` (`vercel env add ...`)
3. Adicione os domínios `seudominio.com` e `docs.seudominio.com` ao mesmo projeto. O `vercel.json` manda o host `docs.*` para a documentação
4. No GitHub OAuth App, o callback é `https://seudominio.com/api/auth/github/callback`
5. `vercel --prod`

## Features

- **Roteamento**: menor custo, prioridade, disponibilidade e ordem fixa; regras por método, valor e metadata; simulador
- **Failover + circuit breaker**: retry em 5xx, 429 e timeout; 3 falhas seguidas abrem o circuito por 60 s (Redis)
- **Webhooks unificados**: entrada por gateway (com verificação de assinatura) e saída normalizada com `Glok-Signature` HMAC; 8 tentativas com backoff
- **Conciliação**: compara status e taxas com cada gateway, corrige o que divergiu e mostra o líquido por provedor (cron diária)
- **Multiempresa**: empresas separadas, convite por link (papel, validade e limite de usos), login só por GitHub OAuth2
- **Segurança**: credenciais dos gateways em AES-256-GCM; chaves de API guardadas como hash SHA-256; idempotência; rate limit
- **Pix Automático**: autorização por QR Code (jornada 3), ciclos criados pelo Glok (Asaas) ou pela conta (Woovi), cron diário para os ciclos de valor fixo
- **Contestações**: MED e chargeback normalizados (Stripe, Woovi, Mercado Pago, Asaas, Appmax), com prazo e resposta pela API onde a conta permite
- **Link de pagamento**: página pública `/pay/:id` com QR Code, boleto e situação ao vivo (`payment_url`)
- **Regras por conta**: cada conta declara o que exige do cliente; contas sem os dados são puladas. Erros normalizados em `failure_code` com mensagem em português
- **MCP**: 15 ferramentas (`create_payment`, `create_pix_automatic`, `list_disputes`, `submit_dispute_evidence`, `get_overview`...)
- **Glok Sandbox**: gateway simulado para testar sem credenciais (valores `…99` simulam queda e `…13` recusa cartão)

Documentação completa em `docs.<domínio>` (local: http://docs.localhost:5173). Regras de design em [`design/DESIGN.md`](design/DESIGN.md).
