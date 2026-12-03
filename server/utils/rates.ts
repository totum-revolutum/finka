import type { ExchangeRates } from '~/types/finance'

const CACHE_TTL_MS = 10 * 60 * 1000 // 10 minutes in-memory cache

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

async function fetchNbuRates(): Promise<Record<string, number>> {
  const data = await $fetch<NbuRateItem[]>(
    'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json',
    { timeout: 6000 },
  )
  const map: Record<string, number> = {}
  for (const item of data || []) {
    if (item?.cc && typeof item.rate === 'number') {
      map[item.cc.toUpperCase()] = Number(item.rate.toFixed(4))
    }
  }
  return map
}

async function fetchMonoRates(): Promise<MonoRateItem[]> {
  return await $fetch<MonoRateItem[]>(
    'https://api.monobank.ua/bank/currency',
    { timeout: 6000 },
  )
}

export async function getLiveExchangeRates(): Promise<ExchangeRates> {
  const now = Date.now()
  if (cachedRates && now - cachedAt < CACHE_TTL_MS) {
    return cachedRates
  }

  let nbuMap: Record<string, number> = {}
  let monoList: MonoRateItem[] = []

  const [nbuRes, monoRes] = await Promise.allSettled([
    fetchNbuRates(),
    fetchMonoRates(),
  ])

  if (nbuRes.status === 'fulfilled') {
    nbuMap = nbuRes.value
  }
  if (monoRes.status === 'fulfilled' && Array.isArray(monoRes.value)) {
    monoList = monoRes.value
  }

  const UAH_ISO = 980
  const findMono = (codeA: number) =>
    monoList.find(m => m.currencyCodeA === codeA && m.currencyCodeB === UAH_ISO)

  const buildPair = (code: 'USD' | 'EUR' | 'GBP' | 'PLN', isoNum: number) => {
    const mono = findMono(isoNum)
    const nbu = nbuMap[code]
    const fallback = DEFAULT_FALLBACK[code]

    const buy = mono?.rateBuy ?? mono?.rateCross ?? nbu ?? fallback.buy
    const sell = mono?.rateSell ?? mono?.rateCross ?? (nbu ? Number((nbu * 1.008).toFixed(2)) : fallback.sell)
    const official = nbu ?? mono?.rateCross ?? Number(((buy + sell) / 2).toFixed(2))

    return {
      buy: Number(buy.toFixed(2)),
      sell: Number(sell.toFixed(2)),
      nbu: Number(official.toFixed(2)),
    }
  }

  const hasMono = monoList.length > 0
  const hasNbu = Object.keys(nbuMap).length > 0

  const result: ExchangeRates = {
    USD: buildPair('USD', 840),
    EUR: buildPair('EUR', 978),
    GBP: buildPair('GBP', 826),
    PLN: buildPair('PLN', 985),
    source: hasMono ? 'monobank' : hasNbu ? 'nbu' : 'fallback',
    updatedAt: new Date().toISOString(),
  }

  cachedRates = result
  cachedAt = now
  return result
}
