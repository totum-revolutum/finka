import type { PlannedExpense, Transaction, UserSettings } from '~/types/finance'
import { getMonthRange, getWeekRange, toIsoDateOnly } from '~/utils/format'
import { extractTransactionTags, parseLinkedTag } from '~/utils/plannedEnvelopes'

export const DEFAULT_DAILY_CATEGORY_NAMES = [
  'Продукти',
  'Кафе та ресторани',
  'Транспорт',
  'Фігня всяка',
] as const

export const DEFAULT_DAILY_WEEKLY_LIMIT_UAH = 5000

const EXCLUDED_DEFAULT_KEYWORDS = [
  'собак',
  'тварин',
  'комунал',
  'зв\'язок',
  'підписк',
  'сервіс',
  'покупк',
  'одяг',
  'доставк',
  'пошт',
  'здоров',
  'аптек',
  'подарун',
  'розваг',
]

export function normalizeCategoryName(name: string | null | undefined): string {
  return String(name || '').trim().toLowerCase()
}

export function isDefaultDailyCategoryName(name: string | null | undefined): boolean {
  const norm = normalizeCategoryName(name)
  if (!norm) return false
  if (EXCLUDED_DEFAULT_KEYWORDS.some(k => norm.includes(k))) return false
  return (
    norm === 'продукти'
    || norm.startsWith('продукти ')
    || norm === 'кафе та ресторани'
    || norm === 'кафе'
    || norm.includes('кафе')
    || norm === 'транспорт'
    || norm.startsWith('транспорт ')
    || norm === 'фігня всяка'
    || norm.includes('фігня')
  )
}

export interface DailyCategoryRef {
  id: string
  name: string
  type?: string
  color?: string
}

/**
 * Resolves the effective expense categories included in Daily Safe-to-Spend.
 * - If user saved a custom `daily_categories` array (even empty), matches by ID or normalized name.
 * - If `daily_categories` is null/undefined, enables only the default everyday categories:
 *   Продукти, Кафе та ресторани, Транспорт, Фігня всяка.
 */
export function resolveEffectiveDailyCategories<T extends DailyCategoryRef>(
  savedDailyCategories: string[] | null | undefined,
  allCategories: T[],
): T[] {
  const expenseCategories = allCategories.filter(c => !c.type || c.type === 'expense')

  if (Array.isArray(savedDailyCategories)) {
    const rawSet = new Set(savedDailyCategories.map(s => String(s || '').trim()).filter(Boolean))
    const normSet = new Set(savedDailyCategories.map(s => normalizeCategoryName(s)).filter(Boolean))
    return expenseCategories.filter(c => rawSet.has(c.id) || normSet.has(normalizeCategoryName(c.name)))
  }

  return expenseCategories.filter(c => isDefaultDailyCategoryName(c.name))
}

export function resolveDailyWeeklyLimitUah(
  settings?: Pick<UserSettings, 'daily_weekly_limit'> | null,
): number {
  const saved = Number(settings?.daily_weekly_limit)
  if (Number.isFinite(saved) && saved > 0) {
    return Math.round(saved)
  }
  return DEFAULT_DAILY_WEEKLY_LIMIT_UAH
}

export function resolveExcludePlannedFromDaily(
  settings?: Pick<UserSettings, 'exclude_planned_from_daily'> | null,
): boolean {
  if (settings?.exclude_planned_from_daily === false) return false
  return true
}

/**
 * Computes the period budget limit strictly from `daily_weekly_limit`:
 * - week: fixed `daily_weekly_limit`
 * - month: proportional to the exact number of days in the current month `(dailyWeeklyLimit / 7) * daysInMonth`
 */
export function computeDailyBudgetPeriodLimit(
  dailyWeeklyLimitUah: number,
  mode: 'week' | 'month',
  daysInMonth: number,
): number {
  const weekly = Math.max(0, Math.round(Number(dailyWeeklyLimitUah) || 0))
  if (mode === 'week') return weekly
  const days = Math.max(28, Math.min(31, Math.round(daysInMonth || 30)))
  return Math.round((weekly / 7) * days)
}

export interface ActivePlanTagRule {
  normTag: string
  sinceDate: string | null
}

export interface DailyFilterContext {
  dailyCategoryIds: Set<string>
  categoryNameById: Map<string, string>
  activePlanTagsByMonth: Map<string, ActivePlanTagRule[]>
  excludePlannedFromDaily: boolean
}

