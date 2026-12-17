<script setup lang="ts">
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CreditCard,
  FileUp,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Tag,
  Target,
  Trash2,
} from 'lucide-vue-next'
import type { Category, PlannedExpense, Transaction, TransactionType } from '~/types/finance'
import { formatDateUk, formatMoney } from '~/utils/format'
import { computePlannedEnvelopesMap, doesTransactionMatchPlanTag, extractTransactionTags, parseLinkedTag } from '~/utils/plannedEnvelopes'

const store = useFinanceStore()
const { toUah, txToUah } = useRates()
const { openCreateAccount } = useAccountModal()
const { openManageCategories } = useCategoryModal()

const search = ref('')
const filterType = ref<'all' | TransactionType>('all')
const filterCategory = ref<string>('all')
const filterAccount = ref<string>('all')
const showAddModal = ref(false)
const editingTx = ref<Transaction | null>(null)

// Popover state: at most one open popover/menu across the whole list
const openCategoryMenuId = ref<string | null>(null)
const openActionMenuId = ref<string | null>(null)
const actionMenuSubView = ref<'main' | 'plan'>('main')

function closeAllMenus() {
  openCategoryMenuId.value = null
  openActionMenuId.value = null
  actionMenuSubView.value = 'main'
}

function toggleCategoryMenu(txId: string) {
  openActionMenuId.value = null
  actionMenuSubView.value = 'main'
  openCategoryMenuId.value = openCategoryMenuId.value === txId ? null : txId
}

function toggleActionMenu(txId: string, subView: 'main' | 'plan' = 'main') {
  openCategoryMenuId.value = null
  if (openActionMenuId.value === txId && actionMenuSubView.value === subView) {
    closeAllMenus()
    return
  }
  openActionMenuId.value = txId
  actionMenuSubView.value = subView
}

function handleGlobalClick(e: MouseEvent) {
  const target = e.target as HTMLElement | null
  if (target?.closest('[data-tx-popover]')) return
  closeAllMenus()
}

function handleGlobalKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') closeAllMenus()
}

onMounted(() => {
  document.addEventListener('click', handleGlobalClick)
  document.addEventListener('keydown', handleGlobalKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleGlobalClick)
  document.removeEventListener('keydown', handleGlobalKeydown)
})

function openCreateTx() {
  closeAllMenus()
  editingTx.value = null
  showAddModal.value = true
}

function openEditTx(tx: Transaction) {
  closeAllMenus()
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

const categoryById = computed(() => {
  const m = new Map<string, Category>()
  for (const c of store.categories.value) m.set(c.id, c)
  return m
})

const categoryNameMap = computed(() => {
  const m = new Map<string, string>()
  for (const c of store.categories.value) m.set(c.id, c.name)
  return m
})

const envelopeMap = computed(() =>
  computePlannedEnvelopesMap({
    plannedExpenses: store.plannedExpenses.value,
    transactions: store.transactions.value,
    categories: store.categories.value,
    toUah,
    getTxUah: txToUah,
  }),
)

function truncateText(text: string, maxLen = 36): string {
  const clean = String(text || '').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen).trimEnd()}…`
}

function getPlansForTransaction(tx: Transaction): PlannedExpense[] {
  const txMonth = String(tx.occurred_at || '').slice(0, 7)
  return store.plannedExpenses.value.filter(
    p => p.month === txMonth && (!p.is_paid || p.id === tx.planned_expense_id),
  )
}

function getLinkedPlanForTx(tx: Transaction): { plan: PlannedExpense; isAuto: boolean } | null {
  if (tx.type !== 'expense') return null
  if (tx.planned_expense_id) {
    const direct = store.plannedExpenses.value.find(p => p.id === tx.planned_expense_id)
    if (direct) return { plan: direct, isAuto: false }
  }
  const txDateIso = String(tx.occurred_at || '').slice(0, 10)
  const txMonth = txDateIso.slice(0, 7)
  const txTags = extractTransactionTags(tx, categoryNameMap.value)
  if (txTags.size === 0) return null
  const auto = store.plannedExpenses.value.find(
    p => p.month === txMonth && doesTransactionMatchPlanTag(txDateIso, txTags, p.linked_tag),
  )
  return auto ? { plan: auto, isAuto: true } : null
}

function getTxHashtag(tx: Transaction): string | null {
  const metaTags = (tx.metadata as any)?.tags
  if (Array.isArray(metaTags) && typeof metaTags[0] === 'string' && metaTags[0].trim()) {
    return `#${metaTags[0].trim().replace(/^#+/, '')}`
  }
  const text = `${tx.merchant || ''} ${tx.description || ''}`
  const match = text.match(/#([\p{L}\p{N}_-]{2,40})/u)
  if (match) return `#${match[1]}`
  const linked = getLinkedPlanForTx(tx)
  const linkedTagDisplay = linked?.isAuto ? parseLinkedTag(linked.plan.linked_tag).tag : null
  if (linkedTagDisplay) {
    return `#${linkedTagDisplay}`
  }
  return null
}

