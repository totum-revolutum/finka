import type { Account, Category, PlannedExpense, Transaction } from '~/types/finance'
import { requireAuthUser } from '~/server/utils/auth'
import { calculateFinanceSnapshot } from '~/server/utils/financeCalculator'
import { generateTextWithFallback, getGeminiClient } from '~/server/utils/gemini'
import { enforceRateLimit } from '~/server/utils/rateLimit'
import { assertTextLength, PROMPT_INJECTION_GUARD, wrapExternalData } from '~/server/utils/validation'
import { getTxAmountUah } from '~/utils/currency'
import { formatNumbersInText } from '~/utils/format'
import { sanitizeShortLabel } from '~/utils/piiMasker'
import { doesTransactionMatchPlanTag, extractTransactionTags, normalizeEnvelopeTag } from '~/utils/plannedEnvelopes'

const LARGE_EXPENSE_THRESHOLD_UAH = 3000

function fmtSpace(val: number): string {
  return Math.round(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

function formatDateShortUk(iso: string): string {
  const months = ['січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.', 'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.']
  const [, m, d] = iso.slice(0, 10).split('-').map(Number)
  if (!m || !d) return iso
  return `${d} ${months[m - 1] || ''}`
}

function extractExplicitDisplayTags(tx: Pick<Transaction, 'merchant' | 'description' | 'metadata'>): string[] {
  const seen = new Map<string, string>()
  const metaTags = (tx.metadata as any)?.tags
  if (Array.isArray(metaTags)) {
    for (const item of metaTags) {
      if (typeof item !== 'string') continue
      const clean = item.trim().replace(/^#+/, '')
      const norm = normalizeEnvelopeTag(clean)
      if (norm && !seen.has(norm)) seen.set(norm, `#${clean}`)
    }
  }
  const text = `${tx.merchant || ''} ${tx.description || ''}`
  const matches = text.match(/#([\p{L}\p{N}_-]{2,40})/gu)
  if (matches) {
    for (const m of matches) {
      const clean = m.replace(/^#+/, '')
      const norm = normalizeEnvelopeTag(clean)
      if (norm && !seen.has(norm)) seen.set(norm, `#${clean}`)
    }
  }
  return Array.from(seen.values())
}

function isCreditAccount(acc?: Account | null): boolean {
  if (!acc) return false
  return (Number(acc.credit_limit) || 0) > 0 || (Number(acc.credit_used) || 0) > 0
}

function getAccountKindLabel(acc?: Account | null): string {
  if (!acc) return 'рахунок'
  if (isCreditAccount(acc)) return 'кредитна'
  if (acc.type === 'cash') return 'готівка'
  return 'дебетова'
}

export default defineEventHandler(async (event) => {
  const { userId, client } = await requireAuthUser(event)
  enforceRateLimit(event, userId, { bucket: 'ai-chat', maxRequests: 15, windowMs: 60_000 })

  const body = await readBody<{
    messages?: Array<{ role: 'user' | 'assistant'; content: string }>
    paidKeys?: string[]
  }>(event)

  const incoming = Array.isArray(body?.messages) ? body.messages.slice(-20) : []
  const rawLastUserMsg = [...incoming].reverse().find(m => m.role === 'user')?.content
  assertTextLength(rawLastUserMsg, 'message', { min: 1, max: 1500 })

  const paidKeys = Array.isArray(body?.paidKeys)
    ? body.paidKeys.filter(k => typeof k === 'string' && k.length <= 80).slice(0, 100)
    : []

  const nowMs = Date.now()
  const cutoff30Iso = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString()
  const cutoff14Ms = nowMs - 14 * 24 * 60 * 60 * 1000

  // Fetch unified financial snapshot + last 30 days of non-transfer transactions and lookup tables in parallel
  const [snap, txRes, catRes, accRes, planRes] = await Promise.all([
    calculateFinanceSnapshot(client, userId, { paidDeadlineKeys: paidKeys }),
    client
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .neq('type', 'transfer')
      .gte('occurred_at', cutoff30Iso)
      .order('occurred_at', { ascending: false })
      .limit(150),
    client.from('categories').select('id, name').eq('user_id', userId),
    client.from('accounts').select('id, name, bank, type, currency, credit_limit, credit_used, in_grace_period, monthly_interest_rate').eq('user_id', userId),
    client.from('planned_expenses').select('id, title, month, priority, linked_tag').eq('user_id', userId),
  ])

  const categories = (catRes.data || []) as Array<Pick<Category, 'id' | 'name'>>
  const accounts = (accRes.data || []) as Account[]
  const allPlans = (!planRes.error ? (planRes.data || []) : []) as Array<Pick<PlannedExpense, 'id' | 'title' | 'month' | 'priority' | 'linked_tag'>>

  const catNameById = new Map<string, string>(categories.map(c => [c.id, c.name]))
  const accById = new Map<string, Account>(accounts.map(a => [a.id, a]))
  const planById = new Map<string, Pick<PlannedExpense, 'id' | 'title' | 'month' | 'priority' | 'linked_tag'>>(
    allPlans.map(p => [p.id, p]),
  )

  const rawTxs = (txRes.data || []) as Array<Transaction & { is_transfer?: boolean }>
  const validTxs = rawTxs.filter(tx => tx.type !== 'transfer' && !tx.is_transfer)

  // Build compact 30-day transaction history + exact 14-day TypeScript analytics
  const recentTransactionLines: string[] = []

  let total14dUah = 0
  let everyday14dUah = 0
  let plannedAndLarge14dUah = 0
  let plannedOnly14dUah = 0
  let largeUnplanned14dUah = 0
  let expenseCount14d = 0

  const cat14dMap = new Map<string, { category: string; totalUah: number; count: number; plannedCount: number; everydayUah: number }>()
  const creditCardExpenses14d: Array<{ date: string; merchant: string; amountUah: number; account: string }> = []

  for (const tx of validTxs) {
    const dateIso = String(tx.occurred_at || '').slice(0, 10)
    const txMonth = dateIso.slice(0, 7)
    const txMs = new Date(tx.occurred_at).getTime()
    const amountUah = Math.round(getTxAmountUah(tx, snap.rates))
    const catName = (tx.category_id && catNameById.get(tx.category_id)) || 'Без категорії'
    const acc = tx.account_id ? accById.get(tx.account_id) : null
    const accLabel = acc
      ? `${sanitizeShortLabel(acc.name || acc.bank)} (${getAccountKindLabel(acc)})`
      : 'Рахунок'

    const explicitTags = extractExplicitDisplayTags(tx)
    const normalizedTags = extractTransactionTags(tx, catNameById)

    // Match linked planned expense: direct planned_expense_id first, then case-insensitive linked_tag for same month
    let matchedPlanTitle: string | null = null
    if (tx.planned_expense_id && planById.has(tx.planned_expense_id)) {
      matchedPlanTitle = planById.get(tx.planned_expense_id)!.title
    }
    else if (tx.type === 'expense' && !tx.planned_expense_id && normalizedTags.size > 0) {
      const autoPlan = allPlans.find(
        p => p.month === txMonth && doesTransactionMatchPlanTag(dateIso, normalizedTags, p.linked_tag),
      )
      if (autoPlan) matchedPlanTitle = autoPlan.title
    }

    const rawTitle = tx.merchant && tx.description && tx.description !== tx.merchant
      ? `${tx.merchant} (${tx.description})`
      : (tx.merchant || tx.description || 'Операція')
    const cleanTitle = sanitizeShortLabel(rawTitle).slice(0, 64)

    const sign = tx.type === 'income' ? '+' : '-'
    const amountStr = tx.currency !== 'UAH'
      ? `${sign}${fmtSpace(amountUah)} ₴ (${tx.amount} ${tx.currency})`
      : `${sign}${fmtSpace(amountUah)} ₴`

    const tagsStr = explicitTags.length > 0 ? explicitTags.join(', ') : '—'
    const planStr = matchedPlanTitle ? sanitizeShortLabel(matchedPlanTitle).slice(0, 40) : 'немає'

    recentTransactionLines.push(
      `${dateIso} | ${cleanTitle} | ${amountStr} | ${catName} | ${accLabel} | ${tagsStr} | План: ${planStr}`,
    )

    // Aggregate last 14 days expenses
    if (tx.type === 'expense' && txMs >= cutoff14Ms) {
      expenseCount14d += 1
      total14dUah += amountUah

      const hasGiftTag = normalizedTags.has('подарунки') || normalizedTags.has('подарунок')
      const isPlanned = Boolean(matchedPlanTitle) || hasGiftTag
      const isLarge = amountUah > LARGE_EXPENSE_THRESHOLD_UAH

      if (isPlanned) {
        plannedOnly14dUah += amountUah
        plannedAndLarge14dUah += amountUah
      }
      else if (isLarge) {
        largeUnplanned14dUah += amountUah
        plannedAndLarge14dUah += amountUah
      }
      else {
        everyday14dUah += amountUah
      }

      const prev = cat14dMap.get(catName) || {
        category: catName,
        totalUah: 0,
        count: 0,
        plannedCount: 0,
        everydayUah: 0,
      }
      prev.totalUah += amountUah
      prev.count += 1
      if (isPlanned) prev.plannedCount += 1
      if (!isPlanned && !isLarge) prev.everydayUah += amountUah
      cat14dMap.set(catName, prev)

      if (isCreditAccount(acc)) {
        creditCardExpenses14d.push({
          date: dateIso,
          merchant: cleanTitle,
          amountUah,
          account: sanitizeShortLabel(acc?.name || acc?.bank || 'Кредитка'),
        })
      }
    }
  }

  const last14DaysSummary = {
    periodDays: 14,
    totalExpensesUah: total14dUah,
    transactionsCount: expenseCount14d,
    everydayExpensesUah: everyday14dUah,
    plannedAndLargeExpensesUah: plannedAndLarge14dUah,
    plannedExpensesUah: plannedOnly14dUah,
    largeUnplannedExpensesUah: largeUnplanned14dUah,
    byCategory: Array.from(cat14dMap.values()).sort((a, b) => b.totalUah - a.totalUah),
    creditCardExpensesCount: creditCardExpenses14d.length,
    creditCardExpensesTotalUah: creditCardExpenses14d.reduce((s, x) => s + x.amountUah, 0),
    creditCardExpensesSample: creditCardExpenses14d.slice(0, 8),
  }

  const snapshotMeta = {
    ownCashUah: snap.currentOwnCash,
    protectedLifeAndHolidayUah: snap.monthlyLivingBudget,
    plannedRequiredUah: snap.plannedRequiredUah,
    mandatoryDebtPaymentsUah: snap.mandatoryRemainingThisMonthUah,
    realFreeCashUah: snap.freeCashUntilIncome,
    currentFreeCashUah: snap.freeCashUntilIncome,
    projectedFreeCashUah: snap.projectedFreeCashEndOfMonth,
    upcomingGuaranteedIncomeUah: snap.upcomingGuaranteedIncomeUah,
    upcomingExpectedIncomeUah: snap.upcomingExpectedIncomeUah,
  }

  const nextIncomeLabel = snap.nextIncome
    ? `${snap.nextIncome.title} (${formatDateShortUk(snap.nextIncome.expectedDate)}, +${fmtSpace(snap.nextIncome.amountUah)} ₴)`
    : 'кінця поточного місяця'
  const topDebitName = snap.ownCashAccounts[0]?.name || 'дебетової картки'

  const buildDeterministicReply = () => {
    if (snap.freeCashUntilIncome > 0) {
      return formatNumbersInText(
        `До ${nextIncomeLabel} залишилося ${snap.daysUntilIncome} дн. Після резерву на життя (${fmtSpace(snap.livingReserveUntilIncome)} ₴) та обов'язкових платежів до цієї дати (${fmtSpace(snap.obligationsUntilIncome)} ₴) у тебе є **${fmtSpace(snap.freeCashUntilIncome)} ₴** вільних власних коштів на «${topDebitName}».`,
      )
    }

    const afterPart = snap.nextIncome
      ? ` Після надходження «${snap.nextIncome.title}» ${formatDateShortUk(snap.nextIncome.expectedDate)} прогноз вільного залишку на кінець місяця — **${fmtSpace(snap.projectedFreeCashEndOfMonth)} ₴**.`
      : ''
    return formatNumbersInText(
      `До ${nextIncomeLabel} (${snap.daysUntilIncome} дн.) вільного залишку поверх базового життя (${fmtSpace(snap.livingReserveUntilIncome)} ₴) та обов'язкових платежів (${fmtSpace(snap.obligationsUntilIncome)} ₴) зараз немає (0 ₴).${afterPart}`,
    )
  }

  if (!getGeminiClient()) {
    return { reply: buildDeterministicReply(), snapshot: snapshotMeta, modelUsed: 'strict-math' }
  }

  const envelopeSummaryLines = snap.activeEnvelopes
    .filter(e => e.spentUah > 0 || Boolean(e.linkedTag))
    .map(e => `- «${e.title}»${e.linkedTag ? ` (тег: ${e.linkedTag})` : ''}: ліміт ${fmtSpace(e.limitUah)} ₴, витрачено ${fmtSpace(e.spentUah)} ₴, залишилось ${fmtSpace(e.remainingUah)} ₴${e.overspentUah > 0 ? ` (ПЕРЕВИТРАТА +${fmtSpace(e.overspentUah)} ₴)` : ''}${e.isPaid ? ' [закрито]' : ''}`)
    .join('\n')

  const recentTransactionsBlock = recentTransactionLines.length > 0
    ? recentTransactionLines.join('\n')
    : 'Транзакцій за останні 30 днів немає.'

  const chatSystemInstruction = `Ти — практичний друг-фінансист в українському додатку «Фінка». Говориш простою, живою, людською українською мовою на «ти», без канцеляриту й води.

ПОТОЧНИЙ ФІНАНСОВИЙ ЗРІЗ (${snap.currentMonthKey}):
- Власні гроші зараз (дебетові картки + готівка): ${fmtSpace(snap.currentOwnCash)} ₴
- Найближчий гарантований дохід: ${snap.nextIncome ? `${snap.nextIncome.title}, ${snap.nextIncome.expectedDate} (${formatDateShortUk(snap.nextIncome.expectedDate)}), +${fmtSpace(snap.nextIncome.amountUah)} ₴` : 'до кінця місяця більше не заплановано'}
- Днів до найближчого доходу: ${snap.daysUntilIncome} дн. (із ${snap.daysInCurrentMonth} дн. у місяці)
- Пропорційний резерв на життя до доходу (~${fmtSpace(snap.dailyLivingNorm)} ₴/день): ${fmtSpace(snap.livingReserveUntilIncome)} ₴
- Обов'язкові платежі до дати доходу: ${fmtSpace(snap.obligationsUntilIncome)} ₴
- Реально доступні кошти на картках до доходу (realAvailableCash = власні гроші − обов'язкові до доходу): ${fmtSpace(snap.realAvailableCash)} ₴
- Щоденний Safe-to-Spend (${snap.dailyCategories.join(', ') || 'щоденні категорії'}, без плану й разових): залишок ${fmtSpace(snap.actualSafeToSpendWeek)} ₴ із ${fmtSpace(snap.dailyWeeklyLimitUah)} ₴/тижд. (~${fmtSpace(snap.actualDailySafeToSpendWeek)} ₴/день; витрачено за тиждень ${fmtSpace(snap.weekDailySpentUah)} ₴, сьогодні ${fmtSpace(snap.todayDailySpentUah)} ₴${snap.safeToSpendWeek.constraintLabel ? `; ${snap.safeToSpendWeek.constraintLabel}` : ''})
- freeCashUntilIncome (вільні власні гроші поверх базового життя до найближчого доходу): ${fmtSpace(snap.freeCashUntilIncome)} ₴
- Прогноз вільних грошей на кінець місяця (після всіх гарантованих доходів +${fmtSpace(snap.upcomingGuaranteedIncomeUah)} ₴, бюджету на життя ${fmtSpace(snap.monthlyLivingBudget)} ₴/міс та всіх платежів ${fmtSpace(snap.mandatoryRemainingThisMonthUah)} ₴): ${fmtSpace(snap.projectedFreeCashEndOfMonth)} ₴
${envelopeSummaryLines ? `\nАКТИВНІ КОНВЕРТИ ПЛАНУ (у вільний залишок закладено лише невитрачений залишок):\n${envelopeSummaryLines}\n` : ''}
ЖОРСТКІ ПРАВИЛА ВІДПОВІДІ В ЧАТІ:
1. ВІДПОВІДАЙ СТРОГО НА ПОСТАВЛЕНЕ ПИТАННЯ:
   - Якщо користувач питає про аналіз минулих витрат («на чому можна було зекономити за останні 2 тижні», «куди пішли гроші», «скільки витратила на...» тощо) — аналізуй саме список recentTransactions (30 днів) та готову статистику last14DaysSummary. Називай конкретних мерчантів, дати, категорії та точні суми.
   - НЕ з'їжджай на розповідь про «скільки грошей залишилося до авансу чи зарплати», якщо користувач питав про аналіз минулих витрат.
   - Якщо користувач питає, скільки може витратити найближчими днями або чи потягне покупку зараз — тоді спирайся саме на freeCashUntilIncome (${fmtSpace(snap.freeCashUntilIncome)} ₴) та залишки конвертів (і не радь витрачати сьогодні гроші з майбутньої зарплати).
2. ЧІТКО ВІДДІЛЯЙ ПЛАНОВЕ ТА БАЗОВЕ ВІД СПОНТАННОГО:
   - НІКОЛИ не називай «зайвими» чи «точками економії» комуналку, оренду, корм/товари для собак чи тварин, аптеки/ліки, базові продукти або покупки з тегом #подарунки чи прив'язані до planned_expenses (де «План: <назва>», наприклад план «нг»).
   - Шукай реальні точки економії в непланових спонтанних витратах: категорії типу «Фігня всяка» (без прив'язки до плану), кав'ярні, доставки їжі, таксі, дрібні імпульсивні покупки.
3. ЗАБОРОНА НА ШАБЛОННІ ЛЕКЦІЇ ПРО КРЕДИТКИ:
   - НЕ вставляй нагадування про «кредитки поза пільговим періодом під 3.1–3.5%» у кожну відповідь.
   - Згадуй про відсотки чи умови кредиток ТІЛЬКИ тоді, коли:
     а) користувач прямо питає про борги, кредитні картки або чим краще оплатити покупку; АБО
     б) у last14DaysSummary.creditCardExpensesCount > 0 (у свіжих транзакціях реально є витрати з кредитної картки — тоді коротко згадай саме ці операції).
4. ФОРМАТ ВІДПОВІДІ:
   - Структуровано, по суті, з конкретними цифрами з транзакцій та 1–2 практичними висновками без води.
   - Усі суми форматуй із пробілами (4 520 ₴, 12 300 ₴). Без канцеляриту («оптимізуйте», «диверсифікуйте», «фінансова грамотність»).

${PROMPT_INJECTION_GUARD}

ЗВЕДЕНА СТАТИСТИКА ЗА ОСТАННІ 14 ДНІВ (last14DaysSummary) ТА ДАНІ РАХУНКІВ / ПЛАНІВ:
${wrapExternalData(JSON.stringify({
  last14DaysSummary,
  ownCashAccounts: snap.ownCashAccounts,
  obligationsUntilIncomeList: snap.obligationsUntilIncomeList,
  creditCardConditions: snap.creditCardConditions,
  plannedIncomes: snap.plannedIncomes,
  plannedByPriority: snap.plannedByPriority,
  activeEnvelopes: snap.activeEnvelopes,
  wishlistActive: snap.wishlistActive,
}), 6500)}

ІСТОРІЯ ТРАНЗАКЦІЙ ЗА ОСТАННІ 30 ДНІВ (recentTransactions, до 150 найновіших, формат: YYYY-MM-DD | Мерчант/Опис | Сума | Категорія | Рахунок | Теги | План):
${wrapExternalData(recentTransactionsBlock, 14000)}`

  const conversationContents = incoming.slice(-10).map(m => ({
    role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
    parts: [{
      text: m.role === 'assistant'
        ? String(m.content || '').slice(0, 1500)
        : wrapExternalData(String(m.content || ''), 1500),
    }],
  }))

  try {
    const res = await generateTextWithFallback({
      preferredModel: 'gemini-2.5-flash',
      systemInstruction: chatSystemInstruction,
      contents: conversationContents,
      temperature: 0.25,
    })

    return {
      reply: formatNumbersInText(res.text || buildDeterministicReply()),
      snapshot: snapshotMeta,
      modelUsed: res.modelUsed,
    }
  }
  catch {
    return {
      reply: buildDeterministicReply(),
      snapshot: snapshotMeta,
      modelUsed: 'strict-math',
    }
  }
})
