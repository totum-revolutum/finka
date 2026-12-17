import type { Category, PlannedExpense, Transaction } from '~/types/finance'

export type TagMatchMode = 'month' | 'since' | 'label'

export interface ParsedLinkedTag {
  tag: string | null
  normTag: string
  mode: TagMatchMode
  sinceDate: string | null // 'YYYY-MM-DD' when mode === 'since'
}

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
  linkedTagMode: TagMatchMode
  linkedTagSinceDate: string | null
  transactions: LinkedEnvelopeTransaction[]
}

export function normalizeEnvelopeTag(raw?: string | null): string {
  if (!raw) return ''
  return String(raw).trim().replace(/^#+/, '').trim().toLowerCase()
}

/**
 * Parses `planned_expenses.linked_tag` into display tag + matching mode:
 * - "label:Собаки"            -> visual badge only, does NOT auto-pull transactions by tag
 * - "since:2026-12-17|Собаки" -> auto-pulls tag transactions with date >= 2026-12-17 only
 * - "Подарунки"               -> auto-pulls all tag transactions for the whole month (legacy default)
 */
export function parseLinkedTag(raw?: string | null): ParsedLinkedTag {
  if (!raw) {
    return { tag: null, normTag: '', mode: 'month', sinceDate: null }
  }
  const trimmed = String(raw).trim()
  if (!trimmed) {
    return { tag: null, normTag: '', mode: 'month', sinceDate: null }
  }

  const labelMatch = trimmed.match(/^label:(.+)$/i)
  if (labelMatch) {
    const clean = labelMatch[1].trim().replace(/^#+/, '').trim()
    return {
      tag: clean || null,
      normTag: normalizeEnvelopeTag(clean),
      mode: 'label',
      sinceDate: null,
    }
  }

  const sinceMatch = trimmed.match(/^since:(\d{4}-\d{2}-\d{2})\|(.+)$/i)
  if (sinceMatch) {
    const sinceDate = sinceMatch[1]
    const clean = sinceMatch[2].trim().replace(/^#+/, '').trim()
    return {
      tag: clean || null,
      normTag: normalizeEnvelopeTag(clean),
      mode: 'since',
      sinceDate,
    }
  }

  const clean = trimmed.replace(/^#+/, '').trim()
  return {
    tag: clean || null,
    normTag: normalizeEnvelopeTag(clean),
    mode: 'month',
    sinceDate: null,
  }
}

export function encodeLinkedTag(
  rawTag?: string | null,
  mode: TagMatchMode = 'month',
  sinceDate?: string | null,
): string | null {
  const clean = String(rawTag || '').trim().replace(/^#+/, '').trim()
  if (!clean) return null
  if (mode === 'label') return `label:${clean}`
  if (mode === 'since') {
    const iso = (sinceDate || new Date().toISOString().slice(0, 10)).slice(0, 10)
    return `since:${iso}|${clean}`
  }
  return clean
}

export function doesTransactionMatchPlanTag(
  txDateIso: string,
  txTags: Set<string>,
  rawLinkedTag?: string | null,
): boolean {
  const parsed = parseLinkedTag(rawLinkedTag)
  if (!parsed.normTag || parsed.mode === 'label') return false
  if (!txTags.has(parsed.normTag)) return false
  if (parsed.mode === 'since' && parsed.sinceDate && txDateIso.slice(0, 10) < parsed.sinceDate) {
    return false
  }
  return true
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
 * - Pass 1 (Direct link): `tx.planned_expense_id === plan.id` claims the tx exclusively for that plan.
 * - Pass 2 (Tag auto-match, claim-once): plans are processed chronologically (`created_at` ascending);
 *   an unclaimed tx matches if `linked_tag` mode is `'month'` (whole month) or `'since'` (`txDate >= sinceDate`).
 *   Mode `'label'` is a visual badge only and never auto-pulls transactions.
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
    dateIso: string
    amountUah: number
    tags: Set<string>
  }>>()

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue
    const dateIso = String(tx.occurred_at || '').slice(0, 10)
    const monthKey = dateIso.slice(0, 7)
    if (!monthKey || monthKey.length !== 7) continue

    const amountUah = Math.max(0, Number(getTxUah(tx)) || 0)
    const tags = extractTransactionTags(tx, catNameMap)
    const bucket = txByMonth.get(monthKey)
    const rec = { tx, dateIso, amountUah, tags }
    if (bucket) {
      bucket.push(rec)
    }
    else {
      txByMonth.set(monthKey, [rec])
    }
  }

  // Process oldest plans first so earlier envelopes claim old receipts before newer ones
  const sortedPlans = plannedExpenses.slice().sort((a, b) =>
    String(a.created_at || '').localeCompare(String(b.created_at || '')),
  )

  const matchedByPlanId = new Map<string, LinkedEnvelopeTransaction[]>()
  const spentRawByPlanId = new Map<string, number>()
  const claimedTxIds = new Set<string>()

  for (const plan of sortedPlans) {
    matchedByPlanId.set(plan.id, [])
    spentRawByPlanId.set(plan.id, 0)
  }

  // Pass 1: Direct manual links (`tx.planned_expense_id === plan.id`) take absolute priority
  for (const plan of sortedPlans) {
    const monthBucket = txByMonth.get(plan.month) || []
    for (const entry of monthBucket) {
      if (entry.tx.planned_expense_id === plan.id) {
        claimedTxIds.add(entry.tx.id)
        spentRawByPlanId.set(plan.id, (spentRawByPlanId.get(plan.id) || 0) + entry.amountUah)
        matchedByPlanId.get(plan.id)!.push({
          id: entry.tx.id,
          title: entry.tx.merchant || entry.tx.description || 'Витрата',
          merchant: entry.tx.merchant || null,
          description: entry.tx.description || '',
          occurred_at: entry.tx.occurred_at,
          amount: Number(entry.tx.amount) || 0,
          currency: entry.tx.currency || 'UAH',
          amountUah: Math.round(entry.amountUah),
          matchedBy: 'direct',
        })
      }
    }
  }

  // Pass 2: Tag auto-matching (claim-once per transaction, respecting `mode: 'month' | 'since' | 'label'`)
  for (const plan of sortedPlans) {
    const parsed = parseLinkedTag(plan.linked_tag)
    if (!parsed.normTag || parsed.mode === 'label') continue

    const monthBucket = txByMonth.get(plan.month) || []
    for (const entry of monthBucket) {
      if (claimedTxIds.has(entry.tx.id)) continue
      const directId = entry.tx.planned_expense_id || null
      if (directId && validPlanIds.has(directId)) continue

      if (!doesTransactionMatchPlanTag(entry.dateIso, entry.tags, plan.linked_tag)) continue

      claimedTxIds.add(entry.tx.id)
      spentRawByPlanId.set(plan.id, (spentRawByPlanId.get(plan.id) || 0) + entry.amountUah)
      matchedByPlanId.get(plan.id)!.push({
        id: entry.tx.id,
        title: entry.tx.merchant || entry.tx.description || 'Витрата',
        merchant: entry.tx.merchant || null,
        description: entry.tx.description || '',
        occurred_at: entry.tx.occurred_at,
        amount: Number(entry.tx.amount) || 0,
        currency: entry.tx.currency || 'UAH',
        amountUah: Math.round(entry.amountUah),
        matchedBy: 'tag',
      })
    }
  }

  for (const plan of plannedExpenses) {
    const parsed = parseLinkedTag(plan.linked_tag)
    const limitUah = Math.max(0, Math.round(toUah(Number(plan.amount) || 0, plan.currency || 'UAH')))
    const matched = (matchedByPlanId.get(plan.id) || []).sort(
      (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
    )
    const spentUah = Math.round(spentRawByPlanId.get(plan.id) || 0)
    const remainingUah = plan.is_paid ? 0 : Math.max(0, limitUah - spentUah)
    const overspentUah = !plan.is_paid && spentUah > limitUah ? spentUah - limitUah : 0
    const progressPct = limitUah > 0 ? Math.min(100, Math.round((spentUah / limitUah) * 100)) : 0
    const isEnvelope = Boolean(
      (parsed.tag && parsed.mode !== 'label')
      || spentUah > 0
      || matched.length > 0,
    )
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
      linkedTag: parsed.tag,
      linkedTagMode: parsed.mode,
      linkedTagSinceDate: parsed.sinceDate,
      transactions: matched,
    })
  }

  return result
}
