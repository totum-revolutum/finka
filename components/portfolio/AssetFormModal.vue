<script setup lang="ts">
import { X } from 'lucide-vue-next'
import type { Asset, AssetType } from '~/types/finance'

const props = defineProps<{
  open: boolean
  asset?: Asset | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved'): void
}>()

const store = useFinanceStore()
const saving = ref(false)
const err = ref<string | null>(null)

const form = reactive({
  id: '' as string | undefined,
  name: '',
  ticker: '',
  asset_type: 'currency' as AssetType,
  quantity: 1,
  avg_buy_price: 1,
  current_price: 1,
  currency: 'USD' as Asset['currency'],
  yield_pct: null as number | null,
  maturity_date: '',
  notes: '',
})

watch(
  () => [props.open, props.asset],
  () => {
    err.value = null
    if (props.asset) {
      form.id = props.asset.id
      form.name = props.asset.name
      form.ticker = props.asset.ticker || ''
      form.asset_type = props.asset.asset_type
      form.quantity = props.asset.quantity
      form.avg_buy_price = props.asset.avg_buy_price
      form.current_price = props.asset.current_price
      form.currency = props.asset.currency
      form.yield_pct = props.asset.yield_pct
      form.maturity_date = props.asset.maturity_date || ''
      form.notes = props.asset.notes || ''
    }
    else {
      form.id = undefined
      form.name = ''
      form.ticker = ''
      form.asset_type = 'currency'
      form.quantity = 100
      form.avg_buy_price = 1
      form.current_price = 1
      form.currency = 'USD'
      form.yield_pct = null
      form.maturity_date = ''
      form.notes = ''
    }
  },
  { immediate: true },
)

async function submit() {
  if (!form.name.trim()) {
    err.value = 'Введіть назву активу'
    return
  }
  saving.value = true
  err.value = null
  try {
    await store.saveAsset({
      id: form.id,
      name: form.name.trim(),
      ticker: form.ticker.trim() || null,
      asset_type: form.asset_type,
      quantity: Number(form.quantity) || 0,
      avg_buy_price: Number(form.avg_buy_price) || 0,
      current_price: Number(form.current_price) || 0,
      currency: form.currency,
      yield_pct: form.yield_pct !== null && String(form.yield_pct) !== '' ? Number(form.yield_pct) : null,
      maturity_date: form.maturity_date || null,
      notes: form.notes.trim() || null,
    })
    emit('saved')
    emit('close')
  }
  catch (e: any) {
    err.value = e?.message || 'Помилка збереження активу'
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
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      @click.self="$emit('close')"
    >
      <div class="w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 pb-safe max-h-[90dvh] overflow-y-auto space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="font-bold text-base">{{ asset ? 'Редагувати актив' : 'Новий актив у портфель' }}</h2>
          <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="$emit('close')">
            <X class="w-5 h-5" />
          </button>
        </div>

        <form class="space-y-3.5" @submit.prevent="submit">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs text-slate-500 mb-1">Тип активу</label>
              <select v-model="form.asset_type" class="input-base">
                <option value="currency">Валюта</option>
                <option value="ovdp">ОВДП</option>
                <option value="etf">ETF / Акції</option>
                <option value="crypto">Криптовалюта</option>
                <option value="deposit">Депозит</option>
                <option value="other">Інше</option>
              </select>
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Валюта оцінки</label>
              <select v-model="form.currency" class="input-base">
                <option value="USD">USD</option>
                <option value="UAH">UAH</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="USDT">USDT</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-3">
            <div class="col-span-2">
              <label class="block text-xs text-slate-500 mb-1">Назва</label>
              <input v-model="form.name" type="text" required placeholder="Напр. ОВДП Ялта або USD" class="input-base">
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Тікер / ISIN</label>
              <input v-model="form.ticker" type="text" placeholder="VOO / BTC" class="input-base">
            </div>
          </div>

          <div class="grid grid-cols-3 gap-3">
            <div>
              <label class="block text-xs text-slate-500 mb-1">Кількість</label>
              <input v-model.number="form.quantity" type="number" step="any" min="0" required class="input-base">
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Ціна купівлі</label>
              <input v-model.number="form.avg_buy_price" type="number" step="any" min="0" required class="input-base">
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Поточна ціна</label>
              <input v-model.number="form.current_price" type="number" step="any" min="0" required class="input-base">
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs text-slate-500 mb-1">Дохідність (% річних)</label>
              <input v-model.number="form.yield_pct" type="number" step="0.1" placeholder="16.5" class="input-base">
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Дата погашення</label>
              <input v-model="form.maturity_date" type="date" class="input-base">
            </div>
          </div>

          <div>
            <label class="block text-xs text-slate-500 mb-1">Нотатка</label>
            <input v-model="form.notes" type="text" placeholder="Де зберігається (Дія, Моно, IBKR...)" class="input-base">
          </div>

          <p v-if="err" class="text-xs text-rose-500">{{ err }}</p>

          <button type="submit" class="btn-primary w-full py-2.5" :disabled="saving">
            {{ saving ? 'Зберігаю...' : 'Зберегти актив' }}
          </button>
        </form>
      </div>
    </div>
  </Teleport>
</template>
