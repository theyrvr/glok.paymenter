type Message = { to: string; subject: string; text: string }

/**
 * Never return provider failures to the caller: that would disclose whether
 * an address was eligible for mail. The reporter must not receive the error,
 * recipient, token or message. Acceptance by SMTP is not proof of delivery.
 */
export async function submitPasswordEmail(
  message: Message,
  submit: (message: Message) => Promise<void>,
  reportFailure: () => void,
): Promise<void> {
  try {
    await submit(message)
  } catch {
    try { reportFailure() } catch { /* Reporting must not disclose eligibility either. */ }
  }
}
