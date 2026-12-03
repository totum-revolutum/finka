import type { Account, Installment, PlannedExpense, RecurringBill } from '~/types/finance'

export type DeadlineSource = 'credit_card' | 'installment' | 'recurring_bill' | 'planned_critical'

export interface MonthlyDebtDeadline {
  key: string
  source: DeadlineSource
  sourceId: string
  title: string
  productName: string
  amount: number
  currency: string
  amountUah: number
  dueDay: number
  dueDateIso: string
  dueDateLabel: string // e.g. "до 20 груд.", "до 1 січ."
  daysUntil: number
  isUrgent: boolean // unpaid && daysUntil <= 5
  isPaid: boolean
  ratePct: number
  isZeroInterest: boolean
  isGraceDeadline: boolean
  plannedExpense?: PlannedExpense
}

export interface UnifiedDebtObligations {
  totalCreditCardDebtUah: number
  monthlyCreditInterestUah: number
  totalInstallmentsDebtUah: number
  activeInstallmentsCount: number
  mandatoryThisMonthTotalUah: number
  mandatoryPaidThisMonthUah: number
  mandatoryRemainingThisMonthUah: number
  debtPaymentsRemainingUah: number
  planAndBillsRemainingUah: number
  deadlines: MonthlyDebtDeadline[]
}

