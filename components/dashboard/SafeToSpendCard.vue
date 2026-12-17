<script setup lang="ts">
import { AlertTriangle, Check, Info, Loader2, ShieldCheck, SlidersHorizontal, Sparkles, X } from 'lucide-vue-next'
import type { DailyLimitRecommendation, DebtPayoffStrategy } from '~/types/finance'
import {
  computeDailyBudgetPeriodLimit,
  computeDailySpentStats,
  DEFAULT_DAILY_WEEKLY_LIMIT_UAH,
  isDefaultDailyCategoryName,
  normalizeCategoryName,
  resolveDailyWeeklyLimitUah,
  resolveExcludePlannedFromDaily,
} from '~/utils/dailyBudget'
import { computeSafeToSpendMath, type NextPlannedIncomeRef } from '~/utils/financeWindow'
import { formatMoney, getDaysRemainingInWeekInclusive, getMonthRange } from '~/utils/format'

const props = defineProps<{
  weekSpentUah: number
  monthSpentUah: number
  monthIncomeUah?: number
  totalLiquidUah: number
  currentOwnCashUah?: number
  obligationsUntilIncomeUah?: number
  daysUntilIncome?: number
  nextIncome?: NextPlannedIncomeRef | null
  monthlyCreditInterestUah?: number
  monthlyInstallmentsUah?: number
  monthlyBillsUah?: number
  totalDebtUah?: number
}>()

const store = useFinanceStore()
const { txToUah } = useRates()
const runtimeConfig = useRuntimeConfig()
const isDemoPreview = computed(() => Boolean(runtimeConfig.public.isDemoPreview))

const mode = ref<'week' | 'month'>('week')
const editing = ref(false)
const saving = ref(false)
const aiSyncing = ref(false)
const aiNotice = ref<string | null>(null)
const saveError = ref<string | null>(null)

const isDecember = computed(() => new Date().getMonth() === 11)
const monthRange = computed(() => getMonthRange())
const daysLeftWeek = computed(() => getDaysRemainingInWeekInclusive())
const daysLeftMonth = computed(() => monthRange.value.daysRemainingInclusive)
const daysLeft = computed(() => (mode.value === 'week' ? daysLeftWeek.value : daysLeftMonth.value))

const expenseCategories = computed(() =>
  store.categories.value.filter(c => c.type === 'expense'),
)

const dailyWeeklyLimit = computed(() => resolveDailyWeeklyLimitUah(store.settings.value))
const excludePlanned = computed(() => resolveExcludePlannedFromDaily(store.settings.value))

// Daily-only filtered spending (excludes transfers, non-daily categories, exclude_from_daily & plan envelopes/tags)
const dailyStats = computed(() =>
  computeDailySpentStats({
    transactions: store.transactions.value,
    categories: store.categories.value,
    plannedExpenses: store.plannedExpenses.value,
    dailyCategories: store.settings.value.daily_categories ?? null,
    excludePlannedFromDaily: excludePlanned.value,
    getTxUah: txToUah,
  }),
)

// Form state for settings panel
const formDailyWeeklyLimit = ref<number>(dailyWeeklyLimit.value)
const formDailyCategories = ref<string[]>([])
const formExcludePlanned = ref<boolean>(excludePlanned.value)
const formIncome = ref(store.settings.value.expected_monthly_income_uah || store.settings.value.monthly_budget_uah)
const formStrategy = ref<DebtPayoffStrategy>(store.settings.value.debt_payoff_strategy || 'balanced')
const formMonthlyLife = ref(store.settings.value.monthly_budget_uah || 20000)
const formHolidayReserve = ref(store.settings.value.holiday_reserve_uah || 0)

function syncFormFromStore() {
  const s = store.settings.value
  formDailyWeeklyLimit.value = resolveDailyWeeklyLimitUah(s)
  formExcludePlanned.value = resolveExcludePlannedFromDaily(s)
  formDailyCategories.value = dailyStats.value.resolvedCategories.map(c => c.name)
  formIncome.value = s.expected_monthly_income_uah || s.monthly_budget_uah
  formStrategy.value = s.debt_payoff_strategy || 'balanced'
  formMonthlyLife.value = s.monthly_budget_uah
  formHolidayReserve.value = s.holiday_reserve_uah || 0
  saveError.value = null
}

