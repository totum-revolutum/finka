<script setup lang="ts">
import {
  CalendarPlus,
  Check,
  ExternalLink,
  Gift,
  MessageCircle,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-vue-next'
import type { PlannedExpense, PlannedPriority, WishlistItem, WishlistStatus } from '~/types/finance'
import { formatMoney, safeHttpUrl } from '~/utils/format'
import { getPriorityMeta, PLANNED_PRIORITIES } from '~/utils/priorities'

const store = useFinanceStore()
const { toUah } = useRates()
const { askFromAnywhere } = useAiChat()

// Default to 'active' (both 'wanted' and 'planned') so adding to Plan NEVER hides an item from Wishlist!
const statusFilter = ref<'active' | 'all' | WishlistStatus>('active')
const modalOpen = ref(false)
const editingItem = ref<WishlistItem | null>(null)
const notice = ref<string | null>(null)

// Quick schedule-to-month bottom sheet state
const schedulingItem = ref<WishlistItem | null>(null)
const schedulePriority = ref<PlannedPriority>('want')
const scheduleMonth = ref<string>(new Date().toISOString().slice(0, 7))
const scheduling = ref(false)

const currentMonthKey = computed(() => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
})

const nextMonthKey = computed(() => {
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`
})

function formatMonthShortUk(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  if (!y || !m) return monthKey
  return new Intl.DateTimeFormat('uk-UA', { month: 'short', year: 'numeric' }).format(new Date(y, m - 1, 1))
}

function getLinkedPlan(wishlistItemId: string): PlannedExpense | null {
  return store.plannedExpenses.value.find(p => p.wishlist_item_id === wishlistItemId && !p.is_paid) || null
}

// Quick purchase confirmation bottom sheet
const purchasingItem = ref<WishlistItem | null>(null)
const purchaseCreateTx = ref(true)
const purchaseAccountId = ref<string>('')
const purchasing = ref(false)

const statusCounts = computed(() => {
  const list = store.wishlistItems.value
  return {
    active: list.filter(w => w.status !== 'purchased').length,
    wanted: list.filter(w => w.status === 'wanted').length,
    planned: list.filter(w => w.status === 'planned').length,
    purchased: list.filter(w => w.status === 'purchased').length,
    all: list.length,
  }
})

const filtered = computed(() =>
  store.wishlistItems.value.filter((item) => {
    if (statusFilter.value === 'all') return true
    if (statusFilter.value === 'active') return item.status !== 'purchased'
    return item.status === statusFilter.value
  }),
)

const totalWantedUah = computed(() =>
  store.wishlistItems.value
    .filter(w => w.status !== 'purchased')
    .reduce((s, w) => s + toUah(w.price, w.currency), 0),
)

function openCreate() {
  editingItem.value = null
  modalOpen.value = true
}

function openEdit(item: WishlistItem) {
  editingItem.value = item
  modalOpen.value = true
}

function openSchedule(item: WishlistItem) {
  const existing = getLinkedPlan(item.id)
  schedulingItem.value = item
  schedulePriority.value = existing?.priority || (item.priority === 'high' ? 'important' : item.priority === 'low' ? 'optional' : 'want')
  scheduleMonth.value = existing?.month || currentMonthKey.value
}

async function confirmSchedule() {
  if (!schedulingItem.value) return
  scheduling.value = true
  try {
    const prioMeta = getPriorityMeta(schedulePriority.value)
    await store.scheduleWishlistToMonth(schedulingItem.value, schedulePriority.value, scheduleMonth.value)
    notice.value = `«${schedulingItem.value.title}» у плані (${prioMeta.emoji} ${prioMeta.label}, ${formatMonthShortUk(scheduleMonth.value)}) і залишається у віш-лісті!`
    schedulingItem.value = null
  }
  finally {
    scheduling.value = false
  }
}

async function confirmUnschedule() {
  if (!schedulingItem.value) return
  scheduling.value = true
  try {
    await store.unscheduleWishlistFromPlan(schedulingItem.value)
    notice.value = `«${schedulingItem.value.title}» прибрано з плану місяця (залишилось у віш-лісті).`
    schedulingItem.value = null
  }
  finally {
    scheduling.value = false
  }
}

function openPurchase(item: WishlistItem) {
  purchasingItem.value = item
  purchaseCreateTx.value = true
  purchaseAccountId.value = store.accounts.value[0]?.id || ''
}

async function confirmPurchase() {
  if (!purchasingItem.value) return
  purchasing.value = true
  try {
    await store.markWishlistPurchased(purchasingItem.value, purchaseCreateTx.value, purchaseAccountId.value || null)
    notice.value = `«${purchasingItem.value.title}» позначено як куплене!`
    purchasingItem.value = null
  }
  finally {
    purchasing.value = false
  }
}

async function askAiCanBuy(item: WishlistItem) {
  const priceLabel = formatMoney(item.price, item.currency, { decimals: 0 })
  await askFromAnywhere(
    `Чи можу я зараз купити «${item.title}» за ${priceLabel} без шкоди для обов'язкових витрат, свят і кредиток? Якщо зараз не вистачає — що можна перенести або скільки дозбирати?`,
  )
}

