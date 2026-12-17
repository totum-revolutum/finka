<script setup lang="ts">
import {
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Loader2,
  Pencil,
  Percent,
  Plus,
  ReceiptText,
  Sparkles,
  Trash2,
} from 'lucide-vue-next'
import type { DebtPayoffPlan, Installment, RecurringBill } from '~/types/finance'
import { computeDebtObligations, getMonthLocativeUk, type MonthlyDebtDeadline } from '~/utils/debtObligations'
import { computeIncomeWindowMath, resolveMonthlyLivingBudget } from '~/utils/financeWindow'
import { formatDateUk, formatMoney, formatNumbersInText } from '~/utils/format'
import { computePlannedEnvelopesMap } from '~/utils/plannedEnvelopes'

const store = useFinanceStore()
const { toUah, txToUah } = useRates()
const { openCreateAccount, openEditAccount } = useAccountModal()
const { getPaidSet, toggleKeyPaid, markKeyPaid } = useMonthlyPaidKeys()

const activeTab = ref<'installments' | 'bills' | 'cards'>('installments')
const deadlineFilter = ref<'all' | 'debts' | 'plan'>('all')
const instModalOpen = ref(false)
const editingInst = ref<Installment | null>(null)
const billModalOpen = ref(false)
const editingBill = ref<RecurringBill | null>(null)

const aiPlan = ref<DebtPayoffPlan | null>(null)
const planLoading = ref(false)
const planError = ref<string | null>(null)
const notice = ref<string | null>(null)
const payingInstId = ref<string | null>(null)

