<script setup lang="ts">
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  CreditCard,
  Database,
  FileUp,
  MessageCircle,
  Pencil,
  Percent,
  Plus,
  Trash2,
} from 'lucide-vue-next'
import type { Account } from '~/types/finance'
import { formatDateUk, formatMoney, getMonthRange, getWeekRange } from '~/utils/format'

const store = useFinanceStore()
const { rates, toUah, txToUah, fromUah } = useRates()
const { seeding, lastBanner, seedThreeWeeksDemo, clearDemoData } = useDemoData()
const { openQuickCash } = useQuickModal()
const { openCreateAccount, openEditAccount } = useAccountModal()

const selectedAccountId = ref<string>('all')

watch(
  () => store.accounts.value,
  (list) => {
    if (selectedAccountId.value !== 'all' && !list.some(a => a.id === selectedAccountId.value)) {
      selectedAccountId.value = 'all'
    }
  },
)

const activeAccount = computed(() =>
  selectedAccountId.value === 'all'
    ? null
    : store.accounts.value.find(a => a.id === selectedAccountId.value) || null,
)

const scopedTransactions = computed(() =>
  selectedAccountId.value === 'all'
    ? store.transactions.value
    : store.transactions.value.filter(t => t.account_id === selectedAccountId.value),
)

const scopedAccounts = computed(() =>
  activeAccount.value ? [activeAccount.value] : store.accounts.value,
)

const hasDemoData = computed(() =>
  store.transactions.value.some(t => t.is_demo) || store.assets.value.some(a => a.is_demo),
)

function getAccountDebtNative(acc: Account): number {
  const used = Math.max(0, Number(acc.credit_used) || 0)
  const negativeBal = Number(acc.balance) < 0 ? Math.abs(Number(acc.balance)) : 0
  return Math.max(used, negativeBal)
}

const totalBalanceUah = computed(() =>
  scopedAccounts.value.reduce((sum, acc) => sum + toUah(Math.max(0, Number(acc.balance) || 0), acc.currency), 0),
)

const totalBalanceUsd = computed(() => fromUah(totalBalanceUah.value, 'USD'))
const totalBalanceEur = computed(() => fromUah(totalBalanceUah.value, 'EUR'))

// Scoped debt (for active card filter Net Worth display)
const scopedCreditUsedUah = computed(() =>
  scopedAccounts.value.reduce((sum, acc) => sum + toUah(getAccountDebtNative(acc), acc.currency), 0),
)

const scopedInstallments = computed(() =>
  selectedAccountId.value === 'all'
    ? store.installments.value
    : store.installments.value.filter(i => i.account_id === selectedAccountId.value),
)

const scopedInstallmentsRemainingUah = computed(() =>
  scopedInstallments.value.reduce((sum, i) => sum + toUah(Number(i.remaining_amount) || 0, i.currency), 0),
)

const scopedDebtUah = computed(() => scopedCreditUsedUah.value + scopedInstallmentsRemainingUah.value)
const netWorthUah = computed(() => totalBalanceUah.value - scopedDebtUah.value)

// Global totals across ALL credit cards + ALL active installments (never drops to 0 when filtering a debit/cash card)
const totalCreditUsedUah = computed(() =>
  store.accounts.value.reduce((sum, acc) => sum + toUah(getAccountDebtNative(acc), acc.currency), 0),
)

const monthlyCreditInterestUah = computed(() =>
  store.accounts.value.reduce((sum, acc) => {
    const debt = getAccountDebtNative(acc)
    if (debt <= 0) return sum
    const monthlyNative = (debt * (Number(acc.monthly_interest_rate) || 0)) / 100
    return sum + toUah(monthlyNative, acc.currency)
  }, 0),
)

const monthlyInstallmentsUah = computed(() =>
  store.installments.value.reduce((sum, i) => sum + toUah(Number(i.monthly_payment) || 0, i.currency), 0),
)

