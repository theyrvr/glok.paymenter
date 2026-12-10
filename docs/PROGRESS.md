# Sarah — progresso

> Atualize antes e depois de operações importantes. Este arquivo é a memória de continuidade.

## Sessão atual

- **Login por e-mail ativado em produção:** release `d5a9140` implantada em `/opt/suypay/releases/20261210-d5a9140-auth`, flags da API e worker habilitadas com backup do ambiente; timer `suypay-password-mail.timer` ativo e execução inicial do worker com `Result=success`. Login público HTTP 200, GitHub HTTP 302; POST com token inválido foi rejeitado pelo Turnstile (HTTP 403 e mensagem de verificação). Build público contém chave pública do widget e interface. Teste completo passou em PostgreSQL isolado com serviços simulados; caixa real, fluxo real do usuário e validação visual ainda precisam de confirmação manual. Produção preservou 6 usuários. API/site/cofres/Tunnel/Ayame/Glok v3 ativos. Inter/Efí em polling.
- **Fluxo de senha:** teste completo com PostgreSQL Neon isolado e Redis/Turnstile/e-mail simulados passou (cadastro, confirmação, login, recuperação, reuso de link, senha antiga/nova). Typecheck e 22 testes de regressão passaram. Chamada real ao Siteverify rejeitou token inválido e aceitou a chave secreta configurada. Teste de caixa real e validação visual manual continuam pendentes. A trava fixa foi substituída por opt-in explícito `EMAIL_PASSWORD_AUTH_ENABLED`; não anunciar ativo antes de verificar o deploy.
- **Migração de produção autorizada:** proprietário confirmou confiar no destino configurado; após backup protegido `before-email-auth-20261210T004032Z.dump`, duas migrações aplicadas juntas numa transação em produção (`lock_timeout=5s`, `statement_timeout=30s`). Consulta de verificação confirmou 6 usuários preservados e tabelas de credenciais, tokens, fila, quota e sequência presentes. Unidades systemd de e-mail instaladas, timer desativado; GitHub respondeu HTTP 302, senha HTTP 503 e serviços ativos. Backup de banco completo teve catálogo verificado, não restore; TLS ainda usa `require` e hostname não validado. Login/worker continuam bloqueados até teste completo e ativação.
- **Backup e inspeção da produção:** proprietário confirmou confiar no destino configurado e autorizou migração/ativação. Consulta somente leitura encontrou 6 registros em `users`, nenhum com `github_id` nulo, e tabelas de credenciais e fila ainda ausentes. `pg_dump` full em formato custom criado sob `/var/backups/suypay/before-email-auth-20261210T004032Z.dump` com permissão restrita; `pg_restore --list` verificou catálogo, mas restore ainda não foi testado. Conexão usa a configuração TLS existente (`require`), sem comprovar hostname. Nenhuma migração aplicada ainda.
- **Revisão de backup/ativação:** `pg_dump` 18.7 disponível na VPS, com 6,6 GB livres e diretórios de backup existentes. A URL de banco existente usa `sslmode=require`; teste de validação com CA/hostname do sistema falhou (`verify_code=64`). A cadeia é confiável pela CA do sistema sem verificação de nome, mas nenhum nome DNS não-curinga do certificado resolveu para o host configurado no teste. Não trocar TLS nem confiar no certificado obtido automaticamente: confirmar identidade e CA por canal independente antes de usar `verify-full` ou tratar backup como verificado. Nenhum dado de banco foi alterado.
- **PostgreSQL isolado obtido:** criado projeto Neon temporário sem conta para dados sintéticos, com expiração informada em `2026-12-13T00:30:16.624Z`; credenciais em `/root/.config/sarah/neon-test.json`, fora do Git. Criados bancos descartáveis separados e conexão direta com verificação TLS. `scripts/password-auth-postgres.integration.test.ts` passou em PostgreSQL real: 1 teste integrado cobrindo migrações, locks e quota; nenhum dado de produção foi usado. Na preparação foram corrigidos o uso de transações explícitas com pool postgres.js e o search_path para o banco de teste Neon. Isso não valida ainda fluxo completo, entrega real do link, migrações na produção ou ativação segura; login continua bloqueado.
- **2026-12-10 — tentativa AMD:** E2.1.Micro Always Free com 50 GB de boot e sem IP público na subnet privada retornou `500 InternalError: Out of host capacity`. Nenhuma instância, migração ou teste PostgreSQL criado/executado.
- **2026-12-10 — nova tentativa OCI:** região inicial e subnet privada já existente; A1.Flex com 1 OCPU/6 GB e também a configuração mínima 1 OCPU/1 GB, ambas 50 GB de boot e sem IP público, retornaram `500 InternalError: Out of host capacity`. Nenhuma VM foi criada; nenhum banco de teste configurado, migração executada ou login por senha ativado.
- **Tentativa de banco de testes Oracle:** criada VCN `sarah-auth-test-isolado`, subnet `sarah-auth-test-subnet` sem IP público e lista que permite SSH apenas dentro da VCN. Chave SSH exclusiva fica fora do Git em `/root/.config/sarah/auth-test-key`. A região inicial é São Paulo, com um único domínio de disponibilidade e sem volumes existentes no compartimento raiz. Tentativas de criar VM Ubuntu Always Free `E2.1.Micro` (50 GB) e `A1.Flex` (1 OCPU, 6 GB, 50 GB), ambas sem IP público, foram recusadas com `500 InternalError: Out of host capacity`. Não há instância PostgreSQL de teste; a VCN e subnet criadas permanecem, não removê-las sem revisão/autorização. A suíte não foi executada nem produção alterada nesta tentativa. Bastion é documentado como gratuito; custo completo e conectividade de NAT ainda precisam ser confirmados antes da configuração posterior.
- **PostgreSQL isolado:** criado `scripts/password-auth-postgres.integration.test.ts`, que exige banco novo e vazio, nome dedicado e opt-in explícito; não usa `DATABASE_URL` por padrão. Execução sem alvo foi corretamente pulada (0 testes executados). Não há arquivo de ambiente de teste identificado no projeto ou na VPS. Oracle lista shape Always Free E2.1.Micro, mas disponibilidade de capacidade não é garantida; nenhum recurso de banco ou VM foi criado. Falta confirmar uma instância PostgreSQL isolada antes dos testes reais.
- **Deploy adicional:** commit `abfc808` (fila e modelos do worker) enviado ao GitHub e implantado em `/opt/suypay/releases/20261209-abfc808-preparacao`; builds API, interfaces e cofre passaram, assim como 20 testes isolados na VPS. API, web, admin, docs, checkout, cofres, Tunnel, Ayame e Glok v3 ativos após corte com rollback automático. Autenticação por senha e worker permanecem desativados; migrações não executadas. Release `20261209-ad05b96-preparacao` preservada para reversão.
- **Locks e retenção de tokens:** enfileiramento e troca de senha agora compartilham lock de endereço antes de atribuir sequência; o worker revalida lease após esperas e condiciona commit das mutações. Pré-processamento tem contador separado e quota esgotada não consome tentativa; tokens consumidos/expirados têm limpeza em lotes com `SKIP LOCKED`. Permanecem testes reais de concorrência e avaliação do canal temporal do lock no HTTP; autenticação bloqueada e nenhuma migração executada.
- **Backlog da fila:** limite global de 10.000 jobs sob lock transacional, falhas retidas sete dias e limpeza limitada somente de falhas terminais sem lease, com logs agregados e limpeza de buckets antigos sob lock da quota. Não executado em banco nem ativado; testes com mocks não comprovam concorrência SQL, e alerta externo/validação com PostgreSQL isolado continuam necessários.
- **Revisão da fila:** sequência no banco invalida recuperação enfileirada antes de troca/confirmação de senha; conflitos com outras identidades são recusados sob locks. Elegibilidade é verificada antes da reserva de quota e novamente antes da preparação. Jobs pendentes não expiram automaticamente e purge automático foi removido para preservar backlog e leases; política segura de retenção é bloqueio de ativação. Nenhuma migração executada, nenhum worker ou login ativado; validação de corridas reais em PostgreSQL isolado continua pendente.
- **Preparação da VPS:** após pedido para prosseguir, foi criada chave aleatória da fila no `api.env` com backup, sem exibi-la, e limites iniciais 8/min, 150/dia e 2700/mês; o worker continua desativado e nenhum serviço foi reiniciado. Esses limites não garantem ausência de cobrança nem contabilizam outros emissores da conta OCI.
- **Topologia de entrada:** consulta Cloudflare de leitura confirma `sarah.rest`, `www.` e `dash.` encaminhados ao web loopback 14373 e `api.` à API loopback 14300. Serviços não escutam externamente nessas portas. Ainda verificar fronteira de confiança de `CF-Connecting-IP`, inclusive outros processos locais, antes de usar o cabeçalho como limite de autenticação.
- **Fila de e-mail:** implementação local ainda bloqueada e não implantada; revisão independente apontou recuperação antiga após troca de senha, consumo de quota por pedidos inelegíveis, expiração do backlog e colisões GitHub. Correções em andamento. Preparados modelos systemd dedicados em `deploy/systemd/suypay-password-mail.*`, não instalados nem ativados. Não existe banco isolado de testes configurado neste ambiente; não testar concorrência no banco de produção.
- **Fila de autenticação preparada, ainda bloqueada:** registro e recuperação passam a enfileirar pedidos criptografados antes da consulta à conta; worker independente prepara token idempotente por job e reusa o mesmo link após falha SMTP ambígua. Reserva global PostgreSQL por minuto/dia/mês falha fechada e adia jobs sem gastar tentativa quando a quota esgota. Migração proposta não executada, worker não instalado, nenhuma mudança na VPS ou ativação. Invariantes, limites das janelas e riscos em `docs/PASSWORD-AUTH-QUEUE-PROPOSAL.md`; testes isolados não substituem concorrência real em PostgreSQL nem testes de enumeração temporal.
- **Teste de e-mail real:** uma mensagem de teste foi aceita pelo SMTP Oracle e enviada ao e-mail administrativo padrão configurado no código; aceitação SMTP não confirma chegada à caixa de entrada.
- **Deploy autorizado realizado:** commit `ad05b96` enviado a `origin/main`. Release `/opt/suypay/releases/20261209-ad05b96-preparacao` compilada na VPS (API, web, admin, docs, checkout e vault); 12 testes isolados passaram. Primeira ativação foi revertida automaticamente por verificação HTTP antecipada; segunda ativação passou após aguardar prontidão. `current` aponta para a nova release; API, web, admin, docs, checkout, ambos os cofres, Tunnel, Ayame e Glok v3 ativos. Verificados HTTP 200 públicos para site, login, docs e checkout. Release anterior preservada em `/opt/suypay/releases/20261128T060500Z-c199bee-billing-disputes-wallet-anticipation`. Login por senha continua bloqueado e não apareceu no build; não houve migração. DKIM Oracle passou a `ACTIVE`. Envio real ainda não testado.
- **Retomada após `ad05b96`:** autenticação por senha continua bloqueada no código. Localmente, o GitHub sempre participa do lock de e-mail; login e sessão por senha negam colisões com outros usuários, sem vincular identidades ou bloquear o GitHub. Links anteriores continuam válidos em falha ou reordenação de envio e são consumidos juntos quando um é usado. Falha SMTP gera somente alerta genérico, sem dados sensíveis nem resposta distinta.
- **Bloqueios da autenticação:** tempo de resposta ainda diferencia envio real de ausência de conta; precisa de entrega desacoplada confiável, com proteção dos tokens e tratamento de falhas. Validar o comportamento de colisão e corridas com PostgreSQL isolado, esquema/migração e índice de busca por e-mail, proxy/IP, limites, observabilidade e entrega real antes de qualquer ativação. Links simultâneos aumentam a janela de exposição até o primeiro uso ou vencimento; planejar limpeza de tokens. O alerta genérico não garante entrega e não substitui monitoramento. Nenhum acesso externo, migração, deploy ou alteração de VPS nesta etapa.
- **Validação local:** oito testes isolados de bloqueio, guardas estruturais e envio passaram sequencialmente; `tsc --noEmit -p tsconfig.api-build.json` e `git diff --check` passaram. As verificações estruturais não comprovam locking ou concorrência no banco.
- **Configuração externa autorizada:** usando `.env.cloudflare`, criado widget Turnstile `Sarah acesso` para os hosts públicos; chave mantida em `/root/.config/sarah/turnstile.json` com acesso restrito. Na Oracle, domínio `mail.sarah.rest`, DKIM `sarah`, remetente `nao-responda@mail.sarah.rest` e credencial SMTP criados; DNS Cloudflare recebeu CNAME DKIM e SPF específico do subdomínio, sem alterar SPF principal. A VPS recebeu variáveis SMTP e Turnstile em `/etc/suypay/api.env`, com backup prévio e `EMAIL_PASSWORD_AUTH_ENABLED=false`; nenhum serviço reiniciado. DNS público resolve os registros, SMTP autenticou sobre TLS sem enviar mensagem; entrega real ainda pendente. Preservar credenciais fora do Git. Revisão de segurança encontrou riscos de conflito de identidades, enumeração temporal, falhas de envio e IP de proxy: backend segue bloqueado no código.
- **VPS, consulta de leitura:** proprietário autorizou commit/push e deploy; acesso SSH com `Serenys.pem` funcionou como `ubuntu`. Sarah, Cloudflare Tunnel, Ayame e Glok v3 estão ativos; release corrente em `/opt/suypay/current`, configurações de API e site separadas em `/etc/suypay/`. Variáveis SMTP/Turnstile e URLs mTLS consultadas somente quanto à presença: ausentes/vazias. Nenhum deploy, commit, push, migração, alteração de DNS, serviço ou ambiente realizado; login novo segue incompleto e bloqueado.
- **Telas de autenticação:** preparadas localmente com widget Turnstile, invisíveis por padrão; typecheck do web passou segundo validação do agente. Ativação depende de build e configuração pública, mas backend continua bloqueado mesmo com flags. Falta revisão e teste integrado dos caminhos e validação visual manual; cadastro por convite ainda não preserva retorno pelo link de confirmação.
- **Preparação adicional:** testes isolados de bloqueio da autenticação e SMTP passaram; `git diff --check` passou. GitHub CLI autenticado. Nenhuma variável de Cloudflare/OCI/Turnstile identificada nos ambientes da API e do site na VPS. Consulta pública encontrou um registro SPF em `sarah.rest`; não substituí-lo ou acrescentar outro sem revisão. Falta acesso administrativo ao Cloudflare, widget e domínio/remetente validados, além de ambiente de testes isolado e revisão das corridas e do proxy para habilitar o fluxo.
- **Continuação:** proprietário decidiu manter Inter e Efí em polling por enquanto e iniciar e-mail/senha e Turnstile. Criados validador Turnstile, transporte SMTP Oracle, rotas de e-mail/senha e migração preparada, não executada. Fluxo segue bloqueado explicitamente no código até revisão integrada, independentemente de flag. Widget e telas ainda em desenvolvimento; GitHub preservado. Testes isolados de Turnstile, SMTP (sem envio), senha e bloqueio passaram; typecheck do servidor passou. Nodemailer e tipos instalados e lockfile atualizado. Nenhuma alteração externa.
- **Nova demanda:** proprietário autorizou cadastro e login por e-mail/senha além do GitHub, Turnstile e investigação/configuração de e-mail Oracle Always Free; isso substitui a regra histórica de login exclusivamente GitHub. Preservar contas existentes, apps que não criam contas e barreiras administrativas; não vincular automaticamente contas pelo mesmo e-mail. Preparados apenas hash scrypt e migração SQL inativa; teste isolado do hash passou, rotas e telas ainda não existem. Turnstile analisado, não implementado. Nenhuma migração, DNS ou serviço externo alterado.
- **E-mail Oracle:** documentação Always Free anuncia 3.000 envios mensais, mas tabela de limites informa zero diário para Always Free e 200 para Trial: investigar a divergência e situação após trial antes de depender do serviço. Consulta OCI de leitura na região configurada mostra limite atual de 200/dia e 10/min, 2.000 remetentes permitidos e nenhum remetente no compartimento raiz; esses limites não garantem gratuidade nem permanência. DNS, DKIM, SPF, remetente e transporte ainda não configurados.
- **Webhooks Always Free, continuação:** proprietário pediu investigar, configurar e colocar em funcionamento Inter, Efí e demais provedores sem polling. Consulta OCI apenas de leitura: região configurada `sa-saopaulo-1`, um domínio de disponibilidade e nenhum balanceador, VCN ou instância não terminada no compartimento raiz. Não comprova capacidade, custos de todos os componentes nem conectividade. Receptor passou a respeitar `WEBHOOK_BIND_HOST`; inicialização em loopback testada com certificado temporário, não implantado. Alternativas e bloqueios em `docs/PROVIDER-WEBHOOK-AUDIT.md`. Não desligar fallback nem substituir cadastro Pix antes de verificar entrega e impacto.
- **OCI CLI:** tentativa no Python Android/Termux ficou incompleta por falta de wheels binários compatíveis; instalado separadamente no Linux PRoot em `/root/.local/oci-cli-linux`, versão `3.98.0`, `pip check` sem conflitos. Não criou configuração, chaves ou recursos Oracle; o binário depende do ambiente Linux e não é executável diretamente pelo Python Android.
- **Nova demanda:** revisar integrações e webhooks dos provedores, com foco em reduzir polling do Inter sem perder confirmações ou enfraquecer mTLS. Preservar contas Asaas dos lojistas, não alterar infraestrutura externa nem fazer transações reais.
- **Nesta etapa:** conectado o processamento de lotes Pix à rota, preservando a autenticação do corpo original; corrigidas assinaturas Stripe com múltiplos `v1` e timestamps inválidos; cache OAuth do Inter compartilha requisições simultâneas e respeita expiração curta. Diagnóstico e riscos em `docs/PROVIDER-WEBHOOK-AUDIT.md`.
- **Inter pendente:** modo webhook é global, não comprova que cada conta/chave já esteja registrada. Não desligar o polling antes de um estado por conta e validação operacional; nenhuma alteração foi feita na VPS. Auditoria dos demais provedores é inicial, não concluída.
- **Continuação 2026-12-09:** o proprietário esclareceu que a conta Asaas da Sarah é diferente das contas Asaas dos lojistas. A pausa não deve alcançar contas conectadas nem seus pagamentos.
- A API da Carteira agora responde indisponibilidade para consultas e operações, exceto cancelamento de assinatura; webhooks legados seguem separados. A conciliação agendada da Carteira é pulada durante a pausa, sem parar as demais etapas. O painel, `/carteira`, termos, privacidade e docs foram adaptados; conteúdo legal exige revisão antes da publicação.
- Landing e `/precos` informam que a contratação está indisponível; os links passam a dizer “Ver” em vez de “Escolher”. O build da prévia estática anterior não foi atualizado.
- Testes isolados de disponibilidade e billing passaram; typechecks do servidor e web passaram. `npm run docs:check` não inicia sem `.env`, mas `npx tsx scripts/docs-check.ts` passou sem acessar banco. Nenhuma verificação visual, implantação, mudança na VPS ou teste de cobrança real.
- **Ainda não concluído:** código legado BaaS no backend, caminhos históricos, tabelas, variáveis e telas administrativas ainda existem; não anunciar remoção completa. Confirmar dependências e dados antes de remover. Não usar flags antigas para tentar reativar: os bloqueios estão no código. Cancelamentos e webhooks remotos, links existentes e cobranças recorrentes devem ser verificados na conta Asaas; a pausa local não os desativa.
- **Retomada em 2026-12-09:** remover a integração BaaS Asaas da Carteira mantendo a Carteira, suspender pagamentos da conta Asaas indisponível e revisar agendamentos da VPS. O proprietário informou que não há histórico BaaS e pediu sua remoção; não executar alterações destrutivas em banco sem verificar o alvo. Preservar pagamentos de outros provedores.
- **Decisão do proprietário:** manter a Carteira como área temporariamente indisponível até existir outra infraestrutura.
- **Parcial:** bloqueados novos checkouts dos planos e da Carteira, ocultados links pendentes de planos, bloqueada a seleção da rota BaaS em ambos os modos e substituída a tela da Carteira por aviso de indisponibilidade. Webhooks, consultas históricas e cancelamento ainda existem; o código BaaS restante e a documentação pública/legal ainda precisam ser revisados e removidos ou adaptados. A pausa não cancela assinaturas ou links existentes no Asaas e não muda produção sem deploy.
- **Cron:** corrigida a perda do erro original quando a tarefa e o fechamento de recursos falham simultaneamente; testes isolados passaram. Nenhum timer ou serviço da VPS foi alterado.
- **Verificação:** typecheck do servidor e do web passaram; testes isolados `scripts/run-cron.test.mjs` e `scripts/payment-availability.test.ts` passaram. Nenhum banco, cobrança real ou deploy foi utilizado.
- A validação visual anterior continua aguardando o proprietário.
- **Data:** 2026-12-07
- **Objetivo:** Fase 1 — diagnóstico, skills, documentação e base de continuidade.
- **Fase:** 1 (diagnóstico)
- **Próxima tarefa:** concluir `PAGES-AUDIT.md`, confirmar ambiente e iniciar Fase 2 (fonte central de planos + fundamentos).
- **Servidor:** oficial `npm run dev` indisponível (`.env` ausente; falha em `DATABASE_URL`). Prévia estática ativa em `http://127.0.0.1:4173` (`npm run start:web`, PID em `/tmp/opencode/sarah-web.pid`).
- **Subagente usado:** `explore` (auditoria de rotas/páginas), sessão `ses_daf039854ffef23P91z4P4DKAa`.

