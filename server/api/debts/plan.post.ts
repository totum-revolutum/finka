import { Type } from '@google/genai'
import type { DebtPayoffPlan } from '~/types/finance'
import { requireAuthUser } from '~/server/utils/auth'
import { buildFinancialSnapshot } from '~/server/utils/financialSnapshot'
import { FINANCE_COACH_SYSTEM_INSTRUCTION, generateJsonWithFallback, getGeminiClient } from '~/server/utils/gemini'
import { enforceRateLimit } from '~/server/utils/rateLimit'
import { wrapExternalData } from '~/server/utils/validation'
import { formatNumbersInText } from '~/utils/format'

function fmtSpace(val: number): string {
  return Math.round(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

export default defineEventHandler(async (event): Promise<DebtPayoffPlan> => {
  const { userId, client } = await requireAuthUser(event)
  enforceRateLimit(event, userId, { bucket: 'debt-plan', maxRequests: 6, windowMs: 60_000 })

  const body = await readBody<{ paidKeys?: string[] }>(event).catch(() => ({} as { paidKeys?: string[] }))
  const paidKeys = Array.isArray(body?.paidKeys)
    ? body.paidKeys.filter(k => typeof k === 'string' && k.length <= 80).slice(0, 100)
    : []

  // 1. SINGLE SOURCE OF TRUTH BACKEND MATH BEFORE CALLING GEMINI
  const snap = await buildFinancialSnapshot(client, userId, { paidDeadlineKeys: paidKeys })

  const protectedLifeTotal = snap.protectedLifeAndHolidayUah
  const foodPart = snap.livingExpensesUah
  const holidayAndTreatsPart = snap.holidayReserveUah
  const maxDebtPayment = snap.maxAllowedDebtPaymentUah
  const daysInMonth = Math.max(28, snap.daysInCurrentMonth || 30)

  const unpaidDeadlines = snap.monthlyDeadlines.filter(d => !d.isPaid)
  const paidDeadlines = snap.monthlyDeadlines.filter(d => d.isPaid)
  const graceSaveCard = snap.creditCardConditions.find(c => c.canSaveGraceNow)
  const outOfGraceCards = snap.creditCardConditions
    .filter(c => c.interestOnEveryPurchase)
    .sort((a, b) => b.monthlyRatePct - a.monthlyRatePct)
  const zeroInsts = snap.installmentsSummary.filter(i => i.isZeroInterest)
  const paidInsts = snap.installmentsSummary.filter(i => !i.isZeroInterest)

  const snapshotPayload = {
    ownCashUah: snap.ownCashUah,
    livingExpensesUah: snap.livingExpensesUah,
    holidayReserveUah: snap.holidayReserveUah,
    isDecemberAutoReserve: snap.isDecemberAutoReserve,
    mandatoryPaymentsUah: snap.mandatoryRemainingThisMonthUah,
    mandatoryThisMonthTotalUah: snap.mandatoryThisMonthTotalUah,
    mandatoryPaidThisMonthUah: snap.mandatoryPaidThisMonthUah,
    mandatoryRemainingThisMonthUah: snap.mandatoryRemainingThisMonthUah,
    totalCreditCardDebtUah: snap.totalCreditDebtUah,
    totalInstallmentsDebtUah: snap.totalInstallmentDebtUah,
    realFreeCashUah: snap.currentFreeCashUah,
    currentFreeCashUah: snap.currentFreeCashUah,
    reserveBeforeNextIncomeUah: snap.reserveBeforeNextIncomeUah,
    projectedFreeCashUah: snap.projectedFreeCashUah,
    upcomingGuaranteedIncomeUah: snap.upcomingGuaranteedIncomeUah,
    upcomingExpectedIncomeUah: snap.upcomingExpectedIncomeUah,
    nextGuaranteedIncome: snap.nextGuaranteedIncome,
    maxAllowedDebtPaymentUah: maxDebtPayment,
  }

  // Persist ONLY the clean base monthly living budget (NEVER base + holidayReserve, which caused ×1.25 compounding!)
  const persistToSafeToSpend = async (plan: DebtPayoffPlan): Promise<DebtPayoffPlan> => {
    const clampedDebtBudget = Math.min(
      maxDebtPayment,
      Math.max(snap.mandatoryRemainingThisMonthUah, Math.round(plan.recommendedMonthlyDebtBudgetUah)),
    )
    const extraDebt = Math.max(0, clampedDebtBudget - snap.mandatoryRemainingThisMonthUah)

    // Strictly idempotent: persist the clean base monthly living budget (`foodPart = snap.livingExpensesUah`),
    // never adding holidayReserveUah into monthly_budget_uah.
    const safeBaseMonthlyLife = Math.max(1000, Math.round(foodPart))
    const safeWeeklyLife = Math.round((safeBaseMonthlyLife / daysInMonth) * 7)
    const totalProtectedMonthly = safeBaseMonthlyLife + holidayAndTreatsPart

    await client
      .from('user_settings')
      .upsert(
        {
          user_id: userId,
          monthly_budget_uah: safeBaseMonthlyLife,
          weekly_budget_uah: safeWeeklyLife,
          extra_debt_payment_uah: extraDebt,
        },
        { onConflict: 'user_id' },
      )

    return {
      ...plan,
      summary: formatNumbersInText(plan.summary),
      thisMonthActions: plan.thisMonthActions.map(a => formatNumbersInText(a)),
      interestReductionTips: plan.interestReductionTips.map(t => formatNumbersInText(t)),
      snapshot: snapshotPayload,
      recommendedMonthlyDebtBudgetUah: clampedDebtBudget,
      recommendedLifeBudget: {
        foodAndEssentialsUah: safeBaseMonthlyLife,
        personalAndTreatsUah: holidayAndTreatsPart,
        totalMonthlyUah: totalProtectedMonthly,
        dailySafeToSpendUah: Math.round(safeBaseMonthlyLife / daysInMonth),
      },
    }
  }

  const buildRealisticFallback = (modelLabel: string): DebtPayoffPlan => {
    const actions: string[] = []
    const tips: string[] = []
    const topDebitName = snap.ownCashAccounts[0]?.name || 'дебетової картки'

    // Step 1: Explicit source & deadlines before next income vs from next income
    if (unpaidDeadlines.length > 0) {
      const itemized = unpaidDeadlines
        .slice(0, 4)
        .map(d => `${fmtSpace(d.amountUah)} ₴ на «${d.productName}» (${d.dueDateLabel})`)
        .join(', ')

      if (snap.nextGuaranteedIncome && snap.currentFreeCashUah <= 0) {
        actions.push(
          `Із «${snap.nextGuaranteedIncome.title}» (${snap.nextGuaranteedIncome.expectedDate}, +${fmtSpace(snap.nextGuaranteedIncome.amountUah)} ₴) закрий обов'язкові платежі: ${itemized}.`,
        )
      }
      else {
        actions.push(
          `Із поточного залишку на «${topDebitName}» тримай резерв на найближчі обов'язкові платежі: ${itemized}.`,
        )
      }
    }

    if (graceSaveCard) {
      const src = snap.currentFreeCashUah >= graceSaveCard.graceAmountNeededUah
        ? `Із поточного залишку на «${topDebitName}»`
        : snap.nextGuaranteedIncome
          ? `З «${snap.nextGuaranteedIncome.title}» (${snap.nextGuaranteedIncome.expectedDate})`
          : 'Із вільних власних коштів'
      actions.push(
        `${src} внеси ${fmtSpace(graceSaveCard.graceAmountNeededUah)} ₴ на «${graceSaveCard.label}» до ${graceSaveCard.graceDueDay}-го числа, щоб зберегти пільговий період 0%.`,
      )
    }
    else if (snap.projectedFreeCashUah > 0 && outOfGraceCards[0]) {
      const topCard = outOfGraceCards[0]
      const src = snap.nextGuaranteedIncome
        ? `Після надходження «${snap.nextGuaranteedIncome.title}» (${snap.nextGuaranteedIncome.expectedDate})`
        : `Із поточного залишку на «${topDebitName}»`
      actions.push(
        `${src} направ до ${fmtSpace(snap.projectedFreeCashUah)} ₴ вільного прогнозу на дострокове зменшення боргу по «${topCard.label}» (${topCard.monthlyRatePct}%/міс).`,
      )
    }
    else if (snap.projectedFreeCashUah <= 0) {
      actions.push(
        `Цього місяця після недоторканних ${fmtSpace(protectedLifeTotal)} ₴ на життя й свята та ${fmtSpace(snap.mandatoryRemainingThisMonthUah)} ₴ обов'язкових платежів достроково закрити тіло не вийде — головне закрити всі дедлайни вчасно.`,
      )
    }

    if (outOfGraceCards.length > 0) {
      actions.push(
        `Не оплачуй щоденні покупки карткою «${outOfGraceCards[0].label}» (${outOfGraceCards[0].monthlyRatePct}%/міс поза грейсом) — користуйся дебетовою карткою «${topDebitName}».`,
      )
    }

    if (zeroInsts.length > 0) {
      tips.push(
        `Безвідсоткові розстрочки 0% (${zeroInsts.map(i => `«${i.label}»`).join(', ')}) плати строго за графіком — достроково їх закривати не вигідно.`,
      )
    }
    if (paidInsts.length > 0 || outOfGraceCards.length > 0) {
      tips.push(
        `Усі вільні гроші понад резерв на життя направляй спочатку на найдорожчі продукти під відсоток (${outOfGraceCards[0]?.label || paidInsts[0]?.label}).`,
      )
    }

    return {
      strategyName: snap.projectedFreeCashUah > 0 ? 'План закриття по датах доходів' : 'Захист бюджету й дедлайнів',
      summary: `Зараз на дебетових картках і в готівці ${fmtSpace(snap.ownCashUah)} ₴ (прямо сьогодні вільно ${fmtSpace(snap.currentFreeCashUah)} ₴). До сплати цього місяця залишилося ${fmtSpace(snap.mandatoryRemainingThisMonthUah)} ₴ обов'язкових платежів, а після гарантованих надходжень (+${fmtSpace(snap.upcomingGuaranteedIncomeUah)} ₴) прогноз вільного залишку на кінець місяця — ${fmtSpace(snap.projectedFreeCashUah)} ₴.`,
      estimatedDebtFreeMonths: snap.simulation.avalanche.monthsToDebtFree,
      estimatedInterestSavedUah: snap.simulation.interestSavedVsMinimumUah,
      recommendedMonthlyDebtBudgetUah: maxDebtPayment,
      recommendedLifeBudget: {
        foodAndEssentialsUah: foodPart,
        personalAndTreatsUah: holidayAndTreatsPart,
        totalMonthlyUah: protectedLifeTotal,
        dailySafeToSpendUah: Math.round(foodPart / daysInMonth),
      },
      thisMonthActions: actions.slice(0, 4),
      interestReductionTips: tips.slice(0, 2),
      priorityOrder: [],
      savingsOpportunities: [],
      modelUsed: modelLabel,
      generatedAt: new Date().toISOString(),
    }
  }

  const gemini = getGeminiClient()
  if (!gemini) {
    return await persistToSafeToSpend(buildRealisticFallback('strict-math'))
  }

  const schema = {
    type: Type.OBJECT,
    properties: {
      strategyName: { type: Type.STRING, description: 'Коротка назва плану (3–6 слів)' },
      summary: {
        type: Type.STRING,
        description: '2–3 живі речення: чітко розділи власні гроші зараз, вільно прямо сьогодні та прогноз після зарплат, і скільки ще треба закрити обовʼязкових платежів цього місяця.',
      },
      thisMonthActions: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '3–4 конкретні кроки з ТОЧНИМ джерелом грошей (напр. «Із поточного залишку на ...», «З авансу 15 грудня...») та КОНКРЕТНОЮ розшифровкою продуктів і сум із графіка дедлайнів.',
      },
      interestReductionTips: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '2 короткі поради, які чітко розділяють 0% розстрочки (строго за графіком) та платні кредитки/розстрочки під % (гасимо першими після резерву на життя).',
      },
    },
    required: ['strategyName', 'summary', 'thisMonthActions', 'interestReductionTips'],
  }

  const deadlinesPayload = snap.monthlyDeadlines.map(d => ({
    dueDate: d.dueDateLabel,
    dueDateIso: d.dueDateIso,
    title: d.title,
    product: d.productName,
    amountUah: d.amountUah,
    status: d.isPaid ? 'Оплачено' : 'Очікує оплати',
    ratePct: d.ratePct,
    isZeroInterest: d.isZeroInterest,
  }))

  const prompt = `Склади точний, чесний фінансовий план по боргах на місяць ${snap.currentMonthKey}. Усі цифри пораховані бекендом — суперечити їм ЗАБОРОНЕНО.

ТОЧНА ФІНАНСОВА ВОРОНКА:
- Власні гроші зараз (дебетові картки + готівка): ${fmtSpace(snap.ownCashUah)} ₴
- Недоторканно на життя (${fmtSpace(snap.livingExpensesUah)} ₴) + резерв на свята (${fmtSpace(snap.holidayReserveUah)} ₴${snap.isDecemberAutoReserve ? ', авто +25% на грудень' : ''}): усього ${fmtSpace(protectedLifeTotal)} ₴/міс
- ВІЛЬНО ПРЯМО СЬОГОДНІ (до найближчого гарантованого доходу): ${fmtSpace(snap.currentFreeCashUah)} ₴
- Очікувані гарантовані доходи місяця: +${fmtSpace(snap.upcomingGuaranteedIncomeUah)} ₴ (найближчий: ${snap.nextGuaranteedIncome ? `${snap.nextGuaranteedIncome.title} ${snap.nextGuaranteedIncome.expectedDate} на +${fmtSpace(snap.nextGuaranteedIncome.amountUah)} ₴` : 'немає'})
- Очікуваний можливий бонус (негарантований): +${fmtSpace(snap.upcomingExpectedIncomeUah)} ₴
- ПРОГНОЗ НА КІНЕЦЬ МІСЯЦЯ (після зарплат і всіх обов'язкових платежів): ${fmtSpace(snap.projectedFreeCashUah)} ₴
- Борг по кредитних картках (під %): ${fmtSpace(snap.totalCreditDebtUah)} ₴ (~${fmtSpace(snap.monthlyCreditInterestUah)} ₴/міс відсотків)
- Залишок по розстрочках: ${fmtSpace(snap.totalInstallmentDebtUah)} ₴
- Обов'язкові платежі місяця: усього ${fmtSpace(snap.mandatoryThisMonthTotalUah)} ₴, уже закрито ${fmtSpace(snap.mandatoryPaidThisMonthUah)} ₴, ЗАЛИШИЛОСЯ СПЛАТИТИ ${fmtSpace(snap.mandatoryRemainingThisMonthUah)} ₴ (${unpaidDeadlines.length} платежів; уже оплачено ${paidDeadlines.length})
- МАКСИМУМ на всі борги за весь місяць: ${fmtSpace(maxDebtPayment)} ₴

ЖОРСТКІ ПРАВИЛА ДЛЯ ТЕКСТУ КРОКІВ:
1. ЗАБОРОНЕНО називати майбутні доходи (які прийдуть 15-го або 31-го числа) «вільними зараз»! У кожному кроці прямо вказуй ДЖЕРЕЛО грошей: «Із поточного залишку на [Назва дебетової картки]...», «З авансу [Дата]...», «Із зарплати [Дата]...».
2. Коли радиш сплатити обов'язковий платіж у певну дату — ОБОВ'ЯЗКОВО перелічи КОНКРЕТНІ ПРОДУКТИ ТА ТОЧНІ СУМИ зі списку дедлайнів (напр.: «15 грудня з авансу закрий обов'язкові платежі: X ₴ на Mono, Y ₴ на ОТП та Z ₴ за розстрочку»), а не просто загальну суму без розшифровки.
3. Чітко розділяй безвідсоткові розстрочки (0% — платимо строго за графіком, достроково гасити НЕ вигідно) та кредитки/розстрочки під високий відсоток (гасимо першими після резерву на життя).
4. Усі числа форматуй із пробілами (41 044 ₴, 5 200 ₴).

СИРІ ДАНІ КАРТОК, ДЕДЛАЙНІВ І ДОХОДІВ:
${wrapExternalData(JSON.stringify({
  ownCashAccounts: snap.ownCashAccounts,
  plannedIncomes: snap.plannedIncomes,
  monthlyDeadlines: deadlinesPayload,
  creditCardConditions: snap.creditCardConditions,
  installmentsSummary: snap.installmentsSummary,
}), 7500)}`

  try {
    const res = await generateJsonWithFallback({
      preferredModel: 'gemini-2.5-flash',
      systemInstruction: FINANCE_COACH_SYSTEM_INSTRUCTION,
      contents: prompt,
      schema,
      temperature: 0.25,
    })
    const parsed = JSON.parse(res.text || '{}')

    return await persistToSafeToSpend({
      strategyName: parsed.strategyName || 'План закриття боргів по датах',
      summary: parsed.summary || '',
      estimatedDebtFreeMonths: snap.simulation.avalanche.monthsToDebtFree,
      estimatedInterestSavedUah: snap.simulation.interestSavedVsMinimumUah,
      recommendedMonthlyDebtBudgetUah: maxDebtPayment,
      recommendedLifeBudget: {
        foodAndEssentialsUah: foodPart,
        personalAndTreatsUah: holidayAndTreatsPart,
        totalMonthlyUah: protectedLifeTotal,
        dailySafeToSpendUah: Math.round(foodPart / daysInMonth),
      },
      thisMonthActions: Array.isArray(parsed.thisMonthActions) ? parsed.thisMonthActions.slice(0, 4) : [],
      interestReductionTips: Array.isArray(parsed.interestReductionTips) ? parsed.interestReductionTips.slice(0, 2) : [],
      priorityOrder: [],
      savingsOpportunities: [],
      modelUsed: res.modelUsed,
      generatedAt: new Date().toISOString(),
    })
  }
  catch {
    return await persistToSafeToSpend(buildRealisticFallback('strict-math'))
  }
})
