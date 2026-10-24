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

O navegador fala direto com `api.<domínio>` (CORS com credenciais só para origens do próprio domínio; cookie de sessão em `.<domínio>`). Os gateways que usam webhooks enviam avisos à API. As telas privadas e a API começam com `noindex`; o sitemap do site lista só a página inicial, marca, privacidade e termos. A documentação é pública e continua disponível para indexação e assistentes de IA.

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

### Webhooks Pix com mTLS na Vercel

Há dois caminhos diferentes. As chamadas **de saída** da SuyPay para a API Pix da Efí e do Inter apresentam o certificado da conta usando `node:https`; isso funciona no runtime Node.js das Vercel Functions. Nos callbacks **de entrada**, a Vercel termina o TLS no edge e não entrega o certificado cliente do banco à função. Por isso, os webhooks Pix mTLS passam por um pequeno receptor externo, incluído em `scripts/webhook-mtls-ingress.mjs`.

Rode um receptor por provedor e por cadeia de confiança. O domínio público do receptor precisa apontar direto para esse serviço, ou passar por um proxy TCP com TLS passthrough; não termine o TLS antes dele. Ele valida o certificado cliente do banco, limita o corpo a 1 MiB e encaminha o corpo à API com HMAC, timestamp e rota assinados. A API rejeita callbacks mTLS encaminhados sem assinatura. O token aleatório por conta continua obrigatório.

Exemplo de build do contêiner:

```sh
docker build -f scripts/Dockerfile.webhook-mtls -t suypay-webhook-mtls .
```

Inicie um serviço separado para Efí e outro para Inter. Monte no contêiner o certificado TLS público do domínio, a chave correspondente e o CA do cliente fornecido pelo banco. Exemplo para Efí produção:

```sh
docker run -d --name efi-webhook-mtls -p 443:8443 \
  -e WEBHOOK_PROVIDER=efi \
  -e WEBHOOK_UPSTREAM_URL=https://api.suypay.com \
  -e WEBHOOK_INGRESS_SECRET='<mesmo segredo WEBHOOK_INGRESS_SECRET_EFI da Vercel>' \
  -e TLS_CERT_FILE=/run/secrets/server.crt \
  -e TLS_KEY_FILE=/run/secrets/server.key \
  -e WEBHOOK_CLIENT_CA_FILE=/run/secrets/efi-client-ca.crt \
  -v /caminho/seguro:/run/secrets:ro \
  suypay-webhook-mtls
```

Use uma chave aleatória distinta para cada receptor, por exemplo `openssl rand -hex 32`, e guarde-a como variável sensível tanto no serviço externo (`WEBHOOK_INGRESS_SECRET`) quanto na Vercel (`WEBHOOK_INGRESS_SECRET_EFI`, `WEBHOOK_INGRESS_SECRET_INTER` ou `WEBHOOK_INGRESS_SECRET_EFI_SANDBOX`). Configure também na Vercel a origem pública de cada receptor: `WEBHOOK_MTLS_URL_EFI`, `WEBHOOK_MTLS_URL_INTER` e, se usar o sandbox Efí, `WEBHOOK_MTLS_URL_EFI_SANDBOX`. São origens HTTPS sem caminho. Para Efí, baixe o CA oficial correspondente ao ambiente: [produção](https://certificados.efipay.com.br/webhooks/certificate-chain-prod.crt) ou [homologação](https://certificados.efipay.com.br/webhooks/certificate-chain-homolog.crt). Para Inter, use a cadeia de cliente indicada na documentação de integração do Inter.

Na Efí, habilite `webhook.read` e `webhook.write`; para COBV, também `cobv.read` e `cobv.write`. Ao conectar ou editar uma conta Pix, a SuyPay cadastra e confere o webhook da chave. A URL termina em `/pix` e usa `ignorar=` para a Efí não acrescentar outro `/pix`. No Inter, habilite `webhook.read` e `webhook.write`. Depois do deploy e da configuração das variáveis, abra **Contas conectadas** e confira se os avisos aparecem como cadastrados; a tela permite cadastrar novamente.

Enquanto o receptor mTLS não estiver configurado, a conta aparece em modo de consulta. A página e a consulta autenticada da cobrança podem atualizar pagamentos pendentes, e a conciliação diária continua como salvaguarda. Esse modo de contingência não dá confirmação imediata; o caminho normal de produção é o callback mTLS cadastrado e verificado.

As credenciais `.crt`/`.key` do Inter e `.p12` da Efí autenticam a SuyPay **nas chamadas de saída** ao banco. Elas são diferentes do certificado TLS do servidor externo, que autentica o domínio da SuyPay perante o banco nos callbacks.

### Indexação e robôs

O `robots.txt` do site pede a robôs comuns e assistentes de IA que não leiam `/app`, `/pay`, `/login`, `/convite`, `/oauth`, `/api` e `/.well-known`. O `sitemap.xml` contém apenas quatro páginas públicas. A página web SPA começa com `noindex`; só páginas públicas pré-renderizadas mudam para `index, follow`. `api.<domínio>/robots.txt` bloqueia o host inteiro, e respostas da API enviam `X-Robots-Tag: noindex`. A documentação é pública por decisão do produto (`llms.txt`, `llms-full.txt` e páginas de guias/API). Essas regras orientam robôs que as respeitam; autenticação, tokens de pagamento e autorização da API continuam sendo os controles de acesso.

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
