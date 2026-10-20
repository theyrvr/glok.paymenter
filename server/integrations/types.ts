import type { EventType } from '../services/events.js'

/** What an integration sends, read when it is sent: the payment as the API shows it, with its customer */
export interface IntegrationPayment {
  id: string
  mode: 'test' | 'live'
  method: 'pix' | 'card' | 'boleto' | null
  status: string
  amount: number
  amount_refunded: number | null
  fee: number | null
  net: number | null
  description: string | null
  customer: { id: string; name: string; email: string | null; document: string | null; phone: string | null } | null
  subscription_id: string | null
  tracking: Record<string, string> | null
  paid_at: string | null
  created_at: string
  updated_at: string
  /** Buyer's IP and browser, when the sale was made through SuyPay's payment page */
  client?: { ip?: string | null; user_agent?: string | null }
}

export interface CredentialField { key: string; label: string; help?: string; secret?: boolean; optional?: boolean }

export type SendResult =
  | { status: 'sent'; code: number; body: string }
  /** Nothing to send for this event (Meta: only approved sales) or the integration refuses it as is */
  | { status: 'skipped'; reason: string }

export interface IntegrationKind {
  id: string
  name: string
  description: string
  /** Where the merchant gets the credentials */
  help: string
  credentialFields: CredentialField[]
  /** Events that make it send */
  events: EventType[]
  /** A 4xx means the request is wrong: retrying won't help. 429 and 5xx are retried. */
  send(credentials: Record<string, string>, payment: IntegrationPayment, event: EventType, opts: { test?: boolean }): Promise<SendResult>
  /** Optional check when connecting */
  verify?(credentials: Record<string, string>): Promise<void>
}
