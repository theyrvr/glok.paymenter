# Conectar contas

Em **Contas conectadas → Conectar conta**, escolha onde você recebe, dê um nome à conta e cole as chaves de acesso. A SuyPay testa a conexão na hora e guarda as chaves com criptografia. Elas nunca voltam para a tela. Se as mesmas chaves já estiverem conectadas a outra conta do mesmo provedor e ambiente na sua organização, a SuyPay impede o cadastro. A comparação usa uma assinatura criptográfica das chaves de autenticação; chaves diferentes da mesma conta no provedor ainda podem passar.

As contas que recebem avisos por webhook têm um **endereço de avisos**. Efí Pix e Inter em produção exigem um receptor mTLS fora da Vercel; quando ele está configurado, a SuyPay cadastra e confere os avisos no banco. Sem o receptor, essas contas ficam sinalizadas em modo de consulta, com confirmação menos imediata.

Em contas cujo provedor oferece Pix Automático, informe se **a sua conta** tem o recurso liberado. Se não souber, deixe **Ainda não sei**: a SuyPay tenta usar a conta depois das confirmadas e atualiza a situação quando receber uma resposta clara. Contas marcadas como **Não liberado** não recebem novos Pix Automáticos. A situação não afeta Pix comum, boleto ou cartão.

Em **Taxas**, cada conta pode ter percentual, parte fixa, mínimo e máximo. Para Pix, você também pode guardar uma tarifa de QR com vencimento e uma franquia mensal de recebimentos gratuitos. A franquia acompanha os Pix pagos pela SuyPay, no mês de São Paulo, e serve para estimar o roteamento e o líquido da venda; ajuste seu contrato quando o provedor cobrar de outra forma. Pix Automático não consome essa franquia de QR. Recebimentos feitos diretamente no banco não aparecem nesse contador.

## Mercado Pago

1. No Mercado Pago, vá em **Suas integrações → Credenciais**.
2. Copie o **Access Token**. Para o modo de teste, use o que começa com `TEST-`.
3. Cole na SuyPay.

Os avisos são configurados sozinhos, então não precisa fazer mais nada.

## Asaas

1. No Asaas, vá em **Integrações → Chave de API** e gere uma chave.
2. Cole na SuyPay.
3. Em **Integrações → Webhooks**, crie um webhook com o **endereço de avisos** da conta (fica no menu ⋯ dela) e marque os eventos de cobrança e de Pix Automático. Configure um token no webhook e informe o mesmo token na conexão SuyPay para que mudanças de elegibilidade do Pix Automático sejam aceitas.

> **Dica:** o Asaas sempre pede o CPF ou CNPJ do cliente.

