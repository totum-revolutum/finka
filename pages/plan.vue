<script setup lang="ts">
import {
  CalendarCheck2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Gift,
  MessageCircle,
  Pencil,
  Plus,
  Receipt,
  Repeat,
  Tag,
  Trash2,
  TrendingUp,
  Unlink,
  Wallet,
  X,
} from 'lucide-vue-next'
import type { PlannedExpense, PlannedIncome, PlannedPriority, RecurringBill, WishlistItem } from '~/types/finance'
import { computeDebtObligations } from '~/utils/debtObligations'
import { computeIncomeWindowMath, resolveMonthlyLivingBudget } from '~/utils/financeWindow'
import { formatDateUk, formatMoney, safeHttpUrl } from '~/utils/format'
import { computePlannedEnvelopesMap, parseLinkedTag, type PlannedEnvelopeProgress } from '~/utils/plannedEnvelopes'
import { PLANNED_PRIORITIES } from '~/utils/priorities'

const store = useFinanceStore()
const { toUah, txToUah } = useRates()
const { askFromAnywhere } = useAiChat()
const { getPaidSet, isKeyPaid, toggleKeyPaid } = useMonthlyPaidKeys()

const initialNow = new Date()
const selectedMonth = ref<string>(
  `${initialNow.getFullYear()}-${String(initialNow.getMonth() + 1).padStart(2, '0')}`,
)
const expenseModalOpen = ref(false)
const editingExpense = ref<PlannedExpense | null>(null)
const defaultPriority = ref<PlannedPriority>('very_important')

const billModalOpen = ref(false)
const editingBill = ref<RecurringBill | null>(null)

// Quick Wishlist -> Plan picker modal
const wishPickerOpen = ref(false)
const wishPickerPriority = ref<PlannedPriority>('want')
const wishPickingId = ref<string | null>(null)
const rollingOver = ref(false)
const planNotice = ref<string | null>(null)

const currentMonthKey = computed(() => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
})

const prevOfSelectedMonthKey = computed(() => {
  const [y, m] = selectedMonth.value.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
})

const prevMonthLabelGenitive = computed(() => {
  const [y, m] = prevOfSelectedMonthKey.value.split('-').map(Number)
  return new Intl.DateTimeFormat('uk-UA', { month: 'long' }).format(new Date(y, m - 1, 1))
})

const pendingRolloverFromPrev = computed(() => {
  if (selectedMonth.value <= currentMonthKey.value) return []
  return store.plannedExpenses.value.filter(
    p => p.month === prevOfSelectedMonthKey.value && !p.is_paid,
  )
})

const pendingRolloverSumUah = computed(() =>
  Math.round(pendingRolloverFromPrev.value.reduce((s, p) => s + toUah(p.amount, p.currency), 0)),
)

const activeWishlistItems = computed(() =>
  store.wishlistItems.value.filter(w => w.status !== 'purchased'),
)

function getWishlistItemById(id: string | null | undefined): WishlistItem | null {
  if (!id) return null
  return store.wishlistItems.value.find(w => w.id === id) || null
}

function getLinkedPlanForWishlist(wishId: string): PlannedExpense | null {
  return store.plannedExpenses.value.find(p => p.wishlist_item_id === wishId && !p.is_paid) || null
}

function openWishPicker(priority: PlannedPriority = 'want') {
  wishPickerPriority.value = priority
  wishPickerOpen.value = true
}

async function addWishlistItemToPlan(wish: WishlistItem) {
  wishPickingId.value = wish.id
  try {
    await store.scheduleWishlistToMonth(wish, wishPickerPriority.value, selectedMonth.value)
    planNotice.value = `«${wish.title}» додано в план (${monthLabel.value}) і збережено у віш-лісті.`
  }
  finally {
    wishPickingId.value = null
  }
}

async function handleManualRollover() {
  rollingOver.value = true
  try {
    const moved = await store.rolloverPastPlannedExpensesToMonth(selectedMonth.value, prevOfSelectedMonthKey.value)
    if (moved > 0) {
      planNotice.value = `Перенесено ${moved} невиконаних пунктів у ${monthLabel.value}.`
    }
  }
  finally {
    rollingOver.value = false
  }
}

const incomeModalOpen = ref(false)
const editingIncome = ref<PlannedIncome | null>(null)
const incomesCollapsed = ref(false)

const collapsed = reactive<Record<PlannedPriority, boolean>>({
  critical: false,
  very_important: false,
  important: false,
  optional: false,
  want: false,
})
const expandedEnvelopes = reactive<Record<string, boolean>>({})
const criticalFilter = ref<'all' | 'oneoff' | 'recurring'>('all')

function tagBadgeClass(tag: string): string {
  const lower = tag.trim().toLowerCase()
  if (/здоров|аптек|лікар|офтальм|стомат|медиц/.test(lower)) {
    return 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
  }
  if (/собак|тварин|кіт|вет/.test(lower)) {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
  }
  if (/побут|дім|квартир|комунал/.test(lower)) {
    return 'bg-teal-500/15 text-teal-700 dark:text-teal-300'
  }
  if (/разов|справ/.test(lower)) {
    return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
  }
  return 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
}

function shiftMonth(delta: number) {
  const [y, m] = selectedMonth.value.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  selectedMonth.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const monthLabel = computed(() => {
  const [y, m] = selectedMonth.value.split('-').map(Number)
  return new Intl.DateTimeFormat('uk-UA', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1))
})

const monthIncomes = computed(() =>
  store.plannedIncomes.value
    .filter(inc => inc.expected_date.startsWith(selectedMonth.value))
    .slice()
    .sort((a, b) => a.expected_date.localeCompare(b.expected_date)),
)

