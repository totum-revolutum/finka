import type { CurrencyCode, ExchangeRates } from '~/types/finance'

const FALLBACK_RATES: ExchangeRates = {
  USD: { buy: 41.2, sell: 41.7, nbu: 41.45 },
  EUR: { buy: 44.3, sell: 45.0, nbu: 44.65 },
  GBP: { buy: 52.0, sell: 53.0, nbu: 52.5 },
  PLN: { buy: 10.2, sell: 10.6, nbu: 10.4 },
  source: 'fallback',
  updatedAt: new Date().toISOString(),
}

export function useRates() {
  const rates = useState<ExchangeRates>('finka-exchange-rates', () => FALLBACK_RATES)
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
    const code = currency.toUpperCase()
    if (code === 'UAH') return 1
    if (code === 'USDT' || code === 'USD') return rates.value.USD.nbu || rates.value.USD.sell
    if (code === 'EUR') return rates.value.EUR.nbu || rates.value.EUR.sell
    if (code === 'GBP') return rates.value.GBP.nbu || rates.value.GBP.sell
    if (code === 'PLN') return rates.value.PLN.nbu || rates.value.PLN.sell
    return 1
  }

  function toUah(amount: number, currency: CurrencyCode | string): number {
    return Number((amount * getRateToUah(currency)).toFixed(2))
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
    fromUah,
  }
}