watch(editing, (isOpen) => {
  if (isOpen) syncFormFromStore()
})

watch(
  () => store.settings.value,
  () => {
    if (!editing.value) syncFormFromStore()
  },
  { deep: true },
)

function isCategorySelectedInForm(catName: string): boolean {
  const norm = normalizeCategoryName(catName)
  return formDailyCategories.value.some(n => normalizeCategoryName(n) === norm)
}

function toggleCategoryInForm(catName: string) {
  const norm = normalizeCategoryName(catName)
  if (isCategorySelectedInForm(catName)) {
    formDailyCategories.value = formDailyCategories.value.filter(n => normalizeCategoryName(n) !== norm)
  }
  else {
    formDailyCategories.value = [...formDailyCategories.value, catName]
  }
}

function resetCategoriesToDefault() {
  formDailyCategories.value = expenseCategories.value
    .filter(c => isDefaultDailyCategoryName(c.name))
    .map(c => c.name)
}

const formMonthlyPreviewUah = computed(() =>
  computeDailyBudgetPeriodLimit(formDailyWeeklyLimit.value || 0, 'month', monthRange.value.daysInMonth),
)

const activePeriodLimit = computed(() =>
  computeDailyBudgetPeriodLimit(dailyWeeklyLimit.value, mode.value, monthRange.value.daysInMonth),
)

const effectiveSpent = computed(() =>
  mode.value === 'week' ? dailyStats.value.weekDailySpentUah : dailyStats.value.monthDailySpentUah,
)

const effectiveOwnCashUah = computed(() =>
  props.currentOwnCashUah !== undefined ? props.currentOwnCashUah : props.totalLiquidUah,
)

// Ceiling rule (DOWN ONLY): actualSafeToSpend = Math.max(0, Math.min(theoreticalRemaining, realAvailableCash))
const safeMath = computed(() =>
  computeSafeToSpendMath({
    mode: mode.value,
    budgetLimitUah: activePeriodLimit.value,
    spentInPeriodUah: effectiveSpent.value,
    currentOwnCash: effectiveOwnCashUah.value,
    obligationsUntilIncome: props.obligationsUntilIncomeUah ?? 0,
    daysLeftInPeriod: daysLeft.value,
    daysUntilIncome: props.daysUntilIncome ?? daysLeft.value,
    nextIncome: props.nextIncome ?? null,
  }),
)

const includedCategoriesTooltip = computed(() => {
  const names = dailyStats.value.resolvedCategories.map(c => c.name)
  return names.length > 0
    ? `У щоденному ліміті: ${names.join(', ')}`
    : 'Оберіть категорії щоденного життя у налаштуваннях віджета'
})

const filterTooltip = computed(() => {
  const parts = ['Перекази та разові покупки («Не враховувати в денному ліміті») виключено.']
  if (excludePlanned.value) {
    parts.push('Транзакції з прив\'язкою до плану або тегом конверта (напр. #подарунки) також виключено.')
  }
  if (dailyStats.value.excludedCountWeek > 0) {
    parts.push(`За цей тиждень відфільтровано операцій: ${dailyStats.value.excludedCountWeek}.`)
  }
  return parts.join(' ')
})

const cashBreakdownTooltip = computed(() => {
  const own = formatMoney(effectiveOwnCashUah.value, 'UAH', { decimals: 0 })
  const obl = Math.max(0, Math.round(props.obligationsUntilIncomeUah ?? 0))
  if (obl > 0) {
    return `На дебетових картках і в готівці: ${own} − обов'язкові до доходу: ${formatMoney(obl, 'UAH', { decimals: 0 })} = ${formatMoney(safeMath.value.realAvailableCash, 'UAH', { decimals: 0 })}`
  }
  return `Власні кошти на дебетових картках і в готівці: ${own}`
})

const progressPct = computed(() => {
  if (!activePeriodLimit.value || activePeriodLimit.value <= 0) return effectiveSpent.value > 0 ? 100 : 0
  return Math.min(100, Math.round((effectiveSpent.value / activePeriodLimit.value) * 100))
})

