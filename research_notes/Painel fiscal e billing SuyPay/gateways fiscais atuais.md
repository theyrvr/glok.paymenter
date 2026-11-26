# Gateways fiscais atuais

**Pesquisa concluída em 26 nov. 2026.** Foram consultadas fontes públicas oficiais dos provedores e, apenas para o `sandbox`, o código local da SuyPay. Não foram usadas credenciais, feitas chamadas autenticadas nem emitidos documentos fiscais.

**Como ler esta nota**

- **API pública direta** significa que a documentação pública expõe uma rota autenticada para configurar, emitir ou consultar um documento fiscal brasileiro. Isso não prova elegibilidade da conta, cobertura municipal, enquadramento tributário nem que a SuyPay seja o emissor jurídico correto.
- **Parceiro/ERP/painel** significa que há um fluxo documentado fora de uma API fiscal pública integrada à SuyPay.
- **Não verificada** significa somente “não encontrada nas fontes oficiais revisadas”; não é prova de inexistência do produto.
- “Invoice”, “fatura”, “billing” ou PDF de cobrança não devem ser tratados como NFS-e, NF-e ou NFC-e sem documentação fiscal brasileira explícita.

## 1. Quais gateways podem emitir documento fiscal brasileiro?

### Takeaway

Há duas opções com **API pública direta de NFS-e** verificadas: **Asaas** e **Woovi**. A Woovi documenta que sua integração tem tipo `NFEIO`, portanto é uma API pública da Woovi com provedor fiscal parceiro por trás. Mercado Pago e PagBank documentam emissão por painel/PDV, não uma API fiscal pública revisada; Pagar.me e Appmax documentam fluxos por parceiros (NFe.io e Notazz). Para Efí, Stripe, Banco Inter, AbacatePay e a conta Sandbox, não foi verificado um emissor público de NFS-e/NF-e/NFC-e nas fontes consultadas.

### Cited Findings

| Provedor | Classificação fiscal verificada | Documento/fluxo e limite relevante | Fonte |
| --- | --- | --- | --- |
| Mercado Pago | Painel | O Sistema de Gestão emite **NF-e/NFC-e** após venda aprovada; a própria página direciona NFS-e em geral ao sistema municipal. Não foi localizado endpoint fiscal público nessa fonte. | [F1] |
| Asaas | API pública direta | Fluxo de **NFS-e**: configurar `fiscalInfo`, identificar serviço municipal e criar `POST /v3/invoices`; `INVOICE_AUTHORIZED` confirma a autorização. Não foi verificada NF-e/NFC-e nessa documentação. | [F2] |
| Efí | Não verificada | As páginas oficiais revisadas tratam cobranças, notificações e extratos; não confirmam emissor de NFS-e/NF-e/NFC-e. | [F7] |
| Stripe | Não verificada | O objeto `Invoice` é objeto de billing da Stripe, com fatura/PDF e estados de cobrança; não foi verificado como emissor brasileiro de NFS-e/NF-e/NFC-e. | [F8] |
| Pagar.me | Parceiro | App **NFe.io** no Hub Stone/Pagar.me, com conta ativa NFe.io exigida; a própria documentação limita o app a **NFS-e**. | [F3] |
| PagBank | Painel/POS | O PagVendas configura **NF-e, NFC-e e cupom fiscal** com certificado A1, conta PJ e terminal fiscal vinculado. Não foi localizado endpoint fiscal REST público nessa fonte. | [F4] |
| Appmax | Parceiro | Integração com **Notazz** usando token da Appmax; o Notazz busca pedidos `Integrado` do dia anterior. | [F5] |
| Woovi | API pública direta, parceiro por trás | Configuração exige feature habilitada, conta aprovada e certificado A1; a integração retornada é `NFEIO`. Emissão ocorre em `POST /api/v1/invoice`, é assíncrona e só fica concluída em `CONFIRMED`. | [F6] |
| Banco Inter | Não verificada | O portal lista Pix, cobrança, extrato, saldos, pagamentos, CNAB e Sandbox; não foi verificado emissor fiscal público no portal revisado. | [F9] |
| AbacatePay | Não verificada | As páginas revisadas documentam cobrança e webhooks, sem emissor de NFS-e/NF-e/NFC-e verificado. | [F10] |
| Sandbox | Não | É um gateway fictício Redis-backed de testes; não possui emissão fiscal e `parseWebhook()` retorna `null`. | [I1] |

