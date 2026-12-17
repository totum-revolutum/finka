import type { Account, Installment, PlannedExpense, PlannedIncome, PlannedPriority, RecurringBill, WishlistItem } from '~/types/finance'
import { getLiveExchangeRates } from '~/server/utils/rates'
import { getTxAmountUah, toUAH } from '~/utils/currency'
import {
  computeDailyBudgetPeriodLimit,
  computeDailySpentStats,
  resolveDailyWeeklyLimitUah,
  resolveExcludePlannedFromDaily,
} from '~/utils/dailyBudget'
import { computeCreditCardMinPayment, computeDebtObligations, type MonthlyDebtDeadline } from '~/utils/debtObligations'
import { buildDebtItems, compareDebtStrategies } from '~/utils/debtSimulator'
import { computeIncomeWindowMath, computeSafeToSpendMath, resolveMonthlyLivingBudget, type SafeToSpendResult, type WindowObligationItem } from '~/utils/financeWindow'
import { getDaysRemainingInWeekInclusive, getMonthRange, getWeekRange } from '~/utils/format'
import { sanitizeShortLabel } from '~/utils/piiMasker'
import { computePlannedEnvelopesMap, parseLinkedTag } from '~/utils/plannedEnvelopes'

export interface CreditCardCondition {
  label: string
  bank: string
  debtUah: number
  creditLimitUah: number
  monthlyRatePct: number
  monthlyInterestNowUah: number
  minPaymentUah: number
  interestDay: number | null
  inGracePeriod: boolean
  graceAmountNeededUah: number
  graceDueDay: number | null
  canSaveGraceNow: boolean
  interestOnEveryPurchase: boolean
  transferFeePct: number
}

export interface StrictFinancialSnapshot {
  // Core unified "Window Until Next Income" metrics
  currentOwnCash: number
  ownCashUah: number
  ownCashAccounts: Array<{ name: string; balanceUah: number }>
  monthlyLivingBudget: number
  livingExpensesUah: number
  holidayReserveUah: number
  isDecemberAutoReserve: boolean
  protectedLifeAndHolidayUah: number

  nextIncome: { title: string; amountUah: number; expectedDate: string } | null
  nextGuaranteedIncome: { title: string; amountUah: number; expectedDate: string } | null
  daysInCurrentMonth: number
  daysUntilIncome: number
  dailyLivingNorm: number
  livingReserveUntilIncome: number
  obligationsUntilIncome: number
  obligationsUntilIncomeList: WindowObligationItem[]
  reserveBeforeNextIncomeUah: number
  freeCashUntilIncome: number
  projectedFreeCashEndOfMonth: number

  // Real cash-capped Daily Safe-to-Spend metrics (Single Source of Truth)
  realAvailableCash: number
  dailyWeeklyLimitUah: number
  dailyCategories: string[]
  excludePlannedFromDaily: boolean
  weeklyLivingBudget: number
  weekSpentUah: number
  monthSpentUah: number
  todayDailySpentUah: number
  weekDailySpentUah: number
  monthDailySpentUah: number
  last30dDailySpentUah: number
  theoreticalRemainingWeek: number
  actualSafeToSpendWeek: number
  actualDailySafeToSpendWeek: number
  isSafeToSpendCashConstrained: boolean
  safeToSpendWeek: SafeToSpendResult
  safeToSpendMonth: SafeToSpendResult

  // Unified aliases kept for full compatibility across all endpoints
  currentFreeCashUah: number
  projectedFreeCashUah: number
  realFreeCashUah: number
  maxAllowedDebtPaymentUah: number

  // Mandatory obligations & deadlines (Single Source of Truth)
  mandatoryBillsUah: number
  mandatoryDebtPaymentsUah: number
  mandatoryThisMonthTotalUah: number
  mandatoryPaidThisMonthUah: number
  mandatoryRemainingThisMonthUah: number
  monthlyDeadlines: MonthlyDebtDeadline[]

