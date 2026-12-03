<script setup lang="ts">
import {
  ArrowLeftRight,
  Briefcase,
  CalendarClock,
  FileUp,
  Gift,
  LayoutDashboard,
  ListChecks,
  Menu,
  MessageCircle,
  Plus,
  Sparkles,
  X,
} from 'lucide-vue-next'

const route = useRoute()
const { openQuickCash } = useQuickModal()
const moreOpen = ref(false)

const moreItems = [
  { to: '/wishlist', label: 'Віш-ліст', desc: 'Бажані покупки', icon: Gift, color: 'text-purple-500 bg-purple-500/15' },
  { to: '/transactions', label: 'Транзакції', desc: 'Історія і фільтри', icon: ArrowLeftRight, color: 'text-blue-500 bg-blue-500/15' },
  { to: '/debts', label: 'Борги та оплати', desc: 'Кредити, розстрочки', icon: CalendarClock, color: 'text-amber-500 bg-amber-500/15' },
  { to: '/import', label: 'Імпорт виписок', desc: 'PDF, XLSX, CSV', icon: FileUp, color: 'text-emerald-500 bg-emerald-500/15' },
  { to: '/weekly', label: 'Тиждень ШІ', desc: 'Дайджест тижня', icon: Sparkles, color: 'text-pink-500 bg-pink-500/15' },
  { to: '/portfolio', label: 'Портфель', desc: 'Валюта, ОВДП, ETF', icon: Briefcase, color: 'text-cyan-500 bg-cyan-500/15' },
]

function isActive(path: string) {
  return path === '/' ? route.path === '/' : route.path.startsWith(path)
}

const isMoreActive = computed(() =>
  moreItems.some(i => route.path.startsWith(i.to)),
)

watch(() => route.path, () => {
  moreOpen.value = false
})
</script>

<template>
  <nav
    class="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-lg border-t border-slate-200/80 dark:border-zinc-800 pb-safe"
    aria-label="Основна навігація"
  >
    <div class="grid grid-cols-5 items-center max-w-lg mx-auto px-1 pt-1.5">
      <NuxtLink
        to="/"
        class="flex flex-col items-center justify-center min-h-[52px] rounded-xl gap-0.5 text-[11px] font-medium transition"
        :class="isActive('/') ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-zinc-400'"
      >
        <LayoutDashboard class="w-5 h-5" />
        <span>Огляд</span>
      </NuxtLink>

      <NuxtLink
        to="/plan"
        class="flex flex-col items-center justify-center min-h-[52px] rounded-xl gap-0.5 text-[11px] font-medium transition"
        :class="isActive('/plan') ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-zinc-400'"
      >
        <ListChecks class="w-5 h-5" />
        <span>План</span>
      </NuxtLink>

      <div class="flex flex-col items-center justify-center">
        <button
          type="button"
          class="-mt-4 w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white shadow-lg shadow-emerald-600/30 active:scale-95 transition flex items-center justify-center"
          aria-label="Швидка витрата"
          @click="openQuickCash"
        >
          <Plus class="w-6 h-6 stroke-[2.5]" />
        </button>
        <span class="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 mt-0.5">
          Витрата
        </span>
      </div>

      <NuxtLink
        to="/chat"
        class="flex flex-col items-center justify-center min-h-[52px] rounded-xl gap-0.5 text-[11px] font-medium transition"
        :class="isActive('/chat') ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-zinc-400'"
      >
        <MessageCircle class="w-5 h-5" />
        <span>ШІ-чат</span>
      </NuxtLink>

      <button
        type="button"
        class="flex flex-col items-center justify-center min-h-[52px] rounded-xl gap-0.5 text-[11px] font-medium transition"
        :class="isMoreActive || moreOpen ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-zinc-400'"
        @click="moreOpen = !moreOpen"
      >
        <Menu class="w-5 h-5" />
        <span>Меню</span>
      </button>
    </div>
  </nav>

  <!-- Mobile Bottom Sheet Menu for all other sections -->
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition duration-100 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="moreOpen"
        class="lg:hidden fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-sm"
        @click.self="moreOpen = false"
      >
        <div class="w-full bg-white dark:bg-zinc-900 rounded-t-3xl border-t border-slate-200 dark:border-zinc-800 p-5 pb-safe space-y-4 shadow-2xl">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-base">Розділи Фінки</h3>
            <button type="button" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800" @click="moreOpen = false">
              <X class="w-5 h-5" />
            </button>
          </div>

          <div class="grid grid-cols-2 gap-2.5">
            <NuxtLink
              v-for="item in moreItems"
              :key="item.to"
              :to="item.to"
              class="p-3.5 rounded-2xl border border-slate-200/80 dark:border-zinc-800 flex items-center gap-3 active:scale-[0.98] transition"
              :class="isActive(item.to) ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400' : 'bg-slate-50/70 dark:bg-zinc-950/50'"
            >
              <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" :class="item.color">
                <component :is="item.icon" class="w-4 h-4" />
              </div>
              <div class="min-w-0">
                <div class="text-xs font-semibold truncate">{{ item.label }}</div>
                <div class="text-[10px] text-slate-500 dark:text-zinc-400 truncate">{{ item.desc }}</div>
              </div>
            </NuxtLink>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
