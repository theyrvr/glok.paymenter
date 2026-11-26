# Segurança do painel interno SuyPay

> **Escopo.** Nota de desenho e revisão, baseada na árvore de código lida em 26 de novembro de 2026 e em fontes primárias/OWASP. Não foram abertos arquivos `.env`, credenciais nem serviços externos, e nenhuma implementação foi alterada. “Fatos confirmados” descrevem o código inspecionado; “recomendações” ainda exigem decisão de produto, jurídico/tributário e revisão de segurança antes de implementação.

## 1. Modelo de autorização, bootstrap e ingresso de equipe

### Takeaway

O painel interno deve ter um plano de identidade, sessão e autorização próprio: uma conta GitHub autenticada — ou um e-mail que coincida — **não** deve conferir privilégio de plataforma. Use RBAC de permissões pequenas como base, acrescido de atributos de escopo, aprovação e contexto; conceda acesso somente por convite nominativo, MFA/WebAuthn e checagens no servidor a cada solicitação.

### Cited Findings

#### Fatos confirmados no repositório

- O cadastro atual vincula cada usuário a um `github_id` único, mas guarda `email` como campo opcional; o login atual atualiza o usuário por `github_id`. [Schema atual](../../server/db/schema.sql) e [callback GitHub](../../server/routes/auth.ts).
- No callback GitHub atual, o código usa `profile.email` antes de procurar o e-mail primário e verificado da lista de e-mails; a ramificação de `profile.email` não exige uma indicação de verificação. [Callback de autenticação](../../server/routes/auth.ts).
- Uma primeira autenticação sem membership cria automaticamente uma organização pessoal e uma membership `owner`. Esse comportamento é adequado ao produto de lojistas, mas não é um fluxo seguro para criar administradores da plataforma. [Callback de autenticação](../../server/routes/auth.ts).
- Os papéis existentes (`owner`, `admin`, `developer`, `finance`, `member`, `viewer`) e suas permissões são de uma **organização cliente**; a autorização é centralizada, nega rotas não mapeadas e relê a membership para cada requisição. [Autorização atual](../../server/auth.ts).
- O convite atual de organização é um link bearer, potencialmente multiuso, sem destinatário/e-mail vinculado; qualquer usuário já autenticado que possua o token pode aceitá-lo. [Tabela de convites](../../server/db/schema.sql) e [aceite de convite](../../server/routes/invites.ts).
- A remoção de uma membership de organização remove a linha e invalida o cache de membership nessa rota, mas não apaga explicitamente uma sessão `sess:*`; o futuro painel interno precisa de revogação de todas as sessões próprias. [Revogação de membro](../../server/routes/orgs.ts) e [armazenamento de sessão](../../server/routes/auth.ts).

#### Fontes externas