- **[F1] Mercado Pago — “Como emitir e enviar notas fiscais pelo Sistema de Gestão Mercado Pago”**: <https://mercadopago.com.br/blog/emitir-notas-fiscais-sistema-gestao> (acesso em 26 nov. 2026).
- **[F2] Asaas — “Emita notas fiscais de serviço pela API”**: <https://docs.asaas.com/docs/notas-fiscais> (acesso em 26 nov. 2026).
- **[F3] Pagar.me — “NFe.io”**: <https://docs.pagar.me/docs/nfeio> (acesso em 26 nov. 2026).
- **[F4] PagBank — “Como configurar o PagVendas para emitir Notas Fiscais?”**: <https://faq.pagbank.com.br/duvida/como-configurar-nota-fiscal-no-aplicativo-pagvendas/711> (acesso em 26 nov. 2026).
- **[F5] Appmax — “Integrando com o Notazz”**: <https://help-center.appmax.com.br/artigos/integrando-com-o-notazz> (acesso em 26 nov. 2026).
- **[F6] Woovi — configuração e emissão de NFS-e por API**: <https://developers.woovi.com/docs/baas/baas-invoice-integration> e <https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api> (acesso em 26 nov. 2026).
- **[F7] Efí — API Extratos / navegação oficial de produtos de API**: <https://dev.efipay.com.br/docs/api-extratos/credenciais> (acesso em 26 nov. 2026).
- **[F8] Stripe — objeto `Invoice`**: <https://docs.stripe.com/api/invoices/object> (acesso em 26 nov. 2026).
- **[F9] Banco Inter — Portal do Desenvolvedor**: <https://developers.inter.co/> (acesso em 26 nov. 2026).
- **[F10] AbacatePay — listar cobranças**: <https://docs.abacatepay.com/api-reference/listar-cobran%C3%A7as> (acesso em 26 nov. 2026).
- **[I1] Evidência interna, não fonte de provedor**: `server/providers/sandbox.ts`, especialmente linhas 6–12, 37, 103–105 (lido em 26 nov. 2026).

### Inferences

- **Asaas** é a opção com caminho público mais completo para NFS-e vinculada à cobrança: há configuração fiscal, criação, consulta e evento conclusivo. Isso é uma inferência de integração, não recomendação de uso em produção nem afirmação sobre cobertura do município da SuyPay.
- **Woovi** também permite automatizar NFS-e, mas a decisão precisa considerar que a própria documentação identifica o provedor da integração como `NFEIO`, requer ativação via chat, cadastro aprovado e certificado A1.
- Para Mercado Pago/PagBank, o painel pode ser uma operação manual ou de PDV válida, mas não deve virar uma promessa de “emissão fiscal automática por API SuyPay”. Para Pagar.me/Appmax, a integração deve ser modelada como dependência de parceiro, com credenciais, contrato e ciclo de vida próprios.
- A aplicação deve manter o documento fiscal como entidade independente da cobrança: uma cobrança pode não gerar documento, e um documento fiscal pode depender de emissor, município, competência e obrigação tributária distintos.

### Gaps

- Confirmar com contador/jurídico: **quem é o emissor legal**, que serviço/produto é documentado, município competente, regime tributário, código de serviço/NCM e retenções aplicáveis.
- Validar por conta real ou Sandbox do provedor a cobertura de município, certificado, cancelamento, XML/PDF, prazos e tratamento de duplicidade antes de desenvolver automação.
- Verificar comercialmente custos, SLA e elegibilidade do NFe.io/Notazz/NFEIO; as fontes apenas confirmam os fluxos documentados.
- Uma API não verificada nesta pesquisa pode existir em produto, contrato ou canal não público. Não transformar a coluna “não verificada” em bloqueio definitivo sem consulta comercial/documental atualizada.

## 2. Como cada provedor suporta conciliação financeira?

### Takeaway

Todos os provedores reais examinados têm ao menos eventos, consulta de pagamento/cobrança ou extrato; a profundidade para conciliação varia. Mercado Pago, Asaas, Efí, Stripe, Woovi e Banco Inter têm fonte oficial explícita de extrato, relatório ou movimentação. Pagar.me, PagBank, Appmax e AbacatePay têm eventos e/ou consultas suficientes para projeção operacional, mas qualquer relatório de liquidação, taxa e repasse que não esteja listado abaixo precisa ser confirmado antes de virar fonte contábil.

