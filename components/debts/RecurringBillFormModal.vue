<script setup lang="ts">
import { ReceiptText, X } from 'lucide-vue-next'
import type { CurrencyCode, RecurringBill } from '~/types/finance'

const props = defineProps<{
  open: boolean
  bill?: RecurringBill | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const store = useFinanceStore()
const saving = ref(false)
const err = ref<string | null>(null)

const QUICK_BILLS = ['Оренда квартири', 'Комунальні послуги', 'Інтернет', 'Мобільний зв\'язок', 'Садок / Навчання', 'Спортзал']

const form = reactive({
  id: undefined as string | undefined,
  name: '',
  amount: 1000,
  currency: 'UAH' as CurrencyCode,
  due_day: 5,
  account_id: '' as string,
  category_id: '' as string,
  is_essential: true,
})

watch(
  () => [props.open, props.bill],
  () => {
    err.value = null
    if (props.bill) {
      form.id = props.bill.id
      form.name = props.bill.name
      form.amount = props.bill.amount
      form.currency = props.bill.currency
      form.due_day = props.bill.due_day
      form.account_id = props.bill.account_id || ''
      form.category_id = props.bill.category_id || ''
      form.is_essential = props.bill.is_essential
    }
    else {
      form.id = undefined
      form.name = ''
      form.amount = 1000
      form.currency = 'UAH'
      form.due_day = 5
      form.account_id = store.accounts.value[0]?.id || ''
      form.category_id = store.categories.value.find(c => c.name.toLowerCase().includes('комун'))?.id || ''
      form.is_essential = true
    }
  },
  { immediate: true },
)

async function handleSubmit() {
  if (!form.name.trim() || Number(form.amount) <= 0) {
    err.value = 'Введіть назву та суму обов\'язкової оплати'
    return
  }
  saving.value = true
  err.value = null
  try {
    await store.saveRecurringBill({
      id: form.id,
      name: form.name.trim(),
      amount: Number(form.amount),
      currency: form.currency,
      due_day: Number(form.due_day) || 1,
      account_id: form.account_id || null,
      category_id: form.category_id || null,
      is_essential: form.is_essential,
    })
    emit('close')
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося зберегти оплату'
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
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      @click.self="$emit('close')"
    >
      <div class="w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 pb-safe max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
              <ReceiptText class="w-5 h-5" />
            </div>
            <div>
              <h2 class="font-bold text-base">{{ bill ? 'Редагувати оплату' : 'Обов\'язкова щомісячна оплата' }}</h2>
              <p class="text-xs text-slate-500 dark:text-zinc-400">Автоматично переноситься щомісяця в 🔴 Критичні плану</p>
            </div>
          </div>
          <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="$emit('close')">
            <X class="w-5 h-5" />
          </button>
        </div>

        <form class="space-y-3.5" @submit.prevent="handleSubmit">
          <div>
            <label class="block text-xs text-slate-500 mb-1">Назва платежу</label>
            <input v-model="form.name" type="text" required placeholder="Оренда, Комуналка, Інтернет..." class="input-base">
            <div class="flex flex-wrap gap-1 mt-2">
              <button
                v-for="preset in QUICK_BILLS"
                :key="preset"
                type="button"
                class="px-2 py-1 rounded-lg text-[11px] bg-slate-100 dark:bg-zinc-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 transition"
                @click="form.name = preset"
              >
                {{ preset }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2.5">
            <div>
              <label class="block text-xs text-slate-500 mb-1">Сума / міс</label>
              <input v-model.number="form.amount" type="number" min="1" step="0.01" required class="input-base">
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Валюта</label>
              <select v-model="form.currency" class="input-base">
                <option value="UAH">UAH</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">День (1–31)</label>
              <input v-model.number="form.due_day" type="number" min="1" max="31" required class="input-base">
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs text-slate-500 mb-1">Картка оплати</label>
              <select v-model="form.account_id" class="input-base">
                <option value="">Будь-яка</option>
                <option v-for="acc in store.accounts.value" :key="acc.id" :value="acc.id">
                  {{ acc.name }}
                </option>
              </select>
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Категорія</label>
              <select v-model="form.category_id" class="input-base">
                <option value="">Без категорії</option>
                <option v-for="cat in store.categories.value.filter(c => c.type === 'expense')" :key="cat.id" :value="cat.id">
                  {{ cat.name }}
                </option>
              </select>
            </div>
          </div>

          <p v-if="err" class="text-xs text-rose-500">{{ err }}</p>

          <button type="submit" class="btn-primary w-full py-2.5" :disabled="saving">
            {{ saving ? 'Зберігаю...' : 'Зберегти оплату' }}
          </button>
        </form>
      </div>
    </div>
  </Teleport>
</template>
