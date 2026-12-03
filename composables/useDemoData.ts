export interface DemoSeedResponse {
  addedTransactions: number
  skippedDuplicates: number
  accountsCreated: number
  assetsCreated: number
  rulesCreated: number
  message: string
}

export function useDemoData() {
  const store = useFinanceStore()
  const runtimeConfig = useRuntimeConfig()
  const seeding = useState<boolean>('finka-demo-seeding', () => false)
  const lastBanner = useState<string | null>('finka-demo-banner', () => null)

  async function seedThreeWeeksDemo(): Promise<DemoSeedResponse> {
    if (runtimeConfig.public.isDemoPreview) {
      await store.loadAll(true)
      const res: DemoSeedResponse = {
        addedTransactions: 0,
        skippedDuplicates: store.transactions.value.length,
        accountsCreated: 0,
        assetsCreated: 0,
        rulesCreated: 0,
        message: `Демо-дані за 3 тижні вже активні в режимі перегляду (перевірка дедуплікації: пропущено ${store.transactions.value.length} дублікатів).`,
      }
      lastBanner.value = res.message
      return res
    }
    seeding.value = true
    lastBanner.value = null
    try {
      const result = await $fetch<DemoSeedResponse>('/api/demo/seed', {
        method: 'POST',
      })
      await store.loadAll(true)
      lastBanner.value = result.message
      return result
    }
    finally {
      seeding.value = false
    }
  }

  async function clearDemoData(): Promise<void> {
    if (runtimeConfig.public.isDemoPreview) {
      store.transactions.value = []
      store.assets.value = []
      lastBanner.value = 'Демо-дані очищено (натисніть «Завантажити демо-дані за 3 тижні», щоб повернути їх).'
      return
    }
    seeding.value = true
    lastBanner.value = null
    try {
      await $fetch('/api/demo/clear', { method: 'POST' })
      await store.loadAll(true)
      lastBanner.value = 'Демо-дані видалено.'
    }
    finally {
      seeding.value = false
    }
  }

  return {
    seeding,
    lastBanner,
    seedThreeWeeksDemo,
    clearDemoData,
  }
}
