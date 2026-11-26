/**
 * Product disclosure, not an adapter contract. The fiscal path of a gateway
 * can depend on the merchant's account, city, issuer setup and contract, so
 * this registry intentionally describes only what has been verified.
 */
export type FiscalCapability = {
  provider: string
  document_flow: 'direct_nfse_api' | 'partner_or_erp' | 'provider_backoffice' | 'external_issuer' | 'none' | 'sandbox'
  label: string
  detail: string
  reconciliation: string
  source: string
  reviewed_on: string
}

export const FISCAL_CAPABILITIES: FiscalCapability[] = [
  {
    provider: 'mercadopago',
    document_flow: 'provider_backoffice',
    label: 'Emissor no Sistema de Gestão',
    detail: 'NF-e e NFC-e são configuradas no produto de gestão; a API de pagamentos não é tratada como emissão fiscal direta.',
    reconciliation: 'Relatórios de vendas e liberações, conforme o produto contratado.',
    source: 'https://www.mercadopago.com.br/blog/emitir-notas-fiscais-sistema-gestao',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'asaas',
    document_flow: 'direct_nfse_api',
    label: 'NFS-e por API',
    detail: 'A NFS-e depende da habilitação fiscal, município e dados do emitente na própria conta.',
    reconciliation: 'Webhooks de cobrança e extrato financeiro.',
    source: 'https://docs.asaas.com/docs/emitindo-notas-fiscais-de-servico',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'efi',
    document_flow: 'external_issuer',
    label: 'Emissor externo',
    detail: 'A Efí não se apresenta como emissor fiscal próprio nesta integração.',
    reconciliation: 'Extratos e relatórios financeiros/Pix.',
    source: 'https://comunidade.sejaefi.com.br/discussao/emissao-nota-fiscal-efi-pj-37',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'stripe',
    document_flow: 'external_issuer',
    label: 'Provedor fiscal externo',
    detail: 'Faturas da Stripe não substituem e-invoice legal; o fluxo brasileiro exige provedor fiscal ou integração própria.',
    reconciliation: 'Relatórios de saldo e eventos de cobrança.',
    source: 'https://docs.stripe.com/invoicing/e-invoicing',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'pagarme',
    document_flow: 'partner_or_erp',
    label: 'Parceiro NFe.io',
    detail: 'O Hub documenta integração com NFe.io para NFS-e; a emissão é do parceiro fiscal.',
    reconciliation: 'Recebíveis, liquidações, taxas e webhooks.',
    source: 'https://docs.pagar.me/docs/nfeio',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'pagbank',
    document_flow: 'provider_backoffice',
    label: 'PagVendas/PDV',
    detail: 'NF-e e NFC-e são documentadas no PagVendas; isso não comprova emissão pela API online de pedidos.',
    reconciliation: 'EDI transacional e financeiro.',
    source: 'https://faq.pagbank.com.br/duvida/como-emitir-nota-fiscal-no-aplicativo-pagvendas/711',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'appmax',
    document_flow: 'partner_or_erp',
    label: 'Fluxo externo',
    detail: 'A nota que a Appmax emite pelos próprios serviços não equivale à nota da venda do parceiro.',
    reconciliation: 'Webhooks de pedidos, pagamentos, assinaturas e saques.',
    source: 'https://help-center.appmax.com.br/artigos/como-a-appmax-emite-notas-fiscais',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'woovi',
    document_flow: 'direct_nfse_api',
    label: 'NFS-e por API',
    detail: 'Exige integração fiscal habilitada, conta aprovada e certificado; a confirmação é assíncrona.',
    reconciliation: 'Cobranças, Pix e consulta de NFS-e.',
    source: 'https://developers.woovi.com/docs/invoice/how-to-issue-invoice-by-api',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'inter',
    document_flow: 'external_issuer',
    label: 'Emissor externo',
    detail: 'As APIs financeiras e de cobrança não são anunciadas como emissor fiscal.',
    reconciliation: 'Cobranças, Pix, extratos e exportações.',
    source: 'https://developers.inter.co/',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'abacatepay',
    document_flow: 'partner_or_erp',
    label: 'Bling em rascunho',
    detail: 'A integração pode criar NF-e em rascunho no Bling; a transmissão à SEFAZ não é feita pela AbacatePay.',
    reconciliation: 'Extrato, exportações e webhooks.',
    source: 'https://docs.abacatepay.com/pages/guides/bling',
    reviewed_on: '2026-11-26',
  },
  {
    provider: 'sandbox',
    document_flow: 'sandbox',
    label: 'Somente teste',
    detail: 'Não emite documento fiscal e não deve entrar em rotina contábil.',
    reconciliation: 'Dados simulados.',
    source: '',
    reviewed_on: '2026-11-26',
  },
]

export const fiscalCapabilityFor = (provider: string) => FISCAL_CAPABILITIES.find((item) => item.provider === provider) ?? {
  provider,
  document_flow: 'none' as const,
  label: 'Não verificado',
  detail: 'A SuyPay não tem uma capacidade fiscal verificada para esta conta.',
  reconciliation: 'Consulte a documentação e o contrato da conta.',
  source: '',
  reviewed_on: '2026-11-26',
}
