<script setup lang="ts">
import { Pencil, Plus, Tag, Trash2, X } from 'lucide-vue-next'
import type { Category, TransactionType } from '~/types/finance'
import { formatMoney } from '~/utils/format'

const store = useFinanceStore()
const { isOpen, mode, defaultType, closeCategoryModal, notifyCreated } = useCategoryModal()

const COLOR_PRESETS = [
  '#10b981', // emerald
  '#f59e0b', // amber
  '#3b82f6', // blue
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#ef4444', // red
  '#14b8a6', // teal
  '#f97316', // orange
  '#6366f1', // indigo
  '#64748b', // slate
]

const QUICK_IDEAS = ['Собаки', 'Кіт / Тварини', 'Авто', 'Спорт', 'Хобі', 'Подарунки']

const editingId = ref<string | null>(null)
const saving = ref(false)
const err = ref<string | null>(null)
const filterTab = ref<'expense' | 'income'>('expense')

const form = reactive({
  name: '',
  type: 'expense' as TransactionType,
  color: '#f59e0b',
  monthly_budget: '' as string | number,
})

function resetForm(type: TransactionType = 'expense') {
  editingId.value = null
  form.name = ''
  form.type = type === 'transfer' ? 'expense' : type
  form.color = COLOR_PRESETS[Math.floor(Math.random() * COLOR_PRESETS.length)]
  form.monthly_budget = ''
  err.value = null
}

watch(isOpen, (open) => {
  if (!open) return
  filterTab.value = defaultType.value === 'income' ? 'income' : 'expense'
  resetForm(defaultType.value)
})

const listedCategories = computed(() =>
  store.categories.value.filter(c => c.type === filterTab.value),
)

const txCountByCategory = computed(() => {
  const map = new Map<string, number>()
  for (const tx of store.transactions.value) {
    if (tx.category_id) {
      map.set(tx.category_id, (map.get(tx.category_id) || 0) + 1)
    }
  }
  return map
})

function startEdit(cat: Category) {
  editingId.value = cat.id
  form.name = cat.name
  form.type = cat.type
  form.color = cat.color || '#10b981'
  form.monthly_budget = cat.monthly_budget != null ? cat.monthly_budget : ''
  err.value = null
}

async function handleSubmit() {
  if (!form.name.trim()) {
    err.value = 'Вкажи назву категорії (наприклад: Собаки)'
    return
  }
  saving.value = true
  err.value = null
  try {
    const budgetNum = Number(String(form.monthly_budget || '').replace(',', '.'))
    const saved = await store.saveCategory({
      id: editingId.value || undefined,
      name: form.name.trim(),
      type: form.type,
      color: form.color,
      monthly_budget: budgetNum > 0 ? budgetNum : null,
    })

    if (mode.value === 'create' && !editingId.value) {
      notifyCreated(saved)
      closeCategoryModal()
    }
    else {
      filterTab.value = saved.type === 'income' ? 'income' : 'expense'
      resetForm(saved.type)
    }
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося зберегти категорію'
  }
  finally {
    saving.value = false
  }
}

