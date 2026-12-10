import { requireAuthUser } from '~/server/utils/auth'
import { calculateFinanceSnapshot } from '~/server/utils/financeCalculator'
import { FINANCE_COACH_SYSTEM_INSTRUCTION, generateTextWithFallback, getGeminiClient } from '~/server/utils/gemini'
import { enforceRateLimit } from '~/server/utils/rateLimit'
import { assertTextLength, wrapExternalData } from '~/server/utils/validation'
import { formatNumbersInText } from '~/utils/format'

function fmtSpace(val: number): string {
  return Math.round(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

function formatDateShortUk(iso: string): string {
  const months = ['січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.', 'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.']
  const [, m, d] = iso.slice(0, 10).split('-').map(Number)
  if (!m || !d) return iso
  return `${d} ${months[m - 1] || ''}`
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

  // Single unified server calculation ("Window Until Next Guaranteed Income")
  const snap = await calculateFinanceSnapshot(client, userId, { paidDeadlineKeys: paidKeys })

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

  const outOfGraceCards = snap.creditCardConditions.filter(c => c.interestOnEveryPurchase)
  const nextIncomeLabel = snap.nextIncome
    ? `${snap.nextIncome.title} (${formatDateShortUk(snap.nextIncome.expectedDate)}, +${fmtSpace(snap.nextIncome.amountUah)} ₴)`
    : 'кінця поточного місяця'
  const topDebitName = snap.ownCashAccounts[0]?.name || 'дебетової картки'

  const buildDeterministicReply = () => {
    const creditWarn = outOfGraceCards.length
      ? ` Тільки оплачуй із «${topDebitName}», а не з кредитки «${outOfGraceCards[0].label}» (${outOfGraceCards[0].monthlyRatePct}%/міс поза пільговим періодом).`
      : ''

    if (snap.freeCashUntilIncome > 0) {
      return formatNumbersInText(
        `До ${nextIncomeLabel} залишилося ${snap.daysUntilIncome} дн. Після резерву на життя (${fmtSpace(snap.livingReserveUntilIncome)} ₴) та обов'язкових платежів до цієї дати (${fmtSpace(snap.obligationsUntilIncome)} ₴) у тебе є **${fmtSpace(snap.freeCashUntilIncome)} ₴** вільних власних коштів — цю суму можеш спокійно витратити з «${topDebitName}».${creditWarn}`,
      )
    }

    const afterPart = snap.nextIncome
      ? ` Після надходження «${snap.nextIncome.title}» ${formatDateShortUk(snap.nextIncome.expectedDate)} прогноз вільного залишку на кінець місяця — **${fmtSpace(snap.projectedFreeCashEndOfMonth)} ₴**.`
      : ''
    return formatNumbersInText(
      `До ${nextIncomeLabel} (${snap.daysUntilIncome} дн.) вільного залишку поверх базового життя (${fmtSpace(snap.livingReserveUntilIncome)} ₴) та обов'язкових платежів (${fmtSpace(snap.obligationsUntilIncome)} ₴) зараз немає (0 ₴).${afterPart}${creditWarn}`,
    )
  }

  if (!getGeminiClient()) {
    return { reply: buildDeterministicReply(), snapshot: snapshotMeta, modelUsed: 'strict-math' }
  }

  const envelopeSummaryLines = snap.activeEnvelopes
    .filter(e => e.spentUah > 0 || Boolean(e.linkedTag))
    .map(e => `- «${e.title}»${e.linkedTag ? ` (тег: ${e.linkedTag})` : ''}: ліміт ${fmtSpace(e.limitUah)} ₴, уже витрачено ${fmtSpace(e.spentUah)} ₴, залишилось у конверті ${fmtSpace(e.remainingUah)} ₴${e.overspentUah > 0 ? ` (ПЕРЕВИТРАТА +${fmtSpace(e.overspentUah)} ₴)` : ''}${e.isPaid ? ' [конверт закрито]' : ''}`)
    .join('\n')

  const chatSystemInstruction = `${FINANCE_COACH_SYSTEM_INSTRUCTION}

РЕЖИМ ІНТЕРАКТИВНОГО ЧАТУ — МЕТОД «ВІКНО ДО НАЙБЛИЖЧОГО ДОХОДУ»:
Ти відповідаєш на запитання користувача в реальному часі на основі ТОЧНИХ розрахунків бекенду (єдина математика з усіма сторінками додатка).

ВІКНО ДО НАЙБЛИЖЧОГО ГАРАНТОВАНОГО ДОХОДУ (${snap.currentMonthKey}):
- currentOwnCash (власні гроші на дебетових картках і готівці зараз): ${fmtSpace(snap.currentOwnCash)} ₴
- nextIncome (найближчий гарантований дохід): ${snap.nextIncome ? `${snap.nextIncome.title}, дата ${snap.nextIncome.expectedDate} (${formatDateShortUk(snap.nextIncome.expectedDate)}), сума +${fmtSpace(snap.nextIncome.amountUah)} ₴` : 'до кінця місяця більше не заплановано (вікно до кінця місяця)'}
- daysUntilIncome (днів залишилось у вікні): ${snap.daysUntilIncome} дн. (із ${snap.daysInCurrentMonth} дн. у місяці)
- livingReserveUntilIncome (пропорційний резерв на базове життя/їжу/транспорт саме на ці ${snap.daysUntilIncome} дн., норма ~${fmtSpace(snap.dailyLivingNorm)} ₴/день): ${fmtSpace(snap.livingReserveUntilIncome)} ₴
- obligationsUntilIncome (обов'язкові платежі, дедлайн яких настає ДО дати доходу): ${fmtSpace(snap.obligationsUntilIncome)} ₴
- freeCashUntilIncome (ЧИСТІ ВІЛЬНІ ВЛАСНІ ГРОШІ до найближчого доходу поверх резерву на життя): ${fmtSpace(snap.freeCashUntilIncome)} ₴

ПРОГНОЗ НА КІНЕЦЬ МІСЯЦЯ:
- Повний місячний бюджет на життя та свята: ${fmtSpace(snap.monthlyLivingBudget)} ₴/міс
- Усі неотримані гарантовані доходи місяця: +${fmtSpace(snap.upcomingGuaranteedIncomeUah)} ₴ (додатковий негарантований бонус: +${fmtSpace(snap.upcomingExpectedIncomeUah)} ₴)
- Усі неоплачені обов'язкові платежі місяця: ${fmtSpace(snap.mandatoryRemainingThisMonthUah)} ₴
- projectedFreeCashEndOfMonth (прогноз вільних грошей на кінець місяця після зарплат і всіх платежів): ${fmtSpace(snap.projectedFreeCashEndOfMonth)} ₴
${envelopeSummaryLines ? `\nАКТИВНІ КОНВЕРТИ ПЛАНУ (у вільний залишок закладено лише НЕВИТРАЧЕНИЙ залишок конверта, без подвійного списання):\n${envelopeSummaryLines}\n` : ''}
ЖОРСТКІ ПРАВИЛА ВІДПОВІДІ В ЧАТІ:
1. Коли користувач питає, скільки може витратити на зустріч із друзями, подарунок, кафе чи покупку найближчими днями — СПИРАЙСЯ САМЕ НА freeCashUntilIncome (${fmtSpace(snap.freeCashUntilIncome)} ₴), а НЕ на залишок після витрат усього місяця!
2. Пояснюй відповідь прозоро у 2–4 коротких реченнях за логікою:
   «До [Назва доходу, Дата] залишилося N днів. Після резерву на життя (X ₴) та обов'язкових платежів до цієї дати (Y ₴) у тебе є **Z ₴** вільних власних коштів — цю суму можеш спокійно витратити з дебетової картки».
3. Якщо freeCashUntilIncome <= 0 — чесно попередь, що до найближчого доходу вільного залишку поверх базового життя немає, і вкажи точну дату найближчого доходу та прогноз вільного залишку після нього (projectedFreeCashEndOfMonth = ${fmtSpace(snap.projectedFreeCashEndOfMonth)} ₴).
4. Обов'язково зберігай правило: ЗАБОРОНЕНО оплачувати покупки з кредитних карток поза пільговим періодом (interestOnEveryPurchase: true) — радь розраховуватись із конкретної дебетової картки з ownCashAccounts.
5. Усі числа форматуй із пробілами (44 188 ₴, 5 523 ₴). Жива українська без канцеляриту.

СИРІ ДАНІ КАРТОК, ПЛАТЕЖІВ У ВІКНІ, ПЛАНІВ І ВІШ-ЛІСТА:
${wrapExternalData(JSON.stringify({
  ownCashAccounts: snap.ownCashAccounts,
  obligationsUntilIncomeList: snap.obligationsUntilIncomeList,
  creditCardConditions: snap.creditCardConditions,
  plannedIncomes: snap.plannedIncomes,
  plannedByPriority: snap.plannedByPriority,
  activeEnvelopes: snap.activeEnvelopes,
  wishlistActive: snap.wishlistActive,
}), 6500)}`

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