export function buildDailyFilterContext(params: {
  categories: DailyCategoryRef[]
  plannedExpenses: Array<Pick<PlannedExpense, 'month' | 'linked_tag'>>
  dailyCategories?: string[] | null
  excludePlannedFromDaily?: boolean
}): { ctx: DailyFilterContext; resolvedCategories: DailyCategoryRef[] } {
  const resolvedCategories = resolveEffectiveDailyCategories(params.dailyCategories, params.categories)
  const dailyCategoryIds = new Set(resolvedCategories.map(c => c.id))
  const categoryNameById = new Map<string, string>()
  for (const c of params.categories) {
    categoryNameById.set(c.id, c.name)
  }

  const activePlanTagsByMonth = new Map<string, ActivePlanTagRule[]>()
  for (const plan of params.plannedExpenses) {
    const parsed = parseLinkedTag(plan.linked_tag)
    if (!parsed.normTag || parsed.mode === 'label' || !plan.month) continue
    let bucket = activePlanTagsByMonth.get(plan.month)
    if (!bucket) {
      bucket = []
      activePlanTagsByMonth.set(plan.month, bucket)
    }
    bucket.push({ normTag: parsed.normTag, sinceDate: parsed.sinceDate })
  }

  return {
    resolvedCategories,
    ctx: {
      dailyCategoryIds,
      categoryNameById,
      activePlanTagsByMonth,
      excludePlannedFromDaily: params.excludePlannedFromDaily !== false,
    },
  }
}

export type DailyFilterableTransaction = Pick<
  Transaction,
  'type' | 'category_id' | 'occurred_at' | 'merchant' | 'description' | 'planned_expense_id' | 'exclude_from_daily' | 'metadata'
>

/**
 * Checks whether a single transaction counts toward Daily Safe-to-Spend:
 * 1) Expense only (never transfer or income -> is_transfer = false)
 * 2) Category belongs to selected `daily_categories`
 * 3) `exclude_from_daily` is false
 * 4) If `excludePlannedFromDaily` is enabled: `planned_expense_id` is null AND
 *    no transaction tag/category matches any active `planned_expenses.linked_tag` for that month.
 */
export function isTransactionInDailyBudget(
  tx: DailyFilterableTransaction,
  ctx: DailyFilterContext,
): boolean {
  if (tx.type !== 'expense') return false
  if (!tx.category_id || !ctx.dailyCategoryIds.has(tx.category_id)) return false
  if (Boolean(tx.exclude_from_daily)) return false

  if (ctx.excludePlannedFromDaily) {
    if (tx.planned_expense_id) return false
    const txDateIso = String(tx.occurred_at || '').slice(0, 10)
    const txMonth = txDateIso.slice(0, 7)
    const monthRules = txMonth ? ctx.activePlanTagsByMonth.get(txMonth) : undefined
    if (monthRules && monthRules.length > 0) {
      const txTags = extractTransactionTags(tx, ctx.categoryNameById)
      for (const rule of monthRules) {
        if (!txTags.has(rule.normTag)) continue
        if (rule.sinceDate && txDateIso < rule.sinceDate) continue
        return false
      }
    }
  }

  return true
}

function shortenCategoryLabel(name: string): string {
  const norm = normalizeCategoryName(name)
  if (norm === 'продукти') return 'їжа'
  if (norm.includes('кафе')) return 'кава'
  if (norm === 'транспорт') return 'транспорт'
  if (norm.includes('фігня')) return 'дрібниці'
  return name.trim().toLowerCase()
}

export function formatDailyCategoriesSummary(categories: Array<{ name: string }>): string {
  if (!categories.length) return 'Категорії не вибрано'
  const shortNames = categories.map(c => shortenCategoryLabel(c.name))
  const visible = shortNames.slice(0, 3)
  const extra = shortNames.length - visible.length
  const joined = visible.join(', ')
  const capitalized = joined.charAt(0).toUpperCase() + joined.slice(1)
  return extra > 0 ? `${capitalized} +${extra}` : capitalized
}

export interface DailySpentStats {
  weekDailySpentUah: number
  monthDailySpentUah: number
  todayDailySpentUah: number
  last30dDailySpentUah: number
  last30dDaysCovered: number
  avgWeeklyDailySpend30dUah: number
  last30dByCategory: Array<{ name: string; amountUah: number; count: number }>
  excludedCountWeek: number
  excludedCount30d: number
  resolvedCategories: DailyCategoryRef[]
  shortSummary: string
}