const totalInstallmentsRemainingUah = computed(() =>
  store.installments.value.reduce((sum, i) => sum + toUah(Number(i.remaining_amount) || 0, i.currency), 0),
)

const monthlyBillsUah = computed(() =>
  store.recurringBills.value.reduce((sum, b) => sum + toUah(Number(b.amount) || 0, b.currency), 0),
)

const totalDebtUah = computed(() => totalCreditUsedUah.value + totalInstallmentsRemainingUah.value)

// Top actionable debt priority hint for the horizontal Debt banner
const debtPriorityHint = computed<string | null>(() => {
  const todayDay = new Date().getDate()
  const daysUntil = (day: number | null | undefined) => {
    const target = Number(day) || 25
    return target >= todayDay ? target - todayDay : (30 - todayDay) + target
  }

  const creditCardsWithDebt = store.accounts.value
    .map(acc => ({ acc, debtNative: getAccountDebtNative(acc) }))
    .filter(x => x.debtNative > 0)

  // 1. Urgent grace-period protection
  const graceCards = creditCardsWithDebt
    .filter(x => Boolean(x.acc.in_grace_period))
    .sort((a, b) => daysUntil(a.acc.grace_due_day ?? a.acc.interest_day) - daysUntil(b.acc.grace_due_day ?? b.acc.interest_day))

  if (graceCards.length > 0) {
    const top = graceCards[0]
    const dueDay = top.acc.grace_due_day ?? top.acc.interest_day ?? 25
    const needed = Number(top.acc.grace_amount_needed) > 0 ? Number(top.acc.grace_amount_needed) : top.debtNative
    return `Пріоритет: внести ${formatMoney(needed, top.acc.currency, { decimals: 0 })} на «${top.acc.name}» до ${dueDay}-го для збереження пільгового періоду`
  }

  // 2. Highest interest rate credit card (out of grace)
  const highRateCards = creditCardsWithDebt
    .filter(x => Number(x.acc.monthly_interest_rate) > 0)
    .sort((a, b) =>
      (Number(b.acc.monthly_interest_rate) - Number(a.acc.monthly_interest_rate))
      || (toUah(b.debtNative, b.acc.currency) - toUah(a.debtNative, a.acc.currency)),
    )

  if (highRateCards.length > 0) {
    const top = highRateCards[0]
    const rate = Number(top.acc.monthly_interest_rate)
    const monthlyIntUah = toUah((top.debtNative * rate) / 100, top.acc.currency)
    return `Першою гаси «${top.acc.name}» (${rate}%/міс · ~${formatMoney(monthlyIntUah, 'UAH', { decimals: 0 })}/міс) після резерву на життя`
  }

  // 3. Paid installments (with monthly fee > 0)
  const paidInstallments = store.installments.value
    .filter(i => Number(i.remaining_amount) > 0 && Number(i.monthly_fee_pct) > 0)
    .sort((a, b) => Number(b.monthly_fee_pct) - Number(a.monthly_fee_pct))

  if (paidInstallments.length > 0) {
    const top = paidInstallments[0]
    return `Пріоритет: «${top.name}» (${top.monthly_fee_pct}%/міс, платіж ${top.payment_day}-го)`
  }

  // 4. Zero-percent installments
  const zeroInstallments = store.installments.value
    .filter(i => Number(i.remaining_amount) > 0)
    .sort((a, b) => daysUntil(a.payment_day) - daysUntil(b.payment_day))

  if (zeroInstallments.length > 0) {
    const nextInst = zeroInstallments[0]
    return `0% розстрочки плати за графіком (найближчий платіж ${nextInst.payment_day}-го — ${formatMoney(nextInst.monthly_payment, nextInst.currency, { decimals: 0 })})`
  }

  // 5. Fallback if credit card debt has 0% rate
  if (creditCardsWithDebt.length > 0) {
    const top = creditCardsWithDebt[0]
    return `Пріоритет: поступово закривай мінус на «${top.acc.name}» із вільного залишку`
  }

  return null
})

