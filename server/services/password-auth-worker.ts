import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { passwordDeliveryHandler, postgresPasswordEligibility, postgresPasswordPreparation } from '../lib/password-auth-delivery.js'
import { passwordQueueKey, postgresPasswordQueue, processPasswordRequest } from '../lib/password-auth-queue.js'
import { sendTransactionalEmail } from '../lib/transactional-email.js'
import { passwordMailLimits, postgresPasswordMailBudget } from '../lib/password-auth-budget.js'
import { postgresPasswordMaintenance, queueAlert } from '../lib/password-auth-maintenance.js'

// Separate process, explicit opt-in, bounded sequential SMTP, no financial job.
export async function runPasswordAuthWorker(): Promise<void> {
  if (process.env.EMAIL_PASSWORD_QUEUE_WORKER_ENABLED !== 'true') throw new Error('Password worker disabled')
  const key = passwordQueueKey()
  const store = postgresPasswordQueue(sql)
  const reserve = postgresPasswordMailBudget(sql, passwordMailLimits())
  const maintenance = postgresPasswordMaintenance(sql)
  const eligible = postgresPasswordEligibility(sql, key)
  const handle = passwordDeliveryHandler(postgresPasswordPreparation(sql, key), async (request, token) => {
    const register = request.kind === 'register'
    const path = register ? '/login/verificar' : '/login/redefinir'
    const url = `${env.panelUrl(path)}#token=${token}`
    await sendTransactionalEmail({
      to: request.email,
      subject: register ? 'Sua conta Sarah' : 'Acesso à sua conta Sarah',
      text: register
        ? `Para confirmar seu e-mail e escolher sua senha, abra: ${url}\nO link vence em 24 horas.`
        : `Para escolher outra senha, abra: ${url}\nO link vence em 30 minutos. Se não pediu isso, ignore esta mensagem.`,
    })
  })
  await maintenance.markAbandoned()
  const alert = queueAlert(await maintenance.stats())
  if (alert) console.error(alert)
  await maintenance.purgeFailed()
  await maintenance.purgeBudget()
  await maintenance.purgeTokens()
  let retries = 0
  let deferred = 0
  for (let i = 0; i < 10; i++) {
    const result = await processPasswordRequest(store, key, eligible, handle, reserve)
    if (result === 'empty') break
    if (result === 'retry') retries++
    if (result === 'deferred') deferred++
  }
  if (retries || deferred) console.error(`[password-worker] attempts_failed=${retries} deferred=${deferred}`)
}
