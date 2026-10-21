# Modo de teste

No modo de teste você pode errar à vontade: nenhuma cobrança é de verdade.

## A conta de teste

É uma conta que já vem pronta na SuyPay, sem cadastro. Ela se comporta como uma conta de verdade e ainda permite simular problemas.

| Se o valor terminar em | Acontece |
|---|---|
| **,99** (ex.: R$ 50,99) | A conta finge estar fora do ar, e a SuyPay tenta a próxima |
| **,13**, só no cartão | O cartão é recusado |
| qualquer outro | Dá certo |

## Simular pagamento

Pix e boleto da conta de teste da SuyPay ficam **em aberto** até você clicar em **Simular pagamento** no link da cobrança ou na página dela. Nas contas que confirmam um pagamento de teste pela própria API (veja a tabela abaixo), o mesmo botão pede a confirmação a elas e consulta o resultado. Use somente o link ou uma chave de teste:

```bash
curl -X POST https://SEU-DOMINIO/api/v1/payments/pay_.../simulate \
  -H "Authorization: Bearer suy_test_..."
```

Nos demais provedores, confirme pelo fluxo de teste da própria conta. A SuyPay só mostra como pago depois que o provedor confirma; o botão não aparece quando a integração não tem confirmação pela API. Nunca use o QR Code ou boleto de teste em um banco real.

| Provedor | Como testar a confirmação |
|---|---|
| [Asaas](https://docs.asaas.com/reference/confirmar-pagamento) | Botão da SuyPay ou API de confirmação do sandbox. |
| Inter | Botão da SuyPay (confirmação do sandbox do Inter). |
| RivooPay | Botão da SuyPay (confirmação do ambiente de teste). |
| AbacatePay | Botão da SuyPay (simulação do modo de desenvolvimento). |
| KavroPay | Botão da SuyPay (sandbox da KavroPay, com chave `kvk_test_`). |
| [Woovi](https://developers.openpix.com.br/docs/test-environment/test-account/test-pay-pix) | Simule no detalhe da cobrança na Woovi ou use o fluxo de teste documentado por ela. |
| [Stripe](https://docs.stripe.com/testing) | Use os cartões e métodos de teste com chaves de teste. |
| [Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/integration-test/make-test-purchase) | Faça uma compra com credenciais e dados de teste. |
| [Appmax](https://docs.appmax.com.br/guides/webhooks) | Pix e boleto no sandbox são aprovados automaticamente; para cartão, use os cartões de teste da [Appmax](https://docs.appmax.com.br/api-reference/payments/cartao-credito). |
| [Efí](https://dev.efipay.com.br/docs/api-pix/cobrancas-imediatas/) | No sandbox Pix, valores até R$ 10,00 são confirmados automaticamente. |

## Ver a troca de conta acontecendo

1. Conecte duas contas de teste.
2. Na primeira, coloque **Simular falhas = 1**: ela sempre vai falhar.
3. Crie uma cobrança. Na página dela, em **Por onde passou**, você vê a primeira conta falhar e a segunda aceitar.
4. Depois de três falhas seguidas, a SuyPay pausa a primeira por um minuto e para de tentar nela.
