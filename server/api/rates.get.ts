import { getLiveExchangeRates } from '~/server/utils/rates'

export default defineEventHandler(async () => {
  return await getLiveExchangeRates()
})
