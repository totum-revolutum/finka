import type {
  Account,
  Asset,
  Category,
  CategoryRule,
  CurrencyCode,
  IncomeCertainty,
  Installment,
  PlannedExpense,
  PlannedIncome,
  PlannedPriority,
  RecurringBill,
  Transaction,
  TransactionType,
  UserSettings,
  WeeklyReport,
  WishlistItem,
} from '~/types/finance'
import { safeHttpUrl } from '~/utils/format'
import { computeTxHashClient } from '~/utils/hash'
import { buildLocalPreviewData } from '~/utils/localDemoData'

const DEFAULT_SETTINGS: UserSettings = {
  user_id: '',
  base_currency: 'UAH',
  monthly_budget_uah: 30000,
  weekly_budget_uah: 7500,
  savings_reserve_uah: 5000,
  expected_monthly_income_uah: 0,
  holiday_reserve_uah: 0,
  debt_payoff_strategy: 'balanced',
  extra_debt_payment_uah: 0,
  daily_categories: null,
  daily_weekly_limit: 5000,
  exclude_planned_from_daily: true,
  theme: 'system',
}

export function useFinanceStore() {
  const supabase = useSupabaseClient<any>()
  const user = useSupabaseUser()
  const { getRateToUah } = useRates()

  const accounts = useState<Account[]>('finka-accounts', () => [])
  const categories = useState<Category[]>('finka-categories', () => [])
  const categoryRules = useState<CategoryRule[]>('finka-rules', () => [])
  const transactions = useState<Transaction[]>('finka-transactions', () => [])
  const assets = useState<Asset[]>('finka-assets', () => [])
  const installments = useState<Installment[]>('finka-installments', () => [])
  const recurringBills = useState<RecurringBill[]>('finka-recurring-bills', () => [])
  const plannedExpenses = useState<PlannedExpense[]>('finka-planned-expenses', () => [])
  const plannedIncomes = useState<PlannedIncome[]>('finka-planned-incomes', () => [])
  const wishlistItems = useState<WishlistItem[]>('finka-wishlist-items', () => [])
  const weeklyReports = useState<WeeklyReport[]>('finka-weekly-reports', () => [])
  const settings = useState<UserSettings>('finka-settings', () => ({ ...DEFAULT_SETTINGS }))

  const initialized = useState<boolean>('finka-store-initialized', () => false)
  const loading = useState<boolean>('finka-store-loading', () => false)
  const error = useState<string | null>('finka-store-error', () => null)
  const rolloverCount = useState<number>('finka-plan-rollover-count', () => 0)
  const rolloverCheckedMonth = useState<string>('finka-plan-rollover-checked', () => '')

  const runtimeConfig = useRuntimeConfig()
  const isDemoPreview = computed(() => Boolean(runtimeConfig.public.isDemoPreview))

  function getUserId(): string | null {
    if (isDemoPreview.value) return 'local-preview-user'
    return user.value?.id || (user.value as any)?.sub || null
  }

  async function loadAll(force = false) {
    if (isDemoPreview.value) {
      if (initialized.value && !force) return
      const demo = buildLocalPreviewData()
      accounts.value = demo.accounts
      categories.value = demo.categories
      categoryRules.value = demo.categoryRules
      transactions.value = demo.transactions
      assets.value = demo.assets
      installments.value = demo.installments
      recurringBills.value = demo.recurringBills
      plannedExpenses.value = demo.plannedExpenses
      plannedIncomes.value = demo.plannedIncomes
      wishlistItems.value = demo.wishlistItems
      weeklyReports.value = demo.weeklyReports
      settings.value = demo.settings
      initialized.value = true
      return
    }

    const uid = getUserId()
    if (!uid) return
    if (initialized.value && !force) return

    loading.value = true
    error.value = null
    try {
      // Ensure user has default categories/accounts even if created before SQL trigger
      await supabase.rpc('bootstrap_user_profile')

      const [accRes, catRes, ruleRes, txRes, assetRes, repRes, setRes, instRes, billRes, planRes, incRes, wishRes] = await Promise.all([
        supabase.from('accounts').select('*').eq('is_archived', false).order('is_default', { ascending: false }).order('created_at', { ascending: true }),
        supabase.from('categories').select('*').order('type').order('name'),
        supabase.from('category_rules').select('*').order('priority', { ascending: false }),
        supabase.from('transactions').select('*').order('occurred_at', { ascending: false }).limit(500),
        supabase.from('assets').select('*').order('created_at', { ascending: false }),
        supabase.from('weekly_reports').select('*').order('week_start', { ascending: false }).limit(20),
        supabase.from('user_settings').select('*').maybeSingle(),
        supabase.from('installments').select('*').eq('is_active', true).order('payment_day', { ascending: true }),
        supabase.from('recurring_bills').select('*').eq('is_active', true).order('due_day', { ascending: true }),
        supabase.from('planned_expenses').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('planned_incomes').select('*').order('expected_date', { ascending: true }).limit(100),
        supabase.from('wishlist_items').select('*').order('created_at', { ascending: false }).limit(200),
      ])

      if (accRes.error) throw accRes.error
      if (catRes.error) throw catRes.error
      if (ruleRes.error) throw ruleRes.error
      if (txRes.error) throw txRes.error
      if (assetRes.error) throw assetRes.error
      if (repRes.error) throw repRes.error

      const localMinPayMap = readLocalMinPayments()
      accounts.value = (accRes.data || []).map((a: any) => ({
        ...a,
        balance: Number(a.balance || 0),
        credit_limit: Number(a.credit_limit || 0),
        credit_used: Number(a.credit_used || 0),
        monthly_interest_rate: Number(a.monthly_interest_rate || 0),
        interest_day: a.interest_day != null ? Number(a.interest_day) : null,
        in_grace_period: Boolean(a.in_grace_period),
        grace_amount_needed: Number(a.grace_amount_needed || 0),
        grace_due_day: a.grace_due_day != null ? Number(a.grace_due_day) : null,
        credit_transfer_fee_pct: a.credit_transfer_fee_pct != null ? Number(a.credit_transfer_fee_pct) : 4,
        min_payment: a.min_payment != null && Number(a.min_payment) > 0
          ? Number(a.min_payment)
          : (localMinPayMap[a.id] ?? null),
      }))
      categories.value = (catRes.data || []).map((c: any) => ({
        ...c,
        monthly_budget: c.monthly_budget != null ? Number(c.monthly_budget) : null,
      }))
      categoryRules.value = ruleRes.data || []
      const localTxPlanLinks = readLocalStringMap(LOCAL_TX_PLAN_LINKS_KEY)
      const localTxExcludeDaily = readLocalStringMap(LOCAL_TX_EXCLUDE_DAILY_KEY)
      transactions.value = (txRes.data || []).map((t: any) => ({
        ...t,
        amount: Number(t.amount),
        amount_uah: Number(t.amount_uah),
        exchange_rate: Number(t.exchange_rate),
        planned_expense_id: t.planned_expense_id ?? localTxPlanLinks[t.id] ?? null,
        exclude_from_daily: t.exclude_from_daily !== undefined && t.exclude_from_daily !== null
          ? Boolean(t.exclude_from_daily)
          : localTxExcludeDaily[t.id] === '1',
      }))
      assets.value = (assetRes.data || []).map((a: any) => ({
        ...a,
        quantity: Number(a.quantity),
        avg_buy_price: Number(a.avg_buy_price),
        current_price: Number(a.current_price),
        yield_pct: a.yield_pct != null ? Number(a.yield_pct) : null,
      }))
      weeklyReports.value = (repRes.data || []).map((r: any) => ({
        ...r,
        total_expense_uah: Number(r.total_expense_uah),
        total_income_uah: Number(r.total_income_uah),
        prev_week_expense_uah: Number(r.prev_week_expense_uah),
        delta_uah: Number(r.delta_uah),
        delta_pct: r.delta_pct != null ? Number(r.delta_pct) : null,
      }))
      if (setRes.data) {
        const localDaily = readLocalDailySettings()
        const dbHasDailyCategories = Object.prototype.hasOwnProperty.call(setRes.data, 'daily_categories')
        const dbHasDailyLimit = Object.prototype.hasOwnProperty.call(setRes.data, 'daily_weekly_limit')
        const dbHasExcludePlanned = Object.prototype.hasOwnProperty.call(setRes.data, 'exclude_planned_from_daily')

        settings.value = {
          ...DEFAULT_SETTINGS,
          ...setRes.data,
          monthly_budget_uah: Number(setRes.data.monthly_budget_uah ?? 30000),
          weekly_budget_uah: Number(setRes.data.weekly_budget_uah ?? 7500),
          savings_reserve_uah: Number(setRes.data.savings_reserve_uah ?? 5000),
          expected_monthly_income_uah: Number(setRes.data.expected_monthly_income_uah ?? 0),
          holiday_reserve_uah: Number(setRes.data.holiday_reserve_uah ?? 0),
          debt_payoff_strategy: setRes.data.debt_payoff_strategy || 'balanced',
          extra_debt_payment_uah: Number(setRes.data.extra_debt_payment_uah ?? 0),
          daily_categories: dbHasDailyCategories
            ? (Array.isArray(setRes.data.daily_categories) ? setRes.data.daily_categories : null)
            : (localDaily?.daily_categories ?? null),
          daily_weekly_limit: dbHasDailyLimit
            ? (setRes.data.daily_weekly_limit != null ? Number(setRes.data.daily_weekly_limit) : null)
            : (localDaily?.daily_weekly_limit ?? 5000),
          exclude_planned_from_daily: dbHasExcludePlanned
            ? Boolean(setRes.data.exclude_planned_from_daily)
            : (localDaily?.exclude_planned_from_daily ?? true),
        }
      }

      // Gracefully load installments & recurring_bills (empty array if migration not yet executed)
      installments.value = !instRes.error
        ? (instRes.data || []).map((i: any) => ({
            ...i,
            total_amount: Number(i.total_amount),
            remaining_amount: Number(i.remaining_amount),
            monthly_payment: Number(i.monthly_payment),
            monthly_fee_pct: Number(i.monthly_fee_pct || 0),
            total_months: Number(i.total_months),
            paid_months: Number(i.paid_months || 0),
            payment_day: Number(i.payment_day || 1),
          }))
        : []

      recurringBills.value = !billRes.error
        ? (billRes.data || []).map((b: any) => ({
            ...b,
            amount: Number(b.amount),
            due_day: Number(b.due_day || 1),
          }))
        : []

      const localPlanTags = readLocalStringMap(LOCAL_PLAN_TAGS_KEY)
      plannedExpenses.value = !planRes.error
        ? (planRes.data || []).map((p: any) => ({
            ...p,
            amount: Number(p.amount),
            is_paid: Boolean(p.is_paid),
            linked_tag: p.linked_tag ?? localPlanTags[p.id] ?? null,
          }))
        : []

      plannedIncomes.value = !incRes.error
        ? (incRes.data || []).map((i: any) => ({
            ...i,
            amount: Number(i.amount),
            is_received: Boolean(i.is_received),
          }))
        : []

      wishlistItems.value = !wishRes.error
        ? (wishRes.data || []).map((w: any) => ({
            ...w,
            price: Number(w.price || 0),
          }))
        : []

      // Automatically roll over unfinished (unpaid) planned expenses from earlier months into current month
      const nowMonthKey = new Date().toISOString().slice(0, 7)
      if (rolloverCheckedMonth.value !== nowMonthKey) {
        rolloverCheckedMonth.value = nowMonthKey
        const moved = await rolloverPastPlannedExpensesToMonth(nowMonthKey)
        if (moved > 0) {
          rolloverCount.value = moved
        }
      }

      initialized.value = true
    }
    catch (err: any) {
      error.value = err?.message || 'Не вдалося завантажити фінансові дані'
    }
    finally {
      loading.value = false
    }
  }

  function resetStore() {
    accounts.value = []
    categories.value = []
    categoryRules.value = []
    transactions.value = []
    assets.value = []
    installments.value = []
    recurringBills.value = []
    plannedExpenses.value = []
    plannedIncomes.value = []
    wishlistItems.value = []
    weeklyReports.value = []
    settings.value = { ...DEFAULT_SETTINGS }
    initialized.value = false
    error.value = null
  }

  /**
   * Smart balance + credit limit math:
   * - 'expense' (outflow): spends own funds first, then spills into credit_used (increases debt)
   * - 'income' (inflow): pays down credit_used (decreases debt) first, then adds remainder to own funds
   */
  function computeAccountDelta(acc: Account, direction: 'expense' | 'income', amountInAccCurrency: number) {
    let own = Number(acc.balance) || 0
    let used = Number(acc.credit_used) || 0
    const delta = Math.abs(Number(amountInAccCurrency) || 0)
    const hasLimit = (Number(acc.credit_limit) || 0) > 0 || used > 0

    if (!hasLimit) {
      own = Number((own + (direction === 'income' ? delta : -delta)).toFixed(2))
    }
    else if (direction === 'expense') {
      if (own >= delta) {
        own = Number((own - delta).toFixed(2))
      }
      else {
        const shortfall = delta - Math.max(0, own)
        own = 0
        used = Number((used + shortfall).toFixed(2))
      }
    }
    else {
      if (used >= delta) {
        used = Number((used - delta).toFixed(2))
      }
      else {
        const surplus = delta - used
        used = 0
        own = Number((own + surplus).toFixed(2))
      }
    }
    return { own, used }
  }

  function convertToAccountCurrency(amount: number, txCurrency: CurrencyCode, accCurrency: CurrencyCode): number {
    if (txCurrency === accCurrency) return amount
    const txRate = getRateToUah(txCurrency)
    const accRate = getRateToUah(accCurrency) || 1
    return Number(((amount * txRate) / accRate).toFixed(2))
  }

  async function applyAccountMovement(accountId: string, direction: 'expense' | 'income', amountNative: number) {
    const idx = accounts.value.findIndex(a => a.id === accountId)
    if (idx === -1) return
    const acc = accounts.value[idx]
    const next = computeAccountDelta(acc, direction, amountNative)
    if (!isDemoPreview.value) {
      const { error: updErr } = await supabase
        .from('accounts')
        .update({ balance: next.own, credit_used: next.used })
        .eq('id', acc.id)
      if (updErr) throw updErr
    }
    accounts.value[idx] = { ...acc, balance: next.own, credit_used: next.used }
  }

  async function applyBatchMovementsToAccount(
    accountId: string,
    items: Array<{ type: TransactionType; amount: number; currency: CurrencyCode }>,
  ) {
    const idx = accounts.value.findIndex(a => a.id === accountId)
    if (idx === -1) return
    let working: Account = { ...accounts.value[idx] }
    let changed = false

    for (const item of items) {
      if (item.type !== 'expense' && item.type !== 'income') continue
      const amountInAcc = convertToAccountCurrency(Math.abs(Number(item.amount) || 0), item.currency, working.currency)
      if (amountInAcc <= 0) continue
      const next = computeAccountDelta(working, item.type, amountInAcc)
      working = { ...working, balance: next.own, credit_used: next.used }
      changed = true
    }

    if (!changed) return

    if (!isDemoPreview.value) {
      const { error: updErr } = await supabase
        .from('accounts')
        .update({ balance: working.balance, credit_used: working.credit_used })
        .eq('id', working.id)
      if (updErr) throw updErr
    }
    accounts.value[idx] = working
  }

  async function addTransaction(payload: {
    account_id: string | null
    category_id: string | null
    type: TransactionType
    amount: number
    currency: CurrencyCode
    merchant?: string
    description: string
    occurred_at: string
    planned_expense_id?: string | null
    exclude_from_daily?: boolean
    source?: 'manual' | 'pdf_import' | 'demo'
    tx_hash?: string | null
  }) {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    const rate = getRateToUah(payload.currency)
    const amount = Math.abs(Number(payload.amount))
    const amountUah = Number((amount * rate).toFixed(2))
    const txHash = payload.tx_hash ?? await computeTxHashClient({
      date: payload.occurred_at,
      amount,
      currency: payload.currency,
      description: payload.description || payload.merchant || 'manual',
    })

    if (isDemoPreview.value) {
      const normalized: Transaction = {
        id: `local-${Date.now()}`,
        user_id: uid,
        account_id: payload.account_id,
        category_id: payload.category_id,
        type: payload.type,
        amount,
        currency: payload.currency,
        amount_uah: amountUah,
        exchange_rate: rate,
        merchant: payload.merchant || null,
        description: payload.description || payload.merchant || '',
        occurred_at: payload.occurred_at,
        tx_hash: txHash,
        transfer_pair_id: null,
        planned_expense_id: payload.planned_expense_id || null,
        exclude_from_daily: Boolean(payload.exclude_from_daily),
        source: payload.source || 'manual',
        is_demo: true,
      }
      if (payload.account_id && (payload.type === 'expense' || payload.type === 'income')) {
        const acc = accounts.value.find(a => a.id === payload.account_id)
        if (acc) {
          const amountInAcc = convertToAccountCurrency(amount, payload.currency, acc.currency)
          await applyAccountMovement(acc.id, payload.type, amountInAcc)
        }
      }
      transactions.value = [normalized, ...transactions.value]
      return normalized
    }

    const txInsertPayload: Record<string, any> = {
      user_id: uid,
      account_id: payload.account_id,
      category_id: payload.category_id,
      type: payload.type,
      amount,
      currency: payload.currency,
      amount_uah: amountUah,
      exchange_rate: rate,
      merchant: payload.merchant || null,
      description: payload.description || payload.merchant || '',
      occurred_at: payload.occurred_at,
      tx_hash: payload.source === 'manual' ? `${txHash}-${Date.now()}` : txHash,
      source: payload.source || 'manual',
      ...(payload.planned_expense_id ? { planned_expense_id: payload.planned_expense_id } : {}),
      ...(payload.exclude_from_daily ? { exclude_from_daily: true } : {}),
    }

    let usedLocalTxPlanLinkFallback = false
    let usedLocalTxExcludeDailyFallback = false
    let { data, error: insErr } = await supabase
      .from('transactions')
      .insert(txInsertPayload)
      .select('*')
      .single()

    if (insErr && /planned_expense_id|exclude_from_daily/i.test(String(insErr.message || ''))) {
      const msg = String(insErr.message || '')
      const retryPayload = { ...txInsertPayload }
      if (/planned_expense_id/i.test(msg)) {
        usedLocalTxPlanLinkFallback = true
        delete retryPayload.planned_expense_id
      }
      if (/exclude_from_daily/i.test(msg)) {
        usedLocalTxExcludeDailyFallback = true
        delete retryPayload.exclude_from_daily
      }
      let retry = await supabase
        .from('transactions')
        .insert(retryPayload)
        .select('*')
        .single()
      if (retry.error && /planned_expense_id|exclude_from_daily/i.test(String(retry.error.message || ''))) {
        usedLocalTxPlanLinkFallback = true
        usedLocalTxExcludeDailyFallback = true
        delete retryPayload.planned_expense_id
        delete retryPayload.exclude_from_daily
        retry = await supabase
          .from('transactions')
          .insert(retryPayload)
          .select('*')
          .single()
      }
      data = retry.data
      insErr = retry.error
    }

    if (insErr) throw insErr

    // Adjust account own balance & credit_used for non-transfer operations
    if (payload.account_id && (payload.type === 'expense' || payload.type === 'income')) {
      const acc = accounts.value.find(a => a.id === payload.account_id)
      if (acc) {
        const amountInAcc = convertToAccountCurrency(amount, payload.currency, acc.currency)
        await applyAccountMovement(acc.id, payload.type, amountInAcc)
      }
    }

    if (data?.id && payload.planned_expense_id) {
      writeLocalStringMapEntry(LOCAL_TX_PLAN_LINKS_KEY, data.id, payload.planned_expense_id)
    }
    if (data?.id && payload.exclude_from_daily !== undefined) {
      writeLocalStringMapEntry(LOCAL_TX_EXCLUDE_DAILY_KEY, data.id, payload.exclude_from_daily ? '1' : null)
    }

    const normalized: Transaction = {
      ...data,
      amount: Number(data.amount),
      amount_uah: Number(data.amount_uah),
      exchange_rate: Number(data.exchange_rate),
      planned_expense_id: data.planned_expense_id ?? (usedLocalTxPlanLinkFallback ? (payload.planned_expense_id || null) : null),
      exclude_from_daily: data.exclude_from_daily !== undefined && data.exclude_from_daily !== null
        ? Boolean(data.exclude_from_daily)
        : (usedLocalTxExcludeDailyFallback ? Boolean(payload.exclude_from_daily) : Boolean(payload.exclude_from_daily)),
    }
    transactions.value = [normalized, ...transactions.value].sort(
      (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
    )
    return normalized
  }

  /**
   * Account-to-account transfer:
   * - Deducts from source account (own funds first, then credit_used)
   * - Credits destination account (pays down credit_used first, then own funds)
   * - Logs linked transfer transactions so expense/income analytics stay clean
   */
  async function addTransfer(payload: {
    from_account_id: string
    to_account_id: string
    amount_from: number
    amount_to?: number
    occurred_at: string
    description?: string
  }) {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')
    if (!payload.from_account_id || !payload.to_account_id) {
      throw new Error('Оберіть рахунок відправника та отримувача')
    }
    if (payload.from_account_id === payload.to_account_id) {
      throw new Error('Рахунок відправника і отримувача мають відрізнятися')
    }

    const fromAcc = accounts.value.find(a => a.id === payload.from_account_id)
    const toAcc = accounts.value.find(a => a.id === payload.to_account_id)
    if (!fromAcc || !toAcc) throw new Error('Рахунок не знайдено')

    const amountFrom = Math.abs(Number(payload.amount_from))
    if (!amountFrom || amountFrom <= 0) throw new Error('Введіть суму переказу більше 0')

    const amountTo = payload.amount_to && Number(payload.amount_to) > 0
      ? Math.abs(Number(payload.amount_to))
      : convertToAccountCurrency(amountFrom, fromAcc.currency, toAcc.currency)

    const rateFrom = getRateToUah(fromAcc.currency)
    const rateTo = getRateToUah(toAcc.currency)
    const amountFromUah = Number((amountFrom * rateFrom).toFixed(2))
    const amountToUah = Number((amountTo * rateTo).toFixed(2))

    const transferCatId = categories.value.find(c => c.type === 'transfer')?.id || null
    const note = (payload.description || '').trim()
    const outMerchant = `Переказ → ${toAcc.name}`
    const inMerchant = `Переказ ← ${fromAcc.name}`
    const outDesc = note ? `${outMerchant} · ${note}` : outMerchant
    const inDesc = note ? `${inMerchant} · ${note}` : inMerchant

    if (isDemoPreview.value) {
      const outId = `local-tr-out-${Date.now()}`
      const inId = `local-tr-in-${Date.now() + 1}`
      const outTx: Transaction = {
        id: outId,
        user_id: uid,
        account_id: fromAcc.id,
        category_id: transferCatId,
        type: 'transfer',
        amount: amountFrom,
        currency: fromAcc.currency,
        amount_uah: amountFromUah,
        exchange_rate: rateFrom,
        merchant: outMerchant,
        description: outDesc,
        occurred_at: payload.occurred_at,
        tx_hash: `${outId}`,
        transfer_pair_id: inId,
        source: 'manual',
        is_demo: true,
      }
      const inTx: Transaction = {
        id: inId,
        user_id: uid,
        account_id: toAcc.id,
        category_id: transferCatId,
        type: 'transfer',
        amount: amountTo,
        currency: toAcc.currency,
        amount_uah: amountToUah,
        exchange_rate: rateTo,
        merchant: inMerchant,
        description: inDesc,
        occurred_at: payload.occurred_at,
        tx_hash: `${inId}`,
        transfer_pair_id: outId,
        source: 'manual',
        is_demo: true,
      }
      await applyAccountMovement(fromAcc.id, 'expense', amountFrom)
      await applyAccountMovement(toAcc.id, 'income', amountTo)
      transactions.value = [outTx, inTx, ...transactions.value]
      return outTx
    }

    const ts = Date.now()
    const { data: outData, error: outErr } = await supabase
      .from('transactions')
      .insert({
        user_id: uid,
        account_id: fromAcc.id,
        category_id: transferCatId,
        type: 'transfer',
        amount: amountFrom,
        currency: fromAcc.currency,
        amount_uah: amountFromUah,
        exchange_rate: rateFrom,
        merchant: outMerchant,
        description: outDesc,
        occurred_at: payload.occurred_at,
        tx_hash: `tr-out-${fromAcc.id}-${ts}`,
        source: 'manual',
      })
      .select('*')
      .single()
    if (outErr) throw outErr

    const { data: inData, error: inErr } = await supabase
      .from('transactions')
      .insert({
        user_id: uid,
        account_id: toAcc.id,
        category_id: transferCatId,
        type: 'transfer',
        amount: amountTo,
        currency: toAcc.currency,
        amount_uah: amountToUah,
        exchange_rate: rateTo,
        merchant: inMerchant,
        description: inDesc,
        occurred_at: payload.occurred_at,
        tx_hash: `tr-in-${toAcc.id}-${ts}`,
        transfer_pair_id: outData.id,
        source: 'manual',
      })
      .select('*')
      .single()
    if (inErr) throw inErr

    // Link outgoing tx back to incoming pair
    await supabase
      .from('transactions')
      .update({ transfer_pair_id: inData.id })
      .eq('id', outData.id)

    // Update both account balances / credit_used
    await applyAccountMovement(fromAcc.id, 'expense', amountFrom)
    await applyAccountMovement(toAcc.id, 'income', amountTo)

    const normOut: Transaction = {
      ...outData,
      transfer_pair_id: inData.id,
      amount: Number(outData.amount),
      amount_uah: Number(outData.amount_uah),
      exchange_rate: Number(outData.exchange_rate),
    }
    const normIn: Transaction = {
      ...inData,
      amount: Number(inData.amount),
      amount_uah: Number(inData.amount_uah),
      exchange_rate: Number(inData.exchange_rate),
    }

    transactions.value = [normOut, normIn, ...transactions.value].sort(
      (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
    )
    return normOut
  }

  async function updateTransaction(
    id: string,
    patch: Partial<Pick<Transaction, 'category_id' | 'type' | 'merchant' | 'description' | 'account_id' | 'amount' | 'currency' | 'occurred_at' | 'planned_expense_id' | 'exclude_from_daily'>>,
  ) {
    const prev = transactions.value.find(t => t.id === id)
    if (!prev) return

    const nextType = patch.type ?? prev.type
    const nextAccountId = patch.account_id !== undefined ? patch.account_id : prev.account_id
    const nextCurrency = (patch.currency ?? prev.currency) as CurrencyCode
    const nextAmount = patch.amount !== undefined ? Math.abs(Number(patch.amount) || 0) : prev.amount
    if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
      throw new Error('Сума транзакції має бути більшою за 0')
    }

    const currencyOrAmountChanged = nextCurrency !== prev.currency || nextAmount !== prev.amount
    const nextRate = currencyOrAmountChanged ? getRateToUah(nextCurrency) : prev.exchange_rate
    const nextAmountUah = currencyOrAmountChanged
      ? Number((nextAmount * nextRate).toFixed(2))
      : prev.amount_uah

    const dbPatch: Record<string, any> = {
      ...patch,
      amount: nextAmount,
      currency: nextCurrency,
      exchange_rate: nextRate,
      amount_uah: nextAmountUah,
    }

    const financialImpactChanged = (
      nextType !== prev.type
      || nextAccountId !== prev.account_id
      || nextCurrency !== prev.currency
      || nextAmount !== prev.amount
    )

    if (isDemoPreview.value) {
      if (financialImpactChanged) {
        // 1. Reverse previous impact on previous account
        if (prev.account_id && (prev.type === 'expense' || prev.type === 'income')) {
          const prevAcc = accounts.value.find(a => a.id === prev.account_id)
          if (prevAcc) {
            const prevAmtInAcc = convertToAccountCurrency(prev.amount, prev.currency, prevAcc.currency)
            await applyAccountMovement(prevAcc.id, prev.type === 'income' ? 'expense' : 'income', prevAmtInAcc)
          }
        }
        // 2. Apply new impact on target account
        if (nextAccountId && (nextType === 'expense' || nextType === 'income')) {
          const nextAcc = accounts.value.find(a => a.id === nextAccountId)
          if (nextAcc) {
            const nextAmtInAcc = convertToAccountCurrency(nextAmount, nextCurrency, nextAcc.currency)
            await applyAccountMovement(nextAcc.id, nextType, nextAmtInAcc)
          }
        }
      }
      const idx = transactions.value.findIndex(t => t.id === id)
      if (idx !== -1) {
        transactions.value[idx] = { ...transactions.value[idx], ...dbPatch }
      }
      return
    }

    let usedLocalTxPlanLinkFallback = false
    let usedLocalTxExcludeDailyFallback = false
    let { data, error: updErr } = await supabase
      .from('transactions')
      .update(dbPatch)
      .eq('id', id)
      .select('*')
      .single()

    if (updErr && /planned_expense_id|exclude_from_daily/i.test(String(updErr.message || ''))) {
      const msg = String(updErr.message || '')
      const retryPatch = { ...dbPatch }
      if (/planned_expense_id/i.test(msg)) {
        usedLocalTxPlanLinkFallback = true
        delete retryPatch.planned_expense_id
      }
      if (/exclude_from_daily/i.test(msg)) {
        usedLocalTxExcludeDailyFallback = true
        delete retryPatch.exclude_from_daily
      }
      let retry = await supabase
        .from('transactions')
        .update(retryPatch)
        .eq('id', id)
        .select('*')
        .single()
      if (retry.error && /planned_expense_id|exclude_from_daily/i.test(String(retry.error.message || ''))) {
        usedLocalTxPlanLinkFallback = true
        usedLocalTxExcludeDailyFallback = true
        delete retryPatch.planned_expense_id
        delete retryPatch.exclude_from_daily
        retry = await supabase
          .from('transactions')
          .update(retryPatch)
          .eq('id', id)
          .select('*')
          .single()
      }
      data = retry.data
      updErr = retry.error
    }

    if (updErr) throw updErr

    if (patch.planned_expense_id !== undefined) {
      writeLocalStringMapEntry(LOCAL_TX_PLAN_LINKS_KEY, id, patch.planned_expense_id || null)
    }
    if (patch.exclude_from_daily !== undefined) {
      writeLocalStringMapEntry(LOCAL_TX_EXCLUDE_DAILY_KEY, id, patch.exclude_from_daily ? '1' : null)
    }

    if (financialImpactChanged) {
      // 1. Reverse previous impact on previous account
      if (prev.account_id && (prev.type === 'expense' || prev.type === 'income')) {
        const prevAcc = accounts.value.find(a => a.id === prev.account_id)
        if (prevAcc) {
          const prevAmtInAcc = convertToAccountCurrency(prev.amount, prev.currency, prevAcc.currency)
          await applyAccountMovement(prevAcc.id, prev.type === 'income' ? 'expense' : 'income', prevAmtInAcc)
        }
      }
      // 2. Apply new impact on target account
      if (nextAccountId && (nextType === 'expense' || nextType === 'income')) {
        const nextAcc = accounts.value.find(a => a.id === nextAccountId)
        if (nextAcc) {
          const nextAmtInAcc = convertToAccountCurrency(nextAmount, nextCurrency, nextAcc.currency)
          await applyAccountMovement(nextAcc.id, nextType, nextAmtInAcc)
        }
      }
    }

    const idx = transactions.value.findIndex(t => t.id === id)
    if (idx !== -1) {
      transactions.value[idx] = {
        ...transactions.value[idx],
        ...data,
        amount: Number(data.amount),
        amount_uah: Number(data.amount_uah),
        exchange_rate: Number(data.exchange_rate),
        planned_expense_id: patch.planned_expense_id !== undefined
          ? (data.planned_expense_id ?? (usedLocalTxPlanLinkFallback ? (patch.planned_expense_id || null) : null))
          : (data.planned_expense_id ?? transactions.value[idx].planned_expense_id ?? null),
        exclude_from_daily: patch.exclude_from_daily !== undefined
          ? (data.exclude_from_daily !== undefined && data.exclude_from_daily !== null
              ? Boolean(data.exclude_from_daily)
              : (usedLocalTxExcludeDailyFallback ? Boolean(patch.exclude_from_daily) : Boolean(patch.exclude_from_daily)))
          : Boolean(data.exclude_from_daily ?? transactions.value[idx].exclude_from_daily),
      }
    }
  }

  async function deleteTransaction(id: string) {
    const existing = transactions.value.find(t => t.id === id)
    if (!isDemoPreview.value) {
      const { error: delErr } = await supabase.from('transactions').delete().eq('id', id)
      if (delErr) throw delErr
    }

    if (existing?.account_id && (existing.type === 'expense' || existing.type === 'income')) {
      const acc = accounts.value.find(a => a.id === existing.account_id)
      if (acc) {
        const amountInAcc = convertToAccountCurrency(existing.amount, existing.currency, acc.currency)
        const reverseDir = existing.type === 'income' ? 'expense' : 'income'
        await applyAccountMovement(acc.id, reverseDir, amountInAcc)
      }
    }
    transactions.value = transactions.value.filter(t => t.id !== id)
  }

  async function upsertCategoryRule(pattern: string, categoryId: string, source: 'user' | 'ai' = 'ai') {
    const uid = getUserId()
    const cleanPattern = pattern.trim()
    if (!uid || !cleanPattern || !categoryId) return

    // Check existing by case-insensitive pattern
    const existing = categoryRules.value.find(r => r.pattern.toLowerCase() === cleanPattern.toLowerCase())
    if (existing) {
      const { data } = await supabase
        .from('category_rules')
        .update({ category_id: categoryId, source })
        .eq('id', existing.id)
        .select('*')
        .single()
      if (data) {
        existing.category_id = data.category_id
        existing.source = data.source
      }
      return
    }

    const { data } = await supabase
      .from('category_rules')
      .insert({
        user_id: uid,
        pattern: cleanPattern,
        match_type: 'contains',
        category_id: categoryId,
        source,
        priority: source === 'user' ? 20 : 10,
      })
      .select('*')
      .single()

    if (data) {
      categoryRules.value.unshift(data)
    }
  }

  async function saveSettings(patch: Partial<UserSettings>) {
    const uid = getUserId()
    if (!uid) return
    const next: UserSettings = { ...settings.value, ...patch, user_id: uid }
    writeLocalDailySettings({
      daily_categories: next.daily_categories ?? null,
      daily_weekly_limit: next.daily_weekly_limit ?? null,
      exclude_planned_from_daily: next.exclude_planned_from_daily ?? true,
    })

    if (!isDemoPreview.value) {
      let payload: Record<string, any> = { ...next }
      let { error: err } = await supabase.from('user_settings').upsert(payload, { onConflict: 'user_id' })
      if (err && /daily_categories|daily_weekly_limit|exclude_planned_from_daily|holiday_reserve_uah/i.test(String(err.message || ''))) {
        const {
          daily_categories: _dc,
          daily_weekly_limit: _dl,
          exclude_planned_from_daily: _ep,
          ...withoutDaily
        } = payload
        payload = withoutDaily
        let retry = await supabase.from('user_settings').upsert(payload, { onConflict: 'user_id' })
        if (retry.error && /holiday_reserve_uah/i.test(String(retry.error.message || ''))) {
          const { holiday_reserve_uah: _omit, ...withoutHoliday } = payload
          retry = await supabase.from('user_settings').upsert(withoutHoliday, { onConflict: 'user_id' })
        }
        err = retry.error
      }
      if (err) throw err
    }
    settings.value = next
  }

  async function saveAsset(asset: Omit<Asset, 'id' | 'user_id' | 'created_at' | 'is_demo'> & { id?: string }) {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    if (isDemoPreview.value) {
      if (asset.id) {
        const idx = assets.value.findIndex(a => a.id === asset.id)
        if (idx !== -1) assets.value[idx] = { ...assets.value[idx], ...asset }
      }
      else {
        assets.value.unshift({ ...asset, id: `local-ast-${Date.now()}`, user_id: uid, is_demo: true })
      }
      return
    }

    if (asset.id) {
      const { id, ...fields } = asset
      const { data, error: err } = await supabase
        .from('assets')
        .update(fields)
        .eq('id', id)
        .select('*')
        .single()
      if (err) throw err
      const idx = assets.value.findIndex(a => a.id === id)
      if (idx !== -1) {
        assets.value[idx] = {
          ...data,
          quantity: Number(data.quantity),
          avg_buy_price: Number(data.avg_buy_price),
          current_price: Number(data.current_price),
          yield_pct: data.yield_pct != null ? Number(data.yield_pct) : null,
        }
      }
      return
    }

    const { data, error: err } = await supabase
      .from('assets')
      .insert({ ...asset, user_id: uid, is_demo: false })
      .select('*')
      .single()
    if (err) throw err
    assets.value.unshift({
      ...data,
      quantity: Number(data.quantity),
      avg_buy_price: Number(data.avg_buy_price),
      current_price: Number(data.current_price),
      yield_pct: data.yield_pct != null ? Number(data.yield_pct) : null,
    })
  }

  async function deleteAsset(id: string) {
    if (!isDemoPreview.value) {
      const { error: err } = await supabase.from('assets').delete().eq('id', id)
      if (err) throw err
    }
    assets.value = assets.value.filter(a => a.id !== id)
  }

  const LOCAL_MIN_PAY_KEY = 'finka-account-min-payments-v1'
  const LOCAL_PLAN_TAGS_KEY = 'finka-plan-linked-tags-v1'
  const LOCAL_TX_PLAN_LINKS_KEY = 'finka-tx-plan-links-v1'
  const LOCAL_TX_EXCLUDE_DAILY_KEY = 'finka-tx-exclude-daily-v1'
  const LOCAL_DAILY_SETTINGS_KEY = 'finka-daily-settings-v1'

  function readLocalDailySettings(): {
    daily_categories?: string[] | null
    daily_weekly_limit?: number | null
    exclude_planned_from_daily?: boolean
  } | null {
    if (!import.meta.client) return null
    try {
      const raw = localStorage.getItem(LOCAL_DAILY_SETTINGS_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? parsed : null
    }
    catch {
      return null
    }
  }

  function writeLocalDailySettings(value: {
    daily_categories: string[] | null
    daily_weekly_limit: number | null
    exclude_planned_from_daily: boolean
  }) {
    if (!import.meta.client) return
    try {
      localStorage.setItem(LOCAL_DAILY_SETTINGS_KEY, JSON.stringify(value))
    }
    catch {
      // ignore storage errors
    }
  }

  function readLocalStringMap(storageKey: string): Record<string, string> {
    if (!import.meta.client) return {}
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) return {}
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? parsed : {}
    }
    catch {
      return {}
    }
  }

  function writeLocalStringMapEntry(storageKey: string, id: string, value: string | null) {
    if (!import.meta.client || !id) return
    try {
      const map = readLocalStringMap(storageKey)
      if (value && value.trim()) {
        map[id] = value.trim()
      }
      else {
        delete map[id]
      }
      localStorage.setItem(storageKey, JSON.stringify(map))
    }
    catch {
      // ignore storage errors
    }
  }

  function readLocalMinPayments(): Record<string, number> {
    if (!import.meta.client) return {}
    try {
      const raw = localStorage.getItem(LOCAL_MIN_PAY_KEY)
      if (!raw) return {}
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? parsed : {}
    }
    catch {
      return {}
    }
  }

  function writeLocalMinPayment(accountId: string, value: number | null) {
    if (!import.meta.client || !accountId) return
    try {
      const map = readLocalMinPayments()
      if (value != null && value > 0) {
        map[accountId] = value
      }
      else {
        delete map[accountId]
      }
      localStorage.setItem(LOCAL_MIN_PAY_KEY, JSON.stringify(map))
    }
    catch {
      // ignore storage errors
    }
  }

  async function saveAccount(payload: {
    id?: string
    name: string
    type: Account['type']
    bank: Account['bank']
    currency: CurrencyCode
    balance: number
    credit_limit?: number
    credit_used?: number
    monthly_interest_rate?: number
    interest_day?: number | null
    in_grace_period?: boolean
    grace_amount_needed?: number
    grace_due_day?: number | null
    credit_transfer_fee_pct?: number
    min_payment?: number | null
    color?: string
  }): Promise<Account> {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    const parsedMinPayment = payload.min_payment != null && Number(payload.min_payment) > 0
      ? Number(Number(payload.min_payment).toFixed(2))
      : null

    const cleanFields = {
      name: payload.name.trim(),
      type: payload.type,
      bank: payload.bank,
      currency: payload.currency,
      balance: Number(payload.balance) || 0,
      credit_limit: Math.max(0, Number(payload.credit_limit) || 0),
      credit_used: Math.max(0, Number(payload.credit_used) || 0),
      monthly_interest_rate: Math.min(100, Math.max(0, Number(payload.monthly_interest_rate) || 0)),
      interest_day: payload.interest_day ? Math.min(31, Math.max(1, Math.round(Number(payload.interest_day)))) : null,
      in_grace_period: Boolean(payload.in_grace_period),
      grace_amount_needed: Math.max(0, Number(payload.grace_amount_needed) || 0),
      grace_due_day: payload.grace_due_day ? Math.min(31, Math.max(1, Math.round(Number(payload.grace_due_day)))) : null,
      credit_transfer_fee_pct: Math.min(100, Math.max(0, Number(payload.credit_transfer_fee_pct ?? 4))),
      min_payment: parsedMinPayment,
      color: payload.color || '#10b981',
    }

    const { min_payment: _omitMinPay, ...fieldsWithoutMinPayment } = cleanFields

    const normalizeAccount = (data: any, fallbackMinPay?: number | null): Account => ({
      ...data,
      balance: Number(data.balance || 0),
      credit_limit: Number(data.credit_limit || 0),
      credit_used: Number(data.credit_used || 0),
      monthly_interest_rate: Number(data.monthly_interest_rate || 0),
      interest_day: data.interest_day != null ? Number(data.interest_day) : null,
      in_grace_period: Boolean(data.in_grace_period),
      grace_amount_needed: Number(data.grace_amount_needed || 0),
      grace_due_day: data.grace_due_day != null ? Number(data.grace_due_day) : null,
      credit_transfer_fee_pct: data.credit_transfer_fee_pct != null ? Number(data.credit_transfer_fee_pct) : 4,
      min_payment: data.min_payment != null && Number(data.min_payment) > 0
        ? Number(data.min_payment)
        : (fallbackMinPay ?? null),
    })

    if (isDemoPreview.value) {
      if (payload.id) {
        const idx = accounts.value.findIndex(a => a.id === payload.id)
        if (idx !== -1) {
          accounts.value[idx] = { ...accounts.value[idx], ...cleanFields }
          return accounts.value[idx]
        }
      }
      const created: Account = {
        id: `local-acc-${Date.now()}`,
        user_id: uid,
        ...cleanFields,
        is_default: accounts.value.length === 0,
        is_archived: false,
        is_demo: true,
      }
      accounts.value.push(created)
      return created
    }

    const coreFields = {
      name: cleanFields.name,
      type: cleanFields.type,
      bank: cleanFields.bank,
      currency: cleanFields.currency,
      balance: cleanFields.balance,
      credit_limit: cleanFields.credit_limit,
      credit_used: cleanFields.credit_used,
      monthly_interest_rate: cleanFields.monthly_interest_rate,
      interest_day: cleanFields.interest_day,
      color: cleanFields.color,
    }

    const isMinPayColumnMissing = (msg: string) =>
      /min_payment/i.test(msg)

    const isGraceColumnMissing = (msg: string) =>
      /credit_transfer_fee_pct|in_grace_period|grace_amount_needed|grace_due_day|min_payment/i.test(msg)

    if (payload.id) {
      let usedLocalMinPayFallback = false
      let { data, error: err } = await supabase
        .from('accounts')
        .update(cleanFields)
        .eq('id', payload.id)
        .select('*')
        .single()
      if (err && isMinPayColumnMissing(String(err.message || ''))) {
        usedLocalMinPayFallback = true
        const retry = await supabase
          .from('accounts')
          .update(fieldsWithoutMinPayment)
          .eq('id', payload.id)
          .select('*')
          .single()
        data = retry.data
        err = retry.error
      }
      if (err && isGraceColumnMissing(String(err.message || ''))) {
        usedLocalMinPayFallback = true
        const retry = await supabase
          .from('accounts')
          .update(coreFields)
          .eq('id', payload.id)
          .select('*')
          .single()
        data = retry.data
        err = retry.error
      }
      if (err) {
        if (String(err.message || '').includes('credit_limit')) {
          throw new Error('Спочатку виконайте SQL-міграцію supabase/migration_debts_and_bills.sql у Supabase SQL Editor.')
        }
        throw err
      }
      writeLocalMinPayment(payload.id, parsedMinPayment)
      const normalized = normalizeAccount(data, usedLocalMinPayFallback ? parsedMinPayment : null)
      const idx = accounts.value.findIndex(a => a.id === payload.id)
      if (idx !== -1) accounts.value[idx] = normalized
      return normalized
    }

    let usedLocalMinPayFallback = false
    let { data, error: err } = await supabase
      .from('accounts')
      .insert({
        user_id: uid,
        ...cleanFields,
      })
      .select('*')
      .single()
    if (err && isMinPayColumnMissing(String(err.message || ''))) {
      usedLocalMinPayFallback = true
      const retry = await supabase
        .from('accounts')
        .insert({
          user_id: uid,
          ...fieldsWithoutMinPayment,
        })
        .select('*')
        .single()
      data = retry.data
      err = retry.error
    }
    if (err && isGraceColumnMissing(String(err.message || ''))) {
      usedLocalMinPayFallback = true
      const retry = await supabase
        .from('accounts')
        .insert({
          user_id: uid,
          ...coreFields,
        })
        .select('*')
        .single()
      data = retry.data
      err = retry.error
    }
    if (err) {
      if (String(err.message || '').includes('credit_limit')) {
        throw new Error('Спочатку виконайте SQL-міграцію supabase/migration_debts_and_bills.sql у Supabase SQL Editor.')
      }
      throw err
    }
    if (data?.id) {
      writeLocalMinPayment(data.id, parsedMinPayment)
    }
    const normalized = normalizeAccount(data, usedLocalMinPayFallback ? parsedMinPayment : null)
    accounts.value.push(normalized)
    return normalized
  }

  async function archiveAccount(id: string) {
    if (!isDemoPreview.value) {
      const { error: err } = await supabase
        .from('accounts')
        .update({ is_archived: true })
        .eq('id', id)
      if (err) throw err
    }
    accounts.value = accounts.value.filter(a => a.id !== id)
  }

  async function saveInstallment(payload: Omit<Installment, 'id' | 'user_id' | 'created_at' | 'is_demo' | 'is_active'> & { id?: string }) {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    const clean = {
      account_id: payload.account_id || null,
      name: payload.name.trim(),
      total_amount: Math.max(1, Number(payload.total_amount) || 0),
      remaining_amount: Math.max(0, Number(payload.remaining_amount) || 0),
      monthly_payment: Math.max(1, Number(payload.monthly_payment) || 0),
      monthly_fee_pct: Math.min(100, Math.max(0, Number(payload.monthly_fee_pct) || 0)),
      total_months: Math.max(1, Math.round(Number(payload.total_months) || 1)),
      paid_months: Math.max(0, Math.round(Number(payload.paid_months) || 0)),
      payment_day: Math.min(31, Math.max(1, Math.round(Number(payload.payment_day) || 1))),
      currency: payload.currency || 'UAH',
      notes: payload.notes?.trim() || null,
      is_active: true,
    }

    const normalize = (row: any): Installment => ({
      ...row,
      total_amount: Number(row.total_amount),
      remaining_amount: Number(row.remaining_amount),
      monthly_payment: Number(row.monthly_payment),
      monthly_fee_pct: Number(row.monthly_fee_pct || 0),
      total_months: Number(row.total_months),
      paid_months: Number(row.paid_months || 0),
      payment_day: Number(row.payment_day || 1),
    })

    if (isDemoPreview.value) {
      if (payload.id) {
        const idx = installments.value.findIndex(i => i.id === payload.id)
        if (idx !== -1) installments.value[idx] = { ...installments.value[idx], ...clean }
        return
      }
      installments.value.push({ ...clean, id: `local-inst-${Date.now()}`, user_id: uid, is_demo: true })
      return
    }

    if (payload.id) {
      const { data, error: err } = await supabase
        .from('installments')
        .update(clean)
        .eq('id', payload.id)
        .select('*')
        .single()
      if (err) {
        if (String(err.message || '').includes('installments')) {
          throw new Error('Виконайте SQL-міграцію supabase/migration_debts_and_bills.sql у Supabase SQL Editor.')
        }
        throw err
      }
      const idx = installments.value.findIndex(i => i.id === payload.id)
      if (idx !== -1) installments.value[idx] = normalize(data)
      return
    }

    const { data, error: err } = await supabase
      .from('installments')
      .insert({ ...clean, user_id: uid })
      .select('*')
      .single()
    if (err) {
      if (String(err.message || '').includes('installments')) {
        throw new Error('Виконайте SQL-міграцію supabase/migration_debts_and_bills.sql у Supabase SQL Editor.')
      }
      throw err
    }
    installments.value.push(normalize(data))
  }

  async function recordInstallmentPayment(inst: Installment, logExpense = true) {
    const nextPaid = Math.min(inst.total_months, inst.paid_months + 1)
    const nextRemaining = Math.max(0, Number((inst.remaining_amount - inst.monthly_payment).toFixed(2)))
    const stillActive = nextPaid < inst.total_months && nextRemaining > 0.01

    if (!isDemoPreview.value) {
      const { error: err } = await supabase
        .from('installments')
        .update({
          paid_months: nextPaid,
          remaining_amount: nextRemaining,
          is_active: stillActive,
        })
        .eq('id', inst.id)
      if (err) throw err
    }

    if (stillActive) {
      const idx = installments.value.findIndex(i => i.id === inst.id)
      if (idx !== -1) {
        installments.value[idx] = {
          ...installments.value[idx],
          paid_months: nextPaid,
          remaining_amount: nextRemaining,
        }
      }
    }
    else {
      installments.value = installments.value.filter(i => i.id !== inst.id)
    }

    if (logExpense) {
      const cat = categories.value.find(c => c.type === 'expense' && c.name.toLowerCase().includes('інш'))
        || categories.value.find(c => c.type === 'expense')
      await addTransaction({
        account_id: inst.account_id,
        category_id: cat?.id || null,
        type: 'expense',
        amount: inst.monthly_payment,
        currency: inst.currency,
        merchant: `Розстрочка: ${inst.name}`,
        description: `Платіж ${nextPaid}/${inst.total_months} (${inst.name})`,
        occurred_at: new Date().toISOString(),
        source: 'manual',
      })
    }
  }

  async function deleteInstallment(id: string) {
    if (!isDemoPreview.value) {
      const { error: err } = await supabase.from('installments').delete().eq('id', id)
      if (err) throw err
    }
    installments.value = installments.value.filter(i => i.id !== id)
  }

  async function saveRecurringBill(payload: Omit<RecurringBill, 'id' | 'user_id' | 'created_at' | 'is_demo' | 'is_active'> & { id?: string }) {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    const clean = {
      account_id: payload.account_id || null,
      category_id: payload.category_id || null,
      name: payload.name.trim(),
      amount: Math.max(1, Number(payload.amount) || 0),
      currency: payload.currency || 'UAH',
      due_day: Math.min(31, Math.max(1, Math.round(Number(payload.due_day) || 1))),
      is_essential: payload.is_essential ?? true,
      is_active: true,
    }

    const normalize = (row: any): RecurringBill => ({
      ...row,
      amount: Number(row.amount),
      due_day: Number(row.due_day || 1),
    })

    if (isDemoPreview.value) {
      if (payload.id) {
        const idx = recurringBills.value.findIndex(b => b.id === payload.id)
        if (idx !== -1) recurringBills.value[idx] = { ...recurringBills.value[idx], ...clean }
        return
      }
      recurringBills.value.push({ ...clean, id: `local-bill-${Date.now()}`, user_id: uid, is_demo: true })
      return
    }

    if (payload.id) {
      const { data, error: err } = await supabase
        .from('recurring_bills')
        .update(clean)
        .eq('id', payload.id)
        .select('*')
        .single()
      if (err) {
        if (String(err.message || '').includes('recurring_bills')) {
          throw new Error('Виконайте SQL-міграцію supabase/migration_debts_and_bills.sql у Supabase SQL Editor.')
        }
        throw err
      }
      const idx = recurringBills.value.findIndex(b => b.id === payload.id)
      if (idx !== -1) recurringBills.value[idx] = normalize(data)
      return
    }

    const { data, error: err } = await supabase
      .from('recurring_bills')
      .insert({ ...clean, user_id: uid })
      .select('*')
      .single()
    if (err) {
      if (String(err.message || '').includes('recurring_bills')) {
        throw new Error('Виконайте SQL-міграцію supabase/migration_debts_and_bills.sql у Supabase SQL Editor.')
      }
      throw err
    }
    recurringBills.value.push(normalize(data))
  }

  async function deleteRecurringBill(id: string) {
    if (!isDemoPreview.value) {
      const { error: err } = await supabase.from('recurring_bills').delete().eq('id', id)
      if (err) throw err
    }
    recurringBills.value = recurringBills.value.filter(b => b.id !== id)
  }

  async function savePlannedExpense(payload: {
    id?: string
    title: string
    amount: number
    currency: CurrencyCode
    month: string
    priority: PlannedPriority
    is_paid?: boolean
    wishlist_item_id?: string | null
    linked_tag?: string | null
  }): Promise<PlannedExpense> {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    const cleanTitle = payload.title.trim().slice(0, 160)
    const cleanAmount = Number(payload.amount)
    if (!cleanTitle) throw new Error('Вкажи назву запланованої витрати')
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) throw new Error('Сума має бути додатним числом')

    const cleanTag = payload.linked_tag
      ? String(payload.linked_tag).trim().replace(/^#+/, '').slice(0, 60) || null
      : null

    const clean = {
      title: cleanTitle,
      amount: Number(cleanAmount.toFixed(2)),
      currency: payload.currency || 'UAH',
      month: payload.month,
      priority: payload.priority,
      is_paid: Boolean(payload.is_paid),
      wishlist_item_id: payload.wishlist_item_id || null,
      linked_tag: cleanTag,
    }
    const { linked_tag: _omitLinkedTag, ...cleanWithoutTag } = clean

    if (isDemoPreview.value) {
      if (payload.id) {
        const idx = plannedExpenses.value.findIndex(p => p.id === payload.id)
        if (idx !== -1) {
          plannedExpenses.value[idx] = { ...plannedExpenses.value[idx], ...clean }
          return plannedExpenses.value[idx]
        }
      }
      const created: PlannedExpense = { ...clean, id: `local-plan-${Date.now()}`, user_id: uid }
      plannedExpenses.value.unshift(created)
      return created
    }

    if (payload.id) {
      let usedTagFallback = false
      let { data, error: err } = await supabase
        .from('planned_expenses')
        .update(clean)
        .eq('id', payload.id)
        .select('*')
        .single()
      if (err && /linked_tag/i.test(String(err.message || ''))) {
        usedTagFallback = true
        const retry = await supabase
          .from('planned_expenses')
          .update(cleanWithoutTag)
          .eq('id', payload.id)
          .select('*')
          .single()
        data = retry.data
        err = retry.error
      }
      if (err) {
        if (String(err.message || '').includes('planned_expenses')) {
          throw new Error('Виконайте міграцію supabase/migrations/20261130_wishlist_and_plan.sql у Supabase SQL Editor.')
        }
        throw err
      }
      writeLocalStringMapEntry(LOCAL_PLAN_TAGS_KEY, payload.id, cleanTag)
      const normalized: PlannedExpense = {
        ...data,
        amount: Number(data.amount),
        is_paid: Boolean(data.is_paid),
        linked_tag: data.linked_tag ?? (usedTagFallback ? cleanTag : null),
      }
      const idx = plannedExpenses.value.findIndex(p => p.id === payload.id)
      if (idx !== -1) plannedExpenses.value[idx] = normalized
      return normalized
    }

    let usedTagFallback = false
    let { data, error: err } = await supabase
      .from('planned_expenses')
      .insert({ ...clean, user_id: uid })
      .select('*')
      .single()
    if (err && /linked_tag/i.test(String(err.message || ''))) {
      usedTagFallback = true
      const retry = await supabase
        .from('planned_expenses')
        .insert({ ...cleanWithoutTag, user_id: uid })
        .select('*')
        .single()
      data = retry.data
      err = retry.error
    }
    if (err) {
      if (String(err.message || '').includes('planned_expenses')) {
        throw new Error('Виконайте міграцію supabase/migrations/20261130_wishlist_and_plan.sql у Supabase SQL Editor.')
      }
      throw err
    }
    if (data?.id) {
      writeLocalStringMapEntry(LOCAL_PLAN_TAGS_KEY, data.id, cleanTag)
    }
    const normalized: PlannedExpense = {
      ...data,
      amount: Number(data.amount),
      is_paid: Boolean(data.is_paid),
      linked_tag: data.linked_tag ?? (usedTagFallback ? cleanTag : null),
    }
    plannedExpenses.value.unshift(normalized)
    return normalized
  }

  async function togglePlannedPaid(item: PlannedExpense) {
    const nextPaid = !item.is_paid
    if (!isDemoPreview.value) {
      const { error: err } = await supabase
        .from('planned_expenses')
        .update({ is_paid: nextPaid })
        .eq('id', item.id)
      if (err) throw err
    }
    item.is_paid = nextPaid

    // Two-way sync with linked wishlist item
    if (item.wishlist_item_id) {
      const wish = wishlistItems.value.find(w => w.id === item.wishlist_item_id)
      if (wish) {
        const nextWishStatus: WishlistItem['status'] = nextPaid ? 'purchased' : 'planned'
        if (wish.status !== nextWishStatus) {
          if (!isDemoPreview.value) {
            await supabase.from('wishlist_items').update({ status: nextWishStatus }).eq('id', wish.id)
          }
          wish.status = nextWishStatus
        }
      }
    }
  }

  async function deletePlannedExpense(id: string) {
    const existing = plannedExpenses.value.find(p => p.id === id)
    if (!isDemoPreview.value) {
      const { error: err } = await supabase.from('planned_expenses').delete().eq('id', id)
      if (err) throw err
    }
    writeLocalStringMapEntry(LOCAL_PLAN_TAGS_KEY, id, null)
    plannedExpenses.value = plannedExpenses.value.filter(p => p.id !== id)
    // Detach any transactions that referenced this deleted plan
    for (const tx of transactions.value) {
      if (tx.planned_expense_id === id) {
        tx.planned_expense_id = null
        writeLocalStringMapEntry(LOCAL_TX_PLAN_LINKS_KEY, tx.id, null)
      }
    }
    // Keep linked wishlist item in wishlist and restore status back to 'wanted' if unscheduled
    if (existing?.wishlist_item_id) {
      const stillPlanned = plannedExpenses.value.some(
        p => p.wishlist_item_id === existing.wishlist_item_id && !p.is_paid,
      )
      const wish = wishlistItems.value.find(w => w.id === existing.wishlist_item_id)
      if (wish && !stillPlanned && wish.status === 'planned') {
        if (!isDemoPreview.value) {
          await supabase.from('wishlist_items').update({ status: 'wanted' }).eq('id', wish.id)
        }
        wish.status = 'wanted'
      }
    }
  }

  /**
   * Automatically rolls over unpaid planned expenses from earlier months into `targetMonth`
   * (or from a specific `fromMonth` into `targetMonth` when previewing a future month).
   * Preserves paid history in past months and prevents duplicates.
   */
  async function rolloverPastPlannedExpensesToMonth(targetMonth: string, fromMonth?: string): Promise<number> {
    const candidates = plannedExpenses.value.filter(p =>
      !p.is_paid
      && (fromMonth ? p.month === fromMonth : p.month < targetMonth),
    )
    if (candidates.length === 0) return 0

    let movedCount = 0
    for (const item of candidates) {
      const alreadyInTarget = plannedExpenses.value.some(p =>
        p.id !== item.id
        && p.month === targetMonth
        && (
          (item.wishlist_item_id && p.wishlist_item_id === item.wishlist_item_id)
          || p.title.trim().toLowerCase() === item.title.trim().toLowerCase()
        ),
      )
      if (alreadyInTarget) continue

      // If this item already had direct transactions linked in its old month (partial envelope),
      // close the old month entry and roll over only the remaining amount into targetMonth.
      const directTxsInOldMonth = transactions.value.filter(
        tx => tx.type === 'expense'
          && tx.planned_expense_id === item.id
          && String(tx.occurred_at || '').slice(0, 7) === item.month,
      )

      if (directTxsInOldMonth.length > 0) {
        const spentNative = directTxsInOldMonth.reduce(
          (s, tx) => s + convertToAccountCurrency(tx.amount, tx.currency, item.currency),
          0,
        )
        const remainingNative = Math.max(0, Number((item.amount - spentNative).toFixed(2)))

        if (!isDemoPreview.value) {
          await supabase.from('planned_expenses').update({ is_paid: true }).eq('id', item.id)
        }
        item.is_paid = true

        if (remainingNative >= 1) {
          await savePlannedExpense({
            title: item.title,
            amount: remainingNative,
            currency: item.currency,
            month: targetMonth,
            priority: item.priority,
            is_paid: false,
            wishlist_item_id: item.wishlist_item_id,
            linked_tag: item.linked_tag ?? null,
          })
          movedCount += 1
        }
      }
      else {
        if (!isDemoPreview.value) {
          const { error: updErr } = await supabase
            .from('planned_expenses')
            .update({ month: targetMonth })
            .eq('id', item.id)
          if (updErr) continue
        }
        item.month = targetMonth
        movedCount += 1
      }
    }
    return movedCount
  }

  async function saveWishlistItem(payload: {
    id?: string
    title: string
    price: number
    currency: CurrencyCode
    url?: string | null
    image_url?: string | null
    note?: string | null
    priority: WishlistItem['priority']
    status?: WishlistItem['status']
  }): Promise<WishlistItem> {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    const cleanTitle = payload.title.trim().slice(0, 160)
    const cleanPrice = Number(payload.price)
    if (!cleanTitle) throw new Error('Вкажи назву товару')
    if (!Number.isFinite(cleanPrice) || cleanPrice <= 0) throw new Error('Ціна має бути додатним числом')

    const clean = {
      title: cleanTitle,
      price: Number(cleanPrice.toFixed(2)),
      currency: payload.currency || 'UAH',
      url: safeHttpUrl(payload.url),
      image_url: safeHttpUrl(payload.image_url),
      note: payload.note?.trim().slice(0, 500) || null,
      priority: payload.priority || 'medium',
      status: payload.status || 'wanted',
    }

    if (isDemoPreview.value) {
      if (payload.id) {
        const idx = wishlistItems.value.findIndex(w => w.id === payload.id)
        if (idx !== -1) {
          wishlistItems.value[idx] = { ...wishlistItems.value[idx], ...clean }
          return wishlistItems.value[idx]
        }
      }
      const created: WishlistItem = { ...clean, id: `local-wish-${Date.now()}`, user_id: uid }
      wishlistItems.value.unshift(created)
      return created
    }

    if (payload.id) {
      const { data, error: err } = await supabase
        .from('wishlist_items')
        .update(clean)
        .eq('id', payload.id)
        .select('*')
        .single()
      if (err) {
        if (String(err.message || '').includes('wishlist_items')) {
          throw new Error('Виконайте міграцію supabase/migrations/20261130_wishlist_and_plan.sql у Supabase SQL Editor.')
        }
        throw err
      }
      const normalized: WishlistItem = { ...data, price: Number(data.price || 0) }
      const idx = wishlistItems.value.findIndex(w => w.id === payload.id)
      if (idx !== -1) wishlistItems.value[idx] = normalized
      // Keep any unpaid linked planned expenses in sync when wishlist item is edited
      const linkedPlans = plannedExpenses.value.filter(p => p.wishlist_item_id === payload.id && !p.is_paid)
      for (const lp of linkedPlans) {
        await savePlannedExpense({
          id: lp.id,
          title: normalized.title,
          amount: Math.max(1, normalized.price),
          currency: normalized.currency,
          month: lp.month,
          priority: lp.priority,
          is_paid: lp.is_paid,
          wishlist_item_id: normalized.id,
          linked_tag: lp.linked_tag ?? null,
        })
      }
      return normalized
    }

    const { data, error: err } = await supabase
      .from('wishlist_items')
      .insert({ ...clean, user_id: uid })
      .select('*')
      .single()
    if (err) {
      if (String(err.message || '').includes('wishlist_items')) {
        throw new Error('Виконайте міграцію supabase/migrations/20261130_wishlist_and_plan.sql у Supabase SQL Editor.')
      }
      throw err
    }
    const normalized: WishlistItem = { ...data, price: Number(data.price || 0) }
    wishlistItems.value.unshift(normalized)
    return normalized
  }

  async function scheduleWishlistToMonth(item: WishlistItem, priority: PlannedPriority = 'want', month?: string) {
    const targetMonth = month || new Date().toISOString().slice(0, 7)
    // Update existing unpaid linked plan instead of duplicating
    const existingPlan = plannedExpenses.value.find(
      p => p.wishlist_item_id === item.id && !p.is_paid,
    )

    await savePlannedExpense({
      id: existingPlan?.id,
      title: item.title,
      amount: Math.max(1, item.price),
      currency: item.currency,
      month: targetMonth,
      priority,
      is_paid: false,
      wishlist_item_id: item.id,
      linked_tag: existingPlan?.linked_tag ?? null,
    })

    if (item.status !== 'planned') {
      if (!isDemoPreview.value) {
        await supabase.from('wishlist_items').update({ status: 'planned' }).eq('id', item.id)
      }
      item.status = 'planned'
    }
  }

  async function unscheduleWishlistFromPlan(item: WishlistItem) {
    const linked = plannedExpenses.value.filter(p => p.wishlist_item_id === item.id && !p.is_paid)
    for (const lp of linked) {
      await deletePlannedExpense(lp.id)
    }
    if (item.status === 'planned') {
      if (!isDemoPreview.value) {
        await supabase.from('wishlist_items').update({ status: 'wanted' }).eq('id', item.id)
      }
      item.status = 'wanted'
    }
  }

  async function markWishlistPurchased(item: WishlistItem, createExpenseTx = false, accountId?: string | null) {
    if (!isDemoPreview.value) {
      const { error: err } = await supabase
        .from('wishlist_items')
        .update({ status: 'purchased' })
        .eq('id', item.id)
      if (err) throw err
    }
    item.status = 'purchased'

    // Mark all linked unpaid planned expenses as paid
    const linkedList = plannedExpenses.value.filter(p => p.wishlist_item_id === item.id && !p.is_paid)
    for (const linked of linkedList) {
      if (!isDemoPreview.value) {
        await supabase.from('planned_expenses').update({ is_paid: true }).eq('id', linked.id)
      }
      linked.is_paid = true
    }

    if (createExpenseTx && item.price > 0) {
      const cat = categories.value.find(c => c.type === 'expense' && c.name.toLowerCase().includes('покупк'))
        || categories.value.find(c => c.type === 'expense')
      await addTransaction({
        account_id: accountId || accounts.value[0]?.id || null,
        category_id: cat?.id || null,
        type: 'expense',
        amount: item.price,
        currency: item.currency,
        merchant: item.title,
        description: `Покупка з віш-ліста: ${item.title}`,
        occurred_at: new Date().toISOString(),
        source: 'manual',
      })
    }
  }

  async function deleteWishlistItem(id: string) {
    if (!isDemoPreview.value) {
      const { error: err } = await supabase.from('wishlist_items').delete().eq('id', id)
      if (err) throw err
    }
    wishlistItems.value = wishlistItems.value.filter(w => w.id !== id)
  }

  async function savePlannedIncome(payload: {
    id?: string
    title: string
    amount: number
    currency: CurrencyCode
    expected_date: string
    certainty: IncomeCertainty
    is_received?: boolean
  }): Promise<PlannedIncome> {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    const cleanTitle = payload.title.trim().slice(0, 160)
    const cleanAmount = Number(payload.amount)
    if (!cleanTitle) throw new Error('Вкажи назву доходу')
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) throw new Error('Сума доходу має бути додатним числом')

    const clean = {
      title: cleanTitle,
      amount: Number(cleanAmount.toFixed(2)),
      currency: payload.currency || 'UAH',
      expected_date: payload.expected_date.slice(0, 10),
      certainty: payload.certainty || 'guaranteed',
      is_received: Boolean(payload.is_received),
    }

    if (isDemoPreview.value) {
      if (payload.id) {
        const idx = plannedIncomes.value.findIndex(i => i.id === payload.id)
        if (idx !== -1) {
          plannedIncomes.value[idx] = { ...plannedIncomes.value[idx], ...clean }
          return plannedIncomes.value[idx]
        }
      }
      const created: PlannedIncome = { ...clean, id: `local-inc-${Date.now()}`, user_id: uid }
      plannedIncomes.value = [...plannedIncomes.value, created].sort((a, b) => a.expected_date.localeCompare(b.expected_date))
      return created
    }

    if (payload.id) {
      const { data, error: err } = await supabase
        .from('planned_incomes')
        .update(clean)
        .eq('id', payload.id)
        .select('*')
        .single()
      if (err) {
        if (String(err.message || '').includes('planned_incomes')) {
          throw new Error('Виконайте міграцію supabase/migrations/20261201_planned_incomes.sql у Supabase SQL Editor.')
        }
        throw err
      }
      const normalized: PlannedIncome = { ...data, amount: Number(data.amount), is_received: Boolean(data.is_received) }
      const idx = plannedIncomes.value.findIndex(i => i.id === payload.id)
      if (idx !== -1) plannedIncomes.value[idx] = normalized
      plannedIncomes.value.sort((a, b) => a.expected_date.localeCompare(b.expected_date))
      return normalized
    }

    const { data, error: err } = await supabase
      .from('planned_incomes')
      .insert({ ...clean, user_id: uid })
      .select('*')
      .single()
    if (err) {
      if (String(err.message || '').includes('planned_incomes')) {
        throw new Error('Виконайте міграцію supabase/migrations/20261201_planned_incomes.sql у Supabase SQL Editor.')
      }
      throw err
    }
    const normalized: PlannedIncome = { ...data, amount: Number(data.amount), is_received: Boolean(data.is_received) }
    plannedIncomes.value = [...plannedIncomes.value, normalized].sort((a, b) => a.expected_date.localeCompare(b.expected_date))
    return normalized
  }

  async function togglePlannedIncomeReceived(item: PlannedIncome) {
    const nextVal = !item.is_received
    if (!isDemoPreview.value) {
      const { error: err } = await supabase
        .from('planned_incomes')
        .update({ is_received: nextVal })
        .eq('id', item.id)
      if (err) throw err
    }
    item.is_received = nextVal
  }

  async function deletePlannedIncome(id: string) {
    if (!isDemoPreview.value) {
      const { error: err } = await supabase.from('planned_incomes').delete().eq('id', id)
      if (err) throw err
    }
    plannedIncomes.value = plannedIncomes.value.filter(i => i.id !== id)
  }

  async function saveCategory(payload: {
    id?: string
    name: string
    type: TransactionType
    color?: string
    icon?: string
    monthly_budget?: number | null
  }): Promise<Category> {
    const uid = getUserId()
    if (!uid) throw new Error('Потрібна авторизація')

    const trimmedName = payload.name.trim()
    if (!trimmedName) throw new Error('Вкажи назву категорії')

    const duplicate = categories.value.find(
      c => c.type === payload.type
        && c.name.trim().toLowerCase() === trimmedName.toLowerCase()
        && c.id !== payload.id,
    )
    if (duplicate) {
      throw new Error(`Категорія «${trimmedName}» уже існує`)
    }

    const clean = {
      name: trimmedName,
      type: payload.type,
      color: payload.color || '#10b981',
      icon: payload.icon || 'tag',
      monthly_budget: payload.monthly_budget != null && Number(payload.monthly_budget) > 0
        ? Number(payload.monthly_budget)
        : null,
    }

    const sortCats = (list: Category[]) =>
      list.slice().sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'uk'))

    if (isDemoPreview.value) {
      if (payload.id) {
        const idx = categories.value.findIndex(c => c.id === payload.id)
        if (idx !== -1) {
          const updated: Category = { ...categories.value[idx], ...clean }
          categories.value[idx] = updated
          categories.value = sortCats(categories.value)
          return updated
        }
      }
      const created: Category = {
        id: `local-cat-${Date.now()}`,
        user_id: uid,
        ...clean,
        is_system: false,
      }
      categories.value = sortCats([...categories.value, created])
      return created
    }

    if (payload.id) {
      const { data, error: err } = await supabase
        .from('categories')
        .update(clean)
        .eq('id', payload.id)
        .select('*')
        .single()
      if (err) throw err
      const normalized: Category = {
        ...data,
        monthly_budget: data.monthly_budget != null ? Number(data.monthly_budget) : null,
      }
      const idx = categories.value.findIndex(c => c.id === payload.id)
      if (idx !== -1) categories.value[idx] = normalized
      categories.value = sortCats(categories.value)
      return normalized
    }

    const { data, error: err } = await supabase
      .from('categories')
      .insert({ ...clean, user_id: uid, is_system: false })
      .select('*')
      .single()
    if (err) {
      if (err.code === '23505') {
        throw new Error(`Категорія «${trimmedName}» уже існує`)
      }
      throw err
    }
    const normalized: Category = {
      ...data,
      monthly_budget: data.monthly_budget != null ? Number(data.monthly_budget) : null,
    }
    categories.value = sortCats([...categories.value, normalized])
    return normalized
  }

  async function deleteCategory(id: string) {
    if (!isDemoPreview.value) {
      const { error: err } = await supabase.from('categories').delete().eq('id', id)
      if (err) throw err
    }
    categories.value = categories.value.filter(c => c.id !== id)
    categoryRules.value = categoryRules.value.filter(r => r.category_id !== id)
    transactions.value = transactions.value.map(t =>
      t.category_id === id ? { ...t, category_id: null } : t,
    )
  }

  function getCategoryById(id: string | null): Category | undefined {
    if (!id) return undefined
    return categories.value.find(c => c.id === id)
  }

  function getAccountById(id: string | null): Account | undefined {
    if (!id) return undefined
    return accounts.value.find(a => a.id === id)
  }

  return {
    accounts,
    categories,
    categoryRules,
    transactions,
    assets,
    installments,
    recurringBills,
    plannedExpenses,
    plannedIncomes,
    wishlistItems,
    weeklyReports,
    settings,
    initialized,
    loading,
    error,
    rolloverCount,
    loadAll,
    resetStore,
    addTransaction,
    addTransfer,
    applyBatchMovementsToAccount,
    computeAccountDelta,
    updateTransaction,
    deleteTransaction,
    upsertCategoryRule,
    saveSettings,
    saveAsset,
    deleteAsset,
    saveAccount,
    archiveAccount,
    saveInstallment,
    recordInstallmentPayment,
    deleteInstallment,
    saveRecurringBill,
    deleteRecurringBill,
    savePlannedExpense,
    togglePlannedPaid,
    deletePlannedExpense,
    rolloverPastPlannedExpensesToMonth,
    saveWishlistItem,
    scheduleWishlistToMonth,
    unscheduleWishlistFromPlan,
    markWishlistPurchased,
    deleteWishlistItem,
    savePlannedIncome,
    togglePlannedIncomeReceived,
    deletePlannedIncome,
    saveCategory,
    deleteCategory,
    getCategoryById,
    getAccountById,
  }
}
