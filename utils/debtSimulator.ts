import type { Account, Installment } from '~/types/finance'
import { computeCreditCardMinPayment } from '~/utils/debtObligations'

export interface DebtItemInput {
  id: string
  title: string
  bankLabel: string
  kind: 'credit_card' | 'installment'
  balanceUah: number
  minPaymentUah: number
  monthlyRatePct: number // monthly interest or fee %
  effectiveAprPct: number
  monthlyInterestNowUah: number
  isZeroInterest: boolean
  remainingMonthsHint: number | null
  paymentDay: number | null
}

export interface DebtPayoffMilestone {
  debtId: string
  title: string
  kind: 'credit_card' | 'installment'
  closedInMonth: number
  closedDateLabel: string
  totalInterestPaidUah: number
  freedMonthlyPaymentUah: number
}

export interface MonthlyScheduleRow {
  monthIndex: number
  monthLabel: string
  totalPaidUah: number
  interestPaidUah: number
  principalPaidUah: number
  remainingDebtUah: number
  focusDebtTitle: string | null
  closedThisMonth: string[]
}

export interface SimulationResult {
  strategy: 'minimum' | 'avalanche' | 'snowball'
  monthsToDebtFree: number
  monthsToZeroInterest: number
  debtFreeDateLabel: string
  zeroInterestDateLabel: string
  totalInterestPaidUah: number
  totalPaidUah: number
  cappedAtMaxMonths: boolean
  milestones: DebtPayoffMilestone[]
  schedule: MonthlyScheduleRow[]
}

export interface InterestInsight {
  type: 'warning' | 'tip' | 'win'
  title: string
  description: string
}

export interface DebtComparisonReport {
  items: DebtItemInput[]
  totalDebtUah: number
  interestBearingDebtUah: number
  zeroInterestDebtUah: number
  monthlyInterestNowUah: number
  minMonthlyPaymentsUah: number
  minimum: SimulationResult
  avalanche: SimulationResult
  snowball: SimulationResult
  interestSavedVsMinimumUah: number
  monthsSavedVsMinimum: number
  avalancheAdvantageOverSnowballUah: number
  extra1000SavingsUah: number
  insights: InterestInsight[]
}

const UK_MONTHS = [
  'Січень',
  'Лютий',
  'Березень',
  'Квітень',
  'Травень',
  'Червень',
  'Липень',
  'Серпень',
  'Вересень',
  'Жовтень',
  'Листопад',
  'Грудень',
]

