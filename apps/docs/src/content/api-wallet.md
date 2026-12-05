# Carteira

Use estas rotas para consultar a Carteira vinculada à conta de pagamento no Asaas e acompanhar seus movimentos. Elas não abrem conta, não enviam cadastro, não revelam a chave do Asaas e não alteram a rota de recebimento.

Leia primeiro [Carteira](/wallet). Se o painel disser que ela está em preparação, nenhuma chamada cria uma Carteira ou inicia uma mensalidade.

## Autorização

Use uma chave completa (`suy_test_...` ou `suy_live_...`). Chaves **só cobranças** e apps OAuth não acessam a Carteira.

O cadastro, a assinatura, as chaves Pix, o limite e a rota de recebimento são ações do painel e, quando envolvem dinheiro ou dados cadastrais, dependem da dona da empresa.

## Rotas

| | Rota | |
|---|---|---|
| `GET` | `/wallet` | situação, prontidão e assinatura atuais |
| `GET` | `/wallet/balance` | saldo conhecido (`?refresh=true` consulta de novo) |
| `GET` | `/wallet/payouts` | saques (`?status=`) |
| `POST` | `/wallet/payouts` | enviar um Pix salvo (exige `Idempotency-Key`) |
| `POST` | `/wallet/payouts/:id/sync` | consultar um saque |
| `GET` | `/wallet/payout-destinations` | chaves Pix salvas, mascaradas |
| `GET` | `/wallet/payout-settings` | regra de saques pela API e limite de 24 horas |
| `GET` | `/wallet/movements` | histórico imutável de saldo |
| `GET` | `/wallet/holds` | retenções e liberações |
| `GET` | `/wallet/disputes` | MEDs da Carteira |

`GET /wallet` pode devolver `"wallet": null`: isso quer dizer que a empresa ainda não abriu uma Carteira naquele modo. `readiness` explica se a abertura está liberada e pode trazer os links públicos em `disclosure_url` (avisos da Carteira) e `seal_url` (selo do Asaas).

## Consultar

```bash
curl https://SEU-DOMINIO/api/v1/wallet \
  -H "Authorization: Bearer suy_live_..."
```

O objeto da Carteira mostra só informações seguras: situação, documento mascarado, saldo conhecido, rota e datas. A resposta nunca traz chave de API, documento completo ou payload cadastral.

## Enviar um saque

Primeiro, a dona salva a chave Pix pelo painel. Em seguida, uma chave completa pode enviar para essa chave apenas se a dona tiver ligado **Saques pela API**.

```bash
curl https://SEU-DOMINIO/api/v1/wallet/payouts \
  -H "Authorization: Bearer suy_live_..." \
  -H "Idempotency-Key: retirada-carteira-2026-11-27" \
  -H "Content-Type: application/json" \
  -d '{
    "amount": 150000,
    "destination": { "destination_id": "wpdst_..." },
    "description": "Retirada da empresa"
  }'
```

Valores são sempre centavos: `150000` é R$ 1.500,00. O saldo, a assinatura ativa, a aprovação cadastral, a retenção e o limite de 24 horas são conferidos antes do envio.

## Saque em conferência

Quando a resposta tiver `"uncertain": true`, a instituição não confirmou se criou o Pix. Não envie outra requisição com outra chave de idempotência: consulte o saque existente em `POST /wallet/payouts/:id/sync` e acompanhe o histórico.

```json
{
  "id": "wpo_...",
  "status": "processing",
  "uncertain": true,
  "failure_reason": "O Asaas não confirmou o envio. Não repita o saque."
}
```

## Histórico e proteção

`/wallet/movements` não reescreve recebimentos, devoluções, saques, taxas ou ajustes. `/wallet/holds` mostra o que foi retido ou liberado. Uma MED listada em `/wallet/disputes` pode ter um rascunho, mas esse rascunho não representa uma defesa enviada.
