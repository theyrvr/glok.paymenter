import assert from 'node:assert/strict'
import test from 'node:test'
import { sendTransactionalEmail } from '../server/lib/transactional-email.js'

test('rejects unsafe addresses and headers before connecting', async () => {
  await assert.rejects(sendTransactionalEmail({ to: 'a@example.com\r\nBcc: b@example.com', subject: 'Hi', text: 'x' }), /Invalid transactional email/)
  await assert.rejects(sendTransactionalEmail({ to: 'a@example.com', subject: 'Hi\r\nBcc: b@example.com', text: 'x' }), /Invalid transactional email/)
  await assert.rejects(sendTransactionalEmail({ to: 'a@example.com', subject: 'Hi', text: 'x'.repeat(1024 * 1024 + 1) }), /too large/)
})

test('fails closed for incomplete configuration without loading an SMTP library', async () => {
  const original = process.env.OCI_EMAIL_SMTP_HOST
  try {
    delete process.env.OCI_EMAIL_SMTP_HOST
    await assert.rejects(sendTransactionalEmail({ to: 'a@example.com', subject: 'Hi', text: 'x' }), /not configured/)
  } finally {
    if (original === undefined) delete process.env.OCI_EMAIL_SMTP_HOST
    else process.env.OCI_EMAIL_SMTP_HOST = original
  }
})