  // Planned expenses, envelopes, incomes & wishlist
  plannedRequiredUah: number
  plannedOptionalUah: number
  plannedWantUah: number
  plannedByPriority: Record<PlannedPriority, Array<{
    title: string
    amountUah: number
    limitUah: number
    spentUah: number
    remainingUah: number
    linkedTag: string | null
  }>>
  activeEnvelopes: Array<{
    title: string
    priority: PlannedPriority
    linkedTag: string | null
    limitUah: number
    spentUah: number
    remainingUah: number
    overspentUah: number
    isPaid: boolean
    transactionsCount: number
  }>
  plannedIncomes: Array<{
    title: string
    amountUah: number
    expectedDate: string
    certainty: 'guaranteed' | 'expected'
  }>
  upcomingGuaranteedIncomeUah: number
  upcomingExpectedIncomeUah: number
  wishlistActive: Array<{ title: string; priceUah: number; priority: string; status: string }>
  currentMonthKey: string

  // Debts, cards & history
  totalCreditDebtUah: number
  totalInstallmentDebtUah: number
  totalDebtUah: number
  monthlyCreditInterestUah: number
  monthlyInstallmentsUah: number
  actualIncome30dUah: number
  actualExpense30dUah: number
  creditCardConditions: CreditCardCondition[]
  installmentsSummary: Array<{
    label: string
    remainingUah: number
    monthlyPaymentUah: number
    monthlyFeePct: number
    remainingMonths: number
    paymentDay: number
    isZeroInterest: boolean
  }>
  categorySpend30d: Array<{ category: string; amountUah: number }>
  rates: Awaited<ReturnType<typeof getLiveExchangeRates>>
  simulation: ReturnType<typeof compareDebtStrategies>
}

const ESSENTIAL_LIVING_KEYWORDS = [
  'продукт',
  'транспорт',
  'комунал',
  'зв\'язок',
  'здоров',
  'аптек',
  'побут',
  'доставк',
  'пошт',
  'оренд',
  'собак',
  'тварин',
]

function isEssentialLivingCategory(name: string): boolean {
  const lower = (name || '').toLowerCase()
  return ESSENTIAL_LIVING_KEYWORDS.some(k => lower.includes(k))
}

/**
 * Single Server Source of Truth for all financial math in «Фінка».
 * Implements the "Window Until Next Guaranteed Income" calculation used identically
 * across Dashboard, Debts, Weekly Digest, Portfolio Advisor, and AI Chat.
 */