const unreceivedGuaranteedIncomes = computed(() =>
  monthIncomes.value.filter(inc => !inc.is_received && inc.certainty === 'guaranteed'),
)

const unreceivedGuaranteedUah = computed(() =>
  Math.round(unreceivedGuaranteedIncomes.value.reduce((s, i) => s + toUah(i.amount, i.currency), 0)),
)

const unreceivedExpectedUah = computed(() =>
  Math.round(
    monthIncomes.value
      .filter(inc => !inc.is_received && inc.certainty === 'expected')
      .reduce((s, i) => s + toUah(i.amount, i.currency), 0),
  ),
)

const nextGuaranteedIncome = computed(() => {
  const todayIso = new Date().toISOString().slice(0, 10)
  return (
    unreceivedGuaranteedIncomes.value.find(i => i.expected_date >= todayIso)
    || unreceivedGuaranteedIncomes.value[0]
    || null
  )
})

const monthItems = computed(() =>
  store.plannedExpenses.value.filter(p => p.month === selectedMonth.value),
)

// Envelope progress map for all planned expenses in the selected month
const envelopeMap = computed(() =>
  computePlannedEnvelopesMap({
    plannedExpenses: monthItems.value,
    transactions: store.transactions.value,
    categories: store.categories.value,
    toUah,
    getTxUah: txToUah,
  }),
)

const plannedRemainingUahById = computed(() => {
  const map = new Map<string, number>()
  for (const [id, env] of envelopeMap.value.entries()) {
    map.set(id, env.remainingUah)
  }
  return map
})

function getEnvelope(item: PlannedExpense): PlannedEnvelopeProgress {
  const existing = envelopeMap.value.get(item.id)
  if (existing) return existing
  const parsed = parseLinkedTag(item.linked_tag)
  const limitUah = Math.max(0, Math.round(toUah(item.amount, item.currency)))
  return {
    planId: item.id,
    limitUah,
    spentUah: 0,
    remainingUah: item.is_paid ? 0 : limitUah,
    overspentUah: 0,
    progressPct: 0,
    isEnvelope: Boolean(parsed.tag && parsed.mode !== 'label'),
    isFullySpent: false,
    linkedTag: parsed.tag,
    linkedTagMode: parsed.mode,
    linkedTagSinceDate: parsed.sinceDate,
    transactions: [],
  }
}

async function unlinkTransactionFromEnvelope(txId: string) {
  await store.updateTransaction(txId, { planned_expense_id: null })
}

// Active mandatory monthly payments from Debts -> "Обов'язкові" auto-carry over into 🔴 Критичні every month
const activeRecurringBills = computed(() =>
  store.recurringBills.value
    .filter(b => b.is_active !== false && Number(b.amount) > 0)
    .slice()
    .sort((a, b) => (Number(a.due_day) || 1) - (Number(b.due_day) || 1)),
)

const grouped = computed(() =>
  PLANNED_PRIORITIES.map((meta) => {
    const items = monthItems.value.filter(i => i.priority === meta.key)
    const recurringBills = meta.key === 'critical' ? activeRecurringBills.value : []

    const itemsTotalUah = items.reduce((s, i) => s + toUah(i.amount, i.currency), 0)
    // Subtract only the REMAINING unspent limit of each planned envelope (eliminates double deduction!)
    const itemsUnpaidUah = items.reduce((s, i) => s + getEnvelope(i).remainingUah, 0)
    const itemsSpentUah = items.reduce((s, i) => s + getEnvelope(i).spentUah, 0)
    const itemsOverspentUah = items.reduce((s, i) => s + getEnvelope(i).overspentUah, 0)

    const recurringTotalUah = recurringBills.reduce((s, b) => s + toUah(b.amount, b.currency), 0)
    const recurringUnpaidUah = recurringBills
      .filter(b => !isKeyPaid(selectedMonth.value, `bill:${b.id}`))
      .reduce((s, b) => s + toUah(b.amount, b.currency), 0)

    return {
      meta,
      items,
      recurringBills,
      count: items.length + recurringBills.length,
      totalUah: itemsTotalUah + recurringTotalUah,
      unpaidUah: itemsUnpaidUah + recurringUnpaidUah,
      spentUah: itemsSpentUah,
      overspentUah: itemsOverspentUah,
    }
  }),
)

const unpaidByKey = computed(() => {
  const map: Record<PlannedPriority, number> = {
    critical: 0,
    very_important: 0,
    important: 0,
    optional: 0,
    want: 0,
  }
  for (const g of grouped.value) {
    map[g.meta.key] = g.unpaidUah
  }
  return map
})

const unpaidRequiredUah = computed(() =>
  unpaidByKey.value.critical + unpaidByKey.value.very_important + unpaidByKey.value.important,
)

const unpaidOptionalUah = computed(() => unpaidByKey.value.optional)
const unpaidWantUah = computed(() => unpaidByKey.value.want)

const ownCashUah = computed(() =>
  Math.round(store.accounts.value.reduce((s, a) => s + toUah(Math.max(0, a.balance), a.currency), 0)),
)