const UK_MONTHS_GENITIVE = [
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

const UK_MONTHS_LOCATIVE = [
  'січні',
  'лютому',
  'березні',
  'квітні',
  'травні',
  'червні',
  'липні',
  'серпні',
  'вересні',
  'жовтні',
  'листопаді',
  'грудні',
]

export function getMonthLocativeUk(date: Date = new Date()): string {
  return UK_MONTHS_LOCATIVE[date.getMonth()] || 'місяці'
}

export function getAccountCreditDebtNative(acc: Account): number {
  const used = Math.max(0, Number(acc.credit_used) || 0)
  const negBalance = Number(acc.balance) < 0 ? Math.abs(Number(acc.balance)) : 0
  return Math.max(used, negBalance)
}

function buildUpcomingDueDate(dueDay: number, refDate: Date): { iso: string; label: string; daysUntil: number } {
  const year = refDate.getFullYear()
  const month = refDate.getMonth()
  const todayDay = refDate.getDate()
  const clampedDay = Math.max(1, Math.min(31, Math.round(dueDay || 25)))

  let targetYear = year
  let targetMonth = month
  if (clampedDay < todayDay) {
    // Passed earlier this month -> next upcoming cycle is next month (e.g. "до 1 січ.")
    targetMonth = month + 1
    if (targetMonth > 11) {
      targetMonth = 0
      targetYear += 1
    }
  }

  const lastDayOfTarget = new Date(targetYear, targetMonth + 1, 0).getDate()
  const actualDay = Math.min(clampedDay, lastDayOfTarget)

  const todayStart = new Date(year, month, todayDay)
  const targetDate = new Date(targetYear, targetMonth, actualDay)
  const daysUntil = Math.max(0, Math.round((targetDate.getTime() - todayStart.getTime()) / (24 * 60 * 60 * 1000)))

  const iso = `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(actualDay).padStart(2, '0')}`
  const label = `до ${actualDay} ${UK_MONTHS_GENITIVE[targetMonth]}`

  return { iso, label, daysUntil }
}

/**
 * Single source of truth for Debts & Mandatory Monthly Payments.
 * Used identically on the frontend (pages/debts.vue) and backend (financialSnapshot.ts & /api/debts/plan).
 */
export function computeDebtObligations(params: {
  accounts: Account[]
  installments: Installment[]
  recurringBills: RecurringBill[]
  plannedExpenses: PlannedExpense[]
  toUah: (amount: number, currency: string) => number
  paidKeys?: Set<string>
  refDate?: Date
}): UnifiedDebtObligations {
  const { accounts, installments, recurringBills, plannedExpenses, toUah, paidKeys } = params
  const refDate = params.refDate || new Date()
  const currentMonthKey = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}`

  let totalCreditCardDebtUah = 0
  let monthlyCreditInterestUah = 0
  let totalInstallmentsDebtUah = 0
  let activeInstallmentsCount = 0

  const deadlines: MonthlyDebtDeadline[] = []

  // 1. Credit cards with debt
  for (const acc of accounts) {
    const debtNative = getAccountCreditDebtNative(acc)
    if (debtNative <= 0) continue

    const debtUah = Math.round(toUah(debtNative, acc.currency))
    const ratePct = Math.max(0, Number(acc.monthly_interest_rate) || 0)
    const interestNative = (debtNative * ratePct) / 100
    const interestUah = Math.round(toUah(interestNative, acc.currency))

    // Credit card debt KPI counts credit cards with debt (interest-bearing or credit limit used)
    totalCreditCardDebtUah += debtUah
    monthlyCreditInterestUah += interestUah

    const inGrace = Boolean(acc.in_grace_period)
    const dueDay = inGrace
      ? (Number(acc.grace_due_day) || Number(acc.interest_day) || 25)
      : (Number(acc.interest_day) || 1)

    const minPaymentNative = inGrace && Number(acc.grace_amount_needed) > 0
      ? Number(acc.grace_amount_needed)
      : Number(Math.min(debtNative + interestNative, Math.max(interestNative + debtNative * 0.03, Math.min(debtNative, 200))).toFixed(2))

    const minPaymentUah = Math.round(toUah(minPaymentNative, acc.currency))
    const due = buildUpcomingDueDate(dueDay, refDate)
    const key = `cc:${acc.id}`
    const isPaid = Boolean(paidKeys?.has(key))

    deadlines.push({
      key,
      source: 'credit_card',
      sourceId: acc.id,
      title: inGrace ? `${acc.name} — пільговий період` : `${acc.name} — мін. платіж`,
      productName: acc.name,
      amount: minPaymentNative,
      currency: acc.currency,
      amountUah: minPaymentUah,
      dueDay,
      dueDateIso: due.iso,
      dueDateLabel: due.label,
      daysUntil: due.daysUntil,
      isUrgent: !isPaid && due.daysUntil <= 5,
      isPaid,
      ratePct,
      isZeroInterest: inGrace || ratePct === 0,
      isGraceDeadline: inGrace,
    })
  }

  // 2. Active installments
  for (const inst of installments) {
    if (inst.is_active === false || Number(inst.remaining_amount) <= 0) continue
    activeInstallmentsCount += 1
    totalInstallmentsDebtUah += Math.round(toUah(Number(inst.remaining_amount) || 0, inst.currency))

    const monthlyNative = Number(inst.monthly_payment) || 0
    if (monthlyNative <= 0) continue

    const feePct = Math.max(0, Number(inst.monthly_fee_pct) || 0)
    const dueDay = Number(inst.payment_day) || 1
    const due = buildUpcomingDueDate(dueDay, refDate)
    const key = `inst:${inst.id}`
    const isPaid = Boolean(paidKeys?.has(key))

    deadlines.push({
      key,
      source: 'installment',
      sourceId: inst.id,
      title: feePct > 0 ? `${inst.name} — розстрочка (${feePct}%/міс)` : `${inst.name} — розстрочка (0%)`,
      productName: inst.name,
      amount: monthlyNative,
      currency: inst.currency,
      amountUah: Math.round(toUah(monthlyNative, inst.currency)),
      dueDay,
      dueDateIso: due.iso,
      dueDateLabel: due.label,
      daysUntil: due.daysUntil,
      isUrgent: !isPaid && due.daysUntil <= 5,
      isPaid,
      ratePct: feePct,
      isZeroInterest: feePct === 0,
      isGraceDeadline: false,
    })
  }

  // 3. Essential mandatory recurring bills
  for (const bill of recurringBills) {
    if (bill.is_active === false) continue
    const amountNative = Number(bill.amount) || 0
    if (amountNative <= 0) continue

    const dueDay = Number(bill.due_day) || 1
    const due = buildUpcomingDueDate(dueDay, refDate)
    const key = `bill:${bill.id}`
    const isPaid = Boolean(paidKeys?.has(key))

    deadlines.push({
      key,
      source: 'recurring_bill',
      sourceId: bill.id,
      title: bill.name,
      productName: bill.name,
      amount: amountNative,
      currency: bill.currency,
      amountUah: Math.round(toUah(amountNative, bill.currency)),
      dueDay,
      dueDateIso: due.iso,
      dueDateLabel: due.label,
      daysUntil: due.daysUntil,
      isUrgent: !isPaid && due.daysUntil <= 5,
      isPaid,
      ratePct: 0,
      isZeroInterest: true,
      isGraceDeadline: false,
    })
  }

  // 4. Critical planned expenses for the current month
  const lastDayOfCurrentMonth = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0).getDate()
  for (const plan of plannedExpenses) {
    if (plan.month !== currentMonthKey || plan.priority !== 'critical') continue
    const amountNative = Number(plan.amount) || 0
    if (amountNative <= 0) continue

    const due = buildUpcomingDueDate(lastDayOfCurrentMonth, refDate)
    const isPaid = Boolean(plan.is_paid)

    deadlines.push({
      key: `plan:${plan.id}`,
      source: 'planned_critical',
      sourceId: plan.id,
      title: `${plan.title} — критичний план`,
      productName: plan.title,
      amount: amountNative,
      currency: plan.currency,
      amountUah: Math.round(toUah(amountNative, plan.currency)),
      dueDay: lastDayOfCurrentMonth,
      dueDateIso: due.iso,
      dueDateLabel: due.label,
      daysUntil: due.daysUntil,
      isUrgent: !isPaid && due.daysUntil <= 5,
      isPaid,
      ratePct: 0,
      isZeroInterest: true,
      isGraceDeadline: false,
      plannedExpense: plan,
    })
  }

  // Sort chronologically by deadline date (then unpaid first, then highest amount)
  deadlines.sort((a, b) =>
    a.dueDateIso.localeCompare(b.dueDateIso)
    || (a.isPaid === b.isPaid ? 0 : a.isPaid ? 1 : -1)
    || (b.amountUah - a.amountUah),
  )

  const mandatoryThisMonthTotalUah = deadlines.reduce((s, d) => s + d.amountUah, 0)
  const mandatoryPaidThisMonthUah = deadlines.filter(d => d.isPaid).reduce((s, d) => s + d.amountUah, 0)
  const mandatoryRemainingThisMonthUah = Math.max(0, mandatoryThisMonthTotalUah - mandatoryPaidThisMonthUah)
  const debtPaymentsRemainingUah = deadlines
    .filter(d => !d.isPaid && (d.source === 'credit_card' || d.source === 'installment'))
    .reduce((s, d) => s + d.amountUah, 0)
  const planAndBillsRemainingUah = deadlines
    .filter(d => !d.isPaid && (d.source === 'recurring_bill' || d.source === 'planned_critical'))
    .reduce((s, d) => s + d.amountUah, 0)

  return {
    totalCreditCardDebtUah,
    monthlyCreditInterestUah,
    totalInstallmentsDebtUah,
    activeInstallmentsCount,
    mandatoryThisMonthTotalUah,
    mandatoryPaidThisMonthUah,
    mandatoryRemainingThisMonthUah,
    debtPaymentsRemainingUah,
    planAndBillsRemainingUah,
    deadlines,
  }
}