const nowDate = new Date()
const currentMonthKey = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`
const currentMonthLocative = getMonthLocativeUk(nowDate)

const currentMonthPaidSet = computed(() => getPaidSet(currentMonthKey))

const creditCards = computed(() =>
  store.accounts.value.filter(a => (a.credit_limit || 0) > 0 || (a.credit_used || 0) > 0 || a.balance < 0),
)

const plannedEnvelopesMap = computed(() =>
  computePlannedEnvelopesMap({
    plannedExpenses: store.plannedExpenses.value,
    transactions: store.transactions.value,
    categories: store.categories.value,
    toUah,
    getTxUah: txToUah,
  }),
)

const plannedRemainingUahById = computed(() => {
  const map = new Map<string, number>()
  for (const [id, env] of plannedEnvelopesMap.value.entries()) {
    map.set(id, env.remainingUah)
  }
  return map
})

// SINGLE SOURCE OF TRUTH (shared identically with server/utils/financeCalculator.ts)
const obligations = computed(() =>
  computeDebtObligations({
    accounts: store.accounts.value,
    installments: store.installments.value,
    recurringBills: store.recurringBills.value,
    plannedExpenses: store.plannedExpenses.value,
    toUah,
    paidKeys: currentMonthPaidSet.value,
    plannedRemainingUahById: plannedRemainingUahById.value,
  }),
)

const remainingDeadlinesCount = computed(() =>
  obligations.value.deadlines.filter(d => !d.isPaid).length,
)

const debtDeadlines = computed(() =>
  obligations.value.deadlines.filter(d => d.source === 'credit_card' || d.source === 'installment'),
)

const planDeadlines = computed(() =>
  obligations.value.deadlines.filter(d => d.source === 'recurring_bill' || d.source === 'planned_critical'),
)

const filteredDeadlines = computed(() => {
  if (deadlineFilter.value === 'debts') return debtDeadlines.value
  if (deadlineFilter.value === 'plan') return planDeadlines.value
  return obligations.value.deadlines
})

const filteredDeadlinesRemainingUah = computed(() => {
  if (deadlineFilter.value === 'debts') return obligations.value.debtPaymentsRemainingUah
  if (deadlineFilter.value === 'plan') return obligations.value.planAndBillsRemainingUah
  return obligations.value.mandatoryRemainingThisMonthUah
})

function deadlineTypeTag(source: MonthlyDebtDeadline['source']): { label: string; cls: string } {
  if (source === 'credit_card') {
    return { label: 'Кредитка', cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' }
  }
  if (source === 'installment') {
    return { label: 'Розстрочка', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' }
  }
  return { label: 'План витрат', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' }
}

// Live financial funnel (mirrors backend two-stage math and adopts exact AI snapshot after generation)
const liveFunnel = computed(() => {
  const ownCashUah = Math.round(
    store.accounts.value.reduce((s, a) => s + toUah(Math.max(0, Number(a.balance) || 0), a.currency), 0),
  )

  const monthPlannedExpenses = store.plannedExpenses.value.filter(p => p.month === currentMonthKey)
  const monthGuaranteedIncomeTotal = Math.round(
    store.plannedIncomes.value
      .filter(i => i.certainty === 'guaranteed' && i.expected_date.startsWith(currentMonthKey))
      .reduce((s, i) => s + toUah(i.amount, i.currency), 0),
  )
  const incomeBaseline = Number(store.settings.value.expected_monthly_income_uah || 0) || monthGuaranteedIncomeTotal
  const daysInMonth = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0).getDate()

  const living = resolveMonthlyLivingBudget({
    monthlyBudgetUah: store.settings.value.monthly_budget_uah,
    dailyWeeklyLimitUah: store.settings.value.daily_weekly_limit,
    holidayReserveUah: store.settings.value.holiday_reserve_uah,
    expectedMonthlyIncomeUah: incomeBaseline,
    monthPlannedExpenses,
    monthIndex0: nowDate.getMonth(),
    daysInMonth,
  })
  const protectedLifeAndHoliday = living.totalMonthlyLivingUah

  const todayIso = `${currentMonthKey}-${String(nowDate.getDate()).padStart(2, '0')}`
  const guaranteedIncomes = store.plannedIncomes.value
    .filter(i => !i.is_received && i.certainty === 'guaranteed' && i.expected_date.startsWith(currentMonthKey))
    .slice()
    .sort((a, b) => a.expected_date.localeCompare(b.expected_date))

  const upcomingGuaranteedIncomeUah = Math.round(
    guaranteedIncomes.reduce((s, i) => s + toUah(i.amount, i.currency), 0),
  )

  const nextInc = guaranteedIncomes.find(i => i.expected_date >= todayIso) || guaranteedIncomes[0] || null
  const nextGuaranteedIncome = nextInc
    ? {
        title: nextInc.title,
        amountUah: Math.round(toUah(nextInc.amount, nextInc.currency)),
        expectedDate: nextInc.expected_date.slice(0, 10),
      }
    : null

  const unpaidNonCritical = Math.round(
    store.plannedExpenses.value
      .filter(p => p.month === currentMonthKey && !p.is_paid && (p.priority === 'very_important' || p.priority === 'important'))
      .reduce((s, p) => s + (plannedRemainingUahById.value.get(p.id) ?? toUah(p.amount, p.currency)), 0),
  )

  const windowMath = computeIncomeWindowMath({
    currentOwnCash: ownCashUah,
    monthlyLivingBudget: protectedLifeAndHoliday,
    nextIncome: nextGuaranteedIncome,
    upcomingGuaranteedIncomeUah,
    unpaidDeadlines: obligations.value.deadlines
      .filter(d => !d.isPaid)
      .map(d => ({
        title: d.title,
        dueDateIso: d.dueDateIso,
        dueDateLabel: d.dueDateLabel,
        amountUah: d.amountUah,
        source: d.source,
      })),
    mandatoryRemainingThisMonthUah: obligations.value.mandatoryRemainingThisMonthUah,
    unpaidNonCriticalRequiredUah: unpaidNonCritical,
    refDate: nowDate,
  })

  if (aiPlan.value?.snapshot) {
    const s = aiPlan.value.snapshot
    const curFree = s.currentFreeCashUah ?? s.realFreeCashUah ?? 0
    return {
      ownCashUah: s.ownCashUah,
      protectedLifeAndHolidayUah: (s.livingExpensesUah || 0) + (s.holidayReserveUah || 0),
      reserveBeforeNextIncomeUah: s.reserveBeforeNextIncomeUah ?? Math.max(0, s.ownCashUah - curFree),
      currentFreeCashUah: curFree,
      projectedFreeCashUah: s.projectedFreeCashUah ?? 0,
      upcomingGuaranteedIncomeUah: s.upcomingGuaranteedIncomeUah ?? upcomingGuaranteedIncomeUah,
      nextGuaranteedIncome: s.nextGuaranteedIncome ?? nextGuaranteedIncome,
    }
  }

  return {
    ownCashUah,
    protectedLifeAndHolidayUah: protectedLifeAndHoliday,
    reserveBeforeNextIncomeUah: windowMath.reserveUntilIncome,
    currentFreeCashUah: windowMath.freeCashUntilIncome,
    projectedFreeCashUah: windowMath.projectedFreeCashEndOfMonth,
    upcomingGuaranteedIncomeUah,
    nextGuaranteedIncome,
  }
})

function pluralizeInstallmentsUk(count: number): string {
  if (count === 0) return 'Немає активних розстрочок'
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return `${count} активна розстрочка`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} активні розстрочки`
  return `${count} активних розстрочок`
}

