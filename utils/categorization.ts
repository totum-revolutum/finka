import type { Category, CategoryRule, TransactionType } from '~/types/finance'

export interface CategorizationMatch {
  categoryId: string | null
  matchedBy: 'rule' | 'ai' | 'manual'
  matchedRulePattern?: string
}

/**
 * Matches a transaction against user's saved category_rules first (sorted by priority DESC),
 * then falls back to Gemini's suggestedCategory name matched against user's categories.
 */
export function resolveTransactionCategory(params: {
  merchant: string
  description: string
  type: TransactionType
  suggestedCategory: string
  rules: CategoryRule[]
  categories: Category[]
}): CategorizationMatch {
  const haystack = `${params.merchant || ''} ${params.description || ''}`.toLowerCase().trim()

  // 1. If it's a transfer, prefer the transfer category directly
  if (params.type === 'transfer') {
    const transferCat = params.categories.find(c => c.type === 'transfer')
    if (transferCat) {
      return { categoryId: transferCat.id, matchedBy: 'rule' }
    }
  }

  // 2. Check saved category_rules (highest priority first)
  const sortedRules = [...params.rules].sort((a, b) => b.priority - a.priority)
  for (const rule of sortedRules) {
    const pattern = (rule.pattern || '').trim()
    if (!pattern) continue

    let matched = false
    if (rule.match_type === 'exact') {
      matched = (params.merchant || '').toLowerCase().trim() === pattern.toLowerCase()
        || haystack === pattern.toLowerCase()
    }
    else if (rule.match_type === 'regex') {
      try {
        matched = new RegExp(pattern, 'i').test(haystack)
      }
      catch {
        matched = false
      }
    }
    else {
      // default: contains
      matched = haystack.includes(pattern.toLowerCase())
    }

    if (matched) {
      const catExists = params.categories.some(c => c.id === rule.category_id)
      if (catExists) {
        return {
          categoryId: rule.category_id,
          matchedBy: 'rule',
          matchedRulePattern: rule.pattern,
        }
      }
    }
  }

  // 3. Fallback to Gemini suggestedCategory name
  const suggested = (params.suggestedCategory || '').toLowerCase().trim()
  if (suggested) {
    const exactMatch = params.categories.find(
      c => c.name.toLowerCase() === suggested && (c.type === params.type || params.type === 'transfer'),
    )
    if (exactMatch) {
      return { categoryId: exactMatch.id, matchedBy: 'ai' }
    }

    const partialMatch = params.categories.find(
      c => (c.name.toLowerCase().includes(suggested) || suggested.includes(c.name.toLowerCase()))
        && c.type === params.type,
    )
    if (partialMatch) {
      return { categoryId: partialMatch.id, matchedBy: 'ai' }
    }
  }

  // 4. Default fallback category ("Інші витрати" / "Інший дохід")
  const fallback = params.categories.find(
    c => c.type === params.type && c.name.toLowerCase().includes('інш'),
  ) || params.categories.find(c => c.type === params.type)

  return {
    categoryId: fallback?.id ?? null,
    matchedBy: 'ai',
  }
}
