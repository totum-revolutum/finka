<script setup lang="ts">
import { CreditCard, Percent, Trash2, X } from 'lucide-vue-next'
import type { AccountType, BankCode, CurrencyCode } from '~/types/finance'
import { computeCreditCardMinPayment } from '~/utils/debtObligations'
import { formatMoney } from '~/utils/format'

const { isOpen, editingAccount, closeAccountModal, notifyCreated } = useAccountModal()
const store = useFinanceStore()

const saving = ref(false)
const deleting = ref(false)
const err = ref<string | null>(null)
const hasCreditLimit = ref(false)

const BANK_PRESETS: Array<{ code: BankCode; label: string; color: string; defaultType: AccountType; defaultRate: number; defaultDay: number }> = [
  { code: 'monobank', label: 'Monobank', color: '#18181b', defaultType: 'card', defaultRate: 3.1, defaultDay: 1 },
  { code: 'privatbank', label: 'ПриватБанк', color: '#16a34a', defaultType: 'card', defaultRate: 3.5, defaultDay: 25 },
  { code: 'pumb', label: 'ПУМБ', color: '#dc2626', defaultType: 'card', defaultRate: 2.99, defaultDay: 1 },
  { code: 'sense', label: 'Sense Bank', color: '#2563eb', defaultType: 'card', defaultRate: 3.5, defaultDay: 1 },
  { code: 'cash', label: 'Готівка', color: '#10b981', defaultType: 'cash', defaultRate: 0, defaultDay: 1 },
  { code: 'other', label: 'Інший банк', color: '#6366f1', defaultType: 'card', defaultRate: 3.5, defaultDay: 1 },
]

const COLOR_SWATCHES = [
  '#18181b',
  '#10b981',
  '#16a34a',
  '#2563eb',
  '#7c3aed',
  '#dc2626',
  '#d97706',
]

const form = reactive({
  name: '',
  bank: 'monobank' as BankCode,
  type: 'card' as AccountType,
  currency: 'UAH' as CurrencyCode,
  balance: 0, // own funds (>= 0)
  credit_limit: 0,
  credit_used: 0,
  bank_displayed_balance: 0, // total shown in bank app = own balance + (credit_limit - credit_used)
  monthly_interest_rate: 3.1,
  interest_day: 1 as number | null,
  in_grace_period: false,
  grace_amount_needed: 0,
  grace_due_day: 25 as number | null,
  credit_transfer_fee_pct: 4,
  min_payment: null as number | null,
  color: '#18181b',
})

function syncFromBankDisplayed() {
  if (!hasCreditLimit.value) return
  const limit = Math.max(0, Number(form.credit_limit) || 0)
  const displayed = Math.max(0, Number(form.bank_displayed_balance) || 0)
  const diff = Number((displayed - limit).toFixed(2))
  if (diff >= 0) {
    form.balance = diff
    form.credit_used = 0
  }
  else {
    form.balance = 0
    form.credit_used = Math.abs(diff)
  }
}

function syncBankDisplayedFromParts() {
  const limit = Math.max(0, Number(form.credit_limit) || 0)
  const own = Math.max(0, Number(form.balance) || 0)
  const used = Math.max(0, Number(form.credit_used) || 0)
  form.bank_displayed_balance = Math.max(0, Number((own + (limit - used)).toFixed(2)))
}

const creditRemaining = computed(() => {
  if (!hasCreditLimit.value) return 0
  return Math.max(0, Number(((Number(form.credit_limit) || 0) - (Number(form.credit_used) || 0)).toFixed(2)))
})

const estimatedMonthlyInterest = computed(() => {
  if (!hasCreditLimit.value) return 0
  const used = Math.max(0, Number(form.credit_used) || 0)
  const rate = Math.max(0, Number(form.monthly_interest_rate) || 0)
  return Number(((used * rate) / 100).toFixed(2))
})

