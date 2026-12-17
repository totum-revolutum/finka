<script setup lang="ts">
import { Banknote, FileUp, Plus, X } from 'lucide-vue-next'
import type { CurrencyCode } from '~/types/finance'
import { formatMoney } from '~/utils/format'

const { isCashModalOpen, closeQuickCash } = useQuickModal()
const { openCreateCategory } = useCategoryModal()
const { toUah, convert, getRateToUah } = useRates()
const store = useFinanceStore()

const amount = ref<string>('')
const description = ref<string>('')
const selectedCategoryId = ref<string | null>(null)
const selectedAccountId = ref<string | null>(null)
const selectedPlanId = ref<string>('')
const excludeFromDaily = ref(false)
const currency = ref<CurrencyCode>('UAH')
const currentMonthKey = computed(() => new Date().toISOString().slice(0, 7))
const currencyTouched = ref(false)
const saving = ref(false)
const formError = ref<string | null>(null)

const expenseCategories = computed(() =>
  store.categories.value.filter(c => c.type === 'expense'),
)

const selectedAccount = computed(() =>
  store.accounts.value.find(a => a.id === selectedAccountId.value) || null,
)

const numericAmount = computed(() => Number(String(amount.value).replace(',', '.')) || 0)

const conversionPreview = computed<string | null>(() => {
  if (numericAmount.value <= 0) return null
  const acc = selectedAccount.value
  const uahVal = toUah(numericAmount.value, currency.value)
  if (acc && acc.currency !== currency.value) {
    const deducted = convert(numericAmount.value, currency.value, acc.currency)
    return `З «${acc.name}» спишеться ≈ ${formatMoney(deducted, acc.currency, { decimals: 0 })} (курс ${getRateToUah(currency.value)} ₴)`
  }
  if (currency.value !== 'UAH') {
    return `У статистиці та аналітиці: ≈ ${formatMoney(uahVal, 'UAH', { decimals: 0 })}`
  }
  return null
})

watch(isCashModalOpen, (open) => {
  if (!open) return
  formError.value = null
  amount.value = ''
  description.value = ''
  selectedPlanId.value = ''
  excludeFromDaily.value = false
  currencyTouched.value = false

  // Default to Cash account for 1-click cash expense
  const cashAcc = store.accounts.value.find(a => a.type === 'cash') || store.accounts.value[0]
  selectedAccountId.value = cashAcc?.id || null
  currency.value = (cashAcc?.currency as CurrencyCode) || 'UAH'

  if (!selectedCategoryId.value && expenseCategories.value.length > 0) {
    selectedCategoryId.value = expenseCategories.value[0].id
  }
})

watch(selectedAccountId, (id) => {
  // Only auto-match account currency if the user has NOT manually picked a currency
  if (currencyTouched.value) return
  const acc = store.accounts.value.find(a => a.id === id)
  if (acc) currency.value = acc.currency
})

const quickAmounts = computed(() =>
  currency.value === 'UAH' ? [50, 100, 200, 500] : [5, 10, 20, 50],
)

const currencySymbol = computed(() =>
  currency.value === 'USD' ? '$' : currency.value === 'EUR' ? '€' : '₴',
)

async function handleSubmit() {
  const num = numericAmount.value
  if (!num || num <= 0) {
    formError.value = 'Введіть коректну суму витрати'
    return
  }

  saving.value = true
  formError.value = null
  try {
    const catName = store.getCategoryById(selectedCategoryId.value)?.name || 'Витрата'
    await store.addTransaction({
      account_id: selectedAccountId.value,
      category_id: selectedCategoryId.value,
      type: 'expense',
      amount: num,
      currency: currency.value,
      merchant: description.value.trim() || catName,
      description: description.value.trim() || catName,
      occurred_at: new Date().toISOString(),
      planned_expense_id: selectedPlanId.value || null,
      exclude_from_daily: excludeFromDaily.value,
      source: 'manual',
    })
    closeQuickCash()
  }
  catch (err: any) {
    formError.value = err?.message || 'Не вдалося зберегти витрату'
  }
  finally {
    saving.value = false
  }
}

