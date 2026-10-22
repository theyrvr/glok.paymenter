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

O navegador fala direto com `api.<domínio>` (CORS com credenciais só para origens do próprio domínio; cookie de sessão em `.<domínio>`). O receptor mTLS de webhooks encaminha avisos à API por HTTPS com assinatura HMAC; não há bindings entre os serviços da Vercel.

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

### Entrada mTLS dos webhooks Pix do Inter

O Inter exige validação do certificado apresentado ao **receber** o webhook; o `.crt` e o `.key` enviados no painel servem para **chamar** a API. A Vercel não oferece mTLS na entrada. Antes de conectar contas Inter de produção, hospede `scripts/webhook-mtls-ingress.mjs` em um servidor/container com TCP 443 público direto (sem CDN ou balanceador que encerre TLS antes dele). O código é independente do gateway: uma instância por gateway e CA. A Efí poderá usar outra instância quando seu cadastro Pix for integrado; seu `.p12` atual continua sendo usado apenas nas chamadas de saída à API Pix.

1. Obtenha no Inter o `ca.crt` **do webhook** e, para o domínio do receptor, um certificado TLS público com cadeia completa e chave privada. Guarde os três arquivos fora do repositório, montados somente para leitura. Confirme que a CA pertence ao ambiente usado e acompanhe a validade/rotação.
2. Execute `docker build -f scripts/Dockerfile.webhook-mtls -t suypay-webhook-ingress .` e publique o container com `-p 443:8443`, montando os arquivos acima. Defina `WEBHOOK_PROVIDER=inter`, `TLS_CERT_FILE`, `TLS_KEY_FILE`, `WEBHOOK_CLIENT_CA_FILE`, `WEBHOOK_UPSTREAM_URL=https://api.suypay.com` e `WEBHOOK_INGRESS_SECRET` (32 caracteres ou mais). O domínio, por exemplo `hooks-inter.suypay.com`, deve apontar diretamente para esse servidor. Restrinja o acesso aos arquivos e mantenha o processo reiniciando automaticamente.

   ```bash
   docker run -d --name suypay-inter-webhooks --restart unless-stopped \
     --env-file /secure/suypay-inter-ingress.env \
     -v /secure/suypay-inter-certs:/certs:ro -p 443:8443 suypay-webhook-ingress
   ```

   Nesse arquivo de ambiente, use `TLS_CERT_FILE=/certs/fullchain.pem`, `TLS_KEY_FILE=/certs/domain.key` e `WEBHOOK_CLIENT_CA_FILE=/certs/inter-webhook-ca.crt`. O certificado do domínio deve ser público e válido; o `ca.crt` valida o certificado apresentado pelo Inter.
3. Na API/Vercel, configure o **mesmo** `WEBHOOK_INGRESS_SECRET` e `WEBHOOK_MTLS_URL_INTER=https://hooks-inter.suypay.com`. A URL exibida e cadastrada para o Inter em **produção** passará a usar esse domínio; o sandbox continua com sua URL atual. Sem essas variáveis, novas conexões Inter de produção e o recadastro respondem 503; contas já existentes devem ser recadastradas depois da ativação.
4. Antes do recadastro, teste que uma conexão **sem** certificado de cliente falha no handshake e que outra com um certificado autorizado chega à API. Depois, use **Cadastrar novamente no Inter** e confira **status** no painel. Faça um Pix real de valor baixo e confira o evento e a conciliação. O teste automático cobre a validação TLS e a assinatura entre receptor e API, mas não substitui a homologação com credenciais Inter.

O receptor limita o corpo a 1 MiB, aceita somente a rota da conta e encaminha à API com HMAC e janela de cinco minutos. Quando `WEBHOOK_MTLS_URL_INTER` está configurada, a API recusa avisos Inter diretos sem essa assinatura. Mantenha o `WEBHOOK_INGRESS_SECRET` exclusivo desse canal e troque-o de forma coordenada nos dois serviços.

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
