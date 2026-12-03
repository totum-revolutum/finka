import { requireAuthUser } from '~/server/utils/auth'
import { computeTxHashServer } from '~/server/utils/hash'

interface DemoTxSeed {
  daysAgo: number
  hour: number
  type: 'expense' | 'income' | 'transfer'
  amount: number
  merchant: string
  description: string
  categoryName: string
  accountSlot: 'mono' | 'privat' | 'cash'
}

const DEMO_TRANSACTIONS: DemoTxSeed[] = [
  // --- Week 3 ago (days 15..20 ago) ---
  { daysAgo: 20, hour: 10, type: 'income', amount: 34500, merchant: 'ТОВ «ТехноСофт Україна»', description: 'Зарахування авансу / Зарплата', categoryName: 'Зарплата', accountSlot: 'mono' },
  { daysAgo: 19, hour: 18, type: 'expense', amount: 1420, merchant: 'Сільпо', description: 'Покупка Сільпо (супермаркет)', categoryName: 'Продукти', accountSlot: 'mono' },
  { daysAgo: 19, hour: 9, type: 'expense', amount: 115, merchant: 'Aroma Kava', description: 'Капучино та круасан', categoryName: 'Кафе та ресторани', accountSlot: 'cash' },
  { daysAgo: 18, hour: 13, type: 'expense', amount: 2100, merchant: 'WOG', description: 'Заправка А-95 Mustang', categoryName: 'Транспорт', accountSlot: 'mono' },
  { daysAgo: 17, hour: 11, type: 'expense', amount: 1890, merchant: 'YASNO / Київводоканал', description: 'Оплата комунальних послуг', categoryName: 'Комунальні та зв\'язок', accountSlot: 'privat' },
  { daysAgo: 17, hour: 19, type: 'expense', amount: 640, merchant: 'АТБ-Маркет', description: 'Продукти на тиждень', categoryName: 'Продукти', accountSlot: 'mono' },
  { daysAgo: 16, hour: 15, type: 'expense', amount: 280, merchant: 'Київстар', description: 'Поповнення мобільного тарифу', categoryName: 'Комунальні та зв\'язок', accountSlot: 'mono' },
  { daysAgo: 15, hour: 20, type: 'expense', amount: 890, merchant: 'Пузата Хата / Вечеря', description: 'Вечеря з друзями', categoryName: 'Кафе та ресторани', accountSlot: 'mono' },
  { daysAgo: 15, hour: 12, type: 'expense', amount: 195, merchant: 'Нова Пошта', description: 'Доставка посилки №20450', categoryName: 'Доставка та пошта', accountSlot: 'mono' },

  // --- Previous Week (days 8..14 ago) ---
  { daysAgo: 13, hour: 18, type: 'expense', amount: 1680, merchant: 'Сільпо', description: 'Тижнева закупка продуктів', categoryName: 'Продукти', accountSlot: 'mono' },
  { daysAgo: 13, hour: 14, type: 'expense', amount: 340, merchant: 'Bolt', description: 'Поїздка таксі центр — дім', categoryName: 'Транспорт', accountSlot: 'mono' },
  { daysAgo: 12, hour: 10, type: 'expense', amount: 399, merchant: 'Netflix', description: 'Щомісячна підписка Netflix Standard', categoryName: 'Підписки та сервіси', accountSlot: 'mono' },
  { daysAgo: 12, hour: 16, type: 'expense', amount: 745, merchant: 'Аптека Доброго Дня', description: 'Вітаміни та ліки', categoryName: 'Здоров\'я та аптеки', accountSlot: 'privat' },
  { daysAgo: 11, hour: 13, type: 'expense', amount: 185, merchant: 'Idealists Coffee', description: 'Флет вайт та десерт', categoryName: 'Кафе та ресторани', accountSlot: 'cash' },
  { daysAgo: 11, hour: 19, type: 'transfer', amount: 5000, merchant: 'Переказ на свою картку', description: 'Внутрішній переказ Monobank -> ПриватБанк', categoryName: 'Внутрішній переказ', accountSlot: 'mono' },
  { daysAgo: 10, hour: 17, type: 'expense', amount: 980, merchant: 'Novus', description: 'Овочі, фрукти, молочка', categoryName: 'Продукти', accountSlot: 'privat' },
  { daysAgo: 10, hour: 21, type: 'expense', amount: 520, merchant: 'Glovo', description: 'Доставка вечері пізно ввечері', categoryName: 'Кафе та ресторани', accountSlot: 'mono' },
  { daysAgo: 9, hour: 15, type: 'income', amount: 8500, merchant: 'Фріланс-проєкт (UI аудит)', description: 'Оплата за консультацію', categoryName: 'Фріланс та підробіток', accountSlot: 'mono' },
  { daysAgo: 9, hour: 18, type: 'expense', amount: 460, merchant: 'Multiplex', description: 'Квитки в кіно та попкорн', categoryName: 'Розваги та дозвілля', accountSlot: 'mono' },
  { daysAgo: 8, hour: 12, type: 'expense', amount: 1850, merchant: 'OKKO', description: 'Пальне Pulls 95', categoryName: 'Транспорт', accountSlot: 'mono' },

  // --- Current Week (days 0..6 ago) — includes noticeable impulse spending for great AI Weekly Digest ---
  { daysAgo: 6, hour: 11, type: 'income', amount: 34500, merchant: 'ТОВ «ТехноСофт Україна»', description: 'Основна виплата зарплати', categoryName: 'Зарплата', accountSlot: 'mono' },
  { daysAgo: 6, hour: 17, type: 'expense', amount: 1940, merchant: 'Сільпо', description: 'Продукти та побутова хімія', categoryName: 'Продукти', accountSlot: 'mono' },
  { daysAgo: 5, hour: 10, type: 'expense', amount: 199, merchant: 'Spotify', description: 'Підписка Spotify Duo', categoryName: 'Підписки та сервіси', accountSlot: 'mono' },
  { daysAgo: 5, hour: 14, type: 'expense', amount: 420, merchant: 'Bolt', description: 'Таксі в дощову погоду', categoryName: 'Транспорт', accountSlot: 'mono' },
  { daysAgo: 4, hour: 22, type: 'expense', amount: 3890, merchant: 'Rozetka', description: 'Спонтанна покупка бездротових навушників', categoryName: 'Покупки та одяг', accountSlot: 'mono' },
  { daysAgo: 4, hour: 20, type: 'expense', amount: 780, merchant: 'Glovo', description: 'Замовлення суші на вечір', categoryName: 'Кафе та ресторани', accountSlot: 'mono' },
  { daysAgo: 3, hour: 9, type: 'expense', amount: 165, merchant: 'One Love Coffee', description: 'Кава з собою та сендвіч', categoryName: 'Кафе та ресторани', accountSlot: 'cash' },
  { daysAgo: 3, hour: 18, type: 'expense', amount: 1150, merchant: 'АТБ-Маркет', description: 'Продукти додому', categoryName: 'Продукти', accountSlot: 'privat' },
  { daysAgo: 2, hour: 19, type: 'expense', amount: 1450, merchant: 'Milk Bar / Ресторан', description: 'Вечеря у закладі', categoryName: 'Кафе та ресторани', accountSlot: 'mono' },
  { daysAgo: 2, hour: 15, type: 'expense', amount: 260, merchant: 'Нова Пошта', description: 'Доставка замовлення Rozetka', categoryName: 'Доставка та пошта', accountSlot: 'mono' },
  { daysAgo: 1, hour: 13, type: 'expense', amount: 690, merchant: 'Glovo', description: 'Бургери та доставка на обід', categoryName: 'Кафе та ресторани', accountSlot: 'mono' },
  { daysAgo: 1, hour: 16, type: 'expense', amount: 2200, merchant: 'WOG', description: 'Повний бак пального', categoryName: 'Транспорт', accountSlot: 'mono' },
  { daysAgo: 1, hour: 11, type: 'income', amount: 412, merchant: 'Monobank Кешбек', description: 'Виплата кешбеку за місяць', categoryName: 'Кешбек та відсотки', accountSlot: 'mono' },
  { daysAgo: 0, hour: 10, type: 'expense', amount: 140, merchant: 'Кав\'ярня біля дому', description: 'Ранковий лате (готівка)', categoryName: 'Кафе та ресторани', accountSlot: 'cash' },
  { daysAgo: 0, hour: 14, type: 'expense', amount: 860, merchant: 'Сільпо', description: 'Фрукти, сир, кава в зернах', categoryName: 'Продукти', accountSlot: 'mono' },
]