async function recalcWithAi() {
  aiSyncing.value = true
  aiNotice.value = null
  try {
    if (isDemoPreview.value) {
      const avgWeekly = dailyStats.value.avgWeeklyDailySpend30dUah
      const recommendedWeekly = avgWeekly > 0
        ? Math.max(500, Math.round((avgWeekly * 0.95) / 100) * 100)
        : DEFAULT_DAILY_WEEKLY_LIMIT_UAH
      await store.saveSettings({ daily_weekly_limit: recommendedWeekly })
      aiNotice.value = `ШІ виставив щоденний ліміт: ${formatMoney(recommendedWeekly, 'UAH', { decimals: 0 })}/тижд. (${formatMoney(Math.round(recommendedWeekly / 7), 'UAH', { decimals: 0 })}/день)`
      return
    }

    const rec = await $fetch<DailyLimitRecommendation>('/api/budget/daily-limit', {
      method: 'POST',
      body: {
        dailyCategories: store.settings.value.daily_categories ?? null,
        excludePlannedFromDaily: excludePlanned.value,
      },
    })
    await store.saveSettings({ daily_weekly_limit: rec.recommendedWeeklyLimitUah })
    aiNotice.value = `ШІ виставив ліміт: ${formatMoney(rec.recommendedWeeklyLimitUah, 'UAH', { decimals: 0 })}/тижд. (${formatMoney(rec.recommendedDailyLimitUah, 'UAH', { decimals: 0 })}/день) — ${rec.rationale}`
  }
  catch {
    aiNotice.value = 'Не вдалося перерахувати щоденний ліміт через ШІ. Спробуйте за кілька секунд.'
  }
  finally {
    aiSyncing.value = false
  }
}

