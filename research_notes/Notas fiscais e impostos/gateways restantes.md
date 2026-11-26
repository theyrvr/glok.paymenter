# Gateways restantes: notas fiscais, impostos e conciliação (Brasil; verificado em 25 nov. 2026)

## 1. Escopo e emissão/integração fiscal

### Takeaway

O registro atual deixa cinco provedores reais fora do recorte já coberto (Asaas, Efí, Banco Inter, PagBank e Pagar.me): **AbacatePay, Appmax, Mercado Pago, Stripe e Woovi**; `sandbox` é o único adaptador não real nessa parte da lista. Entre as páginas oficiais revisadas, só a **Woovi** expõe uma API pública explicitamente voltada a emitir **NFS-e**; as demais alternativas são emissão no produto de gestão, integração com terceiro, ou faturamento da própria adquirente.

### Cited Findings

- O [registro local de provedores](../../server/providers/index.ts) enumera `mercadopago`, `stripe`, `appmax`, `woovi` e `abacatepay`, além dos cinco já excluídos e de `sandbox`. Esta é uma verificação de escopo do código, não uma declaração do fornecedor.
- **AbacatePay — NF-e indireta por ERP:** o plugin oficial envia cada venda elegível e paga ao **Bling** como pedido de venda; com a opção fiscal ligada, o Bling cria a **NF-e em rascunho**. A própria documentação diz que a AbacatePay **não transmite a nota à SEFAZ**: o comerciante revisa e emite no Bling. A integração inclui cliente, itens, pagamento e, opcionalmente, frete. [Integração AbacatePay–Bling](https://docs.abacatepay.com/pages/guides/bling)
- **Appmax — nota da Appmax pelos seus serviços:** a central oficial descreve uma apuração mensal de taxas de processamento, gateway, antecipação/saque, recuperação de vendas, chargeback e outros produtos; informa emissão até o dia 10 e envio automático ao e-mail cadastrado do parceiro. A página não descreve uma API que emita NF-e/NFS-e da venda do parceiro ao comprador. [Como a Appmax emite Notas Fiscais](https://help-center.appmax.com.br/artigos/como-a-appmax-emite-notas-fiscais)
- **Mercado Pago — emissão no Sistema de Gestão:** a documentação oficial do produto informa emissão de **NF-e e NFC-e** a partir de venda aprovada, no painel/Sistema de Gestão, com CNPJ, inscrição estadual, certificado e-CNPJ e dados fiscais configurados. Ela também declara que o emissor é voltado a NF-e/NFC-e; para **NFS-e**, orienta usar o sistema da prefeitura. [Sistema de Gestão Mercado Pago](https://www.mercadopago.com.br/blog/emitir-notas-fiscais-sistema-gestao)
- **Stripe — fatura comercial/dados, não documento fiscal legal por si só:** a Stripe afirma que o Stripe Invoicing cria registros de fatura e expõe dados por API/webhook, mas **não gera nem transmite por conta própria arquivos de e-invoice legalmente válidos**; a opção documentada é app parceiro ou integração própria com um provedor fiscal. [Electronic invoicing](https://docs.stripe.com/invoicing/e-invoicing)
- **Woovi — NFS-e por API:** a Woovi documenta `POST /api/v1/invoice` para criar uma **nota fiscal de serviço**, por valor ou vinculada a uma cobrança. A funcionalidade exige integração fiscal ativa; a configuração requer habilitação da feature, conta aprovada e certificado A1. [Emissão de NFS-e](https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api) · [Configuração da integração fiscal](https://developers.woovi.com/docs/baas/baas-invoice-integration)

### Inferences

- **No material revisado, a emissão fiscal é automaticamente consequência de um pagamento bem-sucedido.** Isso é explicitamente falso para a AbacatePay (a emissão ocorre no Bling e vai para revisão), insuficiente para a Stripe (exige provedor fiscal externo) e assíncrono na Woovi (`PENDING → PROCESSING → CONFIRMED`). [AbacatePay–Bling](https://docs.abacatepay.com/pages/guides/bling) · [Stripe e-invoicing](https://docs.stripe.com/invoicing/e-invoicing) · [Woovi NFS-e](https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api)
- A emissão da Woovi é a integração mais próxima de “direta” para o caso de **serviços**, mas a própria configuração revela um provedor fiscal subjacente (`NFEIO`), campos municipais e confirmação assíncrona. Isso não permite generalizar para NF-e de mercadorias ou NFC-e. [Configuração Woovi](https://developers.woovi.com/docs/baas/baas-invoice-integration)
- O emissor do Mercado Pago é um recurso de gestão/painel documentado separadamente da API de pagamentos usada no adaptador atual; não é seguro supor que qualquer pagamento criado em `/v1/payments` apareça automaticamente nesse emissor. [Adaptador Mercado Pago](../../server/providers/mercadopago.ts) · [Sistema de Gestão Mercado Pago](https://www.mercadopago.com.br/blog/emitir-notas-fiscais-sistema-gestao)

### Gaps

- Não foi localizada, nas páginas oficiais revisadas, documentação que confirme **NFS-e ou NFC-e** para AbacatePay, nem emissão de NF-e/NFS-e da venda do comerciante pela Appmax. Isso é **ausência de evidência pública revisada**, não prova de indisponibilidade.
- A busca encontrou artigos oficiais da Appmax para integrações com Notazz e Bling, mas as páginas não puderam ser recuperadas nesta sessão; por isso, elas não foram tratadas como parceiros fiscais verificados.
- Não foi localizada documentação pública de API que conecte o fluxo `POST /v1/payments` do Mercado Pago ao emissor do Sistema de Gestão. É necessário validar isso com o fornecedor antes de prometer automação.
- A documentação da Stripe revisada é global; não confirma um conector nativo para NF-e, NFS-e ou NFC-e brasileiras. A página da Woovi revisada chama o seu documento de NFS-e, sem confirmar cobertura de NF-e/NFC-e.

## 2. Dados para conciliação: exports, APIs e webhooks

### Takeaway

Todos os cinco oferecem ao menos dados de pagamento úteis para conciliação, mas a densidade e a forma variam muito. AbacatePay e Stripe têm extrato/exportação mais claramente documentados; Appmax tem webhooks ricos de pedido e saque; Mercado Pago tem API de relatórios com ressalva de escopo; e Woovi permite vincular e consultar a nota fiscal, mas não foi verificado um export financeiro geral.

### Cited Findings

- **AbacatePay:** o dashboard permite exportar o extrato em **CSV, Excel, PDF ou OFX**. A API de extrato retorna transações e movimentos de saldo para vendas, taxas, saques, reembolsos, disputas/bloqueios e reversões, com `checkoutId`, `paymentIntentId`, data, cliente e CPF/CNPJ quando existente; a documentação também descreve o efeito de crédito/débito de cada movimento. A documentação de webhooks descreve notificações automáticas para eventos relevantes, como pagamento aprovado. [Saldo e extrato](https://docs.abacatepay.com/pages/bank-statement/reference) · [Webhooks](https://docs.abacatepay.com/pages/webhooks)
- **Appmax:** a documentação de webhooks do Appstore lista 5 famílias e 43 eventos: pedido, cliente, pagamento, assinatura e saque. Eventos de pedido trazem, entre outros, `total`, `merchant_total`, datas de pagamento/reembolso, produtos, status e, para Pix, `end_to_end_id`; eventos de saque trazem bruto, líquido e tarifa de saque. Há eventos específicos para reembolso total/parcial e chargeback. A página diferencia esses webhooks de Appstore dos webhooks configurados no painel do comerciante. [Webhooks Appmax](https://docs.appmax.com.br/en/guides/webhooks)
- **Mercado Pago:** a API de relatórios de vendas da solução de marketplace/split permite escolher colunas como pagamento, status, valor transacionado, data de aprovação, tarifa Mercado Pago, valor pago e líquido recebido; pode entregar por e-mail ou SFTP e gerar sob demanda ou em agenda. A documentação revisada é específica para esse relatório de marketplace/split, portanto a disponibilidade para uma conta que só usa a API de pagamentos padrão deve ser confirmada. [Gerar relatório de vendas](https://mercadopago.com.br/developers/pt/docs/reports/sales-report/generate-report?scope=prod)
- **Stripe:** o relatório de resumo de saldo funciona como extrato, exporta PDF/CSV e pode ser consumido pela API/agendado. O formato detalhado contém, entre outros, bruto, tarifa, líquido, charge/refund/dispute/payout IDs, metadados, status e data de disponibilidade; `regulatory_tag` é preenchido apenas para contas brasileiras. A Stripe também emite `reporting.report_type.updated` quando novos dados de relatórios ficam disponíveis por API. [Relatório resumido do saldo](https://docs.stripe.com/reports/balance?locale=pt-BR)
- **Woovi:** a API de NFS-e lista notas por período/paginação e retorna a nota vinculada à cobrança e seu status; depois da confirmação, disponibiliza PDF e XML por endpoints específicos. O adaptador atual da SuyPay trata webhooks de cobrança, Pix Automático e disputa/MED, mas não chama os endpoints de `invoice`. [NFS-e Woovi](https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api) · [Arquivos PDF/XML](https://developers.woovi.com/docs/invoice/how-to-get-invoice-files-by-api) · [Adaptador Woovi](../../server/providers/woovi.ts)

### Inferences

- Para conciliação contábil, o menor denominador comum viável é preservar separadamente: **pagamento bruto/status/data**, **taxa e reembolso/disputa**, **movimentação ou saque líquido**, e — quando existir — **ID/status/arquivo da nota fiscal**. Os extratos da AbacatePay e Stripe e os eventos da Appmax fornecem partes diferentes desse conjunto; não são substitutos uns dos outros. [Extrato AbacatePay](https://docs.abacatepay.com/pages/bank-statement/reference) · [Webhooks Appmax](https://docs.appmax.com.br/en/guides/webhooks) · [Relatório Stripe](https://docs.stripe.com/reports/balance?locale=pt-BR)
- CPF/CNPJ de cliente, `end_to_end_id`, SKU e valor do pedido ajudam a **correlacionar** pagamento e venda, mas não constituem, por si, uma NF autorizada. A necessidade de emissão/revisão externa na AbacatePay e os estados de confirmação da NFS-e na Woovi deixam essa separação explícita. [AbacatePay–Bling](https://docs.abacatepay.com/pages/guides/bling) · [Woovi NFS-e](https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api)
- O código atual deve ser lido como suporte operacional de pagamento, não como exportador fiscal completo: por exemplo, o adaptador Woovi não implementa sua API de NFS-e, e o do Mercado Pago não implementa o Sistema de Gestão. [Adaptador Woovi](../../server/providers/woovi.ts) · [Adaptador Mercado Pago](../../server/providers/mercadopago.ts)

### Gaps

- Não foi verificado um endpoint/export de relatórios financeiros gerais da Woovi, nem um endpoint público de relatório da Appmax, porque as páginas oficiais relevantes não responderam nesta sessão. Não inferir que não existam.
- Não foi verificada a habilitação contratual, retenção histórica, limite de período, permissões ou formato real de exportação para uma conta SuyPay específica em nenhum fornecedor.
- A documentação de relatório do Mercado Pago usada aqui é de marketplace/split; ela não comprova cobertura da integração padrão de checkout transparente/pagamentos da SuyPay.

## 3. Campos fiscais, links/ERP e limites que não se pode inferir da API de pagamento

### Takeaway

Há campos úteis para preencher ou correlacionar documentos fiscais, mas apenas a configuração NFS-e da Woovi expõe um conjunto fiscal explícito pela API. Os outros dados são comerciais, de pagador ou de liquidação; é necessário manter uma camada fiscal/ERP separada e validar regras com contador e fornecedor.

### Cited Findings

- **AbacatePay:** a integração Bling mapeia cliente por CPF/CNPJ, itens, pagamento, frete, desconto e despesas para o pedido; a NF-e gerada fica em rascunho no Bling. Só são enviados os tipos de venda elegíveis descritos na página — vendas de checkout pagas após a conexão — enquanto links de uso múltiplo, assinaturas e cobrança Pix por QR Code direto ficam fora. [Integração AbacatePay–Bling](https://docs.abacatepay.com/pages/guides/bling)
- **Appmax:** os webhooks incluem CPF/CNPJ, endereço, itens (SKU, nome, preço e quantidade), total, desconto, frete, juros, líquido do comerciante, meio de pagamento e identificadores de Pix/cartão. A mesma especificação não apresenta código de serviço municipal, regime tributário, alíquota, CFOP, NCM ou um link de NF de venda. [Webhooks Appmax](https://docs.appmax.com.br/en/guides/webhooks)
- **Mercado Pago:** para o emissor do Sistema de Gestão, a página lista CNPJ, inscrição estadual, certificado e-CNPJ, CNAE, regime tributário e alíquotas; o fluxo preenche produto, valor e comprador a partir da venda e permite baixar/enviar XML ou PDF da NF emitida. [Sistema de Gestão Mercado Pago](https://www.mercadopago.com.br/blog/emitir-notas-fiscais-sistema-gestao)
- **Stripe:** a integração de e-invoicing documentada manda o integrador reagir a `invoice.created`, obter a `Invoice`, extrair data, linhas, impostos e identificadores fiscais do cliente, transformar para o formato do provedor fiscal e guardar confirmação/status. A Stripe sugere `tax_ids` no Customer e metadados para identificadores que não têm campo nativo. [Electronic invoicing](https://docs.stripe.com/invoicing/e-invoicing)
- **Woovi:** a configuração da NFS-e aceita, entre outros, `cityServiceCode`, inscrição municipal, número de RPS, regime tributário, regime especial e determinações tributárias; a emissão recebe competência, descrição, valor ou cobrança e tomador. Após `CONFIRMED`, PDF e XML podem ser obtidos pela API. [Configuração NFS-e Woovi](https://developers.woovi.com/docs/baas/baas-invoice-integration) · [Emissão](https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api) · [Arquivos](https://developers.woovi.com/docs/invoice/how-to-get-invoice-files-by-api)

### Inferences

- Não se deve deduzir **tributação correta, obrigação de emitir, tipo correto de documento, autorização da SEFAZ/prefeitura ou validade fiscal** apenas de `paid`, QR Pix, boleto, cartão, CPF/CNPJ ou valor recebido. A AbacatePay declara que não transmite a NF-e à SEFAZ; a Woovi só disponibiliza documentos após confirmação; e a Stripe requer provedor fiscal externo para e-invoice legal. [AbacatePay–Bling](https://docs.abacatepay.com/pages/guides/bling) · [Woovi NFS-e](https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api) · [Stripe e-invoicing](https://docs.stripe.com/invoicing/e-invoicing)
- Para a SuyPay, uma futura automação deve modelar explicitamente a relação entre `payment/providerPaymentId`, venda/itens, emitente, tomador, documento fiscal, status de autorização/cancelamento e URLs/arquivos. Esse vínculo é necessário porque os fornecedores expõem pagamento, extrato e nota em recursos distintos. [Extrato AbacatePay](https://docs.abacatepay.com/pages/bank-statement/reference) · [Relatório Stripe](https://docs.stripe.com/reports/balance?locale=pt-BR) · [Woovi NFS-e](https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api)
- O caminho de menor risco é tratar documentos fiscais e dados de regime/município como dados fornecidos e validados pelo comerciante/contador. A própria Woovi recomenda confirmar dados fiscais e a nota de teste com o contador, e o Mercado Pago pede consulta ao contador para regime/CNAE. [Configuração Woovi](https://developers.woovi.com/docs/baas/baas-invoice-integration) · [Sistema de Gestão Mercado Pago](https://www.mercadopago.com.br/blog/emitir-notas-fiscais-sistema-gestao)

### Gaps

- Não houve validação de cobertura municipal, regime tributário, certificação, custos, SLA, cancelamento, armazenamento legal ou responsabilidade tributária para uma empresa específica. Esses pontos dependem da conta, município, produto vendido e contrato.
- Não foi confirmado se os campos comerciais expostos por Appmax, AbacatePay e Mercado Pago bastam para todos os cenários fiscais brasileiros; eles não devem ser transformados em NF sem complementação fiscal.
- Esta nota não é parecer jurídico/contábil e não afirma conformidade fiscal ou PCI de qualquer integração.