### Cited Findings

| Provedor | Capacidade oficialmente verificada | Uso prudente na conciliação | Fonte |
| --- | --- | --- | --- |
| Mercado Pago | Relatório “Dinheiro em conta” gerado/baixado por API; exemplo inclui `EXTERNAL_REFERENCE`, `SOURCE_ID`, valor, taxa, líquido e data de liquidação. Webhooks podem usar assinatura secreta. | Conciliação por relatório de liquidação + eventos de tempo real. | [R1], [R2] |
| Asaas | `GET /v3/financialTransactions` lista movimentos do extrato e relaciona IDs de pagamento, split, transferência, antecipação e nota; tipos incluem recebimento, taxa, reversão e chargeback. Há também consulta das taxas vigentes da conta. | Fonte forte para ledger de movimentos; usar pagamentos/chargebacks para recuperar detalhes e webhooks para mudanças. | [R3], [R4], [R5] |
| Efí | API de Extratos gera/manuseia arquivos CNAB 240; callbacks trazem token e a integração consulta o estado atualizado. Há arquivo de confirmações para cobranças `paid`. | Conciliar o arquivo/extrato com a cobrança e consumir o token, não inferir confirmação apenas do POST. | [R6], [R7] |
| Stripe | Balance Report retorna histórico para reconciliação, com `gross`, `fee`, `net`, IDs de balanço/charge/payout e data de disponibilidade. Webhooks são assinados e podem chegar fora de ordem. | Usar relatório de saldo/repasse como fechamento e webhooks como sinal de atualização. | [R8], [R9] |
| Pagar.me | Webhooks cobrem pedidos, cobranças, faturas, assinaturas e seus eventos de pago/falha/estorno; a documentação prevê retentativas e consulta/reenvio de webhook. | Projeção por evento + consulta do recurso; relatório de liquidação não foi verificado nesta leitura. | [R10] |
| PagBank | API Order permite consultar pedido, pagamento e divisão; há webhooks para alterações de status de pedidos/pagamentos. | Relacionar `order`/`charge`/pagamento interno; confirmar fonte de liquidação/recebível para fechamento. | [R11] |
| Appmax | Apphooks cobrem, entre outros, pedido aprovado, pago, estornado, Pix pago e pedido integrado; este último é a última etapa do pedido aprovado. | Boa fonte de eventos de pedido; relatório de liquidação por API não foi verificado nesta leitura. | [R12] |
| Woovi | `GET /api/v1/transaction` permite paginação de transações; o mesmo recurso filtra o relatório de um saque por `withdrawal=endToEndId`. | Conciliar transações ao saque/repasse via `endToEndId`, preservando paginação. | [R13], [R14] |
| Banco Inter | O portal documenta serviços de extrato por período, saldos, cobrança, Pix, pagamentos e CNAB, além de Sandbox. | Usar extrato/saldo e identificadores Pix/cobrança; detalhes de campos, paginação e eventos devem ser validados na referência autenticada aplicável. | [R15] |
| AbacatePay | Listagem de cobranças retorna ID, status (`PAID`, `REFUNDED` etc.) e `devMode`; webhooks v2 incluem ID de entrega, assinatura, eventos de pagamento/estorno/disputa/saque e retentativas. | Separar teste/produção, deduplicar por ID da entrega e fechar saldo com dados de cobrança/saque disponíveis à conta. | [R16], [R17] |
| Sandbox | Recupera pagamentos simulados em Redis por até 7 dias e calcula taxa fictícia; não emite webhook de provedor. | Somente teste da projeção local, nunca evidência de liquidação ou reconciliação real. | [I1] |