// Current month planned reserved expenses (critical + very_important + important, unpaid)
const currentMonthKey = computed(() => monthRange.value.start.slice(0, 7))
const RESERVED_PRIORITIES = new Set(['critical', 'very_important', 'important'])

const reservedPlannedUah = computed(() =>
  Math.round(
    store.plannedExpenses.value
      .filter(p => p.month === currentMonthKey.value && !p.is_paid && RESERVED_PRIORITIES.has(p.priority))
      .reduce((sum, p) => sum + toUah(Number(p.amount) || 0, p.currency), 0),
  ),
)

// Nearest upcoming unreceived planned income
const nearestPlannedIncome = computed(() => {
  const todayIso = new Date().toISOString().slice(0, 10)
  const unreceived = store.plannedIncomes.value
    .filter(i => !i.is_received)
    .slice()
    .sort((a, b) => a.expected_date.localeCompare(b.expected_date))
  if (unreceived.length === 0) return null
  return unreceived.find(i => i.expected_date.slice(0, 10) >= todayIso) || unreceived[0]
})

const weekRange = computed(() => getWeekRange(new Date()))
const monthRange = computed(() => getMonthRange(new Date()))

const weekExpensesUah = computed(() => {
  const startMs = weekRange.value.startDate.getTime()
  const endMs = weekRange.value.endDate.getTime()
  return scopedTransactions.value
    .filter((t) => {
      if (t.type !== 'expense') return false
      const ms = new Date(t.occurred_at).getTime()
      return ms >= startMs && ms <= endMs
    })
    .reduce((sum, t) => sum + txToUah(t), 0)
})

const monthExpensesUah = computed(() => {
  const startMs = new Date(`${monthRange.value.start}T00:00:00`).getTime()
  return scopedTransactions.value
    .filter(t => t.type === 'expense' && new Date(t.occurred_at).getTime() >= startMs)
    .reduce((sum, t) => sum + txToUah(t), 0)
})

const monthIncomeUah = computed(() => {
  const startMs = new Date(`${monthRange.value.start}T00:00:00`).getTime()
  return scopedTransactions.value
    .filter(t => t.type === 'income' && new Date(t.occurred_at).getTime() >= startMs)
    .reduce((sum, t) => sum + txToUah(t), 0)
})

const categorySlices = computed(() => {
  const startMs = new Date(`${monthRange.value.start}T00:00:00`).getTime()
  const map = new Map<string, { name: string; color: string; amount: number }>()

  for (const tx of scopedTransactions.value) {
    if (tx.type !== 'expense') continue
    if (new Date(tx.occurred_at).getTime() < startMs) continue
    const cat = store.getCategoryById(tx.category_id)
    const key = cat?.id || 'other'
    const entry = map.get(key) || {
      name: cat?.name || 'Без категорії',
      color: cat?.color || '#64748b',
      amount: 0,
    }
    entry.amount += txToUah(tx)
    map.set(key, entry)
  }

  return Array.from(map.values()).sort((a, b) => b.amount - a.amount)
})

const recentTransactions = computed(() => scopedTransactions.value.slice(0, 6))

function toggleAccountFilter(id: string) {
  selectedAccountId.value = selectedAccountId.value === id ? 'all' : id
}

async function onSeedDemo() {
  try {
    await seedThreeWeeksDemo()
  }
  catch (err: any) {
    lastBanner.value = `Помилка: ${err?.data?.message || err?.data?.statusMessage || err?.message || 'не вдалося завантажити демо-дані'}`
  }
}
</script>

