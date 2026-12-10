import type { Category, PlannedExpense, Transaction } from '~/types/finance'

export interface LinkedEnvelopeTransaction {
  id: string
  title: string
  merchant: string | null
  description: string
  occurred_at: string
  amount: number
  currency: string
  amountUah: number
  matchedBy: 'direct' | 'tag'
}

export interface PlannedEnvelopeProgress {
  planId: string
  limitUah: number
  spentUah: number
  remainingUah: number
  overspentUah: number
  progressPct: number
  isEnvelope: boolean
  isFullySpent: boolean
  linkedTag: string | null
  transactions: LinkedEnvelopeTransaction[]
}

export function normalizeEnvelopeTag(raw?: string | null): string {
  if (!raw) return ''
  return String(raw).trim().replace(/^#+/, '').trim().toLowerCase()
}

/**
 * Extracts normalized tags from a transaction:
 * - its assigned category name (e.g. "Подарунки", "Авто")
 * - any `#hashtags` in description or merchant (e.g. "#подарунки", "#нг")
 * - any `metadata.tags` strings if present
 */
export function extractTransactionTags(
  tx: Pick<Transaction, 'category_id' | 'merchant' | 'description' | 'metadata'>,
  categoryNameById: Map<string, string>,
): Set<string> {
  const tags = new Set<string>()

  if (tx.category_id) {
    const catName = categoryNameById.get(tx.category_id)
    const normCat = normalizeEnvelopeTag(catName)
    if (normCat) tags.add(normCat)
  }

  const metaTags = (tx.metadata as any)?.tags
  if (Array.isArray(metaTags)) {
    for (const item of metaTags) {
      const norm = normalizeEnvelopeTag(typeof item === 'string' ? item : '')
      if (norm) tags.add(norm)
    }
  }

  const text = `${tx.merchant || ''} ${tx.description || ''}`
  const hashMatches = text.match(/#([\p{L}\p{N}_-]{2,40})/gu)
  if (hashMatches) {
    for (const m of hashMatches) {
      const norm = normalizeEnvelopeTag(m)
      if (norm) tags.add(norm)
    }
  }

  return tags
}

/**
 * Collects clean, deduplicated tag suggestions (expense categories + #tags used in transactions)
 * for autocomplete in the PlannedExpenseModal.
 */
export function collectAvailableEnvelopeTags(
  categories: Pick<Category, 'name' | 'type'>[],
  transactions: Pick<Transaction, 'merchant' | 'description' | 'metadata'>[],
): string[] {
  const seen = new Map<string, string>()

  for (const cat of categories) {
    if (cat.type !== 'expense') continue
    const clean = String(cat.name || '').trim()
    const norm = normalizeEnvelopeTag(clean)
    if (norm && !seen.has(norm)) {
      seen.set(norm, clean)
    }
  }

  for (const tx of transactions) {
    const metaTags = (tx.metadata as any)?.tags
    if (Array.isArray(metaTags)) {
      for (const item of metaTags) {
        if (typeof item !== 'string') continue
        const clean = item.trim().replace(/^#+/, '')
        const norm = normalizeEnvelopeTag(clean)
        if (norm && !seen.has(norm)) seen.set(norm, clean)
      }
    }
    const text = `${tx.merchant || ''} ${tx.description || ''}`
    const hashMatches = text.match(/#([\p{L}\p{N}_-]{2,40})/gu)
    if (hashMatches) {
      for (const m of hashMatches) {
        const clean = m.replace(/^#+/, '')
        const norm = normalizeEnvelopeTag(clean)
        if (norm && !seen.has(norm)) seen.set(norm, clean)
      }
    }
  }

  return Array.from(seen.values())
}

/**
 * Single Source of Truth for Planned Expense Envelope math.
 * Used identically in pages/plan.vue, pages/debts.vue, debtObligations.ts, and server/utils/financeCalculator.ts.
 *
 * Rules:
 * - Only `expense` transactions within `plan.month` ('YYYY-MM') count.
 * - A transaction matches a plan if:
 *   1) `tx.planned_expense_id === plan.id` (direct manual link — takes priority over any tag), OR
 *   2) `!tx.planned_expense_id` AND `plan.linked_tag` matches one of the transaction's tags/category (case-insensitive).
 * - `remainingUah`:
 *   - if `plan.is_paid === true` -> 0 (manually closed envelope releases any remaining limit)
 *   - else -> `Math.max(0, limitUah - spentUah)`
 */
export function computePlannedEnvelopesMap(params: {
  plannedExpenses: PlannedExpense[]
  transactions: Array<Pick<Transaction, 'id' | 'type' | 'amount' | 'currency' | 'amount_uah' | 'exchange_rate' | 'category_id' | 'merchant' | 'description' | 'occurred_at' | 'planned_expense_id' | 'metadata'>>
  categories: Array<Pick<Category, 'id' | 'name'>>
  toUah: (amount: number, currency: string) => number
  getTxUah: (tx: any) => number
}): Map<string, PlannedEnvelopeProgress> {
  const { plannedExpenses, transactions, categories, toUah, getTxUah } = params
  const result = new Map<string, PlannedEnvelopeProgress>()
  if (plannedExpenses.length === 0) return result

  const catNameMap = new Map<string, string>()
  for (const c of categories) {
    catNameMap.set(c.id, c.name)
  }

  const validPlanIds = new Set(plannedExpenses.map(p => p.id))

  // Pre-group expense transactions by YYYY-MM
  const txByMonth = new Map<string, Array<{
    tx: (typeof transactions)[number]
    amountUah: number
    tags: Set<string>
  }>>()

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue
    const monthKey = String(tx.occurred_at || '').slice(0, 7)
    if (!monthKey || monthKey.length !== 7) continue

    const amountUah = Math.max(0, Number(getTxUah(tx)) || 0)
    const tags = extractTransactionTags(tx, catNameMap)
    const bucket = txByMonth.get(monthKey)
    if (bucket) {
      bucket.push({ tx, amountUah, tags })
    }
    else {
      txByMonth.set(monthKey, [{ tx, amountUah, tags }])
    }
  }

  for (const plan of plannedExpenses) {
    const limitUah = Math.max(0, Math.round(toUah(Number(plan.amount) || 0, plan.currency || 'UAH')))
    const linkedTagClean = plan.linked_tag ? String(plan.linked_tag).trim().replace(/^#+/, '') : null
    const linkedTagNorm = normalizeEnvelopeTag(linkedTagClean)
    const monthBucket = txByMonth.get(plan.month) || []

    const matched: LinkedEnvelopeTransaction[] = []
    let spentRaw = 0

    for (const entry of monthBucket) {
      const directId = entry.tx.planned_expense_id || null
      // Ignore direct links pointing to another existing plan
      if (directId && directId !== plan.id && validPlanIds.has(directId)) {
        continue
      }

      let matchedBy: 'direct' | 'tag' | null = null
      if (directId === plan.id) {
        matchedBy = 'direct'
      }
      else if (!directId && linkedTagNorm && entry.tags.has(linkedTagNorm)) {
        matchedBy = 'tag'
      }

      if (!matchedBy) continue

      spentRaw += entry.amountUah
      matched.push({
        id: entry.tx.id,
        title: entry.tx.merchant || entry.tx.description || 'Витрата',
        merchant: entry.tx.merchant || null,
        description: entry.tx.description || '',
        occurred_at: entry.tx.occurred_at,
        amount: Number(entry.tx.amount) || 0,
        currency: entry.tx.currency || 'UAH',
        amountUah: Math.round(entry.amountUah),
        matchedBy,
      })
    }

    matched.sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())

    const spentUah = Math.round(spentRaw)
    const remainingUah = plan.is_paid ? 0 : Math.max(0, limitUah - spentUah)
    const overspentUah = !plan.is_paid && spentUah > limitUah ? spentUah - limitUah : 0
    const progressPct = limitUah > 0 ? Math.min(100, Math.round((spentUah / limitUah) * 100)) : 0
    const isEnvelope = Boolean(linkedTagClean || spentUah > 0 || matched.length > 0)
    const isFullySpent = !plan.is_paid && limitUah > 0 && spentUah >= limitUah

    result.set(plan.id, {
      planId: plan.id,
      limitUah,
      spentUah,
      remainingUah,
      overspentUah,
      progressPct,
      isEnvelope,
      isFullySpent,
      linkedTag: linkedTagClean || null,
      transactions: matched,
    })
  }

  return result
}
