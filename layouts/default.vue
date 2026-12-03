<script setup lang="ts">
import { FileUp, Gift, LogOut, Moon, Sun } from 'lucide-vue-next'

const supabase = useSupabaseClient()
const user = useSupabaseUser()
const store = useFinanceStore()
const { fetchRates } = useRates()
const { isDark, toggleTheme } = useTheme()
const runtimeConfig = useRuntimeConfig()
const isDemoPreview = computed(() => Boolean(runtimeConfig.public.isDemoPreview))

watch(
  user,
  async (u) => {
    if (u || isDemoPreview.value) {
      await Promise.all([store.loadAll(), fetchRates()])
    }
    else {
      store.resetStore()
    }
  },
  { immediate: true },
)

async function handleSignOut() {
  await supabase.auth.signOut()
  store.resetStore()
  await navigateTo('/login')
}
</script>

<template>
  <div class="min-h-[100dvh] flex flex-col lg:flex-row">
    <!-- Desktop Sidebar -->
    <LayoutAppSidebar @sign-out="handleSignOut" />

    <!-- Mobile Sticky Top Bar -->
    <header class="lg:hidden sticky top-0 z-30 pt-safe pb-2.5 px-4 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md border-b border-slate-200/70 dark:border-zinc-800/80">
      <div class="flex items-center justify-between gap-2">
        <NuxtLink to="/" class="flex items-center gap-2.5">
          <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white flex items-center justify-center font-bold text-base shadow-sm">
            ₴
          </div>
          <div>
            <div class="font-bold text-base leading-tight tracking-tight">Фінка</div>
            <div class="text-[11px] text-slate-500 dark:text-zinc-400 leading-tight">
              Фінанси &amp; Інвестиції
            </div>
          </div>
        </NuxtLink>

        <div class="flex items-center gap-1.5">
          <NuxtLink
            to="/wishlist"
            class="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300"
            title="Віш-ліст"
          >
            <Gift class="w-4 h-4" />
            <span>Віш</span>
          </NuxtLink>
          <NuxtLink
            to="/import"
            class="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
            title="Імпорт виписки (PDF / XLSX)"
          >
            <FileUp class="w-4 h-4" />
            <span>Імпорт</span>
          </NuxtLink>
          <button
            type="button"
            class="p-2 rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
            :aria-label="isDark ? 'Світла тема' : 'Темна тема'"
            @click="toggleTheme"
          >
            <Sun v-if="isDark" class="w-4 h-4" />
            <Moon v-else class="w-4 h-4" />
          </button>
          <button
            type="button"
            class="p-2 rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
            title="Вийти"
            @click="handleSignOut"
          >
            <LogOut class="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>

    <!-- Main Workspace -->
    <main class="flex-1 lg:pl-64 pb-nav-safe lg:pb-10">
      <div class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
        <div
          v-if="isDemoPreview"
          class="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <span>Локальний режим перегляду верстки (демо-дані в пам'яті). Додайте ключі Supabase у <code>.env</code> для збереження в БД.</span>
          <NuxtLink to="/login" class="underline font-semibold">Переглянути екран входу →</NuxtLink>
        </div>

        <div
          v-if="store.error.value"
          class="mb-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm flex items-center justify-between gap-3"
        >
          <span>{{ store.error.value }}</span>
          <button type="button" class="underline text-xs font-medium" @click="store.loadAll(true)">
            Повторити
          </button>
        </div>

        <slot />
      </div>
    </main>

    <!-- Mobile Bottom Tab Bar -->
    <LayoutMobileBottomNav />

    <!-- Quick 1-Tap Cash Expense Modal -->
    <TransactionsQuickCashModal />

    <!-- Add / Edit Bank Card or Account Modal -->
    <AccountsAccountFormModal />

    <!-- Add / Manage Custom Categories Modal -->
    <CategoriesCategoryManagerModal />
  </div>
</template>
