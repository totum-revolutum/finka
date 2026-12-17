import type {
  Account,
  Asset,
  Category,
  CategoryRule,
  Installment,
  PlannedExpense,
  PlannedIncome,
  RecurringBill,
  Transaction,
  UserSettings,
  WeeklyReport,
  WishlistItem,
} from '~/types/finance'
import { getWeekRange } from '~/utils/format'

export function buildLocalPreviewData(): {
  settings: UserSettings
  accounts: Account[]
  categories: Category[]
  categoryRules: CategoryRule[]
  transactions: Transaction[]
  assets: Asset[]
  installments: Installment[]
  recurringBills: RecurringBill[]
  plannedExpenses: PlannedExpense[]
  plannedIncomes: PlannedIncome[]
  wishlistItems: WishlistItem[]
  weeklyReports: WeeklyReport[]
} {
  const uid = 'local-preview-user'

  const settings: UserSettings = {
    user_id: uid,
    base_currency: 'UAH',
    monthly_budget_uah: 22000,
    weekly_budget_uah: 5080,
    savings_reserve_uah: 10000,
    expected_monthly_income_uah: 55000,
    holiday_reserve_uah: 0,
    debt_payoff_strategy: 'balanced',
    extra_debt_payment_uah: 0,
    daily_categories: null,
    daily_weekly_limit: 5000,
    exclude_planned_from_daily: true,
    theme: 'dark',
  }

  const accounts: Account[] = [
    { id: 'acc-mono', user_id: uid, name: 'Monobank Чорна', type: 'card', bank: 'monobank', currency: 'UAH', balance: 38450, credit_limit: 50000, credit_used: 0, monthly_interest_rate: 3.1, interest_day: 1, in_grace_period: true, grace_amount_needed: 0, grace_due_day: 31, credit_transfer_fee_pct: 4, color: '#18181b', is_default: true, is_archived: false, is_demo: true },
    { id: 'acc-privat', user_id: uid, name: 'ПриватБанк Універсальна', type: 'card', bank: 'privatbank', currency: 'UAH', balance: 0, credit_limit: 40000, credit_used: 12500, monthly_interest_rate: 3.5, interest_day: 25, in_grace_period: false, grace_amount_needed: 0, grace_due_day: 25, credit_transfer_fee_pct: 4, color: '#16a34a', is_default: false, is_archived: false, is_demo: true },
    { id: 'acc-cash', user_id: uid, name: 'Готівка', type: 'cash', bank: 'cash', currency: 'UAH', balance: 4850, credit_limit: 0, credit_used: 0, monthly_interest_rate: 0, interest_day: null, in_grace_period: false, grace_amount_needed: 0, grace_due_day: null, credit_transfer_fee_pct: 0, color: '#10b981', is_default: false, is_archived: false, is_demo: true },
  ]

  const categories: Category[] = [
    { id: 'cat-food', user_id: uid, name: 'Продукти', type: 'expense', icon: 'shopping-cart', color: '#22c55e', monthly_budget: 9000, is_system: true },
    { id: 'cat-cafe', user_id: uid, name: 'Кафе та ресторани', type: 'expense', icon: 'coffee', color: '#f97316', monthly_budget: 4000, is_system: true },
    { id: 'cat-transport', user_id: uid, name: 'Транспорт', type: 'expense', icon: 'car', color: '#3b82f6', monthly_budget: 5000, is_system: true },
    { id: 'cat-bills', user_id: uid, name: 'Комунальні та зв\'язок', type: 'expense', icon: 'home', color: '#06b6d4', monthly_budget: 3500, is_system: true },
    { id: 'cat-health', user_id: uid, name: 'Здоров\'я та аптеки', type: 'expense', icon: 'heart-pulse', color: '#ef4444', monthly_budget: 2000, is_system: true },
    { id: 'cat-shop', user_id: uid, name: 'Покупки та одяг', type: 'expense', icon: 'shopping-bag', color: '#a855f7', monthly_budget: 4500, is_system: true },
    { id: 'cat-fun', user_id: uid, name: 'Розваги та дозвілля', type: 'expense', icon: 'gamepad-2', color: '#ec4899', monthly_budget: 2000, is_system: true },
    { id: 'cat-subs', user_id: uid, name: 'Підписки та сервіси', type: 'expense', icon: 'repeat', color: '#8b5cf6', monthly_budget: 1000, is_system: true },
    { id: 'cat-post', user_id: uid, name: 'Доставка та пошта', type: 'expense', icon: 'package', color: '#eab308', monthly_budget: 1000, is_system: true },
    { id: 'cat-salary', user_id: uid, name: 'Зарплата', type: 'income', icon: 'briefcase', color: '#10b981', monthly_budget: null, is_system: true },
    { id: 'cat-freelance', user_id: uid, name: 'Фріланс та підробіток', type: 'income', icon: 'laptop', color: '#14b8a6', monthly_budget: null, is_system: true },
    { id: 'cat-cashback', user_id: uid, name: 'Кешбек та відсотки', type: 'income', icon: 'percent', color: '#0ea5e9', monthly_budget: null, is_system: true },
    { id: 'cat-transfer', user_id: uid, name: 'Внутрішній переказ', type: 'transfer', icon: 'arrow-left-right', color: '#6366f1', monthly_budget: null, is_system: true },
  ]

  const categoryRules: CategoryRule[] = [
    { id: 'r-1', user_id: uid, pattern: 'Сільпо', match_type: 'contains', category_id: 'cat-food', source: 'demo', priority: 15 },
    { id: 'r-2', user_id: uid, pattern: 'АТБ', match_type: 'contains', category_id: 'cat-food', source: 'demo', priority: 15 },
    { id: 'r-3', user_id: uid, pattern: 'WOG', match_type: 'contains', category_id: 'cat-transport', source: 'demo', priority: 15 },
    { id: 'r-4', user_id: uid, pattern: 'Bolt', match_type: 'contains', category_id: 'cat-transport', source: 'demo', priority: 15 },
    { id: 'r-5', user_id: uid, pattern: 'Glovo', match_type: 'contains', category_id: 'cat-cafe', source: 'demo', priority: 15 },
  ]

  const now = new Date()
  const makeDate = (daysAgo: number, hour: number) => {
    const d = new Date(now)
    d.setDate(now.getDate() - daysAgo)
    d.setHours(hour, 20, 0, 0)
    return d.toISOString()
  }

  const rawTx: Array<[number, number, Transaction['type'], number, string, string, string, string]> = [
    [0, 14, 'expense', 860, 'Сільпо', 'Фрукти, сир, кава в зернах', 'cat-food', 'acc-mono'],
    [0, 10, 'expense', 140, 'Кав\'ярня біля дому', 'Ранковий лате (готівка)', 'cat-cafe', 'acc-cash'],
    [1, 16, 'expense', 2200, 'WOG', 'Повний бак пального', 'cat-transport', 'acc-mono'],
    [1, 13, 'expense', 690, 'Glovo', 'Бургери та доставка на обід', 'cat-cafe', 'acc-mono'],
    [1, 11, 'income', 412, 'Monobank Кешбек', 'Виплата кешбеку за місяць', 'cat-cashback', 'acc-mono'],
    [2, 19, 'expense', 1450, 'Milk Bar', 'Вечеря у закладі', 'cat-cafe', 'acc-mono'],
    [2, 15, 'expense', 260, 'Нова Пошта', 'Доставка замовлення Rozetka', 'cat-post', 'acc-mono'],
    [3, 18, 'expense', 1150, 'АТБ-Маркет', 'Продукти додому', 'cat-food', 'acc-privat'],
    [3, 9, 'expense', 165, 'One Love Coffee', 'Кава з собою та сендвіч', 'cat-cafe', 'acc-cash'],
    [4, 22, 'expense', 3890, 'Rozetka', 'Спонтанна покупка бездротових навушників', 'cat-shop', 'acc-mono'],
    [4, 20, 'expense', 780, 'Glovo', 'Замовлення суші на вечір', 'cat-cafe', 'acc-mono'],
    [5, 14, 'expense', 420, 'Bolt', 'Таксі в дощову погоду', 'cat-transport', 'acc-mono'],
    [5, 10, 'expense', 199, 'Spotify', 'Підписка Spotify Duo', 'cat-subs', 'acc-mono'],
    [6, 17, 'expense', 1940, 'Сільпо', 'Продукти та побутова хімія', 'cat-food', 'acc-mono'],
    [6, 11, 'income', 34500, 'ТОВ «ТехноСофт Україна»', 'Основна виплата зарплати', 'cat-salary', 'acc-mono'],
    [8, 12, 'expense', 1850, 'OKKO', 'Пальне Pulls 95', 'cat-transport', 'acc-mono'],
    [9, 18, 'expense', 460, 'Multiplex', 'Квитки в кіно та попкорн', 'cat-fun', 'acc-mono'],
    [9, 15, 'income', 8500, 'Фріланс-проєкт (UI аудит)', 'Оплата за консультацію', 'cat-freelance', 'acc-mono'],
    [10, 21, 'expense', 520, 'Glovo', 'Доставка вечері пізно ввечері', 'cat-cafe', 'acc-mono'],
    [10, 17, 'expense', 980, 'Novus', 'Овочі, фрукти, молочка', 'cat-food', 'acc-privat'],
    [11, 19, 'transfer', 5000, 'Переказ на свою картку', 'Внутрішній переказ Monobank -> ПриватБанк', 'cat-transfer', 'acc-mono'],
    [12, 16, 'expense', 745, 'Аптека Доброго Дня', 'Вітаміни та ліки', 'cat-health', 'acc-privat'],
    [12, 10, 'expense', 399, 'Netflix', 'Щомісячна підписка Netflix Standard', 'cat-subs', 'acc-mono'],
    [13, 18, 'expense', 1680, 'Сільпо', 'Тижнева закупка продуктів', 'cat-food', 'acc-mono'],
    [17, 11, 'expense', 1890, 'YASNO / Київводоканал', 'Оплата комунальних послуг', 'cat-bills', 'acc-privat'],
    [19, 18, 'expense', 1420, 'Сільпо', 'Покупка Сільпо (супермаркет)', 'cat-food', 'acc-mono'],
    [20, 10, 'income', 34500, 'ТОВ «ТехноСофт Україна»', 'Зарахування авансу / Зарплата', 'cat-salary', 'acc-mono'],
  ]

  const transactions: Transaction[] = rawTx.map((row, i) => ({
    id: `tx-preview-${i}`,
    user_id: uid,
    account_id: row[7],
    category_id: row[6],
    type: row[2],
    amount: row[3],
    currency: 'UAH',
    amount_uah: row[3],
    exchange_rate: 1,
    merchant: row[4],
    description: row[5],
    occurred_at: makeDate(row[0], row[1]),
    tx_hash: `preview-hash-${i}`,
    transfer_pair_id: null,
    source: 'demo',
    is_demo: true,
  }))

  const assets: Asset[] = [
    { id: 'ast-1', user_id: uid, name: 'Валютна подушка (USD)', ticker: 'USD', asset_type: 'currency', quantity: 1450, avg_buy_price: 1, current_price: 1, currency: 'USD', yield_pct: null, maturity_date: null, notes: 'Готівковий та картковий долар', is_demo: true },
    { id: 'ast-2', user_id: uid, name: 'Євро на подорожі (EUR)', ticker: 'EUR', asset_type: 'currency', quantity: 420, avg_buy_price: 1, current_price: 1, currency: 'EUR', yield_pct: null, maturity_date: null, notes: 'Monobank EUR картка', is_demo: true },
    { id: 'ast-3', user_id: uid, name: 'Військові ОВДП «Сімферополь»', ticker: 'UA4000229116', asset_type: 'ovdp', quantity: 45, avg_buy_price: 1000, current_price: 1042, currency: 'UAH', yield_pct: 16.5, maturity_date: '2027-06-16', notes: 'Куплено через Дію, без податку', is_demo: true },
    { id: 'ast-4', user_id: uid, name: 'Vanguard S&P 500 ETF', ticker: 'VOO', asset_type: 'etf', quantity: 2.5, avg_buy_price: 495, current_price: 548, currency: 'USD', yield_pct: 1.3, maturity_date: null, notes: 'Довгостроковий портфель', is_demo: true },
    { id: 'ast-5', user_id: uid, name: 'Bitcoin (BTC)', ticker: 'BTC', asset_type: 'crypto', quantity: 0.012, avg_buy_price: 68000, current_price: 92500, currency: 'USD', yield_pct: null, maturity_date: null, notes: 'Високоризикова частка', is_demo: true },
  ]

  const thisWeek = getWeekRange(now)
  const weeklyReports: WeeklyReport[] = [
    {
      id: 'rep-preview-1',
      user_id: uid,
      week_start: thisWeek.start,
      week_end: thisWeek.end,
      total_expense_uah: 14144,
      total_income_uah: 34912,
      prev_week_expense_uah: 9254,
      delta_uah: 4890,
      delta_pct: 52.8,
      top_categories: [
        { category_id: 'cat-food', name: 'Продукти', color: '#22c55e', amount_uah: 3950, share_pct: 27.9, count: 3 },
        { category_id: 'cat-shop', name: 'Покупки та одяг', color: '#a855f7', amount_uah: 3890, share_pct: 27.5, count: 1 },
        { category_id: 'cat-cafe', name: 'Кафе та ресторани', color: '#f97316', amount_uah: 3225, share_pct: 22.8, count: 5 },
      ],
      largest_expenses: [
        { id: 'tx-preview-9', merchant: 'Rozetka', description: 'Спонтанна покупка бездротових навушників', amount_uah: 3890, occurred_at: makeDate(4, 22), category_name: 'Покупки та одяг' },
        { id: 'tx-preview-2', merchant: 'WOG', description: 'Повний бак пального', amount_uah: 2200, occurred_at: makeDate(1, 16), category_name: 'Транспорт' },
        { id: 'tx-preview-13', merchant: 'Сільпо', description: 'Продукти та побутова хімія', amount_uah: 1940, occurred_at: makeDate(6, 17), category_name: 'Продукти' },
      ],
      ai_summary: 'Цього тижня ваші витрати зросли на 52.8% (+4 890 ₴) проти попереднього тижня — головним драйвером стала вечірня покупка навушників на Rozetka (3 890 ₴) та частіші замовлення доставки Glovo. Базові витрати на продукти залишаються стабільними.',
      ai_overspending_notes: [
        'Імпульсивна покупка після 22:00 на Rozetka (3 890 ₴) склала 27.5% усього тижневого бюджету.',
        'На кафе та доставку Glovo пішло 3 225 ₴ за 5 операцій — на 40% більше звичного ритму.',
      ],
      ai_tips: [
        'Запровадьте правило «24 години паузи» для онлайн-покупок дорожче 1 500 ₴ у вечірній час.',
        'Обмежте доставку Glovo до 1 разу на тиждень — це вивільнить ~1 500 ₴/тиждень для ОВДП або валютної подушки.',
        'Залишок Safe-to-Spend тримайте під контролем перед вихідними, щоб не вийти за місячний ліміт.',
      ],
      model_used: 'gemini-2.5-flash (демо)',
    },
  ]

  const installments: Installment[] = [
    { id: 'inst-1', user_id: uid, account_id: 'acc-mono', name: 'Ноутбук (Покупка частинами)', total_amount: 36000, remaining_amount: 21000, monthly_payment: 3000, monthly_fee_pct: 0, total_months: 12, paid_months: 5, payment_day: 12, currency: 'UAH', is_active: true, is_demo: true, notes: '0% без переплат' },
    { id: 'inst-2', user_id: uid, account_id: 'acc-privat', name: 'Стоматологія (Миттєва розстрочка)', total_amount: 18000, remaining_amount: 12000, monthly_payment: 2350, monthly_fee_pct: 2.9, total_months: 9, paid_months: 3, payment_day: 20, currency: 'UAH', is_active: true, is_demo: true, notes: 'Комісія 2.9%/міс' },
  ]

  const recurringBills: RecurringBill[] = [
    { id: 'bill-1', user_id: uid, account_id: 'acc-mono', category_id: 'cat-bills', name: 'Оренда квартири', amount: 14000, currency: 'UAH', due_day: 5, is_essential: true, is_active: true, is_demo: true },
    { id: 'bill-2', user_id: uid, account_id: 'acc-privat', category_id: 'cat-bills', name: 'Комунальні послуги', amount: 2200, currency: 'UAH', due_day: 15, is_essential: true, is_active: true, is_demo: true },
    { id: 'bill-3', user_id: uid, account_id: 'acc-mono', category_id: 'cat-bills', name: 'Інтернет + мобільний', amount: 650, currency: 'UAH', due_day: 1, is_essential: true, is_active: true, is_demo: true },
  ]

  const currentMonth = new Date().toISOString().slice(0, 7)

  const wishlistItems: WishlistItem[] = [
    { id: 'wish-1', user_id: uid, title: 'Навушники Sony WH-1000XM5', price: 12900, currency: 'UAH', url: 'https://rozetka.com.ua', image_url: null, note: 'Для роботи й поїздок', priority: 'high', status: 'wanted' },
    { id: 'wish-2', user_id: uid, title: 'Кавомолка для дому', price: 2400, currency: 'UAH', url: null, image_url: null, note: 'Щоб менше витрачати в кав\'ярнях', priority: 'medium', status: 'planned' },
    { id: 'wish-3', user_id: uid, title: 'Зимова куртка', price: 4800, currency: 'UAH', url: null, image_url: null, note: null, priority: 'high', status: 'wanted' },
  ]

  const plannedExpenses: PlannedExpense[] = [
    { id: 'plan-1', user_id: uid, title: 'Комуналка та інтернет', amount: 2850, currency: 'UAH', month: currentMonth, priority: 'critical', is_paid: false, wishlist_item_id: null },
    { id: 'plan-2', user_id: uid, title: 'Подарунок на ДН подруги', amount: 1800, currency: 'UAH', month: currentMonth, priority: 'very_important', is_paid: false, wishlist_item_id: null },
    { id: 'plan-3', user_id: uid, title: 'Стоматолог (профогляд)', amount: 1500, currency: 'UAH', month: currentMonth, priority: 'very_important', is_paid: false, wishlist_item_id: null },
    { id: 'plan-4', user_id: uid, title: 'Стрижка та догляд', amount: 1100, currency: 'UAH', month: currentMonth, priority: 'important', is_paid: false, wishlist_item_id: null },
    { id: 'plan-5', user_id: uid, title: 'Кіно + вечеря на вихідних', amount: 1400, currency: 'UAH', month: currentMonth, priority: 'optional', is_paid: false, wishlist_item_id: null },
    { id: 'plan-6', user_id: uid, title: 'Кавомолка для дому', amount: 2400, currency: 'UAH', month: currentMonth, priority: 'want', is_paid: false, wishlist_item_id: 'wish-2' },
  ]

  const plannedIncomes: PlannedIncome[] = [
    { id: 'inc-1', user_id: uid, title: 'Аванс', amount: 22000, currency: 'UAH', expected_date: `${currentMonth}-15`, certainty: 'guaranteed', is_received: false },
    { id: 'inc-2', user_id: uid, title: 'Основна зарплата', amount: 33000, currency: 'UAH', expected_date: `${currentMonth}-28`, certainty: 'guaranteed', is_received: false },
    { id: 'inc-3', user_id: uid, title: 'Фріланс-проєкт', amount: 8500, currency: 'UAH', expected_date: `${currentMonth}-20`, certainty: 'expected', is_received: false },
  ]

  return {
    settings,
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
  }
}