export function computeDailySpentStats<T extends DailyFilterableTransaction>(params: {
  transactions: T[]
  categories: DailyCategoryRef[]
  plannedExpenses: Array<Pick<PlannedExpense, 'month' | 'linked_tag'>>
  dailyCategories?: string[] | null
  excludePlannedFromDaily?: boolean
  getTxUah: (tx: T) => number
  refDate?: Date
}): DailySpentStats {
  const now = params.refDate || new Date()
  const weekRange = getWeekRange(now)
  const monthRange = getMonthRange(now)
  const weekStartMs = weekRange.startDate.getTime()
  const weekEndMs = weekRange.endDate.getTime()
  const monthStartMs = new Date(`${monthRange.start}T00:00:00`).getTime()
  const monthEndMs = new Date(`${monthRange.end}T23:59:59.999`).getTime()
  const cutoff30Ms = now.getTime() - 30 * 24 * 60 * 60 * 1000
  const todayIso = toIsoDateOnly(now)

  const { ctx, resolvedCategories } = buildDailyFilterContext({
    categories: params.categories,
    plannedExpenses: params.plannedExpenses,
    dailyCategories: params.dailyCategories,
    excludePlannedFromDaily: params.excludePlannedFromDaily,
  })

  let weekDailySpent = 0
  let monthDailySpent = 0
  let todayDailySpent = 0
  let last30dDailySpent = 0
  let excludedCountWeek = 0
  let excludedCount30d = 0
  let oldest30dTxMs = now.getTime()
  let hasAny30dExpense = false

  const cat30Map = new Map<string, { name: string; amountUah: number; count: number }>()

  for (const tx of params.transactions) {
    if (tx.type !== 'expense') continue
    const d = new Date(tx.occurred_at)
    const ms = d.getTime()
    if (Number.isNaN(ms)) continue

    const inWeek = ms >= weekStartMs && ms <= weekEndMs
    const inMonth = ms >= monthStartMs && ms <= monthEndMs
    const in30d = ms >= cutoff30Ms && ms <= now.getTime()
    const isToday = toIsoDateOnly(d) === todayIso

    if (in30d) {
      hasAny30dExpense = true
      if (ms < oldest30dTxMs) oldest30dTxMs = ms
    }

    if (!isTransactionInDailyBudget(tx, ctx)) {
      if (inWeek) excludedCountWeek += 1
      if (in30d) excludedCount30d += 1
      continue
    }

    const val = Math.max(0, Number(params.getTxUah(tx)) || 0)
    if (inWeek) weekDailySpent += val
    if (inMonth) monthDailySpent += val
    if (isToday) todayDailySpent += val
    if (in30d) {
      last30dDailySpent += val
      const catName = (tx.category_id && ctx.categoryNameById.get(tx.category_id)) || 'Інше'
      const entry = cat30Map.get(catName) || { name: catName, amountUah: 0, count: 0 }
      entry.amountUah += val
      entry.count += 1
      cat30Map.set(catName, entry)
    }
  }

  const rawSpanDays = hasAny30dExpense
    ? Math.ceil((now.getTime() - oldest30dTxMs) / (24 * 60 * 60 * 1000)) + 1
    : 30
  const last30dDaysCovered = Math.max(7, Math.min(30, rawSpanDays))
  const avgWeeklyDailySpend30dUah = last30dDailySpent > 0
    ? Math.round((last30dDailySpent / last30dDaysCovered) * 7)
    : 0

  const last30dByCategory = Array.from(cat30Map.values())
    .map(c => ({ ...c, amountUah: Math.round(c.amountUah) }))
    .sort((a, b) => b.amountUah - a.amountUah)

  return {
    weekDailySpentUah: Math.round(weekDailySpent),
    monthDailySpentUah: Math.round(monthDailySpent),
    todayDailySpentUah: Math.round(todayDailySpent),
    last30dDailySpentUah: Math.round(last30dDailySpent),
    last30dDaysCovered,
    avgWeeklyDailySpend30dUah,
    last30dByCategory,
    excludedCountWeek,
    excludedCount30d,
    resolvedCategories,
    shortSummary: formatDailyCategoriesSummary(resolvedCategories),
  }
}
