# OAuth para apps

Se você faz um bot, plugin ou sistema que **várias empresas** usam, não peça a chave de API de cada uma. Com OAuth, a loja clica em **Autorizar**, escolhe a empresa e o que o app pode fazer, e o seu app recebe um token só para isso. A loja tira o acesso quando quiser, em **Configuração → OAuth**.

Para um bot que só você usa, na sua própria empresa, uma [chave restrita](/bots) basta.

## Como funciona

1. O seu app manda a pessoa para `https://oauth.SEU-DOMINIO/authorize`.
2. Ela entra com o GitHub, vê o nome do app, quem o fez e o que ele vai poder fazer, escolhe a empresa e autoriza. Só a dona ou um admin da empresa autoriza apps.
3. A SuyPay volta para o endereço de retorno do app com um `code`.
4. O app troca o `code` por um `access_token` (vale 1 hora) e um `refresh_token`.
5. O app chama a API normalmente, com `Authorization: Bearer suy_oat_...`.

## Criar o app

Em **Configuração → OAuth → Criar app**, informe:

| Campo | O que é |
|---|---|
| Nome, descrição e site | o que a loja vê na hora de autorizar |
| Endereços de retorno | para onde a SuyPay volta depois da autorização. Precisa ser **igual** ao `redirect_uri` enviado, caractere por caractere. `https://`, ou `http://` só para `localhost` |
| O que o app pode pedir | as permissões abaixo |
| Onde o app roda | **Servidor** (tem `client_secret`) ou **Aparelho** (app, extensão, CLI: sem segredo) |
| Webhook do app | um endereço para receber os avisos de todas as empresas que autorizaram |

Você recebe o `client_id` (`app_...`) e, no tipo Servidor, o `client_secret` (`suy_cs_...`), mostrado **uma única vez**. Dá para trocar o segredo depois.

## Permissões

| `scope` | O app pode |
|---|---|
| `charges` | criar cobranças (Pix, boleto, cartão), cancelar, simular no modo de teste e consultar **só as cobranças que ele criou** |
| `payments.read` | ver todas as vendas e clientes da empresa |
| `refunds` | devolver pagamentos |

Nenhum app vê as chaves das contas conectadas, mexe em contas e regras, faz saques ou divide vendas com subcontas.

## 1. Mandar a pessoa autorizar

Gere um `code_verifier` aleatório (43 a 128 caracteres) e o `code_challenge`, que é o SHA-256 dele em base64url. O PKCE é **obrigatório** para todo app, mesmo os de servidor.

```text
https://oauth.SEU-DOMINIO/authorize
  ?response_type=code
  &client_id=app_...
  &redirect_uri=https://meubot.com/suypay/callback
  &scope=charges
  &state=um-valor-aleatorio-seu
  &code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
  &code_challenge_method=S256
```

Guarde o `state` e confira que ele volta igual: é o que impede alguém de colar um código de outra pessoa no seu app.

Na volta, a SuyPay chama o seu endereço com `?code=...&state=...&iss=https://oauth.SEU-DOMINIO`. Se a pessoa cancelar, vem `?error=access_denied&state=...`.

## 2. Trocar o código pelo token

O código vale **2 minutos** e funciona uma vez só. Se o mesmo código for usado de novo, a SuyPay entende que ele vazou e cancela os tokens que saíram dele.

```bash
curl https://SEU-DOMINIO/api/oauth/token \
  -u "app_...:suy_cs_..." \
  -d grant_type=authorization_code \
  -d code=O_CODIGO \
  -d redirect_uri=https://meubot.com/suypay/callback \
  -d code_verifier=O_VERIFIER
```

Apps do tipo Aparelho mandam `client_id` no corpo em vez do `-u`.

```json
{
  "access_token": "suy_oat_...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "suy_ort_...",
  "scope": "charges",
  "modes": ["test", "live"],
  "organization": { "id": "org_...", "name": "Loja da Maria" }
}
```

Guarde o `organization.id`: é a empresa daquele token. Um app autorizado por várias empresas tem um par de tokens para cada uma.

## 3. Usar a API

```bash
curl https://SEU-DOMINIO/api/v1/payments \
  -H "Authorization: Bearer suy_oat_..." \
  -H "SuyPay-Mode: live" \
  -H "Idempotency-Key: pedido-81723" \
  -H "Content-Type: application/json" \
  -d '{ "method": "pix", "amount": 2990, "customer": { "name": "Fulano" } }'
```

`SuyPay-Mode` escolhe entre dados reais (`live`) e de teste (`test`), dentro do que a empresa liberou (`modes`). Sem o cabeçalho, vale `live` quando a empresa liberou dados reais.

O mesmo token funciona no [servidor MCP](/mcp).

## 4. Renovar o token

```bash
curl https://SEU-DOMINIO/api/oauth/token \
  -u "app_...:suy_cs_..." \
  -d grant_type=refresh_token \
  -d refresh_token=suy_ort_...
```

A resposta traz um `access_token` **e um `refresh_token` novos**; o anterior deixa de valer na hora. Se um `refresh_token` já usado aparecer de novo, a SuyPay entende que ele foi copiado e cancela todos os tokens daquela autorização: a empresa precisa autorizar de novo. Por isso, guarde sempre o último e renove um de cada vez.

O `refresh_token` vale 90 dias sem uso.

## Taxa do app

