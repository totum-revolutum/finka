<script setup lang="ts">
import { ListChecks, Tag, X } from 'lucide-vue-next'
import type { CurrencyCode, PlannedExpense, PlannedPriority } from '~/types/finance'
import { formatDateUk, formatMoney, toIsoDateOnly } from '~/utils/format'
import {
  collectAvailableEnvelopeTags,
  encodeLinkedTag,
  extractTransactionTags,
  normalizeEnvelopeTag,
  parseLinkedTag,
  type TagMatchMode,
} from '~/utils/plannedEnvelopes'
import { PLANNED_PRIORITIES } from '~/utils/priorities'

const props = defineProps<{
  open: boolean
  month: string
  item?: PlannedExpense | null
  defaultPriority?: PlannedPriority
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const store = useFinanceStore()
const { txToUah } = useRates()
const saving = ref(false)
const err = ref<string | null>(null)
const tagModeManuallyPicked = ref(false)

const form = reactive({
  id: undefined as string | undefined,
  title: '',
  amount: 0,
  currency: 'UAH' as CurrencyCode,
  priority: 'important' as PlannedPriority,
  is_paid: false,
  linked_tag: '',
  tagMode: 'month' as TagMatchMode,
  tagSinceDate: toIsoDateOnly(new Date()),
  repeatMonthly: false,
  dueDay: 5,
})

const PRESET_PLAN_TAGS = ['Здоров\'я', 'Собаки', 'Побут', 'Подарунки', 'Авто', 'Разове']

const availableTags = computed(() => {
  const dynamic = collectAvailableEnvelopeTags(store.categories.value, store.transactions.value)
  const seen = new Map<string, string>()
  for (const t of [...PRESET_PLAN_TAGS, ...dynamic]) {
    const key = t.trim().toLowerCase()
    if (key && !seen.has(key)) seen.set(key, t)
  }
  return Array.from(seen.values())
})

const categoryNameMap = computed(() => {
  const m = new Map<string, string>()
  for (const c of store.categories.value) m.set(c.id, c.name)
  return m
})

// Detects whether this month ALREADY has expenses matching the chosen tag (e.g. previous dog-food order!)
const existingMonthTagStats = computed(() => {
  const norm = normalizeEnvelopeTag(form.linked_tag)
  if (!norm) return { count: 0, totalUah: 0 }
  let count = 0
  let totalUah = 0
  for (const tx of store.transactions.value) {
    if (tx.type !== 'expense') continue
    if (String(tx.occurred_at || '').slice(0, 7) !== props.month) continue
    if (tx.planned_expense_id && tx.planned_expense_id !== form.id) continue
    const tags = extractTransactionTags(tx, categoryNameMap.value)
    if (tags.has(norm)) {
      count += 1
      totalUah += txToUah(tx)
    }
  }
  return { count, totalUah: Math.round(totalUah) }
})

function pickQuickTag(tag: string) {
  const isSame = form.linked_tag.trim().toLowerCase() === tag.toLowerCase()
  form.linked_tag = isSame ? '' : tag
}

// Smart default mode when adding a new plan item with a tag:
// - If this month ALREADY has earlier expenses with this tag -> default to 'since' (today) so old receipts aren't pulled!
// - If tag is "Разове" -> default to 'label' (visual badge only)
watch(
  () => form.linked_tag,
  () => {
    if (form.id || tagModeManuallyPicked.value) return
    const norm = normalizeEnvelopeTag(form.linked_tag)
    if (!norm) return
    if (norm === 'разове') {
      form.tagMode = 'label'
      return
    }
    if (existingMonthTagStats.value.count > 0) {
      form.tagMode = 'since'
      form.tagSinceDate = toIsoDateOnly(new Date())
    }
    else {
      form.tagMode = 'month'
    }
  },
)

watch(
  () => [props.open, props.item, props.defaultPriority],
  () => {
    err.value = null
    tagModeManuallyPicked.value = false
    const todayIso = toIsoDateOnly(new Date())
    if (props.item) {
      const parsed = parseLinkedTag(props.item.linked_tag)
      form.id = props.item.id
      form.title = props.item.title
      form.amount = props.item.amount
      form.currency = props.item.currency
      form.priority = props.item.priority
      form.is_paid = props.item.is_paid
      form.linked_tag = parsed.tag || ''
      form.tagMode = parsed.mode
      form.tagSinceDate = parsed.sinceDate || String(props.item.created_at || todayIso).slice(0, 10)
      form.repeatMonthly = false
      form.dueDay = 5
    }
    else {
      form.id = undefined
      form.title = ''
      form.amount = 0
      form.currency = 'UAH'
      form.priority = props.defaultPriority || 'very_important'
      form.is_paid = false
      form.linked_tag = ''
      form.tagMode = 'month'
      form.tagSinceDate = todayIso
      form.repeatMonthly = false
      form.dueDay = 5
    }
  },
  { immediate: true },
)

async function handleSubmit() {
  if (!form.title.trim() || Number(form.amount) <= 0) {
    err.value = 'Вкажи назву та суму більше 0'
    return
  }
  saving.value = true
  err.value = null
  try {
    if (!form.id && form.priority === 'critical' && form.repeatMonthly) {
      await store.saveRecurringBill({
        name: form.title.trim(),
        amount: Number(form.amount),
        currency: form.currency,
        due_day: Math.min(31, Math.max(1, Math.round(Number(form.dueDay) || 1))),
        account_id: store.accounts.value[0]?.id || null,
        category_id: null,
        is_essential: true,
      })
    }
    else {
      await store.savePlannedExpense({
        id: form.id,
        title: form.title.trim(),
        amount: Number(form.amount),
        currency: form.currency,
        month: props.month,
        priority: form.priority,
        is_paid: form.is_paid,
        wishlist_item_id: props.item?.wishlist_item_id || null,
        linked_tag: encodeLinkedTag(form.linked_tag, form.tagMode, form.tagSinceDate),
      })
    }
    emit('close')
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося зберегти витрату'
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
              <ListChecks class="w-5 h-5" />
            </div>
            <div>
              <h2 class="font-bold text-base">{{ item ? 'Редагувати план' : 'Запланувати витрату' }}</h2>
              <p class="text-xs text-slate-500 dark:text-zinc-400">Місяць: {{ month }}</p>
            </div>
          </div>
          <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="$emit('close')">
            <X class="w-5 h-5" />
          </button>
        </div>

        <form class="space-y-3.5" @submit.prevent="handleSubmit">
          <div>
            <label class="block text-xs text-slate-500 mb-1">Назва витрати</label>
            <input v-model="form.title" type="text" required placeholder="Подарунок, стоматолог, комуналка..." class="input-base">
          </div>

          <div class="grid grid-cols-3 gap-2.5">
            <div class="col-span-2">
              <label class="block text-xs text-slate-500 mb-1">Сума</label>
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
            <label class="block text-xs text-slate-500 mb-1.5">Рівень пріоритету</label>
            <div class="space-y-1.5">
              <button
                v-for="p in PLANNED_PRIORITIES"
                :key="p.key"
                type="button"
                class="w-full text-left px-3 py-2 rounded-xl border transition flex items-center justify-between gap-2"
                :class="
                  form.priority === p.key
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                "
                @click="form.priority = p.key"
              >
                <div class="min-w-0">
                  <div class="text-xs font-semibold flex items-center gap-1.5">
                    <span>{{ p.emoji }}</span>
                    <span>{{ p.label }}</span>
                  </div>
                  <div class="text-[11px] text-slate-500 dark:text-zinc-400 truncate">{{ p.shortDesc }}</div>
                </div>
                <span class="text-[10px] shrink-0 text-slate-400">
                  {{ p.reducesFreeCash ? 'резервує' : 'із залишку' }}
                </span>
              </button>
            </div>
          </div>

          <div v-if="!form.repeatMonthly" class="space-y-1.5">
            <label class="flex items-center gap-1.5 text-xs text-slate-500">
              <Tag class="w-3.5 h-3.5 text-violet-500" />
              <span>Тег / бейдж та авто-підтягування (конверт)</span>
            </label>
            <input
              v-model="form.linked_tag"
              type="text"
              list="finka-envelope-tags-datalist"
              placeholder="Напр. Здоров'я, Собаки, Побут, Разове..."
              class="input-base"
            >
            <datalist id="finka-envelope-tags-datalist">
              <option v-for="t in availableTags" :key="t" :value="t" />
            </datalist>
            <div v-if="availableTags.length > 0" class="flex flex-wrap gap-1 pt-0.5">
              <button
                v-for="tag in availableTags.slice(0, 12)"
                :key="tag"
                type="button"
                class="px-2 py-0.5 rounded-lg text-[10px] font-medium border transition"
                :class="
                  form.linked_tag.trim().toLowerCase() === tag.toLowerCase()
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-slate-50 dark:bg-zinc-800/80 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-violet-400'
                "
                @click="pickQuickTag(tag)"
              >
                #{{ tag }}
              </button>
            </div>

            <!-- Tag matching mode selector (shown once a tag is filled) -->
            <div v-if="form.linked_tag.trim()" class="pt-1 space-y-1.5">
              <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-800 text-[11px] font-medium">
                <button
                  type="button"
                  class="py-1.5 px-2 rounded-lg transition"
                  :class="form.tagMode === 'since' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
                  @click="form.tagMode = 'since'; tagModeManuallyPicked = true"
                >
                  З {{ formatDateUk(form.tagSinceDate) }}
                </button>
                <button
                  type="button"
                  class="py-1.5 px-2 rounded-lg transition"
                  :class="form.tagMode === 'label' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
                  @click="form.tagMode = 'label'; tagModeManuallyPicked = true"
                >
                  Тільки бейдж
                </button>
                <button
                  type="button"
                  class="py-1.5 px-2 rounded-lg transition"
                  :class="form.tagMode === 'month' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
                  @click="form.tagMode = 'month'; tagModeManuallyPicked = true"
                >
                  За весь місяць
                </button>
              </div>

              <p
                v-if="existingMonthTagStats.count > 0 && form.tagMode === 'since'"
                class="text-[11px] text-amber-600 dark:text-amber-400 leading-snug"
              >
                У цьому місяці вже є {{ existingMonthTagStats.count }} чеки по «{{ form.linked_tag.trim() }}» ({{ formatMoney(existingMonthTagStats.totalUah, 'UAH', { decimals: 0 }) }}) — рахуватимуться лише нові витрати з {{ formatDateUk(form.tagSinceDate) }}.
              </p>
              <p v-else-if="form.tagMode === 'label'" class="text-[11px] text-slate-400 leading-snug">
                Просто кольорова мітка на рядку — старі чеки не підтягуються (чеки можна прив'язати вручну).
              </p>
              <p v-else-if="form.tagMode === 'since'" class="text-[11px] text-slate-400 leading-snug">
                Авто-підтягуватимуться лише нові витрати з {{ formatDateUk(form.tagSinceDate) }} — ідеально для повторного замовлення в тому ж місяці.
              </p>
              <p v-else class="text-[11px] text-slate-400 leading-snug">
                Авто-підтягуватимуться всі витрати за цей місяць із цією категорією або #тегом (без подвійного списання).
              </p>
            </div>
            <p v-else class="text-[11px] text-slate-400 leading-snug">
              Обери тег, щоб додати кольоровий бейдж або автоматично відстежувати витрати в конверті.
            </p>
          </div>

          <div
            v-if="!form.id && form.priority === 'critical'"
            class="rounded-xl border border-cyan-200/80 dark:border-cyan-900/50 bg-cyan-50/60 dark:bg-cyan-950/20 p-3 space-y-2.5"
          >
            <label class="flex items-start gap-2.5 cursor-pointer">
              <input
                v-model="form.repeatMonthly"
                type="checkbox"
                class="mt-0.5 rounded border-slate-300 text-cyan-600 focus:ring-cyan-500 shrink-0"
              >
              <div class="min-w-0">
                <div class="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  Повторювати щомісяця автоматично
                </div>
                <div class="text-[11px] text-slate-500 dark:text-zinc-400">
                  Збережеться в «Обов'язкові оплати» і переноситиметься на кожен місяць у 🔴 Критичні
                </div>
              </div>
            </label>

            <div v-if="form.repeatMonthly" class="flex items-center justify-between gap-3 pt-1">
              <label class="text-xs text-slate-600 dark:text-zinc-300">День оплати щомісяця (1–31)</label>
              <input v-model.number="form.dueDay" type="number" min="1" max="31" required class="input-base w-20 text-center py-1.5">
            </div>
          </div>

          <p v-if="err" class="text-xs text-rose-500">{{ err }}</p>

          <button type="submit" class="btn-primary w-full py-2.5" :disabled="saving">
            {{ saving ? 'Зберігаю...' : 'Зберегти в план' }}
          </button>
        </form>
      </div>
    </div>
  </Teleport>
</template>
