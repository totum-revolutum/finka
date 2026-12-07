import type { Account, Installment, PlannedExpense, RecurringBill } from '~/types/finance'
import { computeCreditCardMinPayment } from '~/utils/debtObligations'

export type WeekStatus = 'in_progress' | 'completed'

export type WeekPaymentBadge = 'Критичний' | 'Дуже важливий' | 'Важливий' | 'Підписка' | 'Борг'

export interface WeekPaymentItem {
  key: string
  source: 'planned_expense' | 'recurring_bill' | 'installment' | 'credit_card'
  sourceId: string
  title: string
  amount: number
  currency: string
  amountUah: number
  dateIso: string | null
  dateLabel: string
  badge: WeekPaymentBadge
  isPaid: boolean
  plannedExpense?: PlannedExpense
}

export interface WeekStatusInfo {
  weekStatus: WeekStatus
  daysElapsed: number
  daysRemainingToSunday: number
  primaryMonthKey: string
}

const UK_WEEKDAYS = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
const UK_MONTHS_SHORT = ['січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.', 'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.']

function parseIsoUtc(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

function toIsoUtc(d: Date): string {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatDayShortUk(d: Date): string {
  const wd = UK_WEEKDAYS[d.getUTCDay()]
  const day = String(d.getUTCDate()).padStart(2, '0')
  const mon = UK_MONTHS_SHORT[d.getUTCMonth()]
  return `${wd}, ${day} ${mon}`
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = parseIsoUtc(fromIso).getTime()
  const b = parseIsoUtc(toIso).getTime()
  return Math.round((b - a) / (24 * 60 * 60 * 1000))
}

export function getWeekStatusInfo(weekStart: string, weekEnd: string, todayIso: string): WeekStatusInfo {
  const start = weekStart.slice(0, 10)
  const end = weekEnd.slice(0, 10)
  const today = todayIso.slice(0, 10)

  // Primary month of the week is the month containing Sunday (end of week)
  const primaryMonthKey = end.slice(0, 7)

  if (today > end) {
    return {
      weekStatus: 'completed',
      daysElapsed: 7,
      daysRemainingToSunday: 0,
      primaryMonthKey,
    }
  }

  if (today < start) {
    return {
      weekStatus: 'in_progress',
      daysElapsed: 0,
      daysRemainingToSunday: 7,
      primaryMonthKey,
    }
  }

  const daysElapsed = Math.max(1, Math.min(7, diffDaysIso(start, today) + 1))
  const daysRemainingToSunday = Math.max(1, Math.min(7, diffDaysIso(today, end) + 1))

  return {
    weekStatus: 'in_progress',
    daysElapsed,
    daysRemainingToSunday,
    primaryMonthKey,
  }
}

/**
 * Finds the matching date inside [weekStart, weekEnd] for a monthly recurring day (1..31).
 */
function findDateInWeekForMonthDay(weekDates: Date[], targetDay: number): Date | null {
  const clampedTarget = Math.max(1, Math.min(31, Math.round(targetDay)))
  for (const d of weekDates) {
    const lastDayOfMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
    const effectiveTarget = Math.min(clampedTarget, lastDayOfMonth)
    if (d.getUTCDate() === effectiveTarget) {
      return d
    }
  }
  return null
}

/**
 * Builds the unified list of payments scheduled inside [weekStart, weekEnd]:
 * - recurring_bills (whose due_day falls within the week)
 * - installments (whose payment_day falls within the week)
 * - credit cards with debt (whose grace_due_day or interest_day falls within the week)
 * - planned_expenses (critical / very_important / important for the week's primary month)
 */
export function buildWeekPayments(params: {
  weekStart: string
  weekEnd: string
  recurringBills: RecurringBill[]
  installments: Installment[]
  accounts: Account[]
  plannedExpenses: PlannedExpense[]
  toUah: (amount: number, currency: string) => number
  localPaidKeys?: Set<string>
}): WeekPaymentItem[] {
  const { weekStart, weekEnd, recurringBills, installments, accounts, plannedExpenses, toUah, localPaidKeys } = params
  const startDate = parseIsoUtc(weekStart)
  const weekDates: Date[] = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(startDate)
    d.setUTCDate(startDate.getUTCDate() + i)
    weekDates.push(d)
  }

  const primaryMonthKey = weekEnd.slice(0, 7)
  const items: WeekPaymentItem[] = []

  // 1. Recurring bills / subscriptions falling in this week
  for (const bill of recurringBills) {
    if (bill.is_active === false) continue
    const matchDate = findDateInWeekForMonthDay(weekDates, Number(bill.due_day) || 1)
    if (!matchDate) continue
    const key = `bill:${bill.id}`
    const amount = Number(bill.amount) || 0
    items.push({
      key,
      source: 'recurring_bill',
      sourceId: bill.id,
      title: bill.name,
      amount,
      currency: bill.currency || 'UAH',
      amountUah: Math.round(toUah(amount, bill.currency || 'UAH')),
      dateIso: toIsoUtc(matchDate),
      dateLabel: formatDayShortUk(matchDate),
      badge: 'Підписка',
      isPaid: Boolean(localPaidKeys?.has(key)),
    })
  }

  // 2. Active installments falling in this week
  for (const inst of installments) {
    if (inst.is_active === false || Number(inst.remaining_amount) <= 0) continue
    const matchDate = findDateInWeekForMonthDay(weekDates, Number(inst.payment_day) || 1)
    if (!matchDate) continue
    const key = `inst:${inst.id}`
    const amount = Number(inst.monthly_payment) || 0
    items.push({
      key,
      source: 'installment',
      sourceId: inst.id,
      title: inst.name,
      amount,
      currency: inst.currency || 'UAH',
      amountUah: Math.round(toUah(amount, inst.currency || 'UAH')),
      dateIso: toIsoUtc(matchDate),
      dateLabel: formatDayShortUk(matchDate),
      badge: 'Борг',
      isPaid: Boolean(localPaidKeys?.has(key)),
    })
  }

  // 3. Credit card grace deadline / minimum payment falling in this week
  for (const acc of accounts) {
    const debt = Math.max(
      Math.max(0, Number(acc.credit_used) || 0),
      Number(acc.balance) < 0 ? Math.abs(Number(acc.balance)) : 0,
    )
    if (debt <= 0) continue

    const targetDay = acc.in_grace_period
      ? (acc.grace_due_day ?? acc.interest_day)
      : acc.interest_day
    if (!targetDay) continue

    const matchDate = findDateInWeekForMonthDay(weekDates, Number(targetDay))
    if (!matchDate) continue

    const key = `cc:${acc.id}`
    const monthlyInterest = (debt * Math.max(0, Number(acc.monthly_interest_rate) || 0)) / 100
    const amount = Math.round(
      computeCreditCardMinPayment({
        debt,
        monthlyInterest,
        manualMinPayment: acc.min_payment,
        inGracePeriod: Boolean(acc.in_grace_period),
        graceAmountNeeded: acc.in_grace_period
          ? (Number(acc.grace_amount_needed) > 0 ? Number(acc.grace_amount_needed) : debt)
          : null,
        minInterestBuffer: (acc.currency || 'UAH') === 'UAH' ? 100 : 3,
      }),
    )

    items.push({
      key,
      source: 'credit_card',
      sourceId: acc.id,
      title: acc.in_grace_period ? `Пільговий період: ${acc.name}` : `Мін. платіж: ${acc.name}`,
      amount,
      currency: acc.currency || 'UAH',
      amountUah: Math.round(toUah(amount, acc.currency || 'UAH')),
      dateIso: toIsoUtc(matchDate),
      dateLabel: formatDayShortUk(matchDate),
      badge: 'Борг',
      isPaid: Boolean(localPaidKeys?.has(key)),
    })
  }

  // 4. Planned monthly expenses (critical, very_important, important) for this week's month
  const badgeMap: Partial<Record<PlannedExpense['priority'], WeekPaymentBadge>> = {
    critical: 'Критичний',
    very_important: 'Дуже важливий',
    important: 'Важливий',
  }

  for (const plan of plannedExpenses) {
    if (plan.month !== primaryMonthKey) continue
    const badge = badgeMap[plan.priority]
    if (!badge) continue
    const amount = Number(plan.amount) || 0
    items.push({
      key: `plan:${plan.id}`,
      source: 'planned_expense',
      sourceId: plan.id,
      title: plan.title,
      amount,
      currency: plan.currency || 'UAH',
      amountUah: Math.round(toUah(amount, plan.currency || 'UAH')),
      dateIso: null,
      dateLabel: 'План місяця',
      badge,
      isPaid: Boolean(plan.is_paid),
      plannedExpense: plan,
    })
  }

  // Sort: unpaid first, then dated items chronologically, then plan items by priority
  const badgeRank: Record<WeekPaymentBadge, number> = {
    'Критичний': 1,
    'Борг': 2,
    'Підписка': 3,
    'Дуже важливий': 4,
    'Важливий': 5,
  }

  return items.sort((a, b) => {
    if (a.isPaid !== b.isPaid) return a.isPaid ? 1 : -1
    if (a.dateIso && b.dateIso && a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso)
    if (a.dateIso && !b.dateIso) return -1
    if (!a.dateIso && b.dateIso) return 1
    return badgeRank[a.badge] - badgeRank[b.badge]
  })
}
