import { createHash } from 'node:crypto'

export function normalizeTxDescriptionServer(description: string): string {
  return (description || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function computeTxHashServer(input: {
  date: string
  amount: number
  currency: string
  description: string
}): string {
  const datePart = (input.date || '').slice(0, 10)
  const amountPart = Math.abs(Number(input.amount) || 0).toFixed(2)
  const currencyPart = (input.currency || 'UAH').toUpperCase().trim()
  const descPart = normalizeTxDescriptionServer(input.description)
  const payload = `${datePart}|${amountPart}|${currencyPart}|${descPart}`
  return createHash('sha256').update(payload, 'utf8').digest('hex')
}
