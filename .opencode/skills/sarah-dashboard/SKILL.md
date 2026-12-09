---
name: sarah-dashboard
description: Como evoluir o painel do usuário da Sarah sem quebrar rotas, permissões, dados ao vivo ou o app. Use ao alterar telas em apps/web/src/pages/app, o shell, navegação, formulários, listas ou onboarding.
---

# Sarah — dashboard do usuário

## Mapa

- Shell: `apps/web/src/pages/app/Layout.tsx`.
- Rotas: `apps/web/src/App.tsx`; toda tela vive em `/<slug-da-empresa>/...` no `dash.` e em `/app/<slug>/...` em localhost/prévias.
- API: `apps/web/src/lib/api.ts`; sessão: `lib/session.tsx`; dados: `lib/useApi.ts`; permissões: `lib/perms.ts` espelham `server/auth.ts`.
- Ao vivo: `lib/live.ts` (SSE + recarga de segurança).
- Novo pagamento: evento global `suypay:new-payment`; nunca duplicar modal por tela.
- A empresa aberta vem do endereço; duas abas podem mostrar empresas diferentes.

## O que preservar

- `useApi` e `usePagedApi`: não trocar por fetch manual sem motivo.
- Depois de paginar, a lista para de atualizar ao vivo.
- `useFreshRows` marca linhas novas/alteradas; `Swap` troca o status.
- O cargo esconde o que não pode usar e a API recusa do mesmo jeito.
- Nunca pedir F5: dados ao vivo, retorno à aba e intervalo de segurança.
- Modo Teste/Real altera os dados mostrados; não misturar.
- Apps nativos: notificações, deep links, atualização e sons têm fluxos próprios em `lib/native.ts`, `lib/sound.ts`, `lib/sale-notice.ts`.

## Padrões de tela

- `PageHeader` com título, subtítulo e uma ação principal.
- Estados: skeleton na forma do conteúdo, vazio com ação, erro com “Tentar de novo”.
- Tabela no desktop e `DataList` no celular; filtros com URL quando fizer sentido.
- Formulários: `Field`, `Input`, validação local + erro do servidor, botão com loading e bloqueio de duplo envio.
- Ações destrutivas com `useConfirm` e `danger`.
- Valores e datas sempre pelos formatadores compartilhados.
- O menu lateral, a barra inferior e o `⌘K` leem da mesma lista de itens e permissões.

## Evitar

- Criar rota fora do escopo da empresa.
- Escrever `/app/...` sem passar por `orgPath`/router.
- Novo CSS de botão/campo/card dentro de uma página.
- Estado global novo para algo que já vive na URL ou no `useApi`.
- Esconder erro atrás de dado vazio.
- Fazer polling pesado em paralelo ao SSE.

## Validação

`npm run typecheck -w apps/web` após mudanças de tipo. A validação visual é manual; informe URL e o que observar em `docs/MANUAL-QA.md`.
