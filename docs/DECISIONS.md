# Sarah — decisões

> Decisões duráveis. Pedidos posteriores do proprietário prevalecem. Não reverter sem autorização explícita.

| Data | Decisão | Motivo |
|---|---|---|
| 2026-10-19 | A marca é Sarah; Glok/SuyPay são nomes históricos | identidade atual |
| 2026-10-19 | Animações sempre rodam; sem pausa ou `prefers-reduced-motion` | decisão do proprietário; exceção consciente ao WCAG 2.2.2 |
| 2026-10 | Landing usa movimento tipográfico, não fluxograma, painel falso ou 3D | recusas registradas em `design/MOTION.md` |
| 2026-10 | Ícones Solar, não Lucide/Feather/Heroicons | diferenciação e coerência |
| 2026-10 | Admin e dashboard devem compartilhar o mesmo design system | pedido do proprietário; admin já importa `apps/web/src/ui` |
| 2026-12-07 | Skills externas entram sem scripts de navegador/hooks | Termux e segurança |
| 2026-12-07 | A validação visual é manual e registrada | restrição do Termux e pedido do proprietário |
| 2026-12-07 | Planos terão uma fonte central compartilhada entre server, dashboard e site | evitar divergência de preços/benefícios |
| 2026-12-07 | Não criar dados fictícios para pré-visualizar telas autenticadas | regra do produto |
| 2026-12-07 | O JSON-LD não deve declarar preço zero para planos pagos | SEO verdadeiro |
| 2026-12-07 | Planos têm uma fonte única em `shared/plans.ts`; site, painel e servidor leem dela | evitar preço/benefício divergente |
| 2026-12-07 | `/precos` existe e apresenta planos, comparação e tarifas separadas | lacuna comercial apontada pelo proprietário |
| 2026-12-07 | O CTA de cada plano carrega `?plan=` e `?interval=` até o painel | a escolha não pode se perder no login |
| 2026-12-07 | O modo de teste sem plano ainda não foi alterado; a contradição está registrada e aguarda decisão | regra de negócio não muda sem autorização |
| 2026-12-09 | A Carteira deve permanecer como área indisponível enquanto o BaaS Asaas é removido | decisão do proprietário; não inventar outra infraestrutura |
| 2026-12-09 | Pausar a contratação dependente da conta Asaas indisponível e preservar pagamentos por outros provedores | decisão do proprietário |
| 2026-12-09 | Preservar também as contas Asaas conectadas pelos próprios lojistas e seus pagamentos; são distintas da conta Asaas da Sarah | esclarecimento do proprietário |

## Como registrar

Adicione uma linha com data, decisão e motivo. Se a decisão substituir outra, diga qual e por quê. Mudanças de comportamento financeiro, permissões, webhooks, DNS ou deploy exigem aprovação antes de aplicar.