const priorityLabel: Record<WishlistItem['priority'], string> = {
  high: '🔥 Дуже хочу',
  medium: '⭐ Середньо',
  low: '💭 Колись',
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold tracking-tight">Віш-ліст</h1>
        <p class="text-xs text-slate-500 dark:text-zinc-400">
          Активних бажань на {{ formatMoney(totalWantedUah, 'UAH', { decimals: 0 }) }} · додавай за посиланням або вручну
        </p>
      </div>

      <div class="flex items-center gap-2">
        <NuxtLink to="/plan" class="btn-secondary text-xs py-2">
          План на місяць →
        </NuxtLink>
        <button type="button" class="btn-primary text-xs py-2" @click="openCreate">
          <Plus class="w-4 h-4" />
          <span>Додати</span>
        </button>
      </div>
    </div>

    <div
      v-if="notice"
      class="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-2"
    >
      <span>{{ notice }}</span>
      <button type="button" class="underline shrink-0" @click="notice = null">OK</button>
    </div>

    <!-- Status Filter Pills -->
    <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
      <button
        v-for="tab in ([
          { k: 'active', l: 'Активні', c: statusCounts.active },
          { k: 'wanted', l: 'Не в плані', c: statusCounts.wanted },
          { k: 'planned', l: 'У плані', c: statusCounts.planned },
          { k: 'purchased', l: 'Куплено', c: statusCounts.purchased },
          { k: 'all', l: 'Усі', c: statusCounts.all },
        ] as const)"
        :key="tab.k"
        type="button"
        class="shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-medium border transition"
        :class="
          statusFilter === tab.k
            ? 'bg-emerald-600 text-white border-emerald-600'
            : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
        "
        @click="statusFilter = tab.k"
      >
        {{ tab.l }} ({{ tab.c }})
      </button>
    </div>

    <!-- Empty State -->
    <div v-if="filtered.length === 0" class="card-surface p-10 text-center space-y-3">
      <Gift class="w-9 h-9 mx-auto text-purple-400" />
      <p class="text-sm text-slate-500 dark:text-zinc-400">У цій вкладці поки порожньо.</p>
      <button type="button" class="btn-primary text-xs" @click="openCreate">
        <Plus class="w-4 h-4" /> Додати перше бажання
      </button>
    </div>

    <!-- Wishlist Grid -->
    <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
      <div
        v-for="item in filtered"
        :key="item.id"
        class="card-surface p-4 flex flex-col justify-between gap-3"
        :class="item.status === 'purchased' ? 'opacity-65' : ''"
      >
        <div class="flex items-start gap-3 min-w-0">
          <img
            v-if="safeHttpUrl(item.image_url)"
            :src="safeHttpUrl(item.image_url)!"
            alt=""
            referrerpolicy="no-referrer"
            class="w-14 h-14 rounded-xl object-cover bg-slate-100 dark:bg-zinc-800 shrink-0"
          >
          <div
            v-else
            class="w-12 h-12 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0"
          >
            <Gift class="w-5 h-5" />
          </div>

          <div class="min-w-0 flex-1">
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-semibold text-sm leading-snug line-clamp-2">{{ item.title }}</h3>
              <div class="flex items-center gap-0.5 shrink-0">
                <a
                  v-if="safeHttpUrl(item.url)"
                  :href="safeHttpUrl(item.url)!"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500"
                  title="Відкрити посилання"
                >
                  <ExternalLink class="w-3.5 h-3.5" />
                </a>
                <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="openEdit(item)">
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button type="button" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-500" @click="store.deleteWishlistItem(item.id)">
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div class="flex items-center gap-2 flex-wrap mt-1">
              <span class="font-bold text-base tabular-nums">
                {{ formatMoney(item.price, item.currency, { decimals: item.currency === 'UAH' ? 0 : 2 }) }}
              </span>
              <span v-if="item.currency !== 'UAH'" class="text-xs text-slate-400 tabular-nums">
                (≈ {{ formatMoney(toUah(item.price, item.currency), 'UAH', { decimals: 0 }) }})
              </span>
              <span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                {{ priorityLabel[item.priority] }}
              </span>
              <span
                v-if="getLinkedPlan(item.id)"
                class="text-[10px] px-2 py-0.5 rounded-full font-semibold"
                :class="getPriorityMeta(getLinkedPlan(item.id)!.priority).badgeClass"
              >
                {{ getPriorityMeta(getLinkedPlan(item.id)!.priority).emoji }}
                {{ getPriorityMeta(getLinkedPlan(item.id)!.priority).label }}
                · {{ formatMonthShortUk(getLinkedPlan(item.id)!.month) }}
              </span>
              <span
                v-else-if="item.status === 'planned'"
                class="text-[10px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 font-semibold"
              >
                У плані місяця
              </span>
              <span
                v-else-if="item.status === 'purchased'"
                class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold"
              >
                Куплено ✓
              </span>
            </div>

            <p v-if="item.note" class="text-xs text-slate-500 dark:text-zinc-400 mt-1 line-clamp-2">
              {{ item.note }}
            </p>
          </div>
        </div>

        <!-- Card Actions -->
        <div v-if="item.status !== 'purchased'" class="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
          <button
            type="button"
            class="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium bg-purple-500/15 hover:bg-purple-500/25 text-purple-700 dark:text-purple-300 transition"
            @click="openSchedule(item)"
          >
            <CalendarPlus class="w-3.5 h-3.5" />
            <span>{{ getLinkedPlan(item.id) ? 'Змінити в плані' : 'У план місяця' }}</span>
          </button>

          <button
            type="button"
            class="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 transition"
            @click="askAiCanBuy(item)"
          >
            <MessageCircle class="w-3.5 h-3.5" />
            <span>Запитати ШІ</span>
          </button>

          <button
            type="button"
            class="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 transition"
            title="Позначити як куплене"
            @click="openPurchase(item)"
          >
            <Check class="w-3.5 h-3.5" />
            <span>Куплено</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Bottom Sheet: Schedule Wishlist Item to Current Month -->
    <Teleport to="body">
      <div
        v-if="schedulingItem"
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
        @click.self="schedulingItem = null"
      >
        <div class="w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 pb-safe space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="font-bold text-sm">
                {{ getLinkedPlan(schedulingItem.id) ? 'Змінити місце в плані' : 'Додати в план місяця' }}
              </h3>
              <p class="text-xs text-slate-500 truncate max-w-[240px]">{{ schedulingItem.title }}</p>
            </div>
            <button type="button" class="p-1.5 rounded-xl text-slate-400" @click="schedulingItem = null">
              <X class="w-5 h-5" />
            </button>
          </div>

          <!-- Month Quick Toggle -->
          <div class="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-800 text-xs font-medium">
            <button
              type="button"
              class="py-1.5 px-2 rounded-lg transition capitalize"
              :class="scheduleMonth === currentMonthKey ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
              @click="scheduleMonth = currentMonthKey"
            >
              Цей ({{ formatMonthShortUk(currentMonthKey) }})
            </button>
            <button
              type="button"
              class="py-1.5 px-2 rounded-lg transition capitalize"
              :class="scheduleMonth === nextMonthKey ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'"
              @click="scheduleMonth = nextMonthKey"
            >
              Наступний ({{ formatMonthShortUk(nextMonthKey) }})
            </button>
          </div>

          <div class="space-y-1.5">
            <button
              v-for="p in PLANNED_PRIORITIES"
              :key="p.key"
              type="button"
              class="w-full text-left px-3 py-2 rounded-xl border text-xs flex items-center justify-between transition"
              :class="schedulePriority === p.key ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 font-semibold' : 'border-slate-200 dark:border-zinc-800'"
              @click="schedulePriority = p.key"
            >
              <span>{{ p.emoji }} {{ p.label }}</span>
              <span class="text-[10px] text-slate-400">{{ p.reducesFreeCash ? 'резервує' : 'із залишку' }}</span>
            </button>
          </div>

          <p class="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
            Товар залишиться у віш-лісті, а якщо не купиш до кінця місяця — автоматично перенесеться на наступний.
          </p>

          <div class="flex items-center gap-2 pt-1">
            <button
              v-if="getLinkedPlan(schedulingItem.id)"
              type="button"
              class="px-3 py-2.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition shrink-0"
              :disabled="scheduling"
              @click="confirmUnschedule"
            >
              Прибрати з плану
            </button>
            <button type="button" class="btn-primary flex-1 py-2.5" :disabled="scheduling" @click="confirmSchedule">
              {{ scheduling ? 'Зберігаю...' : getLinkedPlan(schedulingItem.id) ? 'Оновити в плані' : 'Додати в план' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Bottom Sheet: Mark Purchased (+ optional expense tx) -->
    <Teleport to="body">
      <div
        v-if="purchasingItem"
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
        @click.self="purchasingItem = null"
      >
        <div class="w-full sm:max-w-sm bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 pb-safe space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-sm">Позначити як куплене?</h3>
            <button type="button" class="p-1.5 rounded-xl text-slate-400" @click="purchasingItem = null">
              <X class="w-5 h-5" />
            </button>
          </div>

          <div class="text-xs text-slate-600 dark:text-zinc-300">
            <strong>{{ purchasingItem.title }}</strong> — {{ formatMoney(purchasingItem.price, purchasingItem.currency, { decimals: 0 }) }}
          </div>

          <label class="flex items-center gap-2 text-xs cursor-pointer">
            <input v-model="purchaseCreateTx" type="checkbox" class="rounded border-slate-300 text-emerald-600">
            <span>Також записати витрату в історію транзакцій</span>
          </label>

          <div v-if="purchaseCreateTx">
            <label class="block text-[11px] text-slate-500 mb-1">З якої картки оплачено</label>
            <select v-model="purchaseAccountId" class="input-base text-xs">
              <option v-for="acc in store.accounts.value" :key="acc.id" :value="acc.id">
                {{ acc.name }} ({{ acc.currency }})
              </option>
            </select>
          </div>

          <button type="button" class="btn-primary w-full py-2.5" :disabled="purchasing" @click="confirmPurchase">
            {{ purchasing ? 'Зберігаю...' : 'Підтвердити покупку' }}
          </button>
        </div>
      </div>
    </Teleport>

    <WishlistItemModal :open="modalOpen" :item="editingItem" @close="modalOpen = false" />
  </div>
</template>
