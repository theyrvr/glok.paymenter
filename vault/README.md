# Sarah Vault

O cofre de cartões da Sarah. Ele guarda o cartão uma vez e deixa a Sarah cobrá-lo em qualquer conta conectada: Asaas, Pagar.me, PagBank, Mercado Pago e Appmax. Também é ele que permite a assinatura por cartão. O desenho segue o [card vault do Hyperswitch](https://github.com/juspay/hyperswitch-card-vault).

## Por que um serviço separado

O cofre é o **ambiente de dados do titular do cartão** (CDE, no PCI DSS). Para esse ambiente ficar pequeno, o cofre tem:

- **Processo e usuário próprios**, a partir de `vault/`, em listener loopback exposto só pelo Tunnel. Coloque nele só quem precisa mexer no cofre.
- **Banco próprio** (`VAULT_DATABASE_URL`). Nunca use o banco da API.
- **Chaves próprias.** Nenhuma variável da API serve aqui, e as do cofre também não servem na API.
- **Nenhum import de `server/`.** Uma mudança na API não altera o código do cofre.

A API da Sarah e o site do lojista **nunca veem o número do cartão**. Eles ficam no SAQ A. O número entra pelo iframe do cofre e sai só pelo proxy do cofre, direto para a API da conta.

```
navegador ── iframe vault.sarah.rest ──► POST /v1/tokens ──► tok_...        (número e CVV entram aqui)
API Sarah ── assinado (Ed25519) ──────► POST /v1/proxy  ──► API da conta   (número sai só aqui)
```

## Chaves

```
custódia 1 XOR custódia 2  ─► abre a chave mestra (VAULT_MASTER_KEY_ENC)
chave mestra ─► embrulha a chave de dados (DEK) de cada lojista
             ─► embrulha a chave das impressões digitais (tabela keyring)
DEK do lojista ─► AES-256-GCM no cartão e no CVV, com AAD presa ao cartão e ao lojista
```

- **Custódia separada.** As duas metades de custódia ficam com duas pessoas diferentes. Nenhuma metade sozinha abre nada.
- **Chaves só em memória.** A chave mestra e as DEKs existem apenas na memória do processo. O banco guarda só as DEKs embrulhadas.
- **Impressão digital com chave.** A impressão digital é um HMAC do número. Sem a chave, não dá para descobrir o número testando todos os possíveis. A chave fica embrulhada na tabela `keyring` (na primeira vez, é a mesma que o cofre sempre derivou da chave mestra), então o mesmo cartão continua com a mesma impressão depois de uma troca de chave mestra.
- **Assinatura nos dois sentidos.** A API assina cada pedido (`timestamp.MÉTODO.caminho.sha256(corpo)`). O cofre aceita cada assinatura uma vez só, dentro de uma janela de 5 minutos. O cofre também assina cada resposta, e a API recusa resposta sem assinatura válida.

Gere tudo com:

```
npm run keys -w vault
```

O comando imprime as variáveis do cofre e da API e não grava nada em disco. Rode uma vez para o cofre de teste e outra para o real.

## Troca de chaves

O cartão nunca é recifrado: só as chaves que o protegem são embrulhadas de novo.

**Alguém saiu da custódia** (mesma chave mestra, metades novas):

```
npm run rotate -w vault -- custodians
```

Troque `VAULT_MASTER_KEY_ENC`, `VAULT_CUSTODIAN_KEY_1` e `VAULT_CUSTODIAN_KEY_2` de uma vez e entregue cada metade a uma pessoa.

**Chave mestra nova** (suspeita de vazamento, ou a troca anual):

```
npm run rotate -w vault -- master
```

1. Ponha o valor antigo em `VAULT_PREVIOUS_MASTER_KEY_ENC` e o novo em `VAULT_MASTER_KEY_ENC`. Faça o deploy.
2. Rode `npm run rewrap -w vault`. Ele embrulha de novo cada DEK e a chave das impressões. O que não for embrulhado pelo comando é embrulhado sozinho no primeiro uso.
3. Quando o comando disser que não sobrou nada, apague `VAULT_PREVIOUS_MASTER_KEY_ENC` e faça o deploy.

Os dois comandos leem as variáveis atuais do ambiente e só imprimem; não gravam nada em disco.

## Sites que podem mostrar os campos

Cada lojista pode dizer quais sites mostram os seus campos (`PATCH /v1/cards/config` na API, ou **Chaves e MCP → Campos de cartão** no painel). A API manda a lista ao cofre, sempre com a página de pagamento da Sarah. Com lista, o cofre:

- responde o quadro com `frame-ancestors` só desses sites e recusa (403) um quadro pedido para outra origem;
- recusa token cuja origem não está na lista.

Sem lista, qualquer site pode mostrar os campos. O cofre de teste aceita também `http://localhost` e subdomínios dele.

## Variáveis

| Serviço | Variável | |
|---|---|---|
| cofre | `VAULT_DATABASE_URL` | banco só do cofre |
| cofre | `VAULT_SCHEMA` | `vault` (padrão) no real, `vault_test` no de teste: os dois cabem no mesmo servidor sem dividir tabela |
| cofre | `VAULT_MASTER_KEY_ENC` | chave mestra cifrada |
| cofre | `VAULT_CUSTODIAN_KEY_1`, `VAULT_CUSTODIAN_KEY_2` | uma pessoa para cada |
| cofre | `VAULT_APP_PUBLIC_KEY` | confere a assinatura da API |
| cofre | `VAULT_SIGNING_PRIVATE_KEY` | assina as respostas |
| cofre | `VAULT_MODE` | `test` ou `live` |
| cofre | `VAULT_PUBLIC_ORIGIN` | origem HTTPS exata do cofre (`https://vault.sarah.rest` ou `https://vault-test.sarah.rest`) para validar o `Origin` depois da terminação TLS |
| cofre | `CRON_SECRET` | `/cron/purge` |
| cofre | `VAULT_PROXY_HOSTS` | opcional: hosts extras para o proxy |
| cofre | `VAULT_PREVIOUS_MASTER_KEY_ENC` | só durante a troca da chave mestra |
| API | `VAULT_URL`, `VAULT_APP_PRIVATE_KEY`, `VAULT_SIGNING_PUBLIC_KEY` | cofre real |
| API | os mesmos com `_TEST` | cofre de teste |

Guarde todas fora do Git, em arquivos de ambiente separados e legíveis apenas pelos usuários de serviço correspondentes.

### Arquivos prontos

| Arquivo | Para quê |
|---|---|
| `vault/.env` | desenvolvimento local do cofre de **teste** |
| `/etc/suypay/vault.env` | cofre **real**, usado apenas pelo serviço `suypay-vault` |
| `/etc/suypay/vault-test.env` | cofre de **teste**, usado apenas pelo serviço `suypay-vault-test` |
| `/etc/suypay/api.env` | variáveis `VAULT_*` da API, sem as chaves privadas do cofre |

Os três ficam fora do git (`.env.*`). Para trocar todas as chaves, gere de novo com `npm run keys -w vault`.

Depois de configurar, rode a migração:

```
npm run db:migrate -w vault
```

## CVV

Pelo PCI DSS 3.3.1, o CVV não pode existir depois da autorização. No cofre ele é apagado em três situações:

1. Logo que a primeira cobrança é aprovada: a API chama `DELETE /v1/cards/:id/cvc`.
2. Uma hora depois de digitado, mesmo que nenhuma cobrança tenha sido feita. O cofre não lê CVV vencido.
3. Em até 1 minuto depois de vencer, enquanto o cofre recebe pedidos: cada instância zera os vencidos uma vez por minuto.
4. Pelos timers do cofre: a cada minuto para CVVs vencidos e uma vez por dia para nonces, contadores e a trilha com mais de 400 dias.

## O que o código cobre e o que é com vocês

O código cobre:
- criptografia em repouso, chaves separadas e custódia dupla;
- CVV com prazo;
- número mascarado (só BIN de 6 dígitos e os 4 finais) e PAN apagado das respostas;
- trilha de auditoria por 400 dias;
- proxy só para hosts da lista, sem seguir redirecionamentos;
- limite de requisições na rota pública e de tamanho em todas (4 KB no token, 512 KB nas assinadas);
- trilha também das recusas de cartão (só o motivo, nunca o que foi digitado), para ver teste de cartão;
- lojista desativado: o cartão dele não é lido nem cobrado, e a DEK sai da memória em até 10 minutos;
- troca de chave mestra e de custódia sem recifrar cartões;
- CSP com nonce no iframe e cabeçalhos de segurança.

**Fica com vocês** (o PCI exige, e não dá para resolver só com código):

- **Questionário e atestado.** Preencher o SAQ D de prestador de serviço e assinar o AOC. Abaixo de 300 mil transações por ano por bandeira, a autoavaliação basta. Acima disso, é preciso auditoria de um QSA.
- **Infraestrutura.** Documentar fornecedores e matriz de responsabilidade de hospedagem, Tunnel e banco. A execução provisória do cofre na VPS compartilhada não prova isolamento PCI.
- **Testes.** Varredura ASV trimestral em `vault.sarah.rest` e pentest anual, além de pentest a cada mudança grande.
- **Políticas.** Acesso mínimo aos usuários e arquivos de ambiente do cofre, MFA obrigatório nos provedores e no banco, revisão de acesso a cada semestre e plano de resposta a incidente.
- **Troca de chaves.** Trocar as chaves quando alguém da custódia sair ou houver suspeita de vazamento.
- **Contas conectadas.** Algumas pedem o AOC antes de aceitar número de cartão pela API.