const resolvedLiving = computed(() => {
  const [y, m] = selectedMonth.value.split('-').map(Number)
  const daysInMonth = new Date(y, m, 0).getDate()
  const monthGuaranteedTotal = Math.round(
    monthIncomes.value
      .filter(i => i.certainty === 'guaranteed')
      .reduce((s, i) => s + toUah(i.amount, i.currency), 0),
  )
  const incomeBaseline = Number(store.settings.value.expected_monthly_income_uah || 0) || monthGuaranteedTotal
  return resolveMonthlyLivingBudget({
    monthlyBudgetUah: store.settings.value.monthly_budget_uah,
    dailyWeeklyLimitUah: store.settings.value.daily_weekly_limit,
    holidayReserveUah: store.settings.value.holiday_reserve_uah,
    expectedMonthlyIncomeUah: incomeBaseline,
    monthPlannedExpenses: monthItems.value,
    monthIndex0: m - 1,
    daysInMonth,
  })
})

const baseLivingUah = computed(() => resolvedLiving.value.baseLivingUah)
const holidayReserveUah = computed(() => resolvedLiving.value.holidayReserveUah)

const selectedMonthRefDate = computed(() => {
  const now = new Date()
  const [y, m] = selectedMonth.value.split('-').map(Number)
  const nowMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  return selectedMonth.value === nowMonth ? now : new Date(y, m - 1, 1)
})

const monthObligations = computed(() =>
  computeDebtObligations({
    accounts: store.accounts.value,
    installments: store.installments.value,
    recurringBills: store.recurringBills.value,
    plannedExpenses: store.plannedExpenses.value,
    toUah,
    paidKeys: getPaidSet(selectedMonth.value),
    refDate: selectedMonthRefDate.value,
    plannedRemainingUahById: plannedRemainingUahById.value,
  }),
)

const windowMath = computed(() => {
  const refDate = selectedMonthRefDate.value

  const nextInc = nextGuaranteedIncome.value
    ? {
        title: nextGuaranteedIncome.value.title,
        amountUah: Math.round(toUah(nextGuaranteedIncome.value.amount, nextGuaranteedIncome.value.currency)),
        expectedDate: nextGuaranteedIncome.value.expected_date.slice(0, 10),
      }
    : null

  return computeIncomeWindowMath({
    currentOwnCash: ownCashUah.value,
    monthlyLivingBudget: baseLivingUah.value + holidayReserveUah.value,
    nextIncome: nextInc,
    upcomingGuaranteedIncomeUah: unreceivedGuaranteedUah.value,
    unpaidDeadlines: monthObligations.value.deadlines
      .filter(d => !d.isPaid)
      .map(d => ({
        title: d.title,
        dueDateIso: d.dueDateIso,
        dueDateLabel: d.dueDateLabel,
        amountUah: d.amountUah,
        source: d.source,
      })),
    mandatoryRemainingThisMonthUah: monthObligations.value.mandatoryRemainingThisMonthUah,
    unpaidNonCriticalRequiredUah: unpaidByKey.value.very_important + unpaidByKey.value.important,
    refDate,
  })
})

// Stage 1: Free cash available RIGHT NOW (unified "Window Until Next Income")
const currentFreeCashUah = computed(() => windowMath.value.freeCashUntilIncome)

// Stage 2: End-of-month forecast after all unreceived GUARANTEED incomes & required plans
const projectedFreeCashUah = computed(() => windowMath.value.projectedFreeCashEndOfMonth)

function openAddExpense(priority: PlannedPriority = 'very_important') {
  editingExpense.value = null
  defaultPriority.value = priority
  expenseModalOpen.value = true
}

function openEditExpense(item: PlannedExpense) {
  editingExpense.value = item
  expenseModalOpen.value = true
}

function openAddIncome() {
  editingIncome.value = null
  incomeModalOpen.value = true
}

function openEditIncome(inc: PlannedIncome) {
  editingIncome.value = inc
  incomeModalOpen.value = true
}

function openEditBill(bill: RecurringBill) {
  editingBill.value = bill
  billModalOpen.value = true
}
</script>

