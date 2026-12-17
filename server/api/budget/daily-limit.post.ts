import { Type } from '@google/genai'
import type { DailyLimitRecommendation, PlannedExpense } from '~/types/finance'
import { requireAuthUser } from '~/server/utils/auth'
import { generateJsonWithFallback, getGeminiClient } from '~/server/utils/gemini'
import { enforceRateLimit } from '~/server/utils/rateLimit'
import { getLiveExchangeRates } from '~/server/utils/rates'
import { PROMPT_INJECTION_GUARD, wrapExternalData } from '~/server/utils/validation'
import { getTxAmountUah } from '~/utils/currency'
import {
  computeDailySpentStats,
  DEFAULT_DAILY_WEEKLY_LIMIT_UAH,
  resolveExcludePlannedFromDaily,
} from '~/utils/dailyBudget'
import { formatNumbersInText } from '~/utils/format'

function roundToHundred(val: number): number {
  return Math.max(500, Math.round(val / 100) * 100)
}

function fmtSpace(val: number): string {
  return Math.round(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

export default defineEventHandler(async (event): Promise<DailyLimitRecommendation> => {
  const { userId, client } = await requireAuthUser(event)
  enforceRateLimit(event, userId, { bucket: 'daily-limit', maxRequests: 8, windowMs: 60_000 })

  const body = await readBody<{
    dailyCategories?: string[] | null
    excludePlannedFromDaily?: boolean
  }>(event).catch(() => ({} as { dailyCategories?: string[] | null; excludePlannedFromDaily?: boolean }))

  const now = new Date()
  const cutoff30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`

  const [txRes, catRes, planRes, setRes, rates] = await Promise.all([
    client.from('transactions').select('*').eq('user_id', userId).gte('occurred_at', cutoff30),
    client.from('categories').select('id, name, type').eq('user_id', userId),
    client.from('planned_expenses').select('id, month, linked_tag').eq('user_id', userId).in('month', [prevMonthKey, currentMonthKey]),
    client.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
    getLiveExchangeRates(),
  ])

  const settings = setRes.data
  const categories = (catRes.data || []) as Array<{ id: string; name: string; type?: string }>
  const plannedExpenses = (!planRes.error ? (planRes.data || []) : []) as Array<Pick<PlannedExpense, 'month' | 'linked_tag'>>
  const txs = txRes.data || []

  const effectiveDailyCategoriesInput = body?.dailyCategories !== undefined
    ? (Array.isArray(body.dailyCategories) ? body.dailyCategories.filter(x => typeof x === 'string').slice(0, 50) : null)
    : (Array.isArray(settings?.daily_categories) ? settings.daily_categories : null)

  const excludePlanned = typeof body?.excludePlannedFromDaily === 'boolean'
    ? body.excludePlannedFromDaily
    : resolveExcludePlannedFromDaily(settings)

  const stats = computeDailySpentStats({
    transactions: txs,
    categories,
    plannedExpenses,
    dailyCategories: effectiveDailyCategoriesInput,
    excludePlannedFromDaily: excludePlanned,
    getTxUah: (tx: any) => getTxAmountUah(tx, rates),
    refDate: now,
  })

  const includedCategoryNames = stats.resolvedCategories.map(c => c.name)
  const deterministicWeekly = stats.avgWeeklyDailySpend30dUah > 0
    ? roundToHundred(stats.avgWeeklyDailySpend30dUah * 0.95)
    : DEFAULT_DAILY_WEEKLY_LIMIT_UAH

  const persistDailyLimit = async (weeklyLimitUah: number) => {
    const patch: Record<string, any> = {
      user_id: userId,
      daily_weekly_limit: weeklyLimitUah,
      exclude_planned_from_daily: excludePlanned,
      ...(effectiveDailyCategoriesInput !== null ? { daily_categories: effectiveDailyCategoriesInput } : {}),
    }
    const { error } = await client.from('user_settings').upsert(patch, { onConflict: 'user_id' })
    if (error && !/daily_weekly_limit|daily_categories|exclude_planned_from_daily/i.test(String(error.message || ''))) {
      throw error
    }
  }

  const buildFallbackResult = (modelUsed: string): DailyLimitRecommendation => {
    const rationale = stats.avgWeeklyDailySpend30dUah > 0
      ? `За останні ${stats.last30dDaysCovered} дн. середні щоденні витрати склали ${fmtSpace(stats.avgWeeklyDailySpend30dUah)} ₴/тижд. — виставлено комфортну стелю ${fmtSpace(deterministicWeekly)} ₴/тижд. без урахування планів і разових покупок.`
      : `Поки замало щоденних витрат за 30 дн., тому встановлено базовий орієнтир ${fmtSpace(deterministicWeekly)} ₴/тижд.`

    return {
      recommendedWeeklyLimitUah: deterministicWeekly,
      recommendedDailyLimitUah: Math.round(deterministicWeekly / 7),
      avgWeeklyDailySpend30dUah: stats.avgWeeklyDailySpend30dUah,
      totalDailySpend30dUah: stats.last30dDailySpentUah,
      daysAnalyzed: stats.last30dDaysCovered,
      includedCategories: includedCategoryNames,
      excludedTransactionsCount: stats.excludedCount30d,
      rationale: formatNumbersInText(rationale),
      modelUsed,
    }
  }

  const gemini = getGeminiClient()
  if (!gemini || stats.last30dDailySpentUah <= 0) {
    const fallback = buildFallbackResult('strict-math')
    await persistDailyLimit(fallback.recommendedWeeklyLimitUah)
    return fallback
  }

  const minAllowed = Math.max(500, Math.round((stats.avgWeeklyDailySpend30dUah * 0.75) / 100) * 100)
  const maxAllowed = Math.max(minAllowed, Math.round((stats.avgWeeklyDailySpend30dUah * 1.1) / 100) * 100)

  const schema = {
    type: Type.OBJECT,
    properties: {
      recommendedWeeklyLimitUah: {
        type: Type.NUMBER,
        description: `Рекомендований тижневий ліміт у гривнях виключно на щоденні категорії (у межах ${minAllowed}..${maxAllowed}, кратний 100).`,
      },
      rationale: {
        type: Type.STRING,
        description: 'Одне коротке живе речення українською на «ти» про те, як пораховано тижневий ліміт.',
      },
    },
    required: ['recommendedWeeklyLimitUah', 'rationale'],
  }

  const prompt = `Порахуй реалістичний тижневий ліміт (Safe-to-Spend) ВИКЛЮЧНО для щоденного життя (їжа, кава, транспорт, дрібниці) на основі реальних витрат за останні ${stats.last30dDaysCovered} днів.
У статистиці ВЖЕ ВИКЛЮЧЕНО оренду, комуналку, борги, подарунки, конверти плану та разові покупки — не додавай їх!

ДАНІ ЗА ОСТАННІ ${stats.last30dDaysCovered} ДНІВ (тільки обрані щоденні категорії):
- Усього витрачено: ${fmtSpace(stats.last30dDailySpentUah)} ₴
- Середній тижневий темп: ${fmtSpace(stats.avgWeeklyDailySpend30dUah)} ₴/тижд. (~${fmtSpace(Math.round(stats.avgWeeklyDailySpend30dUah / 7))} ₴/день)
- Виключено планових/разових/нещоденних операцій: ${stats.excludedCount30d}
- Допустимий діапазон рекомендації: від ${fmtSpace(minAllowed)} ₴ до ${fmtSpace(maxAllowed)} ₴ на тиждень (кратно 100 ₴).

Розбивка по обраних категоріях:
${wrapExternalData(JSON.stringify({
  includedCategories: includedCategoryNames,
  last30dByCategory: stats.last30dByCategory,
}), 2500)}

${PROMPT_INJECTION_GUARD}`

  try {
    const res = await generateJsonWithFallback({
      preferredModel: 'gemini-2.5-flash',
      systemInstruction: 'Ти — практичний фінансовий помічник у додатку «Фінка». Рахуєш виключно щоденний тижневий ліміт без води, без роздування сум і строго у вказаному діапазоні.',
      contents: prompt,
      schema,
      temperature: 0.2,
    })

    const parsed = JSON.parse(res.text || '{}')
    const rawRec = Number(parsed?.recommendedWeeklyLimitUah)
    const clampedWeekly = Number.isFinite(rawRec) && rawRec > 0
      ? roundToHundred(Math.min(maxAllowed, Math.max(minAllowed, rawRec)))
      : deterministicWeekly

    await persistDailyLimit(clampedWeekly)

    const rationale = typeof parsed?.rationale === 'string' && parsed.rationale.trim()
      ? formatNumbersInText(parsed.rationale.trim())
      : buildFallbackResult(res.modelUsed).rationale

    return {
      recommendedWeeklyLimitUah: clampedWeekly,
      recommendedDailyLimitUah: Math.round(clampedWeekly / 7),
      avgWeeklyDailySpend30dUah: stats.avgWeeklyDailySpend30dUah,
      totalDailySpend30dUah: stats.last30dDailySpentUah,
      daysAnalyzed: stats.last30dDaysCovered,
      includedCategories: includedCategoryNames,
      excludedTransactionsCount: stats.excludedCount30d,
      rationale,
      modelUsed: res.modelUsed,
    }
  }
  catch {
    const fallback = buildFallbackResult('strict-math')
    await persistDailyLimit(fallback.recommendedWeeklyLimitUah)
    return fallback
  }
})
