# Bots de vendas (Discord e outros)

Bots de vendas no Discord, no Telegram e no WhatsApp costumam pedir "o token do gateway" para gerar o Pix, esperar o pagamento e entregar o produto. A SuyPay foi pensada para esse uso: uma chave, um Pix, a imagem do QR Code e um aviso quando pagar, passando pela conta mais barata e seguindo por outra se uma cair.

## 1. Crie uma chave só para o bot

Em **Desenvolvedores → Chaves e MCP → Criar chave**, escolha **Só cobranças**. Essa chave:

- cria cobranças e vê **só as que ela mesma criou** (pelo id ou em `GET /v1/payments`, que lista só as dela);
- **não** lista os seus clientes, **não** devolve dinheiro, **não** saca e **não** mexe em contas ou webhooks.

Se o bot for de outra pessoa (um bot público ou comprado numa comunidade), use sempre essa chave. Se ela vazar, o pior que dá para fazer com ela é gerar cobranças **para você receber**. Revogue em um clique quando quiser.

> **Atenção:** nunca cole uma chave **Completa** num bot de terceiros. E nunca cole as chaves do Mercado Pago, Asaas ou outra conta diretamente num bot: elas devolvem dinheiro e às vezes sacam.

## 2. Crie o Pix quando alguém comprar

```bash
curl https://SEU-DOMINIO/api/v1/payments \
  -H "Authorization: Bearer suy_live_..." \
  -H "Idempotency-Key: pedido-discord-81723" \
  -H "Content-Type: application/json" \
  -d '{
    "method": "pix",
    "amount": 2990,
    "description": "VIP 30 dias",
    "customer": { "name": "fulano#1234" },
    "expires_in_minutes": 30,
    "metadata": { "discord_user": "123456789012345678", "guild": "987654321", "produto": "vip-30" }
  }'
```

Use o id do pedido do bot na `Idempotency-Key`: se o bot repetir a chamada (queda, clique duplo), a SuyPay devolve o mesmo Pix em vez de criar outro.

A resposta traz tudo que o bot mostra:

| Campo | Para quê |
|---|---|
| `next_action.qr_code` | o Pix copia e cola (mande num bloco de código para copiar fácil) |
| `next_action.qr_code_url` | a **imagem** do QR Code, pronta para `embed.image` no Discord |
| `payment_url` | uma página de pagamento com QR Code e situação ao vivo |
| `expires_at` | até quando o Pix vale |

Se a venda precisar de CPF, e-mail ou celular para alguma conta, mande em `customer`. Sem eles, a SuyPay usa as contas que não pedem; se nenhuma servir, a resposta diz qual dado falta.

## 3. Saiba quando pagou

O jeito certo é o [webhook](/webhooks): cadastre o endereço do bot, assine `payment.succeeded` e confira a assinatura `SuyPay-Signature`. Os `metadata` voltam no aviso, então o bot sabe quem comprou o quê.

Tem mais de um bot na mesma empresa? Ao criar o endereço em **Webhooks**, escolha **Só da chave** do bot: cada um recebe apenas os avisos das cobranças que ele criou (`only_source: "key:key_..."` pela API).

Se o bot não tiver um endereço público, consulte a cobrança a cada 5 a 10 segundos enquanto ela estiver aberta:

```bash
curl https://SEU-DOMINIO/api/v1/payments/pay_... -H "Authorization: Bearer suy_live_..."
```

Entregue o produto só com `status: "succeeded"`. Pare de consultar quando o status for `failed` ou `canceled` (venceu).

## Exemplo com discord.js

```js
const suypay = (rota, corpo, chave) =>
  fetch(`https://SEU-DOMINIO/api/v1${rota}`, {
    method: corpo ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${process.env.SUYPAY_KEY}`,
      'Content-Type': 'application/json',
      ...(chave ? { 'Idempotency-Key': chave } : {}),
    },
    body: corpo && JSON.stringify(corpo),
  }).then((r) => r.json())

// dentro do comando /comprar
const pedido = `${interaction.id}`
const pix = await suypay('/payments', {
  method: 'pix', amount: 2990, description: 'VIP 30 dias', expires_in_minutes: 30,
  customer: { name: interaction.user.username },
  metadata: { discord_user: interaction.user.id, produto: 'vip-30' },
}, pedido)

if (pix.status === 'failed') return interaction.reply({ content: pix.failure_reason, ephemeral: true })

await interaction.reply({
  ephemeral: true,
  content: 'Pix copia e cola:\n```' + pix.next_action.qr_code + '```',
  embeds: [{ title: 'Pague R$ 29,90 com Pix', image: { url: pix.next_action.qr_code_url }, url: pix.payment_url }],
})
```

## Para quem vende bots

