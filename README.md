# Sarah — Payment Orchestration Platform

Uma API para todos os gateways. A Sarah conecta **Mercado Pago, Asaas, Efí, Stripe, Appmax e Woovi**, roteia cada cobrança (Pix, boleto ou cartão) para o gateway mais barato ou mais disponível, faz failover automático, unifica os webhooks e concilia tudo.

```
apps/web     Landing + painel (Vite + React)               →  www.<domínio>, dash.<domínio>
apps/admin   Administração privada (Vite + React)          →  admin.<domínio>, nunca no app móvel
apps/docs    Documentação (Vite + React + Markdown)        →  docs.<domínio>
mobile/      App Android e iOS (Capacitor): abre dash.<domínio>, notificações de venda (FCM). Fora dos workspaces
server/      Backend (Hono): API REST e MCP, entrada em server/index.ts  →  /api/*, /mcp
design/      Marca, tokens e regras de design (DESIGN.md, LOGO.md, MOTION.md)
```

Na produção, os serviços rodam na VPS e chegam à internet apenas pelo Cloudflare Tunnel:

| Serviço | Pasta | Público em |
|---|---|---|
| `api` | `server/` | `api.sarah.rest` (sem o prefixo: `/v1/payments`, `/mcp`), usado também pelo site, painel e checkout. `/api/*` continua respondendo em qualquer host para webhooks e integrações legados |
| `web` | `apps/web` | `www.sarah.rest` (site), `dash.sarah.rest` (painel) e `oauth.sarah.rest` (autorização). `sarah.rest` redireciona (308) para `www` |
| `admin` | `apps/admin` | `admin.sarah.rest`, com sessão host-only e delegação própria |
| `docs` | `apps/docs` | `docs.sarah.rest` |
| `checkout` | `apps/checkout` | `checkout.sarah.rest`; `pay.sarah.rest` continua abrindo links enviados antes da troca |
| `vault` | `vault/` | `vault.sarah.rest` e `vault-test.sarah.rest`, com processos, banco e chaves separados |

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
- Administração privada: http://admin.localhost:5173
- API e MCP: http://api.localhost:5173/v1 e http://api.localhost:5173/mcp (em localhost o painel usa http://localhost:5173/api)
- Pagamentos: http://checkout.localhost:5173/<id> (o navegador já resolve `*.localhost`)

> **Termux/Android:** `npm run dev` roda tudo num único processo Node (`scripts/dev.ts`), roteando pelo host. Isso evita o *phantom process killer* do Android, que mata com signal 9 quando há processos demais. O backend não recarrega sozinho: reinicie depois de editar `server/`.

## Deploy na VPS pelo Cloudflare Tunnel

1. Confira as variáveis fora do Git: `APP_URL=https://www.sarah.rest`, `CHECKOUT_URL=https://checkout.sarah.rest`, `ADMIN_URL=https://admin.sarah.rest`, as origens dos cofres e as chaves de cada serviço.
2. No Tunnel existente, mantenha as rotas para `sarah.rest`, `www`, `dash`, `oauth`, `admin`, `api`, `docs`, `checkout`, `pay`, `vault` e `vault-test`, sempre para listeners loopback. `ai.sarah.rest` permanece apontando para o bot Sarah, sem ser alterado por esta implantação.
3. Gere e valide admin, web, docs, checkout, API e cofre antes de trocar o symlink da release. O procedimento e os modelos systemd estão em [`deploy/README.md`](deploy/README.md).
4. No GitHub OAuth App, confirme o callback `https://api.sarah.rest/auth/github/callback`. Não altere registros de webhook de provedores sem verificar o contrato e o rollback.

### Webhooks Pix com mTLS