function formatFutureMonth(monthsFromNow: number): string {
  if (monthsFromNow <= 0) return 'Вже закрито'
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() + monthsFromNow)
  return `${UK_MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/**
 * Converts user's credit cards and active installments into normalized UAH debt items
 * sorted by effective APR descending (most expensive interest first).
 */
export function buildDebtItems(
  accounts: Account[],
  installments: Installment[],
  toUah: (amount: number, currency: string) => number,
): DebtItemInput[] {
  const items: DebtItemInput[] = []

  for (const acc of accounts) {
    const usedUah = toUah(acc.credit_used || 0, acc.currency)
    if (usedUah <= 0.5) continue

    const monthlyRate = Math.max(0, Number(acc.monthly_interest_rate || 0))
    const monthlyInterest = (usedUah * monthlyRate) / 100
    const manualMinUah = acc.min_payment && Number(acc.min_payment) > 0
      ? toUah(Number(acc.min_payment), acc.currency)
      : null
    const graceNeededUah = acc.in_grace_period && Number(acc.grace_amount_needed) > 0
      ? toUah(Number(acc.grace_amount_needed), acc.currency)
      : null
    // Standard Ukrainian bank minimum payment (4% of debt with interest included, or manual override)
    const minPayment = computeCreditCardMinPayment({
      debt: usedUah,
      monthlyInterest,
      manualMinPayment: manualMinUah,
      inGracePeriod: Boolean(acc.in_grace_period),
      graceAmountNeeded: graceNeededUah,
    })

    items.push({
      id: `cc-${acc.id}`,
      title: acc.name,
      bankLabel: acc.bank,
      kind: 'credit_card',
      balanceUah: Number(usedUah.toFixed(2)),
      minPaymentUah: Number(minPayment.toFixed(2)),
      monthlyRatePct: monthlyRate,
      effectiveAprPct: Number((monthlyRate * 12).toFixed(1)),
      monthlyInterestNowUah: Number(monthlyInterest.toFixed(2)),
      isZeroInterest: monthlyRate <= 0.01,
      remainingMonthsHint: null,
      paymentDay: acc.interest_day ?? null,
    })
  }

  for (const inst of installments) {
    const remUah = toUah(inst.remaining_amount || 0, inst.currency)
    if (remUah <= 0.5) continue

    const monthlyPayUah = toUah(inst.monthly_payment || 0, inst.currency)
    const totalUah = toUah(inst.total_amount || 0, inst.currency)
    const feePct = Math.max(0, Number(inst.monthly_fee_pct || 0))
    const remMonths = Math.max(1, Number(inst.total_months) - Number(inst.paid_months || 0))

    // Bank installment monthly fee is usually charged on the ORIGINAL amount (flat fee),
    // which means effective APR on remaining balance is roughly ~1.8x the nominal flat rate!
    const monthlyFeeNowUah = feePct > 0 ? (totalUah * feePct) / 100 : 0
    const effectiveMonthlyOnRemaining = remUah > 0 ? (monthlyFeeNowUah / remUah) * 100 : feePct
    const effectiveApr = feePct > 0 ? Number((effectiveMonthlyOnRemaining * 12).toFixed(1)) : 0

    items.push({
      id: `inst-${inst.id}`,
      title: inst.name,
      bankLabel: 'розстрочка',
      kind: 'installment',
      balanceUah: Number(remUah.toFixed(2)),
      minPaymentUah: Number(Math.max(1, monthlyPayUah).toFixed(2)),
      monthlyRatePct: feePct,
      effectiveAprPct: effectiveApr,
      monthlyInterestNowUah: Number(monthlyFeeNowUah.toFixed(2)),
      isZeroInterest: feePct <= 0.01,
      remainingMonthsHint: remMonths,
      paymentDay: inst.payment_day ?? null,
    })
  }

  return items.sort((a, b) => b.effectiveAprPct - a.effectiveAprPct || b.monthlyInterestNowUah - a.monthlyInterestNowUah)
}

/**
 * Exact month-by-month debt payoff simulation.
 * - 'minimum': pays only mandatory minimum / installment schedules (0 extra prepayment)
 * - 'avalanche': pays minimums + throws all extra & freed cash into highest-APR debt first (minimizes total interest!)
 * - 'snowball': pays minimums + throws all extra & freed cash into smallest interest-bearing debt first (quickest wins)
 */
export function simulatePayoff(
  rawItems: DebtItemInput[],
  extraMonthlyUah: number,
  strategy: 'minimum' | 'avalanche' | 'snowball',
): SimulationResult {
  const MAX_MONTHS = 72

  if (rawItems.length === 0) {
    return {
      strategy,
      monthsToDebtFree: 0,
      monthsToZeroInterest: 0,
      debtFreeDateLabel: 'Боргів немає',
      zeroInterestDateLabel: 'Відсотків немає',
      totalInterestPaidUah: 0,
      totalPaidUah: 0,
      cappedAtMaxMonths: false,
      milestones: [],
      schedule: [],
    }
  }

  const extraBudget = strategy === 'minimum' ? 0 : Math.max(0, Number(extraMonthlyUah) || 0)

  const states = rawItems.map(item => ({
    ...item,
    remaining: item.balanceUah,
    interestAccum: 0,
    closed: false,
    // For installments with flat monthly fee, approximate remaining principal vs fee cleanly
    baseMonthlyFee: item.kind === 'installment' ? item.monthlyInterestNowUah : 0,
  }))

  // Total baseline monthly budget dedicated to debts (stays constant as debts close -> snowball/avalanche cascade!)
  const initialMinSum = states.reduce((s, d) => s + d.minPaymentUah, 0)
  const totalMonthlyDebtPool = initialMinSum + extraBudget

  let totalInterestPaid = 0
  let totalPaid = 0
  let monthsToZeroInterest = 0
  let allInterestClosed = states.every(s => s.isZeroInterest)
  const milestones: DebtPayoffMilestone[] = []
  const schedule: MonthlyScheduleRow[] = []

  let month = 0
  while (month < MAX_MONTHS && states.some(s => !s.closed)) {
    month++
    let monthInterest = 0
    let monthPrincipal = 0
    let monthTotalPaid = 0
    const closedThisMonth: string[] = []

    // 1. Accrue monthly interest on open debts
    for (const d of states) {
      if (d.closed) continue
      let interestThisMonth = 0
      if (d.kind === 'credit_card') {
        interestThisMonth = (d.remaining * d.monthlyRatePct) / 100
      }
      else if (d.monthlyRatePct > 0) {
        interestThisMonth = Math.min(d.baseMonthlyFee, d.remaining * 0.25)
      }
      d.interestAccum += interestThisMonth
      monthInterest += interestThisMonth
      totalInterestPaid += interestThisMonth
      ;(d as any)._interestNow = interestThisMonth
    }

    // 2. Pay required minimum / scheduled payment on every active debt
    let spentThisMonth = 0
    for (const d of states) {
      if (d.closed) continue
      const interestNow: number = (d as any)._interestNow || 0

      let minReq = d.minPaymentUah
      if (d.kind === 'credit_card') {
        minReq = computeCreditCardMinPayment({
          debt: d.remaining,
          monthlyInterest: interestNow,
        })
      }

      const payoffNeeded = d.remaining + interestNow
      const pay = Math.min(payoffNeeded, minReq)

      const principalPart = Math.max(0, pay - interestNow)
      d.remaining = Math.max(0, d.remaining - principalPart)
      spentThisMonth += pay
      monthTotalPaid += pay
      monthPrincipal += principalPart

      if (d.remaining <= 0.5) {
        d.remaining = 0
        d.closed = true
        closedThisMonth.push(d.title)
        milestones.push({
          debtId: d.id,
          title: d.title,
          kind: d.kind,
          closedInMonth: month,
          closedDateLabel: formatFutureMonth(month),
          totalInterestPaidUah: Math.round(d.interestAccum),
          freedMonthlyPaymentUah: Math.round(d.minPaymentUah),
        })
      }
    }

    // 3. Allocate remaining pool (extra payment + freed payments from already-closed debts!)
    let extraPool = strategy === 'minimum' ? 0 : Math.max(0, totalMonthlyDebtPool - spentThisMonth)
    let focusDebtTitle: string | null = null

    while (extraPool > 1) {
      const openDebts = states.filter(d => !d.closed)
      if (openDebts.length === 0) break

      // Always prioritize interest-bearing debts over 0% installments!
      const interestBearing = openDebts.filter(d => !d.isZeroInterest)
      const candidates = interestBearing.length > 0 ? interestBearing : openDebts

      candidates.sort((a, b) => {
        if (strategy === 'snowball') {
          return a.remaining - b.remaining || b.effectiveAprPct - a.effectiveAprPct
        }
        // avalanche: highest effective APR first, tie-break by smaller balance
        return b.effectiveAprPct - a.effectiveAprPct || a.remaining - b.remaining
      })

      const target = candidates[0]
      if (!focusDebtTitle) focusDebtTitle = target.title

      // Never waste extra cash prepaying 0% installments unless NO interest-bearing debts remain
      const payExtra = Math.min(target.remaining, extraPool)
      target.remaining = Math.max(0, target.remaining - payExtra)
      extraPool -= payExtra
      monthTotalPaid += payExtra
      monthPrincipal += payExtra

      if (target.remaining <= 0.5) {
        target.remaining = 0
        target.closed = true
        closedThisMonth.push(target.title)
        milestones.push({
          debtId: target.id,
          title: target.title,
          kind: target.kind,
          closedInMonth: month,
          closedDateLabel: formatFutureMonth(month),
          totalInterestPaidUah: Math.round(target.interestAccum),
          freedMonthlyPaymentUah: Math.round(target.minPaymentUah),
        })
      }
    }

    totalPaid += monthTotalPaid

    if (!allInterestClosed && states.every(d => d.isZeroInterest || d.closed)) {
      allInterestClosed = true
      monthsToZeroInterest = month
    }

    const remainingSum = states.reduce((s, d) => s + d.remaining, 0)
    if (month <= 8 || closedThisMonth.length > 0 || remainingSum <= 0.5) {
      schedule.push({
        monthIndex: month,
        monthLabel: formatFutureMonth(month),
        totalPaidUah: Math.round(monthTotalPaid),
        interestPaidUah: Math.round(monthInterest),
        principalPaidUah: Math.round(monthPrincipal),
        remainingDebtUah: Math.round(remainingSum),
        focusDebtTitle,
        closedThisMonth,
      })
    }
  }

  const stillOpen = states.some(s => !s.closed)
  if (!allInterestClosed) monthsToZeroInterest = month

  return {
    strategy,
    monthsToDebtFree: month,
    monthsToZeroInterest,
    debtFreeDateLabel: stillOpen ? `${MAX_MONTHS}+ міс.` : formatFutureMonth(month),
    zeroInterestDateLabel: allInterestClosed ? formatFutureMonth(monthsToZeroInterest) : `${MAX_MONTHS}+ міс.`,
    totalInterestPaidUah: Math.round(totalInterestPaid),
    totalPaidUah: Math.round(totalPaid),
    cappedAtMaxMonths: stillOpen,
    milestones,
    schedule,
  }
}

/**
 * Full comparison of Minimum vs Avalanche vs Snowball + actionable interest-reduction insights.
 */
export function compareDebtStrategies(
  items: DebtItemInput[],
  extraMonthlyUah: number,
): DebtComparisonReport {
  const totalDebtUah = Math.round(items.reduce((s, i) => s + i.balanceUah, 0))
  const interestBearingDebtUah = Math.round(items.filter(i => !i.isZeroInterest).reduce((s, i) => s + i.balanceUah, 0))
  const zeroInterestDebtUah = Math.round(items.filter(i => i.isZeroInterest).reduce((s, i) => s + i.balanceUah, 0))
  const monthlyInterestNowUah = Math.round(items.reduce((s, i) => s + i.monthlyInterestNowUah, 0))
  const minMonthlyPaymentsUah = Math.round(items.reduce((s, i) => s + i.minPaymentUah, 0))

  const minimum = simulatePayoff(items, 0, 'minimum')
  const avalanche = simulatePayoff(items, extraMonthlyUah, 'avalanche')
  const snowball = simulatePayoff(items, extraMonthlyUah, 'snowball')
  const avalanchePlus1000 = simulatePayoff(items, extraMonthlyUah + 1000, 'avalanche')

  const interestSavedVsMinimumUah = Math.max(0, minimum.totalInterestPaidUah - avalanche.totalInterestPaidUah)
  const monthsSavedVsMinimum = Math.max(0, minimum.monthsToDebtFree - avalanche.monthsToDebtFree)
  const avalancheAdvantageOverSnowballUah = Math.max(0, snowball.totalInterestPaidUah - avalanche.totalInterestPaidUah)
  const extra1000SavingsUah = Math.max(0, avalanche.totalInterestPaidUah - avalanchePlus1000.totalInterestPaidUah)

  const insights: InterestInsight[] = []

  // Insight 1: Top interest killer
  const mostExpensive = items.find(i => !i.isZeroInterest)
  if (mostExpensive) {
    insights.push({
      type: 'warning',
      title: `Головний «пожирач» відсотків: ${mostExpensive.title} (${mostExpensive.effectiveAprPct}% річних)`,
      description: `Саме цей борг зараз забирає ~${Math.round(mostExpensive.monthlyInterestNowUah)} ₴/міс у повітря. Кожна дострокова 1 000 ₴ сюди назавжди зменшує щомісячні відсотки на ~${Math.round((mostExpensive.effectiveAprPct / 12) * 10)} ₴/міс.`,
    })
  }

  // Insight 2: Grace period opportunity on smallest credit card
  const smallestCreditCard = items
    .filter(i => i.kind === 'credit_card' && !i.isZeroInterest)
    .sort((a, b) => a.balanceUah - b.balanceUah)[0]
  if (smallestCreditCard && extraMonthlyUah > 0 && smallestCreditCard.balanceUah <= extraMonthlyUah * 3) {
    insights.push({
      type: 'win',
      title: `Швидкий вихід у пільговий період 0% по «${smallestCreditCard.title}»`,
      description: `Якщо закрити борг ${Math.round(smallestCreditCard.balanceUah)} ₴ у «0» до розрахункової дати, відновиться грейс-період (55–62 дні під 0%) і щомісячне списання ~${Math.round(smallestCreditCard.monthlyInterestNowUah)} ₴ зникне миттєво.`,
    })
  }

  // Insight 3: 0% Installment trap warning
  if (zeroInterestDebtUah > 0 && interestBearingDebtUah > 0) {
    insights.push({
      type: 'tip',
      title: 'Не гасіть достроково 0% розстрочки!',
      description: `У вас є ${zeroInterestDebtUah} ₴ у 0% розстрочках і ${interestBearingDebtUah} ₴ у платних боргах. Сплачуйте 0% розстрочки строго за графіком, а всі вільні кошти спрямовуйте на платний кредит — це зменшить переплату максимально швидко.`,
    })
  }

  // Insight 4: Marginal impact of +1000 UAH/month
  if (extra1000SavingsUah >= 150) {
    insights.push({
      type: 'win',
      title: 'Ефект додаткової +1 000 ₴/міс',
      description: `Якщо знайти ще хоча б +1 000 ₴/міс (наприклад, на доставці чи дрібних покупках) і додати до плану «Лавина», ви зекономите ще ~${extra1000SavingsUah} ₴ на відсотках!`,
    })
  }

  return {
    items,
    totalDebtUah,
    interestBearingDebtUah,
    zeroInterestDebtUah,
    monthlyInterestNowUah,
    minMonthlyPaymentsUah,
    minimum,
    avalanche,
    snowball,
    interestSavedVsMinimumUah,
    monthsSavedVsMinimum,
    avalancheAdvantageOverSnowballUah,
    extra1000SavingsUah,
    insights,
  }
}