async function goToPdfImport() {
  closeQuickCash()
  await navigateTo('/import')
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isCashModalOpen"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm py-4"
        @click.self="closeQuickCash"
      >
        <div class="w-full max-w-md mx-4 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <div class="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                <Banknote class="w-5 h-5" />
              </div>
              <div>
                <h2 class="font-bold text-base">Швидка витрата</h2>
                <p class="text-xs text-slate-500 dark:text-zinc-400">Запис готівки або картки у UAH / USD / EUR</p>
              </div>
            </div>
            <button
              type="button"
              class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              @click="closeQuickCash"
            >
              <X class="w-5 h-5" />
            </button>
          </div>

          <!-- Quick jump to PDF import -->
          <button
            type="button"
            class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-zinc-800/90 hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 transition"
            @click="goToPdfImport"
          >
            <span class="flex items-center gap-2">
              <FileUp class="w-4 h-4 text-emerald-500" />
              Потрібно завантажити PDF-виписку банку?
            </span>
            <span class="text-emerald-600 dark:text-emerald-400 font-semibold">Імпорт →</span>
          </button>

          <form class="space-y-4" @submit.prevent="handleSubmit">
            <!-- Amount + Currency Picker -->
            <div>
              <div class="flex items-center justify-between mb-1.5">
                <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400">Сума ({{ currency }})</label>
                <div class="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-zinc-800 text-[11px] font-semibold">
                  <button
                    v-for="ccy in (['UAH', 'USD', 'EUR'] as const)"
                    :key="ccy"
                    type="button"
                    class="px-2 py-0.5 rounded-md transition"
                    :class="currency === ccy ? 'bg-white dark:bg-zinc-900 shadow-sm text-emerald-600 dark:text-emerald-400' : 'text-slate-500'"
                    @click="currency = ccy; currencyTouched = true"
                  >
                    {{ ccy }}
                  </button>
                </div>
              </div>
              <input
                v-model="amount"
                type="number"
                inputmode="decimal"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                autofocus
                class="w-full rounded-2xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-4 py-3 text-2xl font-bold text-center tracking-tight focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
              <p v-if="conversionPreview" class="text-[11px] text-center text-emerald-600 dark:text-emerald-400 mt-1.5 font-medium tabular-nums">
                {{ conversionPreview }}
              </p>
              <div class="flex gap-2 mt-2">
                <button
                  v-for="preset in quickAmounts"
                  :key="preset"
                  type="button"
                  class="flex-1 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition"
                  @click="amount = String((Number(amount) || 0) + preset)"
                >
                  +{{ preset }} {{ currencySymbol }}
                </button>
              </div>
            </div>

            <!-- Category Chips -->
            <div>
              <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1.5">Категорія</label>
              <div class="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                <button
                  v-for="cat in expenseCategories"
                  :key="cat.id"
                  type="button"
                  class="px-3 py-1.5 rounded-xl text-xs font-medium border transition inline-flex items-center gap-1.5"
                  :class="
                    selectedCategoryId === cat.id
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300'
                  "
                  @click="selectedCategoryId = cat.id"
                >
                  <span
                    class="w-2 h-2 rounded-full shrink-0"
                    :style="{ backgroundColor: selectedCategoryId === cat.id ? '#ffffff' : cat.color }"
                  />
                  <span>{{ cat.name }}</span>
                </button>
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-xl text-xs font-medium border border-dashed border-slate-300 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition inline-flex items-center gap-1"
                  @click="openCreateCategory('expense', (cat) => { selectedCategoryId = cat.id })"
                >
                  <Plus class="w-3.5 h-3.5" />
                  <span>Своя</span>
                </button>
              </div>
            </div>

            <!-- Account + Note -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">Рахунок</label>
                <select v-model="selectedAccountId" class="input-base">
                  <option v-for="acc in store.accounts.value" :key="acc.id" :value="acc.id">
                    {{ acc.name }} ({{ acc.currency }})
                  </option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">Коментар</label>
                <input
                  v-model="description"
                  type="text"
                  placeholder="Напр. Кава, підписка..."
                  class="input-base"
                >
              </div>
            </div>

            <!-- Custom Plan Envelope Picker -->
            <TransactionsPlanEnvelopePicker
              v-model="selectedPlanId"
              :month="currentMonthKey"
              label="Прив'язати до пункту плану (конверт)"
            />

            <label class="flex items-start gap-2.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 cursor-pointer select-none">
              <input
                v-model="excludeFromDaily"
                type="checkbox"
                class="mt-0.5 rounded border-slate-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500"
              >
              <span class="text-xs text-slate-600 dark:text-zinc-300 leading-snug">
                Не враховувати в денному ліміті <span class="text-slate-400 dark:text-zinc-500">(разова/окрема покупка)</span>
              </span>
            </label>

            <p v-if="formError" class="text-xs text-rose-500 font-medium">{{ formError }}</p>

            <div class="pt-2">
              <button type="submit" class="btn-primary w-full py-3 text-base" :disabled="saving">
                {{ saving ? 'Зберігаю...' : 'Зберегти витрату' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
