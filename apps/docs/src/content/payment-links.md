# Link de pagamento

Toda cobrança de Pix ou boleto tem uma página pronta para o cliente: o valor, o QR Code (ou a linha do boleto), um botão de copiar e a situação, que **atualiza sozinha** quando o pagamento entra.

É o jeito mais rápido de cobrar sem site: crie a cobrança no painel e mande o link pelo WhatsApp.

## Onde pegar

- **No painel:** ao criar uma cobrança de Pix ou boleto, o link já vai para a área de transferência. Ele também fica na página da cobrança, em **Enviar link de pagamento**.
- **Na API:** no campo `payment_url` de toda cobrança de Pix ou boleto.

```json
{
  "id": "pay_3kXy...",
  "status": "pending",
  "payment_url": "https://SEU-DOMINIO/pay/pay_3kXy...?t=Qm9..."
}
```

## O que o cliente vê

- O nome da sua empresa e a descrição da cobrança.
- O QR Code e o botão **Copiar código Pix**, ou a linha do boleto e o PDF.
- Quanto tempo o Pix ainda vale.
- **Pagamento recebido** assim que a conta confirmar.

A página não mostra dados do cliente nem qual conta recebeu. O link tem um código que não dá para adivinhar: só quem recebeu o link consegue abrir.
