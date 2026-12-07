import type { ExchangeRates } from '~/types/finance'

const CACHE_TTL_MS = 30 * 60 * 1000 // 30 minutes server-side memory cache

let cachedRates: ExchangeRates | null = null
let cachedAt = 0

interface MonoRateItem {
  currencyCodeA: number
  currencyCodeB: number
  date: number
  rateBuy?: number
  rateSell?: number
  rateCross?: number
}

interface NbuRateItem {
  cc: string
  rate: number
  exchangedate: string
}

const DEFAULT_FALLBACK: ExchangeRates = {
  USD: { buy: 41.2, sell: 41.7, nbu: 41.45 },
  EUR: { buy: 44.3, sell: 45.0, nbu: 44.65 },
  GBP: { buy: 52.0, sell: 53.0, nbu: 52.5 },
  PLN: { buy: 10.2, sell: 10.6, nbu: 10.4 },
  source: 'fallback',
  updatedAt: new Date().toISOString(),
}

async function fetchMonoRates(): Promise<MonoRateItem[]> {
  return await $fetch<MonoRateItem[]>(
    'https://api.monobank.ua/bank/currency',
    {
      timeout: 5000,
      headers: { Accept: 'application/json' },
    },
  )
}

async function fetchNbuRates(): Promise<Record<string, number>> {
  const data = await $fetch<NbuRateItem[]>(
    'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json',
    {
      timeout: 5000,
      headers: { Accept: 'application/json' },
    },
  )
  const map: Record<string, number> = {}
  for (const item of data || []) {
    if (item?.cc && typeof item.rate === 'number' && Number.isFinite(item.rate) && item.rate > 0) {
      map[item.cc.toUpperCase()] = Number(item.rate.toFixed(4))
    }
  }
  return map
}

/**
 * Free live USD/EUR/GBP/PLN -> UAH exchange rates service:
 * 1. Primary: Monobank Public API (840/980 USD, 978/980 EUR) — uses rateSell for conversions.
 * 2. Fallback: NBU Official Public API if Monobank fails or returns 429 Too Many Requests.
 * 3. Server in-memory cache with 30-minute TTL; preserves last cached live rates if offline.
 */
export async function getLiveExchangeRates(): Promise<ExchangeRates> {
  const now = Date.now()
  if (cachedRates && now - cachedAt < CACHE_TTL_MS) {
    return cachedRates
  }

  const UAH_ISO = 980
  let monoList: MonoRateItem[] = []
  let nbuMap: Record<string, number> = {}

  // 1. Try Monobank Public API first
  try {
    const res = await fetchMonoRates()
    if (Array.isArray(res) && res.length > 0) {
      monoList = res
    }
  }
  catch {
    // Monobank failed or returned 429 -> fall back to NBU below
  }

  const findMono = (codeA: number) =>
    monoList.find(m => m.currencyCodeA === codeA && m.currencyCodeB === UAH_ISO)

  const monoUsd = findMono(840)
  const monoEur = findMono(978)
  const hasMonoPrimary = Boolean((monoUsd?.rateSell || monoUsd?.rateCross) && (monoEur?.rateSell || monoEur?.rateCross))

  // 2. Fallback to NBU Public API if Monobank failed / 429 / missing primary pairs
  if (!hasMonoPrimary) {
    try {
      nbuMap = await fetchNbuRates()
    }
    catch {
      // NBU also unreachable
    }
  }

  const hasNbuPrimary = Boolean(nbuMap.USD && nbuMap.EUR)

  // 3. If both live sources failed, preserve last cached live rates (offline resilience)
  if (!hasMonoPrimary && !hasNbuPrimary) {
    if (cachedRates) {
      return cachedRates
    }
    return {
      ...DEFAULT_FALLBACK,
      updatedAt: new Date().toISOString(),
    }
  }

  const fallbackRef = cachedRates || DEFAULT_FALLBACK

  const buildPair = (code: 'USD' | 'EUR' | 'GBP' | 'PLN', isoNum: number) => {
    const mono = findMono(isoNum)
    const nbu = nbuMap[code]
    const fb = fallbackRef[code]

    const buy = mono?.rateBuy ?? mono?.rateCross ?? nbu ?? fb.buy
    const sell = mono?.rateSell ?? mono?.rateCross ?? nbu ?? fb.sell
    const official = nbu ?? mono?.rateSell ?? mono?.rateCross ?? Number(((buy + sell) / 2).toFixed(2))

    return {
      buy: Number(buy.toFixed(2)),
      sell: Number(sell.toFixed(2)),
      nbu: Number(official.toFixed(2)),
    }
  }

  const result: ExchangeRates = {
    USD: buildPair('USD', 840),
    EUR: buildPair('EUR', 978),
    GBP: buildPair('GBP', 826),
    PLN: buildPair('PLN', 985),
    source: hasMonoPrimary ? 'monobank' : 'nbu',
    updatedAt: new Date().toISOString(),
  }

  cachedRates = result
  cachedAt = now
  return result
}
