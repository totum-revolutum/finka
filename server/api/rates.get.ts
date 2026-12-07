import { getLiveExchangeRates } from '~/server/utils/rates'

export default defineEventHandler(async () => {
  const rates = await getLiveExchangeRates()
  return {
    ...rates,
    usd: {
      rateBuy: rates.USD.buy,
      rateSell: rates.USD.sell,
      rate: rates.USD.sell,
    },
    eur: {
      rateBuy: rates.EUR.buy,
      rateSell: rates.EUR.sell,
      rate: rates.EUR.sell,
    },
  }
})
