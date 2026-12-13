<script setup lang="ts">
import { Check, ChevronDown, Target, X } from 'lucide-vue-next'
import type { PlannedExpense } from '~/types/finance'
import { formatMoney } from '~/utils/format'
import { computePlannedEnvelopesMap } from '~/utils/plannedEnvelopes'

const props = defineProps<{
  modelValue: string
  month: string
  label?: string
  placeholder?: string
  placement?: 'up' | 'down'
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
}>()

const store = useFinanceStore()
const { toUah, txToUah } = useRates()

const isOpen = ref(false)
const rootRef = ref<HTMLElement | null>(null)

function truncateTitle(raw: string, maxLen = 45): string {
  const clean = String(raw || '').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen).trimEnd()}…`
}

// Active planned expenses for the target month ONLY (no unscheduled wishlist items)
const activePlans = computed<PlannedExpense[]>(() =>
  store.plannedExpenses.value.filter(
    p => p.month === props.month && (!p.is_paid || p.id === props.modelValue),
  ),
)

const envelopeMap = computed(() =>
  computePlannedEnvelopesMap({
    plannedExpenses: activePlans.value,
    transactions: store.transactions.value,
    categories: store.categories.value,
    toUah,
    getTxUah: txToUah,
  }),
)

const options = computed(() =>
  activePlans.value.map((plan) => {
    const env = envelopeMap.value.get(plan.id)
    const limitUah = env ? env.limitUah : Math.round(toUah(plan.amount, plan.currency))
    const remainingUah = env ? env.remainingUah : limitUah
    const overspentUah = env ? env.overspentUah : 0
    return {
      id: plan.id,
      title: truncateTitle(plan.title, 45),
      fullTitle: plan.title,
      remainingUah,
      limitUah,
      overspentUah,
      statusText: overspentUah > 0
        ? `перевитрата +${formatMoney(overspentUah, 'UAH', { decimals: 0 })}`
        : `залишок ${formatMoney(remainingUah, 'UAH', { decimals: 0 })}`,
    }
  }),
)

const selectedOption = computed(() =>
  options.value.find(o => o.id === props.modelValue) || null,
)

function selectOption(id: string) {
  emit('update:modelValue', id)
  isOpen.value = false
}

function handleDocumentClick(e: MouseEvent) {
  if (!isOpen.value || !rootRef.value) return
  if (!rootRef.value.contains(e.target as Node)) {
    isOpen.value = false
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && isOpen.value) {
    isOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick)
  document.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick)
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <div v-if="options.length > 0" ref="rootRef" class="relative w-full">
    <label v-if="label" class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1.5">
      {{ label }}
    </label>

    <button
      type="button"
      class="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2.5 text-left text-sm transition focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
      :aria-expanded="isOpen"
      @click.stop="isOpen = !isOpen"
    >
      <span class="flex items-center gap-2 min-w-0 flex-1">
        <Target
          class="w-4 h-4 shrink-0"
          :class="selectedOption ? 'text-emerald-500' : 'text-slate-400'"
        />
        <span
          v-if="selectedOption"
          class="truncate text-slate-900 dark:text-zinc-100 font-medium"
        >
          {{ selectedOption.title }}
          <span class="text-xs font-normal text-slate-500 dark:text-zinc-400">
            ({{ selectedOption.statusText }})
          </span>
        </span>
        <span v-else class="truncate text-slate-400 dark:text-zinc-500 text-xs sm:text-sm">
          {{ placeholder || 'Не прив\'язувати вручну (або за тегом)' }}
        </span>
      </span>

      <span class="flex items-center gap-1 shrink-0">
        <span
          v-if="selectedOption"
          role="button"
          tabindex="0"
          class="p-0.5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition"
          title="Відв'язати від плану"
          @click.stop="selectOption('')"
          @keydown.enter.stop="selectOption('')"
        >
          <X class="w-3.5 h-3.5" />
        </span>
        <ChevronDown
          class="w-4 h-4 text-slate-400 transition-transform duration-150"
          :class="isOpen ? 'rotate-180' : ''"
        />
      </span>
    </button>

    <!-- Custom bounded dropdown panel -->
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 -translate-y-1"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 -translate-y-1"
    >
      <div
        v-if="isOpen"
        class="absolute left-0 right-0 z-50 w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-xl overflow-hidden"
        :class="(placement ?? 'up') === 'up' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'"
      >
        <div class="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/80">
          <button
            type="button"
            class="w-full px-3 py-2.5 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-zinc-800/70 transition"
            :class="!modelValue ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-medium' : 'text-slate-500 dark:text-zinc-400'"
            @click="selectOption('')"
          >
            <span class="truncate">Без прив'язки до плану</span>
            <Check v-if="!modelValue" class="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          </button>

          <button
            v-for="opt in options"
            :key="opt.id"
            type="button"
            class="w-full px-3 py-2.5 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-zinc-800/70 transition"
            :class="modelValue === opt.id ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : ''"
            @click="selectOption(opt.id)"
          >
            <div class="min-w-0 flex-1">
              <div
                class="font-medium truncate"
                :class="modelValue === opt.id ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-800 dark:text-zinc-100'"
              >
                🎯 {{ opt.title }}
              </div>
              <div
                class="text-[11px] truncate tabular-nums mt-0.5"
                :class="opt.overspentUah > 0 ? 'text-rose-500' : 'text-slate-500 dark:text-zinc-400'"
              >
                {{ opt.statusText }}
              </div>
            </div>
            <Check v-if="modelValue === opt.id" class="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>