export default defineEventHandler(async (event) => {
  const { userId, client } = await requireAuthUser(event)

  // Ensure default categories & settings exist
  await client.rpc('bootstrap_user_profile')

  const [catRes, accRes] = await Promise.all([
    client.from('categories').select('id, name, type').eq('user_id', userId),
    client.from('accounts').select('*').eq('user_id', userId),
  ])

  const categories = catRes.data || []
  let accounts = accRes.data || []
  let accountsCreated = 0

  // Ensure 3 recognizable accounts for demo (Monobank, PrivatBank, Cash)
  const ensureAccount = async (matchBank: string, name: string, type: string, color: string, initialBalance: number) => {
    const found = accounts.find((a: any) => a.bank === matchBank && a.currency === 'UAH')
    if (found) {
      if (Number(found.balance) === 0) {
        await client.from('accounts').update({ balance: initialBalance }).eq('id', found.id)
      }
      return found.id as string
    }
    const { data } = await client
      .from('accounts')
      .insert({
        user_id: userId,
        name,
        type,
        bank: matchBank,
        currency: 'UAH',
        balance: initialBalance,
        color,
        is_demo: true,
      })
      .select('*')
      .single()
    if (data) {
      accounts.push(data)
      accountsCreated++
      return data.id as string
    }
    return accounts[0]?.id || null
  }

  const monoId = await ensureAccount('monobank', 'Monobank Чорна', 'card', '#18181b', 38450)
  const privatId = await ensureAccount('privatbank', 'ПриватБанк Універсальна', 'card', '#16a34a', 14200)
  const cashId = await ensureAccount('cash', 'Готівка', 'cash', '#10b981', 4850)

  const slotToAccountId = { mono: monoId, privat: privatId, cash: cashId }

  const findCatId = (name: string, type: string) => {
    const exact = categories.find((c: any) => c.name.toLowerCase() === name.toLowerCase())
    if (exact) return exact.id
    const byType = categories.find((c: any) => c.type === type)
    return byType?.id || null
  }

  // Deterministic anchor date (start of today in UTC) so clicking seed twice yields 100% deduplication!
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)

  const preparedRows = DEMO_TRANSACTIONS.map((item) => {
    const d = new Date(today)
    d.setUTCDate(today.getUTCDate() - item.daysAgo)
    d.setUTCHours(item.hour, 15, 0, 0)
    const isoDate = d.toISOString()

    const txHash = computeTxHashServer({
      date: isoDate,
      amount: item.amount,
      currency: 'UAH',
      description: item.description,
    })

    return {
      user_id: userId,
      account_id: slotToAccountId[item.accountSlot],
      category_id: findCatId(item.categoryName, item.type),
      type: item.type,
      amount: item.amount,
      currency: 'UAH',
      amount_uah: item.amount,
      exchange_rate: 1,
      merchant: item.merchant,
      description: item.description,
      occurred_at: isoDate,
      tx_hash: txHash,
      source: 'demo',
      is_demo: true,
    }
  })

  // Check existing hashes for exact deduplication count
  const allHashes = preparedRows.map(r => r.tx_hash)
  const { data: existingTx } = await client
    .from('transactions')
    .select('tx_hash')
    .eq('user_id', userId)
    .in('tx_hash', allHashes)

  const existingSet = new Set((existingTx || []).map((t: any) => t.tx_hash))
  const toInsert = preparedRows.filter(r => !existingSet.has(r.tx_hash))
  const skippedDuplicates = preparedRows.length - toInsert.length

  if (toInsert.length > 0) {
    const { error: insErr } = await client
      .from('transactions')
      .insert(toInsert)
    if (insErr) {
      throw createError({ statusCode: 500, statusMessage: insErr.message })
    }
  }

  // Seed default category_rules (idempotent)
  const demoRules = [
    { pattern: 'Сільпо', categoryName: 'Продукти' },
    { pattern: 'АТБ', categoryName: 'Продукти' },
    { pattern: 'Novus', categoryName: 'Продукти' },
    { pattern: 'WOG', categoryName: 'Транспорт' },
    { pattern: 'OKKO', categoryName: 'Транспорт' },
    { pattern: 'Bolt', categoryName: 'Транспорт' },
    { pattern: 'Glovo', categoryName: 'Кафе та ресторани' },
    { pattern: 'Netflix', categoryName: 'Підписки та сервіси' },
    { pattern: 'Spotify', categoryName: 'Підписки та сервіси' },
    { pattern: 'Нова Пошта', categoryName: 'Доставка та пошта' },
  ]

  const { data: existingRules } = await client
    .from('category_rules')
    .select('pattern')
    .eq('user_id', userId)

  const existingRuleSet = new Set((existingRules || []).map((r: any) => String(r.pattern).toLowerCase()))
  let rulesCreated = 0

  const newRulesPayload = demoRules
    .filter(r => !existingRuleSet.has(r.pattern.toLowerCase()))
    .map(r => ({
      user_id: userId,
      pattern: r.pattern,
      match_type: 'contains',
      category_id: findCatId(r.categoryName, 'expense'),
      source: 'demo',
      priority: 15,
    }))
    .filter(r => Boolean(r.category_id))

  if (newRulesPayload.length > 0) {
    await client.from('category_rules').insert(newRulesPayload)
    rulesCreated = newRulesPayload.length
  }

  // Seed sample portfolio assets if user has no demo assets yet
  const { data: existingAssets } = await client
    .from('assets')
    .select('id, name')
    .eq('user_id', userId)

  const existingAssetNames = new Set((existingAssets || []).map((a: any) => String(a.name).toLowerCase()))
  const demoAssets = [
    {
      user_id: userId,
      name: 'Валютна подушка (USD)',
      ticker: 'USD',
      asset_type: 'currency',
      quantity: 1450,
      avg_buy_price: 1,
      current_price: 1,
      currency: 'USD',
      yield_pct: null,
      maturity_date: null,
      notes: 'Готівковий та картковий долар',
      is_demo: true,
    },
    {
      user_id: userId,
      name: 'Євро на подорожі (EUR)',
      ticker: 'EUR',
      asset_type: 'currency',
      quantity: 420,
      avg_buy_price: 1,
      current_price: 1,
      currency: 'EUR',
      yield_pct: null,
      maturity_date: null,
      notes: 'Монобанк EUR картка',
      is_demo: true,
    },
    {
      user_id: userId,
      name: 'Військові ОВДП «Сімферополь»',
      ticker: 'UA4000229116',
      asset_type: 'ovdp',
      quantity: 45,
      avg_buy_price: 1000,
      current_price: 1042,
      currency: 'UAH',
      yield_pct: 16.5,
      maturity_date: '2027-06-16',
      notes: 'Куплено через Дію, без оподаткування',
      is_demo: true,
    },
    {
      user_id: userId,
      name: 'Vanguard S&P 500 ETF',
      ticker: 'VOO',
      asset_type: 'etf',
      quantity: 2.5,
      avg_buy_price: 495,
      current_price: 548,
      currency: 'USD',
      yield_pct: 1.3,
      maturity_date: null,
      notes: 'Довгостроковий індексний портфель',
      is_demo: true,
    },
    {
      user_id: userId,
      name: 'Bitcoin (BTC)',
      ticker: 'BTC',
      asset_type: 'crypto',
      quantity: 0.012,
      avg_buy_price: 68000,
      current_price: 92500,
      currency: 'USD',
      yield_pct: null,
      maturity_date: null,
      notes: 'Високоризикова частка портфеля',
      is_demo: true,
    },
  ].filter(a => !existingAssetNames.has(a.name.toLowerCase()))

  let assetsCreated = 0
  if (demoAssets.length > 0) {
    await client.from('assets').insert(demoAssets)
    assetsCreated = demoAssets.length
  }

  return {
    addedTransactions: toInsert.length,
    skippedDuplicates,
    accountsCreated,
    assetsCreated,
    rulesCreated,
    message: `Демо-дані за 3 тижні: додано ${toInsert.length} нових транзакцій, пропущено ${skippedDuplicates} дублікатів.`,
  }
})
