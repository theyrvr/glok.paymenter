# Implantação na VPS pelo Cloudflare Tunnel

A existência de serviços na VPS não significa que as alterações locais deste repositório já estejam instaladas. Confirme sempre a versão e o estado real antes de um corte. O repositório continua único, mas API, site/painel, administração privada, documentação, checkout e cofre têm builds ou processos próprios. Cada processo pode ser atualizado separadamente; o checkout compartilha o código visual de `apps/web`, portanto alterações nesse código exigem rebuild do checkout afetado.

## Pré-requisitos e isolamento

- Node.js 24, npm, Postgres e Redis externos já configurados. Não criar Postgres ou Redis locais sem decisão expressa do responsável. Em `rediss://`, a API verifica certificado **e hostname**; se o Redis usar uma CA privada, configure `REDIS_TLS_CA_FILE` com um arquivo PEM legível pelo usuário da API e dos jobs ou `REDIS_TLS_CA_PEM` com o texto PEM. Use apenas um dos dois. Ao conectar por um IP cujo certificado usa outro nome, `REDIS_TLS_SERVERNAME` permite informar a identidade esperada e continuar verificando-a, sem desativar TLS. Obtenha e confira a CA/certificado e o nome por um canal independente e confiável: copiar automaticamente um certificado de uma conexão não autenticada não comprova sua identidade. Verifique isso antes do corte: um certificado inválido agora interrompe a conexão em vez de ser aceito silenciosamente.
- `APP_URL`, `API_URL`, `CHECKOUT_URL`, cookies, OAuth, banco e chaves de cada ambiente devem apontar para o destino certo. Configure `VITE_*` no build; o SEO usa `sarah.rest` por padrão e `SITE_URL` só é necessário para substituir esse domínio.
- Manter o cofre como ambiente separado, com usuário, banco, chaves e configuração exclusivos. Executá-lo no mesmo host da API não constitui isolamento suficiente nem comprova PCI DSS. A migração do cofre live exige avaliação de escopo, rede, custódia, segurança e operação antes de receber dados reais.
- Guardar arquivos de ambiente fora do Git, com acesso restrito. Não trocar chaves de criptografia ou assinatura, bancos ou domínios casualmente; planejar backup e reversão antes da migração.

**TLS dos bancos:** `postgres.js` trata `sslmode=require` como criptografia sem validar a identidade do servidor. Use `sslmode=verify-full`, com certificado e hostname válidos e uma CA confiável para cada banco da API e dos cofres; no Node, uma CA privada pode ser adicionada via `NODE_EXTRA_CA_CERTS` com arquivo protegido e legível pelo respectivo processo. A CA e a identidade devem ser verificadas por um canal independente. Não faça essa troca em um banco existente sem testar conectividade, credenciais, manutenção dos cofres e rollback: se o banco usar certificado autoassinado ou um endereço diferente do certificado, `verify-full` irá rejeitar a conexão até a configuração ser corrigida. `require` não é equivalente a `verify-full`.

## Build e execução

```sh
git submodule update --init --recursive  # skills oficiais, para agentes
npm ci
npm run build                         # admin, web, docs e checkout
npm run build:api
npm run build:vault                   # no ambiente isolado do cofre
npm run test:deploy                   # testes locais sem usar serviços reais
```

`npm run build -w apps/admin`, `-w apps/checkout`, `-w apps/web` e `-w apps/docs` permitem builds individuais. O backend compila para `dist/api` e o cofre para `dist/vault`. A máquina que compila precisa das dependências de desenvolvimento; o processo Node precisa das dependências de produção.

Para atualizar uma base já usada para o painel privado, faça primeiro um backup do schema `suypay` e execute `npm run db:migrate:platform-admin`. Para a Carteira, depois do backup execute `npm run db:migrate:wallets`. As duas migrações incrementais são registradas e não repetem a limpeza histórica presente no `schema.sql`; não use `db:migrate` como atalho em produção ocupada.

| Serviço | Comando | Listener padrão |
|---|---|---|
| API e MCP | `npm run start:api` | `127.0.0.1:3000` |
| Site, painel e OAuth | `npm run start:web` | `127.0.0.1:4173` |
| Administração privada | `npm run start:admin` | `127.0.0.1:4176` |
| Documentação | `npm run start:docs` | `127.0.0.1:4174` |
| Checkout e `pay.` legado | `npm run start:checkout` | `127.0.0.1:4175` |
| Cofre, em ambiente isolado | `npm run start:vault` | `127.0.0.1:8788` |