## Concluído nesta sessão

- [x] Leitura de `AGENTS.md`, memória, README, `design/DESIGN.md`, `MOTION.md`, tokens.
- [x] Inventário inicial da arquitetura e das rotas.
- [x] Instalação seletiva de skills externas (sem scripts de navegador).
- [x] Criação das 12 skills `sarah-*`.
- [x] Criação da documentação interna de produto, arquitetura, design system, SEO, skills, roadmap, decisões, Termux, recuperação, QA manual e checklist de páginas.
- [x] Diagnóstico de duas divergências concretas: CSS legado duplicado no admin; planos ausentes no site e JSON-LD com preço zero.
- [x] Auditoria técnica detalhada recebida do subagente e registrada em `PAGES-AUDIT.md`.
- [x] Planos centralizados em `shared/plans.ts`; server, site e painel leem a mesma fonte.
- [x] Landing ganhou a seção `#planos` e link “Preços/Planos”.
- [x] Criada a página pública `/precos` com comparação real, FAQ e CTA por plano.
- [x] JSON-LD trocado de `price: 0` para `AggregateOffer` derivado dos planos.
- [x] `/precos` e `/carteira` incluídos no allowlist de pré-render.
- [x] CTA de plano preserva `?plan=` e `?interval=` até `Configuração › Plano`.
- [x] `SECTIONS` do painel agora inclui `protection`.
- [x] `typecheck` do web passou após as mudanças.

