<script setup lang="ts">
import { Download, Gift, Loader2, X } from 'lucide-vue-next'
import type { CurrencyCode, WishlistItem, WishlistPriority } from '~/types/finance'

const props = defineProps<{
  open: boolean
  item?: WishlistItem | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const store = useFinanceStore()
const parsingUrl = ref(false)
const parseNotice = ref<string | null>(null)
const saving = ref(false)
const err = ref<string | null>(null)

const form = reactive({
  id: undefined as string | undefined,
  url: '',
  title: '',
  price: 0,
  currency: 'UAH' as CurrencyCode,
  image_url: '',
  priority: 'medium' as WishlistPriority,
  note: '',
})

watch(
  () => [props.open, props.item],
  () => {
    err.value = null
    parseNotice.value = null
    if (props.item) {
      form.id = props.item.id
      form.url = props.item.url || ''
      form.title = props.item.title
      form.price = props.item.price
      form.currency = props.item.currency
      form.image_url = props.item.image_url || ''
      form.priority = props.item.priority
      form.note = props.item.note || ''
    }
    else {
      form.id = undefined
      form.url = ''
      form.title = ''
      form.price = 0
      form.currency = 'UAH'
      form.image_url = ''
      form.priority = 'medium'
      form.note = ''
    }
  },
  { immediate: true },
)

async function parseProductUrl() {
  if (!form.url.trim()) return
  parsingUrl.value = true
  parseNotice.value = null
  err.value = null
  try {
    const res = await $fetch<{
      ok: boolean
      blocked?: boolean
      title?: string
      price?: number
      currency?: CurrencyCode
      imageUrl?: string | null
      message?: string
    }>('/api/wishlist/parse-url', {
      method: 'POST',
      body: { url: form.url.trim() },
    })

    if (res.title) form.title = res.title
    if (res.price && res.price > 0) form.price = res.price
    if (res.currency) form.currency = res.currency
    if (res.imageUrl) form.image_url = res.imageUrl
    parseNotice.value = res.message || (res.ok ? 'Дані підтягнуто!' : 'Заповни поля вручну.')
  }
  catch {
    parseNotice.value = 'Не вдалося прочитати сторінку — просто введи назву та ціну вручну.'
  }
  finally {
    parsingUrl.value = false
  }
}

async function handleSubmit() {
  if (!form.title.trim()) {
    err.value = 'Введи назву товару або бажання'
    return
  }
  saving.value = true
  err.value = null
  try {
    await store.saveWishlistItem({
      id: form.id,
      title: form.title.trim(),
      price: Math.max(0, Number(form.price) || 0),
      currency: form.currency,
      url: form.url.trim() || null,
      image_url: form.image_url.trim() || null,
      priority: form.priority,
      note: form.note.trim() || null,
      status: props.item?.status || 'wanted',
    })
    emit('close')
  }
  catch (e: any) {
    err.value = e?.message || 'Не вдалося зберегти товар'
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
            <div class="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <Gift class="w-5 h-5" />
            </div>
            <div>
              <h2 class="font-bold text-base">{{ item ? 'Редагувати бажання' : 'Додати у віш-ліст' }}</h2>
              <p class="text-xs text-slate-500 dark:text-zinc-400">За посиланням або вручну</p>
            </div>
          </div>
          <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="$emit('close')">
            <X class="w-5 h-5" />
          </button>
        </div>

        <form class="space-y-3.5" @submit.prevent="handleSubmit">
          <!-- URL + Parse -->
          <div>
            <label class="block text-xs text-slate-500 mb-1">Посилання на товар (необов'язково)</label>
            <div class="flex gap-2">
              <input
                v-model="form.url"
                type="url"
                placeholder="https://rozetka.com.ua/..."
                class="input-base flex-1"
              >
              <button
                type="button"
                class="btn-secondary shrink-0 px-3 text-xs"
                :disabled="!form.url.trim() || parsingUrl"
                @click="parseProductUrl"
              >
                <Loader2 v-if="parsingUrl" class="w-4 h-4 animate-spin" />
                <Download v-else class="w-4 h-4 text-emerald-500" />
                <span>Підтягнути</span>
              </button>
            </div>
            <p v-if="parseNotice" class="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
              {{ parseNotice }}
            </p>
          </div>

          <div v-if="form.image_url" class="flex items-center gap-3 p-2 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/70 dark:border-zinc-800">
            <img :src="form.image_url" alt="" class="w-12 h-12 rounded-lg object-cover bg-white shrink-0">
            <span class="text-[11px] text-slate-500 truncate flex-1">Прев'ю зображення підтягнуто</span>
            <button type="button" class="text-[11px] text-rose-500" @click="form.image_url = ''">Прибрати</button>
          </div>

          <div>
            <label class="block text-xs text-slate-500 mb-1">Назва товару</label>
            <input v-model="form.title" type="text" required placeholder="Напр. Навушники, куртка, кавомолка..." class="input-base">
          </div>

          <div class="grid grid-cols-3 gap-2.5">
            <div class="col-span-2">
              <label class="block text-xs text-slate-500 mb-1">Ціна</label>
              <input v-model.number="form.price" type="number" min="0" step="0.01" required class="input-base">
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
            <label class="block text-xs text-slate-500 mb-1.5">Наскільки сильно хочеться</label>
            <div class="grid grid-cols-3 gap-1.5 text-xs">
              <button
                v-for="p in ([
                  { k: 'high', l: '🔥 Дуже' },
                  { k: 'medium', l: '⭐ Середньо' },
                  { k: 'low', l: '💭 Колись' },
                ] as const)"
                :key="p.k"
                type="button"
                class="py-2 rounded-xl border font-medium transition"
                :class="form.priority === p.k ? 'bg-purple-600 text-white border-purple-600' : 'border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300'"
                @click="form.priority = p.k"
              >
                {{ p.l }}
              </button>
            </div>
          </div>

          <div>
            <label class="block text-xs text-slate-500 mb-1">Коментар</label>
            <input v-model="form.note" type="text" placeholder="Колір, розмір, навіщо потрібно..." class="input-base">
          </div>

          <p v-if="err" class="text-xs text-rose-500">{{ err }}</p>

          <button type="submit" class="btn-primary w-full py-2.5" :disabled="saving">
            {{ saving ? 'Зберігаю...' : 'Зберегти у віш-ліст' }}
          </button>
        </form>
      </div>
    </div>
  </Teleport>
</template>
