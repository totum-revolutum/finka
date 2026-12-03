/**
 * Deterministic SHA-256 transaction hash for deduplication.
 * Formula: SHA-256(YYYY-MM-DD | amount(2dp) | CURRENCY | normalized_description)
 * Uses Web Crypto API in the browser; identical normalization is shared with server routes.
 */
export function normalizeTxDescription(description: string): string {
  return (description || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildTxHashPayload(input: {
  date: string
  amount: number
  currency: string
  description: string
}): string {
  const datePart = (input.date || '').slice(0, 10)
  const amountPart = Math.abs(Number(input.amount) || 0).toFixed(2)
  const currencyPart = (input.currency || 'UAH').toUpperCase().trim()
  const descPart = normalizeTxDescription(input.description)
  return `${datePart}|${amountPart}|${currencyPart}|${descPart}`
}

export async function computeTxHashClient(input: {
  date: string
  amount: number
  currency: string
  description: string
}): Promise<string> {
  const payload = buildTxHashPayload(input)
  const data = new TextEncoder().encode(payload)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
}
