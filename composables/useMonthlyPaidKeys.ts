const STORAGE_KEY = 'finka-debts-paid-v1'

export function useMonthlyPaidKeys() {
  const paidKeysByMonth = useState<Record<string, string[]>>('finka-monthly-paid-keys', () => ({}))
  const hydrated = useState<boolean>('finka-monthly-paid-keys-hydrated', () => false)

  function hydrateFromStorage() {
    if (!import.meta.client || hydrated.value) return
    hydrated.value = true
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') {
          paidKeysByMonth.value = parsed
        }
      }
    }
    catch {
      // ignore storage errors
    }
  }

  function persist() {
    if (!import.meta.client) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(paidKeysByMonth.value))
    }
    catch {
      // ignore storage errors
    }
  }

  if (import.meta.client) {
    hydrateFromStorage()
  }

  onMounted(() => {
    hydrateFromStorage()
  })

  function getPaidSet(monthKey: string): Set<string> {
    return new Set<string>(paidKeysByMonth.value[monthKey] || [])
  }

  function isKeyPaid(monthKey: string, key: string): boolean {
    return (paidKeysByMonth.value[monthKey] || []).includes(key)
  }

  function toggleKeyPaid(monthKey: string, key: string) {
    const next = new Set(paidKeysByMonth.value[monthKey] || [])
    if (next.has(key)) {
      next.delete(key)
    }
    else {
      next.add(key)
    }
    paidKeysByMonth.value = {
      ...paidKeysByMonth.value,
      [monthKey]: Array.from(next),
    }
    persist()
  }

  function markKeyPaid(monthKey: string, key: string) {
    const next = new Set(paidKeysByMonth.value[monthKey] || [])
    if (next.has(key)) return
    next.add(key)
    paidKeysByMonth.value = {
      ...paidKeysByMonth.value,
      [monthKey]: Array.from(next),
    }
    persist()
  }

  return {
    paidKeysByMonth,
    getPaidSet,
    isKeyPaid,
    toggleKeyPaid,
    markKeyPaid,
  }
}
