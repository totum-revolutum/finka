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
  dueDateLabel: string // e.g. "до 5 груд.", "до 20 груд.", "до 25 груд."
  daysUntil: number // negative when due day already passed earlier in the current month
  isPastDue: boolean // unpaid && daysUntil < 0
  isUrgent: boolean // unpaid && daysUntil >= 0 && daysUntil <= 5
  isPaid: boolean
  ratePct: number
  isZeroInterest: boolean
  isGraceDeadline: boolean
  plannedExpense?: PlannedExpense
}

export interface UnifiedDebtObligations {
  totalCreditCardDebtUah: number
  monthlyCreditInterestUah: number
  monthlyCreditMinPaymentUah: number
  totalInstallmentsDebtUah: number
  monthlyInstallmentsPaymentUah: number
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

/**
 * Unified Ukrainian bank minimum monthly payment calculation for credit cards (Monobank / OTP / Privat).
 * - Uses manual `min_payment` from bank statement if set (> 0).
 * - Otherwise uses `graceAmountNeeded` when card is in grace period and grace amount is set.
 * - Otherwise uses standard 4% of used credit limit (monthly interest is ALREADY included inside,
 *   not added on top), floored at `monthlyInterest + minBuffer` and capped at `debt + monthlyInterest`.
 */
export function computeCreditCardMinPayment(params: {
  debt: number
  monthlyInterest: number
  manualMinPayment?: number | null
  inGracePeriod?: boolean
  graceAmountNeeded?: number | null
  minInterestBuffer?: number
}): number {
  const debt = Math.max(0, Number(params.debt) || 0)
  if (debt <= 0) return 0

  const monthlyInterest = Math.max(0, Number(params.monthlyInterest) || 0)
  const totalPayoff = debt + monthlyInterest
  const manual = Number(params.manualMinPayment) || 0
  if (manual > 0) {
    return Number(Math.min(totalPayoff, manual).toFixed(2))
  }

  if (params.inGracePeriod && Number(params.graceAmountNeeded) > 0) {
    return Number(Math.min(totalPayoff, Number(params.graceAmountNeeded)).toFixed(2))
  }

  const buffer = params.minInterestBuffer ?? 100
  const standardBankMin = Math.max(debt * 0.04, monthlyInterest + buffer)
  return Number(Math.min(totalPayoff, standardBankMin).toFixed(2))
}

/**
 * Computes the due date strictly within `refDate`'s calendar month so every item in
 * a monthly schedule (e.g. December `2026-12`) stays tied to that exact month's cycle
 * and paid checkbox — never silently jumping to next month (January) while keyed to December.
 */
function buildMonthDueDate(dueDay: number, refDate: Date): { iso: string; label: string; daysUntil: number } {
  const year = refDate.getFullYear()
  const month = refDate.getMonth()
  const todayDay = refDate.getDate()
  const clampedDay = Math.max(1, Math.min(31, Math.round(dueDay || 25)))
  const lastDayOfMonth = new Date(year, month + 1, 0).getDate()
  const actualDay = Math.min(clampedDay, lastDayOfMonth)

  const daysUntil = actualDay - todayDay
  const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(actualDay).padStart(2, '0')}`
  const label = `до ${actualDay} ${UK_MONTHS_GENITIVE[month]}`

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
  plannedRemainingUahById?: Map<string, number>
}): UnifiedDebtObligations {
  const { accounts, installments, recurringBills, plannedExpenses, toUah, paidKeys, plannedRemainingUahById } = params
  const refDate = params.refDate || new Date()
  const currentMonthKey = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}`

  let totalCreditCardDebtUah = 0
  let monthlyCreditInterestUah = 0
  let monthlyCreditMinPaymentUah = 0
  let totalInstallmentsDebtUah = 0
  let monthlyInstallmentsPaymentUah = 0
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

    const minPaymentNative = computeCreditCardMinPayment({
      debt: debtNative,
      monthlyInterest: interestNative,
      manualMinPayment: acc.min_payment,
      inGracePeriod: inGrace,
      graceAmountNeeded: acc.grace_amount_needed,
      minInterestBuffer: acc.currency === 'UAH' ? 100 : 3,
    })