const estimatedAutoMinPayment = computed(() => {
  if (!hasCreditLimit.value) return 0
  return computeCreditCardMinPayment({
    debt: Math.max(0, Number(form.credit_used) || 0),
    monthlyInterest: estimatedMonthlyInterest.value,
    inGracePeriod: Boolean(form.in_grace_period),
    graceAmountNeeded: form.grace_amount_needed,
    minInterestBuffer: form.currency === 'UAH' ? 100 : 3,
  })
})

const estimatedEffectiveMinPayment = computed(() => {
  if (!hasCreditLimit.value) return 0
  return computeCreditCardMinPayment({
    debt: Math.max(0, Number(form.credit_used) || 0),
    monthlyInterest: estimatedMonthlyInterest.value,
    manualMinPayment: form.min_payment,
    inGracePeriod: Boolean(form.in_grace_period),
    graceAmountNeeded: form.grace_amount_needed,
    minInterestBuffer: form.currency === 'UAH' ? 100 : 3,
  })
})

watch(hasCreditLimit, (enabled) => {
  if (enabled) {
    syncBankDisplayedFromParts()
  }
})

watch(isOpen, (open) => {
  if (!open) return
  err.value = null
  const acc = editingAccount.value
  if (acc) {
    form.name = acc.name
    form.bank = acc.bank
    form.type = acc.type
    form.currency = acc.currency
    form.balance = acc.balance
    form.credit_limit = acc.credit_limit || 0
    form.credit_used = acc.credit_used || 0
    form.monthly_interest_rate = acc.monthly_interest_rate || 3.1
    form.interest_day = acc.interest_day ?? 1
    form.in_grace_period = Boolean(acc.in_grace_period)
    form.grace_amount_needed = acc.grace_amount_needed || 0
    form.grace_due_day = acc.grace_due_day ?? acc.interest_day ?? 25
    form.credit_transfer_fee_pct = acc.credit_transfer_fee_pct ?? 4
    form.min_payment = acc.min_payment != null && Number(acc.min_payment) > 0 ? Number(acc.min_payment) : null
    form.color = acc.color || '#10b981'
    hasCreditLimit.value = (acc.credit_limit || 0) > 0 || (acc.credit_used || 0) > 0
    syncBankDisplayedFromParts()
  }
  else {
    form.name = ''
    form.bank = 'monobank'
    form.type = 'card'
    form.currency = 'UAH'
    form.balance = 0
    form.credit_limit = 0
    form.credit_used = 0
    form.bank_displayed_balance = 0
    form.monthly_interest_rate = 3.1
    form.interest_day = 1
    form.in_grace_period = false
    form.grace_amount_needed = 0
    form.grace_due_day = 25
    form.credit_transfer_fee_pct = 4
    form.min_payment = null
    form.color = '#18181b'
    hasCreditLimit.value = false
  }
})

function pickBank(preset: (typeof BANK_PRESETS)[number]) {
  form.bank = preset.code
  form.type = preset.defaultType
  form.color = preset.color
  if (preset.defaultRate > 0) {
    form.monthly_interest_rate = preset.defaultRate
    form.interest_day = preset.defaultDay
  }
  if (preset.code === 'cash') {
    hasCreditLimit.value = false
  }
  if (!editingAccount.value && !form.name.trim()) {
    form.name = preset.code === 'cash' ? 'Готівка' : `${preset.label} `
  }
}

