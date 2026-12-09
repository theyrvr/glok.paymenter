---
name: sarah-admin
description: Como evoluir o painel administrativo privado da Sarah. Use ao mexer em apps/admin, permissões de plataforma, carteiras, billing, NFS-e, auditoria, acessos ou ações operacionais sensíveis.
---

# Sarah — painel administrativo

## Fronteiras

- `apps/admin` é uma aplicação separada, em `admin.<domínio>`, com sessão host-only e CSRF próprio (`apps/admin/src/api.ts`).
- Não compartilha a sessão das empresas; o login é GitHub e o acesso é nominal.
- Papéis: `owner`, `operator`, `viewer`. `viewer` não vê configuração, acessos, auditoria nem filas operacionais restritas.
- A navegação e as rotas escondem o que o papel não pode; a API também precisa recusar.
- Carteira BaaS tem conta, chaves e webhooks próprios; não confundir com billing de planos nem com conexões de lojistas.
- Ações de suspender/reinstituir, emissão fiscal e contestação têm regras e auditoria; não simplificar.

## Design

O admin deve parecer o mesmo produto do dashboard:

- Importar `apps/web/src/ui` e `components/icons`; não recriar botão, campo, card, badge ou modal.
- `apps/admin/src/admin.css` é só para layout operacional. Cor, tipo, raio, sombra, campo e botão vêm de `design/tokens.css` + `ui`.
- Remover camadas antigas duplicadas em vez de acrescentar overrides no fim.
- Manter densidade de operação: tabelas comparáveis no desktop, cards por linha no celular.
- `PageTitle`/`PageHeader` com título e descrição que dizem o que a tela faz.
- Estados: skeleton, vazio com orientação, erro com nova tentativa.

## Segurança e operação

- Nunca expor documentos completos, chaves, payloads de webhook ou dados de cartão.
- Mascarar documentos e IDs quando não forem necessários por inteiro.
- Ação sensível: confirmação com efeito e motivo; `danger` para bloquear/suspender.
- Não criar endpoint administrativo que aceite sessão de empresa.
- Preservar headers de negação de enquadramento e a origem própria do admin.
- Toda ação relevante precisa continuar auditável.

## Listas

- Busca e filtros via URL quando possível, para sobreviver a recarregar.
- Paginação “Mostrar mais” com estado separado.
- Colunas numéricas à direita; status com badge + texto.
- Linha clicável leva ao detalhe com contexto; o detalhe tem link de volta.

## Validação

`npm run typecheck -w apps/admin`. Não iniciar navegador. Registrar em `docs/MANUAL-QA.md` o que o proprietário deve conferir.
