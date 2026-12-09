---
name: sarah-design-system
description: Fonte de verdade visual da Sarah. Use antes de criar, alterar ou revisar qualquer tela, componente, cor, tipografia, espaçamento, ícone ou estado. Garante que site, dashboard, admin, checkout e docs usem o mesmo sistema.
---

# Sarah — design system

## Leia primeiro

- `design/DESIGN.md` (regras de marca, cor, tipo, forma, componentes e texto).
- `design/tokens.css` (a única fonte de valores).
- `design/LOGO.md` e `design/MOTION.md`.
- `docs/DESIGN-SYSTEM.md` (inventário e padrões de implementação).

## Fundamentos que não mudam sem decisão do proprietário

- Marca **Sarah**; rosa `--brand`, tinta escura `--brand-ink` sobre rosa no tema escuro.
- Tema escuro padrão; claro opcional e completo.
- Onest na interface, JetBrains Mono em código e IDs.
- Ícones Solar (traço 1,5; Bold Duotone no item ativo). Nunca misturar Lucide, Feather ou Heroicons.
- Raio 10px em campos/botões, 18px em cards, 24px em modais/sheets; pílula só nos botões grandes do site.
- Movimento com `--ease`, `--ease-emph` e `--t-fast`/`--t`/`--t-slow`. Sem biblioteca nova sem ganho real.
- Valores monetários em reais, `tabular-nums`, formato `R$ 1.234,56`.

## Onde cada ambiente pode divergir

Site, dashboard, admin, checkout e docs têm **layouts** diferentes, não sistemas diferentes. Todos importam:

- `design/tokens.css`;
- `apps/web/src/ui` (Button, Card, Field, Input, Dialog, Sheet, Notice, Badge, Skeleton, Empty, DataList, PageHeader);
- os mesmos ícones e formatadores (`apps/web/src/lib/format.ts`).

O admin pode manter densidade e navegação próprias, mas deve usar os mesmos componentes. CSS local só para layout operacional específico — nunca para redefinir cor, botão, campo, badge, modal, tipografia ou sombra.

## Regras de implementação

- Nenhum hex, raio, sombra ou duração fora de `design/tokens.css`. Exceções existentes de marca (Pix `#32bcad`, logos oficiais) são permitidas.
- Um botão principal por área. Ação destrutiva é `variant="danger"`, inclusive na confirmação.
- Uma linha entre duas coisas; a seção já começa com a própria linha. Não empilhar borda + divisor + card.
- Não criar card dentro de card. Preferir seções, divisórias e linhas finas.
- Nada nativo: usar `Select`, `Checkbox`, `Switch`, `Segmented`, `Chips`, `DateRangePicker`, `MoneyInput`, `Stepper`, `useConfirm`, `useToast`.
- Diálogos viram bottom sheet no celular; menus e selects também. Testar em 390px.
- Toda lista tem skeleton, vazio com ação e erro com nova tentativa.
- O tema claro é obrigatório em qualquer tela nova.

## Antes de concluir

1. A tela usa componentes compartilhados ou justifica o CSS local?
2. Funciona em 390px, 768px, 1280px e ultrawide?
3. Tema claro e escuro?
4. Nenhuma cor/raio/sombra inventada?
5. Navegação por teclado e foco visível?
6. A documentação da página foi atualizada em `docs/PAGES-AUDIT.md`?