async function handleSubmit() {
  if (!form.name.trim()) {
    err.value = 'Введіть назву картки або рахунку (наприклад: Monobank Біла)'
    return
  }

  saving.value = true
  err.value = null
  try {
    const saved = await store.saveAccount({
      id: editingAccount.value?.id,
      name: form.name.trim(),
      bank: form.bank,
      type: form.type,
      currency: form.currency,
      balance: Number(form.balance) || 0,
      credit_limit: hasCreditLimit.value ? Math.max(0, Number(form.credit_limit) || 0) : 0,
      credit_used: hasCreditLimit.value ? Math.max(0, Number(form.credit_used) || 0) : 0,
      monthly_interest_rate: hasCreditLimit.value ? Math.max(0, Number(form.monthly_interest_rate) || 0) : 0,
      interest_day: hasCreditLimit.value ? (form.interest_day || 1) : null,
      in_grace_period: hasCreditLimit.value ? Boolean(form.in_grace_period) : false,
      grace_amount_needed: hasCreditLimit.value && form.in_grace_period ? Math.max(0, Number(form.grace_amount_needed) || 0) : 0,
      grace_due_day: hasCreditLimit.value && form.in_grace_period ? (form.grace_due_day || 25) : null,
      credit_transfer_fee_pct: hasCreditLimit.value ? Math.max(0, Number(form.credit_transfer_fee_pct) || 0) : 0,
      min_payment: hasCreditLimit.value && form.min_payment && Number(form.min_payment) > 0
        ? Number(form.min_payment)
        : null,
      color: form.color,
    })
    if (!editingAccount.value) {
      notifyCreated(saved)
    }
    closeAccountModal()
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося зберегти рахунок'
  }
  finally {
    saving.value = false
  }
}

