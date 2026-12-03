import { Type } from '@google/genai'
import type { PortfolioAdvice } from '~/types/finance'
import { requireAuthUser } from '~/server/utils/auth'
import { buildFinancialSnapshot } from '~/server/utils/financialSnapshot'
import { FINANCE_COACH_SYSTEM_INSTRUCTION, generateJsonWithFallback, getGeminiClient } from '~/server/utils/gemini'
import { enforceRateLimit } from '~/server/utils/rateLimit'
import { wrapExternalData } from '~/server/utils/validation'

export default defineEventHandler(async (event): Promise<PortfolioAdvice> => {
  const { userId, client } = await requireAuthUser(event)
  enforceRateLimit(event, userId, { bucket: 'portfolio-advice', maxRequests: 6, windowMs: 60_000 })

  const [assetsRes, snap] = await Promise.all([
    client.from('assets').select('*').eq('user_id', userId),
    buildFinancialSnapshot(client, userId),
  ])

  const assets = assetsRes.data || []
  const { rates } = snap

  const rateToUah = (ccy: string) => {
    const code = (ccy || 'UAH').toUpperCase()
    if (code === 'UAH') return 1
    if (code === 'USD' || code === 'USDT') return rates.USD.nbu
    if (code === 'EUR') return rates.EUR.nbu
    if (code === 'GBP') return rates.GBP.nbu
    if (code === 'PLN') return rates.PLN.nbu
    return 1
  }

  const portfolioItems = assets.map((a: any) => {
    const valueNative = Number(a.quantity) * Number(a.current_price)
    const valueUah = Number((valueNative * rateToUah(a.currency)).toFixed(2))
    return {
      type: a.asset_type,
      ticker: a.ticker || a.currency,
      currency: a.currency,
      valueNative: Number(valueNative.toFixed(2)),
      valueUah,
      yieldPct: a.yield_pct ? Number(a.yield_pct) : null,
      maturityDate: a.maturity_date || null,
    }
  })

  const totalPortfolioUah = portfolioItems.reduce((s: number, i: any) => s + i.valueUah, 0)
  const gemini = getGeminiClient()

  const fallbackAdvice = (): PortfolioAdvice => ({
    summary: snap.realFreeCashUah > 0
      ? `У тебе в портфелі ${Math.round(totalPortfolioUah)} ₴, а після недоторканних ${snap.protectedLifeAndHolidayUah} ₴ на життя й свята та ${snap.mandatoryDebtPaymentsUah} ₴ обов'язкових платежів реально вільно ${snap.realFreeCashUah} ₴.`
      : `У портфелі ${Math.round(totalPortfolioUah)} ₴. Цього місяця після витрат на життя й свята (${snap.protectedLifeAndHolidayUah} ₴) та обов'язкових платежів (${snap.mandatoryDebtPaymentsUah} ₴) вільних грошей на нові покупки валюти чи ОВДП немає — головне спокійно пройти місяць без нових боргів.`,
    currencyOutlook: snap.totalCreditDebtUah > 0
      ? `Курс USD ${rates.USD.buy}/${rates.USD.sell} ₴, але поки висить кредитка під відсоток, вигідніше гасити її, ніж купувати валюту чи ОВДП.`
      : `Курс USD ${rates.USD.buy}/${rates.USD.sell} ₴ (НБУ ${rates.USD.nbu} ₴), EUR ${rates.EUR.buy}/${rates.EUR.sell} ₴.`,
    rebalanceTips: snap.realFreeCashUah > 0
      ? [
          snap.totalCreditDebtUah > 0
            ? `Направ до ${snap.realFreeCashUah} ₴ реального залишку на погашення платної кредитки — це дасть більшу економію, ніж дохідність ОВДП.`
            : `Поділи вільні ${snap.realFreeCashUah} ₴ між валютою (≈$${Math.floor((snap.realFreeCashUah * 0.5) / rates.USD.sell)}) і короткими ОВДП.`,
        ]
      : [
          'Цього місяця не купуй нові активи — бережи кошти на базове життя, свята та обов\'язкові платежі.',
        ],
    freeCashSuggestion: snap.realFreeCashUah > 0
      ? `Реально вільно ${snap.realFreeCashUah} ₴ (усе понад обов'язкові платежі й життя).`
      : 'Вільного залишку після життя й свят зараз 0 ₴ — тримаємо баланс у плюсі.',
    riskLevel: snap.totalCreditDebtUah > 0 ? 'high' : 'medium',
    generatedAt: new Date().toISOString(),
  })

  if (!gemini) return fallbackAdvice()

  const schema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING, description: 'Жива коротка оцінка грошей і портфеля на «ти» (2–3 речення).' },
      currencyOutlook: { type: Type.STRING, description: 'Пряма відповідь: купувати валюту/ОВДП зараз чи ні, з урахуванням realFreeCash і кредиток.' },
      rebalanceTips: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '2–3 конкретні кроки живою мовою (без шаблону «Що зробити:»), суворо в межах realFreeCash.',
      },
      freeCashSuggestion: { type: Type.STRING, description: 'Чітка пропорція в ₴ тільки для realFreeCash (якщо 0 — чесно сказати, що вільної суми цього місяця немає).' },
      riskLevel: { type: Type.STRING, description: 'low, medium або high' },
    },
    required: ['summary', 'currencyOutlook', 'rebalanceTips', 'freeCashSuggestion', 'riskLevel'],
  }

  const prompt = `Проаналізуй мої гроші, борги й активи, спираючись СУВОРО на пораховані бекендом цифри:

- Курс (${rates.source}): USD ${rates.USD.buy}/${rates.USD.sell} (НБУ ${rates.USD.nbu}); EUR ${rates.EUR.buy}/${rates.EUR.sell} (НБУ ${rates.EUR.nbu}).
- Власні кошти на рахунках: ${snap.ownCashUah} ₴
- Недоторканно на життя (${snap.livingExpensesUah} ₴) + свята (${snap.holidayReserveUah} ₴): ${snap.protectedLifeAndHolidayUah} ₴
- Обов'язкові платежі по боргах: ${snap.mandatoryDebtPaymentsUah} ₴
- РЕАЛЬНИЙ вільний залишок (realFreeCash): ${snap.realFreeCashUah} ₴
Зовнішні дані портфеля та боргів:
${wrapExternalData(JSON.stringify({
  creditCardConditions: snap.creditCardConditions,
  installmentsSummary: snap.installmentsSummary,
  portfolioItems,
}), 5000)}

Пиши живою мовою без канцеляриту й без повторюваних префіксів. Ніколи не пропонуй суми більші за realFreeCash (${snap.realFreeCashUah} ₴).`

  try {
    const response = await generateJsonWithFallback({
      systemInstruction: FINANCE_COACH_SYSTEM_INSTRUCTION,
      contents: prompt,
      schema,
      temperature: 0.25,
    })

    const parsed = JSON.parse(response.text || '{}')
    const risk = parsed.riskLevel === 'low' || parsed.riskLevel === 'high' ? parsed.riskLevel : 'medium'

    return {
      summary: parsed.summary || 'Аналіз сформовано.',
      currencyOutlook: parsed.currencyOutlook || '',
      rebalanceTips: Array.isArray(parsed.rebalanceTips) ? parsed.rebalanceTips.slice(0, 3) : [],
      freeCashSuggestion: parsed.freeCashSuggestion || '',
      riskLevel: risk,
      generatedAt: new Date().toISOString(),
    }
  }
  catch {
    return fallbackAdvice()
  }
})