- **[R1] Mercado Pago — relatório Dinheiro em conta por API**: <https://www.mercadopago.com.br/developers/pt/docs/reports/account-money/api> (acesso em 26 nov. 2026).
- **[R2] Mercado Pago — Webhooks**: <https://www.mercadopago.com.br/developers/pt/docs/your-integrations/notifications/webhooks> (acesso em 26 nov. 2026).
- **[R3] Asaas — recuperar extrato (`GET /v3/financialTransactions`)**: <https://docs.asaas.com/reference/recuperar-extrato> (acesso em 26 nov. 2026).
- **[R4] Asaas — listar cobranças / campos de pagamento**: <https://docs.asaas.com/reference/listar-cobrancas> (acesso em 26 nov. 2026).
- **[R5] Asaas — recuperar taxas da conta (`GET /v3/myAccount/fees/`)**: <https://docs.asaas.com/reference/recuperar-taxas-da-conta> (acesso em 26 nov. 2026).
- **[R6] Efí — API Extratos / CNAB 240**: <https://dev.efipay.com.br/docs/api-extratos/credenciais> (acesso em 26 nov. 2026).
- **[R7] Efí — notificações e arquivos de confirmações**: <https://dev.efipay.com.br/docs/api-cobrancas/notificacoes> (acesso em 26 nov. 2026).
- **[R8] Stripe — Balance report**: <https://docs.stripe.com/reports/report-types/balance> (acesso em 26 nov. 2026).
- **[R9] Stripe — receber e validar Webhooks**: <https://docs.stripe.com/webhooks> (acesso em 26 nov. 2026).
- **[R10] Pagar.me — Webhooks**: <https://docs.pagar.me/docs/webhooks> (acesso em 26 nov. 2026).
- **[R11] PagBank — API de Pedidos e Pagamentos (Order)**: <https://developer.pagbank.com.br/docs/pedidos-e-pagamentos-order> (acesso em 26 nov. 2026).
- **[R12] Appmax — Apphooks**: <https://help-center.appmax.com.br/artigos/como-configurar-apphooks> (acesso em 26 nov. 2026).
- **[R13] Woovi — paginação de transações**: <https://developers.woovi.com/docs/transaction/transaction-how-to-paginate-api> (acesso em 26 nov. 2026).
- **[R14] Woovi — relatório de saque por API**: <https://developers.woovi.com/docs/transaction/transaction-how-to-get-withdrawal-report> (acesso em 26 nov. 2026).
- **[R15] Banco Inter — Portal do Desenvolvedor**: <https://developers.inter.co/> (acesso em 26 nov. 2026).
- **[R16] AbacatePay — listar cobranças**: <https://docs.abacatepay.com/api-reference/listar-cobran%C3%A7as> (acesso em 26 nov. 2026).
- **[R17] AbacatePay — Webhooks v2**: <https://docs.abacatepay.com/pages/webhooks> (acesso em 26 nov. 2026).

### Inferences

- O painel SuyPay deve manter um **ledger próprio, append-only e orientado a lançamentos**, em vez de confiar no status atual de uma cobrança. Eventos avisam mudanças; relatórios/extratos fecham taxa, líquido, disponibilidade, saque, estorno e chargeback.
- Uma chave mínima de vínculo é `(provedor, ambiente, identificador externo)`; acrescentar `externalReference`/correlation ID quando o provedor o suportar reduz ambiguidade entre pedido, cobrança, evento, repasse e documento fiscal.
- Cada integração deve ter inbox idempotente de eventos. Onde o provedor documenta ID de entrega, ele deve ser a chave de deduplicação; onde não o documenta, é necessário também reconciliar periodicamente o recurso/relatório, sem presumir ordenação ou entrega única.
- Para operação financeira, diferenciar ao menos: **bruto cobrado**, **taxa**, **líquido**, **disponível**, **liquidado/repasse**, **estornado** e **em disputa**. A mesma venda pode produzir múltiplos lançamentos financeiros.

### Gaps

- Esta matriz não valida a disponibilidade contratual de cada relatório, permissões, janelas de retenção, limites, granularidade por subconta ou formatos exportáveis.
- Para Pagar.me, PagBank, Appmax e AbacatePay, validar em documentação/conta aplicável a fonte oficial de taxas e de liquidação antes de usá-la para DRE, saldo a receber ou repasse.
- Para Banco Inter, o portal confirma os produtos; a referência do endpoint escolhido precisa ser conferida para campos, paginação, webhook e homologação.
- Não foi executado teste de webhook, extrato ou relatório. Implementação deverá validar assinaturas, ambientes isolados, retries, duplicidade e reprocessamento sem tocar produção.

## 3. Qual desenho é seguro para o painel fiscal e billing da SuyPay?

