/**
 * Oracle Email Delivery, SMTP over implicit TLS. This module is deliberately not
 * connected to any route. Configure an approved sender and the matching regional
 * endpoint before use; never put SMTP credentials in source control.
 */
export type TransactionalEmail = {
  to: string
  subject: string
  text: string
  html?: string
}

const addressPattern = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/
const oracleHostPattern = /^smtp\.email\.[a-z0-9-]+\.oci\.oraclecloud\.com$/
const maxBodyBytes = 1024 * 1024

function validAddress(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && addressPattern.test(value)
    && !value.includes('..')
}

export async function sendTransactionalEmail({ to, subject, text, html }: TransactionalEmail): Promise<void> {
  if (!validAddress(to) || typeof subject !== 'string' || !subject.trim() || subject.length > 200
    || /[\x00-\x1f\x7f]/.test(subject) || typeof text !== 'string'
    || (html !== undefined && typeof html !== 'string')) {
    throw new Error('Invalid transactional email')
  }
  if (Buffer.byteLength(text, 'utf8') + Buffer.byteLength(html ?? '', 'utf8') > maxBodyBytes) {
    throw new Error('Transactional email is too large')
  }

  const host = process.env.OCI_EMAIL_SMTP_HOST
  const user = process.env.OCI_EMAIL_SMTP_USER
  const pass = process.env.OCI_EMAIL_SMTP_PASSWORD
  const from = process.env.OCI_EMAIL_FROM
  if (!host || !oracleHostPattern.test(host) || !user || !pass || !validAddress(from)
    || user.includes('\0') || pass.includes('\0')) {
    throw new Error('Transactional email is not configured')
  }

  try {
    const { default: nodemailer } = await import('nodemailer')
    const transport = nodemailer.createTransport({
      host, port: 465, secure: true,
      auth: { user, pass },
      authMethod: 'PLAIN',
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    })
    try {
      await transport.sendMail({
        from, to, subject, text, html,
        envelope: { from, to: [to] },
      })
    } finally {
      transport.close()
    }
  } catch {
    // SMTP/library errors may contain addresses, server responses or credentials.
    throw new Error('Transactional email submission failed')
  }
}