Há dois caminhos diferentes. As chamadas **de saída** da Sarah para a API Pix da Efí e do Inter apresentam o certificado da conta usando `node:https`. Nos callbacks **de entrada**, o Cloudflare Tunnel HTTP termina TLS e não entrega o certificado cliente do banco ao processo. Por isso, os webhooks Pix mTLS passam por um pequeno receptor externo, incluído em `scripts/webhook-mtls-ingress.mjs`.

Rode um receptor por provedor e por cadeia de confiança. O domínio público do receptor precisa apontar direto para esse serviço, ou passar por um proxy TCP com TLS passthrough; não termine o TLS antes dele. Ele valida o certificado cliente do banco, limita o corpo a 1 MiB e encaminha o corpo à API com HMAC, timestamp e rota assinados. A API rejeita callbacks mTLS encaminhados sem assinatura. O token aleatório por conta continua obrigatório.

Exemplo de build do contêiner:

```sh
docker build -f scripts/Dockerfile.webhook-mtls -t suypay-webhook-mtls .
```

Inicie um serviço separado para Efí e outro para Inter. Monte no contêiner o certificado TLS público do domínio, a chave correspondente e o CA do cliente fornecido pelo banco. Exemplo para Efí produção:

```sh
docker run -d --name efi-webhook-mtls -p 443:8443 \
  -e WEBHOOK_PROVIDER=efi \
  -e WEBHOOK_UPSTREAM_URL=https://api.sarah.rest \
  -e WEBHOOK_INGRESS_SECRET='<mesmo segredo WEBHOOK_INGRESS_SECRET_EFI da API>' \
  -e TLS_CERT_FILE=/run/secrets/server.crt \
  -e TLS_KEY_FILE=/run/secrets/server.key \
  -e WEBHOOK_CLIENT_CA_FILE=/run/secrets/efi-client-ca.crt \
  -v /caminho/seguro:/run/secrets:ro \
  suypay-webhook-mtls
```

