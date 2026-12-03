<script setup lang="ts">
import { CalendarPlus, X } from 'lucide-vue-next'
import type { CurrencyCode, IncomeCertainty, PlannedIncome } from '~/types/finance'

const props = defineProps<{
  open: boolean
  month: string
  item?: PlannedIncome | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const store = useFinanceStore()
const saving = ref(false)
const err = ref<string | null>(null)

const PRESETS = ['Аванс', 'Зарплата', 'Фріланс', 'Бонус / Премія']

function defaultDateForMonth(month: string): string {
  const now = new Date()
  const nowMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  if (month === nowMonth) {
    const day = Math.min(28, Math.max(now.getDate() + 1, 15))
    return `${month}-${String(day).padStart(2, '0')}`
  }
  return `${month}-15`
}

const form = reactive({
  id: undefined as string | undefined,
  title: '',
  amount: 0,
  currency: 'UAH' as CurrencyCode,
  expected_date: '',
  certainty: 'guaranteed' as IncomeCertainty,
  is_received: false,
})

watch(
  () => [props.open, props.item, props.month],
  () => {
    err.value = null
    if (props.item) {
      form.id = props.item.id
      form.title = props.item.title
      form.amount = props.item.amount
      form.currency = props.item.currency
      form.expected_date = props.item.expected_date.slice(0, 10)
      form.certainty = props.item.certainty
      form.is_received = props.item.is_received
    }
    else {
      form.id = undefined
      form.title = ''
      form.amount = 0
      form.currency = 'UAH'
      form.expected_date = defaultDateForMonth(props.month)
      form.certainty = 'guaranteed'
      form.is_received = false
    }
  },
  { immediate: true },
)

async function handleSubmit() {
  if (!form.title.trim() || Number(form.amount) <= 0 || !form.expected_date) {
    err.value = 'Вкажи назву, дату надходження та суму більше 0'
    return
  }
  saving.value = true
  err.value = null
  try {
    await store.savePlannedIncome({
      id: form.id,
      title: form.title.trim(),
      amount: Number(form.amount),
      currency: form.currency,
      expected_date: form.expected_date,
      certainty: form.certainty,
      is_received: form.is_received,
    })
    emit('close')
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося зберегти дохід'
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
            <div class="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CalendarPlus class="w-5 h-5" />
            </div>
            <div>
              <h2 class="font-bold text-base">{{ item ? 'Редагувати дохід' : 'Очікуваний дохід' }}</h2>
              <p class="text-xs text-slate-500 dark:text-zinc-400">Допоможе ШІ спланувати покупки та борги по датах</p>
            </div>
          </div>
          <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="$emit('close')">
            <X class="w-5 h-5" />
          </button>
        </div>

        <form class="space-y-3.5" @submit.prevent="handleSubmit">
          <div>
            <label class="block text-xs text-slate-500 mb-1">Назва надходження</label>
            <input v-model="form.title" type="text" required placeholder="Аванс, зарплата, фріланс..." class="input-base">
            <div class="flex flex-wrap gap-1.5 mt-2">
              <button
                v-for="preset in PRESETS"
                :key="preset"
                type="button"
                class="px-2.5 py-1 rounded-full text-[11px] font-medium border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition"
                @click="form.title = preset"
              >
                {{ preset }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2.5">
            <div class="col-span-2">
              <label class="block text-xs text-slate-500 mb-1">Очікувана сума</label>
              <input v-model.number="form.amount" type="number" min="1" step="0.01" required class="input-base">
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

          <div>
            <label class="block text-xs text-slate-500 mb-1">Очікувана дата надходження</label>
            <input v-model="form.expected_date" type="date" required class="input-base">
          </div>

          <div>
            <label class="block text-xs text-slate-500 mb-1.5">Надійність доходу</label>
            <div class="grid grid-cols-2 gap-2">
              <button
                type="button"
                class="text-left p-3 rounded-xl border transition"
                :class="
                  form.certainty === 'guaranteed'
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                "
                @click="form.certainty = 'guaranteed'"
              >
                <div class="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Гарантований</div>
                <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">Зарплата, аванс — входить у прогноз місяця</div>
              </button>

              <button
                type="button"
                class="text-left p-3 rounded-xl border transition"
                :class="
                  form.certainty === 'expected'
                    ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/30'
                    : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                "
                @click="form.certainty = 'expected'"
              >
                <div class="text-xs font-semibold text-sky-700 dark:text-sky-300">Очікуваний</div>
                <div class="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">Бонус, фріланс — іде як приємний плюс</div>
              </button>
            </div>
          </div>

          <p v-if="err" class="text-xs text-rose-500">{{ err }}</p>

          <button type="submit" class="btn-primary w-full py-2.5" :disabled="saving">
            {{ saving ? 'Зберігаю...' : 'Зберегти дохід' }}
          </button>
        </form>
      </div>
    </div>
  </Teleport>
</template>
