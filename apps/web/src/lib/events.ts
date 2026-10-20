/** Every event the API emits (server/services/events.ts EVENT_TYPES), with the name people see. Grouped for pickers. */
export const EVENT_GROUPS: { group: string; events: { value: string; label: string }[] }[] = [
  { group: 'Pagamentos', events: [
    { value: 'payment.created', label: 'Cobrança criada' },
    { value: 'payment.processing', label: 'Em análise' },
    { value: 'payment.succeeded', label: 'Pagamento recebido' },
    { value: 'payment.failed', label: 'Pagamento recusado' },
    { value: 'payment.attempt_failed', label: 'Tentativa recusada (o link continua aberto)' },
    { value: 'payment.canceled', label: 'Cobrança cancelada ou vencida' },
  ] },
  { group: 'Devoluções', events: [
    { value: 'refund.created', label: 'Devolução pedida ou feita no painel da conta' },
    { value: 'refund.updated', label: 'Devolução confirmada ou recusada' },
    { value: 'payment.refunded', label: 'Devolvido' },
    { value: 'payment.partially_refunded', label: 'Devolvido em parte' },
  ] },
  { group: 'Contestações (MED e chargeback)', events: [
    { value: 'dispute.created', label: 'Cliente contestou' },
    { value: 'dispute.updated', label: 'Contestação atualizada' },
    { value: 'dispute.closed', label: 'Contestação encerrada' },
  ] },
  { group: 'Assinaturas (Pix Automático e cartão)', events: [
    { value: 'subscription.created', label: 'Criada' },
    { value: 'subscription.activated', label: 'Aprovada ou em dia de novo' },
    { value: 'subscription.refused', label: 'Não aprovada' },
    { value: 'subscription.past_due', label: 'Cartão: ciclos falharam em todas as tentativas' },
    { value: 'subscription.canceled', label: 'Cancelada' },
    { value: 'subscription.expired', label: 'Chegou ao fim' },
  ] },
  { group: 'Saques e transferências', events: [
    { value: 'payout.created', label: 'Saque pedido' },
    { value: 'payout.updated', label: 'Saque em andamento' },
    { value: 'payout.paid', label: 'Saque concluído' },
    { value: 'payout.failed', label: 'Saque falhou' },
    { value: 'payout.canceled', label: 'Saque cancelado' },
    { value: 'payout_destination.created', label: 'Chave Pix salva para saques' },
  ] },
  { group: 'Sistema', events: [
    { value: 'reconciliation.completed', label: 'Conferência feita' },
  ] },
]

export const EVENTS = EVENT_GROUPS.flatMap((g) => g.events)
export const EVENT_LABEL: Record<string, string> = { ...Object.fromEntries(EVENTS.map((e) => [e.value, e.label])), ping: 'Teste' }
