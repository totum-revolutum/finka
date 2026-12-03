<script setup lang="ts">
import {
  Calendar,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  ListChecks,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-vue-next'
import type { WeeklyReport } from '~/types/finance'
import {
  formatDateUk,
  formatMoney,
  formatNumbersInText,
  formatWeekLabel,
  getRecentWeeks,
  toIsoDateOnly,
} from '~/utils/format'
import {
  buildWeekPayments,
  getWeekStatusInfo,
  type WeekPaymentBadge,
  type WeekPaymentItem,
} from '~/utils/weeklyPayments'

const BULK_PURCHASE_THRESHOLD_UAH = 3000
const LOCAL_PAID_STORAGE_KEY = 'finka-weekly-paid-v1'

const store = useFinanceStore()
const { toUah, txToUah } = useRates()
const weeks = getRecentWeeks(6)

const selectedWeekStart = ref<string>(weeks[0].start)
const generating = ref(false)
const errMsg = ref<string | null>(null)

// Local paid toggles per week for recurring bills / installments / credit-card dates
const localPaidByWeek = ref<Record<string, string[]>>({})

onMounted(() => {
  try {
    const raw = localStorage.getItem(LOCAL_PAID_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        localPaidByWeek.value = parsed
      }
    }
  }
  catch {
    // ignore storage errors
  }
})

function persistLocalPaid() {
  try {
    localStorage.setItem(LOCAL_PAID_STORAGE_KEY, JSON.stringify(localPaidByWeek.value))
  }
  catch {
    // ignore storage errors
  }
}

const selectedWeek = computed(() =>
  weeks.find(w => w.start === selectedWeekStart.value) || weeks[0],
)

const activeReport = computed<WeeklyReport | null>(() =>
  store.weeklyReports.value.find(r => r.week_start === selectedWeekStart.value) || null,
)

const weekStatusInfo = computed(() =>
  getWeekStatusInfo(selectedWeek.value.start, selectedWeek.value.end, toIsoDateOnly(new Date())),
)

// Live spending split for selected week (everyday <= 3 000 UAH vs bulk purchases > 3 000 UAH)
const weekSpending = computed(() => {
  const startMs = new Date(`${selectedWeek.value.start}T00:00:00`).getTime()
  const endMs = new Date(`${selectedWeek.value.end}T23:59:59.999`).getTime()

  let totalUah = 0
  let dailyUah = 0
  let bulkUah = 0
  let txCount = 0

  for (const tx of store.transactions.value) {
    if (tx.type !== 'expense') continue
    const ms = new Date(tx.occurred_at).getTime()
    if (ms < startMs || ms > endMs) continue
    const val = txToUah(tx)
    totalUah += val
    txCount += 1
    if (val > BULK_PURCHASE_THRESHOLD_UAH) {
      bulkUah += val
    }
    else {
      dailyUah += val
    }
  }

  // Fallback to saved report total if transactions list didn't contain older weeks
  if (txCount === 0 && activeReport.value && activeReport.value.total_expense_uah > 0) {
    totalUah = activeReport.value.total_expense_uah
    dailyUah = totalUah
  }

  return {
    totalUah: Math.round(totalUah),
    dailyUah: Math.round(dailyUah),
    bulkUah: Math.round(bulkUah),
  }
})

// Weekly Safe-to-Spend limit & remaining budget
const weeklyBudgetUah = computed(() => {
  const savedWeekly = Number(store.settings.value.weekly_budget_uah) || 0
  if (savedWeekly > 0) return Math.round(savedWeekly)
  const savedMonthly = Number(store.settings.value.monthly_budget_uah) || 15000
  return Math.round(savedMonthly / 4.33)
})

const budgetRemainingUah = computed(() =>
  Math.round(weeklyBudgetUah.value - weekSpending.value.totalUah),
)

const safePerDayUntilSunday = computed(() => {
  if (weekStatusInfo.value.daysRemainingToSunday <= 0 || budgetRemainingUah.value <= 0) return 0
  return Math.round(budgetRemainingUah.value / weekStatusInfo.value.daysRemainingToSunday)
})

// Expected payments falling in the selected week
const currentWeekLocalPaidSet = computed(() =>
  new Set<string>(localPaidByWeek.value[selectedWeek.value.start] || []),
)