export async function calculateFinanceSnapshot(
  client: any,
  userId: string,
  options?: { paidDeadlineKeys?: string[] },
): Promise<StrictFinancialSnapshot> {
  const cutoff60 = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString()
  const cutoff30Ms = Date.now() - 30 * 24 * 60 * 60 * 1000
  const now = new Date()
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`
  const todayIso = `${currentMonthKey}-${String(now.getDate()).padStart(2, '0')}`
  const lastDayNum = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const monthStartIso = `${currentMonthKey}-01`
  const monthEndIso = `${currentMonthKey}-${String(lastDayNum).padStart(2, '0')}`

  const [accRes, instRes, billRes, txRes, catRes, setRes, planRes, incRes, wishRes, rates] = await Promise.all([
    client.from('accounts').select('*').eq('user_id', userId).eq('is_archived', false),
    client.from('installments').select('*').eq('user_id', userId).eq('is_active', true),
    client.from('recurring_bills').select('*').eq('user_id', userId).eq('is_active', true),
    client.from('transactions').select('*').eq('user_id', userId).gte('occurred_at', cutoff60),
    client.from('categories').select('id, name, type').eq('user_id', userId),
    client.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
    client.from('planned_expenses').select('*').eq('user_id', userId).in('month', [prevMonthKey, currentMonthKey]),
    client.from('planned_incomes').select('*').eq('user_id', userId).gte('expected_date', monthStartIso).lte('expected_date', monthEndIso).order('expected_date', { ascending: true }),
    client.from('wishlist_items').select('*').eq('user_id', userId).neq('status', 'purchased'),
    getLiveExchangeRates(),
  ])

  const toUah = (amount: number, ccy: string) => toUAH(amount, ccy, rates)

  const accounts = (accRes.data || []) as Account[]
  const installments = (!instRes.error ? (instRes.data || []) : []) as Installment[]
  const bills = (!billRes.error ? (billRes.data || []) : []) as RecurringBill[]
  const txs = txRes.data || []
  const catMap = new Map<string, string>((catRes.data || []).map((c: any) => [c.id, c.name]))
  const settings = setRes.data

  // 1. Own cash on debit cards + cash right now (excludes credit limits)
  const ownCashAccounts = accounts
    .map(a => ({
      name: sanitizeShortLabel(a.name || a.bank),
      balanceUah: Math.round(toUah(Math.max(0, Number(a.balance || 0)), a.currency)),
    }))
    .filter(a => a.balanceUah > 0)
    .sort((a, b) => b.balanceUah - a.balanceUah)

  const currentOwnCash = ownCashAccounts.reduce((sum, a) => sum + a.balanceUah, 0)

  // 2. Analyze last 30-60 days of expenses & income (plus current week / month totals for Safe-to-Spend)
  const weekRange = getWeekRange(now)
  const monthRange = getMonthRange(now)
  const weekStartMs = weekRange.startDate.getTime()
  const weekEndMs = weekRange.endDate.getTime()
  const monthStartMs = new Date(`${monthRange.start}T00:00:00`).getTime()

  let essential60d = 0
  let essential30d = 0
  let actualIncome30d = 0
  let actualExpense30d = 0
  let weekSpentUah = 0
  let monthSpentUah = 0
  let oldestTxMs = Date.now()
  const catSpend30Map = new Map<string, number>()

  for (const tx of txs) {
    if (tx.type === 'transfer') continue
    const ms = new Date(tx.occurred_at).getTime()
    if (ms < oldestTxMs) oldestTxMs = ms
    const val = getTxAmountUah(tx, rates)

    if (tx.type === 'income' && ms >= cutoff30Ms) {
      actualIncome30d += val
    }
    if (tx.type === 'expense') {
      const catName = (tx.category_id && catMap.get(tx.category_id)) || 'Інше'
      if (isEssentialLivingCategory(catName)) {
        essential60d += val
        if (ms >= cutoff30Ms) essential30d += val
      }
      if (ms >= cutoff30Ms) {
        actualExpense30d += val
        catSpend30Map.set(catName, (catSpend30Map.get(catName) || 0) + val)
      }
      if (ms >= weekStartMs && ms <= weekEndMs) {
        weekSpentUah += val
      }
      if (ms >= monthStartMs) {
        monthSpentUah += val
      }
    }
  }

  const daysCovered = Math.max(1, (Date.now() - oldestTxMs) / (24 * 60 * 60 * 1000))
  const avgMonthlyEssentialFromHistory = daysCovered >= 35
    ? Math.round((essential60d / Math.min(60, daysCovered)) * 30)
    : Math.round(essential30d)

  const mandatoryBillsUah = Math.round(
    bills.reduce((s, b) => s + toUah(Number(b.amount || 0), b.currency), 0),
  )

  const recentPlannedExpenses = (!planRes.error ? (planRes.data || []) : []) as PlannedExpense[]
  const allMonthPlanned = recentPlannedExpenses.filter(p => p.month === currentMonthKey)
  const unpaidPlanned = allMonthPlanned.filter(p => !p.is_paid)
  const activeWishlist = (!wishRes.error ? (wishRes.data || []) : []) as WishlistItem[]

  const allMonthIncomes = (!incRes.error ? (incRes.data || []) : []) as PlannedIncome[]
  const totalMonthGuaranteedIncomeUah = Math.round(
    allMonthIncomes
      .filter(i => i.certainty === 'guaranteed')
      .reduce((s, i) => s + toUah(Number(i.amount || 0), i.currency), 0),
  )
  const configuredExpectedIncome = Math.round(Number(settings?.expected_monthly_income_uah || 0))
  const monthlyIncomeBaselineUah = configuredExpectedIncome > 0
    ? configuredExpectedIncome
    : totalMonthGuaranteedIncomeUah > 0
      ? totalMonthGuaranteedIncomeUah
      : Math.round(actualIncome30d)

  const resolvedLiving = resolveMonthlyLivingBudget({
    monthlyBudgetUah: settings?.monthly_budget_uah,
    dailyWeeklyLimitUah: settings?.daily_weekly_limit,
    holidayReserveUah: settings?.holiday_reserve_uah,
    expectedMonthlyIncomeUah: monthlyIncomeBaselineUah,
    avgMonthlyEssentialUah: avgMonthlyEssentialFromHistory,
    monthPlannedExpenses: allMonthPlanned,
    monthIndex0: now.getMonth(),
    daysInMonth: monthRange.daysInMonth,
  })

  const livingExpensesUah = resolvedLiving.baseLivingUah
  const configuredWeeklyBudget = Math.round(Number(settings?.weekly_budget_uah || 0))
  const weeklyLivingBudget = !resolvedLiving.wasSanitizedFromCorrupted && configuredWeeklyBudget > 0
    ? configuredWeeklyBudget
    : Math.round((livingExpensesUah / monthRange.daysInMonth) * 7)

  const isDecemberAutoReserve = resolvedLiving.isDecemberAutoReserve
  const holidayReserveUah = resolvedLiving.holidayReserveUah
  const monthlyLivingBudget = resolvedLiving.totalMonthlyLivingUah

  // 3. Unified Debt, Planned Expense Envelopes & Mandatory Obligations

  const envelopeMap = computePlannedEnvelopesMap({
    plannedExpenses: allMonthPlanned,
    transactions: txs,
    categories: (catRes.data || []) as Array<{ id: string; name: string }>,
    toUah,
    getTxUah: (t: any) => getTxAmountUah(t, rates),
  })

  const plannedRemainingUahById = new Map<string, number>()
  for (const [planId, env] of envelopeMap.entries()) {
    plannedRemainingUahById.set(planId, env.remainingUah)
  }

  const paidKeySet = new Set<string>(Array.isArray(options?.paidDeadlineKeys) ? options!.paidDeadlineKeys : [])
  const unifiedObligations = computeDebtObligations({
    accounts,
    installments,
    recurringBills: bills,
    plannedExpenses: allMonthPlanned,
    toUah,
    paidKeys: paidKeySet,
    refDate: now,
    plannedRemainingUahById,
  })

  const debtItems = buildDebtItems(accounts, installments, toUah)
  const mandatoryThisMonthTotalUah = unifiedObligations.mandatoryThisMonthTotalUah
  const mandatoryPaidThisMonthUah = unifiedObligations.mandatoryPaidThisMonthUah
  const mandatoryRemainingThisMonthUah = unifiedObligations.mandatoryRemainingThisMonthUah
  const monthlyInstallmentsUah = Math.round(
    installments.reduce((s, i) => s + toUah(Number(i.monthly_payment || 0), i.currency), 0),
  )
  const monthlyCreditInterestUah = unifiedObligations.monthlyCreditInterestUah

  const plannedByPriority: StrictFinancialSnapshot['plannedByPriority'] = {
    critical: [],
    very_important: [],
    important: [],
    optional: [],
    want: [],
  }

  for (const p of unpaidPlanned) {
    const prio = (p.priority in plannedByPriority ? p.priority : 'important') as PlannedPriority
    const env = envelopeMap.get(p.id)
    const limitUah = env ? env.limitUah : Math.round(toUah(Number(p.amount || 0), p.currency))
    const spentUah = env ? env.spentUah : 0
    const remainingUah = env ? env.remainingUah : limitUah
    plannedByPriority[prio].push({
      title: p.title,
      amountUah: remainingUah,
      limitUah,
      spentUah,
      remainingUah,
      linkedTag: env?.linkedTag ?? parseLinkedTag(p.linked_tag).tag,
    })
  }

  const activeEnvelopes: StrictFinancialSnapshot['activeEnvelopes'] = allMonthPlanned
    .map((p) => {
      const env = envelopeMap.get(p.id)
      const limitUah = env ? env.limitUah : Math.round(toUah(Number(p.amount || 0), p.currency))
      const spentUah = env ? env.spentUah : 0
      const remainingUah = env ? env.remainingUah : (p.is_paid ? 0 : limitUah)
      const overspentUah = env ? env.overspentUah : 0
      return {
        title: p.title,
        priority: p.priority,
        linkedTag: env?.linkedTag ?? parseLinkedTag(p.linked_tag).tag,
        limitUah,
        spentUah,
        remainingUah,
        overspentUah,
        isPaid: Boolean(p.is_paid),
        transactionsCount: env ? env.transactions.length : 0,
      }
    })
    .filter(e => Boolean(e.linkedTag) || e.spentUah > 0 || !e.isPaid)

  const sumPrio = (k: PlannedPriority) => plannedByPriority[k].reduce((s, x) => s + x.remainingUah, 0)
  const plannedRequiredUah = sumPrio('critical') + sumPrio('very_important') + sumPrio('important')
  const unpaidNonCriticalRequiredUah = sumPrio('very_important') + sumPrio('important')
  const plannedOptionalUah = sumPrio('optional')
  const plannedWantUah = sumPrio('want')

  const wishlistActive = activeWishlist.map(w => ({
    title: w.title,
    priceUah: Math.round(toUah(Number(w.price || 0), w.currency)),
    priority: w.priority,
    status: w.status,
  }))

  // 4. Planned Incomes & Nearest Guaranteed Income
  const unreceivedIncomes = allMonthIncomes.filter(i => !i.is_received)
  const plannedIncomes = unreceivedIncomes.map(inc => ({
    title: inc.title,
    amountUah: Math.round(toUah(Number(inc.amount || 0), inc.currency)),
    expectedDate: inc.expected_date.slice(0, 10),
    certainty: inc.certainty,
  }))

  const guaranteedIncomes = plannedIncomes.filter(i => i.certainty === 'guaranteed')
  const expectedIncomes = plannedIncomes.filter(i => i.certainty === 'expected')
  const upcomingGuaranteedIncomeUah = guaranteedIncomes.reduce((s, i) => s + i.amountUah, 0)
  const upcomingExpectedIncomeUah = expectedIncomes.reduce((s, i) => s + i.amountUah, 0)

  const nextIncome = guaranteedIncomes.find(i => i.expectedDate >= todayIso) || null

  // 5. UNIFIED "WINDOW UNTIL NEXT INCOME" CALCULATION
  const windowMath = computeIncomeWindowMath({
    currentOwnCash,
    monthlyLivingBudget,
    nextIncome,
    upcomingGuaranteedIncomeUah,
    unpaidDeadlines: unifiedObligations.deadlines
      .filter(d => !d.isPaid)
      .map(d => ({
        title: d.title,
        dueDateIso: d.dueDateIso,
        dueDateLabel: d.dueDateLabel,
        amountUah: d.amountUah,
        source: d.source,
      })),
    mandatoryRemainingThisMonthUah,
    unpaidNonCriticalRequiredUah,
    refDate: now,
  })

  const maxAllowedDebtPaymentUah = mandatoryRemainingThisMonthUah + windowMath.projectedFreeCashEndOfMonth

  // 5b. Daily Safe-to-Spend (strictly filtered to daily_categories, excluding transfers, exclude_from_daily & planned envelopes/tags, capped DOWN ONLY by realAvailableCash)
  const dailyWeeklyLimitUah = resolveDailyWeeklyLimitUah(settings)
  const excludePlannedFromDaily = resolveExcludePlannedFromDaily(settings)
  const dailyStats = computeDailySpentStats({
    transactions: txs,
    categories: (catRes.data || []) as Array<{ id: string; name: string; type?: string }>,
    plannedExpenses: recentPlannedExpenses,
    dailyCategories: Array.isArray(settings?.daily_categories) ? settings.daily_categories : null,
    excludePlannedFromDaily,
    getTxUah: (tx: any) => getTxAmountUah(tx, rates),
    refDate: now,
  })

  const dailyMonthLimitUah = computeDailyBudgetPeriodLimit(dailyWeeklyLimitUah, 'month', monthRange.daysInMonth)

  const safeToSpendWeek = computeSafeToSpendMath({
    mode: 'week',
    budgetLimitUah: dailyWeeklyLimitUah,
    spentInPeriodUah: dailyStats.weekDailySpentUah,
    currentOwnCash,
    obligationsUntilIncome: windowMath.obligationsUntilIncome,
    daysLeftInPeriod: getDaysRemainingInWeekInclusive(now),
    daysUntilIncome: windowMath.daysUntilIncome,
    nextIncome,
  })

  const safeToSpendMonth = computeSafeToSpendMath({
    mode: 'month',
    budgetLimitUah: dailyMonthLimitUah,
    spentInPeriodUah: dailyStats.monthDailySpentUah,
    currentOwnCash,
    obligationsUntilIncome: windowMath.obligationsUntilIncome,
    daysLeftInPeriod: monthRange.daysRemainingInclusive,
    daysUntilIncome: windowMath.daysUntilIncome,
    nextIncome,
  })

  // 6. Credit cards & installments metadata
  const creditCardConditions: CreditCardCondition[] = accounts
    .filter(a => Number(a.credit_used || 0) > 0 || Number(a.balance || 0) < 0)
    .map((a) => {
      const debtNative = Math.max(Math.max(0, Number(a.credit_used || 0)), Number(a.balance || 0) < 0 ? Math.abs(Number(a.balance)) : 0)
      const debtUah = Math.round(toUah(debtNative, a.currency))
      const limitUah = Math.round(toUah(Number(a.credit_limit || 0), a.currency))
      const monthlyRate = Math.max(0, Number(a.monthly_interest_rate || 0))
      const interestNow = Math.round((debtUah * monthlyRate) / 100)
      const inGrace = Boolean(a.in_grace_period)
      const manualMinUah = a.min_payment && Number(a.min_payment) > 0
        ? toUah(Number(a.min_payment), a.currency)
        : null
      const graceNeeded = inGrace
        ? Math.round(toUah(Number(a.grace_amount_needed || debtNative), a.currency))
        : 0
      const minPay = Math.round(
        computeCreditCardMinPayment({
          debt: debtUah,
          monthlyInterest: interestNow,
          manualMinPayment: manualMinUah,
          inGracePeriod: inGrace,
          graceAmountNeeded: inGrace && Number(a.grace_amount_needed) > 0 ? graceNeeded : null,
        }),
      )
      const graceDueDay = a.grace_due_day ?? a.interest_day ?? 25
      const canSaveGraceNow = inGrace && graceNeeded > 0 && graceNeeded <= (windowMath.projectedFreeCashEndOfMonth + minPay)

      return {
        label: sanitizeShortLabel(a.name || a.bank),
        bank: a.bank,
        debtUah,
        creditLimitUah: limitUah,
        monthlyRatePct: monthlyRate,
        monthlyInterestNowUah: inGrace ? 0 : interestNow,
        minPaymentUah: minPay,
        interestDay: a.interest_day ?? null,
        inGracePeriod: inGrace,
        graceAmountNeededUah: graceNeeded,
        graceDueDay,
        canSaveGraceNow,
        interestOnEveryPurchase: !inGrace && monthlyRate > 0,
        transferFeePct: a.credit_transfer_fee_pct != null ? Number(a.credit_transfer_fee_pct) : 4,
      }
    })

  const installmentsSummary = installments.map((inst) => {
    const fee = Math.max(0, Number(inst.monthly_fee_pct || 0))
    return {
      label: sanitizeShortLabel(inst.name),
      remainingUah: Math.round(toUah(Number(inst.remaining_amount || 0), inst.currency)),
      monthlyPaymentUah: Math.round(toUah(Number(inst.monthly_payment || 0), inst.currency)),
      monthlyFeePct: fee,
      remainingMonths: Math.max(1, Number(inst.total_months) - Number(inst.paid_months || 0)),
      paymentDay: Number(inst.payment_day || 1),
      isZeroInterest: fee <= 0.01,
    }
  })

  const totalCreditDebtUah = unifiedObligations.totalCreditCardDebtUah
  const totalInstallmentDebtUah = unifiedObligations.totalInstallmentsDebtUah
  const totalDebtUah = totalCreditDebtUah + totalInstallmentDebtUah
  const simulation = compareDebtStrategies(debtItems, windowMath.projectedFreeCashEndOfMonth)

  const categorySpend30d = Array.from(catSpend30Map.entries())
    .map(([category, amountUah]) => ({ category, amountUah: Math.round(amountUah) }))
    .sort((a, b) => b.amountUah - a.amountUah)

  return {
    currentOwnCash,
    ownCashUah: currentOwnCash,
    ownCashAccounts,
    monthlyLivingBudget,
    livingExpensesUah,
    holidayReserveUah,
    isDecemberAutoReserve,
    protectedLifeAndHolidayUah: monthlyLivingBudget,

    nextIncome,
    nextGuaranteedIncome: nextIncome,
    daysInCurrentMonth: windowMath.daysInCurrentMonth,
    daysUntilIncome: windowMath.daysUntilIncome,
    dailyLivingNorm: windowMath.dailyLivingNorm,
    livingReserveUntilIncome: windowMath.livingReserveUntilIncome,
    obligationsUntilIncome: windowMath.obligationsUntilIncome,
    obligationsUntilIncomeList: windowMath.obligationsUntilIncomeList,
    reserveBeforeNextIncomeUah: windowMath.reserveUntilIncome,
    freeCashUntilIncome: windowMath.freeCashUntilIncome,
    projectedFreeCashEndOfMonth: windowMath.projectedFreeCashEndOfMonth,

    realAvailableCash: safeToSpendWeek.realAvailableCash,
    dailyWeeklyLimitUah,
    dailyCategories: dailyStats.resolvedCategories.map(c => c.name),
    excludePlannedFromDaily,
    weeklyLivingBudget,
    weekSpentUah: Math.round(weekSpentUah),
    monthSpentUah: Math.round(monthSpentUah),
    todayDailySpentUah: dailyStats.todayDailySpentUah,
    weekDailySpentUah: dailyStats.weekDailySpentUah,
    monthDailySpentUah: dailyStats.monthDailySpentUah,
    last30dDailySpentUah: dailyStats.last30dDailySpentUah,
    theoreticalRemainingWeek: safeToSpendWeek.theoreticalRemaining,
    actualSafeToSpendWeek: safeToSpendWeek.actualSafeToSpend,
    actualDailySafeToSpendWeek: safeToSpendWeek.actualDailySafeToSpend,
    isSafeToSpendCashConstrained: safeToSpendWeek.isCashConstrained,
    safeToSpendWeek,
    safeToSpendMonth,

    currentFreeCashUah: windowMath.freeCashUntilIncome,
    projectedFreeCashUah: windowMath.projectedFreeCashEndOfMonth,
    realFreeCashUah: windowMath.freeCashUntilIncome,
    maxAllowedDebtPaymentUah,

    mandatoryBillsUah,
    mandatoryDebtPaymentsUah: mandatoryRemainingThisMonthUah,
    mandatoryThisMonthTotalUah,
    mandatoryPaidThisMonthUah,
    mandatoryRemainingThisMonthUah,
    monthlyDeadlines: unifiedObligations.deadlines,

    plannedRequiredUah,
    plannedOptionalUah,
    plannedWantUah,
    plannedByPriority,
    activeEnvelopes,
    plannedIncomes,
    upcomingGuaranteedIncomeUah,
    upcomingExpectedIncomeUah,
    wishlistActive,
    currentMonthKey,

    totalCreditDebtUah,
    totalInstallmentDebtUah,
    totalDebtUah,
    monthlyCreditInterestUah,
    monthlyInstallmentsUah,
    actualIncome30dUah: Math.round(actualIncome30d),
    actualExpense30dUah: Math.round(actualExpense30d),
    creditCardConditions,
    installmentsSummary,
    categorySpend30d,
    rates,
    simulation,
  }
}
