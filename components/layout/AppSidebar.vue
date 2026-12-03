<script setup lang="ts">
import {
  ArrowLeftRight,
  Briefcase,
  CalendarClock,
  FileUp,
  Gift,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  Sparkles,
  Sun,
} from 'lucide-vue-next'

defineEmits<{
  (e: 'sign-out'): void
}>()

const route = useRoute()
const user = useSupabaseUser()
const { isDark, toggleTheme } = useTheme()
const { openQuickCash } = useQuickModal()

const navItems = [
  { to: '/', label: 'Огляд', icon: LayoutDashboard },
  { to: '/plan', label: 'План на місяць', icon: ListChecks },
  { to: '/wishlist', label: 'Віш-ліст', icon: Gift },
  { to: '/chat', label: 'ШІ-чат', icon: MessageCircle },
  { to: '/transactions', label: 'Транзакції', icon: ArrowLeftRight },
  { to: '/debts', label: 'Борги та оплати', icon: CalendarClock },
  { to: '/import', label: 'Імпорт виписок', icon: FileUp },
  { to: '/weekly', label: 'Тиждень ШІ', icon: Sparkles },
  { to: '/portfolio', label: 'Портфель', icon: Briefcase },
]

function isActive(path: string) {
  return path === '/' ? route.path === '/' : route.path.startsWith(path)
}
</script>

<template>
  <aside class="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 z-30">
    <div class="p-5 flex items-center gap-3">
      <div class="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white flex items-center justify-center font-bold text-xl shadow-md shadow-emerald-600/20">
        ₴
      </div>
      <div>
        <div class="font-bold text-lg tracking-tight leading-none">Фінка</div>
        <div class="text-xs text-slate-500 dark:text-zinc-400 mt-1">Фінанси та Інвестиції</div>
      </div>
    </div>

    <div class="px-4 mb-3">
      <button
        type="button"
        class="btn-primary w-full justify-center py-2.5"
        @click="openQuickCash"
      >
        <Plus class="w-4 h-4" />
        <span>Швидка витрата</span>
      </button>
    </div>

    <nav class="flex-1 px-3 space-y-1">
      <NuxtLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        class="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition"
        :class="
          isActive(item.to)
            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
            : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800/70 hover:text-slate-900 dark:hover:text-zinc-100'
        "
      >
        <component :is="item.icon" class="w-[18px] h-[18px]" />
        <span>{{ item.label }}</span>
      </NuxtLink>
    </nav>

    <div class="p-4 border-t border-slate-200 dark:border-zinc-800 space-y-3">
      <button
        type="button"
        class="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 bg-slate-100/80 dark:bg-zinc-800/80 hover:bg-slate-200/80 dark:hover:bg-zinc-700/80 transition"
        @click="toggleTheme"
      >
        <span>{{ isDark ? 'Темна тема' : 'Світла тема' }}</span>
        <Sun v-if="isDark" class="w-4 h-4 text-amber-400" />
        <Moon v-else class="w-4 h-4 text-indigo-500" />
      </button>

      <div class="flex items-center justify-between gap-2 px-1">
        <div class="min-w-0">
          <div class="text-xs font-medium truncate text-slate-800 dark:text-zinc-200">
            {{ user?.email || 'Користувач' }}
          </div>
          <div class="text-[11px] text-emerald-600 dark:text-emerald-400">Сесія активна</div>
        </div>
        <button
          type="button"
          class="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
          title="Вийти з акаунта"
          @click="$emit('sign-out')"
        >
          <LogOut class="w-4 h-4" />
        </button>
      </div>
    </div>
  </aside>
</template>