## Pendente

- [ ] Confirmar `.env` de desenvolvimento ou definir validação em ambiente do proprietário.
- [ ] Decidir a contradição teste x plano (ver `PAGES-AUDIT.md`).
- [x] Build do web concluído; `/precos` prerenderizada, sitemap com `/precos` e JSON-LD com faixa 100–500.
- [x] Typecheck do web, typecheck do servidor, `build:api` e testes de billing passaram.
- [ ] Revisão visual manual de `/` e `/precos` na prévia estática `http://127.0.0.1:4173`.
- [ ] Remover a camada antiga de `apps/admin/src/admin.css`.
- [ ] Padronizar estados de erro/carregamento no dashboard.
- [ ] Corrigir labels/foco de formulários e diálogos.
- [ ] Revisar contraste de `--text-4`.
- [ ] Iniciar revisão visual do dashboard/admin.
- [ ] Registrar validação manual.

## Arquivos criados/alterados

- `.opencode/skills/**` (externas seletivas + 12 skills próprias + README de proveniência)
- `docs/PRODUCT.md`
- `docs/ARCHITECTURE.md`
- `docs/DESIGN-SYSTEM.md`
- `docs/SEO.md`
- `docs/SKILLS.md`
- `docs/ROADMAP.md`
- `docs/PROGRESS.md`
- `docs/DECISIONS.md`
- `docs/TERMUX.md`
- `docs/RECOVERY.md`
- `docs/MANUAL-QA.md`
- `docs/PAGES-AUDIT.md`

## Comandos relevantes

```bash
git status --short --branch
npm run typecheck -w apps/web
npm run typecheck -w apps/admin
npm run docs:check
```

## Bloqueios

1. `.env` ausente: sem banco, Redis, GitHub OAuth e sessão.
2. Sem login local, dashboard/admin/checkout não podem ser validados manualmente neste ambiente.
3. O servidor oficial não permanece de pé. Não simular dados para contornar.

## Regras para a próxima sessão

- Ler `docs/RECOVERY.md`.
- Não reverter trabalho não commitado.
- Não avançar etapa visual sem validação do proprietário.
- Manter o servidor vivo quando o ambiente permitir.
