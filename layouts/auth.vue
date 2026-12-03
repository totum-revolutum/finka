<script setup lang="ts">
import { Moon, Sun } from 'lucide-vue-next'

const { isDark, toggleTheme } = useTheme()
</script>

<template>
  <div class="min-h-[100dvh] flex flex-col justify-between px-4 pt-safe pb-safe bg-gradient-to-b from-emerald-50/70 via-slate-50 to-slate-100 dark:from-emerald-950/30 dark:via-zinc-950 dark:to-zinc-950">
    <header class="flex items-center justify-end max-w-md w-full mx-auto py-3">
      <button
        type="button"
        class="p-2.5 rounded-xl bg-white/80 dark:bg-zinc-900/80 border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300"
        :aria-label="isDark ? 'Світла тема' : 'Темна тема'"
        @click="toggleTheme"
      >
        <Sun v-if="isDark" class="w-5 h-5" />
        <Moon v-else class="w-5 h-5" />
      </button>
    </header>

    <main class="flex-1 flex items-center justify-center py-6">
      <slot />
    </main>

    <footer class="text-center text-xs text-slate-400 dark:text-zinc-600 pb-4">
      Фінка PWA · Ваші дані захищено Row Level Security (Supabase)
    </footer>
  </div>
</template>
