<script setup lang="ts">
import { CalendarClock, X } from 'lucide-vue-next'
import type { CurrencyCode, Installment } from '~/types/finance'
import { formatMoney } from '~/utils/format'

const props = defineProps<{
  open: boolean
  installment?: Installment | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const store = useFinanceStore()
const saving = ref(false)
const err = ref<string | null>(null)

const form = reactive({
  id: undefined as string | undefined,
  name: '',
  account_id: '' as string,
  currency: 'UAH' as CurrencyCode,
  total_amount: 12000,
  total_months: 6,
  paid_months: 0,
  monthly_fee_pct: 0,
  monthly_payment: 2000,
  remaining_amount: 12000,
  payment_day: 15,
  notes: '',
})

const manualPaymentTouched = ref(false)

watch(
  () => [props.open, props.installment],
  () => {
    err.value = null
    manualPaymentTouched.value = Boolean(props.installment)
    if (props.installment) {
      form.id = props.installment.id
      form.name = props.installment.name
      form.account_id = props.installment.account_id || ''
      form.currency = props.installment.currency
      form.total_amount = props.installment.total_amount
      form.total_months = props.installment.total_months
      form.paid_months = props.installment.paid_months
      form.monthly_fee_pct = props.installment.monthly_fee_pct
      form.monthly_payment = props.installment.monthly_payment
      form.remaining_amount = props.installment.remaining_amount
      form.payment_day = props.installment.payment_day
      form.notes = props.installment.notes || ''
    }
    else {
      form.id = undefined
      form.name = ''
      form.account_id = store.accounts.value.find(a => a.type === 'card')?.id || store.accounts.value[0]?.id || ''
      form.currency = 'UAH'
      form.total_amount = 12000
      form.total_months = 6
      form.paid_months = 0
      form.monthly_fee_pct = 0
      form.monthly_payment = 2000
      form.remaining_amount = 12000
      form.payment_day = 15
      form.notes = ''
    }
  },
  { immediate: true },
)

// Auto-recalculate monthly payment & remaining amount when core terms change
watch(
  () => [form.total_amount, form.total_months, form.paid_months, form.monthly_fee_pct],
  () => {
    const total = Math.max(0, Number(form.total_amount) || 0)
    const months = Math.max(1, Number(form.total_months) || 1)
    const paid = Math.min(months, Math.max(0, Number(form.paid_months) || 0))
    const feePct = Math.max(0, Number(form.monthly_fee_pct) || 0)

    const basePart = total / months
    const monthlyFee = (total * feePct) / 100
    const calcMonthly = Number((basePart + monthlyFee).toFixed(2))

    if (!manualPaymentTouched.value) {
      form.monthly_payment = calcMonthly
    }
    const leftMonths = Math.max(0, months - paid)
    form.remaining_amount = Number((form.monthly_payment * leftMonths).toFixed(2))
  },
)

watch(() => form.monthly_payment, () => {
  const months = Math.max(1, Number(form.total_months) || 1)
  const paid = Math.min(months, Math.max(0, Number(form.paid_months) || 0))
  const leftMonths = Math.max(0, months - paid)
  form.remaining_amount = Number(((Number(form.monthly_payment) || 0) * leftMonths).toFixed(2))
})

const totalOverpayment = computed(() => {
  const totalPaid = (Number(form.monthly_payment) || 0) * Math.max(1, Number(form.total_months) || 1)
  return Math.max(0, Number((totalPaid - (Number(form.total_amount) || 0)).toFixed(0)))
})

async function handleSubmit() {
  if (!form.name.trim()) {
    err.value = 'Введіть назву покупки або розстрочки'
    return
  }
  saving.value = true
  err.value = null
  try {
    await store.saveInstallment({
      id: form.id,
      account_id: form.account_id || null,
      name: form.name.trim(),
      total_amount: Number(form.total_amount) || 1,
      remaining_amount: Number(form.remaining_amount) || 0,
      monthly_payment: Number(form.monthly_payment) || 1,
      monthly_fee_pct: Number(form.monthly_fee_pct) || 0,
      total_months: Number(form.total_months) || 1,
      paid_months: Number(form.paid_months) || 0,
      payment_day: Number(form.payment_day) || 1,
      currency: form.currency,
      notes: form.notes.trim() || null,
    })
    emit('close')
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося зберегти розстрочку'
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
            <div class="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <CalendarClock class="w-5 h-5" />
            </div>
            <div>
              <h2 class="font-bold text-base">{{ installment ? 'Редагувати розстрочку' : 'Нова розстрочка' }}</h2>
              <p class="text-xs text-slate-500 dark:text-zinc-400">Оплата / Покупка частинами, Миттєва розстрочка</p>
            </div>
          </div>
          <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="$emit('close')">
            <X class="w-5 h-5" />
          </button>
        </div>

        <form class="space-y-3.5" @submit.prevent="handleSubmit">
          <div>
            <label class="block text-xs text-slate-500 mb-1">Назва розстрочки</label>
            <input v-model="form.name" type="text" required placeholder="Напр. Телефон, Ноутбук, Стоматологія..." class="input-base">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs text-slate-500 mb-1">Картка</label>
              <select v-model="form.account_id" class="input-base">
                <option value="">Не вказано</option>
                <option v-for="acc in store.accounts.value" :key="acc.id" :value="acc.id">
                  {{ acc.name }}
                </option>
              </select>
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Валюта</label>
              <select v-model="form.currency" class="input-base">
                <option value="UAH">UAH (₴)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2.5">
            <div>
              <label class="block text-[11px] text-slate-500 mb-1">Повна сума</label>
              <input v-model.number="form.total_amount" type="number" min="1" step="0.01" required class="input-base py-2 text-xs" @input="manualPaymentTouched = false">
            </div>
            <div>
              <label class="block text-[11px] text-slate-500 mb-1">Всього міс.</label>
              <input v-model.number="form.total_months" type="number" min="1" max="120" required class="input-base py-2 text-xs" @input="manualPaymentTouched = false">
            </div>
            <div>
              <label class="block text-[11px] text-slate-500 mb-1">Сплачено міс.</label>
              <input v-model.number="form.paid_months" type="number" min="0" :max="form.total_months" class="input-base py-2 text-xs">
            </div>
          </div>

          <div>
            <label class="block text-[11px] text-slate-500 mb-1">Щомісячна комісія / відсоток (% на міс.)</label>
            <div class="flex items-center gap-2">
              <input v-model.number="form.monthly_fee_pct" type="number" min="0" max="50" step="0.01" class="input-base py-2 text-xs w-28" @input="manualPaymentTouched = false">
              <div class="flex flex-wrap gap-1">
                <button
                  v-for="p in [{ l: '0% Оплата част.', v: 0 }, { l: '1.9% Mono', v: 1.9 }, { l: '2.9% Приват', v: 2.9 }]"
                  :key="p.l"
                  type="button"
                  class="px-2 py-1.5 rounded-lg text-[11px] bg-slate-100 dark:bg-zinc-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 transition"
                  @click="form.monthly_fee_pct = p.v; manualPaymentTouched = false"
                >
                  {{ p.l }}
                </button>
              </div>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2.5">
            <div>
              <label class="block text-[11px] text-slate-500 mb-1">Платіж / міс</label>
              <input v-model.number="form.monthly_payment" type="number" min="1" step="0.01" required class="input-base py-2 text-xs" @input="manualPaymentTouched = true">
            </div>
            <div>
              <label class="block text-[11px] text-slate-500 mb-1">Залишилось</label>
              <input v-model.number="form.remaining_amount" type="number" min="0" step="0.01" required class="input-base py-2 text-xs">
            </div>
            <div>
              <label class="block text-[11px] text-slate-500 mb-1">День оплати</label>
              <input v-model.number="form.payment_day" type="number" min="1" max="31" class="input-base py-2 text-xs">
            </div>
          </div>

          <div class="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950/70 border border-slate-200/70 dark:border-zinc-800 text-xs flex items-center justify-between">
            <span class="text-slate-500">Залишилось {{ Math.max(0, form.total_months - form.paid_months) }} платежів:</span>
            <span class="font-semibold">
              {{ formatMoney(form.remaining_amount, form.currency, { decimals: 0 }) }}
              <span v-if="totalOverpayment > 0" class="text-amber-600 dark:text-amber-400">
                (переплата ~{{ formatMoney(totalOverpayment, form.currency, { decimals: 0 }) }})
              </span>
              <span v-else class="text-emerald-600 dark:text-emerald-400">(0% переплат)</span>
            </span>
          </div>

          <p v-if="err" class="text-xs text-rose-500">{{ err }}</p>

          <button type="submit" class="btn-primary w-full py-2.5" :disabled="saving">
            {{ saving ? 'Зберігаю...' : 'Зберегти розстрочку' }}
          </button>
        </form>
      </div>
    </div>
  </Teleport>
</template>