<template>
  <div class="space-y-4">
    <!-- Minimal Header -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold tracking-tight">Огляд</h1>
        <p class="text-xs text-slate-500 dark:text-zinc-400">
          USD {{ rates.USD.nbu }} ₴ · EUR {{ rates.EUR.nbu }} ₴
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="store.transactions.value.length === 0 || hasDemoData"
          type="button"
          class="btn-secondary text-xs py-2"
          :disabled="seeding"
          @click="onSeedDemo"
        >
          <Database class="w-3.5 h-3.5 text-emerald-500" />
          <span>{{ seeding ? 'Завантажую...' : 'Демо-дані за 3 тижні' }}</span>
        </button>

        <button
          v-if="hasDemoData"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 transition"
          :disabled="seeding"
          @click="clearDemoData"
        >
          <Trash2 class="w-3.5 h-3.5" />
          <span>Очистити</span>
        </button>
      </div>
    </div>

    <div
      v-if="lastBanner"
      class="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-3"
    >
      <span>{{ lastBanner }}</span>
      <button type="button" class="underline shrink-0" @click="lastBanner = null">OK</button>
    </div>

    <!-- Hero Balance + Safe-to-Spend -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="lg:col-span-7 rounded-3xl p-5 bg-gradient-to-br from-zinc-900 via-zinc-900 to-emerald-950 text-white shadow-lg space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-xs uppercase tracking-wider text-emerald-300/90 font-medium">
                {{ activeAccount ? activeAccount.name : 'Власні кошти' }}
              </span>
              <button
                v-if="activeAccount"
                type="button"
                class="text-[11px] px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-emerald-200"
                @click="selectedAccountId = 'all'"
              >
                Скинути ×
              </button>
            </div>
            <div class="text-3xl font-bold tracking-tight mt-1 tabular-nums">
              {{ activeAccount ? formatMoney(Math.max(0, activeAccount.balance), activeAccount.currency, { decimals: 0 }) : formatMoney(totalBalanceUah, 'UAH', { decimals: 0 }) }}
            </div>
            <div class="flex items-center gap-2.5 mt-1 text-xs text-zinc-300 flex-wrap">
              <span>≈ {{ formatMoney(totalBalanceUsd, 'USD', { decimals: 0 }) }}</span>
              <span class="text-zinc-600">•</span>
              <span>≈ {{ formatMoney(totalBalanceEur, 'EUR', { decimals: 0 }) }}</span>
              <template v-if="scopedDebtUah > 0">
                <span class="text-zinc-600">•</span>
                <span class="text-amber-300">Чистий баланс: {{ formatMoney(netWorthUah, 'UAH', { decimals: 0 }) }}</span>
              </template>
            </div>
          </div>

          <div class="flex gap-1.5">
            <button
              type="button"
              class="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs transition"
              @click="openQuickCash"
            >
              <Plus class="w-4 h-4" />
              <span>Витрата</span>
            </button>
            <NuxtLink
              to="/chat"
              class="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium text-xs transition"
            >
              <MessageCircle class="w-4 h-4" />
              <span class="hidden sm:inline">ШІ-чат</span>
            </NuxtLink>
            <NuxtLink
              to="/import"
              class="hidden sm:inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium text-xs transition"
            >
              <FileUp class="w-4 h-4" />
              <span>Імпорт</span>
            </NuxtLink>
          </div>
        </div>

        <!-- Compact Cards Grid -->
        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
          <div
            v-for="acc in store.accounts.value"
            :key="acc.id"
            role="button"
            tabindex="0"
            class="rounded-2xl border px-3 py-2 flex items-center justify-between gap-2 transition cursor-pointer"
            :class="
              selectedAccountId === acc.id
                ? 'bg-emerald-500/20 border-emerald-400'
                : 'bg-white/10 border-white/10 hover:bg-white/15'
            "
            @click="toggleAccountFilter(acc.id)"
            @keydown.enter="toggleAccountFilter(acc.id)"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: acc.color }" />
                <span class="text-[11px] text-zinc-300 truncate">{{ acc.name }}</span>
              </div>
              <div class="text-sm font-semibold tabular-nums mt-0.5">
                <template v-if="(acc.credit_limit || 0) > 0 && getAccountDebtNative(acc) > 0">
                  <span class="text-[10px] font-normal text-zinc-400">Доступно: </span>{{ formatMoney(Math.max(0, (acc.credit_limit || 0) - getAccountDebtNative(acc)), acc.currency, { decimals: 0 }) }}
                </template>
                <template v-else>
                  {{ formatMoney(acc.balance, acc.currency, { decimals: 0 }) }}
                </template>
              </div>
              <div v-if="getAccountDebtNative(acc) > 0" class="text-[10px] text-amber-300 tabular-nums truncate">
                Борг: -{{ formatMoney(getAccountDebtNative(acc), acc.currency, { decimals: 0 }) }}
              </div>
              <div v-else-if="acc.currency !== 'UAH' && acc.balance > 0" class="text-[10px] text-zinc-400 tabular-nums truncate">
                ≈ {{ formatMoney(toUah(acc.balance, acc.currency), 'UAH', { decimals: 0 }) }}
              </div>
            </div>
            <button
              type="button"
              class="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/15 shrink-0"
              title="Редагувати"
              @click.stop="openEditAccount(acc)"
            >
              <Pencil class="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            class="rounded-2xl border border-dashed border-white/20 hover:border-emerald-400/70 px-3 py-2 flex items-center justify-center gap-1.5 text-xs text-zinc-300 hover:text-emerald-300 transition min-h-[54px]"
            @click="openCreateAccount()"
          >
            <CreditCard class="w-3.5 h-3.5" />
            <span>+ Картка</span>
          </button>
        </div>
      </div>

      <div class="lg:col-span-5">
        <DashboardSafeToSpendCard
          :week-spent-uah="weekExpensesUah"
          :month-spent-uah="monthExpensesUah"
          :month-income-uah="monthIncomeUah"
          :total-liquid-uah="totalBalanceUah"
          :monthly-credit-interest-uah="monthlyCreditInterestUah"
          :monthly-installments-uah="monthlyInstallmentsUah"
          :monthly-bills-uah="monthlyBillsUah"
          :total-debt-uah="totalDebtUah"
        />
      </div>
    </div>

    <!-- Slim Debt / Bills Pill with Top Priority Action Hint -->
    <NuxtLink
      v-if="totalDebtUah > 0 || monthlyBillsUah > 0"
      to="/debts"
      class="card-surface px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-4 hover:border-emerald-400/60 transition text-xs sm:text-sm"
    >
      <div class="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5 min-w-0 flex-1">
        <div class="flex items-center gap-2 flex-wrap shrink-0">
          <Percent class="w-4 h-4 text-amber-500 shrink-0" />
          <span class="font-medium">
            Борги та розстрочки: <strong class="text-amber-600 dark:text-amber-400 tabular-nums">{{ formatMoney(totalDebtUah, 'UAH', { decimals: 0 }) }}</strong>
          </span>
          <span v-if="monthlyCreditInterestUah > 0" class="text-xs text-slate-500 dark:text-zinc-400">
            · ~{{ formatMoney(monthlyCreditInterestUah, 'UAH', { decimals: 0 }) }}/міс відсотків
          </span>
        </div>

        <span
          v-if="debtPriorityHint"
          class="text-xs text-slate-600 dark:text-zinc-300 sm:border-l sm:border-slate-200 dark:sm:border-zinc-700 sm:pl-2.5 leading-snug"
        >
          {{ debtPriorityHint }}
        </span>
      </div>

      <span class="text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0 self-start md:self-center">
        План закриття →
      </span>
    </NuxtLink>

    <!-- Compact 3-Number Row -->
    <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
      <div class="card-surface p-3.5">
        <div class="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400">Місяць</div>
        <div class="text-base sm:text-xl font-bold mt-0.5 tabular-nums">
          {{ formatMoney(monthExpensesUah, 'UAH', { decimals: 0 }) }}
        </div>
      </div>

      <NuxtLink
        to="/plan"
        class="card-surface p-3.5 hover:border-emerald-400/60 transition col-span-2 sm:col-span-1 order-last sm:order-none"
      >
        <div class="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400">Заброньовано (План)</div>
        <div class="text-base sm:text-xl font-bold mt-0.5 tabular-nums text-indigo-600 dark:text-indigo-400">
          {{ formatMoney(reservedPlannedUah, 'UAH', { decimals: 0 }) }}
        </div>
        <div class="text-[10px] sm:text-[11px] text-slate-500 dark:text-zinc-400 mt-1 truncate">
          <template v-if="nearestPlannedIncome">
            Найближчий дохід: {{ formatDateUk(nearestPlannedIncome.expected_date) }} ({{ formatMoney(toUah(nearestPlannedIncome.amount, nearestPlannedIncome.currency), 'UAH', { decimals: 0, showSign: true }) }})
          </template>
          <template v-else>
            Очікуваний дохід не задано · додати →
          </template>
        </div>
      </NuxtLink>

      <div class="card-surface p-3.5">
        <div class="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400">Дохід (міс)</div>
        <div class="text-base sm:text-xl font-bold mt-0.5 text-emerald-600 dark:text-emerald-400 tabular-nums">
          {{ formatMoney(monthIncomeUah, 'UAH', { decimals: 0, showSign: true }) }}
        </div>
      </div>
    </div>

    <!-- Single Clean Chart + Recent Transactions -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="lg:col-span-5">
        <DashboardCategoryChart :items="categorySlices" />
      </div>

      <div class="lg:col-span-7 card-surface p-5 space-y-3">
        <div class="flex items-center justify-between">
          <h3 class="font-semibold text-sm">Останні операції</h3>
          <NuxtLink to="/transactions" class="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline">
            Усі →
          </NuxtLink>
        </div>

        <div v-if="recentTransactions.length === 0" class="py-8 text-center space-y-3">
          <p class="text-sm text-slate-500 dark:text-zinc-400">Операцій ще немає.</p>
          <button type="button" class="btn-primary text-xs" :disabled="seeding" @click="onSeedDemo">
            <Database class="w-4 h-4" />
            Завантажити демо-дані за 3 тижні
          </button>
        </div>

        <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800/80">
          <li
            v-for="tx in recentTransactions"
            :key="tx.id"
            class="py-2.5 flex items-center justify-between gap-3"
          >
            <div class="flex items-center gap-3 min-w-0">
              <div
                class="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                :class="
                  tx.type === 'income'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : tx.type === 'transfer'
                      ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                "
              >
                <ArrowUpRight v-if="tx.type === 'income'" class="w-4 h-4" />
                <ArrowLeftRight v-else-if="tx.type === 'transfer'" class="w-4 h-4" />
                <ArrowDownRight v-else class="w-4 h-4" />
              </div>
              <div class="min-w-0">
                <div class="text-sm font-medium truncate">
                  {{ tx.merchant || tx.description || 'Операція' }}
                </div>
                <div class="text-xs text-slate-500 dark:text-zinc-400 truncate">
                  {{ store.getCategoryById(tx.category_id)?.name || 'Без категорії' }} · {{ formatDateUk(tx.occurred_at) }}
                </div>
              </div>
            </div>

            <div class="text-right shrink-0">
              <div
                class="text-sm font-semibold tabular-nums"
                :class="
                  tx.type === 'income'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : tx.type === 'transfer'
                      ? 'text-indigo-500'
                      : ''
                "
              >
                {{ tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : '' }}{{ formatMoney(tx.amount, tx.currency, { decimals: tx.currency === 'UAH' ? 0 : 2 }) }}
              </div>
              <div v-if="tx.currency !== 'UAH'" class="text-[10px] text-slate-400 dark:text-zinc-500 tabular-nums">
                ≈ {{ formatMoney(txToUah(tx), 'UAH', { decimals: 0 }) }}
              </div>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>