Use `API_HOST`/`API_PORT` na API, `STATIC_HOST`/`PORT` nos serviços estáticos e `VAULT_HOST`/`VAULT_PORT` no cofre. O proxy das aplicações estáticas usa `API_HOST`/`API_PORT`; mantenha-os iguais aos da API. A tabela acima mostra os padrões dos comandos; os modelos systemd para a VPS usam as portas 14300, 14373–14376 e 14388–14389 para não reaproveitar portas dos serviços anteriores. Todos escutam em loopback: **não exponha essas portas na rede pública**. Verifique conflitos antes de iniciar processos em uma máquina compartilhada.

Os servidores estáticos reproduzem os cabeçalhos de privacidade e de frames, os redirecionamentos dos hosts configurados e o fallback das SPAs. Eles encaminham `/api/*`, `/mcp` e `/.well-known/oauth-authorization-server` à API local, preservando webhooks e integrações antigas. O checkout continua permitindo ser incorporado pelo `checkout.js`.

### Carteira com Asaas

A integração existente corresponde ao modelo **Direto Tomador** do Playbook: o cadastro começa no painel da Sarah e cada lojista usa uma conta de pagamento no Asaas. A Carteira usa uma conta-mãe BaaS exclusiva. As outras conexões e subcontas operam com as credenciais dos lojistas; a cobrança do software também usa uma conta separada do BaaS.

Antes da liberação, apresente ao Asaas o modelo completo, incluindo a orquestração e as subcontas de outros provedores, o uso via apps e checkout incorporado, a mensalidade da Sarah e como o lojista acessa o saldo e encerra a conta se deixar de assinar o software. O Playbook veda múltiplos prestadores BaaS para abertura de contas e pagamentos associados, revenda sem aprovação e tarifas financeiras em nome da tomadora. Confirme a razão social e os nomes usados na jornada: a marca atual é **Sarah** e o Playbook restringe termos como “Pay”.

Após análise do modelo, contrato e checklist de segurança, configure na API `WALLET_ASAAS_DISCLOSURE_URL` com a página revisada e os links para as condições oficiais do Asaas. Use `WALLET_ASAAS_SEAL_URL` com a URL pública personalizada do selo positivo enviada pelo Asaas. A imagem informa apenas a origem da página ao CDN, sem o caminho nem o token do checkout. Confira a exibição e o atendimento no cadastro, no painel, no checkout e nos comprovantes antes de marcar `WALLET_ASAAS_OPERATION_READY=true`. Os documentos financeiros do Asaas devem ser fornecidos pelo próprio Asaas.

### Cloudflare Tunnel

No túnel existente, adicione rotas **sem substituir as rotas dos outros serviços**. Exemplo de mapeamento após confirmar os domínios e portas reais:

| Host público | Origem local |
|---|---|
| domínio principal, `www.`, `dash.`, `oauth.` | `http://127.0.0.1:14373` |
| `admin.` | `http://127.0.0.1:14376` |
| `docs.` | `http://127.0.0.1:14374` |
| `checkout.` e `pay.` | `http://127.0.0.1:14375` |
| `api.` | `http://127.0.0.1:14300` |
| `vault.` | `http://127.0.0.1:14388` |
| `vault-test.` | `http://127.0.0.1:14389` |

O domínio de cada cofre precisa de sua própria rota de túnel. Defina `VAULT_PUBLIC_ORIGIN` como sua origem HTTPS exata, distinta para teste e produção: o Node recebe HTTP local depois da terminação TLS e usa esse valor, não cabeçalhos fornecidos pelo cliente, para conferir a origem dos campos de cartão.

### Webhooks Pix com mTLS

Um Tunnel HTTP termina TLS na Cloudflare; o receptor `scripts/webhook-mtls-ingress.mjs` não recebe o certificado cliente original do banco apenas por criar uma rota de Tunnel. As credenciais da conta para chamadas **de saída** são distintas da cadeia que autentica o banco nas notificações **de entrada**.

