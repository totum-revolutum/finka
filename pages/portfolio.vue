<script setup lang="ts">
import {
  Briefcase,
  Coins,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-vue-next'
import type { Asset, AssetType, PortfolioAdvice } from '~/types/finance'
import { formatMoney } from '~/utils/format'

const store = useFinanceStore()
const { rates, loading: ratesLoading, fetchRates, toUah, fromUah } = useRates()

const modalOpen = ref(false)
const editingAsset = ref<Asset | null>(null)
const advice = ref<PortfolioAdvice | null>(null)
const adviceLoading = ref(false)
const adviceError = ref<string | null>(null)

const ASSET_META: Record<AssetType, { label: string; color: string }> = {
  currency: { label: 'Валюта', color: '#10b981' },
  ovdp: { label: 'ОВДП', color: '#3b82f6' },
  etf: { label: 'ETF / Акції', color: '#8b5cf6' },
  crypto: { label: 'Крипта', color: '#f59e0b' },
  deposit: { label: 'Депозити', color: '#06b6d4' },
  other: { label: 'Інше', color: '#64748b' },
}

const enrichedAssets = computed(() =>
  store.assets.value.map((a) => {
    const costNative = a.quantity * a.avg_buy_price
    const valueNative = a.quantity * a.current_price
    const valueUah = toUah(valueNative, a.currency)
    const pnlNative = valueNative - costNative
    const pnlPct = costNative > 0 ? ((pnlNative / costNative) * 100) : 0
    return {
      ...a,
      valueNative,
      valueUah,
      pnlNative,
      pnlPct,
    }
  }),
)

const totalPortfolioUah = computed(() =>
  enrichedAssets.value.reduce((sum, a) => sum + a.valueUah, 0),
)

const totalPortfolioUsd = computed(() => fromUah(totalPortfolioUah.value, 'USD'))

const freeCashUah = computed(() => {
  const liquidUah = store.accounts.value
    .filter(a => a.currency === 'UAH')
    .reduce((s, a) => s + a.balance, 0)
  return Math.max(0, liquidUah - store.settings.value.savings_reserve_uah)
})

const allocationSlices = computed(() => {
  const map = new Map<AssetType, number>()
  for (const a of enrichedAssets.value) {
    map.set(a.asset_type, (map.get(a.asset_type) || 0) + a.valueUah)
  }
  return Array.from(map.entries())
    .map(([type, valueUah]) => ({
      label: ASSET_META[type].label,
      color: ASSET_META[type].color,
      valueUah,
    }))
    .sort((a, b) => b.valueUah - a.valueUah)
})

function openCreate() {
  editingAsset.value = null
  modalOpen.value = true
}

function openEdit(asset: Asset) {
  editingAsset.value = asset
  modalOpen.value = true
}

async function getAiPortfolioAdvice() {
  adviceLoading.value = true
  adviceError.value = null
  try {
    advice.value = await $fetch<PortfolioAdvice>('/api/portfolio/advice', {
      method: 'POST',
    })
  }
  catch (err: any) {
    adviceError.value = err?.data?.statusMessage || err?.message || 'Помилка генерації порад ШІ'
  }
  finally {
    adviceLoading.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold tracking-tight">Валюта та інвестиції</h1>
        <p class="text-xs sm:text-sm text-slate-500 dark:text-zinc-400">
          Живі курси НБУ / Monobank, валютні заощадження, ОВДП, ETF, крипта та ШІ-ребалансування
        </p>
      </div>

      <div class="flex items-center gap-2">
        <button type="button" class="btn-secondary text-xs" :disabled="ratesLoading" @click="fetchRates(true)">
          <RefreshCw class="w-4 h-4" :class="ratesLoading ? 'animate-spin' : ''" />
          <span>Курси</span>
        </button>
        <button type="button" class="btn-primary text-xs sm:text-sm" @click="openCreate">
          <Plus class="w-4 h-4" />
          <span>Додати актив</span>
        </button>
      </div>
    </div>

    <!-- Compact 1-Row Live Currency Rates Bar -->
    <div class="flex items-center gap-2 overflow-x-auto pb-1">
      <div
        v-for="pair in (['USD', 'EUR', 'GBP', 'PLN'] as const)"
        :key="pair"
        class="shrink-0 card-surface px-3.5 py-2 flex items-center gap-2.5 text-xs tabular-nums"
      >
        <span class="font-bold">{{ pair }}</span>
        <span class="text-slate-500 dark:text-zinc-400">{{ rates[pair].buy }} / <strong class="text-emerald-600 dark:text-emerald-400">{{ rates[pair].sell }}</strong></span>
        <span class="text-[10px] text-slate-400">НБУ {{ rates[pair].nbu }}</span>
      </div>
    </div>

    <!-- Summary + Allocation Chart -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="lg:col-span-5 card-surface p-5 flex flex-col justify-between gap-4">
        <div class="space-y-1">
          <span class="text-xs text-slate-500 dark:text-zinc-400">Вартість портфеля</span>
          <div class="text-3xl font-bold tracking-tight tabular-nums">
            {{ formatMoney(totalPortfolioUah, 'UAH', { decimals: 0 }) }}
          </div>
          <div class="text-xs text-slate-500 dark:text-zinc-400">
            ≈ {{ formatMoney(totalPortfolioUsd, 'USD', { decimals: 0 }) }}
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/60 dark:border-emerald-900/50 space-y-1">
          <div class="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
            Вільний залишок понад резерв
          </div>
          <div class="text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
            {{ formatMoney(freeCashUah, 'UAH', { decimals: 0 }) }}
          </div>
          <div class="text-[11px] text-slate-500 dark:text-zinc-400">
            Можна придбати ≈ {{ formatMoney(freeCashUah / (rates.USD.sell || 41.5), 'USD', { decimals: 0 }) }} або ОВДП
          </div>
        </div>
      </div>

      <div class="lg:col-span-7">
        <PortfolioAllocationChart :slices="allocationSlices" />
      </div>
    </div>

    <!-- AI Investment & Currency Advisor -->
    <div class="card-surface p-5 space-y-4 border-emerald-500/30">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
            <Sparkles class="w-5 h-5" />
          </div>
          <div>
            <h2 class="font-bold text-sm sm:text-base">ШІ-радник портфеля та валюти</h2>
            <p class="text-xs text-slate-500 dark:text-zinc-400">
              Оцінка доцільності купівлі валюти, ОВДП та ребалансування з урахуванням вільного залишку
            </p>
          </div>
        </div>

        <button type="button" class="btn-primary text-xs sm:text-sm" :disabled="adviceLoading" @click="getAiPortfolioAdvice">
          <Loader2 v-if="adviceLoading" class="w-4 h-4 animate-spin" />
          <Sparkles v-else class="w-4 h-4" />
          <span>{{ adviceLoading ? 'Аналізую...' : 'Отримати підказки ШІ' }}</span>
        </button>
      </div>

      <p v-if="adviceError" class="text-xs text-rose-500">{{ adviceError }}</p>

      <div v-if="advice" class="space-y-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
        <p class="text-sm text-slate-700 dark:text-zinc-200 leading-relaxed">{{ advice.summary }}</p>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 space-y-1">
            <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Валюта (USD / EUR)</div>
            <p class="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">{{ advice.currencyOutlook }}</p>
          </div>
          <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/60 space-y-1">
            <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Вільний залишок коштів</div>
            <p class="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">{{ advice.freeCashSuggestion }}</p>
          </div>
        </div>

        <ul class="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300">
          <li v-for="(tip, idx) in advice.rebalanceTips" :key="idx" class="flex gap-2">
            <span class="font-bold text-emerald-500">{{ idx + 1 }}.</span>
            <span>{{ tip }}</span>
          </li>
        </ul>
      </div>
    </div>

    <!-- Assets List -->
    <div class="card-surface overflow-hidden">
      <div class="p-4 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between">
        <h3 class="font-semibold text-sm flex items-center gap-2">
          <Briefcase class="w-4 h-4 text-emerald-500" />
          Мої активи ({{ enrichedAssets.length }})
        </h3>
      </div>

      <div v-if="enrichedAssets.length === 0" class="py-10 text-center space-y-3">
        <Coins class="w-8 h-8 mx-auto text-slate-300 dark:text-zinc-600" />
        <p class="text-sm text-slate-500 dark:text-zinc-400">Активи ще не додані.</p>
        <button type="button" class="btn-primary text-xs" @click="openCreate">
          Додати перший актив
        </button>
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-zinc-800">
        <li
          v-for="asset in enrichedAssets"
          :key="asset.id"
          class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span
                class="w-2.5 h-2.5 rounded-full shrink-0"
                :style="{ backgroundColor: ASSET_META[asset.asset_type].color }"
              />
              <span class="font-semibold text-sm">{{ asset.name }}</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                {{ ASSET_META[asset.asset_type].label }}
              </span>
              <span
                v-if="asset.yield_pct"
                class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
              >
                {{ asset.yield_pct }}% річних
              </span>
            </div>
            <div class="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              {{ asset.quantity }} × {{ formatMoney(asset.current_price, asset.currency, { decimals: 2 }) }}
              <span v-if="asset.maturity_date"> · Погашення: {{ asset.maturity_date }}</span>
              <span v-if="asset.notes"> · {{ asset.notes }}</span>
            </div>
          </div>

          <div class="flex items-center justify-between sm:justify-end gap-3">
            <div class="text-right">
              <div class="font-bold text-sm tabular-nums">
                {{ formatMoney(asset.valueUah, 'UAH', { decimals: 0 }) }}
              </div>
              <div class="text-xs tabular-nums" :class="asset.pnlNative >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'">
                {{ formatMoney(asset.valueNative, asset.currency, { decimals: 2 }) }}
                <span v-if="Math.abs(asset.pnlPct) >= 0.1">
                  ({{ asset.pnlPct > 0 ? '+' : '' }}{{ asset.pnlPct.toFixed(1) }}%)
                </span>
              </div>
            </div>

            <div class="flex items-center gap-1">
              <button
                type="button"
                class="p-2 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-zinc-800"
                @click="openEdit(asset)"
              >
                <Pencil class="w-4 h-4" />
              </button>
              <button
                type="button"
                class="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                @click="store.deleteAsset(asset.id)"
              >
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </div>
        </li>
      </ul>
    </div>

    <PortfolioAssetFormModal
      :open="modalOpen"
      :asset="editingAsset"
      @close="modalOpen = false"
    />
  </div>
</template>
