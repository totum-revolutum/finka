<script setup lang="ts">
definePageMeta({
  layout: 'auth',
})

const user = useSupabaseUser()

watch(
  user,
  (u) => {
    if (u) {
      navigateTo('/')
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="card-surface p-6 max-w-sm w-full text-center space-y-3">
    <div class="w-10 h-10 mx-auto rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
    <h1 class="font-semibold text-base">Підтвердження входу...</h1>
    <p class="text-xs text-slate-500 dark:text-zinc-400">
      Перенаправляємо вас на головний екран Фінки.
    </p>
    <NuxtLink to="/login" class="inline-block text-xs text-emerald-600 underline">
      Повернутися до входу
    </NuxtLink>
  </div>
</template>