function getCategoriesForTx(tx: Transaction): Category[] {
  const sameType = store.categories.value.filter(c => c.type === tx.type)
  return sameType.length > 0 ? sameType : store.categories.value
}

async function onSelectCategory(tx: Transaction, categoryId: string | null) {
  closeAllMenus()
  await store.updateTransaction(tx.id, { category_id: categoryId })
}

async function onSelectPlan(tx: Transaction, plannedExpenseId: string | null) {
  closeAllMenus()
  await store.updateTransaction(tx.id, { planned_expense_id: plannedExpenseId })
}

async function onToggleTransfer(tx: Transaction) {
  closeAllMenus()
  const nextType: TransactionType = tx.type === 'transfer' ? 'expense' : 'transfer'
  const transferCat = store.categories.value.find(c => c.type === 'transfer')
  await store.updateTransaction(tx.id, {
    type: nextType,
    ...(nextType === 'transfer' && transferCat ? { category_id: transferCat.id } : {}),
  })
}

async function onDelete(id: string) {
  closeAllMenus()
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

    <!-- Clean 3-Column Transactions List (overflow-visible so dropdown popovers are never clipped) -->
    <div class="card-surface overflow-visible">
      <div v-if="filtered.length === 0" class="py-12 text-center text-sm text-slate-500 dark:text-zinc-400">
        За обраними фільтрами операцій не знайдено.
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
        <li
          v-for="tx in filtered"
          :key="tx.id"
          class="flex items-center justify-between gap-3 py-3.5 px-4 hover:bg-slate-50/70 dark:hover:bg-zinc-800/30 transition first:rounded-t-2xl last:rounded-b-2xl"
        >
          <!-- Column 1: Icon + Merchant/Title + Compact Metadata -->
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <div
              class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              :style="
                tx.type === 'expense' && tx.category_id && categoryById.get(tx.category_id)?.color
                  ? {
                      backgroundColor: `${categoryById.get(tx.category_id)?.color}1a`,
                      color: categoryById.get(tx.category_id)?.color,
                    }
                  : undefined
              "
              :class="
                tx.type === 'income'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : tx.type === 'transfer'
                    ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                    : !tx.category_id
                      ? 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                      : ''
              "
            >
              <ArrowUpRight v-if="tx.type === 'income'" class="w-4 h-4" />
              <ArrowLeftRight v-else-if="tx.type === 'transfer'" class="w-4 h-4" />
              <ArrowDownRight v-else class="w-4 h-4" />
            </div>

            <div class="min-w-0 flex-1">
              <div class="font-medium text-sm text-slate-900 dark:text-zinc-100 truncate">
                {{ tx.merchant || tx.description }}
              </div>
              <div class="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                {{ formatDateUk(tx.occurred_at) }}
                <span> • {{ store.getAccountById(tx.account_id)?.name || 'Рахунок' }}</span>
                <span v-if="getTxHashtag(tx)" class="text-violet-600 dark:text-violet-400">
                  • {{ getTxHashtag(tx) }}
                </span>
                <span v-else-if="tx.type === 'transfer'" class="text-indigo-500">
                  • Переказ
                </span>
              </div>

              <!-- Compact badges on mobile (under metadata so title stays wide & readable) -->
              <div class="flex sm:hidden items-center gap-1.5 mt-1.5 flex-wrap" data-tx-popover>
                <div class="relative">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border border-slate-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-emerald-400 transition max-w-[140px]"
                    @click.stop="toggleCategoryMenu(`m:${tx.id}`)"
                  >
                    <span
                      class="w-1.5 h-1.5 rounded-full shrink-0"
                      :style="{ backgroundColor: categoryById.get(tx.category_id || '')?.color || '#94a3b8' }"
                    />
                    <span class="truncate">{{ categoryById.get(tx.category_id || '')?.name || 'Без категорії' }}</span>
                  </button>

                  <div
                    v-if="openCategoryMenuId === `m:${tx.id}`"
                    class="absolute left-0 top-full mt-1.5 z-50 w-52 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl py-1 max-h-60 overflow-y-auto"
                  >
                    <button
                      type="button"
                      class="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-zinc-800 transition"
                      :class="!tx.category_id ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-500'"
                      @click="onSelectCategory(tx, null)"
                    >
                      <span class="truncate">Без категорії</span>
                      <Check v-if="!tx.category_id" class="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <button
                      v-for="cat in getCategoriesForTx(tx)"
                      :key="cat.id"
                      type="button"
                      class="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-zinc-800 transition"
                      :class="tx.category_id === cat.id ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-medium' : 'text-slate-700 dark:text-zinc-200'"
                      @click="onSelectCategory(tx, cat.id)"
                    >
                      <span class="flex items-center gap-2 min-w-0">
                        <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: cat.color }" />
                        <span class="truncate">{{ cat.name }}</span>
                      </span>
                      <Check v-if="tx.category_id === cat.id" class="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                </div>

                <button
                  v-if="getLinkedPlanForTx(tx)"
                  type="button"
                  class="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 max-w-[140px] hover:bg-emerald-500/20 transition"
                  :title="getLinkedPlanForTx(tx)?.plan.title"
                  @click.stop="toggleActionMenu(tx.id, 'plan')"
                >
                  <span class="truncate">🎯 {{ truncateText(getLinkedPlanForTx(tx)!.plan.title, 20) }}</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Column 2: Compact Category & Plan Envelope Badges (desktop/tablet) -->
          <div class="hidden sm:flex items-center gap-1.5 shrink-0" data-tx-popover>
            <div class="relative">
              <button
                type="button"
                class="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border border-slate-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-emerald-400 transition max-w-[165px]"
                title="Швидко змінити категорію"
                @click.stop="toggleCategoryMenu(tx.id)"
              >
                <span
                  class="w-2 h-2 rounded-full shrink-0"
                  :style="{ backgroundColor: categoryById.get(tx.category_id || '')?.color || '#94a3b8' }"
                />
                <span class="truncate">{{ categoryById.get(tx.category_id || '')?.name || 'Без категорії' }}</span>
              </button>

              <!-- Quick Category Popover -->
              <div
                v-if="openCategoryMenuId === tx.id"
                class="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl py-1 max-h-64 overflow-y-auto"
              >
                <button
                  type="button"
                  class="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-zinc-800 transition"
                  :class="!tx.category_id ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-500'"
                  @click="onSelectCategory(tx, null)"
                >
                  <span class="truncate">Без категорії</span>
                  <Check v-if="!tx.category_id" class="w-3.5 h-3.5 shrink-0" />
                </button>
                <button
                  v-for="cat in getCategoriesForTx(tx)"
                  :key="cat.id"
                  type="button"
                  class="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-zinc-800 transition"
                  :class="tx.category_id === cat.id ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-medium' : 'text-slate-700 dark:text-zinc-200'"
                  @click="onSelectCategory(tx, cat.id)"
                >
                  <span class="flex items-center gap-2 min-w-0">
                    <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: cat.color }" />
                    <span class="truncate">{{ cat.name }}</span>
                  </span>
                  <Check v-if="tx.category_id === cat.id" class="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            </div>

            <!-- Only rendered when linked to a plan envelope -->
            <button
              v-if="getLinkedPlanForTx(tx)"
              type="button"
              class="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full transition max-w-[150px]"
              :class="
                getLinkedPlanForTx(tx)?.isAuto
                  ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
              "
              :title="`Конверт: ${getLinkedPlanForTx(tx)!.plan.title}`"
              @click.stop="toggleActionMenu(tx.id, 'plan')"
            >
              <span class="truncate">🎯 {{ truncateText(getLinkedPlanForTx(tx)!.plan.title, 22) }}</span>
            </button>
          </div>

          <!-- Column 3: Amount + Single Three-Dots Action Menu -->
          <div class="shrink-0 flex items-center gap-2" data-tx-popover>
            <div class="text-right">
              <div
                class="font-semibold text-sm tabular-nums whitespace-nowrap"
                :class="
                  tx.type === 'income'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : tx.type === 'transfer'
                      ? 'text-indigo-500'
                      : 'text-slate-900 dark:text-zinc-100'
                "
              >
                {{ tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : '' }}{{ formatMoney(tx.amount, tx.currency, { decimals: tx.currency === 'UAH' ? 0 : 2 }) }}
              </div>
              <div v-if="tx.currency !== 'UAH'" class="text-[10px] text-slate-400 dark:text-zinc-500 tabular-nums whitespace-nowrap">
                ≈ {{ formatMoney(txToUah(tx), 'UAH', { decimals: 0 }) }}
              </div>
            </div>

            <div class="relative">
              <button
                type="button"
                class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
                title="Дії з транзакцією"
                :aria-expanded="openActionMenuId === tx.id"
                @click.stop="toggleActionMenu(tx.id, 'main')"
              >
                <MoreVertical class="w-4 h-4" />
              </button>

              <!-- Action Dropdown Popover -->
              <div
                v-if="openActionMenuId === tx.id"
                class="absolute right-0 top-full mt-1.5 z-50 w-60 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl py-1.5 overflow-hidden"
              >
                <!-- Main Menu View -->
                <template v-if="actionMenuSubView === 'main'">
                  <button
                    v-if="tx.type === 'expense'"
                    type="button"
                    class="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center justify-between gap-2 transition"
                    @click.stop="getPlansForTransaction(tx).length > 0 ? (actionMenuSubView = 'plan') : openEditTx(tx)"
                  >
                    <span class="flex items-center gap-2.5 min-w-0">
                      <Target class="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span class="truncate">Прив'язати до плану</span>
                    </span>
                    <ChevronRight class="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>

                  <button
                    type="button"
                    class="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2.5 transition"
                    @click="onToggleTransfer(tx)"
                  >
                    <ArrowLeftRight class="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span class="truncate">
                      {{ tx.type === 'transfer' ? 'Зняти позначку переказу' : 'Позначити як переказ' }}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2.5 transition"
                    @click="openEditTx(tx)"
                  >
                    <Pencil class="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Редагувати</span>
                  </button>

                  <div class="my-1 border-t border-slate-100 dark:border-zinc-800" />

                  <button
                    type="button"
                    class="w-full px-3.5 py-2 text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5 transition"
                    @click="onDelete(tx.id)"
                  >
                    <Trash2 class="w-3.5 h-3.5 shrink-0" />
                    <span>Видалити</span>
                  </button>
                </template>

                <!-- Quick Plan Envelope Picker Sub-View -->
                <template v-else>
                  <div class="px-3 py-1.5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                    <span class="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Обрати конверт плану</span>
                    <button
                      type="button"
                      class="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline"
                      @click.stop="actionMenuSubView = 'main'"
                    >
                      Назад
                    </button>
                  </div>

                  <div class="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/70">
                    <button
                      type="button"
                      class="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-zinc-800 transition"
                      :class="!tx.planned_expense_id ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-500'"
                      @click="onSelectPlan(tx, null)"
                    >
                      <span class="truncate">Не прив'язувати</span>
                      <Check v-if="!tx.planned_expense_id" class="w-3.5 h-3.5 shrink-0" />
                    </button>

                    <button
                      v-for="plan in getPlansForTransaction(tx)"
                      :key="plan.id"
                      type="button"
                      class="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-zinc-800 transition"
                      :class="tx.planned_expense_id === plan.id ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-medium' : 'text-slate-700 dark:text-zinc-200'"
                      @click="onSelectPlan(tx, plan.id)"
                    >
                      <div class="min-w-0 flex-1">
                        <div class="truncate">🎯 {{ truncateText(plan.title, 34) }}</div>
                        <div class="text-[10px] text-slate-400 tabular-nums">
                          залишок {{ formatMoney(envelopeMap.get(plan.id)?.remainingUah ?? toUah(plan.amount, plan.currency), 'UAH', { decimals: 0 }) }}
                        </div>
                      </div>
                      <Check v-if="tx.planned_expense_id === plan.id" class="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    </button>
                  </div>
                </template>
              </div>
            </div>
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
