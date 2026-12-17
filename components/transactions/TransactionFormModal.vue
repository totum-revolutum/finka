<script setup lang="ts">
import { ArrowLeftRight, X } from 'lucide-vue-next'
import type { CurrencyCode, Transaction, TransactionType } from '~/types/finance'
import { formatMoney, toIsoDateOnly } from '~/utils/format'

const props = defineProps<{
  open: boolean
  transaction?: Transaction | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const store = useFinanceStore()
const { getRateToUah, toUah, convert } = useRates()
const { openCreateCategory } = useCategoryModal()
const saving = ref(false)
const err = ref<string | null>(null)
const currencyManuallyPicked = ref(false)

const isEditing = computed(() => Boolean(props.transaction))

const form = reactive({
  type: 'expense' as TransactionType,
  amount: '',
  amount_to: '',
  currency: 'UAH' as CurrencyCode,
  account_id: '' as string,
  to_account_id: '' as string,
  category_id: '' as string,
  planned_expense_id: '' as string,
  exclude_from_daily: false,
  merchant: '',
  description: '',
  date: toIsoDateOnly(new Date()),
})

const filteredCategories = computed(() =>
  store.categories.value.filter(c => c.type === form.type),
)

const selectedMonthKey = computed(() =>
  String(form.date || toIsoDateOnly(new Date())).slice(0, 7),
)

const fromAccount = computed(() =>
  store.accounts.value.find(a => a.id === form.account_id) || null,
)

const toAccount = computed(() =>
  store.accounts.value.find(a => a.id === form.to_account_id) || null,
)

const destinationAccounts = computed(() =>
  store.accounts.value.filter(a => a.id !== form.account_id),
)

const isCrossCurrencyTransfer = computed(() =>
  form.type === 'transfer'
  && Boolean(fromAccount.value && toAccount.value && fromAccount.value.currency !== toAccount.value.currency),
)

const currencyConversionHint = computed<string | null>(() => {
  if (form.type === 'transfer') return null
  const num = Number(String(form.amount).replace(',', '.')) || 0
  if (num <= 0) return null
  const acc = fromAccount.value
  const uahVal = toUah(num, form.currency)
  if (acc && acc.currency !== form.currency) {
    const inAcc = convert(num, form.currency, acc.currency)
    const verb = form.type === 'income' ? 'зарахується на' : 'спишеться з'
    return `≈ ${formatMoney(inAcc, acc.currency, { decimals: 0 })} ${verb} «${acc.name}» (еквівалент ≈ ${formatMoney(uahVal, 'UAH', { decimals: 0 })})`
  }
  if (form.currency !== 'UAH') {
    return `Еквівалент у статистиці: ≈ ${formatMoney(uahVal, 'UAH', { decimals: 0 })} (курс ${getRateToUah(form.currency)} ₴)`
  }
  return null
})

const transferPreviewHint = computed<{ tone: 'emerald' | 'amber'; text: string } | null>(() => {
  if (form.type !== 'transfer' || !fromAccount.value || !toAccount.value) return null
  const num = Number(String(form.amount).replace(',', '.')) || 0
  if (num <= 0) return null

  const fromOwn = Math.max(0, Number(fromAccount.value.balance) || 0)
  const fromHasLimit = (Number(fromAccount.value.credit_limit) || 0) > 0 || (Number(fromAccount.value.credit_used) || 0) > 0
  if (fromHasLimit && num > fromOwn) {
    const feePct = Number(fromAccount.value.credit_transfer_fee_pct || 4)
    return {
      tone: 'amber',
      text: `Переказ зачепить кредитний ліміт «${fromAccount.value.name}» (банки зазвичай беруть ~${feePct}% комісії).`,
    }
  }

  const toDebt = Math.max(0, Number(toAccount.value.credit_used) || 0)
  if (toDebt > 0) {
    const creditInToCurrency = isCrossCurrencyTransfer.value
      ? (Number(String(form.amount_to).replace(',', '.')) || 0)
      : num
    const reduced = Math.min(toDebt, creditInToCurrency)
    return {
      tone: 'emerald',
      text: `Погасить борг на «${toAccount.value.name}» на ${formatMoney(reduced, toAccount.value.currency, { decimals: 0 })} (залишиться ${formatMoney(Math.max(0, toDebt - reduced), toAccount.value.currency, { decimals: 0 })}).`,
    }
  }
  return null
})

watch(() => [props.open, props.transaction], () => {
  if (!props.open) return
  err.value = null
  if (props.transaction) {
    currencyManuallyPicked.value = true
    form.type = props.transaction.type
    form.amount = String(props.transaction.amount)
    form.amount_to = ''
    form.currency = props.transaction.currency
    form.account_id = props.transaction.account_id || store.accounts.value[0]?.id || ''
    form.to_account_id = ''
    form.category_id = props.transaction.category_id || ''
    form.planned_expense_id = props.transaction.planned_expense_id || ''
    form.exclude_from_daily = Boolean(props.transaction.exclude_from_daily)
    form.merchant = props.transaction.merchant || ''
    form.description = props.transaction.description || ''
    form.date = String(props.transaction.occurred_at || '').slice(0, 10) || toIsoDateOnly(new Date())
  }
  else {
    currencyManuallyPicked.value = false
    form.type = 'expense'
    form.amount = ''
    form.amount_to = ''
    form.merchant = ''
    form.description = ''
    form.date = toIsoDateOnly(new Date())
    form.account_id = store.accounts.value[0]?.id || ''
    form.to_account_id = store.accounts.value[1]?.id || ''
    form.currency = store.accounts.value[0]?.currency || 'UAH'
    form.category_id = filteredCategories.value[0]?.id || ''
    form.planned_expense_id = ''
    form.exclude_from_daily = false
  }
})

watch(() => form.type, () => {
  if (form.type === 'transfer' && !isEditing.value) {
    if (!form.to_account_id || form.to_account_id === form.account_id) {
      form.to_account_id = destinationAccounts.value[0]?.id || ''
    }
    if (fromAccount.value) {
      form.currency = fromAccount.value.currency
    }
    return
  }
  if (!filteredCategories.value.some(c => c.id === form.category_id)) {
    form.category_id = filteredCategories.value[0]?.id || ''
    form.planned_expense_id = ''
    form.exclude_from_daily = false
  }
})

watch(() => form.account_id, () => {
  // Never overwrite a currency the user explicitly chose for expense/income!
  if (form.type === 'transfer' && !isEditing.value) {
    if (fromAccount.value) form.currency = fromAccount.value.currency
    if (form.to_account_id === form.account_id) {
      form.to_account_id = destinationAccounts.value[0]?.id || ''
    }
  }
  else if (!currencyManuallyPicked.value && fromAccount.value) {
    form.currency = fromAccount.value.currency
  }
})

watch(
  () => [form.amount, form.account_id, form.to_account_id, form.type],
  () => {
    if (!isCrossCurrencyTransfer.value || !fromAccount.value || !toAccount.value) return
    const num = Number(String(form.amount).replace(',', '.')) || 0
    if (num <= 0) {
      form.amount_to = ''
      return
    }
    const converted = (num * getRateToUah(fromAccount.value.currency)) / (getRateToUah(toAccount.value.currency) || 1)
    form.amount_to = converted.toFixed(2)
  },
)

function swapTransferAccounts() {
  if (!form.account_id || !form.to_account_id) return
  const prevFrom = form.account_id
  form.account_id = form.to_account_id
  form.to_account_id = prevFrom
}

async function submit() {
  const num = Number(String(form.amount).replace(',', '.'))
  if (!num || num <= 0) {
    err.value = 'Введіть суму більше 0'
    return
  }
  saving.value = true
  err.value = null
  try {
    if (isEditing.value && props.transaction) {
      await store.updateTransaction(props.transaction.id, {
        account_id: form.account_id || null,
        category_id: form.category_id || null,
        type: form.type,
        amount: num,
        currency: form.currency,
        merchant: form.merchant.trim() || null,
        description: form.description.trim() || form.merchant.trim() || 'Операція',
        occurred_at: new Date(`${form.date}T12:00:00`).toISOString(),
        planned_expense_id: form.type === 'expense' ? (form.planned_expense_id || null) : null,
        exclude_from_daily: form.type === 'expense' ? form.exclude_from_daily : false,
      })
    }
    else if (form.type === 'transfer') {
      if (!form.account_id || !form.to_account_id || form.account_id === form.to_account_id) {
        err.value = 'Оберіть різні рахунки «Звідки» і «Куди»'
        saving.value = false
        return
      }
      const amtTo = isCrossCurrencyTransfer.value
        ? Number(String(form.amount_to).replace(',', '.')) || undefined
        : num
      await store.addTransfer({
        from_account_id: form.account_id,
        to_account_id: form.to_account_id,
        amount_from: num,
        amount_to: amtTo,
        occurred_at: new Date(`${form.date}T12:00:00`).toISOString(),
        description: form.description.trim() || undefined,
      })
    }
    else {
      await store.addTransaction({
        account_id: form.account_id || null,
        category_id: form.category_id || null,
        type: form.type,
        amount: num,
        currency: form.currency,
        merchant: form.merchant.trim() || undefined,
        description: form.description.trim() || form.merchant.trim() || 'Ручна операція',
        occurred_at: new Date(`${form.date}T12:00:00`).toISOString(),
        planned_expense_id: form.type === 'expense' ? (form.planned_expense_id || null) : null,
        exclude_from_daily: form.type === 'expense' ? form.exclude_from_daily : false,
        source: 'manual',
      })
    }
    emit('close')
  }
  catch (e: any) {
    err.value = e?.message || 'Помилка збереження'
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm py-4"
      @click.self="$emit('close')"
    >
      <div class="w-full max-w-md mx-4 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-800 p-6 max-h-[90dvh] overflow-y-auto shadow-2xl space-y-4">
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-bold text-base truncate">
            {{ isEditing ? 'Редагувати транзакцію' : form.type === 'transfer' ? 'Переказ між рахунками' : 'Нова транзакція' }}
          </h2>
          <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0" @click="$emit('close')">
            <X class="w-5 h-5" />
          </button>
        </div>

        <form class="space-y-4" @submit.prevent="submit">
          <div class="grid grid-cols-3 p-1 rounded-xl bg-slate-100 dark:bg-zinc-800 text-xs font-medium">
            <button
              v-for="t in ([
                { id: 'expense', label: 'Витрата' },
                { id: 'income', label: 'Дохід' },
                { id: 'transfer', label: 'Переказ' },
              ] as const)"
              :key="t.id"
              type="button"
              class="py-2 rounded-lg transition"
              :class="form.type === t.id ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
              @click="form.type = t.id"
            >
              {{ t.label }}
            </button>
          </div>

          <!-- TRANSFER MODE (creation) -->
          <template v-if="form.type === 'transfer' && !isEditing">
            <div class="space-y-2.5">
              <div>
                <label class="block text-xs text-slate-500 mb-1">Звідки списати</label>
                <select v-model="form.account_id" class="input-base">
                  <option v-for="acc in store.accounts.value" :key="acc.id" :value="acc.id">
                    {{ acc.name }} ({{ formatMoney(acc.balance, acc.currency, { decimals: 0 }) }}{{ acc.credit_used > 0 ? ` · борг −${formatMoney(acc.credit_used, acc.currency, { decimals: 0 })}` : '' }})
                  </option>
                </select>
              </div>

              <div class="flex justify-center -my-1">
                <button
                  type="button"
                  class="p-1.5 rounded-full border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-slate-500 hover:text-emerald-600 transition"
                  title="Поміняти місцями"
                  @click="swapTransferAccounts"
                >
                  <ArrowLeftRight class="w-3.5 h-3.5 rotate-90" />
                </button>
              </div>

              <div>
                <label class="block text-xs text-slate-500 mb-1">Куди зарахувати</label>
                <select v-model="form.to_account_id" class="input-base" :disabled="destinationAccounts.length === 0">
                  <option v-if="destinationAccounts.length === 0" value="">Додайте ще один рахунок</option>
                  <option v-for="acc in destinationAccounts" :key="acc.id" :value="acc.id">
                    {{ acc.name }} ({{ formatMoney(acc.balance, acc.currency, { decimals: 0 }) }}{{ acc.credit_used > 0 ? ` · борг −${formatMoney(acc.credit_used, acc.currency, { decimals: 0 })}` : '' }})
                  </option>
                </select>
              </div>
            </div>

            <div class="grid gap-3" :class="isCrossCurrencyTransfer ? 'grid-cols-2' : 'grid-cols-1'">
              <div>
                <label class="block text-xs text-slate-500 mb-1">Сума списання ({{ fromAccount?.currency || form.currency }})</label>
                <input v-model="form.amount" type="number" step="0.01" min="0.01" required placeholder="0.00" class="input-base">
              </div>
              <div v-if="isCrossCurrencyTransfer">
                <label class="block text-xs text-slate-500 mb-1">Зарахується ({{ toAccount?.currency }})</label>
                <input v-model="form.amount_to" type="number" step="0.01" min="0.01" required placeholder="0.00" class="input-base">
              </div>
            </div>

            <div
              v-if="transferPreviewHint"
              class="rounded-xl px-3 py-2 text-xs leading-snug"
              :class="
                transferPreviewHint.tone === 'amber'
                  ? 'bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
              "
            >
              {{ transferPreviewHint.text }}
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs text-slate-500 mb-1">Дата</label>
                <input v-model="form.date" type="date" required class="input-base">
              </div>
              <div>
                <label class="block text-xs text-slate-500 mb-1">Коментар</label>
                <input v-model="form.description" type="text" placeholder="Поповнення кредитки..." class="input-base">
              </div>
            </div>
          </template>

          <!-- EXPENSE / INCOME / EDIT MODE -->
          <template v-else>
            <div class="grid grid-cols-3 gap-3">
              <div class="col-span-2">
                <label class="block text-xs text-slate-500 mb-1">Сума</label>
                <input v-model="form.amount" type="number" step="0.01" min="0.01" required placeholder="0.00" class="input-base">
              </div>
              <div>
                <label class="block text-xs text-slate-500 mb-1">Валюта</label>
                <select
                  v-model="form.currency"
                  class="input-base"
                  @change="currencyManuallyPicked = true"
                >
                  <option value="UAH">UAH (₴)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                </select>
              </div>
            </div>

            <div
              v-if="currencyConversionHint"
              class="rounded-xl px-3 py-2 text-xs bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 tabular-nums"
            >
              {{ currencyConversionHint }}
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs text-slate-500 mb-1">Рахунок</label>
                <select v-model="form.account_id" class="input-base">
                  <option v-for="acc in store.accounts.value" :key="acc.id" :value="acc.id">
                    {{ acc.name }} ({{ acc.currency }})
                  </option>
                </select>
              </div>
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block text-xs text-slate-500">Категорія</label>
                  <button
                    type="button"
                    class="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                    @click="openCreateCategory(form.type, (cat) => { form.type = cat.type; form.category_id = cat.id })"
                  >
                    + Нова
                  </button>
                </div>
                <select v-model="form.category_id" class="input-base">
                  <option v-for="cat in filteredCategories" :key="cat.id" :value="cat.id">
                    {{ cat.name }}
                  </option>
                </select>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs text-slate-500 mb-1">Мерчант</label>
                <input v-model="form.merchant" type="text" placeholder="Сільпо, Bolt..." class="input-base">
              </div>
              <div>
                <label class="block text-xs text-slate-500 mb-1">Дата</label>
                <input v-model="form.date" type="date" required class="input-base">
              </div>
            </div>

            <TransactionsPlanEnvelopePicker
              v-if="form.type === 'expense'"
              v-model="form.planned_expense_id"
              :month="selectedMonthKey"
              label="Прив'язати до пункту плану (конверт)"
            />

            <label
              v-if="form.type === 'expense'"
              class="flex items-start gap-2.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 cursor-pointer select-none"
            >
              <input
                v-model="form.exclude_from_daily"
                type="checkbox"
                class="mt-0.5 rounded border-slate-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500"
              >
              <span class="text-xs text-slate-600 dark:text-zinc-300 leading-snug">
                Не враховувати в денному ліміті <span class="text-slate-400 dark:text-zinc-500">(разова/окрема покупка)</span>
              </span>
            </label>

            <div>
              <label class="block text-xs text-slate-500 mb-1">Опис</label>
              <input v-model="form.description" type="text" placeholder="Коментар до операції" class="input-base">
            </div>
          </template>

          <p v-if="err" class="text-xs text-rose-500">{{ err }}</p>

          <div class="pt-2">
            <button type="submit" class="btn-primary w-full py-2.5" :disabled="saving">
              {{ saving ? 'Зберігаю...' : isEditing ? 'Зберегти зміни' : form.type === 'transfer' ? 'Виконати переказ' : 'Додати транзакцію' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
