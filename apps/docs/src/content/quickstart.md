# Comece em 5 minutos

Vamos fazer uma venda de teste do começo ao fim. Nada aqui movimenta dinheiro de verdade.

## 1. Entre no painel

Acesse o [painel](/app) e entre com a sua conta do GitHub. Sua empresa é criada na hora.

## 2. Conecte a conta de teste

> Se a empresa ainda não tem um plano ativo, escolha um em **Configuração → Plano**. O modo de teste usa os recursos do plano.

Vá em **Contas conectadas → Conectar conta → Conta de teste**. Ela não pede cadastro nenhum.

> **Dica:** conecte **duas** contas de teste com taxas diferentes. Assim você vê a Sarah escolhendo a mais barata.

## 3. Crie uma cobrança

Clique em **Nova cobrança**, escolha **Pix**, coloque um valor e o nome do cliente. Pronto: o Pix copia e cola já aparece na tela.

## 4. Finja que o cliente pagou

Na página da cobrança, clique em **Simular pagamento**. A situação muda para **Pago** e o valor entra no resumo do Início.

## 5. Ligue no seu sistema (opcional)

Crie uma chave em **Desenvolvedores → Chaves e MCP** e faça a mesma cobrança por código:

```bash
curl https://SEU-DOMINIO/api/v1/payments \
  -H "Authorization: Bearer suy_test_..." \
  -H "Content-Type: application/json" \
  -d '{
    "method": "pix",
    "amount": 1990,
    "customer": { "name": "Maria Silva" }
  }'
```

A resposta traz o Pix em `next_action.qr_code`. Os valores são sempre em **centavos**: `1990` é R$ 19,90.

## Quando quiser vender de verdade

Troque o painel para **Real**, conecte a sua conta de pagamento (qualquer uma de [Conectar contas](/connections)) e crie uma chave real. O resto continua igual.