- O receptor existente valida a cadeia do banco no handshake, exige token por conta e assina corpo, rota e horário antes de encaminhar para a API. **Ainda não implementa verificação de revogação CRL/OCSP dos certificados cliente**; defina e teste essa política com o provedor antes de ativá-lo. Use um processo e uma cadeia por provedor/ambiente; `WEBHOOK_BIND_HOST=127.0.0.1` é apropriado somente quando existe um encaminhador **TCP com TLS passthrough** até ele. O listener padrão do receptor é `0.0.0.0` para preservar a configuração externa anterior: não o inicie na VPS sem configurar a interface e revisar a rede.
- Receber mTLS no edge da Cloudflare com a CA fornecida pelo banco requer [BYOCA, disponível no plano Enterprise](https://developers.cloudflare.com/ssl/client-certificates/byo-ca/). Ainda seria necessário um encaminhamento autenticado à API, com validação isolada por provedor/CA, implementado e testado antes da ativação; um cabeçalho fornecido pelo cliente não serve como prova.
- O [Cloudflare Access com mTLS](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/mutual-tls-authentication/) é outra opção para validar a CA do banco no edge, mas requer Zero Trust pay-as-you-go ou Enterprise, não o plano gratuito. Exige configuração e validação próprias do encaminhamento e da revogação. Não contratar nem alterar o plano sem aprovação do responsável.
- Não use apenas os campos ou cabeçalhos de certificado não verificado como substituto de mTLS: um certificado público pode ser copiado e, sem comprovação da posse da chave privada durante o handshake, ele não autentica o banco.
- Outra arquitetura possível é um serviço externo que aceite a conexão TLS do banco e a encaminhe por um canal TCP seguro, preservando o handshake até o receptor. Ela exige infraestrutura e revisão próprias; não está provisionada aqui. **Não abra portas públicas nesta VPS**, não desative mTLS e não altere DNS como atalho.
- Sem uma segunda máquina, outra opção a avaliar é [API Gateway com mTLS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-mutual-tls.html) e um encaminhador Lambda próprio que assine as requisições para a API. São necessários conta AWS, domínio/certificado e truststore específicos, cadeia oficial do banco, política de revogação, segredos e teste real. A validação deve ocorrer no API Gateway; desabilite o endpoint padrão `execute-api` e restrinja a invocação direta da Lambda para impedir o desvio do mTLS. O hostname dedicado precisaria alcançar o API Gateway sem outro proxy terminar o TLS antes dele. Há custos e mudanças externas a avaliar e autorizar; isso ainda não está implementado nem provisionado.

O [API Gateway é cobrado por uso](https://aws.amazon.com/api-gateway/pricing/): franquias e créditos são limitados e não o tornam gratuito permanentemente. No [plano Free da AWS](https://aws.amazon.com/free/free-tier-faqs/), o fim do prazo ou dos créditos pode suspender a conta e o receptor. Antes de considerar esse caminho, confirme plano, saldo, validade, custos adicionais e continuidade com o responsável; não faça upgrade nem ative recursos tarifados sem aprovação explícita. Alertas de orçamento não substituem um limite de cobrança garantido.

Antes de preencher `WEBHOOK_MTLS_URL_*`, confirme o certificado público do domínio, renovação, cadeia oficial e revogação/rotação, teste sem certificado, com certificado errado e com o certificado do banco, e teste o cadastro e a entrega no sandbox do provedor. Guarde os segredos de HMAC fora do Git. Até haver um caminho real validado, mantenha o modo de consulta: ele não oferece confirmação imediata. Após configurar, confira e recadastre o webhook de cada conta quando necessário. Os testes locais de mTLS usam certificados fictícios e não provam conectividade com os bancos.

A versão local da API registra apenas os modelos das rotas, sem query nem parâmetros de caminho, que podem conter tokens de webhook, convite ou códigos OAuth. Isso só vale depois da implantação e não apaga logs antigos: revise acesso e retenção dos registros anteriores e, se houver exposição, planeje a rotação dos tokens e o recadastro das URLs nos provedores sem interromper avisos existentes.

## Exemplos systemd

`deploy/systemd/` contém modelos. Antes de usá-los, ajuste `/usr/bin/node`, `/opt/suypay/current`, usuários, portas e caminhos; crie os usuários de serviço separados indicados nos arquivos, com privilégios mínimos, e deixe os arquivos de ambiente legíveis apenas por quem administra o serviço. `api.env`, `site.env`, `vault.env` e `vault-test.env` são **arquivos distintos** em `/etc/suypay/`; nunca colocar segredos do cofre no ambiente da API. Usuários separados reduzem o compartilhamento de privilégios, mas não substituem isolamento de rede ou avaliação de segurança.

O `site.env` precisa de `APP_URL=https://www.sarah.rest` para os redirecionamentos do host principal e `API_PORT=14300` para o proxy local. A API precisa de `NODE_ENV=production`, `API_PORT=14300`, `ADMIN_URL=https://admin.sarah.rest` e das variáveis aplicáveis de `.env.example`; a comparação desse host é parte da barreira de sessão administrativa. Antes de criar a rota `admin.` no Tunnel, confirme que ela preserva o `Host` original até a API e revise quem pode alcançá-la — o hostname privado não substitui a autorização do painel. Cada cofre precisa das variáveis de `vault/README.md`, de `VAULT_PUBLIC_ORIGIN` e de sua própria `VAULT_PORT`. Os valores de `EnvironmentFile` seguem a sintaxe do systemd; confira especialmente aspas e chaves multilinha. Os templates presumem que o código compilado e as dependências estejam acessíveis aos usuários de serviço.

Inspecione os arquivos e teste-os antes de instalá-los. A execução provisória do cofre na VPS compartilhada não constitui isolamento PCI nem substitui uma avaliação de segurança.

## Tarefas agendadas

`run-cron.mjs` importa as tarefas compiladas diretamente, usando o ambiente e o usuário do serviço correspondente; não faz requisições HTTP e não precisa de `CRON_SECRET`. As rotas HTTP autenticadas seguem disponíveis onde forem expostas; o servidor Node independente responde 404 a elas. Os jobs não dependem de a API ou o processo HTTP do cofre estarem ligados; dependem de seus bancos e demais serviços externos.

| Timer | Frequência | Ação |
|---|---|---|
| `suypay-webhooks` | a cada 5 minutos | reenvia webhooks e integrações vencidos, respeitando o backoff armazenado |
| `suypay-reconcile` | diariamente às 05h UTC | conciliação e tarefas financeiras e operacionais já existentes, incluindo ciclos e transferências |
| `suypay-vault-cvc-purge` e `suypay-vault-test-cvc-purge` | a cada minuto | remove CVCs vencidos, também quando o cofre está ocioso |
| `suypay-vault-purge` e `suypay-vault-test-purge` | diariamente às 03h e 03h05 UTC | CVCs e retenção de nonces, contadores e auditoria de cada cofre |

Os timers são persistentes e podem recuperar uma execução perdida depois da reinicialização. Monitore falhas, duração e última execução de **cada** timer; indisponibilidade do banco, término forçado ou processo parado pode atrasar o expurgo. Não é uma garantia de apagamento em um minuto nem uma certificação PCI.

**Corte e duplicidade:** mantenha um único agendador ativo por ambiente. Os jobs de API desta versão usam advisory lock transacional no Postgres para impedir sobreposição do *mesmo* job entre instâncias que usam o mesmo banco; uma execução concorrente falha em vez de chamar o job de novo. Isso não deduplica execuções sequenciais, não protege versões antigas que não usam o lock e não garante exclusividade se a conexão do lock cair durante uma operação externa. Confirme também que o banco/proxy permite transações longas e que o pool comporta a conexão do lock além das conexões usadas pelo job. Antes de habilitar timers, pare ou desative os crons antigos da Vercel de forma coordenada, confira trabalhos em andamento e prepare o rollback. Nunca use as tarefas reais como smoke test: conciliação pode criar cobranças de assinatura e transferências Pix, além de alterar dados.

Uma falha ou lock ocupado gera código de saída não zero no serviço systemd. Não reinicie automaticamente o job financeiro sem investigar se alguma operação externa já foi concluída. O limite de execução da conciliação no modelo é de uma hora e deve ser revisado junto com o volume e os timeouts do banco; interrupções também podem acontecer antes disso.

## Verificação antes do corte

1. Em homologação, confirme backups, migrações adequadas, variáveis, isolamento e permissões, sem compartilhar dados ou chaves de produção com testes.
2. Verifique o estado e as portas locais de cada processo e do Tunnel; não altere firewall ou security groups. Confirme os serviços preexistentes.
3. Teste páginas, redirects, headers, OAuth/cookies, SSE, documentação, links `checkout.` e `pay.`, e webhooks antigos. Use o gateway sandbox; nunca crie cobranças reais em testes.
4. Teste com cuidado os timers e, separadamente, o cofre de teste e a estratégia de mTLS. Só migre DNS, OAuth e produção depois de revisar segurança, operação e rollback.