    const minPaymentUah = Math.round(toUah(minPaymentNative, acc.currency))
    monthlyCreditMinPaymentUah += minPaymentUah
    const due = buildMonthDueDate(dueDay, refDate)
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
      isPastDue: !isPaid && due.daysUntil < 0,
      isUrgent: !isPaid && due.daysUntil >= 0 && due.daysUntil <= 5,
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

    const monthlyUah = Math.round(toUah(monthlyNative, inst.currency))
    monthlyInstallmentsPaymentUah += monthlyUah

    const feePct = Math.max(0, Number(inst.monthly_fee_pct) || 0)
    const dueDay = Number(inst.payment_day) || 1
    const due = buildMonthDueDate(dueDay, refDate)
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
      amountUah: monthlyUah,
      dueDay,
      dueDateIso: due.iso,
      dueDateLabel: due.label,
      daysUntil: due.daysUntil,
      isPastDue: !isPaid && due.daysUntil < 0,
      isUrgent: !isPaid && due.daysUntil >= 0 && due.daysUntil <= 5,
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
    const due = buildMonthDueDate(dueDay, refDate)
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
      isPastDue: !isPaid && due.daysUntil < 0,
      isUrgent: !isPaid && due.daysUntil >= 0 && due.daysUntil <= 5,
      isPaid,
      ratePct: 0,
      isZeroInterest: true,
      isGraceDeadline: false,
    })
  }

  // 4. Critical planned expenses for the current month (envelope-aware: subtracts only remaining unspent limit)
  const lastDayOfCurrentMonth = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0).getDate()
  for (const plan of plannedExpenses) {
    if (plan.month !== currentMonthKey || plan.priority !== 'critical') continue
    const amountNative = Number(plan.amount) || 0
    if (amountNative <= 0) continue

    const fullUah = Math.round(toUah(amountNative, plan.currency))
    const hasEnvelopeRemaining = plannedRemainingUahById?.has(plan.id) ?? false
    const remainingUah = hasEnvelopeRemaining ? Math.max(0, Math.round(plannedRemainingUahById!.get(plan.id)!)) : fullUah
    const due = buildMonthDueDate(lastDayOfCurrentMonth, refDate)
    const isEffectivelyPaid = Boolean(plan.is_paid) || (hasEnvelopeRemaining && remainingUah <= 0)
    const effectiveUah = isEffectivelyPaid ? fullUah : remainingUah
    const effectiveNative = isEffectivelyPaid || fullUah <= 0
      ? amountNative
      : Number(((amountNative * effectiveUah) / fullUah).toFixed(2))

    deadlines.push({
      key: `plan:${plan.id}`,
      source: 'planned_critical',
      sourceId: plan.id,
      title: !isEffectivelyPaid && hasEnvelopeRemaining && remainingUah < fullUah
        ? `${plan.title} — залишок конверта`
        : `${plan.title} — критичний план`,
      productName: plan.title,
      amount: effectiveNative,
      currency: plan.currency,
      amountUah: effectiveUah,
      dueDay: lastDayOfCurrentMonth,
      dueDateIso: due.iso,
      dueDateLabel: due.label,
      daysUntil: due.daysUntil,
      isPastDue: !isEffectivelyPaid && due.daysUntil < 0,
      isUrgent: !isEffectivelyPaid && due.daysUntil >= 0 && due.daysUntil <= 5,
      isPaid: isEffectivelyPaid,
      ratePct: 0,
      isZeroInterest: true,
      isGraceDeadline: false,
      plannedExpense: plan,
    })
  }

  // Sort: unpaid items first chronologically, then already-paid items chronologically
  deadlines.sort((a, b) =>
    (a.isPaid === b.isPaid ? 0 : a.isPaid ? 1 : -1)
    || a.dueDateIso.localeCompare(b.dueDateIso)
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
    monthlyCreditMinPaymentUah,
    totalInstallmentsDebtUah,
    monthlyInstallmentsPaymentUah,
    activeInstallmentsCount,
    mandatoryThisMonthTotalUah,
    mandatoryPaidThisMonthUah,
    mandatoryRemainingThisMonthUah,
    debtPaymentsRemainingUah,
    planAndBillsRemainingUah,
    deadlines,
  }
}
