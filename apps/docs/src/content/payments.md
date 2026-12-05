# Criar cobranças

Pix, boleto ou cartão, sempre do mesmo jeito: `POST /v1/payments`.

## Pix

```json
{
  "method": "pix",
  "amount": 4990,
  "customer": { "name": "Maria Silva" }
}
```

Mostre para o cliente o `next_action.qr_code` (copia e cola). Quando a conta manda a imagem do QR Code, ela vem em `next_action.qr_code_base64`. Em `next_action.qr_code_url` fica a imagem do QR Code num endereço público, pronta para um e-mail, um chat ou um [bot do Discord](/bots).

Se a cobrança for processada pelo Asaas no BaaS da [Carteira](/wallet), o objeto da cobrança retorna `wallet_baas` com `provider: "asaas"` e o `seal_url` oficial, quando configurado. Use `payment_url` para mostrar o pagamento com a identificação do prestador e seus canais de atendimento. Em telas ou comunicações próprias autorizadas pelo Asaas, mantenha essas informações junto às instruções de pagamento. Uma cobrança de uma conta Asaas conectada pelo lojista não recebe `wallet_baas`.

Para Pix com vencimento (CobV), envie `pix_due_date` no formato `AAAA-MM-DD`. A cobrança é criada como Pix com vencimento, não como Pix imediato; `next_action.due_date` informa a data ao cliente. O campo não é uma expiração em minutos e um link criado assim oferece somente Pix. A Sarah encaminha a cobrança para contas compatíveis: Asaas, Efí, Inter, Woovi e sandbox. O Asaas mantém o QR válido por até 12 meses após o vencimento; Efí, Inter e Woovi estão configurados sem dias adicionais. O PSP aplica as regras para fins de semana e feriados. Para o Inter, habilite `cobv.read` e `cobv.write`; para a Efí, `cobv.read` e `cobv.write`. A Woovi exige CPF/CNPJ e endereço completo do cliente nessa modalidade.

No sandbox da Efí, cobranças CobV entre R$ 0,01 e R$ 10,00 são confirmadas automaticamente via webhook; valores acima de R$ 10,00 permanecem ativos sem webhook. A confirmação de teste depende do comportamento do gateway.

```json
{
  "method": "pix",
  "amount": 4990,
  "pix_due_date": "2026-11-10",
  "customer": {
    "name": "Maria Silva",
    "document": "52998224725",
    "address": { "zip": "01310930", "street": "Avenida Paulista", "number": "1000", "city": "São Paulo", "state": "SP" }
  }
}
```

## Boleto

O boleto precisa do CPF ou CNPJ e do endereço do cliente:

```json
{
  "method": "boleto",
  "amount": 15900,
  "customer": {
    "name": "Carlos Souza",
    "email": "carlos@email.com",
    "document": "11144477735",
    "address": { "street": "Av. Paulista", "number": "1000", "neighborhood": "Bela Vista", "city": "São Paulo", "state": "SP", "zip": "01310100" }
  }
}
```

O boleto vem em `next_action` sempre com os dois números, seja qual for a conta: `digitable_line` (a linha digitável formatada, `34191.79001 01043.510047 91020.150008 1 93460000026035`) e `barcode` (os 44 dígitos do código de barras). Algumas contas só mandam um deles; a Sarah calcula o outro. Também vêm `url` (a página do boleto), `pdf` quando a conta tem e `due_date`.

A página de pagamento desenha o código de barras para o app do banco ler pela câmera, mostra a linha para copiar e o PDF para baixar.

## Cartão

O jeito recomendado é o [cartão salvo](/cards). O cliente digita o cartão nos campos da Sarah, você salva e cobra com `card.id`. Esse cartão serve em **qualquer** conta conectada que aceite cartão salvo, com troca automática de conta se uma falhar, e também em [assinaturas](/card-subscriptions):

```json
{
  "method": "card",
  "amount": 25000,
  "card": { "id": "card_4Fh...", "installments": 3 },
  "customer": { "name": "Ana Lima", "document": "12345678909" }
}
```

Também dá para usar o formulário de cartão **da própria conta** (Stripe, Efí e outras) e mandar só o token dela:

```json
{
  "method": "card",
  "amount": 25000,
  "card": { "token": "tok_...", "installments": 3 },
  "customer": { "name": "Ana Lima", "document": "12345678909" }
}
```

> **Dica:** o token de uma conta só funciona na conta que o gerou. Com ele, crie uma [regra](/rules) que mande cartão sempre para essa conta, ou passe a usar o cartão salvo.

Em nenhum dos dois casos o número do cartão passa pelo seu site ou pela Sarah.

## Todos os campos

| Campo | | |
|---|---|---|
| `method` | `pix`, `boleto` ou `card` | opcional: omita para o cliente escolher no link |
| `amount` | valor em centavos | obrigatório |
| `customer.name` | nome do cliente | obrigatório |
| `customer.document` | CPF ou CNPJ | boleto, cartão, Asaas e Efí |
| `customer.email` | e-mail | recomendado |
| `customer.address` | endereço | boleto |
| `customer.ip` | IP de quem está comprando | se não mandar, a Sarah usa o IP de quem chamou a API |
| `description` | o que aparece para você | |
| `expires_in_minutes` | prazo do Pix imediato; sem `method`, prazo para escolher no link. Não use junto de `method: "pix"` com vencimento. | |
| `pix_due_date` | vencimento Pix no formato `AAAA-MM-DD`; cria COBV e restringe links a Pix | opcional |
| `metadata` | informações suas (`{ "pedido": "1042" }`) | usado nas regras e copiado para a conta |
| `tracking` | UTMs e clique do anúncio (`utm_source`, `utm_campaign`, `fbclid`...) | vai para as [integrações](/integrations) |

## IP do comprador

Asaas, Appmax e Mercado Pago usam o IP de quem compra para barrar fraude no cartão. Se você cria a cobrança do seu servidor, mande o IP do cliente em `customer.ip`. Sem ele, a Sarah usa o IP de quem chamou a API, que nesse caso é o do seu servidor.

```json
"customer": { "name": "Ana Lima", "document": "12345678909", "ip": "177.12.34.56" }
```

## Metadata

Até 50 chaves, cada uma com até 40 letras, e valores em texto de até 500 letras. A Sarah guarda tudo na cobrança, usa nas [regras](/rules) e copia para a conta quando ela tem onde guardar:

| Conta | Onde aparece |
|---|---|
| Stripe | `metadata` do pagamento |
| Mercado Pago | `metadata` do pagamento |
| Efí (Pix) | informações adicionais do Pix |
| Woovi | informações adicionais da cobrança |
| Asaas, Appmax | não têm onde guardar (fica só na Sarah) |

## Sem cobrança em dobro

Mande o cabeçalho `Idempotency-Key` com um código único do pedido. Se a mesma chamada for repetida, por exemplo numa falha de internet, a Sarah devolve a mesma cobrança em vez de criar outra.

```bash
-H "Idempotency-Key: pedido-1042"
```
