# Contas e regras

Contas conectadas são as suas contas no Mercado Pago, Asaas, Efí e Stripe. Regras decidem por qual delas cada cobrança passa. Para o passo a passo, veja [Conectar contas](/connections) e [Regras](/rules).

## Rotas

| | Rota | |
|---|---|---|
| `GET` | `/providers` | contas que dá para conectar |
| `GET` / `POST` | `/provider-accounts` | listar / conectar |
| `PATCH` / `DELETE` | `/provider-accounts/{id}` | alterar / desconectar |
| `GET` / `POST` | `/routing-rules` | listar / criar regras |
| `PATCH` / `DELETE` | `/routing-rules/{id}` | alterar / apagar |
| `POST` | `/routing/simulate` | testar `{ method, amount }` |

## Testar uma regra

`POST /routing/simulate` responde por qual conta uma venda passaria, sem cobrar nada:

```bash
curl -X POST https://SEU-DOMINIO/api/v1/routing/simulate \
  -H "Authorization: Bearer glk_test_..." \
  -H "Content-Type: application/json" \
  -d '{ "method": "boleto", "amount": 200000 }'
```
