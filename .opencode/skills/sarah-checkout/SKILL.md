---
name: sarah-checkout
description: Regras para evoluir o checkout, a página de pagamento, autenticação e onboarding da Sarah sem tocar em dados de cartão nem quebrar contratos financeiros. Use em apps/checkout, Pay.tsx, Login.tsx, Invite.tsx, OAuth e páginas legais.
---

# Sarah — checkout, autenticação e entrada

## Checkout

- Hosts: `checkout.<domínio>` e o legado `pay.<domínio>`; rotas `/:id` e `/pay/:id` continuam abrindo.
- A página ouve só o próprio pagamento (`/api/public/payments/:id/stream`, com o token do link) e relê o estado.
- **Dados de cartão entram somente no iframe do cofre.** O app e a API da Sarah nunca veem o número.
- Não alterar contratos de pagamento, valores, taxas, métodos, PIX, boleto, cartão, split ou confirmação sem autorização.
- A comemoração de “Pagamento confirmado” só toca quando a página viu a cobrança passar de aberta para paga; ao reabrir um link pago, mostra o comprovante direto.
- O comprovante é o próprio cartão pago, com PDF real e impressão; preservar.
- Link recusado volta a aceitar pagamento com o motivo (`last_error`); não encerrar o link.
- Mobile: valor, recebedor, método, estados de processamento, pendente e erro precisam ser legíveis em 390px.
- A página deve ser clara sobre quem recebe, o que está sendo pago e o que acontece depois.

## Autenticação e entrada

- Login só por GitHub; apps apenas entram, não criam conta (`server/routes/auth.ts`).
- OAuth consent fica em `oauth.<domínio>`, com cookie host-only próprio.
- Convite é nominal, com validade/limite; não revelar empresa ou dados antes de aceitar.
- Não criar cadastro com senha nem fluxo paralelo.
- Preservar retorno seguro: só caminho interno, nunca `//outro-site`.

## Páginas legais e confiança

- Privacidade, termos, disponibilidade da Carteira e marca usam `SmallFooter`.
- Não afirmar conformidade PCI, certificação ou parceria sem avaliação documentada.
- A Carteira tem prestador e divulgações próprias; não misturar com o dinheiro das contas conectadas.

## Validação

Não usar navegador. Conferir fluxo por leitura, tipos e testes de rota quando existirem. A validação visual e o pagamento real são manuais e dependem de autorização.