Use uma chave aleatória distinta para cada receptor, por exemplo `openssl rand -hex 32`, e guarde-a como variável sensível tanto no serviço externo (`WEBHOOK_INGRESS_SECRET`) quanto na API (`WEBHOOK_INGRESS_SECRET_EFI`, `WEBHOOK_INGRESS_SECRET_INTER` ou `WEBHOOK_INGRESS_SECRET_EFI_SANDBOX`). Configure na API a origem pública de cada receptor: `WEBHOOK_MTLS_URL_EFI`, `WEBHOOK_MTLS_URL_INTER` e, se usar o sandbox Efí, `WEBHOOK_MTLS_URL_EFI_SANDBOX`. São origens HTTPS sem caminho. Para Efí, baixe o CA oficial correspondente ao ambiente: [produção](https://certificados.efipay.com.br/webhooks/certificate-chain-prod.crt) ou [homologação](https://certificados.efipay.com.br/webhooks/certificate-chain-homolog.crt). Para Inter, use a cadeia de cliente indicada na documentação de integração do Inter.

Na Efí, habilite `webhook.read` e `webhook.write`; para COBV, também `cobv.read` e `cobv.write`. Ao conectar ou editar uma conta Pix, a Sarah cadastra e confere o webhook da chave. A URL termina em `/pix` e usa `ignorar=` para a Efí não acrescentar outro `/pix`. No Inter, habilite `webhook.read` e `webhook.write`. Depois do deploy e da configuração das variáveis, abra **Contas conectadas** e confira se os avisos aparecem como cadastrados; a tela permite cadastrar novamente.

Enquanto o receptor mTLS não estiver configurado, a conta aparece em modo de consulta. A página e a consulta autenticada da cobrança podem atualizar pagamentos pendentes, e a conciliação diária continua como salvaguarda. Esse modo de contingência não dá confirmação imediata; o caminho normal de produção é o callback mTLS cadastrado e verificado.

As credenciais `.crt`/`.key` do Inter e `.p12` da Efí autenticam a Sarah **nas chamadas de saída** ao banco. Elas são diferentes do certificado TLS do servidor externo, que autentica o domínio da Sarah perante o banco nos callbacks.

### Indexação e robôs

O `robots.txt` do site pede a robôs comuns e assistentes de IA que não leiam `/app`, `/pay`, `/login`, `/convite`, `/oauth`, `/api` e `/.well-known`. O `sitemap.xml` contém apenas quatro páginas públicas. A página web SPA começa com `noindex`; só páginas públicas pré-renderizadas mudam para `index, follow`. `api.<domínio>/robots.txt` bloqueia o host inteiro, e respostas da API enviam `X-Robots-Tag: noindex`. A documentação é pública por decisão do produto (`llms.txt`, `llms-full.txt` e páginas de guias/API). Essas regras orientam robôs que as respeitam; autenticação, tokens de pagamento e autorização da API continuam sendo os controles de acesso.

Para a configuração de produção e testes de deploy, use os comandos e checks em [`deploy/README.md`](deploy/README.md).

## Features

- **Roteamento**: menor custo, prioridade, disponibilidade, maior aprovação de cartão (últimos 30 dias, por empresa) e ordem fixa; regras por método, valor e metadata; simulador
- **Failover + circuit breaker**: retry em 5xx, 429 e timeout; 3 falhas seguidas abrem o circuito por 60 s (Redis)
- **Webhooks unificados**: entrada por gateway (com verificação de assinatura) e saída normalizada com `Sarah-Signature` HMAC; 8 tentativas com backoff
- **Conciliação**: compara status e taxas com cada gateway, corrige o que divergiu e mostra o líquido por provedor (cron diária)
- **Multiempresa**: empresas separadas, convite por link (papel, validade e limite de usos), login só por GitHub OAuth2
- **Segurança**: credenciais dos gateways em AES-256-GCM; chaves de API guardadas como hash SHA-256; idempotência; rate limit
- **Pix Automático**: autorização por QR Code (jornada 3), ciclos criados pela Sarah (Asaas) ou pela conta (Woovi), cron diário para os ciclos de valor fixo
- **Contestações**: MED e chargeback normalizados (Stripe, Woovi, Mercado Pago, Asaas, Appmax), com prazo e resposta pela API onde a conta permite
- **Link de pagamento**: página pública `checkout.<domínio>/:id` com QR Code, boleto e situação ao vivo (`payment_url`); links antigos em `/pay/:id` continuam abrindo
- **Regras por conta**: cada conta declara o que exige do cliente; contas sem os dados são puladas. Erros normalizados em `failure_code` com mensagem em português
- **MCP**: 15 ferramentas (`create_payment`, `create_pix_automatic`, `list_disputes`, `submit_dispute_evidence`, `get_overview`...)
- **Tentativas no link**: cartão recusado ou conta fora do ar não encerra o link; ele volta a aceitar pagamento com o motivo para o comprador (`last_error`) e o evento `payment.attempt_failed`
- **Antifraude das contas**: Device ID do Mercado Pago (script na página de pagamento + `X-meli-session-id`), `session_id` no Pagar.me, IP, produto e dados do comprador em cada conta (`device` na API)
- **checkout.js**: o link de pagamento por cima do site do lojista (`Sarah.checkout({ url })` ou `data-sarah-checkout`; `SuyPay` e `data-suypay-checkout` continuam como aliases)
- **App no celular** (`mobile/`, Capacitor): o painel com notificações de venda pelo Firebase Cloud Messaging (Android e iOS). Build no GitHub Actions (`.github/workflows/mobile.yml`): APK/AAB e .ipa, envio ao Play interno e ao TestFlight numa tag `mobile-v*`
- **Sarah Sandbox**: gateway simulado para testar sem credenciais (valores `…99` simulam queda e `…13` recusa cartão)

Documentação completa em `docs.<domínio>` (local: http://docs.localhost:5173). Regras de design em [`design/DESIGN.md`](design/DESIGN.md).
