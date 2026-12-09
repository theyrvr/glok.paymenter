---
name: sarah-seo
description: SEO, metadados, indexação e dados estruturados da Sarah. Use ao criar ou revisar páginas públicas, títulos, descrições, canonical, Open Graph, sitemap, robots, schema.org, headings e links internos.
---

# Sarah — SEO

## Fonte de verdade

- Metadados de build: `apps/web/seo.ts` (`PUBLIC_WEB_PAGES`, `SITE_TITLE`, `SITE_DESCRIPTION`, `webSeo`, sitemap/robots).
- Metadados em navegação: `apps/web/src/lib/seo.ts` (`setMeta`).
- Pré-render: `apps/web/src/prerender.tsx` e plugin em `apps/web/vite.config.ts`.
- Docs: `apps/docs` (públicas; `llms.txt` e `llms-full.txt`).
- Regras no README (Indexação e robôs) e em `design/DESIGN.md` (SEO do site).

## Categorias

| Categoria | Indexação | Exemplos |
|---|---|---|
| Site público | `index, follow` + canonical + OG | `/`, `/marca`, `/privacidade`, `/termos` |
| Preços/planos | indexável, se for página pública real | `/precos` ou seção na landing |
| Docs | pública, indexável | guias e referência |
| Painel, admin, OAuth | `noindex, nofollow` | `/app`, `/admin`, `/oauth` |
| Checkout e links individuais | `noindex, nofollow` | `/:id`, `/pay/:id` |
| Páginas legais específicas | conforme decisão do produto | `/carteira` hoje é `noindex` |

`noindex` não substitui autenticação.

## Regras

- Um `<h1>` por página, hierarquia sem pular níveis, links internos descritivos.
- Título e descrição únicos e específicos; não repetir palavra-chave artificialmente.
- Canonical absoluto com o domínio real; OG/Twitter coerentes com a página.
- Sitemap contém **somente** páginas públicas indexáveis; nunca painel, checkout ou convite.
- `robots.txt` bloqueia áreas privadas e aponta o sitemap.
- Dados estruturados só com fatos reais: Organization, WebSite, SoftwareApplication, FAQPage quando houver FAQ visível. Não declarar preço zero se os planos são pagos.
- Imagens com `alt` quando informativas; decorativas com `alt=""`.
- Conteúdo público precisa existir no HTML pré-renderizado, não só após JavaScript.
- Nada de página pública com conteúdo fictício, avaliação inventada ou número sem lastro.

## Checklist

1. A rota está em `PUBLIC_WEB_PAGES` se deve ser indexada?
2. A página privada está com `noindex` e fora do sitemap?
3. Título/descrição/canonical/OG corretos no build e após navegação?
4. JSON-LD reflete o produto e os preços atuais?
5. Links internos e headings semânticos?
6. `npm run docs:check` e build do site sem erro?
