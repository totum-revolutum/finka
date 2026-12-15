export interface WindowObligationItem {
  title: string
  dueDateIso: string
  dueDateLabel: string
  amountUah: number
  source: string
}

export interface NextPlannedIncomeRef {
  title: string
  amountUah: number
  expectedDate: string
}

export interface IncomeWindowInput {
  currentOwnCash: number
  monthlyLivingBudget: number
  nextIncome: NextPlannedIncomeRef | null
  upcomingGuaranteedIncomeUah: number
  unpaidDeadlines: WindowObligationItem[]
  mandatoryRemainingThisMonthUah: number
  unpaidNonCriticalRequiredUah: number
  refDate?: Date
}

export interface IncomeWindowResult {
  daysInCurrentMonth: number
  daysUntilIncome: number
  windowEndIso: string
  dailyLivingNorm: number
  livingReserveUntilIncome: number
  obligationsUntilIncome: number
  obligationsUntilIncomeList: WindowObligationItem[]
  reserveUntilIncome: number
  rawFreeCashUntilIncome: number
  freeCashUntilIncome: number
  projectedFreeCashEndOfMonth: number
}

export interface SafeToSpendInput {
  mode: 'week' | 'month'
  budgetLimitUah: number
  spentInPeriodUah: number
  currentOwnCash: number
  obligationsUntilIncome: number
  daysLeftInPeriod: number
  daysUntilIncome: number
  nextIncome: NextPlannedIncomeRef | null
}

export interface SafeToSpendResult {
  budgetLimitUah: number
  spentInPeriodUah: number
  theoreticalRemaining: number
  realAvailableCash: number
  actualSafeToSpend: number
  isCashConstrained: boolean
  effectiveDays: number
  actualDailySafeToSpend: number
  theoreticalDailySafeToSpend: number
  constraintLabel: string | null
  nextIncome: NextPlannedIncomeRef | null
}

const UK_MONTHS_SHORT = [
  'січ.',
  'лют.',
  'бер.',
  'квіт.',
  'трав.',
  'черв.',
  'лип.',
  'серп.',
  'вер.',
  'жовт.',
  'лист.',
  'груд.',
]

export function formatIsoDateShortUk(iso: string): string {
  const [, m, d] = String(iso || '').slice(0, 10).split('-').map(Number)
  if (!m || !d) return iso
  return `${d} ${UK_MONTHS_SHORT[m - 1] || ''}`.trim()
}

function diffDaysUtc(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.slice(0, 10).split('-').map(Number)
  const [y2, m2, d2] = toIso.slice(0, 10).split('-').map(Number)
  const t1 = Date.UTC(y1, m1 - 1, d1)
  const t2 = Date.UTC(y2, m2 - 1, d2)
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000))
}

/**
 * Pure "Window Until Next Guaranteed Income" calculation.
 * Shared identically between server/utils/financeCalculator.ts and frontend pages (debts.vue, plan.vue)
 * so every screen and AI response shows the exact same numbers.
 */
