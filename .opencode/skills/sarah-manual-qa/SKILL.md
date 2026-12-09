---
name: sarah-manual-qa
description: Como preparar e registrar a validação visual manual da Sarah. Use ao concluir uma etapa visual, listar URLs, estados a observar e pendências. Não substitui a avaliação do proprietário.
---

# Sarah — QA manual

## Regra

A validação visual é feita pelo proprietário. O agente prepara o roteiro, mantém o servidor e registra o resultado. Nunca declarar uma tela “validada” sem confirmação humana.

## Antes de pedir validação

1. Servidor de desenvolvimento disponível (ou bloqueio explicitado).
2. Build/typecheck pontual passou, se aplicável.
3. A página tem skeleton, vazio, erro e sucesso implementados.
4. Tema claro e escuro revisados por código.
5. 390px, 768px e 1280px considerados no CSS.
6. Metadados e indexação corretos.
7. `docs/PROGRESS.md` e `docs/PAGES-AUDIT.md` atualizados.

## Roteiro para o proprietário

Informe:

- O que mudou, em uma frase.
- URLs exatas (`http://localhost:5173/...`, `http://dash.localhost:5173/...`, `http://admin.localhost:5173/...`, `http://docs.localhost:5173/...`, `http://checkout.localhost:5173/...`).
- O que observar: hierarquia, valores, estados, mobile, tema, foco, textos.
- O que **não** foi validado (ex.: fluxo autenticado sem `.env`).
- Que a próxima etapa aguarda a resposta.

## Registro

Em `docs/MANUAL-QA.md`, use uma linha por item:

| Data | Página | URL | O que observar | Status | Observação |
|---|---|---|---|---|---|
| 2026-12-07 | Landing | `/` | hero, planos, mobile | aguardando | — |

Status possíveis: `aguardando`, `aprovado`, `ajustar`, `bloqueado`.

## O que não fazer

- Não simular screenshot, Lighthouse, axe, navegador ou resultado.
- Não pedir “confirma que está bom?” sem dizer o que observar.
- Não avançar para outra etapa visual grande enquanto a anterior está `aguardando`.
- Não esconder um bloqueio de ambiente (`.env`, banco, login) atrás de “tudo pronto”.
