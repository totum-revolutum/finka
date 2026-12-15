<script setup lang="ts">
import { AlertTriangle, Check, Loader2, ShieldCheck, SlidersHorizontal, Sparkles, X } from 'lucide-vue-next'
import type { DebtPayoffPlan, DebtPayoffStrategy } from '~/types/finance'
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
const { toUah } = useRates()

const mode = ref<'week' | 'month'>('week')
const editing = ref(false)
const saving = ref(false)
const aiSyncing = ref(false)
const aiNotice = ref<string | null>(null)

const formIncome = ref(store.settings.value.expected_monthly_income_uah || store.settings.value.monthly_budget_uah)
const formStrategy = ref<DebtPayoffStrategy>(store.settings.value.debt_payoff_strategy || 'balanced')
const formMonthlyLife = ref(store.settings.value.monthly_budget_uah || 20000)
const formHolidayReserve = ref(store.settings.value.holiday_reserve_uah || 0)
const isDecember = computed(() => new Date().getMonth() === 11)

watch(
  () => store.settings.value,
  (s) => {
    formIncome.value = s.expected_monthly_income_uah || s.monthly_budget_uah
    formStrategy.value = s.debt_payoff_strategy || 'balanced'
    formMonthlyLife.value = s.monthly_budget_uah
    formHolidayReserve.value = s.holiday_reserve_uah || 0
  },
  { deep: true },
)

const daysLeftWeek = computed(() => getDaysRemainingInWeekInclusive())
const daysLeftMonth = computed(() => getMonthRange().daysRemainingInclusive)
const daysLeft = computed(() => (mode.value === 'week' ? daysLeftWeek.value : daysLeftMonth.value))

// Mandatory obligations already due earlier this month (to avoid double-subtracting them from monthSpentUah)
const paidMandatoryEstimateMonth = computed(() => {
  const todayDay = new Date().getDate()
  const billsPaid = store.recurringBills.value
    .filter(b => b.due_day <= todayDay)
    .reduce((s, b) => s + toUah(b.amount, b.currency), 0)
  const instPaid = store.installments.value
    .filter(i => i.payment_day <= todayDay)
    .reduce((s, i) => s + toUah(i.monthly_payment, i.currency), 0)
  return billsPaid + instPaid
})

// Monthly & weekly life budgets (automatically set by AI or derived cleanly from income - mandatory)
const monthlyLifeBudget = computed(() => {
  const savedMonthly = Number(store.settings.value.monthly_budget_uah) || 0
  if (savedMonthly > 0) return savedMonthly

  const income = store.settings.value.expected_monthly_income_uah || props.monthIncomeUah || 30000
  const mandatory = (props.monthlyBillsUah || 0) + (props.monthlyInstallmentsUah || 0) + (props.monthlyCreditInterestUah || 0)
  const free = Math.max(0, income - mandatory)
  const extraDebt = (props.totalDebtUah || 0) > 0
    ? (store.settings.value.extra_debt_payment_uah || Math.round(free * 0.35))
    : 0
  return Math.max(0, Math.round(free - extraDebt))
})

const weeklyLifeBudget = computed(() => {
  const savedWeekly = Number(store.settings.value.weekly_budget_uah) || 0
  if (savedWeekly > 0) return savedWeekly
  return Math.round(monthlyLifeBudget.value / 4.33)
})

// Adjust monthSpent so already-paid rent/bills/installments aren't subtracted twice from the life budget
const effectiveSpent = computed(() => {
  if (mode.value === 'week') return props.weekSpentUah
  return Math.max(0, props.monthSpentUah - paidMandatoryEstimateMonth.value)
})

const activePeriodLimit = computed(() =>
  mode.value === 'week' ? weeklyLifeBudget.value : monthlyLifeBudget.value,
)