export function computeIncomeWindowMath(input: IncomeWindowInput): IncomeWindowResult {
  const now = input.refDate || new Date()
  const year = now.getFullYear()
  const month = now.getMonth()
  const daysInCurrentMonth = new Date(year, month + 1, 0).getDate()
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`
  const todayIso = `${monthKey}-${String(now.getDate()).padStart(2, '0')}`
  const monthEndIso = `${monthKey}-${String(daysInCurrentMonth).padStart(2, '0')}`

  const windowEndIso = input.nextIncome?.expectedDate
    ? input.nextIncome.expectedDate.slice(0, 10)
    : monthEndIso

  const daysUntilIncome = Math.max(1, diffDaysUtc(todayIso, windowEndIso))
  const dailyLivingNorm = input.monthlyLivingBudget / daysInCurrentMonth
  const livingReserveUntilIncome = Math.round(dailyLivingNorm * daysUntilIncome)

  // Include ONLY unpaid obligations whose due date falls BEFORE nextIncome.expectedDate
  // (when no guaranteed income remains this month, include all remaining obligations through month-end)
  const obligationsUntilIncomeList = input.nextIncome
    ? input.unpaidDeadlines.filter(d =>
        d.source !== 'planned_critical'
        && d.dueDateIso >= todayIso
        && d.dueDateIso < windowEndIso,
      )
    : input.unpaidDeadlines.filter(d => d.dueDateIso <= monthEndIso)

  const obligationsUntilIncome = Math.round(
    obligationsUntilIncomeList.reduce((sum, d) => sum + d.amountUah, 0)
    + (input.nextIncome ? 0 : input.unpaidNonCriticalRequiredUah),
  )

  const reserveUntilIncome = livingReserveUntilIncome + obligationsUntilIncome
  const rawFreeCashUntilIncome = Math.round(input.currentOwnCash - reserveUntilIncome)
  const freeCashUntilIncome = Math.max(0, rawFreeCashUntilIncome)

  const projectedFreeCashEndOfMonth = Math.max(
    0,
    Math.round(
      input.currentOwnCash
      + input.upcomingGuaranteedIncomeUah
      - input.monthlyLivingBudget
      - input.mandatoryRemainingThisMonthUah
      - input.unpaidNonCriticalRequiredUah,
    ),
  )

  return {
    daysInCurrentMonth,
    daysUntilIncome,
    windowEndIso,
    dailyLivingNorm: Math.round(dailyLivingNorm),
    livingReserveUntilIncome,
    obligationsUntilIncome,
    obligationsUntilIncomeList,
    reserveUntilIncome,
    rawFreeCashUntilIncome,
    freeCashUntilIncome,
    projectedFreeCashEndOfMonth,
  }
}

/**
 * Pure Safe-to-Spend calculation with hard real-cash cap & smart divisor until next income.
 * Shared identically between server/utils/financeCalculator.ts and SafeToSpendCard.vue.
 *
 * Rules:
 * - theoreticalRemaining = budgetLimitUah - spentInPeriodUah
 * - realAvailableCash = Math.max(0, currentOwnCash - obligationsUntilIncome)
 * - actualSafeToSpend = Math.max(0, Math.min(theoreticalRemaining, realAvailableCash))
 * - When realAvailableCash < theoreticalRemaining (cash-constrained) and nextIncome exists,
 *   divide actualSafeToSpend by daysUntilIncome (clamped >= 1) instead of full period days.
 */
export function computeSafeToSpendMath(input: SafeToSpendInput): SafeToSpendResult {
  const budgetLimitUah = Math.max(0, Math.round(Number(input.budgetLimitUah) || 0))
  const spentInPeriodUah = Math.max(0, Math.round(Number(input.spentInPeriodUah) || 0))
  const currentOwnCash = Math.max(0, Math.round(Number(input.currentOwnCash) || 0))
  const obligationsUntilIncome = Math.max(0, Math.round(Number(input.obligationsUntilIncome) || 0))
  const daysLeftInPeriod = Math.max(1, Math.round(Number(input.daysLeftInPeriod) || 1))
  const daysUntilIncome = Math.max(1, Math.round(Number(input.daysUntilIncome) || 1))

  const theoreticalRemaining = budgetLimitUah - spentInPeriodUah
  const realAvailableCash = Math.max(0, currentOwnCash - obligationsUntilIncome)
  const actualSafeToSpend = Math.max(0, Math.min(theoreticalRemaining, realAvailableCash))
  const isCashConstrained = theoreticalRemaining > 0 && realAvailableCash < theoreticalRemaining

  const effectiveDays = isCashConstrained && input.nextIncome
    ? daysUntilIncome
    : daysLeftInPeriod

  const actualDailySafeToSpend = actualSafeToSpend > 0
    ? Math.round(actualSafeToSpend / effectiveDays)
    : 0

  const theoreticalDailySafeToSpend = theoreticalRemaining > 0
    ? Math.round(theoreticalRemaining / daysLeftInPeriod)
    : 0

  const constraintLabel = isCashConstrained
    ? input.nextIncome
      ? `Обмежено залишком на картках до «${input.nextIncome.title}» (${formatIsoDateShortUk(input.nextIncome.expectedDate)})`
      : 'Обмежено залишком на картках'
    : null

  return {
    budgetLimitUah,
    spentInPeriodUah,
    theoreticalRemaining,
    realAvailableCash,
    actualSafeToSpend,
    isCashConstrained,
    effectiveDays,
    actualDailySafeToSpend,
    theoreticalDailySafeToSpend,
    constraintLabel,
    nextIncome: input.nextIncome,
  }
}
