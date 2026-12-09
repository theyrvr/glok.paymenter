import assert from 'node:assert/strict'
import test from 'node:test'
import { submitPasswordEmail } from '../server/lib/password-email.js'

test('submission failure is generic and reports no provider error or message', async () => {
  const message = { to: 'person@example.invalid', subject: 'Subject', text: 'secret-token' }
  let calls = 0
  let reportArguments: unknown[] = []
  await submitPasswordEmail(message, async (sent) => {
    assert.deepEqual(sent, message)
    throw new Error('secret-token person@example.invalid')
  }, (...args: unknown[]) => {
    calls++
    reportArguments = args
  })
  assert.equal(calls, 1)
  assert.deepEqual(reportArguments, [])
})

test('successful submission is not reported, and reporting failures are contained', async () => {
  const message = { to: 'person@example.invalid', subject: 'Subject', text: 'secret-token' }
  let reports = 0
  await submitPasswordEmail(message, async () => {}, () => { reports++ })
  assert.equal(reports, 0)
  await assert.doesNotReject(submitPasswordEmail(message, async () => { throw new Error('SMTP') }, () => { throw new Error('reporter') }))
})
