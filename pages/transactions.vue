<script setup lang="ts">
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  CreditCard,
  FileUp,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
} from 'lucide-vue-next'
import type { PlannedExpense, Transaction, TransactionType } from '~/types/finance'
import { formatDateUk, formatMoney } from '~/utils/format'
import { extractTransactionTags, normalizeEnvelopeTag } from '~/utils/plannedEnvelopes'

const store = useFinanceStore()
const { txToUah } = useRates()
const { openCreateAccount } = useAccountModal()
const { openManageCategories } = useCategoryModal()

const search = ref('')
const filterType = ref<'all' | TransactionType>('all')
const filterCategory = ref<string>('all')
const filterAccount = ref<string>('all')
const showAddModal = ref(false)
const editingTx = ref<Transaction | null>(null)

function openCreateTx() {
  editingTx.value = null
  showAddModal.value = true
}

function openEditTx(tx: Transaction) {
  editingTx.value = tx
  showAddModal.value = true
}

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return store.transactions.value.filter((tx) => {
    if (filterType.value !== 'all' && tx.type !== filterType.value) return false
    if (filterCategory.value !== 'all' && tx.category_id !== filterCategory.value) return false
    if (filterAccount.value !== 'all' && tx.account_id !== filterAccount.value) return false
    if (q) {
      const text = `${tx.merchant || ''} ${tx.description || ''}`.toLowerCase()
      if (!text.includes(q)) return false
    }
    return true
  })
})

const totals = computed(() => {
  let expense = 0
  let income = 0
  for (const tx of filtered.value) {
    if (tx.type === 'expense') expense += txToUah(tx)
    if (tx.type === 'income') income += txToUah(tx)
  }
  return { expense, income }
})

const categoryNameMap = computed(() => {
  const m = new Map<string, string>()
  for (const c of store.categories.value) m.set(c.id, c.name)
  return m
})

function getPlansForTransaction(tx: Transaction): PlannedExpense[] {
  const txMonth = String(tx.occurred_at || '').slice(0, 7)
  return store.plannedExpenses.value.filter(p => p.month === txMonth && (!p.is_paid || p.id === tx.planned_expense_id))
}

function getAutoMatchedPlanForTx(tx: Transaction): PlannedExpense | null {
  if (tx.type !== 'expense' || tx.planned_expense_id) return null
  const txMonth = String(tx.occurred_at || '').slice(0, 7)
  const txTags = extractTransactionTags(tx, categoryNameMap.value)
  if (txTags.size === 0) return null
  return store.plannedExpenses.value.find(
    p => p.month === txMonth && p.linked_tag && txTags.has(normalizeEnvelopeTag(p.linked_tag)),
  ) || null
}

async function onChangeCategory(tx: Transaction, event: Event) {
  const categoryId = (event.target as HTMLSelectElement).value || null
  await store.updateTransaction(tx.id, { category_id: categoryId })
}

async function onChangePlannedExpense(tx: Transaction, event: Event) {
  const plannedExpenseId = (event.target as HTMLSelectElement).value || null
  await store.updateTransaction(tx.id, { planned_expense_id: plannedExpenseId })
}

async function onToggleTransfer(tx: Transaction) {
  const nextType: TransactionType = tx.type === 'transfer' ? 'expense' : 'transfer'
  const transferCat = store.categories.value.find(c => c.type === 'transfer')
  await store.updateTransaction(tx.id, {
    type: nextType,
    ...(nextType === 'transfer' && transferCat ? { category_id: transferCat.id } : {}),
  })
}