O Asaas aceita Pix com vencimento pela cobrança Pix com `dueDate`. O QR dinâmico continua válido por até 12 meses depois do vencimento, conforme a [documentação do Asaas](https://docs.asaas.com/docs/cobrancas-via-pix).

## Efí Bank

1. Na Efí, vá em **API → Aplicações** e copie o **Client ID** e o **Client Secret**.
2. Para receber Pix, adicione também a sua **chave Pix** e o **certificado** (.p12, em API → Meus certificados).
3. Na aplicação, habilite `cob.write` e `cob.read`; para Pix com vencimento, `cobv.write` e `cobv.read`; e `webhook.write` e `webhook.read` para os avisos Pix. Para MED, habilite `gn.infractions.read` e `gn.infractions.write`.

Com o receptor mTLS da instalação ativo, a SuyPay cadastra o webhook da chave Pix automaticamente. Os callbacks de COB e COBV passam pelo mesmo endereço mTLS e a SuyPay consulta a cobrança na API Efí antes de mudar o status. Boleto e cartão usam os avisos próprios da API Cobranças.

Para Pix com vencimento, habilite `cobv.write` e `cobv.read` na aplicação. A cobrança deixa de aceitar pagamento no vencimento, sem dias adicionais.

## Stripe

1. No Stripe, vá em **Desenvolvedores → Chaves de API** e copie a **chave secreta**.
2. Em **Desenvolvedores → Webhooks**, adicione o endereço de avisos com os eventos `payment_intent.*`, `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded` e `charge.dispute.*`.

Pix e boleto pelo Stripe exigem uma conta Stripe no Brasil.

## Pagar.me

1. Na Pagar.me, vá em **Desenvolvimento → Chaves** e copie a **chave secreta**. Para o modo de teste, use a que começa com `sk_test_`.
2. Para ver o saldo, sacar, criar [subcontas](/subaccounts) e dividir pagamentos, copie também o **ID do recebedor principal** (em **Configurações → Recebedores**, começa com `re_`, `rp_` ou `pp_`).
3. Em **Configurações → Webhooks**, crie um webhook com o **endereço de avisos** da conta e marque `charge.paid`, `charge.pending`, `charge.payment_failed`, `charge.refunded`, `charge.partial_canceled`, `order.canceled` e `recipient.updated`.

A Pagar.me pede CPF ou CNPJ e e-mail do cliente; Pix também pede celular, e boleto, endereço. No cartão, use o [cartão salvo](/cards) ou o token do formulário de cartão da Pagar.me no seu site (`token_…`, gerado com a chave pública). Split e recebedores só funcionam em contas com a adquirência Pagar.me (PSP).

## Appmax

1. Na Appmax, vá no menu **API → Credenciais → Gerar credenciais**, escolha a loja e copie o **Client ID** e o **Client Secret**. O secret aparece uma vez só.
2. Cole na SuyPay.
3. Na aba **Webhooks** da mesma tela, escolha a loja, cole o endereço de avisos e marque os eventos de **Pedidos** e **Pagamentos**.

> **Dica:** a Appmax sempre pede e-mail e celular do cliente, e CPF ou CNPJ para boleto e cartão. Se faltar algum, a SuyPay pula a Appmax e usa a próxima conta.

## Woovi

1. Na Woovi, vá em **API/Plugins → Nova API** e copie o **AppID**. Para o modo de teste, crie a chave em `app.woovi-sandbox.com`.
2. Cole na SuyPay.
3. Em **API/Plugins → Novo webhook**, cadastre o endereço de avisos para os eventos de cobrança, de Pix Automático e de disputa.

A Woovi recebe só Pix, mas faz [Pix Automático](/pix-automatico) e avisa os [MED](/disputes).

Também aceita Pix com vencimento. Para essa modalidade, informe CPF ou CNPJ e o endereço completo do cliente; a integração não exige esses dados para Pix imediato. O QR permanece pagável até a data de vencimento, sem dias adicionais.

## Inter

1. No Inter Empresas, crie uma integração com permissões de cobrança Pix, Pix com vencimento (`cobv.read` e `cobv.write`) e webhook (`webhook.read` e `webhook.write`). Baixe o certificado e a chave privada PEM do ambiente que selecionar na SuyPay.
2. Informe **Client ID**, **Client Secret** e a chave Pix recebedora. Envie os arquivos `.crt` e `.key` nos campos da SuyPay ou cole o conteúdo PEM. Se a integração estiver ligada a mais de uma conta corrente, informe também o número da conta.
3. Ao conectar, a SuyPay testa o acesso à API do Inter e, quando o receptor mTLS da instalação está ativo, cadastra e confere o webhook da chave Pix.

O `.crt` e o `.key` da integração autenticam a SuyPay **ao chamar a API do Inter**. Como a Vercel termina o TLS antes da função, o certificado mTLS que o Inter envia não chega ao código da API. O receptor externo valida esse certificado e encaminha o corpo assinado para a SuyPay. Sem esse receptor, a página e a consulta autenticada ainda atualizam cobranças pendentes, e a conciliação roda diariamente; a confirmação pode demorar. As credenciais ficam criptografadas e o token de acesso é reutilizado até perto de expirar.

Se o app do pagador disser que a chave Pix não existe, confira no Inter se a **chave recebedora está ativa na mesma conta** da integração. A SuyPay envia essa chave ao Inter ao criar a cobrança; o QR Code é devolvido pelo banco. Depois de corrigir a chave, crie uma nova cobrança: o código anterior continua apontando para a chave antiga. O certificado da API e o recebimento mTLS dos avisos são configurações separadas e não alteram a chave Pix do QR Code.

No modo de teste, **Simular pagamento** paga a cobrança pelo sandbox do Inter. A integração cria Pix imediato e Pix com vencimento quando a aplicação tem os escopos COBV. O Inter publica Pix Automático, mas esta integração ainda não oferece a jornada de recorrência; mantenha assinaturas em uma conta que já suporte o fluxo completo.

Em **Taxas**, a SuyPay inicia com a tarifa pública do QR Pix imediato (0,9%, mínimo de R$ 0,10 e máximo de R$ 1,50) e permite guardar também uma tarifa própria para o QR com vencimento. Selecione o plano da sua conta para aplicar a franquia mensal de 30, 60 ou 100 recebimentos gratuitos. Confirme as condições do seu contrato antes de salvar. A franquia é estimada com os pagamentos confirmados que a SuyPay conhece; cobranças recebidas fora da SuyPay também podem consumi-la. O Pix com vencimento deixa de ser pagável no vencimento. Consultas e devoluções não usam a tarifa configurada para QR.

## PagBank

1. No PagBank, abra **Minha conta → Integrações → Gerar token** e copie o token. Para o modo de teste, crie uma conta em `portaldev.pagbank.com.br` e gere o token do sandbox.
2. Cole na SuyPay, no modo certo.

O PagBank recebe o endereço de avisos em cada pedido, então não há nada para cadastrar no painel dele. Cada aviso é conferido lendo o pedido de volta na API. Recebe Pix, boleto (pede endereço) e o [cartão salvo](/cards): a primeira cobrança vai com o CVV e o PagBank guarda o cartão para as próximas, inclusive em [assinaturas](/card-subscriptions). MED e chargeback são tratados no painel do PagBank.

## AbacatePay

1. Na AbacatePay, crie uma chave em **Integrações › Chaves de API** com as permissões `TRANSPARENT:CREATE` e `TRANSPARENT:READ`. A chave do modo dev vai no ambiente de teste; a de produção, no real.
2. Cole na SuyPay, no modo certo.
3. Em **Webhooks**, crie um webhook versão 2 com o endereço de avisos e os eventos `transparent.completed`, `transparent.refunded`, `transparent.disputed` e `transparent.lost`. Escolha um secret e cole também na SuyPay (**Editar › Chaves**).

A AbacatePay recebe Pix a partir de R$ 1. No teste, o botão **Simular pagamento** confirma pela API dela. A devolução é sempre do valor inteiro.

## O que cada conta faz

| Conta | Pix | Boleto | Cartão | Cartão salvo | Pix Automático | Contestações | Parcelas | Saques pela API | Subcontas e split | Página própria |
|---|---|---|---|---|---|---|---|---|---|---|
| Mercado Pago | sim | sim | sim | sim | | aviso | até 12x | | | sim |
| Asaas | sim | sim | sim | sim | sim | aviso | até 21x | chave Pix | sim | sim |
| Efí | sim | sim | sim | | | MED: aviso (consulta diária) e resposta | até 12x | | | sim |
| Stripe | sim | sim | sim | | | aviso e resposta | até 12x | conta bancária cadastrada | | sim |
| Pagar.me | sim | sim | sim | sim | | chargeback perdido | até 12x | conta bancária cadastrada | sim | |
| Appmax | sim | sim | sim | sim | | aviso | até 12x | | | |
| Woovi | sim | | | | sim | aviso e resposta | | | sim (Pix) | sim |
| Inter | sim | | | | | no app do Inter | | | | |
| PagBank | sim | sim | cartão salvo | sim | | no painel do PagBank | até 12x | | | |
| AbacatePay | sim | | | | | no painel da AbacatePay | | | | |

[Cartão salvo](/cards): o cliente digita o cartão uma vez nos campos da SuyPay e qualquer conta marcada aqui cobra, inclusive em [assinaturas](/card-subscriptions).

## Contas que pedem mais dados

Algumas contas não aceitam a venda sem certos dados do cliente. A SuyPay sabe disso: se faltar um dado que uma conta exige, ela é **pulada** (aparece como "Pulada" no histórico da cobrança) e a venda vai pela próxima.

| Conta | Pede sempre |
|---|---|
| Mercado Pago | e-mail; boleto também pede CPF/CNPJ e endereço |
| Asaas | CPF ou CNPJ |
| Efí | CPF ou CNPJ em boleto e cartão; no cartão, e-mail e celular |
| Woovi | no Pix com vencimento, CPF/CNPJ e endereço completo |
| Stripe | no boleto, CPF/CNPJ, e-mail e endereço |
| Pagar.me | CPF ou CNPJ e e-mail; Pix também pede celular, e boleto, endereço |
| Appmax | e-mail e celular; CPF ou CNPJ em boleto e cartão |
| PagBank | CPF ou CNPJ e e-mail; cartão também pede celular, e boleto, endereço |

## Taxas

Ao conectar, confira as taxas que você paga em cada conta. A SuyPay usa esses valores para escolher a mais barata, e a [conferência](/reconciliation) diária ajusta tudo com o valor real cobrado. O formulário mostra primeiro as chaves de acesso e a opção de buscar taxas. Abra **Ver ou preencher taxas manualmente** quando precisar editar os valores.

Para cada forma de pagamento, informe o percentual e o valor fixo. Se o contrato cobrar pelo menos um valor ou limitar a taxa a um teto, marque **Usar taxa mínima** e/ou **Usar taxa máxima** e informe os valores. Desmarque para remover um limite. Eles são opcionais e valem para qualquer conta conectada. A SuyPay estima a taxa como percentual mais valor fixo, respeitando os limites que você informou.

No cartão, a taxa principal vale para **1x**. Abra **Taxas por parcela** para adicionar uma taxa própria para cada quantidade aceita pela conta. Parcelas sem taxa própria usam a taxa de 1x; o mínimo e o máximo do cartão continuam valendo. A SuyPay usa a quantidade de parcelas da cobrança tanto para estimar a taxa quanto para escolher a conta. A lista vai só até o limite que cada provedor declara; contas sem cartão não mostram essa opção.

No Asaas, depois de informar a chave de API, toque em **Buscar taxas da conta**. O botão indica **Configure primeiro** enquanto faltarem chaves. A SuyPay usa a [consulta autenticada do Asaas](https://docs.asaas.com/reference/recuperar-taxas-da-conta) para preencher Pix, boleto, cartão à vista e as faixas de parcelamento que a API devolver. Confira antes de conectar ou salvar: franquias mensais gratuitas de Pix não entram na estimativa, e parcelas sem faixa devolvida pela API continuam usando a taxa de 1x. Se a API devolver um desconto com prazo, a tela avisa para buscar as taxas novamente depois do vencimento. O botão também aparece nos outros provedores, mas indica quando a consulta da **taxa contratual da loja** não está disponível; nesses casos, preencha as taxas conforme seu contrato. As rotas de [parcelas da Appmax](https://docs.appmax.com.br/guides/calculo-parcelas) e da [Efí](https://dev.efipay.com.br/docs/api-cobrancas/cartao/) calculam valores e juros do parcelamento, que podem ser cobrados do cliente; esses valores não devem ser confundidos com a taxa cobrada da loja. Uma transação isolada também não representa necessariamente as taxas da conta.

## Valor mínimo de cobrança

Você não escolhe a conta ao criar uma cobrança, então a SuyPay precisa saber antes quanto cada conta aceita. Para cada forma de pagamento, o valor mínimo de uma conta é o maior entre:

- **O mínimo do provedor**, conforme a documentação dele. A SuyPay já conhece estes:

| Provedor | Pix | Cartão | Boleto |
|---|---|---|---|
| Asaas | R$ 5,00 | R$ 5,00 (R$ 5,00 por parcela) | R$ 5,00 |
| Efí Bank | sem mínimo | R$ 5,00 | R$ 5,00 |
| Stripe | R$ 0,50 | R$ 0,50 | R$ 5,00 |
| PagBank | sem mínimo publicado | R$ 1,00 (R$ 5,00 por parcela) | R$ 0,20 |
| AbacatePay | R$ 1,00 | — | — |

- **O mínimo do seu contrato**, quando for outro. Em **Taxas**, marque **Minha conta tem outro valor mínimo de cobrança** e informe o valor; ele substitui o do provedor.
- **O ponto em que a taxa deixa de consumir a venda inteira.** Com taxa fixa de R$ 3,49, por exemplo, a conta só recebe a partir de R$ 3,50. Com 0,8% e taxa mínima de R$ 0,50, a partir de R$ 0,51. Como esse ponto sai das taxas da conta, ele muda na hora em que você busca ou edita as taxas.

Cada conta mostra **a partir de R$ …** ao lado das taxas, e o formulário de taxas mostra o novo mínimo enquanto você digita. No topo de **Contas conectadas**, **Valores que você consegue cobrar** mostra, por forma de pagamento, o menor valor que alguma conta aceita e a partir de quanto existe uma segunda conta para o failover.

No roteamento, uma conta com mínimo maior que o valor fica de fora antes de qualquer tentativa, e a venda vai para a próxima conta que aceita. Se nenhuma conta aceitar, a cobrança é recusada na criação com o menor valor possível, por exemplo `O valor mínimo para Pix é R$ 5,00.`, em vez de falhar depois. Links de pagamento só mostram as formas que aceitam o valor. Ao salvar taxas, pausar ou desconectar uma conta, a SuyPay avisa se algum valor ficou sem conta, ou sem conta reserva.

Em **Contas conectadas**, passe o mouse sobre a conta ou toque e segure para revelar a alça dentro da borda esquerda. Arraste por ela para mudar a preferência. A conta no topo vem primeiro na regra **Minha preferência** e serve de desempate quando duas contas têm o mesmo custo. Pelo teclado, use as setas para cima e para baixo com a alça selecionada.

## Eventos do webhook

Ao editar uma conta, a SuyPay mostra o endereço de avisos. Abra **Quais eventos configurar?** para ver os **nomes exatos dos eventos** separados por função: pagamentos, estornos, contestações e Pix Automático, quando disponíveis. Toque em um nome para copiá-lo, depois marque o evento no provedor. Na Efí, boleto e cartão recebem o endereço junto com cada cobrança; para Pix, cadastre o webhook da chave Pix.

Cada grupo funciona de forma independente. Se você não configurar eventos de contestação, por exemplo, os avisos de pagamento configurados continuam chegando; a parte de contestações pode ficar sem atualização. A SuyPay também faz a [conferência](/reconciliation) das cobranças, mas ela não substitui todos os tipos de aviso.

No celular, a lista de contas rola verticalmente. Toque e segure uma conta para revelar a alça; só a alça arrasta a conta, e ela permanece visível durante o movimento. Os formulários abrem como folhas com conteúdo rolável, agrupadas por tarefa, e os campos de taxa ficam em uma coluna para caber na tela. Na etapa de taxas, **Buscar taxas da conta** e **Preencher manualmente** ficam lado a lado; os valores importados podem ser conferidos antes de conectar.
