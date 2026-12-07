import type { CurrencyCode, ExchangeRates } from '~/types/finance'

export const DEFAULT_EXCHANGE_RATES: ExchangeRates = {
  USD: { buy: 41.2, sell: 41.7, nbu: 41.45 },
  EUR: { buy: 44.3, sell: 45.0, nbu: 44.65 },
  GBP: { buy: 52.0, sell: 53.0, nbu: 52.5 },
  PLN: { buy: 10.2, sell: 10.6, nbu: 10.4 },
  source: 'fallback',
  updatedAt: new Date().toISOString(),
}

/**
 * Returns the exchange rate to UAH for a given currency code using live rates.
 */
export function getRateToUahFromRates(
  currency: CurrencyCode | string | null | undefined,
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
): number {
  const code = String(currency || 'UAH').toUpperCase()
  if (code === 'UAH') return 1
  if (code === 'USD' || code === 'USDT') return rates.USD?.sell || rates.USD?.nbu || DEFAULT_EXCHANGE_RATES.USD.sell
  if (code === 'EUR') return rates.EUR?.sell || rates.EUR?.nbu || DEFAULT_EXCHANGE_RATES.EUR.sell
  if (code === 'GBP') return rates.GBP?.sell || rates.GBP?.nbu || DEFAULT_EXCHANGE_RATES.GBP.sell
  if (code === 'PLN') return rates.PLN?.sell || rates.PLN?.nbu || DEFAULT_EXCHANGE_RATES.PLN.sell
  return 1
}

/**
 * Unified conversion helper: converts any amount in UAH/USD/EUR/GBP/PLN/USDT into UAH.
 */
export function toUAH(
  amount: number,
  currency: CurrencyCode | string | null | undefined,
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
): number {
  const num = Number(amount) || 0
  const rate = getRateToUahFromRates(currency, rates)
  return Number((num * rate).toFixed(2))
}

/**
 * Converts an amount from one currency to another via live UAH rates.
 */
export function convertCurrency(
  amount: number,
  fromCurrency: CurrencyCode | string,
  toCurrency: CurrencyCode | string,
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
): number {
  const from = String(fromCurrency || 'UAH').toUpperCase()
  const to = String(toCurrency || 'UAH').toUpperCase()
  const num = Number(amount) || 0
  if (from === to) return Number(num.toFixed(2))
  const uah = toUAH(num, from, rates)
  const targetRate = getRateToUahFromRates(to, rates) || 1
  return Number((uah / targetRate).toFixed(2))
}

/**
 * Safely resolves the UAH equivalent of a transaction:
 * - For UAH: returns tx.amount
 * - For foreign currencies: uses historical tx.amount_uah if a valid rate (> 1.05) was captured;
 *   otherwise converts tx.amount on the fly via toUAH() so no USD/EUR transaction is ever treated as 1:1 UAH.
 */
export function getTxAmountUah(
  tx: { amount?: number | string; currency?: string | null; amount_uah?: number | string; exchange_rate?: number | string },
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
): number {
  const code = String(tx.currency || 'UAH').toUpperCase()
  const amount = Math.abs(Number(tx.amount) || 0)
  const storedUah = Math.abs(Number(tx.amount_uah) || 0)
  const storedRate = Number(tx.exchange_rate) || 0

  if (code === 'UAH') {
    return amount > 0 ? amount : storedUah
  }

  // If historical rate was properly stored (non-UAH rate > 1.05), preserve historical UAH amount
  if (storedUah > 0 && storedRate > 1.05) {
    return storedUah
  }
  // If amount_uah already reflects a converted value (significantly larger than raw foreign amount)
  if (storedUah > 0 && amount > 0 && (storedUah / amount) > 1.05) {
    return storedUah
  }

  // Fallback: convert on the fly at current live rate
  return toUAH(amount, code, rates)
}
