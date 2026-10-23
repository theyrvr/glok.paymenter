# SuyPay — Payment Orchestration Platform

Uma API para todos os gateways. A SuyPay conecta **Mercado Pago, Asaas, Efí, Stripe, Appmax e Woovi**, roteia cada cobrança (Pix, boleto ou cartão) para o gateway mais barato ou mais disponível, faz failover automático, unifica os webhooks e concilia tudo.

```
apps/web     Landing + painel (Vite + React)               →  www.<domínio>, dash.<domínio>
apps/docs    Documentação (Vite + React + Markdown)        →  docs.<domínio>
mobile/      App Android e iOS (Capacitor): abre dash.<domínio>, notificações de venda (FCM). Fora dos workspaces
server/      Backend (Hono): API REST e MCP, entrada em server/index.ts  →  /api/*, /mcp
design/      Marca, tokens e regras de design (DESIGN.md, LOGO.md, MOTION.md)
```

Um único projeto Vercel com **services** (`vercel.json`):

| Serviço | Pasta | Público em |
|---|---|---|
| `api` | `.` (entrada `server/index.ts`) | host `api.*` (sem o prefixo: `api.suypay.com/v1/payments`, `api.suypay.com/mcp`), usado também pelo site, painel e página de pagamento. `/api/*` continua respondendo em qualquer host (webhooks antigos, prévias) |
| `docs` | `apps/docs` | host `docs.*` |
| `web` | `apps/web` | `www.*` (site, pré-renderizado no build), `dash.*` (painel) e `checkout.*` (páginas de pagamento; `pay.*` continua abrindo links antigos). O domínio sem `www` redireciona (308) para `www`; `www/app/*`, `/login` e `/convite/*` redirecionam para `dash` |

O navegador fala direto com `api.<domínio>` (CORS com credenciais só para origens do próprio domínio; cookie de sessão em `.<domínio>`). Os gateways que usam webhooks enviam avisos à API; cobranças Pix do Inter podem ser confirmadas por consulta direta à API do banco.

## Rodando local

```bash
npm install
cp .env.example .env   # preencha
npm run db:migrate     # cria o schema "suypay" (idempotente)
npm run dev            # um único processo, uma porta
```

- Painel e site: http://localhost:5173
- Documentação: http://docs.localhost:5173 (o navegador já resolve `*.localhost`)
- Painel: http://localhost:5173/app (ou http://dash.localhost:5173, igual ao `dash.` de produção)
- API e MCP: http://api.localhost:5173/v1 e http://api.localhost:5173/mcp (em localhost o painel usa http://localhost:5173/api)
- Pagamentos: http://checkout.localhost:5173/<id> (o navegador já resolve `*.localhost`)

> **Termux/Android:** `npm run dev` roda tudo num único processo Node (`scripts/dev.ts`), roteando pelo host. Isso evita o *phantom process killer* do Android, que mata com signal 9 quando há processos demais. O backend não recarrega sozinho: reinicie depois de editar `server/`.

## Deploy na Vercel

1. `vercel link`
2. Configure as variáveis do `.env.example` (`vercel env add ...`)
3. Adicione os domínios `suypay.com`, `www.suypay.com`, `dash.suypay.com`, `api.suypay.com`, `docs.suypay.com`, `checkout.suypay.com`, `pay.suypay.com` (links enviados antes da troca de nome) e `oauth.suypay.com` ao mesmo projeto. Configure o DNS do subdomínio `checkout` conforme a Vercel indicar. Use `APP_URL=https://www.suypay.com` e `CHECKOUT_URL=https://checkout.suypay.com` (se `PAY_URL` estiver definida na Vercel, apague ou troque: ela ainda vale como nome antigo).
4. No GitHub OAuth App, o callback é `https://api.suypay.com/auth/github/callback` (antes era `www.suypay.com/api/...`: atualize no GitHub ao publicar esta versão, ou defina `GITHUB_CALLBACK_URL` com o antigo)
5. `vercel --prod`

### Confirmação Pix do Inter na Vercel

