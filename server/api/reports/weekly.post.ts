import { Type } from '@google/genai'
import type { Account, Installment, LargestExpenseMetric, PlannedExpense, RecurringBill, TopCategoryMetric } from '~/types/finance'
import { requireAuthUser } from '~/server/utils/auth'
import { buildFinancialSnapshot } from '~/server/utils/financialSnapshot'
import { generateJsonWithFallback, getGeminiClient } from '~/server/utils/gemini'
import { enforceRateLimit } from '~/server/utils/rateLimit'
import { assertIsoDate, PROMPT_INJECTION_GUARD, wrapExternalData } from '~/server/utils/validation'
import { getTxAmountUah, toUAH } from '~/utils/currency'
import { formatNumbersInText } from '~/utils/format'
import { sanitizeShortLabel } from '~/utils/piiMasker'
import { buildWeekPayments, getWeekStatusInfo } from '~/utils/weeklyPayments'

const BULK_PURCHASE_THRESHOLD_UAH = 3000

const WEEKLY_DIGEST_SYSTEM_INSTRUCTION = `Ти — уважний, практичний фінансовий помічник у додатку «Фінка». Говориш простою, живою українською мовою на «ти» без канцеляриту.

СУВОРІ ПРАВИЛА ДЛЯ ТИЖНЕВОГО ДАЙДЖЕСТУ:
1. Статус тижня (weekStatus):
   - Якщо weekStatus === "in_progress" (тиждень ще триває): підсумовуй витрати за пройдені дні, відділяючи великі закупівлі (> 3 000 ₴) від щоденного життя, і чітко вказуй безпечний денний ліміт до неділі з урахуванням неоплачених платежів цього тижня.
   - Якщо weekStatus === "completed" (тиждень уже завершився): дай чесний вердикт закритого тижня — чи вклалися в ліміт, що забрало найбільше грошей і чи всі заплановані платежі тижня закриті.
2. Розділення витрат:
   - Разові покупки понад 3 000 ₴ (bulkPurchases, наприклад корм для собак чи великі запаси продуктів) — це великі/побутові закупівлі наперед, НЕ називай їх «імпульсивною перевитратою».
3. Контроль кредитних карток за тиждень:
   - Якщо creditCardSpendingThisWeek > 0 — назви конкретні покупки з кредитки під відсоток і точну суму.
   - Якщо creditCardSpendingThisWeek === 0 — коротко підтвердь, що тиждень пройшов власними коштами без нарощування боргу.
4. ЗАБОРОНА:
   - НЕ вставляй загальні лекції про ставки 3.1–3.5% та розстрочки (це вже є на головному екрані).
   - Кожна теза має стосуватися ВИКЛЮЧНО вибраного тижня (і найближчих платежів до неділі / наступного тижня).
   - НЕ згадуй «минулий тиждень» і НЕ порівнюй тижневі доходи.
5. Усі суми форматуй із пробілами (43 311 ₴, 4 800 ₴), пиши коротко і по суті, без шаблонних префіксів.

${PROMPT_INJECTION_GUARD}`

