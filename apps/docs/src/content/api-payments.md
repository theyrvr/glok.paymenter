# Cobranças

Uma cobrança é um pedido de pagamento por Pix, boleto ou cartão. O Glok escolhe a conta, cria a cobrança nela e acompanha a situação até o fim. Para os campos de cada método, veja [Criar cobranças](/payments).

## Rotas

| | Rota | |
|---|---|---|
| `POST` | `/payments` | criar ([campos](/payments)) |
| `GET` | `/payments` | listar. Filtros: `status`, `method`, `provider`, `q` |
| `GET` | `/payments/{id}` | ver uma, com histórico e tentativas |
| `POST` | `/payments/{id}/refund` | devolver `{ amount? }` |
| `POST` | `/payments/{id}/sync` | buscar a situação atual na conta |
| `POST` | `/payments/{id}/simulate` | no teste: marcar como paga |
| `GET` | `/customers` | clientes |

## Criar uma cobrança

```bash
curl https://SEU-DOMINIO/api/v1/payments \
  -H "Authorization: Bearer glk_test_..." \
  -H "Idempotency-Key: pedido-1042" \
  -H "Content-Type: application/json" \
  -d '{ "method": "pix", "amount": 4990, "customer": { "name": "Maria Silva" } }'
```

A resposta traz a conta escolhida em `provider`, o que o cliente precisa para pagar em `next_action` e, para Pix e boleto, a página pronta para mandar ao cliente em `payment_url` (veja [Link de pagamento](/payment-links)).

Contas que exigem dados que você não mandou (e-mail, celular, CPF) são puladas, e a venda vai pela próxima. Se nenhuma servir, a cobrança volta com `status: "failed"`, `failure_reason` e `failure_code` (veja [Erros](/errors)).

## Devolver

Sem `amount`, devolve tudo. Com `amount`, devolve só uma parte. Veja [Devoluções](/refunds).