const weekPayments = computed<WeekPaymentItem[]>(() =>
  buildWeekPayments({
    weekStart: selectedWeek.value.start,
    weekEnd: selectedWeek.value.end,
    recurringBills: store.recurringBills.value,
    installments: store.installments.value,
    accounts: store.accounts.value,
    plannedExpenses: store.plannedExpenses.value,
    toUah,
    localPaidKeys: currentWeekLocalPaidSet.value,
  }),
)

const unpaidWeekPayments = computed(() => weekPayments.value.filter(p => !p.isPaid))
const unpaidPaymentsTotalUah = computed(() =>
  unpaidWeekPayments.value.reduce((sum, p) => sum + p.amountUah, 0),
)

function pluralizePaymentsUk(count: number, totalCount: number): string {
  if (count === 0) {
    return totalCount > 0 ? 'Усі платежі тижня закрито' : 'Немає платежів на тиждень'
  }
  const suffix = weekStatusInfo.value.weekStatus === 'in_progress' ? 'до неділі' : 'не закрито'
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return `${count} платіж ${suffix}`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} платежі ${suffix}`
  return `${count} платежів ${suffix}`
}

async function toggleWeekPaymentPaid(item: WeekPaymentItem) {
  if (item.source === 'planned_expense' && item.plannedExpense) {
    await store.togglePlannedPaid(item.plannedExpense)
    return
  }

  const weekKey = selectedWeek.value.start
  const current = new Set(localPaidByWeek.value[weekKey] || [])
  if (current.has(item.key)) {
    current.delete(item.key)
  }
  else {
    current.add(item.key)
  }
  localPaidByWeek.value = {
    ...localPaidByWeek.value,
    [weekKey]: Array.from(current),
  }
  persistLocalPaid()
}

function badgeClass(badge: WeekPaymentBadge): string {
  switch (badge) {
    case 'Критичний':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
    case 'Дуже важливий':
      return 'bg-orange-500/15 text-orange-700 dark:text-orange-300'
    case 'Важливий':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
    case 'Підписка':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
    case 'Борг':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
  }
}

const formattedSummary = computed(() =>
  formatNumbersInText(activeReport.value?.ai_summary || ''),
)

const formattedCardControl = computed(() =>
  (activeReport.value?.ai_overspending_notes || [])
    .map(n => formatNumbersInText(String(n || '').trim()))
    .filter(Boolean),
)

const formattedActionPlan = computed(() =>
  (activeReport.value?.ai_tips || [])
    .slice(0, 3)
    .map(t => formatNumbersInText(String(t || '').trim()))
    .filter(Boolean),
)

const hasCreditWarning = computed(() =>
  formattedCardControl.value.some(text =>
    /під відсоток|кредитк|кредитн/i.test(text)
    && !/не було|без нарощування|власними коштами|власними грошима/i.test(text),
  ),
)

async function generateDigest() {
  generating.value = true
  errMsg.value = null
  try {
    const saved = await $fetch<WeeklyReport>('/api/reports/weekly', {
      method: 'POST',
      body: {
        weekStart: selectedWeek.value.start,
        weekEnd: selectedWeek.value.end,
        localPaidKeys: Array.from(currentWeekLocalPaidSet.value),
      },
    })

    const normalized: WeeklyReport = {
      ...saved,
      total_expense_uah: Number(saved.total_expense_uah),
      total_income_uah: Number(saved.total_income_uah),
      prev_week_expense_uah: Number(saved.prev_week_expense_uah),
      delta_uah: Number(saved.delta_uah),
      delta_pct: saved.delta_pct != null ? Number(saved.delta_pct) : null,
    }

    const idx = store.weeklyReports.value.findIndex(r => r.week_start === normalized.week_start)
    if (idx !== -1) {
      store.weeklyReports.value[idx] = normalized
    }
    else {
      store.weeklyReports.value.unshift(normalized)
    }
  }
  catch (err: any) {
    errMsg.value = err?.data?.message || err?.data?.statusMessage || err?.message || 'Не вдалося згенерувати тижневий звіт'
  }
  finally {
    generating.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <!-- Header & Week Picker -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div class="flex items-center gap-2 flex-wrap">
          <h1 class="text-xl sm:text-2xl font-bold tracking-tight">Підсумки тижня (ШІ-дайджест)</h1>
          <span
            class="px-2 py-0.5 rounded-full text-[11px] font-semibold"
            :class="
              weekStatusInfo.weekStatus === 'in_progress'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-200/80 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
            "
          >
            {{ weekStatusInfo.weekStatus === 'in_progress' ? `Триває (${weekStatusInfo.daysElapsed} з 7 дн.)` : 'Завершено' }}
          </span>
        </div>
        <p class="text-xs sm:text-sm text-slate-500 dark:text-zinc-400">
          Контроль бюджету поточного тижня, найближчі платежі та перевірка карток
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <div class="relative">
          <Calendar class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select v-model="selectedWeekStart" class="input-base pl-9 pr-8 text-xs sm:text-sm w-auto">
            <option v-for="w in weeks" :key="w.start" :value="w.start">
              {{ w.label }}
            </option>
          </select>
        </div>

        <button type="button" class="btn-primary text-xs sm:text-sm" :disabled="generating" @click="generateDigest">
          <Loader2 v-if="generating" class="w-4 h-4 animate-spin" />
          <RefreshCw v-else-if="activeReport" class="w-4 h-4" />
          <Sparkles v-else class="w-4 h-4" />
          <span>{{ generating ? 'Аналізую...' : activeReport ? 'Оновити звіт' : 'Згенерувати ШІ-звіт' }}</span>
        </button>
      </div>
    </div>

    <div
      v-if="errMsg"
      class="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm"
    >
      {{ errMsg }}
    </div>

    <!-- 3 Practical Weekly KPI Cards -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
      <!-- 1. Spent this week (Everyday vs Bulk purchases) -->
      <div class="card-surface p-4">
        <div class="text-xs text-slate-500 dark:text-zinc-400">Витрачено за тиждень</div>
        <div class="text-2xl font-bold mt-1 tabular-nums">
          {{ formatMoney(weekSpending.totalUah, 'UAH', { decimals: 0 }) }}
        </div>
        <div class="text-xs text-slate-500 dark:text-zinc-400 mt-1 tabular-nums">
          Щоденні: {{ formatMoney(weekSpending.dailyUah, 'UAH', { decimals: 0 }) }}
          <template v-if="weekSpending.bulkUah > 0">
            • Великі закупівлі: {{ formatMoney(weekSpending.bulkUah, 'UAH', { decimals: 0 }) }}
          </template>
        </div>
      </div>

      <!-- 2. Remaining weekly Safe-to-Spend budget -->
      <div class="card-surface p-4">
        <div class="text-xs text-slate-500 dark:text-zinc-400">Залишок бюджету тижня</div>
        <div
          class="text-2xl font-bold mt-1 tabular-nums"
          :class="budgetRemainingUah >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'"
        >
          {{ budgetRemainingUah >= 0 ? formatMoney(budgetRemainingUah, 'UAH', { decimals: 0 }) : `−${formatMoney(Math.abs(budgetRemainingUah), 'UAH', { decimals: 0 })}` }}
        </div>
        <div class="text-xs text-slate-500 dark:text-zinc-400 mt-1 tabular-nums">
          <template v-if="weekStatusInfo.weekStatus === 'in_progress'">
            <template v-if="budgetRemainingUah >= 0">
              Залишилось {{ formatMoney(budgetRemainingUah, 'UAH', { decimals: 0 }) }} • ~{{ formatMoney(safePerDayUntilSunday, 'UAH', { decimals: 0 }) }}/день ще {{ weekStatusInfo.daysRemainingToSunday }} дн.
            </template>
            <template v-else>
              Перевитрата ліміту {{ formatMoney(weeklyBudgetUah, 'UAH', { decimals: 0 }) }} • ще {{ weekStatusInfo.daysRemainingToSunday }} дн.
            </template>
          </template>
          <template v-else>
            <template v-if="budgetRemainingUah >= 0">
              Вклалися в ліміт (+{{ formatMoney(budgetRemainingUah, 'UAH', { decimals: 0 }) }})
            </template>
            <template v-else>
              Перевитрата на {{ formatMoney(Math.abs(budgetRemainingUah), 'UAH', { decimals: 0 }) }}
            </template>
          </template>
        </div>
      </div>

      <!-- 3. Upcoming unpaid payments this week -->
      <div class="card-surface p-4">
        <div class="text-xs text-slate-500 dark:text-zinc-400">Очікують оплати цього тижня</div>
        <div
          class="text-2xl font-bold mt-1 tabular-nums"
          :class="unpaidPaymentsTotalUah > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'"
        >
          {{ formatMoney(unpaidPaymentsTotalUah, 'UAH', { decimals: 0 }) }}
        </div>
        <div class="text-xs text-slate-500 dark:text-zinc-400 mt-1">
          {{ pluralizePaymentsUk(unpaidWeekPayments.length, weekPayments.length) }}
        </div>
      </div>
    </div>

    <!-- Expected Payments This Week Block -->
    <div class="card-surface overflow-hidden">
      <div class="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800">
        <div class="flex items-center gap-2 min-w-0">
          <CalendarClock class="w-4 h-4 text-amber-500 shrink-0" />
          <h2 class="font-semibold text-sm truncate">Очікувані платежі тижня</h2>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 shrink-0">
            {{ unpaidWeekPayments.length }} / {{ weekPayments.length }}
          </span>
        </div>
        <NuxtLink to="/plan" class="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline shrink-0">
          План місяця →
        </NuxtLink>
      </div>

      <div
        v-if="weekPayments.length === 0"
        class="px-5 py-4 text-xs sm:text-sm text-slate-500 dark:text-zinc-400 flex items-center gap-2"
      >
        <CheckCircle2 class="w-4 h-4 text-emerald-500 shrink-0" />
        <span>Обов'язкових платежів на цей тиждень немає</span>
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
        <li
          v-for="item in weekPayments"
          :key="item.key"
          class="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 transition"
          :class="item.isPaid ? 'opacity-55' : ''"
        >
          <label class="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
            <input
              type="checkbox"
              :checked="item.isPaid"
              class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
              @change="toggleWeekPaymentPaid(item)"
            >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="text-sm font-medium truncate" :class="item.isPaid ? 'line-through text-slate-400' : ''">
                  {{ item.title }}
                </span>
                <span class="px-2 py-0.5 rounded-md text-[10px] font-semibold shrink-0" :class="badgeClass(item.badge)">
                  {{ item.badge }}
                </span>
              </div>
              <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                {{ item.dateLabel }}
                <span v-if="item.isPaid" class="text-emerald-600 dark:text-emerald-400"> · Оплачено</span>
              </div>
            </div>
          </label>

          <div class="text-right shrink-0">
            <div class="font-semibold text-sm tabular-nums">
              {{ formatMoney(item.amount, item.currency, { decimals: item.currency === 'UAH' ? 0 : 2 }) }}
            </div>
            <div v-if="item.currency !== 'UAH'" class="text-[10px] text-slate-400 tabular-nums">
              ≈ {{ formatMoney(item.amountUah, 'UAH', { decimals: 0 }) }}
            </div>
          </div>
        </li>
      </ul>
    </div>

    <!-- Empty AI Report Prompt -->
    <div v-if="!activeReport" class="card-surface p-8 sm:p-10 text-center space-y-4">
      <div class="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
        <Sparkles class="w-6 h-6" />
      </div>
      <div class="space-y-1 max-w-md mx-auto">
        <h2 class="font-bold text-base">ШІ-розбір за {{ formatWeekLabel(selectedWeek.start, selectedWeek.end) }} ще не згенеровано</h2>
        <p class="text-xs text-slate-500 dark:text-zinc-400">
          Натисни кнопку нижче, щоб отримати короткий підсумок тижня (відділяючи великі закупівлі від щоденного життя), перевірку кредитних карток і план дій.
        </p>
      </div>
      <button type="button" class="btn-primary" :disabled="generating" @click="generateDigest">
        <Sparkles class="w-4 h-4" />
        <span>{{ generating ? 'Генерую звіт...' : 'Згенерувати ШІ-звіт' }}</span>
      </button>
    </div>

    <!-- Active AI Report: 3 Compact Subject Blocks -->
    <template v-else>
      <div class="card-surface p-5 sm:p-6 space-y-4 border-emerald-500/30 bg-gradient-to-br from-emerald-50/40 via-white to-white dark:from-emerald-950/15 dark:via-zinc-900 dark:to-zinc-900">
        <!-- Block 1: Weekly Summary -->
        <div class="space-y-2">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Sparkles class="w-4 h-4" />
            </div>
            <div>
              <h2 class="font-bold text-sm sm:text-base leading-tight">Підсумок тижня</h2>
              <p class="text-[11px] text-slate-500 dark:text-zinc-400">
                {{ formatWeekLabel(activeReport.week_start, activeReport.week_end) }}
              </p>
            </div>
          </div>

          <p class="text-sm leading-relaxed text-slate-700 dark:text-zinc-200">
            {{ formattedSummary }}
          </p>
        </div>

        <!-- Block 2 & Block 3 -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
          <!-- Block 2: Credit Card Control -->
          <div
            class="rounded-2xl border p-4 space-y-2"
            :class="
              hasCreditWarning
                ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200/70 dark:border-amber-900/50'
                : 'bg-slate-50/80 dark:bg-zinc-950/50 border-slate-200/80 dark:border-zinc-800'
            "
          >
            <div
              class="flex items-center gap-2 text-xs font-bold uppercase tracking-wide"
              :class="hasCreditWarning ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'"
            >
              <CreditCard class="w-4 h-4 shrink-0" />
              <span>Контроль кредитних карток за тиждень</span>
            </div>
            <ul class="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-zinc-200 leading-relaxed">
              <li v-for="(note, i) in formattedCardControl" :key="i" class="flex gap-2">
                <span :class="hasCreditWarning ? 'text-amber-500' : 'text-emerald-500'" class="font-bold">•</span>
                <span>{{ note }}</span>
              </li>
            </ul>
          </div>

          <!-- Block 3: Action Plan (1-3 steps) -->
          <div class="rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 p-4 space-y-2">
            <div class="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              <ListChecks class="w-4 h-4 shrink-0" />
              <span>План дій</span>
            </div>
            <ul class="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-zinc-200 leading-relaxed">
              <li v-for="(step, i) in formattedActionPlan" :key="i" class="flex gap-2">
                <span class="text-emerald-600 dark:text-emerald-400 font-bold">{{ i + 1 }}.</span>
                <span>{{ step }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <!-- Top 3 Categories & Largest Single Expenses -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="card-surface p-5 space-y-3.5">
          <h3 class="font-semibold text-sm">Топ-3 категорії тижня</h3>
          <div v-if="!activeReport.top_categories?.length" class="text-xs text-slate-400 py-4">
            Немає витрат за цей тиждень
          </div>
          <div v-else class="space-y-3">
            <div v-for="cat in activeReport.top_categories" :key="cat.name" class="space-y-1.5">
              <div class="flex items-center justify-between text-xs sm:text-sm">
                <span class="font-medium flex items-center gap-2">
                  <span class="w-2.5 h-2.5 rounded-full" :style="{ backgroundColor: cat.color }" />
                  {{ cat.name }}
                  <span class="text-xs text-slate-400">({{ cat.count }})</span>
                </span>
                <span class="font-semibold tabular-nums">
                  {{ formatMoney(cat.amount_uah, 'UAH', { decimals: 0 }) }} · {{ cat.share_pct }}%
                </span>
              </div>
              <div class="h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                <div class="h-full rounded-full" :style="{ width: `${cat.share_pct}%`, backgroundColor: cat.color }" />
              </div>
            </div>
          </div>
        </div>

        <div class="card-surface p-5 space-y-3.5">
          <h3 class="font-semibold text-sm">Найбільші разові витрати</h3>
          <div v-if="!activeReport.largest_expenses?.length" class="text-xs text-slate-400 py-4">
            Немає витрат за цей тиждень
          </div>
          <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
            <li
              v-for="item in activeReport.largest_expenses"
              :key="item.id"
              class="py-2.5 flex items-center justify-between gap-3"
            >
              <div class="min-w-0">
                <div class="text-sm font-medium truncate">{{ item.merchant }}</div>
                <div class="text-xs text-slate-500 dark:text-zinc-400">
                  {{ item.category_name }} · {{ formatDateUk(item.occurred_at) }}
                </div>
              </div>
              <div class="font-bold text-sm tabular-nums shrink-0">
                {{ formatMoney(item.amount_uah, 'UAH', { decimals: 0 }) }}
              </div>
            </li>
          </ul>
        </div>
      </div>
    </template>

    <!-- Saved History -->
    <div v-if="store.weeklyReports.value.length > 0" class="card-surface p-5 space-y-3">
      <h3 class="font-semibold text-sm">Збережені звіти (Supabase)</h3>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="rep in store.weeklyReports.value"
          :key="rep.id"
          type="button"
          class="px-3 py-2 rounded-xl border text-xs font-medium transition"
          :class="
            rep.week_start === selectedWeekStart
              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:border-emerald-400'
          "
          @click="selectedWeekStart = rep.week_start"
        >
          {{ formatWeekLabel(rep.week_start, rep.week_end) }} · {{ formatMoney(rep.total_expense_uah, 'UAH', { decimals: 0 }) }}
        </button>
      </div>
    </div>
  </div>
</template>
