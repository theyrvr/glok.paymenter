# Sarah — SEO

> Skill operacional: `.opencode/skills/sarah-seo/SKILL.md`.

## Estratégia por categoria

| Categoria | Indexação | Metadados | Conteúdo |
|---|---|---|---|
| Landing `/` | index, follow | título/descrição/OG/canonical no build | proposta, como funciona, recursos, segurança, planos, FAQ, CTA |
| `/marca` | index, follow | próprios | logo, cores, tipografia, uso correto |
| `/privacidade`, `/termos` | index, follow | próprios | texto legal real |
| `/carteira` | hoje `noindex` | próprios | disponibilidade e prestador; decisão revisável |
| `/precos` | index, follow | próprios | planos reais, comparação, tarifas separadas |
| Docs | index, follow | por página | guias e referência; `llms.txt` |
| `/login`, `/convite`, `/oauth` | noindex | próprios | entrada |
| `/app`, `/admin` | noindex | genéricos | painel |
| `/pay/:id`, checkout | noindex | título de pagamento | link individual |
| API | `X-Robots-Tag: noindex` + robots do host | — | JSON |

## Implementação

- `apps/web/seo.ts`: lista de páginas públicas, sitemap, robots, `llms.txt` do site.
- `apps/web/vite.config.ts`: pré-render e troca de tags por página.
- `apps/web/src/lib/seo.ts`: `setMeta` após navegação.
- `apps/web/index.html`: tags estáticas, OG, JSON-LD.
- `apps/docs`: metadados e `llms`.

## Dados estruturados

- `SoftwareApplication` com descrição real e `featureList`.
- **Não** declarar `offers.price = 0` se os planos são pagos. Usar a faixa real ou remover `offers` até a página de preços existir.
- `Organization`/`WebSite` podem ser adicionados quando houver dados verificáveis (nome, URL, logo, sameAs).
- `FAQPage` só quando as perguntas e respostas estiverem visíveis na página.
- Nunca marcar avaliações, número de clientes ou certificações inexistentes.

## Checklist por página

- [ ] Título único e descrição específica.
- [ ] Canonical absoluto.
- [ ] OG/Twitter coerentes e imagem válida.
- [ ] Um `h1`; hierarquia sem saltos.
- [ ] Conteúdo no HTML pré-renderizado.
- [ ] Links internos com âncoras descritivas.
- [ ] Imagens com `alt` adequado.
- [ ] `noindex` nas áreas privadas.
- [ ] Fora do sitemap quando privada.
- [ ] JSON-LD verdadeiro.
- [ ] Sem keyword stuffing.
- [ ] `npm run build -w apps/web` e inspeção do HTML gerado.

## Pendências conhecidas

1. Criar apresentação pública de planos e corrigir o JSON-LD de preço.
2. Criar `/precos` ou seção na landing com a mesma fonte de dados do dashboard.
3. Revisar títulos/descrições de `/marca`, legal e docs.
4. Garantir que a página de planos entre no sitemap somente quando for pública e real.
5. Revisar `robots.txt` e `sitemap.xml` gerados no build.
