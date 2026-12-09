# Sarah — instruções para agentes

## Contexto e memória

- Este repositório é a Sarah, antes chamada Glok e SuyPay: atualmente oferece orquestração de pagamentos; consulte a memória para os planos de gateway próprio.
- O índice `.opencode/context/claude-memory/MEMORY.md` é carregado pelo `opencode.json` em cada sessão; consulte também as memórias relacionadas à tarefa antes de modificar o produto. São registros históricos: confirme detalhes no código e na configuração atual; pedidos posteriores do usuário prevalecem sobre decisões antigas.
- As skills oficiais da Anthropic estão no submódulo `.opencode/skills/anthropic`. Considere as skills disponíveis em toda conversa e carregue as relevantes para o trabalho, sem aplicar instruções de marca ou ferramentas de outros projetos à Sarah. Para inicializá-las em outro clone: `git submodule update --init --recursive`.
- O OpenCode descobre `AGENTS.md` e as skills automaticamente; o corpo de cada skill é carregado quando pertinente, não é necessário carregar todas em cada mensagem.
- Skills externas revisadas e skills próprias da Sarah estão em `.opencode/skills/`; a proveniência, licenças e o roteamento por tarefa estão em `.opencode/skills/README.md` e `docs/SKILLS.md`. Use `sarah-*` como filtro obrigatório das instruções externas.
- Antes de alterar UI ou fluxo, leia `docs/PROGRESS.md`, `docs/PAGES-AUDIT.md` e a skill da área. A validação visual é manual; não use navegador, screenshot ou Lighthouse local. As regras de continuidade estão em `docs/RECOVERY.md` e as restrições em `docs/TERMUX.md`.

## Produto e design

- Preserve `design/DESIGN.md`, `design/MOTION.md`, `design/LOGO.md` e os componentes compartilhados. Não copie a identidade visual de outras marcas; checkout, painel, site e docs devem continuar coerentes.
- Mantenha os endereços `www.`, `dash.`, `api.`, `docs.`, `checkout.` e `oauth.`, o legado `pay.` e os webhooks antigos em `/api/*`; confirme os contratos antes de alterá-los.
- Preservar o comportamento e a aparência do checkout ao separá-lo; dados de cartão entram somente no iframe do cofre, nunca no app ou na API.
- `vault/` tem banco, chaves, processos e usuários próprios. Por decisão do proprietário, o cofre roda provisoriamente na mesma VPS; isso não comprova isolamento PCI. Não importar `server/` no cofre nem afirmar conformidade PCI sem avaliação apropriada.

## Desenvolvimento e segurança

- Node, npm workspaces, TypeScript, Hono, React e Vite. Comandos principais: `npm run dev`, `npm run typecheck`, `npm run build` e `npm run docs:check`. Para verificar a alternativa à Vercel, rode `npm run build:api`, `npm run build:vault` e depois `npm run test:deploy`.
- Não subir Postgres ou Redis locais para este projeto; usar os serviços configurados, confirmando antes que operações de escrita e testes não atinjam produção. Não rodar migrações, testes destrutivos ou cobranças reais sem verificar o alvo.
- Não registrar, copiar ao repositório ou expor credenciais, arquivos `.env`, chaves privadas, tokens ou dados de cartão. Preserve a chave de assinatura dos aplicativos.
- Na VPS, preservar Cloudflare Tunnel, SSH, Ayame e Sarah; não abrir portas públicas. Não remover serviços, dados ou pacotes compartilhados sem identificar os dependentes e obter autorização específica.
- Não criar nem publicar domínios de staging; o proprietário prefere testar pessoalmente a configuração de produção. Nunca publicar chaves ou arquivos de ambiente no Git.
- Conservar compatibilidade com a Vercel ao adicionar alternativas de implantação. Não direcionar DNS, fazer deploy de produção ou alterar recursos externos sem verificar configuração, backups, segurança e impacto.
