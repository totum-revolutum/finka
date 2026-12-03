import type { CurrencyCode, ExchangeRates } from '~/types/finance'
import {
  convertCurrency,
  DEFAULT_EXCHANGE_RATES,
  getRateToUahFromRates,
  getTxAmountUah,
  toUAH,
} from '~/utils/currency'

export function useRates() {
  const rates = useState<ExchangeRates>('finka-exchange-rates', () => DEFAULT_EXCHANGE_RATES)
  const loading = useState<boolean>('finka-rates-loading', () => false)
  const loadedOnce = useState<boolean>('finka-rates-loaded', () => false)

  async function fetchRates(force = false) {
    if (loadedOnce.value && !force) return rates.value
    loading.value = true
    try {
      const data = await $fetch<ExchangeRates>('/api/rates')
      if (data?.USD?.nbu) {
        rates.value = data
        loadedOnce.value = true
      }
    }
    catch {
      // keep fallback rates gracefully
    }
    finally {
      loading.value = false
    }
    return rates.value
  }

  function getRateToUah(currency: CurrencyCode | string): number {
    return getRateToUahFromRates(currency, rates.value)
  }

  function toUah(amount: number, currency: CurrencyCode | string): number {
    return toUAH(amount, currency, rates.value)
  }

  function txToUah(tx: { amount?: number; currency?: string | null; amount_uah?: number; exchange_rate?: number }): number {
    return getTxAmountUah(tx, rates.value)
  }

  function convert(amount: number, fromCurrency: CurrencyCode | string, toCurrency: CurrencyCode | string): number {
    return convertCurrency(amount, fromCurrency, toCurrency, rates.value)
  }

  function fromUah(amountUah: number, targetCurrency: 'USD' | 'EUR'): number {
    const rate = getRateToUah(targetCurrency)
    if (!rate) return 0
    return Number((amountUah / rate).toFixed(2))
  }

  return {
    rates,
    loading,
    fetchRates,
    getRateToUah,
    toUah,
    txToUah,
    convert,
    fromUah,
  }
}