O seu app pode ficar com uma parte de cada venda que ele criar, como numa plataforma: **um valor fixo, um percentual ou os dois** (até 20%). Configure em **Desenvolvedores › OAuth › Seus apps**, em *Cobrar uma taxa por venda*.

- A empresa vê a taxa na página de autorização, antes de aprovar, e em cada pagamento, na parte de valores.
- A taxa sai da venda pela própria conta da empresa, para você. A SuyPay não segura o dinheiro. Ela chega de um destes jeitos, conforme a conta que recebeu a venda:

| Conta da empresa | Como a taxa chega | O que você informa |
|---|---|---|
| Asaas | **Split** da venda, direto para a sua carteira | `walletId` da sua conta Asaas |
| Efí (Pix) | **Split** do Pix, direto para a sua conta Efí | CPF ou CNPJ e número da conta: `12345678909:1234567` |
| WyviPay, Pagmaster, InvictusPay, ClownPay | **Pix** da conta da empresa para a sua chave, assim que a venda é paga | Sua chave Pix |

- O Pix da taxa aparece nos **Saques** da empresa, marcado como taxa do app. Se a conta ainda não tem o dinheiro disponível (cartão que cai depois), a SuyPay tenta de novo uma vez por dia, por até 30 dias. Uma devolução depois do Pix enviado não traz a taxa de volta.
- A Efí só divide Pix com o escopo `gn.split.write` ligado na aplicação da empresa, e não devolve um Pix que foi dividido.
- No modo de teste, qualquer venda pelo sandbox já registra a taxa, para você testar sem configurar nada.
- **Só vender por contas que repassam a taxa** (ligado por padrão): a venda do app passa só pelas contas da empresa que conseguem dividir ou mandar a taxa por Pix; se nenhuma conseguir, a cobrança não é criada. Desligado, ela segue sem a taxa e o pagamento mostra `application_fee.status = "skipped"`.
- Vendas que a empresa cria no painel ou com a chave dela não pagam a taxa do app.

Quem já autorizou continua com a taxa que aceitou. Se você **aumentar** a taxa, ela só vale para quem autorizar de novo; uma **redução** vale na hora.

Numa venda, o app pode cobrar menos (nunca mais) com `application_fee_amount`, em centavos:

```http
POST /v1/payments
Authorization: Bearer suy_oat_...

{ "method": "pix", "amount": 10000, "customer": { ... }, "application_fee_amount": 150 }
```

Cada pagamento traz a taxa:

```json
"application_fee": { "app": "app_...", "app_name": "Bot de Vendas", "amount": 250, "status": "collected", "provider": "asaas", "via": "split", "payout": null, "skipped_reason": null }
```

`via`: `split` (dividida na venda) ou `pix` (enviada por Pix depois; `payout` é o saque da empresa que levou a taxa). `status`: `pending` (a venda ainda não foi paga, ou o Pix da taxa ainda não saiu), `collected` (a sua parte foi dividida ou o Pix chegou), `refunded` (venda devolvida inteira), `canceled` (venda não concluída) e `skipped` (a conta não dividia). O resumo dos últimos 30 dias, por empresa, fica no próprio app em **Seus apps**.

> Para quem gerencia os próprios vendedores pela API (marketplace com subcontas), a mesma ideia já existe com `splits`: cada vendedor recebe a parte dele e a sua conta fica com o resto. Veja [Subcontas e split](/subaccounts).

## Revogar

Quando a loja desinstala o seu app, revogue:

```bash
curl https://SEU-DOMINIO/api/oauth/revoke -u "app_...:suy_cs_..." -d token=suy_ort_...
```

A loja também tira o acesso em **Configuração → OAuth**. A partir daí, a API responde `401` para os tokens daquela empresa.

## Webhook do app

Com o webhook do app cadastrado, cada empresa que autoriza passa a mandar os avisos para ele, assinados com o segredo do app (`SuyPay-Signature`, igual aos [webhooks](/webhooks)). Cada aviso diz de qual empresa é:

```json
{
  "id": "evt_...",
  "object": "event",
  "type": "payment.succeeded",
  "organization": "org_...",
  "data": { "object": { "id": "pay_...", "status": "succeeded" } }
}
```

Com só `charges`, chegam apenas os avisos das cobranças que o app criou. Com `payments.read`, os de todas as vendas da empresa.

## Erros

| Onde | `error` | Quer dizer |
|---|---|---|
| retorno da autorização | `access_denied` | a pessoa cancelou |
| retorno da autorização | `invalid_scope` | o app pediu uma permissão que não tem cadastrada |
| retorno da autorização | `invalid_request` | faltou `state` ou PKCE (`code_challenge` com `S256`) |
| `/oauth/token` | `invalid_client` | `client_id` ou `client_secret` errado, ou app desativado |
| `/oauth/token` | `invalid_grant` | código vencido, já usado, de outro app, `redirect_uri` ou `code_verifier` diferente, ou `refresh_token` já usado |
| API | `401` | token vencido ou revogado: renove com o `refresh_token` |
| API | `403` `insufficient_scope` | o app não tem permissão para essa rota |

Um `client_id` ou endereço de retorno errado **não volta para o app**: a página de autorização mostra o erro para a pessoa, para ninguém usar a SuyPay como desvio para outro site.

## Descoberta automática

Clientes que leem os metadados do servidor de autorização (como alguns clientes MCP) encontram tudo em `https://SEU-DOMINIO/.well-known/oauth-authorization-server`.
