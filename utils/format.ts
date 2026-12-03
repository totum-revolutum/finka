import type { CurrencyCode } from '~/types/finance'

const CURRENCY_SYMBOLS: Record<string, string> = {
  UAH: '₴',
  USD: '$',
  EUR: '€',
  GBP: '£',
  PLN: 'zł',
  USDT: 'USDT',
}

export function formatMoney(
  value: number,
  currency: CurrencyCode | string = 'UAH',
  options: { compact?: boolean; showSign?: boolean; decimals?: number } = {},
): string {
  const num = Number(value) || 0
  const decimals = options.decimals ?? (Math.abs(num) >= 1000 ? 0 : 2)
  const sign = options.showSign && num > 0 ? '+' : ''
  const formatted = new Intl.NumberFormat('uk-UA', {
    minimumFractionDigits: options.compact ? 0 : decimals,
    maximumFractionDigits: decimals,
    notation: options.compact ? 'compact' : 'standard',
  }).format(num)

  const symbol = CURRENCY_SYMBOLS[currency] || currency
  if (currency === 'USD' || currency === 'EUR' || currency === 'GBP') {
    return `${sign}${symbol}${formatted}`
  }
  return `${sign}${formatted} ${symbol}`
}

export function formatDateUk(isoDate: string, withTime = false): string {
  if (!isoDate) return ''
  const d = new Date(isoDate)
  if (Number.isNaN(d.getTime())) return isoDate
  return new Intl.DateTimeFormat('uk-UA', {
    day: '2-digit',
    month: 'short',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d)
}

export function toIsoDateOnly(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Returns Monday (start) and Sunday (end) of the ISO week containing `refDate`.
 */
export function getWeekRange(refDate: Date = new Date()): { start: string; end: string; startDate: Date; endDate: Date } {
  const d = new Date(refDate)
  d.setHours(0, 0, 0, 0)
  const day = d.getDay() // 0 = Sun, 1 = Mon, ...
  const diffToMonday = day === 0 ? -6 : 1 - day
  const startDate = new Date(d)
  startDate.setDate(d.getDate() + diffToMonday)

  const endDate = new Date(startDate)
  endDate.setDate(startDate.getDate() + 6)
  endDate.setHours(23, 59, 59, 999)

  return {
    start: toIsoDateOnly(startDate),
    end: toIsoDateOnly(endDate),
    startDate,
    endDate,
  }
}

export function getMonthRange(refDate: Date = new Date()): { start: string; end: string; daysInMonth: number; daysRemainingInclusive: number } {
  const y = refDate.getFullYear()
  const m = refDate.getMonth()
  const startDate = new Date(y, m, 1)
  const endDate = new Date(y, m + 1, 0)
  const daysInMonth = endDate.getDate()
  const todayDay = refDate.getDate()
  const daysRemainingInclusive = Math.max(1, daysInMonth - todayDay + 1)

  return {
    start: toIsoDateOnly(startDate),
    end: toIsoDateOnly(endDate),
    daysInMonth,
    daysRemainingInclusive,
  }
}

export function getDaysRemainingInWeekInclusive(refDate: Date = new Date()): number {
  const day = refDate.getDay() // 0 = Sun, 1 = Mon .. 6 = Sat
  return day === 0 ? 1 : 8 - day
}

export function formatWeekLabel(weekStart: string, weekEnd: string): string {
  return `${formatDateUk(weekStart)} — ${formatDateUk(weekEnd)}`
}

export function getRecentWeeks(count = 6): Array<{ start: string; end: string; label: string }> {
  const weeks: Array<{ start: string; end: string; label: string }> = []
  const now = new Date()
  for (let i = 0; i < count; i++) {
    const d = new Date(now)
    d.setDate(now.getDate() - i * 7)
    const range = getWeekRange(d)
    const prefix = i === 0 ? 'Цей тиждень: ' : i === 1 ? 'Минулий тиждень: ' : ''
    weeks.push({
      start: range.start,
      end: range.end,
      label: `${prefix}${formatWeekLabel(range.start, range.end)}`,
    })
  }
  return weeks
}

/**
 * Inserts space thousand separators into unformatted numbers inside AI prose
 * (e.g. "43311 ₴" -> "43 311 ₴", "6468" -> "6 468"), while leaving ISO dates,
 * DD.MM.YYYY dates, and standalone 4-digit years (e.g. 2026) untouched.
 */
export function formatNumbersInText(text: string): string {
  if (!text) return ''
  // Match numbers of 4+ digits (optionally with decimals), not already part of a date or decimal
  return text.replace(
    /(?<![\d.\-/])\d{4,}(?:[.,]\d+)?(?![\d.\-/])/g,
    (match, offset, full) => {
      const [intPart, decPart] = match.split(/([.,]\d+)$/)
      // Avoid formatting standalone calendar years like 2025/2026 unless followed by currency/rate
      if (intPart.length === 4 && /^(?:19|20)\d{2}$/.test(intPart)) {
        const after = full.slice(offset + match.length, offset + match.length + 8)
        if (!/^\s*(?:₴|грн|\$|€|USD|EUR|\/день|\/міс)/i.test(after)) {
          return match
        }
      }
      const spaced = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
      return decPart ? `${spaced}${decPart}` : spaced
    },
  )
}

/**
 * Allows only safe http: / https: URLs for <a :href> and <img :src> bindings (blocks javascript: / data: XSS).
 */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2048) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.toString()
  }
  catch {
    return null
  }
}