Se você desenvolve um bot de vendas e quer oferecer a SuyPay como gateway, peça ao seu cliente só duas coisas: a chave **Só cobranças** e (opcional) o segredo do webhook. Funciona igual para todas as contas que ele conectar na SuyPay, e ele troca de conta sem mexer no bot.

## Erros comuns

| Mensagem | O que fazer |
|---|---|
| `restricted_key` | a rota pede uma chave completa; bots só precisam criar e consultar cobranças |
| `missing_document` / `missing_email` | peça o dado ao comprador ou conecte uma conta que não exige |
| `Nenhuma conta conectada aceita Pix` | conecte uma conta no modo da chave (`suy_test_` usa contas de teste) |

## Um bot para várias empresas

Se você desenvolve um bot que outras lojas usam, não peça a chave de cada uma. Crie um app em **Configuração → OAuth** e deixe cada loja autorizar o bot com um clique. Veja [OAuth para apps](/oauth).

## Bots com carteira (saldo)

Muitos bots de vendas têm uma "carteira". São três saldos diferentes, e cada um tem o seu lugar:

| Saldo | De quem é o dinheiro | Onde ele fica | Chave |
|---|---|---|---|
| Do comprador (recarga para gastar no bot) | do lojista, já recebido | na conta de pagamento do lojista; o bot só guarda o número | **Só cobranças** |
| Do vendedor (bot com vários vendedores) | de cada vendedor | numa [subconta](/subaccounts) de cada um | **Completa**, só no servidor |
| Do dono do bot (comissão por venda) | de quem desenvolveu o bot | na conta de quem desenvolveu, pela [taxa do app](/oauth#taxa-do-app) | token OAuth |

Nenhum deles depende de uma conta específica: vale para todas as contas conectadas que fazem aquilo (veja as colunas em [O que cada conta faz](/connections#o-que-cada-conta-faz)).

### Saldo do comprador

A recarga é uma cobrança Pix normal, com `metadata` dizendo o que ela é:

```json
{ "method": "pix", "amount": 5000, "description": "Recarga", "customer": { "name": "fulano" },
  "metadata": { "tipo": "recarga", "discord_user": "123456789012345678" } }
```

1. Quando chegar `payment.succeeded` com `tipo: recarga`, some o valor no saldo que o bot guarda. Guarde o `id` do evento e ignore um evento repetido: o mesmo aviso pode chegar duas vezes.
2. Quando chegar `payment.refunded` ou `payment.partially_refunded` de uma recarga, tire do saldo o que foi devolvido.
3. Quando chegar `dispute.created` (um MED no Pix), segure o valor daquela recarga até `dispute.closed`. Se o MED for perdido, o dinheiro volta para quem pagou: tire do saldo.
4. O saldo do comprador é crédito para gastar no bot, não dinheiro para sacar. Se alguém pedir o dinheiro de volta, devolva a recarga pelo painel (ou com `POST /v1/payments/:id/refund`, que exige chave **Completa** no servidor do lojista).

Uma compra paga com saldo não passa pela SuyPay: o bot só desconta o número.

### Saldo do vendedor

Num bot com vários vendedores, o dinheiro de cada um fica numa subconta dele, e cada venda manda a parte dele com `splits`. O dinheiro fica na conta de pagamento, não no bot:

1. Conecte uma conta que tenha subcontas (coluna **Subcontas e split** em [O que cada conta faz](/connections#o-que-cada-conta-faz)).
2. Ao cadastrar um vendedor, crie a subconta (`POST /v1/subaccounts`) e guarde o `id` dela no bot. O id do Discord pode ir em `metadata`.
3. Em cada venda, mande `splits: [{ "subaccount_id": "sub_...", "percentage": 90 }]`. A conta principal fica com o resto e paga as taxas.
4. O saldo do vendedor é `GET /v1/subaccounts/:id/balance`, e o saque (`POST /v1/subaccounts/:id/withdrawals`) só vai para o destino salvo na criação da subconta.

Isso exige uma chave **Completa**, guardada só no servidor do dono do bot: chaves **Só cobranças** não dividem vendas, porque split é dinheiro indo para outra pessoa. Não use os saques normais para pagar vendedores: eles só vão para as chaves Pix salvas da sua empresa.

### Comissão do dono do bot

Se o bot é seu e outras lojas o usam, cada loja autoriza o bot por [OAuth](/oauth) e você pode ficar com **um valor fixo, um percentual ou os dois** de cada venda que o bot criar. Você não guarda o dinheiro de ninguém: a taxa sai da venda pela conta da loja e cai direto em você, dividida na própria venda nas contas que dividem com uma conta de fora, ou por Pix logo depois nas outras. Você informa uma vez onde recebe (a sua carteira ou conta em cada conta que divide, e uma chave Pix para o resto) em **Configuração › OAuth › Seus apps**. Detalhes em [Taxa do app](/oauth#taxa-do-app).
