# Link de pagamento

Toda cobrança tem uma página para o cliente pagar e acompanhar a situação, que **atualiza sozinha**. Se você não escolher uma forma ao criar, o cliente escolhe entre as disponíveis nas suas contas. No Pix, a página mostra o QR Code e o botão de copiar. No boleto, mostra a linha digitável e o arquivo quando disponíveis. Para cartão pela Stripe, abre o Checkout seguro da Stripe e volta à página da SuyPay com o resultado.

É o jeito mais rápido de cobrar sem site: crie a cobrança no painel e mande o link pelo WhatsApp.

## Onde pegar

- **No painel:** escolha **O cliente, pelo link** e crie a cobrança. O link vai para a área de transferência e fica na página da cobrança.
- **Na API:** omita `method` ao criar a cobrança; o campo `payment_url` vem na resposta.

```json
{
  "id": "pay_3kXy...",
  "status": "requires_method",
  "payment_url": "https://checkout.SEU-DOMINIO/pay_3kXy...?t=Qm9..."
}
```

Para enviar um link de Pix com vencimento, crie-o pela API com `pix_due_date` no formato `AAAA-MM-DD`. Esse link oferece apenas Pix e mostra o vencimento junto do QR Code; `expires_in_minutes`, se informado, continua sendo o prazo para o cliente escolher a forma no link, não o vencimento do Pix.

## O que o cliente vê

- O nome da sua empresa e a descrição da cobrança.
- As formas disponíveis e, depois da escolha, o QR Code, a linha do boleto ou o botão para abrir o checkout seguro do cartão.
- Quanto tempo o Pix ainda vale.
- O código de barras do boleto, para o app do banco ler pela câmera, junto da linha digitável.
- **Pagamento confirmado** assim que a conta confirmar, e a página vira o **comprovante**: valor, data e hora, forma, quem pagou (CPF mascarado), o identificador do Pix ou a linha do boleto e um código de autenticação com QR Code para conferir. O cliente baixa um PDF de verdade, imprime ou compartilha o link. O comprovante é gerado linha por linha quando o pagamento acontece na tela e na primeira vez que alguém o abre naquele navegador.

O PDF também sai direto, com o mesmo código do link: `GET https://SEU-DOMINIO/api/public/payments/{id}/receipt.pdf?t={código}` (só depois de pago).

Para cartão, o cliente digita o cartão nos campos do cofre da SuyPay, e a venda passa por qualquer conta com **Cartão salvo** em [O que cada conta faz](/connections#o-que-cada-conta-faz). Quando nenhuma conta da venda cobra o cartão do cofre, o botão abre a página segura da própria conta (onde ela tem uma, Apple Pay e Google Pay aparecem quando a carteira é elegível). Cobranças de cartão criadas diretamente pela API continuam usando token da conta. A página da SuyPay não recebe número ou código de segurança do cartão.

A página não mostra dados do cliente nem qual conta recebeu. O link tem um código que não dá para adivinhar: só quem recebeu o link consegue abrir.

Os links novos da página da SuyPay usam `checkout.SEU-DOMINIO/<id>`. Os links antigos em `pay.SEU-DOMINIO/<id>` e `/pay/<id>` continuam abrindo. O subdomínio precisa estar ligado ao mesmo projeto da SuyPay; em testes locais, use `checkout.localhost:5173`.

## Página da própria conta

A página da SuyPay é igual para todo mundo: não dá para mudar cores, logo ou textos. Se você quer uma página com a sua marca, use a da própria conta, nas contas que têm uma (coluna **Página própria** em [O que cada conta faz](/connections#o-que-cada-conta-faz)). Você personaliza no painel delas.

Para usar, abra a conta em **Contas conectadas › Editar** e, em **Página de pagamento**, escolha **Da própria conta**. A partir daí, o `payment_url` das cobranças de Pix e boleto que passarem por essa conta aponta para a página dela. A SuyPay continua acompanhando o pagamento do mesmo jeito. Cartão continua na página da SuyPay para mostrar a situação e eventual confirmação bancária.

Pela API, mande `"checkout": "provider"` ao conectar ou editar a conta (`"suypay"` volta para a página da SuyPay). Cobranças já criadas não mudam. Se a conta não devolver uma página para alguma cobrança (o Pix da Efí, por exemplo), o link continua sendo o da SuyPay.

## Cartão recusado

Uma tentativa recusada não estraga o link. Se o banco recusar o cartão, ou se nenhuma conta conseguir gerar o Pix naquele momento, a página volta para **Escolha como pagar** com o motivo em linguagem simples (por exemplo, "O banco não aprovou o cartão. Tente outro cartão ou pague com Pix.") e o cliente tenta de novo ali mesmo.

- A cobrança fica em `requires_method`, com `failure_code` e `last_error` da última tentativa. Cada tentativa fica registrada na cobrança.
- Você recebe `payment.attempt_failed`, não `payment.failed`: o link continua valendo.
- Depois de 3 cartões recusados no mesmo link, cartão deixa de ser aceito nele (proteção contra teste de cartões). Veja [Proteção](/protection).

## No seu site

Para o cliente pagar sem sair do seu site, carregue o `checkout.js` e abra o `payment_url` por cima da página. Veja [Checkout no seu site](/checkout-embed).
