# Devoluções

Pelo painel, abra o pagamento e clique em **Devolver**. Você escolhe o valor, total ou parcial.

Pelo código:

```bash
curl -X POST https://SEU-DOMINIO/api/v1/payments/pay_.../refund \
  -H "Authorization: Bearer glk_live_..." \
  -H "Content-Type: application/json" \
  -d '{ "amount": 500 }'
```

Sem `amount`, devolve tudo o que ainda não foi devolvido. Você pode fazer várias devoluções parciais.

## O que cada conta permite

| Conta | Pix | Cartão | Boleto |
|---|---|---|---|
| Mercado Pago | sim | sim | sim |
| Asaas | sim | sim | sim |
| Efí Bank | sim | sim | não |
| Stripe | sim | sim | não |

> **Atenção:** no modo Real, o dinheiro volta para o cliente de verdade.
