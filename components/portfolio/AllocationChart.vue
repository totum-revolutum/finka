<script setup lang="ts">
import { ArcElement, Chart as ChartJS, Legend, Tooltip } from 'chart.js'
import { Doughnut } from 'vue-chartjs'
import { formatMoney } from '~/utils/format'

ChartJS.register(ArcElement, Tooltip, Legend)

const props = defineProps<{
  slices: Array<{ label: string; valueUah: number; color: string }>
}>()

const { isDark } = useTheme()
const total = computed(() => props.slices.reduce((s, x) => s + x.valueUah, 0))

const chartData = computed(() => ({
  labels: props.slices.map(s => s.label),
  datasets: [
    {
      data: props.slices.map(s => Math.round(s.valueUah)),
      backgroundColor: props.slices.map(s => s.color),
      borderColor: isDark.value ? '#18181b' : '#ffffff',
      borderWidth: 2,
    },
  ],
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  cutout: '65%',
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
  <div class="card-surface p-5 space-y-4">
    <h3 class="font-semibold text-sm">Структура портфеля</h3>

    <div v-if="slices.length === 0" class="py-10 text-center text-xs text-slate-400">
      Додайте валюту, ОВДП, ETF або крипту
    </div>

    <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
      <div class="h-44 relative">
        <ClientOnly>
          <Doughnut :data="chartData" :options="chartOptions" />
        </ClientOnly>
      </div>
      <ul class="space-y-2.5">
        <li
          v-for="s in slices"
          :key="s.label"
          class="flex items-center justify-between text-xs"
        >
          <span class="flex items-center gap-2">
            <span class="w-2.5 h-2.5 rounded-full" :style="{ backgroundColor: s.color }" />
            <span class="text-slate-700 dark:text-zinc-300">{{ s.label }}</span>
          </span>
          <span class="font-semibold tabular-nums">
            {{ total > 0 ? `${Math.round((s.valueUah / total) * 100)}%` : '0%' }}
          </span>
        </li>
      </ul>
    </div>
  </div>
</template>
