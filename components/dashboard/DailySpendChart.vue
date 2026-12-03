<script setup lang="ts">
import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip } from 'chart.js'
import { Bar } from 'vue-chartjs'
import { formatMoney } from '~/utils/format'

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip)

const props = defineProps<{
  days: Array<{ label: string; amount: number }>
}>()

const { isDark } = useTheme()

const chartData = computed(() => ({
  labels: props.days.map(d => d.label),
  datasets: [
    {
      label: 'Витрати (₴)',
      data: props.days.map(d => Number(d.amount.toFixed(0))),
      backgroundColor: '#10b981',
      borderRadius: 6,
      maxBarThickness: 22,
    },
  ],
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: {
      callbacks: {
        label: (ctx: any) => ` ${formatMoney(Number(ctx.raw) || 0, 'UAH', { decimals: 0 })}`,
      },
    },
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: {
        color: isDark.value ? '#a1a1aa' : '#64748b',
        font: { size: 10 },
      },
    },
    y: {
      border: { display: false },
      grid: {
        color: isDark.value ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)',
      },
      ticks: {
        color: isDark.value ? '#a1a1aa' : '#64748b',
        font: { size: 10 },
        maxTicksLimit: 4,
      },
    },
  },
}))
</script>

<template>
  <div class="card-surface p-5 flex flex-col gap-4">
    <div>
      <h3 class="font-semibold text-sm">Динаміка витрат</h3>
      <p class="text-xs text-slate-500 dark:text-zinc-400">Останні 14 днів</p>
    </div>

    <div class="h-48">
      <ClientOnly>
        <Bar :data="chartData" :options="chartOptions" />
      </ClientOnly>
    </div>
  </div>
</template>
