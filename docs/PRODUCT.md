# Sarah — produto

> Documento interno de continuidade. A verdade comercial e técnica está no código, na configuração e em `design/`. Atualize quando o produto mudar.

## O que é

A Sarah é uma plataforma brasileira de **orquestração de pagamentos**. O lojista conecta as contas onde já recebe (Mercado Pago, Asaas, Efí, Stripe, Pagar.me, PagBank, Appmax, Woovi, Inter, AbacatePay, entre outras) e usa um só painel/API para cobrar por Pix, boleto e cartão.

A Sarah não é adquirente nem substituta da conta do lojista: ela decide por qual conta cada cobrança passa, tenta outra quando uma falha, unifica avisos, concilia, organiza contestações e oferece link de pagamento, assinaturas, saques, subcontas e integrações.

## Para quem

- Negócios que já recebem por mais de uma conta e perdem dinheiro com taxas, indisponibilidade ou operação manual.
- Quem vende por link/WhatsApp e precisa de uma página de pagamento confiável.
- Quem tem site ou sistema e quer uma API única sem trocar de adquirente.
- Operações com equipe, múltiplas empresas, subcontas, split e contestações.

## Problemas que resolve

1. **Taxa errada:** escolhe a conta mais barata para cada venda.
2. **Queda de conta:** failover imediato e circuit breaker.
3. **Webhooks espalhados:** entrada unificada, verificação e saída normalizada.
4. **Conciliação manual:** compara situação, taxa e líquido com cada conta.
5. **Cobrança recorrente:** Pix Automático e assinatura no cartão.
6. **MED/chargeback:** aviso, prazo, dossiê e resposta quando a conta permite.
7. **Operação de equipe:** empresas, cargos, convites e auditoria.
8. **Integração:** API REST, MCP, checkout embutido, apps e documentação pública.

## Como começa

1. Entrar com GitHub no site e criar a empresa.
2. Conectar uma conta (ou usar a conta de teste).
3. Criar uma cobrança no painel, por link ou pela API.
4. Acompanhar a venda, a conta que recebeu, a taxa e o líquido.
5. Configurar regras, webhooks, equipe e plano.

## Oferta comercial

- Planos de software: **Impulso**, **Fluxo** e **Escala** (`server/services/billing-plans.ts`).
- Assinatura mensal ou anual, cobrada no cartão por checkout Asaas.
- O plano controla recursos da plataforma; **não** inclui as tarifas de processamento das contas conectadas.
- A Carteira (BaaS Asaas) é uma operação separada, com disponibilidade e divulgações próprias.
- Não há plano gratuito permanente; existe modo de teste sem dinheiro real.
- Preços e benefícios só podem ser divulgados a partir da fonte central de planos.

## O que não é

- Não é banco, adquirente ou instituição de pagamento.
- Não guarda o saldo das contas conectadas.
- Não promete aprovação, prazo ou economia sem base.
- Não afirma conformidade PCI; o cofre roda em ambiente separado, mas a avaliação formal é pendente.
- Não cria conta para o comprador; o checkout é uma página de pagamento.

## Princípios de evolução

- Preservar identidade, funcionalidades, contratos, permissões e segurança.
- Melhorar o que existe; não reconstruir por reconstruir.
- Nenhum dado fictício para preencher tela.
- Toda página precisa de estados reais, responsividade, acessibilidade, SEO adequado e documentação.
- Aprovação visual é humana e registrada em `docs/MANUAL-QA.md`.
