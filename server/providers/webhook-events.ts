/** Event names exposed by each provider's webhook configuration, grouped by Glok feature. */
export const webhookEvents: Record<string, { feature: string; events: string[]; setup?: string }[]> = {
  mercadopago: [
    { feature: 'Pagamentos e estornos', events: ['payment'], setup: 'Notificações de pagamento também são enviadas pela URL de cada cobrança.' },
    { feature: 'Contestações', events: ['topic_chargebacks_wh'] },
  ],
  asaas: [
    { feature: 'Pagamentos', events: ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED'] },
    { feature: 'Estornos', events: ['PAYMENT_REFUNDED', 'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_REFUND_IN_PROGRESS'] },
    { feature: 'Contestações', events: ['PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE', 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL'] },
    { feature: 'Pix Automático', events: ['PIX_AUTOMATIC_RECURRING_ELIGIBILITY_UPDATED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED', 'PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED'] },
  ],
  stripe: [
    { feature: 'Pagamentos', events: ['payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled', 'payment_intent.processing', 'checkout.session.completed', 'checkout.session.expired', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'] },
    { feature: 'Estornos', events: ['charge.refunded', 'refund.updated', 'refund.failed'] },
    { feature: 'Contestações', events: ['charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed'] },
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
  inter: [{ feature: 'Cobranças Pix', events: [], setup: 'Cadastre o endereço de avisos como webhook Pix da chave recebedora no portal Inter. A Glok confirma cada aviso consultando a cobrança com certificado e OAuth.' }],
  efi: [
    { feature: 'Boleto e cartão', events: [], setup: 'A Efí recebe a URL em cada cobrança; não é preciso selecionar eventos no painel.' },
    { feature: 'Pix', events: [], setup: 'Cadastre a URL como webhook da sua chave Pix na Efí. O aviso traz o txid da cobrança.' },
  ],
}
