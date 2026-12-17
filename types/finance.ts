export type CurrencyCode = 'UAH' | 'USD' | 'EUR' | 'GBP' | 'PLN' | 'USDT'
export type TransactionType = 'expense' | 'income' | 'transfer'
export type AccountType = 'card' | 'cash' | 'savings' | 'brokerage'
export type BankCode = 'monobank' | 'privatbank' | 'pumb' | 'sense' | 'cash' | 'other'
export type RuleMatchType = 'contains' | 'exact' | 'regex'
export type AssetType = 'currency' | 'ovdp' | 'etf' | 'crypto' | 'deposit' | 'other'

export type DebtPayoffStrategy = 'minimum' | 'balanced' | 'aggressive'

export interface UserSettings {
  user_id: string
  base_currency: 'UAH' | 'USD' | 'EUR'
  monthly_budget_uah: number
  weekly_budget_uah: number
  savings_reserve_uah: number
  expected_monthly_income_uah: number
  holiday_reserve_uah: number
  debt_payoff_strategy: DebtPayoffStrategy
  extra_debt_payment_uah: number
  daily_categories?: string[] | null
  daily_weekly_limit?: number | null
  exclude_planned_from_daily?: boolean
  theme: 'light' | 'dark' | 'system'
}

export interface DailyLimitRecommendation {
  recommendedWeeklyLimitUah: number
  recommendedDailyLimitUah: number
  avgWeeklyDailySpend30dUah: number
  totalDailySpend30dUah: number
  daysAnalyzed: number
  includedCategories: string[]
  excludedTransactionsCount: number
  rationale: string
  modelUsed: string
}

export interface Installment {
  id: string
  user_id: string
  account_id: string | null
  name: string
  total_amount: number
  remaining_amount: number
  monthly_payment: number
  monthly_fee_pct: number
  total_months: number
  paid_months: number
  payment_day: number
  currency: CurrencyCode
  is_active: boolean
  is_demo: boolean
  notes: string | null
  created_at?: string
}

export interface RecurringBill {
  id: string
  user_id: string
  account_id: string | null
  category_id: string | null
  name: string
  amount: number
  currency: CurrencyCode
  due_day: number
  is_essential: boolean
  is_active: boolean
  is_demo: boolean
  created_at?: string
}

export interface DebtPayoffPriorityItem {
  title: string
  kind: 'credit_card' | 'installment'
  action: string
  recommendedMonthlyUah: number
  reason: string
}

export interface DebtPayoffPlan {
  strategyName: string
  summary: string
  estimatedDebtFreeMonths: number
  estimatedInterestSavedUah: number
  recommendedMonthlyDebtBudgetUah: number
  snapshot?: {
    ownCashUah: number
    livingExpensesUah: number
    holidayReserveUah: number
    isDecemberAutoReserve: boolean
    mandatoryPaymentsUah: number
    mandatoryThisMonthTotalUah?: number
    mandatoryPaidThisMonthUah?: number
    mandatoryRemainingThisMonthUah?: number
    totalCreditCardDebtUah?: number
    totalInstallmentsDebtUah?: number
    realFreeCashUah: number
    currentFreeCashUah?: number
    reserveBeforeNextIncomeUah?: number
    projectedFreeCashUah?: number
    upcomingGuaranteedIncomeUah?: number
    upcomingExpectedIncomeUah?: number
    nextGuaranteedIncome?: { title: string; amountUah: number; expectedDate: string } | null
    maxAllowedDebtPaymentUah: number
  }
  recommendedLifeBudget: {
    foodAndEssentialsUah: number
    personalAndTreatsUah: number
    totalMonthlyUah: number
    dailySafeToSpendUah: number
  }
  thisMonthActions: string[]
  interestReductionTips: string[]
  priorityOrder: DebtPayoffPriorityItem[]
  savingsOpportunities: string[]
  modelUsed: string
  generatedAt: string
}

export interface Account {
  id: string
  user_id: string
  name: string
  type: AccountType
  bank: BankCode
  currency: CurrencyCode
  balance: number
  credit_limit: number
  credit_used: number
  monthly_interest_rate: number
  interest_day: number | null
  in_grace_period: boolean
  grace_amount_needed: number
  grace_due_day: number | null
  credit_transfer_fee_pct: number
  min_payment?: number | null
  color: string
  is_default: boolean
  is_archived: boolean
  is_demo: boolean
  created_at?: string
}