const effectiveOwnCashUah = computed(() =>
  props.currentOwnCashUah !== undefined ? props.currentOwnCashUah : props.totalLiquidUah,
)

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
    const plan = await $fetch<DebtPayoffPlan>('/api/debts/plan', { method: 'POST' })
    await store.loadAll(true)
    aiNotice.value = `ШІ виставив ліміт: ${formatMoney(plan.recommendedLifeBudget.totalMonthlyUah, 'UAH', { decimals: 0 })}/міс (${formatMoney(plan.recommendedLifeBudget.dailySafeToSpendUah, 'UAH', { decimals: 0 })}/день)`
  }
  catch {
    aiNotice.value = 'Не вдалося перерахувати через ШІ. Спробуйте за кілька секунд.'
  }
  finally {
    aiSyncing.value = false
  }
}

async function saveLimits() {
  saving.value = true
  try {
    const monthlyVal = Math.max(0, Number(formMonthlyLife.value) || 0)
    await store.saveSettings({
      expected_monthly_income_uah: Math.max(0, Number(formIncome.value) || 0),
      monthly_budget_uah: monthlyVal,
      weekly_budget_uah: Math.round(monthlyVal / 4.33),
      holiday_reserve_uah: Math.max(0, Number(formHolidayReserve.value) || 0),
      debt_payoff_strategy: formStrategy.value,
    })
    editing.value = false
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="card-surface p-5 space-y-4">
    <div class="flex items-start justify-between gap-2">
      <div class="flex items-center gap-2.5">
        <div
          class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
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
        <div>
          <h3 class="font-semibold text-sm">Safe-to-Spend (на життя)</h3>
          <p class="text-xs text-slate-500 dark:text-zinc-400">
            <template v-if="safeMath.isCashConstrained && safeMath.nextIncome">
              На їжу й себе · ще {{ safeMath.effectiveDays }} дн. до «{{ safeMath.nextIncome.title }}»
            </template>
            <template v-else>
              На їжу й себе · ще {{ daysLeft }} дн. ({{ mode === 'week' ? 'тиждень' : 'місяць' }})
            </template>
          </p>
        </div>
      </div>

      <div class="flex items-center gap-1">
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
          class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
          title="Ручні налаштування"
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

      <div v-if="safeMath.isCashConstrained" class="text-xs text-slate-500 dark:text-zinc-400 tabular-nums" :title="cashBreakdownTooltip">
        Реально є:
        <strong :class="safeMath.actualSafeToSpend > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-rose-500'">
          {{ formatMoney(safeMath.actualSafeToSpend, 'UAH', { decimals: 0 }) }}
        </strong>
        (плановий ліміт {{ mode === 'week' ? 'тижня' : 'місяця' }}: {{ formatMoney(activePeriodLimit, 'UAH', { decimals: 0 }) }})
      </div>
      <div v-else class="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
        Залишок:
        <strong :class="safeMath.theoreticalRemaining >= 0 ? 'text-slate-800 dark:text-zinc-200' : 'text-rose-500'">
          {{ formatMoney(safeMath.theoreticalRemaining, 'UAH', { decimals: 0 }) }}
        </strong>
        із {{ formatMoney(activePeriodLimit, 'UAH', { decimals: 0 }) }}
      </div>
    </div>

    <p v-if="aiNotice" class="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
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

    <!-- Compact Manual Override -->
    <div v-if="editing" class="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[11px] text-slate-500 mb-1">Дохід (₴/міс)</label>
          <input v-model.number="formIncome" type="number" min="0" step="500" class="input-base py-1.5 text-xs">
        </div>
        <div>
          <label class="block text-[11px] text-slate-500 mb-1">На життя (₴/міс)</label>
          <input v-model.number="formMonthlyLife" type="number" min="0" step="500" class="input-base py-1.5 text-xs">
        </div>
      </div>
      <div>
        <label class="block text-[11px] text-slate-500 mb-1">
          Резерв на свята / позапланові витрати (₴)
          <span v-if="isDecember && !formHolidayReserve" class="text-emerald-600 dark:text-emerald-400"> · авто +25% у грудні</span>
        </label>
        <input v-model.number="formHolidayReserve" type="number" min="0" step="500" placeholder="0 (у грудні авто +25%)" class="input-base py-1.5 text-xs">
      </div>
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