async function saveLimits() {
  saving.value = true
  saveError.value = null
  try {
    const weeklyDailyVal = Math.max(0, Math.round(Number(formDailyWeeklyLimit.value) || 0))
    const monthlyVal = Math.max(0, Math.round(Number(formMonthlyLife.value) || 0))
    await store.saveSettings({
      daily_weekly_limit: weeklyDailyVal > 0 ? weeklyDailyVal : DEFAULT_DAILY_WEEKLY_LIMIT_UAH,
      daily_categories: [...formDailyCategories.value],
      exclude_planned_from_daily: Boolean(formExcludePlanned.value),
      expected_monthly_income_uah: Math.max(0, Number(formIncome.value) || 0),
      monthly_budget_uah: monthlyVal,
      weekly_budget_uah: Math.round(monthlyVal / 4.33),
      holiday_reserve_uah: Math.max(0, Number(formHolidayReserve.value) || 0),
      debt_payoff_strategy: formStrategy.value,
    })
    editing.value = false
  }
  catch (e: any) {
    saveError.value = e?.message || 'Не вдалося зберегти налаштування'
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="card-surface p-5 space-y-4">
    <div class="flex items-start justify-between gap-2">
      <div class="flex items-start gap-2.5 min-w-0">
        <div
          class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
          :class="
            safeMath.actualDailySafeToSpend <= 0
              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
              : safeMath.isCashConstrained
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
          "
        >
          <ShieldCheck class="w-5 h-5" />
        </div>
        <div class="min-w-0">
          <h3 class="font-semibold text-sm">Safe-to-Spend (на життя)</h3>
          <div class="flex items-center gap-1.5 flex-wrap mt-0.5">
            <p
              class="text-xs text-slate-500 dark:text-zinc-400 truncate"
              :title="includedCategoriesTooltip"
            >
              <template v-if="safeMath.isCashConstrained && safeMath.nextIncome">
                {{ dailyStats.shortSummary }} • ще {{ safeMath.effectiveDays }} дн. до «{{ safeMath.nextIncome.title }}»
              </template>
              <template v-else>
                {{ dailyStats.shortSummary }} • ще {{ daysLeft }} дн.
              </template>
            </p>
            <span
              class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 cursor-help shrink-0"
              :title="filterTooltip"
            >
              <Info class="w-3 h-3 shrink-0" />
              <span>{{ excludePlanned ? 'без плану й разових' : 'без разових' }}</span>
            </span>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-1 shrink-0">
        <div class="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-zinc-800 text-[11px] font-medium">
          <button
            type="button"
            class="px-2 py-1 rounded-md transition"
            :class="mode === 'week' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
            @click="mode = 'week'"
          >
            Тиждень
          </button>
          <button
            type="button"
            class="px-2 py-1 rounded-md transition"
            :class="mode === 'month' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
            @click="mode = 'month'"
          >
            Місяць
          </button>
        </div>
        <button
          type="button"
          class="p-1.5 rounded-lg transition"
          :class="editing ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800'"
          title="Налаштування щоденного ліміту"
          @click="editing = !editing"
        >
          <SlidersHorizontal class="w-4 h-4" />
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex items-baseline justify-between gap-2">
        <div
          class="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums"
          :class="
            safeMath.actualDailySafeToSpend <= 0
              ? 'text-rose-500'
              : safeMath.isCashConstrained
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
          "
        >
          {{ formatMoney(safeMath.actualDailySafeToSpend, 'UAH', { decimals: 0 }) }}
          <span class="text-xs font-normal text-slate-500 dark:text-zinc-400">/ день</span>
        </div>

        <span
          class="px-2.5 py-1 rounded-full text-xs font-semibold shrink-0"
          :class="
            progressPct >= 95
              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
              : progressPct >= 75
                ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
          "
        >
          {{ progressPct }}%
        </span>
      </div>

      <div
        v-if="safeMath.isCashConstrained && safeMath.constraintLabel"
        class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60"
        :title="cashBreakdownTooltip"
      >
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" />
        <span>{{ safeMath.constraintLabel }}</span>
      </div>
    </div>

    <div class="space-y-1.5">
      <div class="h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
        <div
          class="h-full rounded-full transition-all duration-300"
          :class="progressPct >= 95 ? 'bg-rose-500' : progressPct >= 75 ? 'bg-amber-500' : 'bg-emerald-500'"
          :style="{ width: `${progressPct}%` }"
        />
      </div>

      <div class="flex items-center justify-between gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
        <div v-if="safeMath.isCashConstrained" :title="cashBreakdownTooltip">
          Реально є:
          <strong :class="safeMath.actualSafeToSpend > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-rose-500'">
            {{ formatMoney(safeMath.actualSafeToSpend, 'UAH', { decimals: 0 }) }}
          </strong>
          (плановий ліміт {{ mode === 'week' ? 'тижня' : 'місяця' }}: {{ formatMoney(activePeriodLimit, 'UAH', { decimals: 0 }) }})
        </div>
        <div v-else>
          Залишок:
          <strong :class="safeMath.theoreticalRemaining >= 0 ? 'text-slate-800 dark:text-zinc-200' : 'text-rose-500'">
            {{ formatMoney(safeMath.theoreticalRemaining, 'UAH', { decimals: 0 }) }}
          </strong>
          із {{ formatMoney(activePeriodLimit, 'UAH', { decimals: 0 }) }}
        </div>

        <div v-if="dailyStats.todayDailySpentUah > 0" class="text-[11px] text-slate-500 dark:text-zinc-400">
          Сьогодні витрачено:
          <strong class="text-slate-700 dark:text-zinc-200">
            {{ formatMoney(dailyStats.todayDailySpentUah, 'UAH', { decimals: 0 }) }}
          </strong>
        </div>
      </div>
    </div>

    <p v-if="aiNotice" class="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium leading-snug">
      {{ aiNotice }}
    </p>

    <div class="flex items-center justify-between gap-2 pt-0.5 text-xs">
      <button
        type="button"
        class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium hover:underline disabled:opacity-50"
        :disabled="aiSyncing"
        @click="recalcWithAi"
      >
        <Loader2 v-if="aiSyncing" class="w-3.5 h-3.5 animate-spin" />
        <Sparkles v-else class="w-3.5 h-3.5" />
        <span>{{ aiSyncing ? 'ШІ рахує...' : 'Виставити ліміт через ШІ' }}</span>
      </button>

      <NuxtLink to="/debts" class="text-slate-500 dark:text-zinc-400 hover:text-emerald-500 transition">
        Оплати і борги →
      </NuxtLink>
    </div>

    <!-- Daily Safe-to-Spend Settings Panel -->
    <div v-if="editing" class="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-3">
      <div>
        <div class="flex items-center justify-between mb-1">
          <label class="block text-[11px] font-medium text-slate-600 dark:text-zinc-300">
            Ліміт на щоденне життя (₴ / тиждень)
          </label>
          <span class="text-[11px] text-slate-400 dark:text-zinc-500 tabular-nums">
            ≈ {{ formatMoney(formMonthlyPreviewUah, 'UAH', { decimals: 0 }) }} / міс
          </span>
        </div>
        <input
          v-model.number="formDailyWeeklyLimit"
          type="number"
          min="0"
          step="250"
          placeholder="5000"
          class="input-base py-1.5 text-xs"
        >
      </div>

      <div>
        <div class="flex items-center justify-between mb-1.5">
          <label class="block text-[11px] font-medium text-slate-600 dark:text-zinc-300">
            Категорії щоденного життя ({{ formDailyCategories.length }})
          </label>
          <button
            type="button"
            class="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline"
            @click="resetCategoriesToDefault"
          >
            За замовчуванням
          </button>
        </div>
        <div class="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto py-0.5">
          <button
            v-for="cat in expenseCategories"
            :key="cat.id"
            type="button"
            class="px-2.5 py-1 rounded-xl text-[11px] font-medium border transition inline-flex items-center gap-1.5"
            :class="
              isCategorySelectedInForm(cat.name)
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-600'
            "
            @click="toggleCategoryInForm(cat.name)"
          >
            <span
              class="w-1.5 h-1.5 rounded-full shrink-0"
              :style="{ backgroundColor: isCategorySelectedInForm(cat.name) ? '#ffffff' : cat.color }"
            />
            <span>{{ cat.name }}</span>
          </button>
        </div>
      </div>

      <label class="flex items-start justify-between gap-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 cursor-pointer select-none">
        <div class="min-w-0">
          <div class="text-xs font-medium text-slate-700 dark:text-zinc-200">
            Виключати конверти плану та теги
          </div>
          <p class="text-[11px] text-slate-400 dark:text-zinc-500 leading-snug">
            Ігнорувати витрати з прив'язкою до плану або тегом конверта (напр. #подарунки)
          </p>
        </div>
        <input
          v-model="formExcludePlanned"
          type="checkbox"
          class="mt-0.5 rounded border-slate-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500 shrink-0"
        >
      </label>

      <details class="text-[11px] text-slate-500 dark:text-zinc-400">
        <summary class="cursor-pointer hover:text-slate-700 dark:hover:text-zinc-200 select-none">
          Загальний бюджет місяця та резерв на свята (для Плану й Боргів)
        </summary>
        <div class="mt-2 space-y-2">
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-[11px] text-slate-500 mb-1">Дохід (₴/міс)</label>
              <input v-model.number="formIncome" type="number" min="0" step="500" class="input-base py-1.5 text-xs">
            </div>
            <div>
              <label class="block text-[11px] text-slate-500 mb-1">Бюджет місяця (₴)</label>
              <input v-model.number="formMonthlyLife" type="number" min="0" step="500" class="input-base py-1.5 text-xs">
            </div>
          </div>
          <div>
            <label class="block text-[11px] text-slate-500 mb-1">
              Резерв на свята (₴)
              <span v-if="isDecember && !formHolidayReserve" class="text-emerald-600 dark:text-emerald-400"> · авто +25% у грудні</span>
            </label>
            <input v-model.number="formHolidayReserve" type="number" min="0" step="500" placeholder="0 (у грудні авто +25%)" class="input-base py-1.5 text-xs">
          </div>
        </div>
      </details>

      <p v-if="saveError" class="text-xs text-rose-500">{{ saveError }}</p>

      <div class="flex justify-end gap-2">
        <button type="button" class="btn-secondary py-1.5 px-3 text-xs" @click="editing = false">
          <X class="w-3.5 h-3.5" /> Скасувати
        </button>
        <button type="button" class="btn-primary py-1.5 px-3 text-xs" :disabled="saving" @click="saveLimits">
          <Check class="w-3.5 h-3.5" /> Зберегти
        </button>
      </div>
    </div>
  </div>
</template>
