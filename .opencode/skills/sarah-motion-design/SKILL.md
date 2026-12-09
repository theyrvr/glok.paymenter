---
name: sarah-motion-design
description: Movimento e microinterações da Sarah. Use ao criar transições, cenas, entradas, feedback, skeletons, gráficos animados, menus ou qualquer animação. Preserva o vocabulário tipográfico e as decisões do proprietário.
---

# Sarah — motion design

Leia `design/MOTION.md` e os tokens de tempo em `design/tokens.css`. Esta skill é um resumo operacional; o documento canônico vence.

## Conceito

- Movimento **mostra o produto trabalhando**; se não ensina, não entra.
- Quatro peças: **Rolo** (odômetro), **Troca** (palavra que sobe), **Marcador** (traço rosa que desliza) e **Passo** (compasso).
- Movimento tipográfico, não fluxograma, não painel falso, não 3D decorativo.
- Uma ideia por cena, no máximo dois tempos. O quadro parado precisa fazer sentido.
- Landing: cenas só com dados reais de taxas públicas (`landing/sim.ts`).
- Painel/admin/checkout/docs: sem cena automática; microinterações e transições de estado.

## Regras de ouro

- **As animações sempre rodam.** Não criar botão de pausa nem `prefers-reduced-motion` para desligar (decisão do proprietário). Fora da tela ou aba escondida, `useTicker` pausa por economia.
- Usar as peças existentes de `apps/web/src/ui/motion.tsx` e `landing/motion.tsx`.
- Nada de marquee, pulso infinito, glow atrás do mouse, card que sobe no hover, parallax decorativo.
- Nada de esconder conteúdo até o JavaScript animar; CSS puro com `animation-fill-mode: both`.
- Nunca animar título letra por letra; `Rise` mantém o texto inteiro no `aria-label`.
- Animar apenas `transform` e `opacity` no uso diário; `width`/`height` só com necessidade e cuidado.
- Durações: 140ms micro, 220ms estado, 420ms bloco. Cenas: 760ms a 3,8s.
- Curvas: `--ease` e `--ease-emph`; sem bounce exagerado.

## Onde aplicar

- Entrada de página: `page-in`.
- Título: `Rise`/`line-rise`.
- Menu/sidebar: `Glide`.
- Status: `Swap` dentro de `Status`.
- Números: `RollNumber`/`CountUp`.
- Skeletons: mesma geometria do conteúdo real.
- Fluxos que aparecem/somem: `ui/flow.ts`.
- Checkout: valor, prazo Pix, comprovante; confirmação só quando a página viu o pagamento acontecer.

## Termux

Não validar movimento com navegador, Playwright, screenshot ou Lighthouse local. A validação visual é manual, feita pelo proprietário. Você pode revisar CSS, tempos, estados e lógica de `useTicker`.
