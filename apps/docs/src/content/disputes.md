# Contestações (MED e chargeback)

Às vezes o cliente pede o dinheiro de volta pelo banco, sem falar com você:

- **MED** (Mecanismo Especial de Devolução): no Pix, quando o cliente diz que caiu num golpe ou não recebeu o que comprou.
- **Chargeback**: no cartão, quando o cliente não reconhece a compra.

Nos dois casos existe um **prazo** para você mostrar que a venda é legítima. Se ninguém responde, o dinheiro volta para o cliente.

## Onde aparece

Em **Contestações** no painel, com as abertas no topo e ordenadas pelo prazo. A página inicial também avisa quando tem alguma esperando resposta, e o pagamento ganha um aviso com o botão **Responder**.

Pela API, `GET /v1/disputes?status=open`. E pelos avisos `dispute.created`, `dispute.updated` e `dispute.closed`.

## De quais contas o aviso chega

| Conta | Aviso | Responder pela Glok |
|---|---|---|
| Stripe | chargeback | sim |
| Woovi | MED | sim, com links das provas |
| Mercado Pago | chargeback | não, responda no painel do Mercado Pago |
| Asaas | chargeback | não, responda no painel do Asaas |
| Appmax | chargeback | não, responda no painel da Appmax |

Para os avisos chegarem, o endereço de avisos da conta precisa estar cadastrado nela com os eventos de contestação. Veja [Conectar contas](/connections).

## Responder

Conte o que foi vendido, quando foi entregue e como o cliente confirmou. Junte links públicos das provas: nota fiscal, comprovante de entrega, conversa.

```bash
curl https://SEU-DOMINIO/api/v1/disputes/dp_.../evidence \
  -H "Authorization: Bearer glk_test_..." \
  -H "Content-Type: application/json" \
  -d '{
    "text": "Plano anual comprado em 12/10. O cliente acessou 8 vezes e recebeu a nota fiscal por e-mail.",
    "urls": ["https://sualoja.com/nf/1042.pdf"]
  }'
```

## Situações

| `status` | Quer dizer |
|---|---|
| `open` | esperando a sua resposta |
| `under_review` | resposta enviada, o banco está analisando |
| `won` | você ganhou, o dinheiro fica com você |
| `lost` | o dinheiro voltou para o cliente. O pagamento passa para `refunded` |
| `canceled` | o cliente desistiu da contestação |

## Testar

No modo de teste, abra um pagamento já pago da conta de teste e clique em **Simular contestação**.