### Takeaway

Separar três domínios evita transformar uma cobrança em obrigação fiscal por acidente: **(1) cobrança e eventos do gateway**, **(2) lançamento financeiro/liquidação** e **(3) documento fiscal**. A emissão direta pode ser estudada inicialmente para Asaas/Woovi, mas somente após definir emissor legal e validar a conta/município. A hipótese de **1,99%** do Asaas pode existir como campo de planejamento editável, nunca como taxa contratada da SuyPay ou custo contábil realizado.

### Cited Findings

- A lista atual de adaptadores da SuyPay contém Mercado Pago, Asaas, Efí, Stripe, Pagar.me, PagBank, Appmax, Woovi, Banco Inter, AbacatePay e Sandbox. **[I2]** `server/providers/index.ts`, linhas 1–16 (lido em 26 nov. 2026).
- Asaas documenta extrato com `PAYMENT_RECEIVED`, `PAYMENT_FEE`, estornos e chargebacks, além de IDs de recurso que permitem relacionar movimentos. A consulta autenticada de taxas retorna condições vigentes da conta, descontos e validade de desconto. [R3], [R5]
- A tabela pública do Asaas mostra, para cartão à vista, combinações como `R$ 0,49 + 2,99%` e `R$ 0,49 + 1,99%`, e marca condições promocionais por três meses. A mesma página afirma que as taxas apresentadas são padrão e que as condições aplicadas ao contrato devem ser verificadas dentro da conta. **[C1]** [Preços e taxas Asaas](https://asaas.com/precos-e-taxas) (acesso em 26 nov. 2026).
- Asaas e Woovi deixam explícito que o pedido de emissão é assíncrono: criação/agendamento não é, por si, prova de autorização municipal. Acompanhar o evento/estado final é necessário. [F2], [F6]
- O Sandbox atual foi criado para exercitar roteamento, failover, webhooks e reconciliação sem credenciais reais, mas não simula callback de provedor nem emissão fiscal. [I1]

### Inferences

- Modelar, antes de qualquer integração fiscal, uma entidade `fiscal_document` separada com: organização/emissor, ambiente, provedor fiscal, tipo (`NFS-e`/`NF-e`/`NFC-e`), referência da cobrança, referência externa estável, competência, status, número/chave/código de validação, erro e links/artefatos fiscalmente necessários. A associação com uma cobrança deve ser opcional e não exclusiva.
- Oferecer modos explícitos por organização: `manual/externo`, `painel do provedor`, `parceiro/ERP` e `API direta`. Só os dois últimos devem acionar automação, e ambos precisam de confirmação de titularidade, município e configuração fiscal.
- Fechar o financeiro por dados reais do provedor — extrato, relatório e líquido efetivo — e não pelo preço exibido ao cliente. Se for útil para projeção, rotular **“estimativa de custo de processamento — não contratual”** e manter `1,99%` configurável, datado e separado de “taxa SuyPay” e de “taxa real do provedor”.
- Preservar uma trilha auditável de criação, alteração, autorização, cancelamento e falha do documento. Nunca aceitar retorno de browser, URL de PDF ou simples criação de objeto como prova de pagamento ou autorização fiscal.
- Manter dados de cartão fora do fluxo fiscal e do ledger de reconciliação. O documento fiscal precisa apenas dos dados legais mínimos do tomador/prestador exigidos para sua emissão, com retenção e controles próprios.

### Gaps

- Esta nota não decide a arquitetura, preço ao cliente, responsabilidade tributária, retenção legal ou conformidade. Essas decisões exigem contador/jurídico e avaliação de segurança.
- Falta confirmar qual conta/CNPJ da SuyPay emitirá cada documento, quais organizações poderão configurar emissão e como será obtido/rotacionado o certificado A1 quando aplicável.
- Antes de apresentar qualquer número de taxa, obter as condições vigentes da conta Asaas ou do contrato correspondente e registrar sua data de vigência. A taxa pública de 1,99% não é cotação contratual da SuyPay.
- Antes de desenvolver, testar fluxos em ambiente permitido pelo provedor, incluindo autorização, erro municipal, cancelamento, XML/PDF, duplicidade, retry e conciliação de estorno/chargeback. Nenhuma dessas operações foi realizada nesta pesquisa.
