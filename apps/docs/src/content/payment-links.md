# Link de pagamento

Toda cobrança processada tem uma página para o cliente acompanhar a situação, que **atualiza sozinha**. No Pix, ela mostra o QR Code e o botão de copiar. No boleto, mostra a linha digitável e o arquivo quando disponíveis. No cartão, mostra a confirmação bancária quando ela for necessária e depois o resultado.

É o jeito mais rápido de cobrar sem site: crie a cobrança no painel e mande o link pelo WhatsApp.

## Onde pegar

- **No painel:** ao criar uma cobrança de Pix ou boleto, o link já vai para a área de transferência. Ele também fica na página da cobrança. Para cartão, o link fica na página da cobrança depois que o token for enviado.
- **Na API:** no campo `payment_url` da cobrança processada.

```json
{
  "id": "pay_3kXy...",
  "status": "pending",
  "payment_url": "https://pay.SEU-DOMINIO/pay_3kXy...?t=Qm9..."
}
```

## O que o cliente vê

- O nome da sua empresa e a descrição da cobrança.
- O QR Code e o botão **Copiar código Pix**, a linha do boleto e o arquivo, ou a etapa de confirmação bancária do cartão, conforme a cobrança.
- Quanto tempo o Pix ainda vale.
- **Pagamento confirmado** assim que a conta confirmar.

Para cartão, os dados são preenchidos no formulário da conta e viram um token **antes** da criação da cobrança. A página da Glok não pede número ou código de segurança do cartão.

A página não mostra dados do cliente nem qual conta recebeu. O link tem um código que não dá para adivinhar: só quem recebeu o link consegue abrir.

Os links novos da página da Glok usam `pay.SEU-DOMINIO/<id>`. Os links antigos em `/pay/<id>` continuam abrindo. O subdomínio precisa estar ligado ao mesmo projeto da Glok; em testes locais, use `pay.localhost:5173`.

## Página da própria conta

A página da Glok é igual para todo mundo: não dá para mudar cores, logo ou textos. Se você quer uma página com a sua marca, use a da própria conta. Asaas, Mercado Pago, Stripe, Woovi e Efí Bank (boleto) têm uma, e você personaliza no painel delas.

Para usar, abra a conta em **Contas conectadas › Editar** e, em **Página de pagamento**, escolha **Da própria conta**. A partir daí, o `payment_url` das cobranças de Pix e boleto que passarem por essa conta aponta para a página dela. A Glok continua acompanhando o pagamento do mesmo jeito. Cartão continua na página da Glok para mostrar a situação e eventual confirmação bancária.

Pela API, mande `"checkout": "provider"` ao conectar ou editar a conta (`"glok"` volta para a página da Glok). Cobranças já criadas não mudam. Se a conta não devolver uma página para alguma cobrança (o Pix da Efí, por exemplo), o link continua sendo o da Glok.
