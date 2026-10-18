// Hand-written OpenAPI 3.1 for the public API — served at /api/openapi.json and linked from the docs.
const ref = (n: string) => ({ $ref: `#/components/schemas/${n}` })
const ok = (schema: object, description = 'OK') => ({ description, content: { 'application/json': { schema } } })
const json = (schema: object) => ({ required: true, content: { 'application/json': { schema } } })
const idParam = [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }]

export const openapi = {
  openapi: '3.1.0',
  info: { title: 'Glok API', version: '2026-10-01', description: 'Payment Orchestration Platform — one API for Mercado Pago, Asaas, Efí, Stripe, Appmax and Woovi.' },
  servers: [{ url: '/api/v1' }],
  security: [{ bearer: [] }],
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'glk_test_... or glk_live_...' } },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'object', properties: { type: { type: 'string' }, message: { type: 'string', description: 'Portuguese, says what to do' }, code: { type: 'string', description: 'Normalized reason, e.g. card_declined, missing_document, invalid_credentials' }, param: { type: 'string' } } } } },
      Customer: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, email: { type: 'string' }, document: { type: 'string', description: 'CPF/CNPJ' }, phone: { type: 'string' }, address: { type: 'object' }, ip: { type: 'string', description: 'Buyer IP; defaults to the IP that called the API' } } },
      NextAction: { type: 'object', properties: { type: { enum: ['pix_qr', 'boleto', 'redirect', 'none'] }, qr_code: { type: 'string' }, qr_code_base64: { type: 'string' }, digitable_line: { type: 'string' }, url: { type: 'string' } } },
      Payment: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'pay_3kXy...' }, object: { const: 'payment' }, mode: { enum: ['test', 'live'] },
          method: { enum: ['pix', 'card', 'boleto'], nullable: true }, status: { enum: ['requires_method', 'pending', 'processing', 'succeeded', 'failed', 'canceled', 'refunded', 'partially_refunded'] },
          amount: { type: 'integer', description: 'cents' }, amount_refunded: { type: 'integer' }, currency: { const: 'BRL' }, fee: { type: 'integer' }, net: { type: 'integer' },
          provider: { type: 'string' }, provider_payment_id: { type: 'string' }, next_action: ref('NextAction'), metadata: { type: 'object' },
          failure_reason: { type: 'string' }, failure_code: { type: 'string' }, end_to_end_id: { type: 'string' }, subscription_id: { type: 'string' },
          payment_url: { type: 'string', description: 'Customer page at pay.<domain>/<id>. When method is omitted, the customer selects an available method there. Stripe collects card and eligible wallet details in its hosted Checkout.' }, created_at: { type: 'string', format: 'date-time' },
        },
      },
      Refund: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 're_9Lm...' }, object: { const: 'refund' }, payment_id: { type: 'string' }, amount: { type: 'integer', description: 'cents' },
          status: { enum: ['pending', 'succeeded', 'failed'] }, reason: { type: 'string' },
          source: { enum: ['glok', 'provider'], description: 'glok: asked through Glok · provider: made in the account dashboard, picked up by webhook or sync' },
          provider_refund_id: { type: 'string' }, created_at: { type: 'string', format: 'date-time' }, updated_at: { type: 'string', format: 'date-time' },
        },
      },
      CreatePayment: {
        type: 'object', required: ['amount', 'customer'],
        properties: {
          method: { enum: ['pix', 'card', 'boleto'], description: 'Omit to let the customer choose on payment_url.' }, amount: { type: 'integer', minimum: 1 }, currency: { const: 'BRL' }, description: { type: 'string' },
          customer: ref('Customer'), card: { type: 'object', properties: { token: { type: 'string' }, installments: { type: 'integer' }, brand: { type: 'string' } } },
          expires_in_minutes: { type: 'integer' }, metadata: { type: 'object', additionalProperties: { type: 'string', maxLength: 500 }, maxProperties: 50, description: 'Up to 50 keys (40 chars) with string values (500 chars); copied to the account when it keeps metadata' }, provider_account_id: { type: 'string' },
        },
      },
      Subscription: {
        type: 'object', description: 'Pix Automático',
        properties: {
          id: { type: 'string', example: 'sub_8Hq...' }, object: { const: 'subscription' }, status: { enum: ['pending', 'active', 'canceled', 'refused', 'expired'] },
          amount: { type: ['integer', 'null'] }, first_amount: { type: 'integer' }, frequency: { enum: ['weekly', 'monthly', 'quarterly', 'semiannually', 'annually'] },
          start_date: { type: 'string', format: 'date' }, next_charge_date: { type: 'string', format: 'date' }, provider: { type: 'string' },
          approval: { type: ['object', 'null'], properties: { qr_code: { type: 'string' }, qr_code_base64: { type: 'string' }, url: { type: 'string' } } },
        },
      },
      CreateSubscription: {
        type: 'object', required: ['customer', 'frequency'],
        properties: {
          customer: ref('Customer'), frequency: { enum: ['weekly', 'monthly', 'quarterly', 'semiannually', 'annually'] }, amount: { type: 'integer' }, first_amount: { type: 'integer' },
          description: { type: 'string' }, start_date: { type: 'string', format: 'date' }, end_date: { type: 'string', format: 'date' }, retry: { type: 'boolean' },
          metadata: { type: 'object' }, provider_account_id: { type: 'string' },
        },
      },
      Dispute: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'dp_2Kd...' }, object: { const: 'dispute' }, kind: { enum: ['med', 'chargeback'] }, status: { enum: ['open', 'under_review', 'won', 'lost', 'canceled'] },
          amount: { type: 'integer' }, reason: { type: 'string' }, due_at: { type: 'string', format: 'date-time' }, payment_id: { type: 'string' }, provider: { type: 'string' },
        },
      },
      Event: { type: 'object', properties: { id: { type: 'string' }, object: { const: 'event' }, type: { type: 'string' }, created: { type: 'integer' }, data: { type: 'object', properties: { object: {} } } } },
    },
  },
  paths: {
    '/payments': {
      post: { summary: 'Create a payment', parameters: [{ name: 'Idempotency-Key', in: 'header', schema: { type: 'string' } }], requestBody: json(ref('CreatePayment')), responses: { 201: ok(ref('Payment'), 'Created') } },
      get: { summary: 'List payments', parameters: ['status', 'method', 'provider', 'q', 'limit', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Payment') }, has_more: { type: 'boolean' } } }) } },
    },
    '/payments/{id}': { get: { summary: 'Retrieve a payment (with attempts, refunds and events)', parameters: idParam, responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/refund': { post: { summary: 'Refund (full or partial). Send Idempotency-Key to retry safely.', parameters: idParam, requestBody: json({ type: 'object', properties: { amount: { type: 'integer' }, reason: { type: 'string' } } }), responses: { 201: ok({ type: 'object', properties: { refund: ref('Refund'), payment: ref('Payment') } }) } } },
    '/payments/{id}/cancel': { post: { summary: 'Cancel a payment nobody paid yet (the Pix QR or boleto stops working)', parameters: idParam, responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/sync': { post: { summary: 'Re-fetch status from the provider', parameters: idParam, responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/simulate': { post: { summary: 'Test mode: mark a payment as paid (Glok Sandbox, Asaas sandbox or Inter sandbox)', parameters: idParam, responses: { 200: ok(ref('Payment')) } } },
    '/payments/{id}/simulate-dispute': { post: { summary: 'Test mode: open a MED/chargeback on a paid sandbox payment', parameters: idParam, responses: { 201: ok(ref('Dispute')) } } },
    '/subscriptions': {
      get: { summary: 'List Pix Automático', parameters: ['status', 'limit', 'starting_after'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Subscription') } } }) } },
      post: { summary: 'Create a Pix Automático (returns the approval QR code)', requestBody: json(ref('CreateSubscription')), responses: { 201: ok(ref('Subscription'), 'Created') } },
    },
    '/subscriptions/{id}': { get: { summary: 'Retrieve a Pix Automático with its cycles', parameters: idParam, responses: { 200: ok(ref('Subscription')) } } },
    '/subscriptions/{id}/charge': { post: { summary: 'Charge one cycle now (variable amount)', parameters: idParam, requestBody: json({ type: 'object', properties: { amount: { type: 'integer' }, due_date: { type: 'string', format: 'date' } } }), responses: { 201: ok(ref('Payment')) } } },
    '/subscriptions/{id}/cancel': { post: { summary: 'Cancel a Pix Automático', parameters: idParam, responses: { 200: ok(ref('Subscription')) } } },
    '/subscriptions/{id}/simulate': { post: { summary: 'Test mode: approve a sandbox Pix Automático', parameters: idParam, responses: { 200: ok(ref('Subscription')) } } },
    '/disputes': { get: { summary: 'List MED and chargebacks', parameters: ['status', 'payment_id'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })), responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Dispute') } } }) } } },
    '/disputes/{id}': { get: { summary: 'Retrieve a dispute', parameters: idParam, responses: { 200: ok(ref('Dispute')) } } },
    '/disputes/{id}/evidence': { post: { summary: 'Send your defense (Stripe, Woovi)', parameters: idParam, requestBody: json({ type: 'object', required: ['text'], properties: { text: { type: 'string' }, urls: { type: 'array', items: { type: 'string' } } } }), responses: { 200: ok(ref('Dispute')) } } },
    '/routing/simulate': { post: { summary: 'Dry-run routing for a method/amount', requestBody: json({ type: 'object', required: ['method', 'amount'], properties: { method: { type: 'string' }, amount: { type: 'integer' }, metadata: { type: 'object' } } }), responses: { 200: ok({ type: 'object' }) } } },
    '/providers': { get: { summary: 'Supported providers and their credential fields', responses: { 200: ok({ type: 'object' }) } } },
    '/provider-accounts': { get: { summary: 'Connected gateway accounts', responses: { 200: ok({ type: 'object' }) } }, post: { summary: 'Connect a gateway account', requestBody: json({ type: 'object' }), responses: { 201: ok({ type: 'object' }) } } },
    '/routing-rules': { get: { summary: 'List routing rules', responses: { 200: ok({ type: 'object' }) } }, post: { summary: 'Create a routing rule', requestBody: json({ type: 'object' }), responses: { 201: ok({ type: 'object' }) } } },
    '/events': { get: { summary: 'Unified event log', responses: { 200: ok({ type: 'object', properties: { data: { type: 'array', items: ref('Event') } } }) } } },
    '/webhook-endpoints': { get: { summary: 'List webhook endpoints', responses: { 200: ok({ type: 'object' }) } }, post: { summary: 'Create a webhook endpoint', requestBody: json({ type: 'object', properties: { url: { type: 'string' }, events: { type: 'array', items: { type: 'string' } } } }), responses: { 201: ok({ type: 'object' }) } } },
    '/analytics/overview': { get: { summary: 'Volume, fees and approval rate by provider', parameters: [{ name: 'days', in: 'query', schema: { type: 'integer' } }], responses: { 200: ok({ type: 'object' }) } } },
    '/reconciliation-runs': { get: { summary: 'List reconciliation runs', responses: { 200: ok({ type: 'object' }) } }, post: { summary: 'Run reconciliation for a period', requestBody: json({ type: 'object', properties: { start: { type: 'string' }, end: { type: 'string' } } }), responses: { 201: ok({ type: 'object' }) } } },
  },
}
