# Assinaturas e contestações

Para o passo a passo, veja os guias [Pix Automático](/pix-automatico), [Assinatura por cartão](/card-subscriptions) e [Contestações](/disputes).

## Assinaturas (Pix Automático e cartão)

| | Rota | |
|---|---|---|
| `POST` | `/v1/subscriptions` | criar: Pix Automático devolve o QR Code de aprovação, cartão já cobra o primeiro ciclo |
| `GET` | `/v1/subscriptions` | listar (`status`, `limit`, `starting_after`) |
| `GET` | `/v1/subscriptions/{id}` | ver, com os ciclos cobrados em `payments` |
| `POST` | `/v1/subscriptions/{id}/charge` | cobrar um ciclo agora |
| `POST` | `/v1/subscriptions/{id}/cancel` | cancelar |
| `POST` | `/v1/subscriptions/{id}/simulate` | modo de teste, Pix Automático: aprovar como se fosse o cliente |

### Criar

| Campo | | |
|---|---|---|
| `method` | | `pix_automatic` (padrão) ou `card` |
| `card_id` | não | com `card`: o [cartão salvo](/cards) que paga os ciclos. Sem ele, a resposta traz `approval.url`, onde o cliente digita o cartão e paga o primeiro ciclo |
| `customer` | obrigatório | `name`. No Pix Automático, também `document` (CPF/CNPJ); na Woovi, `address` completo |
| `frequency` | obrigatório | `weekly`, `monthly`, `quarterly`, `semiannually` ou `annually` |
| `amount` | | centavos por ciclo. Sem ele, o valor é variável |
| `first_amount` | | centavos do primeiro ciclo, pago na aprovação. Padrão: `amount` |
| `description` | | o cliente vê no app do banco |
| `start_date` / `end_date` | | `AAAA-MM-DD`. Início padrão: hoje |
| `retry` | | `true` (padrão). Pix: o banco tenta de novo até 3 vezes em 7 dias. Cartão: a SuyPay tenta de novo 3 vezes, 2 dias entre cada |
| `provider_account_id` | | forçar uma conta (no cartão, todos os ciclos vão por ela) |
| `metadata` | | copiado para cada ciclo |

### Objeto

```json
{
  "id": "sub_8Hq...",
  "object": "subscription",
  "status": "pending",
  "amount": 4990,
  "first_amount": 4990,
  "frequency": "monthly",
  "start_date": "2026-10-18",
  "next_charge_date": "2026-11-18",
  "provider": "asaas",
  "approval": { "qr_code": "00020101...", "qr_code_base64": "iVBOR...", "url": null },
  "customer": { "id": "cus_...", "name": "Ana Lima", "document": "52998224725" }
}
```

`status`: `pending` (esperando o cliente ou a primeira cobrança), `active`, `past_due` (cartão: os ciclos continuaram falhando), `canceled`, `refused` ou `expired`. `approval` só vem no Pix Automático enquanto está `pending`. No cartão vêm também `method: "card"`, `card` (id do cartão) e `failed_attempts`. Ao criar por cartão, `latest_payment` traz a primeira cobrança.

### Cobrar um ciclo

`amount` (obrigatório se o valor for variável). No Pix Automático, também `due_date` (`AAAA-MM-DD`, entre 2 e 10 dias úteis à frente); na Woovi os ciclos são criados pela própria Woovi, então esta rota não se aplica. No cartão, cobra agora; uma assinatura `past_due` volta a `active` se aprovar. Devolve a cobrança criada.

## Contestações

| | Rota | |
|---|---|---|
| `GET` | `/v1/disputes` | listar (`status=open` traz as que esperam resposta; `payment_id`) |
| `GET` | `/v1/disputes/{id}` | ver |
| `POST` | `/v1/disputes/{id}/evidence` | responder: `text` e `urls` (links públicos das provas) |
| `POST` | `/v1/payments/{id}/simulate-dispute` | modo de teste: abrir uma contestação |

```json
{
  "id": "dp_2Kd...",
  "object": "dispute",
  "kind": "med",
  "status": "open",
  "amount": 8990,
  "reason": "Golpe",
  "due_at": "2026-10-25T12:00:00.000Z",
  "payment_id": "pay_3kXy...",
  "provider": "woovi"
}
```

`kind`: `med` (Pix) ou `chargeback` (cartão). `status`: `open`, `under_review`, `won`, `lost` ou `canceled`.
