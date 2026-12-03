export interface WindowObligationItem {
  title: string
  dueDateIso: string
  dueDateLabel: string
  amountUah: number
  source: string
}

export interface IncomeWindowInput {
  currentOwnCash: number
  monthlyLivingBudget: number
  nextIncome: { title: string; amountUah: number; expectedDate: string } | null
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
