import type { TransactionSql } from 'postgres'
import { id } from '../lib/ids.js'

type AuditInput = {
  action: string
  actorUserId: string | null
  targetType?: string | null
  targetId?: string | null
  detail?: Record<string, string | number | boolean | null | undefined>
}

/** Store IDs and operational facts, never credentials, raw webhook bodies or payer data. */
export async function auditPlatform(tx: TransactionSql, input: AuditInput) {
  await tx`
    insert into platform_audit_log (id, action, actor_user_id, target_type, target_id, detail)
    values (${id('paud')}, ${input.action}, ${input.actorUserId}, ${input.targetType ?? null}, ${input.targetId ?? null}, ${tx.json(input.detail ?? {})})`
}
