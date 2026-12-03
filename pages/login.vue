<script setup lang="ts">
import { Lock, Mail, Sparkles } from 'lucide-vue-next'

definePageMeta({
  layout: 'auth',
})

const supabase = useSupabaseClient()
const user = useSupabaseUser()
const runtimeConfig = useRuntimeConfig()
const isDemoPreview = computed(() => Boolean(runtimeConfig.public.isDemoPreview))
const disablePublicSignup = computed(() => Boolean(runtimeConfig.public.disablePublicSignup))

const mode = ref<'login' | 'register'>('login')
const email = ref('')
const password = ref('')
const loading = ref(false)
const errorMsg = ref<string | null>(null)
const infoMsg = ref<string | null>(null)

watch(
  user,
  (u) => {
    if (u) {
      navigateTo('/')
    }
  },
  { immediate: true },
)

async function handleAuth() {
  errorMsg.value = null
  infoMsg.value = null

  if (!email.value.trim() || password.value.length < 6) {
    errorMsg.value = 'Введіть email та пароль (мінімум 6 символів).'
    return
  }

  loading.value = true
  try {
    if (mode.value === 'login') {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.value.trim(),
        password: password.value,
      })
      if (error) throw error
      await navigateTo('/')
    }
    else {
      if (disablePublicSignup.value) {
        errorMsg.value = 'Публічна реєстрація вимкнена адміністратором.'
        return
      }
      const { data, error } = await supabase.auth.signUp({
        email: email.value.trim(),
        password: password.value,
      })
      if (error) throw error

      if (data.session) {
        await navigateTo('/')
      }
      else {
        infoMsg.value = 'Акаунт створено! Перевірте пошту для підтвердження email (або вимкніть Confirm Email у налаштуваннях Supabase для миттєвого входу).'
      }
    }
  }
  catch (err: any) {
    const raw = err?.message || ''
    if (raw.toLowerCase().includes('invalid login credentials')) {
      errorMsg.value = 'Невірний email або пароль.'
    }
    else if (raw.toLowerCase().includes('already registered')) {
      errorMsg.value = 'Цей email вже зареєстровано. Перейдіть на вкладку «Увійти».'
    }
    else {
      errorMsg.value = raw || 'Помилка авторизації. Перевірте підключення до Supabase.'
    }
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="w-full max-w-sm card-surface p-6 sm:p-7 space-y-6">
    <div class="text-center space-y-2">
      <div class="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white flex items-center justify-center font-bold text-3xl shadow-lg shadow-emerald-600/25">
        ₴
      </div>
      <h1 class="text-2xl font-bold tracking-tight">Фінка</h1>
      <p class="text-sm text-slate-500 dark:text-zinc-400">
        Особисті фінанси, імпорт PDF та ШІ-аналітика
      </p>
    </div>

    <!-- Simple 2-tab switch (hidden when DISABLE_PUBLIC_SIGNUP=true) -->
    <div v-if="!disablePublicSignup" class="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-zinc-800 text-sm font-medium">
      <button
        type="button"
        class="py-2 rounded-lg transition"
        :class="mode === 'login' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500 dark:text-zinc-400'"
        @click="mode = 'login'; errorMsg = null; infoMsg = null"
      >
        Увійти
      </button>
      <button
        type="button"
        class="py-2 rounded-lg transition"
        :class="mode === 'register' ? 'bg-white dark:bg-zinc-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500 dark:text-zinc-400'"
        @click="mode = 'register'; errorMsg = null; infoMsg = null"
      >
        Реєстрація
      </button>
    </div>

    <form class="space-y-4" @submit.prevent="handleAuth">
      <div>
        <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1.5">Email</label>
        <div class="relative">
          <Mail class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            v-model="email"
            type="email"
            autocomplete="email"
            required
            placeholder="you@example.com"
            class="input-base pl-10"
          >
        </div>
      </div>

      <div>
        <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1.5">Пароль</label>
        <div class="relative">
          <Lock class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            v-model="password"
            type="password"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            required
            minlength="6"
            placeholder="Мінімум 6 символів"
            class="input-base pl-10"
          >
        </div>
      </div>

      <div
        v-if="errorMsg"
        class="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs"
      >
        {{ errorMsg }}
      </div>

      <div
        v-if="infoMsg"
        class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs"
      >
        {{ infoMsg }}
      </div>

      <button type="submit" class="btn-primary w-full py-3" :disabled="loading">
        <Sparkles class="w-4 h-4" />
        <span>
          {{ loading ? 'Зачекайте...' : mode === 'login' ? 'Увійти в акаунт' : 'Створити акаунт' }}
        </span>
      </button>
    </form>

    <NuxtLink
      v-if="isDemoPreview"
      to="/"
      class="btn-secondary w-full justify-center text-xs"
    >
      Відкрити додаток у демо-перегляді верстки →
    </NuxtLink>

    <p class="text-[11px] text-center text-slate-400 dark:text-zinc-500">
      Сесія зберігається на смартфоні автоматично. Після входу можна одразу завантажити демо-дані за 3 тижні.
    </p>
  </div>
</template>