async function handleDelete(cat: Category) {
  err.value = null
  try {
    await store.deleteCategory(cat.id)
    if (editingId.value === cat.id) {
      resetForm(filterTab.value)
    }
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося видалити категорію'
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen"
      class="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      @click.self="closeCategoryModal"
    >
      <div class="w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 pb-safe max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4">
        <!-- Header -->
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Tag class="w-5 h-5" />
            </div>
            <div>
              <h2 class="font-bold text-base">
                {{ editingId ? 'Редагувати категорію' : mode === 'manage' ? 'Категорії' : 'Нова категорія' }}
              </h2>
              <p class="text-xs text-slate-500 dark:text-zinc-400">
                Додай свої — вони одразу зʼявляться у витратах, плані та ШІ
              </p>
            </div>
          </div>
          <button
            type="button"
            class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
            @click="closeCategoryModal"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Create / Edit Form -->
        <form class="space-y-3.5" @submit.prevent="handleSubmit">
          <div>
            <label class="block text-xs text-slate-500 mb-1">Назва категорії</label>
            <input
              v-model="form.name"
              type="text"
              required
              placeholder="Напр. Собаки, Ветеринар, Авто..."
              class="input-base"
            >
            <div v-if="!editingId && form.type === 'expense'" class="flex flex-wrap gap-1.5 mt-2">
              <button
                v-for="idea in QUICK_IDEAS"
                :key="idea"
                type="button"
                class="px-2.5 py-1 rounded-full text-[11px] font-medium border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition"
                @click="form.name = idea"
              >
                + {{ idea }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="block text-xs text-slate-500 mb-1">Тип</label>
              <div class="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-zinc-800 text-xs font-medium">
                <button
                  type="button"
                  class="py-1.5 rounded-lg transition"
                  :class="form.type === 'expense' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
                  @click="form.type = 'expense'"
                >
                  Витрата
                </button>
                <button
                  type="button"
                  class="py-1.5 rounded-lg transition"
                  :class="form.type === 'income' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
                  @click="form.type = 'income'"
                >
                  Дохід
                </button>
              </div>
            </div>

            <div>
              <label class="block text-xs text-slate-500 mb-1">Ліміт / міс. (необовʼязково)</label>
              <input
                v-model="form.monthly_budget"
                type="number"
                min="0"
                step="100"
                placeholder="Напр. 3000 ₴"
                class="input-base"
              >
            </div>
          </div>

          <div>
            <label class="block text-xs text-slate-500 mb-1.5">Колір мітки</label>
            <div class="flex flex-wrap items-center gap-2">
              <button
                v-for="color in COLOR_PRESETS"
                :key="color"
                type="button"
                class="w-7 h-7 rounded-full transition flex items-center justify-center"
                :style="{ backgroundColor: color }"
                :class="form.color === color ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-zinc-900 scale-110' : 'opacity-80 hover:opacity-100'"
                @click="form.color = color"
              />
            </div>
          </div>

          <p v-if="err" class="text-xs text-rose-500 font-medium">{{ err }}</p>

          <div class="flex items-center gap-2">
            <button
              v-if="editingId"
              type="button"
              class="btn-secondary py-2.5 text-xs"
              @click="resetForm(filterTab)"
            >
              Скасувати
            </button>
            <button type="submit" class="btn-primary flex-1 py-2.5" :disabled="saving">
              <Plus v-if="!editingId" class="w-4 h-4" />
              <span>{{ saving ? 'Зберігаю...' : editingId ? 'Зберегти зміни' : 'Створити категорію' }}</span>
            </button>
          </div>
        </form>

        <!-- Toggle to full list when opened in quick-create mode -->
        <div v-if="mode === 'create'" class="pt-1 text-center">
          <button
            type="button"
            class="text-xs text-slate-500 hover:text-emerald-600 dark:text-zinc-400 dark:hover:text-emerald-400 underline"
            @click="mode = 'manage'"
          >
            Переглянути або редагувати всі категорії ({{ store.categories.value.length }})
          </button>
        </div>

        <!-- Existing Categories List (in manage mode) -->
        <div v-else class="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-slate-600 dark:text-zinc-300">Твої категорії</span>
            <div class="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-zinc-800 text-[11px] font-medium">
              <button
                type="button"
                class="px-2.5 py-1 rounded-md transition"
                :class="filterTab === 'expense' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
                @click="filterTab = 'expense'"
              >
                Витрати
              </button>
              <button
                type="button"
                class="px-2.5 py-1 rounded-md transition"
                :class="filterTab === 'income' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
                @click="filterTab = 'income'"
              >
                Доходи
              </button>
            </div>
          </div>

          <ul class="divide-y divide-slate-100 dark:divide-zinc-800 max-h-56 overflow-y-auto rounded-2xl border border-slate-200/80 dark:border-zinc-800">
            <li
              v-for="cat in listedCategories"
              :key="cat.id"
              class="px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-zinc-800/30"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="w-3 h-3 rounded-full shrink-0" :style="{ backgroundColor: cat.color }" />
                <div class="min-w-0">
                  <div class="text-xs sm:text-sm font-medium truncate">{{ cat.name }}</div>
                  <div class="text-[10px] text-slate-400">
                    {{ txCountByCategory.get(cat.id) || 0 }} оп.
                    <span v-if="cat.monthly_budget"> · ліміт {{ formatMoney(cat.monthly_budget, 'UAH', { decimals: 0 }) }}</span>
                  </div>
                </div>
              </div>

              <div class="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  title="Редагувати"
                  @click="startEdit(cat)"
                >
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  title="Видалити категорію"
                  @click="handleDelete(cat)"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </Teleport>
</template>
