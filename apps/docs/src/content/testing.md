# Modo de teste

No modo de teste você pode errar à vontade: nenhuma cobrança é de verdade.

## A conta de teste

É uma conta que já vem pronta no Glok, sem cadastro. Ela se comporta como uma conta de verdade e ainda permite simular problemas.

| Se o valor terminar em | Acontece |
|---|---|
| **,99** (ex.: R$ 50,99) | A conta finge estar fora do ar, e o Glok tenta a próxima |
| **,13**, só no cartão | O cartão é recusado |
| qualquer outro | Dá certo |

## Simular pagamento

Pix e boleto de teste ficam **em aberto** até você clicar em **Simular pagamento** na página da cobrança. Pelo código:

```bash
curl -X POST https://SEU-DOMINIO/api/v1/payments/pay_.../simulate \
  -H "Authorization: Bearer glk_test_..."
```

## Ver a troca de conta acontecendo

1. Conecte duas contas de teste.
2. Na primeira, coloque **Simular falhas = 1**: ela sempre vai falhar.
3. Crie uma cobrança. Na página dela, em **Por onde passou**, você vê a primeira conta falhar e a segunda aceitar.
4. Depois de três falhas seguidas, o Glok pausa a primeira por um minuto e para de tentar nela.