- A OWASP recomenda privilégio mínimo, negação por padrão e validação da permissão em **toda** requisição; também ressalta que checagem no cliente nunca pode decidir acesso. [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
- Para identidade federada, a OWASP recomenda identificar a conta pelo par emissor+`sub` e não fazer vinculação automática apenas por `email`, `preferred_username` ou outro atributo de perfil. [OWASP Authentication Cheat Sheet — secure federated account linking](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#secure-federated-account-linking).
- A OWASP recomenda reautenticação para funções sensíveis e em eventos de risco, com invalidação/rotação da sessão após a reautenticação. [OWASP Authentication Cheat Sheet — re-authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#require-re-authentication-for-sensitive-features).
- A LGPD exige finalidade, necessidade, segurança e prestação de contas no tratamento; admite, entre outras hipóteses, tratamento necessário ao cumprimento de obrigação legal/regulatória. [LGPD, arts. 6º e 7º](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm).

### Inferences

#### Recomendações de arquitetura

1. **Não reutilizar `memberships`, `Role`, convites nem API keys de lojistas para a plataforma.** Criar um domínio de autorização separado — por exemplo, `platform_staff`, `platform_role_grants`, `platform_invites`, `admin_sessions`, `approval_requests` e `admin_audit_events`. A sessão deve carregar apenas um identificador opaco de `admin_session`; o servidor consulta, em tempo real, principal ativo, grants, escopo, MFA e reautenticação recente. Isto preserva a fronteira entre “trabalha para a SuyPay” e “é membro de uma empresa cliente”. [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
2. **Bootstrap do owner informado (`yamiyo.engajamento@gmail.com`).** Tratar esse e-mail apenas como elegibilidade inicial, nunca como a autorização durável:
   - pré-provisionar um único registro de bootstrap, de vida curta e uso único, com e-mail normalizado minimizado (preferencialmente HMAC/valor protegido, e não em código, log ou URL);
   - exigir identidade federada estável — no GitHub atual, o `github_id`; em um IdP OIDC, `issuer`+`sub` — **e** comprovar que o e-mail exato veio como verificado pelo provedor;
   - exigir uma segunda prova fora do e-mail (segredo de bootstrap de uso único entregue por canal independente ou chave/passkey previamente conferida), registrar uma credencial WebAuthn e somente então ativar o owner;
   - consumir o registro em uma única transação condicional, criar o grant de owner e registrar/alertar o evento. Alteração futura do e-mail no GitHub não pode criar, transferir ou recuperar privilégios automaticamente. [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#secure-federated-account-linking).
3. **Ingresso delegado.** Um convite deve conter token aleatório de uso único armazenado somente como hash, prazo curto, e-mail/identidade destinatária, papel, escopo, patrocinador e aprovador. Após login, conferir a identidade vinculada; exigir WebAuthn antes de ativar; para papéis financeiros/fiscais ou acesso amplo, exigir aprovação de uma segunda pessoa distinta. A aceitação do link não deve bastar para ativar acesso. [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
4. **Revogação efetiva.** Ao suspender/remover alguém, invalidar atomicamente grants, convites pendentes, todas as `admin_sessions`, desafios de aprovação ainda utilizáveis e credenciais de recuperação pertinentes; revalidar `active`, escopo e versão de autorização no backend a cada ação. Manter a identidade e a trilha de auditoria, em vez de apagar o histórico. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
5. **Permissões, não “super-admin”.** Modelar papéis como conjuntos versionados de permissões e limites. Exemplo mínimo:

   | Papel | Pode fazer | Não pode fazer por padrão |
   | --- | --- | --- |
   | `platform_owner` | governança de staff, política e break-glass | operar rotineiramente pagamentos/NFS-e sem etapa reforçada |
   | `finance_reader` | leitura mascarada, conciliação e relatórios | alterar destino, reembolsar ou liberar saque |
   | `finance_maker` | preparar ajuste, reembolso ou payout | aprovar/executar a própria solicitação |
   | `finance_approver` | aprovar operação preparada por outra pessoa, dentro de limite/escopo | criar a mesma operação, gerir staff ou chaves |
   | `fiscal_operator` | emitir, cancelar/substituir e consultar NFS-e somente das organizações atribuídas | payout, configuração de credenciais ou exportação irrestrita |
   | `support_case_reader` | consultar caso delimitado, com mascaramento e prazo | alterar dados fiscais/financeiros ou exportar em massa |
   | `security_auditor` | consultar auditoria e investigar | modificar dados de negócio, grants ou logs |

   Acrescentar atributos/relacionamentos à permissão: organização/caso atribuído, modo, limite monetário, janela temporal, ticket/motivo, aprovação independente e “MFA fresca”. RBAC dá legibilidade; ABAC/ReBAC evita que um papel amplo atravesse organizações ou aprove a própria ação. [OWASP Authorization — RBAC, ABAC e ReBAC](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html#prefer-attribute-and-relationship-based-access-control-over-rbac).
6. **Segregação de funções e confirmação de transação.** Mudança de chave Pix/destino, saque, estorno relevante, ajuste de saldo, configuração de roteamento, emissão/cancelamento/substituição fiscal e exportação ampla devem ter fluxo maker-checker, dados significativos mostrados antes da confirmação, desafio de passo adicional ligado à operação e validade curta/uso único. O criador não aprova a própria ação. [OWASP Transaction Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html).
7. **Resistência a escalonamento.** O backend deve ignorar qualquer papel, organização-alvo, e-mail ou aprovação afirmados pelo navegador. Para cada objeto, carregar o escopo real pelo ID no servidor, aplicar default-deny e testar tentativas de trocar ID de organização, papel, valor e aprovador. Também impedir que um gestor conceda permissão, escopo ou duração além de sua própria delegação. [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

### Gaps

- Não foi fornecido o `github_id` estável do owner nem a política desejada para uma segunda pessoa de recuperação; sem isso, o e-mail fornecido não deve ser transformado em autorização de plataforma.
- A fonte de verdade para vínculo empregatício/contratual, aprovação de staff e desligamento não aparece no repositório. É preciso defini-la antes de automatizar provisionamento.
- A separação jurídica entre SuyPay como controlador/operador dos dados de lojistas e como controlador dos dados de seus colaboradores depende de contratos e operações reais, que não foram analisados nesta nota.

## 2. Auditoria, retenção e minimização de dados financeiros/fiscais

### Takeaway

Auditoria interna precisa permitir reconstruir **quem fez o quê, sobre qual organização, por quê, com qual aprovação e qual foi o resultado**, sem se tornar uma cópia de credenciais, PAN, payloads fiscais ou PII. Separar documentos fiscais/financeiros dos eventos de auditoria, usar armazenamento append-only protegido e estabelecer retenção por classe de dado e obrigação aplicável — não um único prazo genérico.

### Cited Findings

#### Fatos confirmados no repositório

- O schema atual contém `events` de provedores com `data` e `raw` em JSON, e `payment_attempts` como trilha de tentativas de pagamento; isso não constitui uma trilha de ações administrativas de plataforma. [Schema de eventos e tentativas](../../server/db/schema.sql).
- Há uma prática de minimização em billing: a tabela de webhooks guarda apenas identificador opaco e tipo, com comentário explícito de não reter payload de pagador/cartão. [Schema de billing](../../server/db/schema.sql).
- O cofre de cartões é separado e já tem uma tabela `audit` que registra ator, ação, referência, IP, êxito e detalhe, declarando não guardar dados de cartão. [Schema do vault](../../vault/schema.sql).
- Na área de provas de disputas, o produto já admite número/link de nota fiscal como evidência; isso confirma que dados fiscais podem aparecer em fluxos operacionais, mas não demonstra uma implementação de emissão/guarda de NFS-e. [Tela de provas](../../apps/web/src/pages/app/Proofs.tsx).

#### Fontes externas

- A LGPD determina registro das operações de tratamento, prevê término do tratamento e eliminação, mas permite conservar dados para obrigação legal/regulatória, pesquisa, transferência lícita ou uso exclusivo anonimizado. [LGPD, arts. 15, 16 e 37](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm).
- A LGPD exige medidas técnicas e administrativas para proteger dados de acessos não autorizados e de destruição, perda, alteração, comunicação ou difusão ilícita/acidental. [LGPD, art. 46](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm).
- A OWASP lista como eventos relevantes: sucessos/falhas de autenticação, falhas de autorização e sessão, administração de usuários/privilégios, funções de risco, acesso a dados sensíveis, rotação de chaves e importação/exportação. Ela também recomenda registrar “quando, onde, quem e o quê”. [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).
- A OWASP orienta a não registrar diretamente IDs de sessão, tokens, senhas, chaves, dados bancários, dados de cartão e PII sensível; recomenda mascarar, sanitizar, hashear, criptografar ou pseudonimizar conforme necessário. [OWASP Logging Cheat Sheet — data to exclude](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude).
- A Resolução CGNFS-e nº 3/2023 determina que o emitente mantenha a NFS-e em arquivo digital, sob sua guarda e responsabilidade, pelo prazo estabelecido na legislação tributária. [Resolução CGNFS-e nº 3/2023, art. 6º](https://www.gov.br/nfse/pt-br/biblioteca/portarias-e-resolucoes-cgnfs-e/resolucaocgnfsen330082023.pdf).
- O Ajuste SINIEF nº 2/2025 fixa 132 meses para os XML dos DF-e que enumera, mas a lista não inclui NFS-e; portanto, esse número não deve ser aplicado automaticamente à NFS-e da SuyPay. [Ajuste SINIEF nº 2/2025](https://www.confaz.fazenda.gov.br/legislacao/ajustes/2025/AJ002_25).

### Inferences

#### Recomendações de arquitetura

1. **Criar dois repositórios lógicos distintos.**
   - `admin_audit_events`: evento estruturado, com mínimo de dados e acesso extremamente restrito.
   - `financial_fiscal_records`: documento/estado de negócio necessário à operação, contabilidade e obrigação fiscal; conteúdo cifrado, controle de acesso próprio e vínculo por IDs/hashes aos eventos.
   Não usar `console`, payload HTTP completo, tabela `events.raw` ou exportação ad hoc como auditoria administrativa. [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).
2. **Esquema mínimo de cada evento de auditoria.** Registrar `event_id`, horário UTC ocorrido/gravado, serviço/versão, ator imutável e tipo de ator, sessão pseudonimizada, método de MFA/reauth, correlação/requisição, IP/UA tratados conforme necessidade, organização/caso-alvo, ação, objeto/ID, resultado/erro, motivo/ticket, aprovador/solicitação e delta antes/depois redigido ou hash. Sanitizar entradas não confiáveis e limitar tamanho para evitar injeção de log. [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).
3. **Cobertura obrigatória de eventos.**
   - identidade: login, falha, MFA/WebAuthn, reauth, recuperação, criação/rotação/revogação de sessão, bloqueio e anomalia;
   - acesso: bootstrap, convite, aceite, concessão/mudança/revogação de papel/escopo, break-glass, aprovação/rejeição e falha de autorização;
   - financeiro: mudança de destino/Pix, conta de provedor, rota, chave/segredo, API/OAuth/webhook, payout, reembolso, ajuste, conciliação, suspensão/desbloqueio e exportação;
   - fiscal: configuração/certificado (somente referência de chave, nunca segredo), rascunho, emissão, transmissão, retorno, erro, reenvio, cancelamento, substituição, consulta/download/exportação e mudança de retenção;
   - proteção: acesso/consulta/exportação dos próprios logs, legal hold, alteração de política, falha de integridade e administração da infraestrutura de logs.
   Para ação de dinheiro ou NFS-e, incluir valores/moeda, identificador mascarado do destino/documento, organização, versão do estado, motivo e aprovação; a confirmação deve ser ligada à transação imutável, não a campos reenviados pelo cliente. [OWASP Transaction Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html).
4. **Integridade, disponibilidade e acesso.** Fazer a aplicação somente acrescentar eventos por uma identidade de escrita dedicada; negar `UPDATE`/`DELETE` à conta de aplicação; enviar cópia rapidamente a armazenamento imutável/WORM ou com cadeia de hashes/assinaturas e chaves versionadas; alertar se ingestão parar ou houver quebra de sequência. Leitura, busca e exportação dos logs exigem permissão própria, são auditadas e, para extratos sensíveis, exigem motivo/aprovação. A OWASP recomenda detecção de adulteração, mídia somente leitura, acesso restrito e auditoria de acesso ao próprio log. [OWASP Logging — protection](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#protection).
5. **Minimização prática.** Não colocar em `admin_audit_events` PAN, CVC, token de cartão, segredo de webhook/API, cookie, código MFA, certificado/chave privada, payload bruto, CPF/CNPJ/e-mail/endereço completos, conta/Pix completos ou XML inteiro. Usar IDs internos, últimos dígitos/mascaramento, HMAC para correlação e hash do documento. O documento fiscal necessário permanece no cofre fiscal cifrado e o evento só aponta para sua versão/hash. Isso segue os princípios de necessidade e segurança da LGPD e a exclusão de dados recomendada pela OWASP. [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm); [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude).
6. **Retenção por classe, com tabela aprovada por jurídico/tributário.**

   | Classe | Regra de retenção recomendada | Descarte/acesso |
   | --- | --- | --- |
   | XML/representação, eventos e estados de NFS-e | período da legislação tributária e município/arranjo aplicável; legal hold suspende descarte | arquivo digital cifrado, imutável, recuperável e com acesso fiscal mínimo |
   | liquidação, conciliação, payout, reembolso e prova financeira | obrigação fiscal/contábil, contrato, defesa de direitos e hold aplicáveis | acesso financeiro mínimo; expurgo/anonimização documentados quando a base cessar |
   | auditoria de privilégio e segurança | prazo aprovado por segurança/jurídico, risco de fraude e investigação; não “para sempre” por conveniência | pseudonimização, acesso de auditoria, hold e expurgo verificáveis |
   | logs operacionais/telemetria | menor período útil para operação e resposta a incidente | não misturar com arquivo fiscal; rotação curta e descarte seguro |

   A política deve indicar finalidade, base legal, dono, prazo, gatilho de contagem, backup, exportações, legal hold e processo de expurgo. A LGPD não autoriza retenção indefinida sem finalidade; a obrigação fiscal não autoriza replicar todos os dados pessoais em cada log. [LGPD, arts. 6º, 15, 16 e 37](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm).
7. **Não conceder ao painel interno acesso ao cofre de cartões.** Staff financeiro/fiscal deve receber, quando necessário, apenas token/referência e metadados mascarados. Chaves mestras, PAN/CVC e trilhas do vault ficam fora do novo serviço e de seus papéis, coerente com a separação já documentada no cofre. [Schema do vault](../../vault/schema.sql).

### Gaps

- O município, regime, emissor e papel jurídico exatos da SuyPay em cada NFS-e não foram informados; esses fatos definem guarda, cancelamento/substituição, representação do XML e eventual obrigação acessória.
- Não há evidência suficiente para fixar um único número de anos para todos os documentos e logs. Em especial, o prazo de 132 meses do Ajuste SINIEF citado não é, por si só, prazo de NFS-e.
- Não foram avaliados contratos com lojistas, fornecedor de emissão fiscal, política contábil, requisitos de MED/chargeback ou orientações do encarregado/DPO; eles devem compor a matriz final de retenção e acesso.

## 3. Host/app separado, sessões e risco do cookie GitHub compartilhado

### Takeaway

Um host visual separado não isola um painel se ele aceitar a mesma sessão de domínio raiz. O painel deve usar uma sessão host-only, com audiência `platform-admin`, emitida apenas pelo fluxo web administrativo; suas rotas devem rejeitar cookies/sessões normais de lojista, API keys e OAuth de terceiros, e verificar no servidor a condição atual de staff em toda requisição.

### Cited Findings

#### Fatos confirmados no repositório

- A sessão normal é um token aleatório cujo hash aponta para o usuário em Redis por 30 dias; o cookie `suypay_session` é `HttpOnly`, `Secure` em produção, `SameSite=Lax` e recebe `domain: env.COOKIE_DOMAIN`. [Sessão e TTL](../../server/auth.ts) e [emissão do cookie](../../server/routes/auth.ts).
- Em produção com subdomínios, `COOKIE_DOMAIN` é o domínio raiz; a própria documentação de código diz que a sessão é compartilhada entre `www`, `dash` e `api`. [Configuração de hosts/cookie](../../server/env.ts).
- A política `isOwnOrigin` aceita o host raiz e qualquer subdomínio do domínio raiz. Para `/v1/*`, a API reflete essa origem, habilita `credentials: true`, e o frontend chama a API com `credentials: 'include'`. [CORS da API](../../server/app.ts) e [cliente web](../../apps/web/src/lib/api.ts).
- O mesmo fluxo de sessão normal também é emitido após o handoff do app nativo; portanto, a atual sessão não tem uma audiência que signifique “somente navegador administrativo”. [Troca do app por sessão](../../server/routes/auth.ts).
- O projeto já possui um precedente mais isolado no host OAuth: sessão de uma hora, host-only, transferida por código de uso único; o comentário explicita que o cookie do dashboard não sai do host. [Sessão do host OAuth](../../server/routes/oauth.ts).

#### Fontes externas

- A OWASP recomenda escopo estreito de `Domain`/`Path`, diz que `Domain` amplo permite ataques entre subdomínios e recomenda o prefixo `__Host-` para cookies de sessão; ele exige `Secure`, `Path=/` e ausência de `Domain`. [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#cookie-name-prefixes).
- A OWASP alerta que `SameSite` é defesa em profundidade, não substitui CSRF token, e que `same-site` deve ser tratado conservadoramente quando subdomínios irmãos não são todos confiáveis. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#samesite-attribute) e [OWASP CSRF — Fetch Metadata](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html#how-to-treat-fetch-metadata-headers-on-the-server-side).
- A OWASP recomenda para APIs com cookies permitir credenciais somente para poucas origens controladas explicitamente; alerta que regex para todos os subdomínios permite bypass se um subdomínio for tomado. [OWASP CSRF — custom headers and CORS](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html#custom-headers-and-cors).

### Inferences

#### Recomendações de arquitetura

1. **Fronteira de implantação.** Criar um app web browser-only em `https://admin.suypay.com`, em projeto/deployment e política de acesso próprios, com Backend-for-Frontend no mesmo host (`/api/admin/*`). O BFF usa identidade de serviço de privilégio mínimo para falar com serviços internos; o navegador nunca recebe credencial de serviço, API key de lojista ou segredo fiscal. Manter o fluxo fora de app Capacitor/desktop e sem deep link nativo, mas reconhecer que “detectar user-agent de browser” não é controle de segurança — clientes podem imitar user-agent. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
2. **Cookie e sessão próprios.** Após login no fluxo administrativo, emitir `__Host-suypay_admin` com `Secure; HttpOnly; SameSite=Strict; Path=/` e **sem** `Domain`; armazenar somente seu verificador/hash no servidor. A sessão deve conter/consultar: `aud=platform-admin`, staff principal, emissão, expiração absoluta/ociosa, última atividade, MFA/reauth, versão de autorização e estado de revogação. Rotacionar no login, troca de privilégio e reauth; encurtar sessões administrativas em relação aos 30 dias atuais e invalidar todas ao revogar staff ou credencial. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
3. **Login separado, não e-mail compartilhado.** Usar cliente/callback OAuth/OIDC dedicado ao host admin, com `state`/PKCE e retorno HTTPS estritamente registrado. Caso seja necessário ponte com a identidade existente, seguir o padrão já usado no host OAuth: código único, expiração curta, estado ligado ao navegador e então nova sessão host-only — nunca reaproveitar `suypay_session` como sessão admin. A sessão só nasce depois das verificações de bootstrap/staff/MFA. [Padrão OAuth existente](../../server/routes/oauth.ts) e [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
4. **Autorização de backend explícita.** Todo endpoint `/api/admin/*` deve:
   1. aceitar somente `admin_session` com `aud=platform-admin`;
   2. carregar principal ativo e grant/escopo vigente no banco;
   3. resolver o objeto e sua organização no servidor, em vez de confiar em `Sarah-Org`, query ou corpo;
   4. checar permissão/atributos, reauth e aprovação antes de executar;
   5. gravar o evento de auditoria antes/de forma transacional com a mudança;
   6. rejeitar expressamente `suypay_session`, tokens OAuth de apps e API keys de lojista nessas rotas.
   CORS, esconder botões e o host de origem não são autorização; um cliente não-browser pode chamar a API diretamente. [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
5. **CSRF e origem.** O BFF same-origin elimina a necessidade de CORS credenciado para a UI. Em toda mutação, validar token CSRF sincronizado ligado à sessão ou mecanismo equivalente, `Origin` exato `https://admin.suypay.com`, `Sec-Fetch-Site` e método; tratar `same-site` como não confiável para escrita. Não permitir origens por sufixo/wildcard. [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
6. **Riscos concretos do cookie compartilhado atual.**
   - Um futuro `admin.` que aceite `suypay_session` herdará uma credencial enviada a todos os subdomínios do domínio raiz, anulando grande parte do isolamento de host.
   - Um XSS, takeover ou app mal configurado em subdomínio irmão pode fazer chamadas credenciadas para `api.`; como a política atual considera qualquer subdomínio “own origin”, o navegador poderá expor a resposta ao atacante dessa origem. Isto é especialmente grave se essa sessão passar a decidir acesso de plataforma.
   - Um subdomínio irmão pode tentar “cookie tossing”/fixação ou degradação por cookie de mesmo nome no domínio pai; `HttpOnly` impede leitura por JavaScript, não transforma um cookie de `Domain` amplo em host-only.
   - `SameSite=Lax` não isola irmãos do mesmo site, portanto não deve ser a única proteção para uma operação financeira/fiscal.
   Esses riscos justificam cookie novo com prefixo `__Host-`, CORS exato e audiência administrativa própria. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#domain-and-path-attributes); [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
7. **Hardening do host.** Entregar somente HTTPS com HSTS, `Cache-Control: no-store` nas telas/respostas administrativas, CSP sem scripts de terceiros e `frame-ancestors 'none'`; limitar upload/download, usar URLs assinadas curtas para documentos fiscais e auditar visualização/exportação. Separar DNS/CI/conta de deploy e credenciais de runtime do app público reduz o alcance de um comprometimento, mas não substitui as verificações de autorização. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
8. **Testes de aceitação de segurança.** Cobrir regressão para: sessão comum em rota admin (403); API key/OAuth em rota admin (403); usuário staff revogado com sessão antiga (401/403); troca de organização/objeto na URL; aceitação de convite por identidade/e-mail errado; autoaprovação; reuso de desafio de transação; origem de subdomínio irmão; CSRF sem token/origem; log contendo segredo/CPF/PAN; e quebra/remoção de evento de auditoria. [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html); [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html); [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

### Gaps

- Não foi fornecida a topologia final de DNS, CDN, WAF, IdP nem o nível de confiança de cada subdomínio. Ela precisa ser inventariada antes de habilitar `admin.suypay.com`.
- Não foi confirmado se o painel precisará de acesso por equipes terceirizadas, suporte emergencial ou dispositivos gerenciados; isso define se haverá VPN, device posture, mTLS ou somente WebAuthn como camada adicional.
- A nota não substitui revisão de arquitetura, ameaça, pentest e validação jurídica/tributária antes de operações financeiras ou emissão fiscal em produção.