async function toggleDeadlinePaid(item: MonthlyDebtDeadline) {
  if (item.source === 'planned_critical' && item.plannedExpense) {
    await store.togglePlannedPaid(item.plannedExpense)
    return
  }

  toggleKeyPaid(currentMonthKey, item.key)
}

function openCreateInst() {
  editingInst.value = null
  instModalOpen.value = true
}

function openEditInst(inst: Installment) {
  editingInst.value = inst
  instModalOpen.value = true
}

function openCreateBill() {
  editingBill.value = null
  billModalOpen.value = true
}

function openEditBill(bill: RecurringBill) {
  editingBill.value = bill
  billModalOpen.value = true
}

async function onPayInstallmentMonth(inst: Installment) {
  payingInstId.value = inst.id
  try {
    await store.recordInstallmentPayment(inst, true)
    // Automatically mark this month's deadline as paid too
    markKeyPaid(currentMonthKey, `inst:${inst.id}`)
    notice.value = `Зараховано платіж по «${inst.name}» (${formatMoney(inst.monthly_payment, inst.currency, { decimals: 0 })}).`
  }
  finally {
    payingInstId.value = null
  }
}

async function generateAiDebtPlan() {
  planLoading.value = true
  planError.value = null
  notice.value = null
  try {
    const plan = await $fetch<DebtPayoffPlan>('/api/debts/plan', {
      method: 'POST',
      body: {
        paidKeys: Array.from(currentMonthPaidSet.value),
      },
    })
    aiPlan.value = plan
    // Reload settings so Safe-to-Spend immediately reflects the new AI-calculated week & month budgets
    await store.loadAll(true)
    notice.value = `ШІ оновив Safe-to-Spend: на життя ${formatMoney(plan.recommendedLifeBudget.totalMonthlyUah, 'UAH', { decimals: 0 })}/міс (~${formatMoney(plan.recommendedLifeBudget.dailySafeToSpendUah, 'UAH', { decimals: 0 })}/день).`
  }
  catch (err: any) {
    planError.value = err?.data?.message || err?.data?.statusMessage || err?.message || 'Не вдалося побудувати ШІ-план'
  }
  finally {
    planLoading.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold tracking-tight">Борги та обов'язкові оплати</h1>
        <p class="text-xs text-slate-500 dark:text-zinc-400">
          Єдина математика боргів, точні дедлайни та реалістичний план закриття по датах доходів
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-secondary text-xs py-2" @click="openCreateBill">
          <Plus class="w-3.5 h-3.5 text-cyan-500" />
          <span>Оплата</span>
        </button>
        <button type="button" class="btn-primary text-xs py-2" @click="openCreateInst">
          <Plus class="w-3.5 h-3.5" />
          <span>Розстрочка</span>
        </button>
      </div>
    </div>

    <div
      v-if="notice"
      class="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-3"
    >
      <span>{{ notice }}</span>
      <button type="button" class="underline shrink-0" @click="notice = null">OK</button>
    </div>

    <!-- 1. New Top 3 KPI Cards (Single Source of Truth) -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
      <div class="card-surface p-4">
        <div class="text-xs text-slate-500 dark:text-zinc-400">Борг по кредитках (під %)</div>
        <div class="text-xl sm:text-2xl font-bold mt-1 text-rose-600 dark:text-rose-400 tabular-nums">
          {{ formatMoney(obligations.totalCreditCardDebtUah, 'UAH', { decimals: 0 }) }}
        </div>
        <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 tabular-nums leading-snug">
          <template v-if="obligations.monthlyCreditMinPaymentUah > 0">
            Мін. платіж: ~{{ formatMoney(obligations.monthlyCreditMinPaymentUah, 'UAH', { decimals: 0 }) }}/міс
            <span class="opacity-85">
              (з них ~{{ formatMoney(obligations.monthlyCreditInterestUah, 'UAH', { decimals: 0 }) }} відсотки)
            </span>
          </template>
          <template v-else>
            Боргу по кредитках немає
          </template>
        </div>
      </div>

      <div class="card-surface p-4">
        <div class="text-xs text-slate-500 dark:text-zinc-400">Розстрочки (залишок)</div>
        <div class="text-xl sm:text-2xl font-bold mt-1 text-amber-600 dark:text-amber-400 tabular-nums">
          {{ formatMoney(obligations.totalInstallmentsDebtUah, 'UAH', { decimals: 0 }) }}
        </div>
        <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 tabular-nums">
          {{ pluralizeInstallmentsUk(obligations.activeInstallmentsCount) }}
          <template v-if="obligations.monthlyInstallmentsPaymentUah > 0">
            • {{ formatMoney(obligations.monthlyInstallmentsPaymentUah, 'UAH', { decimals: 0 }) }}/міс
          </template>
        </div>
      </div>

      <div class="card-surface p-4">
        <div class="text-xs text-slate-500 dark:text-zinc-400">
          Обов'язково сплатити в {{ currentMonthLocative }}
        </div>
        <div class="text-xl sm:text-2xl font-bold mt-1 tabular-nums">
          {{ formatMoney(obligations.mandatoryRemainingThisMonthUah, 'UAH', { decimals: 0 }) }}
        </div>
        <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 tabular-nums leading-snug">
          Борги/розстрочки: {{ formatMoney(obligations.debtPaymentsRemainingUah, 'UAH', { decimals: 0 }) }}
          • Інші витрати плану: {{ formatMoney(obligations.planAndBillsRemainingUah, 'UAH', { decimals: 0 }) }}
        </div>
        <div
          v-if="obligations.mandatoryPaidThisMonthUah > 0"
          class="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums"
        >
          Сплачено: {{ formatMoney(obligations.mandatoryPaidThisMonthUah, 'UAH', { decimals: 0 }) }}
        </div>
      </div>
    </div>

    <!-- 2. AI Plan Card + Transparent 3-Card Financial Funnel -->
    <div class="card-surface p-5 space-y-4 border-emerald-500/30 bg-gradient-to-br from-emerald-50/40 via-white to-white dark:from-emerald-950/20 dark:via-zinc-900 dark:to-zinc-900">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Sparkles class="w-4 h-4" />
          </div>
          <div>
            <h2 class="font-bold text-sm sm:text-base">Що робити з боргами (ШІ-план)</h2>
            <p class="text-xs text-slate-500 dark:text-zinc-400">
              Синхронізовано з реальними картками, дедлайнами та датами зарплат
            </p>
          </div>
        </div>

        <button type="button" class="btn-primary text-xs shrink-0" :disabled="planLoading" @click="generateAiDebtPlan">
          <Loader2 v-if="planLoading" class="w-4 h-4 animate-spin" />
          <Sparkles v-else class="w-4 h-4" />
          <span>{{ planLoading ? 'Рахую...' : aiPlan ? 'Перерахувати план' : 'Отримати план і оновити ліміт' }}</span>
        </button>
      </div>

      <p v-if="planError" class="text-xs text-rose-500">{{ planError }}</p>

      <!-- Transparent 3-Card Financial Funnel tied to real debit cards & incomes -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div class="rounded-xl bg-white/85 dark:bg-zinc-950/60 border border-slate-200/70 dark:border-zinc-800 p-3.5">
          <div class="text-slate-500 dark:text-zinc-400">Власні гроші зараз</div>
          <div class="font-bold text-base sm:text-lg mt-0.5 tabular-nums text-slate-900 dark:text-white">
            {{ formatMoney(liveFunnel.ownCashUah, 'UAH', { decimals: 0 }) }}
          </div>
          <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums leading-snug">
            <template v-if="liveFunnel.nextGuaranteedIncome">
              Резерв на життя та платежі до {{ formatDateUk(liveFunnel.nextGuaranteedIncome.expectedDate) }}: {{ formatMoney(liveFunnel.reserveBeforeNextIncomeUah, 'UAH', { decimals: 0 }) }}
            </template>
            <template v-else>
              Резерв на життя та платежі до кінця місяця: {{ formatMoney(liveFunnel.reserveBeforeNextIncomeUah, 'UAH', { decimals: 0 }) }}
            </template>
          </div>
        </div>

        <div class="rounded-xl bg-white/85 dark:bg-zinc-950/60 border border-slate-200/70 dark:border-zinc-800 p-3.5">
          <div class="text-slate-500 dark:text-zinc-400">Вільно прямо сьогодні</div>
          <div
            class="font-bold text-base sm:text-lg mt-0.5 tabular-nums"
            :class="liveFunnel.currentFreeCashUah > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-zinc-400'"
          >
            {{ formatMoney(liveFunnel.currentFreeCashUah, 'UAH', { decimals: 0 }) }}
          </div>
          <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug">
            <template v-if="liveFunnel.nextGuaranteedIncome">
              Можна витратити або кинути на борг до «{{ liveFunnel.nextGuaranteedIncome.title }}» ({{ formatDateUk(liveFunnel.nextGuaranteedIncome.expectedDate) }})
            </template>
            <template v-else>
              Можна витратити або кинути на борг до кінця місяця
            </template>
          </div>
        </div>

        <div class="rounded-xl bg-white/85 dark:bg-zinc-950/60 border border-slate-200/70 dark:border-zinc-800 p-3.5">
          <div class="text-slate-500 dark:text-zinc-400">Прогноз на кінець місяця</div>
          <div class="font-bold text-base sm:text-lg mt-0.5 tabular-nums text-indigo-600 dark:text-indigo-400">
            {{ formatMoney(liveFunnel.projectedFreeCashUah, 'UAH', { decimals: 0 }) }}
          </div>
          <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums leading-snug">
            <template v-if="liveFunnel.upcomingGuaranteedIncomeUah > 0">
              Після доходів (+{{ formatMoney(liveFunnel.upcomingGuaranteedIncomeUah, 'UAH', { decimals: 0 }) }}) та бюджету на життя ({{ formatMoney(liveFunnel.protectedLifeAndHolidayUah, 'UAH', { decimals: 0 }) }}/міс)
            </template>
            <template v-else>
              Після бюджету на життя ({{ formatMoney(liveFunnel.protectedLifeAndHolidayUah, 'UAH', { decimals: 0 }) }}/міс) і всіх платежів
            </template>
          </div>
        </div>
      </div>

      <!-- AI Narrative & Step-by-Step Plan -->
      <div v-if="aiPlan" class="space-y-3.5 pt-3 border-t border-slate-200/70 dark:border-zinc-800">
        <p class="text-sm text-slate-700 dark:text-zinc-200 leading-relaxed">
          {{ formatNumbersInText(aiPlan.summary) }}
        </p>

        <ol v-if="aiPlan.thisMonthActions?.length" class="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-zinc-200">
          <li
            v-for="(step, i) in aiPlan.thisMonthActions.slice(0, 4)"
            :key="i"
            class="rounded-xl bg-white/80 dark:bg-zinc-950/60 border border-slate-200/70 dark:border-zinc-800 p-3 flex gap-2.5"
          >
            <span class="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              {{ i + 1 }}
            </span>
            <span class="leading-relaxed">{{ formatNumbersInText(step) }}</span>
          </li>
        </ol>

        <ul v-if="aiPlan.interestReductionTips?.length" class="space-y-1.5 text-xs text-slate-600 dark:text-zinc-300 pt-1">
          <li v-for="(tip, i) in aiPlan.interestReductionTips.slice(0, 2)" :key="i" class="flex gap-2">
            <span class="text-amber-500 font-bold">•</span>
            <span>{{ formatNumbersInText(tip) }}</span>
          </li>
        </ul>
      </div>
    </div>

    <!-- 3. Chronological Monthly Payments Schedule (Deadlines) with Filter Tabs -->
    <div class="card-surface overflow-hidden">
      <div class="px-4 sm:px-5 py-3.5 space-y-2.5 border-b border-slate-100 dark:border-zinc-800">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <CalendarClock class="w-4 h-4 text-amber-500 shrink-0" />
            <h2 class="font-semibold text-sm truncate">Графік обов'язкових платежів на місяць</h2>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 shrink-0">
              {{ remainingDeadlinesCount }} / {{ obligations.deadlines.length }}
            </span>
          </div>
          <span class="text-xs font-semibold tabular-nums text-slate-700 dark:text-zinc-200 shrink-0">
            До сплати: {{ formatMoney(filteredDeadlinesRemainingUah, 'UAH', { decimals: 0 }) }}
          </span>
        </div>

        <!-- Compact Filter Tabs with Sums -->
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition inline-flex items-center gap-1.5"
            :class="
              deadlineFilter === 'all'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:border-emerald-400'
            "
            @click="deadlineFilter = 'all'"
          >
            <span>Усі ({{ obligations.deadlines.length }})</span>
          </button>

          <button
            type="button"
            class="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition inline-flex items-center gap-1.5 tabular-nums"
            :class="
              deadlineFilter === 'debts'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:border-emerald-400'
            "
            @click="deadlineFilter = 'debts'"
          >
            <span>Кредити й розстрочки ({{ debtDeadlines.length }})</span>
            <span class="opacity-80">· {{ formatMoney(obligations.debtPaymentsRemainingUah, 'UAH', { decimals: 0 }) }}</span>
          </button>

          <button
            type="button"
            class="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition inline-flex items-center gap-1.5 tabular-nums"
            :class="
              deadlineFilter === 'plan'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:border-emerald-400'
            "
            @click="deadlineFilter = 'plan'"
          >
            <span>Обов'язкові витрати плану ({{ planDeadlines.length }})</span>
            <span class="opacity-80">· {{ formatMoney(obligations.planAndBillsRemainingUah, 'UAH', { decimals: 0 }) }}</span>
          </button>
        </div>
      </div>

      <div
        v-if="filteredDeadlines.length === 0"
        class="px-5 py-4 text-xs sm:text-sm text-slate-500 dark:text-zinc-400 flex items-center gap-2"
      >
        <CheckCircle2 class="w-4 h-4 text-emerald-500 shrink-0" />
        <span>У цій категорії обов'язкових платежів на місяць немає</span>
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
        <li
          v-for="item in filteredDeadlines"
          :key="item.key"
          class="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 transition"
          :class="item.isPaid ? 'opacity-55' : ''"
        >
          <label class="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
            <input
              type="checkbox"
              :checked="item.isPaid"
              class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
              @change="toggleDeadlinePaid(item)"
            >
            <div class="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5 min-w-0 flex-1">
              <span
                class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 w-fit tabular-nums"
                :class="
                  item.isPaid
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : item.isPastDue || (item.isUrgent && item.daysUntil <= 2)
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-300/60 dark:border-rose-800/60'
                      : item.isUrgent
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800/60'
                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                "
              >
                {{ item.dueDateLabel }}
                <template v-if="item.isPastDue">
                  · минув
                </template>
                <template v-else-if="item.isUrgent">
                  · {{ item.daysUntil === 0 ? 'сьогодні' : `${item.daysUntil} дн.` }}
                </template>
              </span>

              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-sm font-medium truncate" :class="item.isPaid ? 'line-through text-slate-400' : ''">
                    {{ item.title }}
                  </span>
                  <span
                    class="px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0"
                    :class="deadlineTypeTag(item.source).cls"
                  >
                    {{ deadlineTypeTag(item.source).label }}
                  </span>
                </div>
                <div v-if="item.isPaid" class="text-[10px] text-emerald-600 dark:text-emerald-400">
                  Оплачено в {{ currentMonthLocative }}
                </div>
                <div v-else-if="item.isPastDue" class="text-[10px] text-slate-400">
                  Дата в {{ currentMonthLocative }} минула — відміть галочкою, якщо вже оплачено
                </div>
              </div>
            </div>
          </label>

          <div class="text-right shrink-0">
            <div class="font-bold text-sm tabular-nums">
              {{ formatMoney(item.amount, item.currency, { decimals: item.currency === 'UAH' ? 0 : 2 }) }}
            </div>
            <div v-if="item.currency !== 'UAH'" class="text-[10px] text-slate-400 tabular-nums">
              ≈ {{ formatMoney(item.amountUah, 'UAH', { decimals: 0 }) }}
            </div>
          </div>
        </li>
      </ul>
    </div>

    <!-- 4. Calm Tab Switcher for Managing Lists -->
    <div class="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 text-xs font-medium">
      <button
        type="button"
        class="px-3.5 py-2 rounded-lg transition flex items-center gap-1.5"
        :class="activeTab === 'installments' ? 'bg-white dark:bg-zinc-800 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
        @click="activeTab = 'installments'"
      >
        <CalendarClock class="w-3.5 h-3.5" />
        <span>Розстрочки ({{ store.installments.value.length }})</span>
      </button>
      <button
        type="button"
        class="px-3.5 py-2 rounded-lg transition flex items-center gap-1.5"
        :class="activeTab === 'bills' ? 'bg-white dark:bg-zinc-800 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
        @click="activeTab = 'bills'"
      >
        <ReceiptText class="w-3.5 h-3.5" />
        <span>Обов'язкові ({{ store.recurringBills.value.length }})</span>
      </button>
      <button
        type="button"
        class="px-3.5 py-2 rounded-lg transition flex items-center gap-1.5"
        :class="activeTab === 'cards' ? 'bg-white dark:bg-zinc-800 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
        @click="activeTab = 'cards'"
      >
        <Percent class="w-3.5 h-3.5" />
        <span>Кредитки ({{ creditCards.length }})</span>
      </button>
    </div>

    <!-- Tab 1: Installments -->
    <div v-if="activeTab === 'installments'" class="card-surface overflow-hidden">
      <div v-if="store.installments.value.length === 0" class="p-8 text-center space-y-2">
        <p class="text-xs text-slate-500 dark:text-zinc-400">Активних розстрочок ще немає.</p>
        <button type="button" class="btn-secondary text-xs" @click="openCreateInst">
          <Plus class="w-3.5 h-3.5" /> Додати розстрочку
        </button>
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
        <li v-for="inst in store.installments.value" :key="inst.id" class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-semibold text-sm">{{ inst.name }}</span>
              <span
                class="px-2 py-0.5 rounded-full text-[10px] font-semibold"
                :class="inst.monthly_fee_pct > 0 ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'"
              >
                {{ inst.monthly_fee_pct > 0 ? `${inst.monthly_fee_pct}%/міс` : '0%' }}
              </span>
            </div>
            <div class="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {{ store.getAccountById(inst.account_id)?.name || 'Картка' }} · {{ inst.payment_day }}-го числа · {{ inst.paid_months }}/{{ inst.total_months }} міс. · залишок {{ formatMoney(inst.remaining_amount, inst.currency, { decimals: 0 }) }}
            </div>
          </div>

          <div class="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <div class="text-right mr-1">
              <div class="font-bold text-sm tabular-nums">{{ formatMoney(inst.monthly_payment, inst.currency, { decimals: inst.currency === 'UAH' ? 0 : 2 }) }}/міс</div>
              <div v-if="inst.currency !== 'UAH'" class="text-[10px] text-slate-400 tabular-nums">
                ≈ {{ formatMoney(toUah(inst.monthly_payment, inst.currency), 'UAH', { decimals: 0 }) }}/міс
              </div>
            </div>
            <button
              type="button"
              class="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 transition"
              :disabled="payingInstId === inst.id"
              @click="onPayInstallmentMonth(inst)"
            >
              {{ payingInstId === inst.id ? '...' : '+1 сплачено' }}
            </button>
            <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="openEditInst(inst)">
              <Pencil class="w-3.5 h-3.5" />
            </button>
            <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-500" @click="store.deleteInstallment(inst.id)">
              <Trash2 class="w-3.5 h-3.5" />
            </button>
          </div>
        </li>
      </ul>
    </div>

    <!-- Tab 2: Mandatory Monthly Bills -->
    <div v-else-if="activeTab === 'bills'" class="card-surface overflow-hidden">
      <div class="px-4 py-2.5 bg-cyan-50/70 dark:bg-cyan-950/25 border-b border-cyan-200/60 dark:border-cyan-900/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-zinc-300">
        <span>Регулярні щомісячні оплати (не борги) — автоматично переносяться на кожен місяць у <strong>🔴 Критичні</strong> плану.</span>
        <NuxtLink to="/plan" class="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0">
          Відкрити План →
        </NuxtLink>
      </div>

      <div v-if="store.recurringBills.value.length === 0" class="p-8 text-center space-y-2">
        <p class="text-xs text-slate-500 dark:text-zinc-400">Додайте оренду, комуналку, інтернет чи зв'язок — вони автоматично потраплятимуть щомісяця в 🔴 Критичні плану та Safe-to-Spend.</p>
        <button type="button" class="btn-secondary text-xs" @click="openCreateBill">
          <Plus class="w-3.5 h-3.5" /> Додати оплату
        </button>
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
        <li v-for="bill in store.recurringBills.value" :key="bill.id" class="p-4 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="font-semibold text-sm truncate">{{ bill.name }}</div>
            <div class="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              До {{ bill.due_day }}-го числа
              <span v-if="bill.account_id"> · {{ store.getAccountById(bill.account_id)?.name }}</span>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <div class="text-right">
              <div class="font-bold text-sm tabular-nums">{{ formatMoney(bill.amount, bill.currency, { decimals: bill.currency === 'UAH' ? 0 : 2 }) }}</div>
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
      </ul>
    </div>

    <!-- Tab 3: Credit Cards -->
    <div v-else class="card-surface overflow-hidden">
      <div v-if="creditCards.length === 0" class="p-8 text-center space-y-2">
        <p class="text-xs text-slate-500 dark:text-zinc-400">Карток із кредитним лімітом ще не додано.</p>
        <button type="button" class="btn-secondary text-xs" @click="openCreateAccount()">
          <Plus class="w-3.5 h-3.5" /> Додати картку
        </button>
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
        <li v-for="acc in creditCards" :key="acc.id" class="p-4 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0" :style="{ backgroundColor: acc.color }">
              <CreditCard class="w-4 h-4" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-semibold text-sm truncate">{{ acc.name }}</span>
                <span
                  v-if="acc.credit_used > 0"
                  class="px-2 py-0.5 rounded-full text-[10px] font-semibold"
                  :class="acc.in_grace_period ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'"
                >
                  {{ acc.in_grace_period ? `Грейс 0% до ${acc.grace_due_day || 25}-го` : 'Поза грейсом (капає %)' }}
                </span>
              </div>
              <div class="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                Борг {{ formatMoney(acc.credit_used, acc.currency, { decimals: 0 }) }} / ліміт {{ formatMoney(acc.credit_limit, acc.currency, { decimals: 0 }) }}
                <span v-if="acc.monthly_interest_rate > 0"> · {{ acc.monthly_interest_rate }}%/міс</span>
                <span v-if="acc.min_payment && acc.min_payment > 0" class="text-amber-600 dark:text-amber-400 font-medium">
                  · мін. {{ formatMoney(acc.min_payment, acc.currency, { decimals: 0 }) }}/міс
                </span>
              </div>
            </div>
          </div>
          <button type="button" class="btn-secondary text-xs py-1.5 px-3" @click="openEditAccount(acc)">
            Оновити
          </button>
        </li>
      </ul>
    </div>

    <DebtsInstallmentFormModal :open="instModalOpen" :installment="editingInst" @close="instModalOpen = false" />
    <DebtsRecurringBillFormModal :open="billModalOpen" :bill="editingBill" @close="billModalOpen = false" />
  </div>
</template>