async function handleArchive() {
  if (!editingAccount.value) return
  deleting.value = true
  err.value = null
  try {
    await store.archiveAccount(editingAccount.value.id)
    closeAccountModal()
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося видалити рахунок'
  }
  finally {
    deleting.value = false
  }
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
        v-if="isOpen"
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
        @click.self="closeAccountModal"
      >
        <div class="w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 pb-safe max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <div
                class="w-9 h-9 rounded-xl text-white flex items-center justify-center shadow-sm"
                :style="{ backgroundColor: form.color }"
              >
                <CreditCard class="w-5 h-5" />
              </div>
              <div>
                <h2 class="font-bold text-base">
                  {{ editingAccount ? 'Редагувати картку / рахунок' : 'Нова картка або рахунок' }}
                </h2>
                <p class="text-xs text-slate-500 dark:text-zinc-400">
                  Лише назва і баланс — без номерів карток
                </p>
              </div>
            </div>
            <button
              type="button"
              class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              @click="closeAccountModal"
            >
              <X class="w-5 h-5" />
            </button>
          </div>

          <form class="space-y-4" @submit.prevent="handleSubmit">
            <!-- Quick Bank Picker -->
            <div>
              <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1.5">Банк / Джерело</label>
              <div class="grid grid-cols-3 gap-1.5">
                <button
                  v-for="preset in BANK_PRESETS"
                  :key="preset.code"
                  type="button"
                  class="px-2.5 py-2 rounded-xl text-xs font-medium border transition text-center"
                  :class="
                    form.bank === preset.code
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:border-emerald-400'
                  "
                  @click="pickBank(preset)"
                >
                  {{ preset.label }}
                </button>
              </div>
            </div>

            <!-- Card / Account Name -->
            <div>
              <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">Назва картки або гаманця</label>
              <input
                v-model="form.name"
                type="text"
                required
                placeholder="Напр. Monobank Біла, Приват Зарплатна, Готівка USD"
                class="input-base"
              >
            </div>

            <!-- Type + Currency -->
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">Тип</label>
                <select v-model="form.type" class="input-base">
                  <option value="card">Банківська картка</option>
                  <option value="cash">Готівка</option>
                  <option value="savings">Банка / Ощадний</option>
                  <option value="brokerage">Брокерський</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">Валюта</label>
                <select v-model="form.currency" class="input-base">
                  <option value="UAH">UAH (₴)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="PLN">PLN (zł)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="USDT">USDT</option>
                </select>
              </div>
            </div>

            <!-- Starting Balance + Color -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div v-if="!hasCreditLimit">
                <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">
                  Власні кошти на картці ({{ form.currency }})
                </label>
                <input
                  v-model.number="form.balance"
                  type="number"
                  step="0.01"
                  class="input-base"
                >
              </div>
              <div v-else>
                <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1">
                  Доступно на картці (як у банку, {{ form.currency }})
                </label>
                <input
                  v-model.number="form.bank_displayed_balance"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Напр. 37500"
                  class="input-base"
                  @input="syncFromBankDisplayed"
                >
              </div>

              <div>
                <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1.5">Колір мітки</label>
                <div class="flex items-center gap-2 py-1">
                  <button
                    v-for="swatch in COLOR_SWATCHES"
                    :key="swatch"
                    type="button"
                    class="w-7 h-7 rounded-full border-2 transition"
                    :style="{ backgroundColor: swatch }"
                    :class="form.color === swatch ? 'border-emerald-400 scale-110 ring-2 ring-emerald-500/30' : 'border-transparent'"
                    @click="form.color = swatch"
                  />
                </div>
              </div>
            </div>

            <!-- Credit Limit & Monthly Interest -->
            <div v-if="form.type === 'card'" class="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-3.5 space-y-3">
              <label class="flex items-center justify-between gap-2 cursor-pointer">
                <span class="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-zinc-200">
                  <Percent class="w-4 h-4 text-amber-500" />
                  Картка має кредитний ліміт
                </span>
                <input v-model="hasCreditLimit" type="checkbox" class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500">
              </label>

              <template v-if="hasCreditLimit">
                <div class="grid grid-cols-2 gap-2.5">
                  <div>
                    <label class="block text-[11px] text-slate-500 mb-1">Кредитний ліміт ({{ form.currency }})</label>
                    <input
                      v-model.number="form.credit_limit"
                      type="number"
                      min="0"
                      step="100"
                      placeholder="50000"
                      class="input-base py-2 text-xs"
                      @input="syncFromBankDisplayed"
                    >
                  </div>
                  <div>
                    <label class="block text-[11px] text-slate-500 mb-1">Використано ліміту (борг)</label>
                    <input
                      v-model.number="form.credit_used"
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="12500"
                      class="input-base py-2 text-xs"
                      @input="if (form.credit_used > 0) form.balance = 0; syncBankDisplayedFromParts()"
                    >
                  </div>
                </div>

                <!-- Auto-calculated breakdown: Own funds vs Remaining Credit Limit -->
                <div class="grid grid-cols-3 gap-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-2.5 text-[11px] tabular-nums">
                  <div>
                    <div class="text-slate-400">Власні кошти</div>
                    <div class="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {{ formatMoney(form.balance, form.currency, { decimals: 0 }) }}
                    </div>
                  </div>
                  <div>
                    <div class="text-slate-400">Залишок ліміту</div>
                    <div class="font-bold text-slate-800 dark:text-zinc-100 mt-0.5">
                      {{ formatMoney(creditRemaining, form.currency, { decimals: 0 }) }}
                    </div>
                  </div>
                  <div>
                    <div class="text-slate-400">Борг по ліміту</div>
                    <div class="font-bold mt-0.5" :class="form.credit_used > 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'">
                      {{ form.credit_used > 0 ? `−${formatMoney(form.credit_used, form.currency, { decimals: 0 })}` : formatMoney(0, form.currency, { decimals: 0 }) }}
                    </div>
                  </div>
                </div>

                <div class="grid grid-cols-3 gap-2">
                  <div>
                    <label class="block text-[11px] text-slate-500 mb-1">Ставка (%/міс)</label>
                    <input v-model.number="form.monthly_interest_rate" type="number" min="0" max="100" step="0.01" placeholder="3.1" class="input-base py-2 text-xs">
                  </div>
                  <div>
                    <label class="block text-[11px] text-slate-500 mb-1">День % (1–31)</label>
                    <input v-model.number="form.interest_day" type="number" min="1" max="31" placeholder="1" class="input-base py-2 text-xs">
                  </div>
                  <div>
                    <label class="block text-[11px] text-slate-500 mb-1">Комісія перек. %</label>
                    <input v-model.number="form.credit_transfer_fee_pct" type="number" min="0" max="30" step="0.1" placeholder="4" class="input-base py-2 text-xs">
                  </div>
                </div>

                <!-- Optional Manual Minimum Payment Override -->
                <div>
                  <label class="block text-[11px] text-slate-500 mb-1">
                    Обов'язковий платіж з виписки банку ({{ form.currency === 'UAH' ? 'грн/міс' : `${form.currency}/міс` }})
                  </label>
                  <input
                    v-model.number="form.min_payment"
                    type="number"
                    min="0"
                    step="1"
                    :placeholder="estimatedAutoMinPayment > 0 ? `Авто: ~${Math.round(estimatedAutoMinPayment)} (4% від боргу)` : 'Авто: 4% від боргу'"
                    class="input-base py-2 text-xs"
                  >
                  <p class="text-[10px] text-slate-400 mt-1">
                    Необов'язково: впиши точну цифру з Monobank чи ОТП або залиш порожнім для авторозрахунку (4% від боргу).
                  </p>
                </div>

                <!-- Grace Period Toggle -->
                <div class="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 p-3 space-y-2.5">
                  <label class="flex items-center justify-between gap-2 cursor-pointer text-xs font-medium">
                    <span>Картка зараз у пільговому періоді (0%)</span>
                    <input v-model="form.in_grace_period" type="checkbox" class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500">
                  </label>

                  <div v-if="form.in_grace_period" class="grid grid-cols-2 gap-2">
                    <div>
                      <label class="block text-[11px] text-slate-500 mb-1">Сума для грейсу ({{ form.currency }})</label>
                      <input v-model.number="form.grace_amount_needed" type="number" min="0" step="10" :placeholder="String(form.credit_used || 0)" class="input-base py-1.5 text-xs">
                    </div>
                    <div>
                      <label class="block text-[11px] text-slate-500 mb-1">До якого числа</label>
                      <input v-model.number="form.grace_due_day" type="number" min="1" max="31" placeholder="25" class="input-base py-1.5 text-xs">
                    </div>
                  </div>
                  <p v-else-if="form.credit_used > 0" class="text-[11px] text-rose-500 leading-snug">
                    Поза пільговим періодом: кожна нова покупка з цієї картки одразу збільшує борг під {{ form.monthly_interest_rate }}%/міс.
                  </p>
                </div>

                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="p in [{ l: 'Mono 3.1%', r: 3.1, d: 1 }, { l: 'Приват 3.5%', r: 3.5, d: 25 }, { l: 'ПУМБ 2.99%', r: 2.99, d: 1 }]"
                    :key="p.l"
                    type="button"
                    class="px-2 py-1 rounded-lg text-[11px] bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 hover:border-amber-400 transition"
                    @click="form.monthly_interest_rate = p.r; form.interest_day = p.d"
                  >
                    {{ p.l }}
                  </button>
                </div>

                <div
                  v-if="estimatedEffectiveMinPayment > 0 || estimatedMonthlyInterest > 0"
                  class="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200 space-y-0.5 tabular-nums"
                >
                  <div>
                    Мін. платіж:
                    <strong>~{{ formatMoney(estimatedEffectiveMinPayment, form.currency, { decimals: 0 }) }}/міс</strong>
                    <span class="opacity-85">
                      (з них ~{{ formatMoney(estimatedMonthlyInterest, form.currency, { decimals: 0 }) }} відсотки)
                    </span>
                  </div>
                  <div v-if="estimatedMonthlyInterest > 0" class="text-[11px] opacity-80">
                    Переплата по відсотках за рік: ~{{ formatMoney(estimatedMonthlyInterest * 12, form.currency, { decimals: 0 }) }}
                  </div>
                </div>
              </template>
            </div>

            <p v-if="err" class="text-xs text-rose-500 font-medium">{{ err }}</p>

            <div class="flex items-center gap-2 pt-1">
              <button
                v-if="editingAccount && store.accounts.value.length > 1"
                type="button"
                class="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition"
                :disabled="deleting"
                @click="handleArchive"
              >
                <Trash2 class="w-4 h-4" />
                <span>Приховати</span>
              </button>

              <button type="submit" class="btn-primary flex-1 py-2.5" :disabled="saving">
                {{ saving ? 'Зберігаю...' : editingAccount ? 'Зберегти зміни' : 'Додати картку' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
