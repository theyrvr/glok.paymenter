# Cobranças

Uma cobrança é um pedido de pagamento por Pix, boleto ou cartão. A SuyPay escolhe a conta, cria a cobrança nela e acompanha a situação até o fim. Para os campos de cada método, veja [Criar cobranças](/payments).

## Rotas

| | Rota | |
|---|---|---|
| `POST` | `/payments` | criar ([campos](/payments)) |
| `GET` | `/payments` | listar. Filtros: `status`, `method`, `provider`, `q` |
| `GET` | `/payments/{id}` | ver uma, com histórico e tentativas |
| `POST` | `/payments/{id}/refund` | devolver `{ amount? }` |
| `POST` | `/payments/{id}/cancel` | cancelar uma cobrança que ainda não foi paga |
| `POST` | `/payments/{id}/sync` | buscar a situação atual na conta |
| `POST` | `/payments/{id}/fulfillment` | registrar a entrega (rastreio, acessos, nota): a prova de uma [contestação](/disputes#registre-a-entrega) |
| `POST` | `/payments/{id}/simulate` | confirmar no teste, nas contas que confirmam pela API (conta de teste da SuyPay, Asaas, Inter, RivooPay, AbacatePay); exige chave de teste |
| `GET` | `/customers` | clientes |

## Criar uma cobrança

```bash
curl https://SEU-DOMINIO/api/v1/payments \
  -H "Authorization: Bearer suy_test_..." \
  -H "Idempotency-Key: pedido-1042" \
  -H "Content-Type: application/json" \
  -d '{ "method": "pix", "amount": 4990, "customer": { "name": "Maria Silva" } }'
```

A resposta traz a conta escolhida em `provider`, o que o cliente precisa para pagar em `next_action` e a página para acompanhar a cobrança em `payment_url` (veja [Link de pagamento](/payment-links)). No cartão, o token precisa ser gerado antes pelo formulário da conta.

Se omitir `method`, a resposta vem com `status: "requires_method"` e `payment_url`. Envie esse link ao cliente: ele escolhe entre as formas disponíveis. Para cartão escolhido no link, a Stripe abre seu Checkout seguro, onde também mostra Apple Pay e Google Pay quando elegíveis. O valor e os dados da cobrança são fixados na criação; o cliente só escolhe a forma.

Para dividir a venda com [subcontas](/subaccounts), envie `splits`: `[{ "subaccount_id": "sub_...", "amount": 1000 }]` ou com `percentage` no lugar de `amount`. A cobrança vai pela conta das subcontas, e a resposta traz `splits` em centavos.

Contas que exigem dados que você não mandou (e-mail, celular, CPF) são puladas, e a venda vai pela próxima. Se nenhuma servir, a cobrança volta com `status: "failed"`, `failure_reason` e `failure_code` (veja [Erros](/errors)).

Num link de pagamento, uma tentativa recusada (cartão negado, conta fora do ar) não encerra a cobrança: ela volta para `requires_method`, com o motivo em `failure_code`, `failure_reason` e `last_error`, e você recebe `payment.attempt_failed`. O cliente tenta outro cartão ou outra forma no mesmo link. Cada tentativa fica em `attempts`.

No cartão, mande também `device` quando tiver: `{ "user_agent": "...", "session_id": "id-da-visita", "fingerprints": { "mercadopago": "<MP_DEVICE_SESSION_ID>" } }`. A antifraude das contas usa esses dados para aprovar mais. A página de pagamento da SuyPay já manda sozinha. Veja [Proteção](/protection#antifraude-das-contas).

Antes de chamar qualquer conta, a venda passa pela [Proteção](/protection). A cobrança traz o resultado em `risk` (`level`: `normal`, `elevated` ou `high`, e os sinais em `flags`); uma venda barrada volta com `failure_code: "risk_blocked"`.

## Devolver

Sem `amount`, devolve tudo. Com `amount`, devolve só uma parte. Veja [Devoluções](/refunds).

## Cancelar

Cancela uma cobrança que o cliente ainda não pagou: o QR code do Pix ou o boleto param de funcionar na conta e a cobrança fica com `status: "canceled"`. Chega o aviso `payment.canceled`.

```bash
curl -X POST https://SEU-DOMINIO/api/v1/payments/pay_.../cancel \
  -H "Authorization: Bearer suy_test_..."
```

- Vale para links em `requires_method` e cobranças `pending` ou `processing`. Se já foi paga, use [Devolver](#devolver).
- Se o cliente pagou um instante antes, a resposta é `409` com `code: "already_paid"` e a cobrança já aparece como paga.
- A Appmax não deixa cancelar pela API: a resposta traz `code: "not_cancelable"`. Cancele pelo painel dela ou espere vencer.
- Uma parcela de Pix Automático da Woovi não se cancela sozinha: cancele o Pix Automático.
