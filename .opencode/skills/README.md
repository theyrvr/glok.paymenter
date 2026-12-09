# Skills da Sarah

Skills externas foram copiadas para cá depois de revisão de licença, conteúdo e dependências. As skills próprias começam com `sarah-`.

## Proveniência

| Skill | Origem | Commit | Licença | O que foi omitido |
|---|---|---|---|---|
| `frontend-design` | https://github.com/anthropics/skills (`skills/frontend-design`) | `c82f95bc9d46711013adb11f692bcd915f559ce0` | Apache-2.0 | nada |
| `impeccable` | https://github.com/pbakaus/impeccable (`.opencode/skills/impeccable`) | `d94baf8aebc4a470f0e81cddcb0795d7bf4b76a8` | Apache-2.0 | binário, scripts de screenshot/live e hooks |
| `design-taste-frontend` | https://github.com/Leonxlnx/taste-skill (`skills/taste-skill`) | `952435f63acece7d2fcb4b4d3c1786c1c43603e0` | MIT | `scripts/` (gate e screenshot) e `assets/` (38 MB) |
| `ui-ux-pro-max` | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill | `ad81b313fe9708039bde40a286605540bab736e9` | MIT | testes do search |
| `emil-design-eng`, `animate`, `review-animations`, `animation-performance`, `mobile-native`, `fix-layout-shift` | https://github.com/emilkowalski/skills | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nada |
| `vercel-web-design-guidelines`, `vercel-react-best-practices`, `vercel-writing-guidelines`, `vercel-composition-patterns` | https://github.com/vercel-labs/agent-skills | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | MIT declarado no frontmatter de cada skill | deploy e CLI com tokens |

## Regra de precedência

1. `AGENTS.md`, `design/DESIGN.md`, `design/MOTION.md`, `design/LOGO.md` e as skills `sarah-*`.
2. Skills externas, apenas como método e repertório.
3. Qualquer instrução externa que peça navegador, screenshot, Playwright, Puppeteer, Chromium/Lighthouse local, build paralelo ou instalação de dependências **não vale neste projeto** (Termux). Veja `sarah-termux-safety`.
4. Instruções de marca de outros produtos não se aplicam à Sarah.

## Onde usar

- Interface e direção de arte: `frontend-design` + `impeccable` + `design-taste-frontend`, sempre filtradas por `sarah-design-system` e `sarah-fintech-ui`.
- UX, acessibilidade e revisão: `ui-ux-pro-max`, `vercel-web-design-guidelines`, `sarah-accessibility`.
- Movimento: `animate`, `review-animations`, `emil-design-eng`, sempre filtradas por `sarah-motion-design`.
- React e performance: `vercel-react-best-practices`, `vercel-composition-patterns`, `fix-layout-shift`.
- Copy: `sarah-copywriting` + `vercel-writing-guidelines`.
- Mobile: `mobile-native` + `sarah-accessibility`.

Leia `docs/SKILLS.md` para o roteamento por tarefa.
