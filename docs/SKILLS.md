# Sarah — skills

## Instaladas

Skills externas (detalhes e licenças em `.opencode/skills/README.md`):

| Skill | Uso principal |
|---|---|
| `frontend-design` | direção de arte, tipografia, composição, crítica contra o genérico |
| `impeccable` | crítica, auditoria, polish, hierarquia, estados, design system |
| `design-taste-frontend` | anti-slop, landing, copy, consistência, momentos |
| `ui-ux-pro-max` | UX, acessibilidade, estilos, paletas, gráficos, checklists |
| `emil-design-eng` | detalhes de interação, press/hover, popover, animação |
| `animate` | construir animação com propósito, curva, duração e interrupção |
| `review-animations` | revisar movimento existente |
| `animation-performance` | frame budget, propriedades compostas |
| `fix-layout-shift` | CLS e conteúdo que pula |
| `mobile-native` | toque, safe areas, viewport, PWA |
| `vercel-web-design-guidelines` | auditoria de UI/acessibilidade |
| `vercel-react-best-practices` | React e performance |
| `vercel-composition-patterns` | arquitetura de componentes |
| `vercel-writing-guidelines` | revisão de prosa |

Skills próprias:

| Skill | Quando usar |
|---|---|
| `sarah-design-system` | qualquer mudança visual ou novo componente |
| `sarah-fintech-ui` | indicadores, tabelas, status, valores, planos |
| `sarah-motion-design` | animação, transição, cena, microinteração |
| `sarah-dashboard` | painel do usuário, shell, dados ao vivo |
| `sarah-admin` | admin, permissões, operação, auditoria |
| `sarah-checkout` | checkout, login, convite, OAuth, legal |
| `sarah-seo` | metadados, indexação, schema, sitemap |
| `sarah-copywriting` | títulos, botões, erros, planos, FAQ |
| `sarah-accessibility` | teclado, foco, contraste, mobile |
| `sarah-termux-safety` | antes de qualquer processo pesado |
| `sarah-session-recovery` | início de sessão após interrupção |
| `sarah-manual-qa` | preparar e registrar validação humana |

## Roteamento por tarefa

| Tarefa | Skills principais | Complementares |
|---|---|---|
| Nova página pública | sarah-copywriting, frontend-design, design-taste-frontend | sarah-seo, sarah-accessibility |
| Planos/preços | sarah-fintech-ui, sarah-copywriting | frontend-design, sarah-seo |
| Dashboard | sarah-dashboard, sarah-design-system | sarah-fintech-ui, vercel-react-best-practices |
| Admin | sarah-admin, sarah-design-system | sarah-fintech-ui, sarah-accessibility |
| Checkout | sarah-checkout, sarah-fintech-ui | mobile-native, vercel-web-design-guidelines |
| Animação | sarah-motion-design, animate | emil-design-eng, animation-performance |
| Revisão de UI | impeccable, vercel-web-design-guidelines | ui-ux-pro-max, sarah-accessibility |
| Performance | vercel-react-best-practices | animation-performance, fix-layout-shift |
| SEO | sarah-seo | vercel-writing-guidelines |
| Documentação | sarah-copywriting | vercel-writing-guidelines |

## Regras

- Uma skill principal por tarefa; complementares só quando acrescentarem.
- Instruções externas não revogam `AGENTS.md` nem as restrições do Termux.
- Skills que pedem navegador, screenshot, Lighthouse ou build paralelo: ignorar essa parte.
- Toda skill usada deve aparecer em `docs/PROGRESS.md` (subagentes/etapas).
