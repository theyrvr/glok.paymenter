# Sarah — design system (implementação)

> Regras conceituais: `design/DESIGN.md`. Tokens: `design/tokens.css`. Movimento: `design/MOTION.md`. Este documento mapeia onde cada fundamento vive no código e o que falta unificar.

## Fundamento

| Item | Fonte |
|---|---|
| Cores, tipografia, espaço, raio, sombra, movimento | `design/tokens.css` |
| Marca e logo | `design/LOGO.md`, `apps/web/src/ui/brand.tsx`, `design/logo/` |
| Ícones | `apps/web/src/components/icons.tsx` (Solar; gerado por `design/icons/build.mjs`) |
| Formatação | `apps/web/src/lib/format.ts` |
| SEO | `apps/web/seo.ts`, `apps/web/src/lib/seo.ts` |

## Componentes compartilhados

- `apps/web/src/ui/primitives.tsx`: Button, ButtonLink, IconButton, Card, Badge, Status, Skeleton, SkeletonRows, SkeletonCard, SkeletonDetail, Spinner, Empty, Avatar, Kbd, Copy, PageHeader, Notice, CountUp.
- `apps/web/src/ui/form.tsx`: Field, Input, Textarea, Select, Checkbox, Switch, Segmented, Chips, MoneyInput, Stepper, DateRangePicker.
- `apps/web/src/ui/overlay.tsx`: Dialog, Sheet, Popover, ToastProvider, ConfirmProvider, useToast, useConfirm.
- `apps/web/src/ui/data.tsx`: DataList, MoreRows, tabelas, filtros.
- `apps/web/src/ui/motion.tsx`: Rise, Roll, RollNumber, Swap, Glide.
- `apps/web/src/components/`: PaymentRow, Via, Amount, Method, Receipt, VolumeChart, Smoke etc.
- `apps/web/src/pages/app/Layout.tsx`: shell do painel, menu, topbar, tabbar, CommandPalette.

## Ambientes

| Ambiente | Layout | Reuso |
|---|---|---|
| Site | `site.css`, classes `site-*` | tokens, Logo, ProviderLogo, ThemeToggle, Button |
| Dashboard | `app.css` + `Layout.tsx` | UI completa, formatadores, ícones |
| Admin | `admin.css` + `AdminApp.tsx` | UI completa, ícones, formatadores; **sem** shell do painel |
| Checkout | `Pay.tsx` + `pay.css` | tokens, Logo, Button, Field, Notice, Receipt |
| Docs | `docs.css` | tokens, Logo, ThemeToggle, callouts |

## Dívida visível (diagnóstico)

- `apps/admin/src/admin.css` contém uma primeira camada mobile-first e, no fim, um bloco que redefine o shell inteiro. Há regras duplicadas e overrides históricos. A unificação deve remover a camada antiga, não acrescentar mais overrides.
- O admin já importa `apps/web/src/ui` e `components/icons`; a divergência restante é de **layout e CSS**, não de componentes.
- `billing-plan-*` existe no dashboard; a apresentação pública agora usa `shared/plans.ts` via `components/Plans.tsx` e `/precos`.
- O JSON-LD usa `AggregateOffer` com faixa mensal derivada da mesma fonte de planos; não há mais `offers.price = 0`.
- A landing usa `PROMISES` com “60 s”; conferir se o circuit breaker continua 60 s antes de manter a promessa.

## Padrões de layout

- Mobile-first; breakpoints 640, 940, 1264.
- Conteúdo do painel: `max-width: 1240px`; admin: `--maxw`.
- Cabeçalho de página: `PageHeader`/`PageTitle`; uma ação principal.
- Cards: superfície + linha; sem card dentro de card; `flush` para listas/tabelas.
- Tabelas no desktop; `DataList` no celular.
- Stats: flex com `flex-grow`, sem buraco cinza.
- Rodapé pequeno: `SmallFooter` em páginas legais, marca e pagamento.

## Critérios para um componente novo

1. Já existe algo em `ui/` que resolve? Se sim, evoluir.
2. Precisa de variante ou de um componente novo? Documentar aqui.
3. Tokens apenas; nada de valores mágicos.
4. Tema claro/escuro e 390px.
5. Foco, teclado, `aria` e área de toque.
6. Substituir usos antigos e remover CSS morto.