Conecte contas Inter de produção com as credenciais da própria conta. A SuyPay usa o `.crt` e o `.key` para chamar a API do Inter, criar e consultar cobranças. Nenhum endereço exclusivo ou segredo de encaminhamento é necessário para essa operação. Sem receptor mTLS, a SuyPay não cadastra um webhook de produção no Inter e não mostra um endereço de avisos para essa conta.

Enquanto a página de pagamento está aberta, ela consulta a cobrança no Inter em intervalos de pelo menos 20 segundos. `GET /v1/payments/:id` também atualiza cobranças Inter pendentes; `POST /v1/payments/:id/sync` força a consulta. A conciliação automática existente verifica até 300 pagamentos recentes por organização uma vez ao dia. Se ninguém consultar a cobrança, a confirmação pode esperar até a próxima conciliação. Acima desse limite ou após a janela de dois dias, consulte a cobrança diretamente para atualizá-la. A [Vercel limita crons no plano Hobby a uma execução diária](https://vercel.com/docs/cron-jobs/usage-and-pricing); para confirmação automática rápida sem página aberta, seria preciso um agendador mais frequente no plano Pro ou um receptor mTLS fora da Vercel.

O Pix copia e cola vem da resposta do Inter. Se o banco pagador disser que a chave não existe, confira a chave Pix ativa na mesma conta Inter vinculada à integração e crie outra cobrança após corrigir a configuração.

Para testar a configuração de services localmente: `vercel dev -L`.

## Features

- **Roteamento**: menor custo, prioridade, disponibilidade, maior aprovação de cartão (últimos 30 dias, por empresa) e ordem fixa; regras por método, valor e metadata; simulador
- **Failover + circuit breaker**: retry em 5xx, 429 e timeout; 3 falhas seguidas abrem o circuito por 60 s (Redis)
- **Webhooks unificados**: entrada por gateway (com verificação de assinatura) e saída normalizada com `SuyPay-Signature` HMAC; 8 tentativas com backoff
- **Conciliação**: compara status e taxas com cada gateway, corrige o que divergiu e mostra o líquido por provedor (cron diária)
- **Multiempresa**: empresas separadas, convite por link (papel, validade e limite de usos), login só por GitHub OAuth2
- **Segurança**: credenciais dos gateways em AES-256-GCM; chaves de API guardadas como hash SHA-256; idempotência; rate limit
- **Pix Automático**: autorização por QR Code (jornada 3), ciclos criados pela SuyPay (Asaas) ou pela conta (Woovi), cron diário para os ciclos de valor fixo
- **Contestações**: MED e chargeback normalizados (Stripe, Woovi, Mercado Pago, Asaas, Appmax), com prazo e resposta pela API onde a conta permite
- **Link de pagamento**: página pública `checkout.<domínio>/:id` com QR Code, boleto e situação ao vivo (`payment_url`); links antigos em `/pay/:id` continuam abrindo
- **Regras por conta**: cada conta declara o que exige do cliente; contas sem os dados são puladas. Erros normalizados em `failure_code` com mensagem em português
- **MCP**: 15 ferramentas (`create_payment`, `create_pix_automatic`, `list_disputes`, `submit_dispute_evidence`, `get_overview`...)
- **Tentativas no link**: cartão recusado ou conta fora do ar não encerra o link; ele volta a aceitar pagamento com o motivo para o comprador (`last_error`) e o evento `payment.attempt_failed`
- **Antifraude das contas**: Device ID do Mercado Pago (script na página de pagamento + `X-meli-session-id`), `session_id` no Pagar.me, IP, produto e dados do comprador em cada conta (`device` na API)
- **checkout.js**: o link de pagamento por cima do site do lojista (`SuyPay.checkout({ url })` ou `data-suypay-checkout`)
- **App no celular** (`mobile/`, Capacitor): o painel com notificações de venda pelo Firebase Cloud Messaging (Android e iOS). Build no GitHub Actions (`.github/workflows/mobile.yml`): APK/AAB e .ipa, envio ao Play interno e ao TestFlight numa tag `mobile-v*`
- **SuyPay Sandbox**: gateway simulado para testar sem credenciais (valores `…99` simulam queda e `…13` recusa cartão)

Documentação completa em `docs.<domínio>` (local: http://docs.localhost:5173). Regras de design em [`design/DESIGN.md`](design/DESIGN.md).