<template>
  <div class="space-y-4">
    <!-- Header + Month Switcher -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold tracking-tight">План доходів і витрат</h1>
        <p class="text-xs text-slate-500 dark:text-zinc-400">
          Враховує майбутні надходження та 5 рівнів пріоритетів · 🔴🟠🟡 резервують кошти, ⚪💜 — черга із залишку
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex items-center rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <button type="button" class="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white" @click="shiftMonth(-1)">
            <ChevronLeft class="w-4 h-4" />
          </button>
          <span class="px-2.5 text-xs font-semibold capitalize min-w-[116px] text-center">{{ monthLabel }}</span>
          <button type="button" class="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white" @click="shiftMonth(1)">
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>

        <button
          v-if="activeWishlistItems.length > 0"
          type="button"
          class="btn-secondary text-xs py-2"
          @click="openWishPicker('want')"
        >
          <Gift class="w-3.5 h-3.5 text-purple-500" />
          <span>Із віш-ліста</span>
        </button>

        <NuxtLink v-else to="/wishlist" class="btn-secondary text-xs py-2">
          <Gift class="w-3.5 h-3.5 text-purple-500" />
          <span>Віш-ліст</span>
        </NuxtLink>

        <button type="button" class="btn-secondary text-xs py-2" @click="openAddIncome">
          <Plus class="w-3.5 h-3.5 text-emerald-500" />
          <span>Дохід</span>
        </button>

        <button type="button" class="btn-primary text-xs py-2" @click="openAddExpense()">
          <Plus class="w-4 h-4" />
          <span>Витрата</span>
        </button>
      </div>
    </div>

    <!-- Rollover / Action Notices -->
    <div
      v-if="planNotice"
      class="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-2"
    >
      <span>{{ planNotice }}</span>
      <button type="button" class="underline shrink-0" @click="planNotice = null">OK</button>
    </div>

    <div
      v-if="store.rolloverCount.value > 0"
      class="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-900/50 text-sky-800 dark:text-sky-200 text-xs flex items-center justify-between gap-2"
    >
      <span class="flex items-center gap-2">
        <Repeat class="w-3.5 h-3.5 shrink-0" />
        <span>Автоматично перенесено {{ store.rolloverCount.value }} невиконаних пунктів плану з попереднього місяця.</span>
      </span>
      <button type="button" class="underline shrink-0" @click="store.rolloverCount.value = 0">OK</button>
    </div>

    <div
      v-if="pendingRolloverFromPrev.length > 0"
      class="p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 text-amber-900 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2"
    >
      <span class="flex items-center gap-2">
        <Repeat class="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          <strong>{{ pendingRolloverFromPrev.length }}</strong> невиконаних пунктів із «{{ prevMonthLabelGenitive }}» ({{ formatMoney(pendingRolloverSumUah, 'UAH', { decimals: 0 }) }}) автоматично перейдуть у цей місяць 1-го числа.
        </span>
      </span>
      <button
        type="button"
        class="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] transition shrink-0"
        :disabled="rollingOver"
        @click="handleManualRollover"
      >
        {{ rollingOver ? 'Переношу...' : 'Перенести зараз →' }}
      </button>
    </div>

    <!-- Two Key Top Indicators: Current Free Cash vs End-of-Month Forecast -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
      <div class="card-surface p-4 flex flex-col justify-between gap-2">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
              <Wallet class="w-3.5 h-3.5 text-emerald-500" />
              <span>Вільно прямо зараз</span>
            </div>
            <div class="text-2xl font-bold mt-1 tabular-nums text-emerald-600 dark:text-emerald-400">
              {{ formatMoney(currentFreeCashUah, 'UAH', { decimals: 0 }) }}
            </div>
          </div>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 shrink-0">
            На руках сьогодні
          </span>
        </div>

        <div class="text-[11px] text-slate-500 dark:text-zinc-400">
          <template v-if="nextGuaranteedIncome">
            Після резерву на життя і термінові справи до «{{ nextGuaranteedIncome.title }}» ({{ formatDateUk(nextGuaranteedIncome.expected_date) }})
          </template>
          <template v-else>
            Власні кошти після бази на життя, боргів і 🔴🟠🟡 плану до кінця місяця
          </template>
        </div>
      </div>

      <div class="card-surface p-4 flex flex-col justify-between gap-2">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
              <TrendingUp class="w-3.5 h-3.5 text-indigo-500" />
              <span>Прогноз на кінець місяця</span>
            </div>
            <div class="text-2xl font-bold mt-1 tabular-nums text-indigo-600 dark:text-indigo-400">
              {{ formatMoney(projectedFreeCashUah, 'UAH', { decimals: 0 }) }}
            </div>
          </div>
          <span
            v-if="unreceivedExpectedUah > 0"
            class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/15 text-sky-700 dark:text-sky-300 shrink-0 tabular-nums"
          >
            +{{ formatMoney(unreceivedExpectedUah, 'UAH', { decimals: 0 }) }} бонус?
          </span>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
          <span>
            З урахуванням {{ formatMoney(unreceivedGuaranteedUah, 'UAH', { decimals: 0 }) }} гарантованих доходів і 🔴🟠🟡 ({{ formatMoney(unpaidRequiredUah, 'UAH', { decimals: 0 }) }})
          </span>
          <button
            type="button"
            class="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
            @click="askFromAnywhere('Склади спокійний план по датах на цей місяць з урахуванням очікуваних доходів: коли і на що краще витратити залишок (борги, необовʼязкові плани, хотілки)?')"
          >
            <MessageCircle class="w-3.5 h-3.5" />
            <span>План від ШІ →</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Expected Incomes Block -->
    <div class="card-surface overflow-hidden">
      <div
        role="button"
        tabindex="0"
        class="px-4 py-3 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-zinc-800/30 transition"
        @click="incomesCollapsed = !incomesCollapsed"
      >
        <div class="flex items-center gap-2 min-w-0">
          <CalendarCheck2 class="w-4 h-4 text-emerald-500 shrink-0" />
          <span class="font-semibold text-sm truncate">Очікувані надходження</span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
            {{ monthIncomes.length }}
          </span>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <span class="text-xs sm:text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            +{{ formatMoney(unreceivedGuaranteedUah, 'UAH', { decimals: 0 }) }}
          </span>
          <span
            v-if="unreceivedExpectedUah > 0"
            class="hidden sm:inline text-[11px] font-medium text-sky-600 dark:text-sky-400 tabular-nums"
          >
            (+{{ formatMoney(unreceivedExpectedUah, 'UAH', { decimals: 0 }) }} очік.)
          </span>
          <button
            type="button"
            class="p-1 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800"
            title="Додати очікуваний дохід"
            @click.stop="openAddIncome"
          >
            <Plus class="w-4 h-4" />
          </button>
          <ChevronDown v-if="incomesCollapsed" class="w-4 h-4 text-slate-400" />
          <ChevronUp v-else class="w-4 h-4 text-slate-400" />
        </div>
      </div>

      <div v-if="!incomesCollapsed" class="border-t border-slate-100 dark:border-zinc-800">
        <div v-if="monthIncomes.length === 0" class="px-4 py-3.5 text-xs text-slate-400 flex items-center justify-between gap-2">
          <span>Додай аванс, зарплату або фріланс — щоб ШІ вмів планувати покупки та погашення по датах</span>
          <button type="button" class="text-emerald-600 dark:text-emerald-400 font-medium shrink-0" @click="openAddIncome">
            + Додати дохід
          </button>
        </div>

        <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
          <li
            v-for="inc in monthIncomes"
            :key="inc.id"
            class="px-4 py-3 flex items-center justify-between gap-2.5"
            :class="inc.is_received ? 'opacity-55' : ''"
          >
            <label class="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
              <input
                type="checkbox"
                :checked="inc.is_received"
                class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                @change="store.togglePlannedIncomeReceived(inc)"
              >
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-sm font-medium truncate" :class="inc.is_received ? 'line-through text-slate-400' : ''">
                    {{ inc.title }}
                  </span>
                  <span
                    class="px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0"
                    :class="
                      inc.certainty === 'guaranteed'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                    "
                  >
                    {{ inc.certainty === 'guaranteed' ? 'Гарантований' : 'Очікуваний' }}
                  </span>
                </div>
                <div class="text-[11px] text-slate-400 mt-0.5">
                  <span v-if="inc.is_received" class="text-emerald-600 dark:text-emerald-400">
                    Отримано (не дублюється у прогнозі) ·
                  </span>
                  {{ formatDateUk(inc.expected_date) }}
                </div>
              </div>
            </label>

            <div class="flex items-center gap-1.5 shrink-0">
              <div class="text-right mr-1">
                <div
                  class="font-semibold text-sm tabular-nums"
                  :class="inc.certainty === 'guaranteed' ? 'text-emerald-600 dark:text-emerald-400' : 'text-sky-600 dark:text-sky-400'"
                >
                  +{{ formatMoney(inc.amount, inc.currency, { decimals: inc.currency === 'UAH' ? 0 : 2 }) }}
                </div>
                <div v-if="inc.currency !== 'UAH'" class="text-[10px] text-slate-400 tabular-nums">
                  ≈ {{ formatMoney(toUah(inc.amount, inc.currency), 'UAH', { decimals: 0 }) }}
                </div>
              </div>
              <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="openEditIncome(inc)">
                <Pencil class="w-3.5 h-3.5" />
              </button>
              <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-500" @click="store.deletePlannedIncome(inc.id)">
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <!-- Compact Wish/Optional Queue Hint (plain human text when projected free cash is 0) -->
    <div
      v-if="unpaidOptionalUah + unpaidWantUah > 0"
      class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border text-xs"
      :class="
        projectedFreeCashUah > 0
          ? 'bg-purple-50/70 dark:bg-purple-950/20 border-purple-200/60 dark:border-purple-900/40'
          : 'bg-slate-50/90 dark:bg-zinc-900/70 border-slate-200/80 dark:border-zinc-800'
      "
    >
      <span class="text-slate-600 dark:text-zinc-300 tabular-nums">
        Черга:
        <strong>⚪ {{ formatMoney(unpaidOptionalUah, 'UAH', { decimals: 0 }) }}</strong>
        →
        <strong :class="projectedFreeCashUah > 0 ? 'text-purple-700 dark:text-purple-300' : ''">
          💜 {{ formatMoney(unpaidWantUah, 'UAH', { decimals: 0 }) }}
        </strong>
      </span>
      <span v-if="projectedFreeCashUah > 0" class="text-[11px] text-purple-700 dark:text-purple-300 font-medium tabular-nums">
        Прогноз покриття: {{ formatMoney(projectedFreeCashUah, 'UAH', { decimals: 0 }) }}
        <template v-if="projectedFreeCashUah >= unpaidOptionalUah + unpaidWantUah"> · вистачає на все</template>
      </span>
      <span v-else class="text-[11px] text-slate-500 dark:text-zinc-400">
        Вільних грошей на чергу зараз немає (0 ₴)
      </span>
    </div>

    <!-- 5 Collapsible Priority Groups -->
    <div class="space-y-3">
      <div
        v-for="group in grouped"
        :key="group.meta.key"
        class="card-surface overflow-hidden"
      >
        <div
          role="button"
          tabindex="0"
          class="px-4 py-3 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-zinc-800/30 transition"
          @click="collapsed[group.meta.key] = !collapsed[group.meta.key]"
        >
          <div class="flex items-center gap-2 min-w-0">
            <span class="text-sm shrink-0">{{ group.meta.emoji }}</span>
            <span class="font-semibold text-sm truncate">{{ group.meta.label }}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0" :class="group.meta.badgeClass">
              {{ group.count }}
            </span>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <div class="flex flex-col items-end">
              <div class="flex items-center gap-1.5 flex-wrap justify-end">
                <span
                  v-if="group.overspentUah > 0"
                  class="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 tabular-nums"
                  title="Загальна перевитрата по конвертах у цій групі"
                >
                  Перевитрата +{{ formatMoney(group.overspentUah, 'UAH', { decimals: 0 }) }}
                </span>
                <span class="text-xs sm:text-sm font-bold tabular-nums">
                  {{ formatMoney(group.unpaidUah, 'UAH', { decimals: 0 }) }}
                </span>
              </div>
              <div
                v-if="group.spentUah > 0"
                class="text-[10px] text-slate-400 dark:text-zinc-500 tabular-nums leading-tight"
              >
                залишок · витрачено {{ formatMoney(group.spentUah, 'UAH', { decimals: 0 }) }}
              </div>
            </div>
            <button
              v-if="activeWishlistItems.length > 0 && group.meta.key !== 'critical'"
              type="button"
              class="p-1 rounded-lg text-slate-400 hover:text-purple-500 hover:bg-slate-100 dark:hover:bg-zinc-800"
              title="Додати з віш-ліста в цю групу"
              @click.stop="openWishPicker(group.meta.key)"
            >
              <Gift class="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              class="p-1 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800"
              title="Додати в цю групу"
              @click.stop="openAddExpense(group.meta.key)"
            >
              <Plus class="w-4 h-4" />
            </button>
            <ChevronDown v-if="collapsed[group.meta.key]" class="w-4 h-4 text-slate-400" />
            <ChevronUp v-else class="w-4 h-4 text-slate-400" />
          </div>
        </div>

        <div v-if="!collapsed[group.meta.key]" class="border-t border-slate-100 dark:border-zinc-800">
          <div v-if="group.count === 0" class="px-4 py-3 text-xs text-slate-400 flex items-center justify-between">
            <span>{{ group.meta.shortDesc }}</span>
            <button type="button" class="text-emerald-600 dark:text-emerald-400 font-medium" @click="openAddExpense(group.meta.key)">
              + Додати
            </button>
          </div>

          <!-- Sub-filter in 🔴 Критичні to separate One-off Urgent tasks from Monthly Fixed Base -->
          <div
            v-if="group.meta.key === 'critical' && group.items.length > 0 && group.recurringBills.length > 0"
            class="px-4 py-2 bg-slate-50/70 dark:bg-zinc-950/40 border-b border-slate-100 dark:border-zinc-800 flex flex-wrap items-center gap-1.5"
          >
            <button
              v-for="tab in ([
                { k: 'all', l: `Усі (${group.count})` },
                { k: 'oneoff', l: `Термінові разові (${group.items.length})` },
                { k: 'recurring', l: `Щомісячна база (${group.recurringBills.length})` },
              ] as const)"
              :key="tab.k"
              type="button"
              class="px-2.5 py-1 rounded-lg text-[11px] font-medium border transition"
              :class="
                criticalFilter === tab.k
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                  : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:border-slate-400'
              "
              @click="criticalFilter = tab.k"
            >
              {{ tab.l }}
            </button>
          </div>

          <ul v-if="group.count > 0" class="divide-y divide-slate-100 dark:divide-zinc-800">
            <!-- Section label for One-off Urgent items inside 🔴 Критичні -->
            <li
              v-if="group.meta.key === 'critical' && group.items.length > 0 && group.recurringBills.length > 0 && criticalFilter === 'all'"
              class="px-4 py-1.5 bg-rose-50/50 dark:bg-rose-950/20 text-[10px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400"
            >
              Термінові разові справи
            </li>

            <!-- Planned items FIRST (so urgent one-off tasks in 🔴 Критичні stand out above fixed bills) -->
            <template v-if="group.meta.key !== 'critical' || criticalFilter !== 'recurring'">
              <li
                v-for="item in group.items"
                :key="item.id"
                class="px-4 py-3 space-y-2.5"
                :class="item.is_paid ? 'opacity-65' : ''"
              >
                <div class="flex items-center justify-between gap-2.5">
                  <label
                    class="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                    :title="item.is_paid ? 'Відновити пункт плану' : 'Закрити конверт достроково (звільнити залишок)'"
                  >
                    <input
                      type="checkbox"
                      :checked="item.is_paid"
                      :title="item.is_paid ? 'Відновити пункт плану' : 'Закрити конверт достроково (звільнити залишок)'"
                      class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                      @change="store.togglePlannedPaid(item)"
                    >
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-sm font-medium truncate" :class="item.is_paid ? 'line-through text-slate-400' : ''">
                          {{ item.title }}
                        </span>
                        <span
                          v-if="group.meta.key === 'critical' && !item.is_paid"
                          class="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 shrink-0"
                        >
                          Терміново
                        </span>
                        <span
                          v-if="item.wishlist_item_id"
                          class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-purple-500/15 text-purple-700 dark:text-purple-300 shrink-0"
                        >
                          <Gift class="w-2.5 h-2.5" />
                          <span>Віш-ліст</span>
                        </span>
                        <a
                          v-if="safeHttpUrl(getWishlistItemById(item.wishlist_item_id)?.url)"
                          :href="safeHttpUrl(getWishlistItemById(item.wishlist_item_id)?.url)!"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="p-0.5 text-slate-400 hover:text-emerald-500 shrink-0"
                          title="Відкрити посилання товару"
                          @click.stop
                        >
                          <ExternalLink class="w-3 h-3" />
                        </a>
                        <span
                          v-if="getEnvelope(item).linkedTag"
                          class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0"
                          :class="tagBadgeClass(getEnvelope(item).linkedTag!)"
                          :title="
                            getEnvelope(item).linkedTagMode === 'since' && getEnvelope(item).linkedTagSinceDate
                              ? `Рахує лише нові витрати з ${formatDateUk(getEnvelope(item).linkedTagSinceDate!)}`
                              : getEnvelope(item).linkedTagMode === 'label'
                                ? 'Візуальна мітка (чеки додаються вручну)'
                                : 'Авто-конверт за весь місяць'
                          "
                        >
                          <Tag class="w-2.5 h-2.5" />
                          <span>{{ getEnvelope(item).linkedTag }}</span>
                          <span
                            v-if="getEnvelope(item).linkedTagMode === 'since' && getEnvelope(item).linkedTagSinceDate"
                            class="opacity-75 font-normal"
                          >
                            · з {{ formatDateUk(getEnvelope(item).linkedTagSinceDate!) }}
                          </span>
                        </span>
                      </div>
                      <div v-if="item.is_paid" class="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                        Закрито (залишок звільнено)
                      </div>
                    </div>
                  </label>

                  <div class="flex items-center gap-1.5 shrink-0">
                    <div class="text-right mr-1">
                      <div class="font-semibold text-sm tabular-nums">
                        {{ formatMoney(item.amount, item.currency, { decimals: item.currency === 'UAH' ? 0 : 2 }) }}
                      </div>
                      <div v-if="item.currency !== 'UAH'" class="text-[10px] text-slate-400 tabular-nums">
                        ≈ {{ formatMoney(toUah(item.amount, item.currency), 'UAH', { decimals: 0 }) }}
                      </div>
                    </div>
                    <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="openEditExpense(item)">
                      <Pencil class="w-3.5 h-3.5" />
                    </button>
                    <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-500" @click="store.deletePlannedExpense(item.id)">
                      <Trash2 class="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <!-- Envelope progress bar & remaining/overspent badges -->
                <div
                  v-if="getEnvelope(item).isEnvelope"
                  class="pl-6 space-y-2"
                >
                  <div class="h-1.5 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      class="h-full rounded-full transition-all duration-300"
                      :class="
                        getEnvelope(item).overspentUah > 0
                          ? 'bg-rose-500'
                          : getEnvelope(item).progressPct >= 85
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                      "
                      :style="{ width: `${getEnvelope(item).progressPct}%` }"
                    />
                  </div>

                  <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                    <span class="text-slate-500 dark:text-zinc-400">
                      Витрачено:
                      <strong class="text-slate-700 dark:text-zinc-200">{{ formatMoney(getEnvelope(item).spentUah, 'UAH', { decimals: 0 }) }}</strong>
                      із {{ formatMoney(getEnvelope(item).limitUah, 'UAH', { decimals: 0 }) }}
                    </span>

                    <div class="flex items-center gap-1.5">
                      <span
                        v-if="getEnvelope(item).overspentUah > 0"
                        class="px-2 py-0.5 rounded-md font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300"
                      >
                        Перевитрата: +{{ formatMoney(getEnvelope(item).overspentUah, 'UAH', { decimals: 0 }) }}
                      </span>
                      <span
                        v-else-if="item.is_paid"
                        class="px-2 py-0.5 rounded-md font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      >
                        Конверт закрито
                      </span>
                      <span
                        v-else
                        class="px-2 py-0.5 rounded-md font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      >
                        Залишилось: {{ formatMoney(getEnvelope(item).remainingUah, 'UAH', { decimals: 0 }) }}
                      </span>

                      <button
                        v-if="getEnvelope(item).transactions.length > 0"
                        type="button"
                        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200/80 dark:hover:bg-zinc-700 transition"
                        @click="expandedEnvelopes[item.id] = !expandedEnvelopes[item.id]"
                      >
                        <Receipt class="w-3 h-3" />
                        <span>Чеки ({{ getEnvelope(item).transactions.length }})</span>
                        <ChevronUp v-if="expandedEnvelopes[item.id]" class="w-3 h-3" />
                        <ChevronDown v-else class="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <!-- Expandable Linked Transactions List -->
                  <div
                    v-if="expandedEnvelopes[item.id] && getEnvelope(item).transactions.length > 0"
                    class="rounded-xl border border-slate-200/70 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 divide-y divide-slate-200/60 dark:divide-zinc-800/80 overflow-hidden"
                  >
                    <div
                      v-for="tx in getEnvelope(item).transactions"
                      :key="tx.id"
                      class="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="font-medium text-slate-700 dark:text-zinc-200 truncate">{{ tx.title }}</span>
                          <span
                            class="px-1.5 py-0.5 rounded text-[9px] font-semibold shrink-0"
                            :class="
                              tx.matchedBy === 'direct'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                : 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                            "
                          >
                            {{ tx.matchedBy === 'direct' ? 'вручну' : 'за тегом' }}
                          </span>
                        </div>
                        <div class="text-[10px] text-slate-400 truncate mt-0.5">
                          {{ formatDateUk(tx.occurred_at) }}
                          <span v-if="tx.description && tx.description !== tx.title"> · {{ tx.description }}</span>
                        </div>
                      </div>

                      <div class="flex items-center gap-1.5 shrink-0">
                        <div class="text-right tabular-nums">
                          <div class="font-semibold text-slate-700 dark:text-zinc-200">
                            {{ formatMoney(tx.amount, tx.currency, { decimals: tx.currency === 'UAH' ? 0 : 2 }) }}
                          </div>
                          <div v-if="tx.currency !== 'UAH'" class="text-[10px] text-slate-400">
                            ≈ {{ formatMoney(tx.amountUah, 'UAH', { decimals: 0 }) }}
                          </div>
                        </div>
                        <button
                          v-if="tx.matchedBy === 'direct'"
                          type="button"
                          class="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                          title="Відв'язати чек від цього конверта"
                          @click="unlinkTransactionFromEnvelope(tx.id)"
                        >
                          <Unlink class="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </li>
            </template>

            <!-- Section label for Monthly Fixed Base inside 🔴 Критичні -->
            <li
              v-if="group.meta.key === 'critical' && group.items.length > 0 && group.recurringBills.length > 0 && criticalFilter === 'all'"
              class="px-4 py-1.5 bg-cyan-50/50 dark:bg-cyan-950/20 text-[10px] font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-400"
            >
              Регулярна щомісячна база
            </li>

            <!-- Auto-carried mandatory monthly bills (only inside 🔴 Критичні) -->
            <template v-if="group.meta.key === 'critical' && criticalFilter !== 'oneoff'">
              <li
                v-for="bill in group.recurringBills"
                :key="`bill-${bill.id}`"
                class="px-4 py-3 flex items-center justify-between gap-2.5"
                :class="isKeyPaid(selectedMonth, `bill:${bill.id}`) ? 'opacity-55' : ''"
              >
                <label class="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    :checked="isKeyPaid(selectedMonth, `bill:${bill.id}`)"
                    class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                    @change="toggleKeyPaid(selectedMonth, `bill:${bill.id}`)"
                  >
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span
                        class="text-sm font-medium truncate"
                        :class="isKeyPaid(selectedMonth, `bill:${bill.id}`) ? 'line-through text-slate-400' : ''"
                      >
                        {{ bill.name }}
                      </span>
                      <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 shrink-0">
                        <Repeat class="w-2.5 h-2.5" />
                        <span>Щомісячно · до {{ bill.due_day }}-го</span>
                      </span>
                    </div>
                    <div v-if="isKeyPaid(selectedMonth, `bill:${bill.id}`)" class="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                      Оплачено в цьому місяці (синхронізовано з Боргами)
                    </div>
                  </div>
                </label>

                <div class="flex items-center gap-1.5 shrink-0">
                  <div class="text-right mr-1">
                    <div class="font-semibold text-sm tabular-nums">
                      {{ formatMoney(bill.amount, bill.currency, { decimals: bill.currency === 'UAH' ? 0 : 2 }) }}
                    </div>
                    <div v-if="bill.currency !== 'UAH'" class="text-[10px] text-slate-400 tabular-nums">
                      ≈ {{ formatMoney(toUah(bill.amount, bill.currency), 'UAH', { decimals: 0 }) }}
                    </div>
                  </div>
                  <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="openEditBill(bill)">
                    <Pencil class="w-3.5 h-3.5" />
                  </button>
                  <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-500" @click="store.deleteRecurringBill(bill.id)">
                    <Trash2 class="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            </template>
          </ul>
        </div>
      </div>
    </div>

    <PlanPlannedExpenseModal
      :open="expenseModalOpen"
      :month="selectedMonth"
      :item="editingExpense"
      :default-priority="defaultPriority"
      @close="expenseModalOpen = false"
    />

    <PlanPlannedIncomeModal
      :open="incomeModalOpen"
      :month="selectedMonth"
      :item="editingIncome"
      @close="incomeModalOpen = false"
    />

    <DebtsRecurringBillFormModal
      :open="billModalOpen"
      :bill="editingBill"
      @close="billModalOpen = false"
    />

    <!-- Quick Wishlist -> Plan Picker Modal -->
    <Teleport to="body">
      <div
        v-if="wishPickerOpen"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm py-4"
        @click.self="wishPickerOpen = false"
      >
        <div class="w-full max-w-md mx-4 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 p-6 max-h-[88dvh] overflow-y-auto shadow-2xl space-y-4">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <h3 class="font-bold text-base truncate">Додати з віш-ліста в план</h3>
              <p class="text-xs text-slate-500 dark:text-zinc-400 capitalize">
                Місяць: {{ monthLabel }} · товари залишаться у віш-лісті
              </p>
            </div>
            <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0" @click="wishPickerOpen = false">
              <X class="w-5 h-5" />
            </button>
          </div>

          <!-- Priority Bucket Selector -->
          <div class="space-y-1.5">
            <div class="text-xs font-medium text-slate-500 dark:text-zinc-400">Куди додати за важливістю:</div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="p in PLANNED_PRIORITIES"
                :key="p.key"
                type="button"
                class="px-2.5 py-1.5 rounded-xl text-xs font-medium border transition"
                :class="
                  wishPickerPriority === p.key
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                    : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-emerald-400'
                "
                @click="wishPickerPriority = p.key"
              >
                {{ p.emoji }} {{ p.label }}
              </button>
            </div>
          </div>

          <!-- Active Wishlist Items -->
          <div v-if="activeWishlistItems.length === 0" class="py-6 text-center text-xs text-slate-500">
            Активних бажань у віш-лісті поки немає.
          </div>

          <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200/70 dark:border-zinc-800 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
            <li
              v-for="wish in activeWishlistItems"
              :key="wish.id"
              class="px-3.5 py-2.5 flex items-center justify-between gap-2.5"
            >
              <div class="min-w-0 flex-1">
                <div class="text-xs sm:text-sm font-medium truncate">{{ wish.title }}</div>
                <div class="text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums mt-0.5 flex items-center gap-1.5 flex-wrap">
                  <span>{{ formatMoney(wish.price, wish.currency, { decimals: wish.currency === 'UAH' ? 0 : 2 }) }}</span>
                  <span
                    v-if="getLinkedPlanForWishlist(wish.id)"
                    class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-500/15 text-purple-700 dark:text-purple-300"
                  >
                    уже в плані ({{ getLinkedPlanForWishlist(wish.id)!.month }})
                  </span>
                </div>
              </div>

              <button
                type="button"
                class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 transition shrink-0"
                :disabled="wishPickingId === wish.id"
                @click="addWishlistItemToPlan(wish)"
              >
                {{ wishPickingId === wish.id ? '...' : getLinkedPlanForWishlist(wish.id) ? 'Оновити' : '+ У план' }}
              </button>
            </li>
          </ul>

          <div class="flex items-center justify-between pt-1">
            <NuxtLink to="/wishlist" class="text-xs font-medium text-purple-600 dark:text-purple-400 hover:underline">
              Відкрити весь віш-ліст →
            </NuxtLink>
            <button type="button" class="btn-secondary text-xs py-2" @click="wishPickerOpen = false">
              Готово
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