export interface Category {
  id: string
  user_id: string
  name: string
  type: TransactionType
  icon: string
  color: string
  monthly_budget: number | null
  is_system: boolean
}

export interface CategoryRule {
  id: string
  user_id: string
  pattern: string
  match_type: RuleMatchType
  category_id: string
  source: 'user' | 'ai' | 'demo'
  priority: number
}

export interface Transaction {
  id: string
  user_id: string
  account_id: string | null
  category_id: string | null
  type: TransactionType
  amount: number
  currency: CurrencyCode
  amount_uah: number
  exchange_rate: number
  merchant: string | null
  description: string
  occurred_at: string
  tx_hash: string | null
  transfer_pair_id: string | null
  planned_expense_id?: string | null
  exclude_from_daily?: boolean
  source: 'manual' | 'pdf_import' | 'demo'
  is_demo: boolean
  metadata?: Record<string, unknown>
  created_at?: string
}

export interface TopCategoryMetric {
  category_id: string | null
  name: string
  color: string
  amount_uah: number
  share_pct: number
  count: number
}

export interface LargestExpenseMetric {
  id: string
  merchant: string
  description: string
  amount_uah: number
  occurred_at: string
  category_name: string
}

export interface WeeklyReport {
  id: string
  user_id: string
  week_start: string
  week_end: string
  total_expense_uah: number
  total_income_uah: number
  prev_week_expense_uah: number
  delta_uah: number
  delta_pct: number | null
  top_categories: TopCategoryMetric[]
  largest_expenses: LargestExpenseMetric[]
  ai_summary: string
  ai_overspending_notes: string[]
  ai_tips: string[]
  model_used: string
  created_at?: string
}

export interface Asset {
  id: string
  user_id: string
  name: string
  ticker: string | null
  asset_type: AssetType
  quantity: number
  avg_buy_price: number
  current_price: number
  currency: 'UAH' | 'USD' | 'EUR' | 'GBP' | 'USDT'
  yield_pct: number | null
  maturity_date: string | null
  notes: string | null
  is_demo: boolean
  created_at?: string
}

export interface ExchangeRates {
  USD: { buy: number; sell: number; nbu: number }
  EUR: { buy: number; sell: number; nbu: number }
  GBP: { buy: number; sell: number; nbu: number }
  PLN: { buy: number; sell: number; nbu: number }
  source: 'monobank' | 'nbu' | 'fallback'
  updatedAt: string
}

export interface ParsedPdfTransaction {
  date: string
  amount: number
  currency: CurrencyCode
  merchant: string
  description: string
  type: TransactionType
  suggestedCategory: string
  suggestedRulePattern: string
}

export interface ReviewImportRow extends ParsedPdfTransaction {
  localId: string
  txHash: string
  isDuplicate: boolean
  selected: boolean
  categoryId: string | null
  matchedBy: 'rule' | 'ai' | 'manual'
  saveRule: boolean
  rulePattern: string
}

export type PlannedPriority = 'critical' | 'very_important' | 'important' | 'optional' | 'want'
export type IncomeCertainty = 'guaranteed' | 'expected'
export type WishlistPriority = 'high' | 'medium' | 'low'
export type WishlistStatus = 'wanted' | 'planned' | 'purchased'

export interface PlannedIncome {
  id: string
  user_id: string
  title: string
  amount: number
  currency: CurrencyCode
  expected_date: string // 'YYYY-MM-DD'
  certainty: IncomeCertainty
  is_received: boolean
  created_at?: string
}

export interface WishlistItem {
  id: string
  user_id: string
  title: string
  price: number
  currency: CurrencyCode
  url: string | null
  image_url: string | null
  note: string | null
  priority: WishlistPriority
  status: WishlistStatus
  created_at?: string
}

export interface PlannedExpense {
  id: string
  user_id: string
  title: string
  amount: number
  currency: CurrencyCode
  month: string // 'YYYY-MM'
  priority: PlannedPriority
  is_paid: boolean
  wishlist_item_id: string | null
  linked_tag?: string | null
  created_at?: string
}

export interface AiChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
}

export interface PortfolioAdvice {
  summary: string
  currencyOutlook: string
  rebalanceTips: string[]
  freeCashSuggestion: string
  riskLevel: 'low' | 'medium' | 'high'
  generatedAt: string
}
