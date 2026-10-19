# Conferência

Todo dia de madrugada, a SuyPay confere as vendas dos últimos dois dias com cada conta conectada.

## O que é conferido

- **Situação:** se um aviso se perdeu e uma venda paga ainda aparece em aberto, a SuyPay corrige e manda o aviso que faltou.
- **Taxa:** se a conta cobrou uma taxa diferente da que você cadastrou, a SuyPay passa a usar o valor real.
- **Existência:** se a conta não encontra a venda, ela fica marcada para você olhar.

No fim, você vê quanto cada conta vai pagar: vendido, taxas, devoluções e o valor a receber.

## Conferir agora

Em **Conferência**, escolha o período e clique em **Conferir agora**. Pelo código:

```bash
curl -X POST https://SEU-DOMINIO/api/v1/reconciliation-runs \
  -H "Authorization: Bearer suy_live_..." \
  -H "Content-Type: application/json" \
  -d '{ "start": "2026-10-01", "end": "2026-10-17" }'
```
