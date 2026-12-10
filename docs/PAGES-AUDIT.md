# Sarah — inventário e auditoria de páginas

> Checklist individual. **Status:** `○` pendente · `◐` diagnóstico feito · `●` validado manualmente pelo proprietário · `⚠` bloqueado/ambiente.
> Nenhuma página foi marcada `●` nesta sessão. A validação visual é manual (`docs/MANUAL-QA.md`).

## Site público

| Página | Rota | Arquivo | Auditoria | Visual | Responsivo | A11y | SEO | Manual |
|---|---|---|---|---|---|---|---|---|
| Landing | `/` | `apps/web/src/pages/Landing.tsx` | ◐ | ○ | ○ | ○ | ◐ | ⚠ |
| Planos e preços | `/precos` | `apps/web/src/pages/Pricing.tsx` | ◐ | ○ | ○ | ○ | ◐ | ⚠ |
| Marca | `/marca` | `apps/web/src/pages/Brand.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Privacidade | `/privacidade` | `apps/web/src/pages/Legal.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Termos | `/termos` | `apps/web/src/pages/Legal.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Carteira (disponibilidade) | `/carteira` | `apps/web/src/pages/Legal.tsx` | ○ | ○ | ○ | ○ | ○ (`noindex` intencional) | ⚠ |
| Login | `/login` | `apps/web/src/pages/Login.tsx` | ◐ | ○ | ○ | ○ | ○ | ⚠ |
| Convite | `/convite/:token` | `apps/web/src/pages/Invite.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| OAuth consent | `/oauth/authorize`, host `oauth.` | `apps/web/src/pages/OAuthConsent.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| 404 do site | `*` | `apps/web/src/pages/NotFound.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Erro inesperado | boundary | `apps/web/src/main.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |

O acesso por e-mail foi implantado em 2026-12-10; fluxo real e validação visual continuam aguardando o proprietário em `docs/MANUAL-QA.md`.

### Landing — achados confirmados

- [ ] Não apresenta os planos Impulso/Fluxo/Escala nem a diferença entre assinatura e tarifas.
- [ ] FAQ diz que Pix Automático “funciona com Asaas e Woovi”; conferir `capabilities` e trocar por lista neutra/real.
- [ ] JSON-LD em `index.html` declara `offers.price = 0`; planos são pagos.
- [ ] Não há link para preços no menu, CTA ou rodapé.
- [ ] Promessa “60 s” do circuit breaker precisa ser conferida no código.
- [ ] `PROMISES` usa número de contas; confirmar contagem real de `ACCOUNTS`.

## Painel do usuário

Todas usam o shell `apps/web/src/pages/app/Layout.tsx`, salvo indicado.

| Página | Rota (no `dash.`) | Arquivo | Auditoria | Visual | Responsivo | A11y | Manual |
|---|---|---|---|---|---|---|---|
| Início / visão geral | `/:org` | `Overview.tsx` | ◐ | ○ | ○ | ○ | ⚠ |
| Pagamentos | `/:org/payments` | `Payments.tsx` | ◐ | ○ | ○ | ○ | ⚠ |
| Detalhe do pagamento | `/:org/payments/:id` | `PaymentDetail.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Assinaturas | `/:org/subscriptions` | `Subscriptions.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Detalhe da assinatura | `/:org/subscriptions/:id` | `Subscriptions.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Contestações | `/:org/disputes` | `Disputes.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Clientes | `/:org/customers` | `Customers.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Saques | `/:org/payouts` | `Payouts.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Subcontas | `/:org/subaccounts` | `Subaccounts.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Carteira | `/:org/wallet` | `Wallet.tsx` | ◐ | ○ | ○ | ○ | ⚠ |
| Contas conectadas | `/:org/connections` | `Connections.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Regras | `/:org/rules` | `Rules.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Conferência | `/:org/reconciliation` | `Reconciliation.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Proteção | `/:org/protection` | `Protection.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Webhooks | `/:org/webhooks` | `Webhooks.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Integrações | `/:org/integrations` | `Integrations.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Eventos | `/:org/events` | `Events.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Configuração geral | `/:org/settings` | `Settings.tsx` | ◐ | ○ | ○ | ○ | ⚠ |
| Plano | `/:org/settings/billing` | `Billing.tsx` | ◐ | ○ | ○ | ○ | ⚠ |
| Equipe | `/:org/settings/team` | `Team.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| OAuth apps | `/:org/settings/oauth` | `OAuthApps.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Chaves e MCP | `/:org/developers` | `Developers.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Nova cobrança (modal) | evento `suypay:new-payment` | `NewPayment.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| 404 do painel | `/:org/*` | `NotFound.tsx` (`PanelNotFound`) | ○ | ○ | ○ | ○ | ⚠ |

### Início — achados

- [ ] Onboarding depende de três consultas independentes; verificar estados de erro (hoje pode parecer “sem dados”).
- [ ] “Cai na sua conta” usa `net`; confirmar definição no backend.
- [ ] Últimas vendas e Por conta usam dados separados; conferir skeletons e vazio.
- [ ] O card “Por conta” usa `seriesVar` fixo; validar legenda e contraste nos dois temas.

### Pagamentos — achados

- [ ] Busca com debounce não tem estado de “buscando”; a lista antiga permanece sem indicação.
- [ ] “Mostrar mais” não trata erro de rede.
- [ ] `any` nos tipos de pagamento; candidato a tipos compartilhados.
- [ ] Filtros móveis: `Select` com `label`, conferir área de toque.

### Configuração — achados

- [ ] `location.host` direto em render (`Settings.tsx:122`) pode divergir entre prévia e produção; conferir.
- [ ] O card de logo não tem estado de carregamento inicial.
- [ ] A frase do slug diz que links antigos deixam de abrir; conferir se há redirecionamento.

### Plano — achados

- [ ] A tela já usa a API real e lida com checkout pendente, renovação e cancelamento.
- [ ] O site não apresenta os mesmos planos; fonte será centralizada.
- [ ] “Mais escolhido” é um selo de destaque; confirmar se é decisão comercial real, não métrica inventada.
- [ ] Falta comparar benefícios entre planos em uma visão única (hoje são três cards com listas).

## Painel administrativo

| Página | Rota | Arquivo | Auditoria | Visual | Responsivo | A11y | Manual |
|---|---|---|---|---|---|---|---|
| Login | `/login` | `AdminApp.tsx` | ◐ | ○ | ○ | ○ | ⚠ |
| Convite | `/convite/:token` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Visão da operação | `/` | `AdminApp.tsx` | ◐ | ○ | ○ | ○ | ⚠ |
| Cobranças | `/billing` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Carteiras | `/wallets` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Detalhe da Carteira | `/wallets/:id` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| NFS-e | `/fiscal` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Relatórios | `/reports` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Configuração | `/settings` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Acessos | `/access` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| Auditoria | `/audit` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |
| 404 | `*` | `AdminApp.tsx` | ○ | ○ | ○ | ○ | ⚠ |

### Admin — achados

- [ ] `admin.css` tem camada mobile-first e depois um bloco que redefine o shell inteiro; remover a camada antiga.
- [ ] O admin importa `apps/web/src/ui`, mas ainda define estilos próprios de tabela, stats, cabeçalho e navegação.
- [ ] Login admin e login do painel têm estruturas diferentes; unificar linguagem visual.
- [ ] Tabelas no celular viram cards por CSS; validar densidade e labels.
- [ ] Ações de suspender/reinstituir usam confirmação; conferir textos e foco.
- [ ] `sr-only`/`aria` em tabelas e estados precisa de revisão.

## Checkout e pagamento

| Página | Rota | Arquivo | Auditoria | Visual | Responsivo | A11y | SEO | Manual |
|---|---|---|---|---|---|---|---|---|
| Pagamento | `checkout./:id` | `apps/web/src/pages/Pay.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Pagamento legado | `pay./:id`, `/pay/:id` | `Pay.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Comprovante | dentro do pagamento | `components/Receipt.tsx` | ○ | ○ | ○ | ○ | — | ⚠ |
| Checkout embed | iframe/script | `apps/checkout/src/main.tsx` | ○ | ○ | ○ | ○ | ○ | ⚠ |

## Documentação pública

Fonte: `apps/docs/src/nav.ts`. Todas são públicas e indexáveis, salvo decisão em contrário.

| Página | Slug | Auditoria | Visual | Responsivo | A11y | SEO | Manual |
|---|---|---|---|---|---|---|---|
| Como a Sarah funciona | `how-it-works` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Comece em 5 minutos | `quickstart` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Modo de teste | `testing` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Criar cobranças | `payments` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Link de pagamento | `payment-links` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Checkout no seu site | `checkout-embed` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Cartão salvo | `cards` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Pix Automático | `pix-automatico` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Assinatura por cartão | `card-subscriptions` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Devoluções | `refunds` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Contestações | `disputes` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Saques e transferências | `payouts` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Carteira | `wallet` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Subcontas e split | `subaccounts` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Conectar contas | `connections` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Regras | `rules` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Conferência | `reconciliation` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Proteção contra fraude | `protection` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Webhooks | `webhooks` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| UTMs e integrações | `integrations` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Bots de vendas (Discord) | `bots` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| OAuth para apps | `oauth` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Use com IA | `ai` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Usar com IA (MCP) | `mcp` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Empresas e equipe | `team` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Apps da Sarah | `app` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| Segurança e privacidade | `security` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — visão geral | `api` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — erros | `errors` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — cobranças | `api-payments` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — cartões salvos | `api-cards` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — assinaturas e contestações | `api-recurring` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — contas e regras | `api-accounts` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — saques | `api-payouts` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — Carteira | `api-wallet` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — subcontas e split | `api-subaccounts` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| API — avisos e relatórios | `api-events` | ○ | ○ | ○ | ○ | ○ | ⚠ |
| 404 das docs | `*` | ○ | ○ | ○ | ○ | ○ | ⚠ |

## Prioridades transversais

- 2026-12-09: a Carteira exibe indisponibilidade; API operacional e conciliação BaaS estão pausadas. Validação visual e remoção completa do legado continuam pendentes. As contas conectadas dos lojistas são independentes.

1. Fonte central de planos (server + dashboard + site).
2. CSS do admin: remover duplicação e convergir com o dashboard.
3. Estados de erro/carregamento nas consultas independentes do dashboard.
4. SEO público: planos, JSON-LD, metadados.
5. Acessibilidade de tabelas, filtros e ações destrutivas.
6. Responsividade real em 390px do checkout e do admin.

## Auditoria técnica detalhada (2026-12-07)

### Contradição crítica: teste x plano

`POST /payments` e `POST /provider-accounts` exigem plano ativo (`server/auth.ts`, `BILLING_RULES`; `server/services/billing.ts`, `requireBillingFeature`). Empresa nova não recebe o grant de lançamento, aplicado só a empresas anteriores (`server/db/schema.sql`, `billing_plan_launches`). As promessas públicas foram alinhadas ao código nesta sessão: `/precos` agora diz que o modo de teste usa os recursos do plano; o guia rápido avisa para escolher um plano antes da conta de teste; a landing não fala mais em “começar grátis”.

Ainda resta `Overview.tsx`, que promete “Faça sua primeira venda de teste em 2 minutos” para uma empresa sem plano e leva a uma ação recusada. É uma decisão de negócio pendente: liberar o modo de teste sem plano (melhor onboarding) ou fazer o Início detectar a ausência de plano e levar a `Configuração › Plano`. **Não alterar o servidor sem autorização.**

### Dashboard

- Erros de consulta são tratados como vazio (`Payments`) ou skeleton eterno (`Customers`, `Disputes`, `Subaccounts`, `Connections`, `Rules`, `Protection`, `Webhooks`, `Integrations`, `Events`, `Team`, `OAuthApps`, `Developers`, `Billing`, `Payouts`, `Wallet`).
- `useApi` desliga `loading` em erro, mas muitas telas testam apenas `!data`.
- `PaymentDetail` e `SubscriptionDetail` mostram erro sem “Tentar de novo”.
- Ações sem `catch`/confirmação: `Webhooks` (testar, reenviar, pausar, remover), `Developers` (criar/revogar chave), `Team` (revogar convite), `Integrations` (desconectar/pausar), `OAuthApps` (segredo de webhook), `Subscriptions` (cobrar ciclo).
- `Billing` usa `ghost` em “Cancelar plano” e `Team` usa `ghost` em “Transferir empresa”; deveriam ser `danger`.
- `SECTIONS` não incluía `protection` (corrigido nesta sessão).
- `CardFields` desaparece se `/v1/cards/config` falhar.
- A Carteira não oferece remover chave Pix, embora `DELETE /wallet/payout-destinations/:id` exista.
- `Wallet` em `past_due` diz “Regularize-a” sem ação de atualizar cartão/retentar.
- Tema claro/escuro: dashboard tem toggle; admin é só escuro.

### Admin

- `admin.css` tem duas ondas concorrentes (desktop-first + reset mobile-first). Remover a primeira, manter só o shell.
- `PageTitle`, `QueryError`, `Stat`, tabelas e mapas de status duplicam conceitos do dashboard.
- Admin e dashboard divergem no mesmo status: `blocked` é “Bloqueada” no admin e “Movimentação bloqueada” na Carteira.
- Relatórios usam campo de texto para data; dashboard usa `DateRangePicker`.
- `AwaitingAccess` não oferece sair/trocar de conta.
- Listas admin podem mostrar erro e “nenhum registro” ao mesmo tempo.
- Carteiras fixam `limit=100`, sem paginação.
- `Stat` usa `<label>` sem controle de formulário.

### Acessibilidade

- `Field` usa `<span>` e o `Input` envolve o input sem label textual; falta `aria-describedby` para erros/dicas.
- `Dialog`/`Sheet`/CommandPalette não têm `aria-labelledby`, foco preso ou restauração de foco; `Sheet` não tem fechar visível.
- `Rules` tem `div role="button"` sem teclado; switches sem label em `Rules`, `Integrations`, `Webhooks`.
- FAQ recolhida precisa sair da árvore acessível (corrigido em `components/Faq.tsx`).
- `--text-4` (#5e565b) tem contraste 2,77:1 no fundo escuro; usado em textos pequenos.
- Alvos de toque de 28–36px em `.btn-sm`, `.icon-btn`, `.seg-sm`.
- Tabelas sem `scope`; admin esconde `thead` no mobile.
- Comparação de planos em 4 colunas precisa de validação em 320–390px.

### SEO

- `/precos` estava fora do allowlist de pré-render (`index.html`), então o HTML prerenderizado era apagado; corrigido nesta sessão.
- `/carteira` também estava fora do allowlist; incluído.
- Soft 404: rewrites SPA devolvem 200 para rotas inexistentes em web/docs.
- Docs sem `og:image`.
- `ai.md` tem domínio fixo.
- `/carteira` é `noindex` e está fora do sitemap; decisão jurídica a documentar.
- `dist/` antigo ainda tem JSON-LD com preço zero; não usar como referência sem rebuild.

### Plano e comércio

- `/precos` e landing agora levam o plano escolhido no `?plan=` e o ciclo no `?interval=`; `Billing` lê os dois e destaca o plano.
- `featured` do Fluxo agora vem de `shared/plans.ts`.
- IDs de plano ainda se repetem no `CHECK` do banco; migração futura pode centralizar sem quebrar dados.
- Calculadora da landing usa 4 contas, mas o texto fala de “cada conta”; revisar.
- Landing não ressalva a Carteira na promessa “o dinheiro cai direto na sua conta”.
- Dados legais (`legalName`, `cnpj`) estão vazios em `Legal.tsx`; não publicar sem preencher.

## Top 10

1. Decidir e corrigir a contradição teste x plano.
2. Garantir pré-render de `/precos`.
3. Padronizar estados de consulta no dashboard.
4. Corrigir labels, foco e diálogos acessíveis.
5. Fechar SEO público (soft 404, OG das docs, `noindex` da Carteira).
6. Completar o fluxo de escolha de plano.
7. Convergir admin e dashboard sem reescrever.
8. Corrigir ações perigosas e funcionalidades incompletas.
9. Fechar dados legais e promessas sobre dinheiro.
10. Polir contraste, alvos de toque e tabelas.
