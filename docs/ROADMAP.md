# Sarah — roadmap

## Fase 1 — Diagnóstico

- [x] Ler AGENTS, design docs, memória e estrutura.
- [x] Instalar skills externas seletivamente e criar skills próprias.
- [x] Criar documentação de continuidade.
- [ ] Fechar inventário e auditoria por página (`PAGES-AUDIT.md`).
- [ ] Confirmar ambiente de desenvolvimento (`.env`, banco, login).
- [ ] Validar o diagnóstico com o proprietário.

## Fase 2 — Fundamentos

- [ ] Consolidar one source of truth dos planos.
- [ ] Remover camadas antigas de `apps/admin/src/admin.css` e fazer o admin usar os mesmos componentes/layout base.
- [ ] Padronizar estados (skeleton, vazio, erro), foco, tema claro/escuro.
- [ ] Revisar `ui/` e eliminar CSS morto/duplicado.
- [ ] Corrigir JSON-LD de preço e metadados públicos.

## Fase 3 — Unificação dashboard + admin

- [ ] Auditoria visual das telas do dashboard.
- [ ] Auditoria visual das telas do admin.
- [ ] Unificar cabeçalhos, tabelas, filtros, status, ações e densidade.
- [ ] Testar mobile (390px) e desktop (1280px) manualmente.

## Fase 4 — Site institucional e planos

- [ ] Reestruturar a landing com proposta, para quem, como funciona, recursos, segurança e planos.
- [ ] Criar página `/precos` com comparação real.
- [ ] Explicar assinatura x tarifas de processamento.
- [ ] FAQ comercial.
- [ ] CTAs e onboarding coerentes.
- [ ] SEO e dados estruturados.

## Fase 5 — Experiência do produto

- [ ] Dashboard: visão geral, vendas, assinaturas, contestações, saques, carteira, conexões, regras, conferência, proteção, developers, webhooks, integrações, eventos, configuração, equipe, OAuth, plano.
- [ ] Admin: visão, cobranças, carteiras, NFS-e, relatórios, configuração, acessos, auditoria.
- [ ] Checkout, login, convite, OAuth, legal e erros.
- [ ] Docs.

## Fase 6 — SEO e performance

- [ ] Metadados e canonical em todas as rotas.
- [ ] Sitemap/robots.
- [ ] Schema.org.
- [ ] Core Web Vitals por revisão estática.
- [ ] Acessibilidade WCAG 2.2 AA (com exceção de movimento).
- [ ] Responsividade em 390/768/1280/ultrawide.

## Fase 7 — Refinamento

- [ ] Consistência de detalhes.
- [ ] Remover código e documentação mortos.
- [ ] Revisão final de copy.
- [ ] Atualizar docs e registrar validações manuais.

## Fora de escopo sem autorização

- Deploy em produção.
- Migração destrutiva.
- Troca de tecnologia.
- Alteração de contratos financeiros, permissões, webhooks ou DNS.
- Publicação de staging.
