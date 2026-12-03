<script setup lang="ts">
import { ArcElement, Chart as ChartJS, Legend, Tooltip } from 'chart.js'
import { Doughnut } from 'vue-chartjs'
import { formatMoney } from '~/utils/format'

ChartJS.register(ArcElement, Tooltip, Legend)

interface CategorySlice {
  name: string
  color: string
  amount: number
}

const props = withDefaults(defineProps<{
  items: CategorySlice[]
  periodLabel?: string
}>(), {
  periodLabel: 'Поточний місяць',
})

const { isDark } = useTheme()

const total = computed(() => props.items.reduce((s, i) => s + i.amount, 0))

const chartData = computed(() => ({
  labels: props.items.map(i => i.name),
  datasets: [
    {
      data: props.items.map(i => Number(i.amount.toFixed(2))),
      backgroundColor: props.items.map(i => i.color),
      borderColor: isDark.value ? '#18181b' : '#ffffff',
      borderWidth: 2,
      hoverOffset: 6,
    },
  ],
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  cutout: '68%',
  plugins: {
    legend: { display: false },
    tooltip: {
      callbacks: {
        label: (ctx: any) => {
          const val = Number(ctx.raw) || 0
          const pct = total.value > 0 ? ((val / total.value) * 100).toFixed(1) : '0'
          return ` ${ctx.label}: ${formatMoney(val, 'UAH', { decimals: 0 })} (${pct}%)`
        },
      },
    },
  },
}))
</script>

<template>
  <div class="card-surface p-5 flex flex-col gap-4">
    <div class="flex items-center justify-between">
      <div>
        <h3 class="font-semibold text-sm">Витрати за категоріями</h3>
        <p class="text-xs text-slate-500 dark:text-zinc-400">{{ periodLabel }}</p>
      </div>
      <span class="text-xs font-semibold text-slate-600 dark:text-zinc-300">
        {{ formatMoney(total, 'UAH', { decimals: 0 }) }}
      </span>
    </div>

    <div v-if="items.length === 0" class="py-10 text-center text-xs text-slate-400 dark:text-zinc-500">
      Немає витрат за обраний період
    </div>

    <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
      <div class="relative h-48">
        <ClientOnly>
          <Doughnut :data="chartData" :options="chartOptions" />
        </ClientOnly>
        <div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span class="text-[11px] text-slate-400 dark:text-zinc-500">Усього</span>
          <span class="text-base font-bold">{{ formatMoney(total, 'UAH', { decimals: 0 }) }}</span>
        </div>
      </div>

      <ul class="space-y-2 max-h-48 overflow-y-auto pr-1">
        <li
          v-for="item in items.slice(0, 7)"
          :key="item.name"
          class="flex items-center justify-between gap-2 text-xs"
        >
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" :style="{ backgroundColor: item.color }" />
            <span class="truncate text-slate-700 dark:text-zinc-300">{{ item.name }}</span>
          </div>
          <div class="shrink-0 font-medium tabular-nums">
            {{ formatMoney(item.amount, 'UAH', { decimals: 0 }) }}
          </div>
        </li>
      </ul>
    </div>
  </div>
</template>
