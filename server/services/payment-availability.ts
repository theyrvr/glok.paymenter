// The platform's Asaas account is unavailable. Keep inbound webhooks and
// cancellation paths intact, but do not expose or create new paid checkouts.
// Re-enable only after the account and existing recurring charges are reviewed.
export const PLATFORM_CHECKOUT_PAUSED = true

// Retain historical reconciliation and webhook handling during the BaaS
// removal, but do not provision accounts or route new payments to it.
export const WALLET_BAAS_PAUSED = true