async function onDelete(id: string) {
  await store.deleteTransaction(id)
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold tracking-tight">Транзакції</h1>
        <p class="text-xs sm:text-sm text-slate-500 dark:text-zinc-400">
          Показано {{ filtered.length }} · Витрати: {{ formatMoney(totals.expense, 'UAH', { decimals: 0 }) }} · Доходи: {{ formatMoney(totals.income, 'UAH', { decimals: 0 }) }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-secondary text-xs sm:text-sm" @click="openManageCategories()">
          <Tag class="w-4 h-4 text-emerald-500" />
          <span>Категорії</span>
        </button>
        <NuxtLink to="/import" class="btn-secondary text-xs sm:text-sm">
          <FileUp class="w-4 h-4 text-emerald-500" />
          <span>Імпорт PDF</span>
        </NuxtLink>
        <button type="button" class="btn-primary text-xs sm:text-sm" @click="openCreateTx">
          <Plus class="w-4 h-4" />
          <span>Додати</span>
        </button>
      </div>
    </div>

    <!-- Quick Card Filter Strip -->
    <div class="flex items-center gap-2 overflow-x-auto pb-1">
      <button
        type="button"
        class="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition"
        :class="
          filterAccount === 'all'
            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
            : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-emerald-400'
        "
        @click="filterAccount = 'all'"
      >
        <CreditCard class="w-3.5 h-3.5" />
        <span>Усі картки</span>
      </button>

      <button
        v-for="acc in store.accounts.value"
        :key="acc.id"
        type="button"
        class="shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border transition"
        :class="
          filterAccount === acc.id
            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
            : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-emerald-400'
        "
        @click="filterAccount = filterAccount === acc.id ? 'all' : acc.id"
      >
        <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: acc.color }" />
        <span>{{ acc.name }}</span>
        <span class="opacity-70 tabular-nums">{{ formatMoney(acc.balance, acc.currency, { decimals: 0 }) }}</span>
      </button>

      <button
        type="button"
        class="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium border border-dashed border-slate-300 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition"
        @click="openCreateAccount((acc) => { filterAccount = acc.id })"
      >
        <Plus class="w-3.5 h-3.5" />
        <span>Нова картка</span>
      </button>
    </div>

    <!-- Filters -->
    <div class="card-surface p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="relative">
        <Search class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          v-model="search"
          type="text"
          placeholder="Пошук мерчанта або опису..."
          class="input-base pl-10"
        >
      </div>

      <select v-model="filterType" class="input-base">
        <option value="all">Усі типи</option>
        <option value="expense">Витрати</option>
        <option value="income">Доходи</option>
        <option value="transfer">Внутрішні перекази</option>
      </select>

      <select v-model="filterCategory" class="input-base">
        <option value="all">Усі категорії</option>
        <option v-for="cat in store.categories.value" :key="cat.id" :value="cat.id">
          {{ cat.name }}
        </option>
      </select>

      <select v-model="filterAccount" class="input-base">
        <option value="all">Усі рахунки</option>
        <option v-for="acc in store.accounts.value" :key="acc.id" :value="acc.id">
          {{ acc.name }}
        </option>
      </select>
    </div>

    <!-- Transactions List -->
    <div class="card-surface overflow-hidden">
      <div v-if="filtered.length === 0" class="py-12 text-center text-sm text-slate-500 dark:text-zinc-400">
        За обраними фільтрами операцій не знайдено.
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
        <li
          v-for="tx in filtered"
          :key="tx.id"
          class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-zinc-800/30 transition"
        >
          <div class="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            <div
              class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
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

            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-medium text-sm truncate">{{ tx.merchant || tx.description }}</span>
                <span
                  v-if="tx.type === 'transfer'"
                  class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  Внутрішній переказ
                </span>
                <span
                  v-if="tx.source === 'pdf_import'"
                  class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                >
                  PDF
                </span>
                <span
                  v-if="tx.type === 'expense' && tx.planned_expense_id"
                  class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/15 text-sky-700 dark:text-sky-300"
                >
                  Конверт: {{ store.plannedExpenses.value.find(p => p.id === tx.planned_expense_id)?.title || 'План' }}
                </span>
                <span
                  v-else-if="getAutoMatchedPlanForTx(tx)"
                  class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-500/15 text-violet-700 dark:text-violet-300"
                >
                  Авто-конверт: {{ getAutoMatchedPlanForTx(tx)?.title }}
                </span>
              </div>
              <div class="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                {{ formatDateUk(tx.occurred_at) }} · {{ store.getAccountById(tx.account_id)?.name || 'Рахунок' }}
                <span v-if="tx.description && tx.description !== tx.merchant"> · {{ tx.description }}</span>
              </div>
            </div>
          </div>

          <div class="flex items-center justify-between sm:justify-end gap-2.5 flex-wrap">
            <select
              :value="tx.category_id || ''"
              class="rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs max-w-[170px]"
              @change="onChangeCategory(tx, $event)"
            >
              <option value="">Без категорії</option>
              <option v-for="cat in store.categories.value" :key="cat.id" :value="cat.id">
                {{ cat.name }}
              </option>
            </select>

            <select
              v-if="tx.type === 'expense' && getPlansForTransaction(tx).length > 0"
              :value="tx.planned_expense_id || ''"
              class="rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1.5 text-xs max-w-[165px]"
              title="Прив'язати до пункту плану"
              @change="onChangePlannedExpense(tx, $event)"
            >
              <option value="">План: не прив'язано</option>
              <option v-for="plan in getPlansForTransaction(tx)" :key="plan.id" :value="plan.id">
                Конверт: {{ plan.title }}
              </option>
            </select>

            <button
              type="button"
              class="p-1.5 rounded-lg border text-xs transition"
              :class="tx.type === 'transfer' ? 'border-indigo-500 text-indigo-500 bg-indigo-500/10' : 'border-slate-200 dark:border-zinc-700 text-slate-400 hover:text-indigo-500'"
              title="Позначити як внутрішній переказ між своїми картками"
              @click="onToggleTransfer(tx)"
            >
              <ArrowLeftRight class="w-3.5 h-3.5" />
            </button>

            <div class="min-w-[85px] text-right">
              <div
                class="font-bold text-sm tabular-nums"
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

            <button
              type="button"
              class="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
              title="Редагувати (сума, валюта, рахунок)"
              @click="openEditTx(tx)"
            >
              <Pencil class="w-4 h-4" />
            </button>

            <button
              type="button"
              class="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
              title="Видалити"
              @click="onDelete(tx.id)"
            >
              <Trash2 class="w-4 h-4" />
            </button>
          </div>
        </li>
      </ul>
    </div>

    <TransactionsTransactionFormModal
      :open="showAddModal"
      :transaction="editingTx"
      @close="showAddModal = false; editingTx = null"
    />
  </div>
</template>
