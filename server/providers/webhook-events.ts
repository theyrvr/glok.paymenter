/** Event names exposed by each provider's webhook configuration, grouped by SuyPay feature. */
export const webhookEvents: Record<string, { feature: string; events: string[]; setup?: string }[]> = {
  mercadopago: [
    { feature: 'Pagamentos e estornos', events: ['payment'], setup: 'Notificações de pagamento também são enviadas pela URL de cada cobrança.' },
    { feature: 'Contestações', events: ['topic_chargebacks_wh'] },
  ],
  asaas: [
    { feature: 'Pagamentos', events: ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED'] },
    { feature: 'Estornos', events: ['PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_REFUND_IN_PROGRESS'] },
    { feature: 'Contestações', events: ['PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE', 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL'] },
    { feature: 'Saques e transferências', events: ['TRANSFER_CREATED', 'TRANSFER_PENDING', 'TRANSFER_IN_BANK_PROCESSING', 'TRANSFER_DONE', 'TRANSFER_FAILED', 'TRANSFER_CANCELLED'] },
    { feature: 'Pix Automático', events: ['PIX_AUTOMATIC_RECURRING_ELIGIBILITY_UPDATED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED'] },
  ],
  stripe: [
    { feature: 'Pagamentos', events: ['payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled', 'payment_intent.processing', 'checkout.session.completed', 'checkout.session.expired', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'] },
    { feature: 'Estornos', events: ['charge.refunded', 'refund.updated', 'refund.failed'] },
    { feature: 'Contestações', events: ['charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed'] },
    { feature: 'Saques', events: ['payout.paid', 'payout.failed', 'payout.canceled', 'payout.updated'] },
  ],
  pagarme: [
    { feature: 'Pagamentos', events: ['charge.paid', 'charge.pending', 'charge.payment_failed', 'charge.underpaid', 'charge.overpaid', 'order.canceled'], setup: 'Em Configurações › Webhooks, crie um webhook com o endereço de avisos e marque esses eventos. A SuyPay confere cada aviso consultando a cobrança na API.' },
    { feature: 'Estornos', events: ['charge.refunded', 'charge.partial_canceled'] },
    { feature: 'Subcontas (recebedores)', events: ['recipient.updated'] },
  ],
  appmax: [
    { feature: 'Pagamentos', events: ['order_approved', 'order_paid', 'order_paid_by_pix', 'order_pix_expired', 'order_billet_overdue', 'order_refused_by_risk', 'payment_not_authorized'] },
    { feature: 'Estornos', events: ['order_refund', 'order_partial_refund'] },
    { feature: 'Contestações', events: ['order_chargeback_in_treatment'] },
  ],
  woovi: [
    { feature: 'Cobranças Pix', events: ['OPENPIX:CHARGE_COMPLETED', 'OPENPIX:CHARGE_EXPIRED'] },
    { feature: 'Disputas MED', events: ['OPENPIX:DISPUTE_CREATED', 'OPENPIX:DISPUTE_ACCEPTED', 'OPENPIX:DISPUTE_REJECTED', 'OPENPIX:DISPUTE_CANCELED'] },
    { feature: 'Pix Automático', events: ['PIX_AUTOMATIC_APPROVED', 'PIX_AUTOMATIC_REJECTED', 'PIX_AUTOMATIC_COBR_CREATED', 'PIX_AUTOMATIC_COBR_APPROVED', 'PIX_AUTOMATIC_COBR_REJECTED', 'PIX_AUTOMATIC_COBR_COMPLETED'] },
  ],
  evopay: [{ feature: 'Cobranças Pix', events: [], setup: 'A EvoPay recebe o endereço em cada cobrança. Não é preciso cadastrar eventos no painel.' }],
  inter: [{ feature: 'Cobranças Pix', events: [], setup: 'Cadastre o endereço de avisos como webhook Pix da chave recebedora no portal Inter. A SuyPay confirma cada aviso consultando a cobrança com certificado e OAuth.' }],
  wyvipay: [
    { feature: 'Cobranças Pix e cartão', events: ['cobranca.paga', 'cobranca.expirada', 'cobranca.cancelada', 'cobranca.estornada'], setup: 'Crie o destino em Webhooks no painel da Wyvi Pay (ou por POST /webhooks) com o endereço de avisos e cole o segredo whsec_ em Contas conectadas.' },
    { feature: 'Devoluções', events: ['reembolso.solicitado', 'reembolso.falhou'] },
    { feature: 'Transferências', events: ['transferencia.concluida', 'transferencia.falhou'] },
    { feature: 'MED', events: ['med.aberto', 'med.atualizado', 'med.prazo_perto', 'med.encerrado', 'med.respondido', 'med.resposta_recusada'] },
    { feature: 'Subcontas', events: ['subconta.criada', 'subconta.atualizada', 'subconta.bloqueada', 'subconta.desbloqueada'] },
  ],
  pagmaster: [
    { feature: 'Cobranças Pix e cartão', events: ['payment.pending', 'payment.paid', 'payment.expired', 'payment.failed'], setup: 'Em Integrações › Webhooks, cadastre o endereço de avisos e cole o segredo whsec_ em Contas conectadas.' },
    { feature: 'Transferências e saques das subcontas', events: ['transfer.pending', 'transfer.completed', 'transfer.failed', 'transfer.cancelled'] },
  ],
  clownpay: [
    { feature: 'Cobranças Pix', events: ['payment.pending', 'payment.paid', 'payment.failed', 'payment.canceled', 'payment.refunded', 'payment.chargeback'], setup: 'Em Integrações › Webhooks, crie o webhook com o endereço de avisos e cole o segredo mostrado em Contas conectadas.' },
    { feature: 'Saques', events: ['withdrawal.pending', 'withdrawal.processing', 'withdrawal.paid', 'withdrawal.failed', 'withdrawal.canceled', 'withdrawal.refunded'] },
    { feature: 'MED', events: ['med.opened', 'med.updated', 'med.closed'] },
  ],
  invictuspay: [
    { feature: 'Cobranças', events: ['EVENT:CHARGE_PAID', 'EVENT:CHARGE_EXPIRED', 'EVENT:CHARGE_REFUND'], setup: 'A SuyPay manda o endereço de avisos em cada cobrança. Para saques, cadastre o mesmo endereço em Webhooks com o evento de saque.' },
    { feature: 'Saques', events: ['EVENT:CASH_OUT'] },
  ],
  pagbank: [{ feature: 'Cobranças Pix, cartão e boleto', events: [], setup: 'O PagBank recebe o endereço de avisos (notification_urls) em cada pedido. Não é preciso cadastrar nada no painel.' }],
  tribopay: [{ feature: 'Cobranças Pix e boleto', events: [], setup: 'A TriboPay recebe o endereço de avisos (postback_url) em cada cobrança. Não é preciso cadastrar eventos no painel.' }],
  abacatepay: [{ feature: 'Cobranças Pix', events: ['transparent.completed', 'transparent.refunded', 'transparent.disputed', 'transparent.lost'], setup: 'Em Integrações › Webhooks da AbacatePay, crie um webhook com o endereço de avisos, a versão 2 e esses eventos. Escolha um secret e cole também em Contas conectadas.' }],
  kavropay: [
    { feature: 'Cobranças Pix', events: ['payment.paid', 'payment.expired', 'payment.refunded'], setup: 'A KavroPay recebe o endereço de avisos em cada cobrança. Para saques, crie um webhook em Webhooks no painel da KavroPay com o endereço de avisos e cole o segredo whsec_ em Contas conectadas.' },
    { feature: 'Saques', events: ['withdrawal.completed', 'withdrawal.failed'] },
  ],
  rivoopay: [{ feature: 'Cobranças Pix', events: ['charge.paid', 'charge.received', 'charge.expired'], setup: 'Cadastre o endereço de avisos em Webhooks no painel da RivooPay (ou por POST /webhook) com esses eventos.' }],
  efi: [
    { feature: 'Boleto e cartão', events: [], setup: 'A Efí recebe a URL em cada cobrança; não é preciso selecionar eventos no painel.' },
    { feature: 'Pix', events: [], setup: 'Cadastre a URL como webhook da sua chave Pix na Efí. O aviso traz o txid da cobrança.' },
  ],
}