function fmtSpace(val: number): string {
  return Math.round(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

export default defineEventHandler(async (event) => {
  const { userId, client } = await requireAuthUser(event)
  enforceRateLimit(event, userId, { bucket: 'weekly-report', maxRequests: 6, windowMs: 60_000 })

  const body = await readBody<{
    weekStart?: string
    weekEnd?: string
    localPaidKeys?: string[]
  }>(event)

  const weekStart = assertIsoDate(body?.weekStart, 'weekStart')
  const weekEnd = assertIsoDate(body?.weekEnd, 'weekEnd')
  const spanDays = Math.round((new Date(`${weekEnd}T00:00:00Z`).getTime() - new Date(`${weekStart}T00:00:00Z`).getTime()) / (24 * 60 * 60 * 1000))
  if (spanDays < 0 || spanDays > 14) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid Week Range',
      message: 'Період тижневого звіту має бути коректним (від 1 до 14 днів).',
    })
  }
  const primaryMonthKey = weekEnd.slice(0, 7)

  const [txRes, catRes, accRes, setRes, billsRes, instRes, planRes, snap] = await Promise.all([
    client
      .from('transactions')
      .select('id, type, amount, currency, exchange_rate, amount_uah, merchant, description, occurred_at, category_id, account_id')
      .eq('user_id', userId)
      .gte('occurred_at', `${weekStart}T00:00:00.000Z`)
      .lte('occurred_at', `${weekEnd}T23:59:59.999Z`)
      .order('occurred_at', { ascending: false }),
    client
      .from('categories')
      .select('id, name, color')
      .eq('user_id', userId),
    client
      .from('accounts')
      .select('id, name, type, currency, balance, credit_limit, credit_used, monthly_interest_rate, interest_day, in_grace_period, grace_amount_needed, grace_due_day')
      .eq('user_id', userId)
      .eq('is_archived', false),
    client
      .from('user_settings')
      .select('weekly_budget_uah, monthly_budget_uah')
      .eq('user_id', userId)
      .maybeSingle(),
    client
      .from('recurring_bills')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true),
    client
      .from('installments')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true),
    client
      .from('planned_expenses')
      .select('*')
      .eq('user_id', userId)
      .eq('month', primaryMonthKey),
    buildFinancialSnapshot(client, userId),
  ])

  if (txRes.error) {
    throw createError({ statusCode: 500, statusMessage: 'Database error', message: txRes.error.message })
  }

  const catMap = new Map<string, { name: string; color: string }>()
  for (const c of catRes.data || []) {
    catMap.set(c.id, { name: c.name, color: c.color })
  }

  const accounts = (accRes.data || []) as Account[]
  const accMap = new Map<string, Account>()
  for (const a of accounts) {
    accMap.set(a.id, a)
  }

  const toUah = (amount: number, currency: string) => toUAH(amount, currency, snap.rates)

  // Current week expenses & income (stored in DB for backwards compatibility)
  const currentExpenses: any[] = []
  let totalExpense = 0
  let totalIncome = 0

  for (const tx of txRes.data || []) {
    if (tx.type === 'transfer') continue
    const amountUah = getTxAmountUah(tx, snap.rates)
    if (tx.type === 'expense') {
      totalExpense += amountUah
      currentExpenses.push({ ...tx, _resolvedAmountUah: amountUah })
    }
    else if (tx.type === 'income') {
      totalIncome += amountUah
    }
  }

  totalExpense = Number(totalExpense.toFixed(2))
  totalIncome = Number(totalIncome.toFixed(2))

  // 1. Week status (in_progress vs completed)
  const now = new Date()
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const statusInfo = getWeekStatusInfo(weekStart, weekEnd, todayIso)

  // 2. Separate bulk purchases (> 3 000 UAH) vs everyday living spending (dailySpending)
  const bulkPurchases: Array<{ date: string; merchant: string; category: string; amount_uah: number }> = []
  const dailySpendingTxs: Array<{ date: string; merchant: string; category: string; amount_uah: number }> = []
  let bulkPurchasesTotalUah = 0
  let dailySpendingTotalUah = 0

  // 3. Credit card audit (out-of-grace credit cards vs debit/cash)
  let creditCardSpendingThisWeek = 0
  let ownFundsSpendingThisWeek = 0
  const creditCardOutOfGraceTxs: Array<{
    date: string
    merchant: string
    category: string
    amount_uah: number
    card: string
  }> = []

  for (const tx of currentExpenses) {
    const amountUah = Math.round(Number(tx._resolvedAmountUah ?? getTxAmountUah(tx, snap.rates)))
    const catName = (tx.category_id && catMap.get(tx.category_id)?.name) || 'Інше'
    const merchant = sanitizeShortLabel(tx.merchant || tx.description || 'Операція')
    const date = String(tx.occurred_at).slice(0, 10)

    if (amountUah > BULK_PURCHASE_THRESHOLD_UAH) {
      bulkPurchasesTotalUah += amountUah
      bulkPurchases.push({ date, merchant, category: catName, amount_uah: amountUah })
    }
    else {
      dailySpendingTotalUah += amountUah
      dailySpendingTxs.push({ date, merchant, category: catName, amount_uah: amountUah })
    }

    const acc = tx.account_id ? accMap.get(tx.account_id) : null
    if (acc) {
      const hasDebt = Number(acc.credit_used || 0) > 0 || Number(acc.balance || 0) < 0
      const rate = Number(acc.monthly_interest_rate || 0)
      const inGrace = Boolean(acc.in_grace_period)
      if (hasDebt && !inGrace && rate > 0) {
        creditCardSpendingThisWeek += amountUah
        creditCardOutOfGraceTxs.push({
          date,
          merchant,
          category: catName,
          amount_uah: amountUah,
          card: sanitizeShortLabel(acc.name || 'Кредитна картка'),
        })
      }
      else {
        ownFundsSpendingThisWeek += amountUah
      }
    }
    else {
      ownFundsSpendingThisWeek += amountUah
    }
  }

  // 4. Unified week upcoming payments (bills + installments + credit card dates + planned_expenses)
  const localPaidSet = new Set<string>(Array.isArray(body.localPaidKeys) ? body.localPaidKeys : [])
  const weekUpcomingPayments = buildWeekPayments({
    weekStart,
    weekEnd,
    recurringBills: (!billsRes.error ? (billsRes.data || []) : []) as RecurringBill[],
    installments: (!instRes.error ? (instRes.data || []) : []) as Installment[],
    accounts,
    plannedExpenses: (!planRes.error ? (planRes.data || []) : []) as PlannedExpense[],
    toUah,
    localPaidKeys: localPaidSet,
  })

  const unpaidWeekPayments = weekUpcomingPayments.filter(p => !p.isPaid)
  const paidWeekPayments = weekUpcomingPayments.filter(p => p.isPaid)
  const unpaidWeekPaymentsTotalUah = unpaidWeekPayments.reduce((s, p) => s + p.amountUah, 0)

  // Weekly Safe-to-Spend budget & remaining daily limit until Sunday
  const savedWeeklyBudget = Number(setRes.data?.weekly_budget_uah || 0)
  const savedMonthlyBudget = Number(setRes.data?.monthly_budget_uah || 0)
  const weeklyBudgetUah = savedWeeklyBudget > 0
    ? Math.round(savedWeeklyBudget)
    : savedMonthlyBudget > 0
      ? Math.round(savedMonthlyBudget / 4.33)
      : Math.round(snap.livingExpensesUah / 4.33)

  const budgetDiffUah = Math.round(weeklyBudgetUah - totalExpense)
  const remainingWeeklyAfterEverydayUah = Math.max(0, weeklyBudgetUah - dailySpendingTotalUah)
  const safeWeeklyPoolUah = Math.max(
    0,
    Math.min(
      Math.max(0, budgetDiffUah > 0 ? budgetDiffUah : remainingWeeklyAfterEverydayUah),
      Math.max(0, snap.ownCashUah - unpaidWeekPaymentsTotalUah),
    ),
  )
  const remainingDailyLimitUah = statusInfo.daysRemainingToSunday > 0
    ? Math.round(safeWeeklyPoolUah / statusInfo.daysRemainingToSunday)
    : 0

  // Top 3 categories
  const catAgg = new Map<string, { category_id: string | null; name: string; color: string; amount_uah: number; count: number }>()
  for (const tx of currentExpenses) {
    const key = tx.category_id || 'uncategorized'
    const meta = tx.category_id ? catMap.get(tx.category_id) : null
    const entry = catAgg.get(key) || {
      category_id: tx.category_id || null,
      name: meta?.name || 'Без категорії',
      color: meta?.color || '#64748b',
      amount_uah: 0,
      count: 0,
    }
    entry.amount_uah += Number(tx._resolvedAmountUah ?? getTxAmountUah(tx, snap.rates))
    entry.count += 1
    catAgg.set(key, entry)
  }

  const topCategories: TopCategoryMetric[] = Array.from(catAgg.values())
    .sort((a, b) => b.amount_uah - a.amount_uah)
    .slice(0, 3)
    .map(item => ({
      ...item,
      amount_uah: Number(item.amount_uah.toFixed(2)),
      share_pct: totalExpense > 0 ? Number(((item.amount_uah / totalExpense) * 100).toFixed(1)) : 0,
    }))

  // Top 5 largest single expenses
  const largestExpenses: LargestExpenseMetric[] = [...currentExpenses]
    .sort((a, b) => Number(b._resolvedAmountUah ?? b.amount_uah) - Number(a._resolvedAmountUah ?? a.amount_uah))
    .slice(0, 5)
    .map(tx => ({
      id: tx.id,
      merchant: tx.merchant || tx.description || 'Витрата',
      description: tx.description || '',
      amount_uah: Number(tx._resolvedAmountUah ?? getTxAmountUah(tx, snap.rates)),
      occurred_at: tx.occurred_at,
      category_name: (tx.category_id && catMap.get(tx.category_id)?.name) || 'Без категорії',
    }))

  // AI narrative (3 compact blocks)
  let aiSummary = ''
  let aiCardControl: string[] = []
  let aiActionPlan: string[] = []
  let modelUsed = 'deterministic-fallback'

  const gemini = getGeminiClient()

  if (currentExpenses.length === 0 && weekUpcomingPayments.length === 0) {
    aiSummary = statusInfo.weekStatus === 'in_progress'
      ? `За тиждень ${weekStart} — ${weekEnd} витрат ще не зафіксовано. До неділі (${statusInfo.daysRemainingToSunday} дн.) твій тижневий ліміт становить ${fmtSpace(weeklyBudgetUah)} ₴ (~${fmtSpace(Math.round(weeklyBudgetUah / Math.max(1, statusInfo.daysRemainingToSunday)))} ₴/день).`
      : `За завершений тиждень ${weekStart} — ${weekEnd} витрат і запланованих платежів не зафіксовано.`
    aiCardControl = ['Витрат із кредитних карток під відсоток цього тижня не було.']
    aiActionPlan = ['Фіксуй щоденні витрати або імпортуй виписку банку, щоб бачити реальний залишок тижневого ліміту.']
  }
  else if (gemini) {
    try {
      const schema = {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description: 'Блок 1 — Підсумок тижня (2–3 речення): для in_progress — витрати за пройдені дні (відділяючи bulkPurchases від щоденного життя) + скільки безпечно витрачати на день до неділі з урахуванням неоплачених платежів; для completed — чесний вердикт закритого тижня (чи вклалися в ліміт, що забрало найбільше, чи всі платежі закриті).',
          },
          cardControl: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Блок 2 — Контроль кредитних карток за тиждень (1–2 пункти): якщо creditCardSpendingThisWeek > 0 — точна сума і конкретні покупки під відсоток; якщо 0 — коротко підтвердь, що тиждень пройшов без нарощування боргу.',
          },
          actionPlan: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Блок 3 — План дій (1–3 конкретні кроки): для in_progress — які саме платежі треба закрити до неділі (із датами й сумами) і як втримати денний ліміт; для completed — на що звернути увагу в наступному тижні за патернами витрат. БЕЗ лекцій про ставки й розстрочки.',
          },
        },
        required: ['summary', 'cardControl', 'actionPlan'],
      }

      const compactPayments = weekUpcomingPayments.map(p => ({
        date: p.dateLabel,
        title: sanitizeShortLabel(p.title),
        amount_uah: p.amountUah,
        type: p.badge,
        status: p.isPaid ? 'Оплачено' : 'Очікує оплати',
      }))

      const prompt = `Склади 3-блоковий підсумок тижня ${weekStart} — ${weekEnd}.

ТОЧНИЙ КОНТЕКСТ ТИЖНЯ (працюй лише з цими цифрами):
- weekStatus: "${statusInfo.weekStatus}" (${statusInfo.weekStatus === 'in_progress' ? `тиждень ще триває: минуло ${statusInfo.daysElapsed} з 7 дн., залишилось до неділі включно ${statusInfo.daysRemainingToSunday} дн.` : 'тиждень завершено, усі 7 днів закрито'})
- Витрачено за тиждень усього: ${fmtSpace(totalExpense)} ₴
  • Щоденні витрати (dailySpending, <= 3 000 ₴): ${fmtSpace(dailySpendingTotalUah)} ₴ (${dailySpendingTxs.length} оп.)
  • Великі разові закупівлі (> 3 000 ₴, bulkPurchases): ${fmtSpace(bulkPurchasesTotalUah)} ₴ → ${JSON.stringify(bulkPurchases)}
- Тижневий ліміт Safe-to-Spend: ${fmtSpace(weeklyBudgetUah)} ₴
  • Різниця по загальному ліміту: ${budgetDiffUah >= 0 ? `вклалися / залишок +${fmtSpace(budgetDiffUah)} ₴` : `перевитрата на ${fmtSpace(Math.abs(budgetDiffUah))} ₴`}
  • Безпечний денний ліміт до неділі (з урахуванням неоплачених платежів тижня): ${fmtSpace(remainingDailyLimitUah)} ₴/день
- Топ-3 категорії тижня: ${JSON.stringify(topCategories)}
- КОНТРОЛЬ КРЕДИТНИХ КАРТОК ЗА ТИЖДЕНЬ: creditCardSpendingThisWeek (під відсоток) = ${fmtSpace(creditCardSpendingThisWeek)} ₴; власними коштами = ${fmtSpace(ownFundsSpendingThisWeek)} ₴
- ПЛАТЕЖІ ТИЖНЯ: очікують оплати ${unpaidWeekPayments.length} шт. (${fmtSpace(unpaidWeekPaymentsTotalUah)} ₴), вже оплачено ${paidWeekPayments.length} шт.

СИРІ ДАНІ ТРАНЗАКЦІЙ ТА ПЛАТЕЖІВ ТИЖНЯ (назви мерчантів і платежів):
${wrapExternalData(JSON.stringify({
        bulkPurchases,
        dailySpendingSample: dailySpendingTxs.slice(0, 30),
        creditCardOutOfGraceTxs,
        weekUpcomingPayments: compactPayments,
      }), 7000)}`

      const response = await generateJsonWithFallback({
        preferredModel: 'gemini-2.5-flash',
        systemInstruction: WEEKLY_DIGEST_SYSTEM_INSTRUCTION,
        contents: prompt,
        schema,
        temperature: 0.25,
      })

      const parsed = JSON.parse(response.text || '{}')
      aiSummary = formatNumbersInText(String(parsed.summary || '').trim())
      aiCardControl = Array.isArray(parsed.cardControl)
        ? parsed.cardControl.map((s: any) => formatNumbersInText(String(s || '').trim())).filter(Boolean).slice(0, 2)
        : []
      aiActionPlan = Array.isArray(parsed.actionPlan)
        ? parsed.actionPlan.map((s: any) => formatNumbersInText(String(s || '').trim())).filter(Boolean).slice(0, 3)
        : []
      modelUsed = response.modelUsed
    }
    catch (err: any) {
      aiSummary = ''
      console.error('[weekly-report] Gemini failed, using deterministic fallback:', err?.message || err)
    }
  }

  // Deterministic fallback aligned with weekStatus
  if (!aiSummary) {
    const bulkPart = bulkPurchases.length > 0
      ? `Великі закупівлі склали ${fmtSpace(bulkPurchasesTotalUah)} ₴ (${bulkPurchases.map(b => `${b.merchant} — ${fmtSpace(b.amount_uah)} ₴`).slice(0, 2).join(', ')}) — це запас наперед, а не перевитрата. `
      : ''

    if (statusInfo.weekStatus === 'in_progress') {
      aiSummary = formatNumbersInText(
        `За ${statusInfo.daysElapsed} дн. цього тижня витрачено ${fmtSpace(totalExpense)} ₴ (щоденне життя: ${fmtSpace(dailySpendingTotalUah)} ₴). ${bulkPart}З урахуванням ${fmtSpace(unpaidWeekPaymentsTotalUah)} ₴ неоплачених платежів, до неділі (${statusInfo.daysRemainingToSunday} дн.) безпечний орієнтир — до ${fmtSpace(remainingDailyLimitUah)} ₴/день.`,
      )
    }
    else {
      const budgetResult = budgetDiffUah >= 0
        ? `Вдалося вкластися в тижневий ліміт із запасом +${fmtSpace(budgetDiffUah)} ₴.`
        : `Тижневий ліміт перевищено на ${fmtSpace(Math.abs(budgetDiffUah))} ₴.`
      const topCat = topCategories[0] ? `Найбільша категорія — «${topCategories[0].name}» (${fmtSpace(topCategories[0].amount_uah)} ₴). ` : ''
      const paymentsResult = unpaidWeekPayments.length > 0
        ? `Залишилося ${unpaidWeekPayments.length} незакритих платежів на ${fmtSpace(unpaidWeekPaymentsTotalUah)} ₴.`
        : 'Усі заплановані платежі тижня закрито.'
      aiSummary = formatNumbersInText(`${budgetResult} ${bulkPart}${topCat}${paymentsResult}`)
    }

    if (creditCardSpendingThisWeek > 0) {
      const list = creditCardOutOfGraceTxs
        .slice(0, 3)
        .map(t => `${t.merchant} (${fmtSpace(t.amount_uah)} ₴)`)
        .join(', ')
      aiCardControl = [
        formatNumbersInText(`Цього тижня ${fmtSpace(creditCardSpendingThisWeek)} ₴ оплачено з кредитки під відсоток: ${list}. Наступні щоденні покупки краще проводити з дебетової картки.`),
      ]
    }
    else {
      aiCardControl = [
        formatNumbersInText(`Тиждень пройшов власними коштами (${fmtSpace(ownFundsSpendingThisWeek)} ₴) без нарощування відсоткового боргу по кредитках.`),
      ]
    }

    const planSteps: string[] = []
    if (statusInfo.weekStatus === 'in_progress') {
      for (const p of unpaidWeekPayments.slice(0, 2)) {
        planSteps.push(formatNumbersInText(`Не забудь закрити «${p.title}» (${p.dateLabel}) — ${fmtSpace(p.amountUah)} ₴.`))
      }
      planSteps.push(formatNumbersInText(`Тримай щоденні витрати до неділі в межах ${fmtSpace(remainingDailyLimitUah)} ₴/день.`))
    }
    else {
      if (topCategories[0]) {
        planSteps.push(formatNumbersInText(`У наступному тижні зверни увагу на категорію «${topCategories[0].name}» (${fmtSpace(topCategories[0].amount_uah)} ₴ за цей тиждень).`))
      }
      if (unpaidWeekPayments.length > 0) {
        planSteps.push(formatNumbersInText(`Закрий або перенеси ${unpaidWeekPayments.length} неоплачених пунктів на ${fmtSpace(unpaidWeekPaymentsTotalUah)} ₴.`))
      }
    }
    aiActionPlan = planSteps.slice(0, 3)
  }

  const record = {
    user_id: userId,
    week_start: weekStart,
    week_end: weekEnd,
    total_expense_uah: totalExpense,
    total_income_uah: totalIncome,
    prev_week_expense_uah: 0,
    delta_uah: budgetDiffUah,
    delta_pct: weeklyBudgetUah > 0 ? Number(((totalExpense / weeklyBudgetUah) * 100).toFixed(1)) : null,
    top_categories: topCategories,
    largest_expenses: largestExpenses,
    ai_summary: aiSummary,
    ai_overspending_notes: aiCardControl,
    ai_tips: aiActionPlan,
    model_used: modelUsed,
  }

  const { data: saved, error: saveErr } = await client
    .from('weekly_reports')
    .upsert(record, { onConflict: 'user_id,week_start' })
    .select('*')
    .single()

  if (saveErr) {
    throw createError({ statusCode: 500, statusMessage: 'Database error', message: saveErr.message })
  }

  return saved
})
