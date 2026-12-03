export function useQuickModal() {
  const isCashModalOpen = useState<boolean>('finka-quick-cash-open', () => false)

  function openQuickCash() {
    isCashModalOpen.value = true
  }

  function closeQuickCash() {
    isCashModalOpen.value = false
  }

  return {
    isCashModalOpen,
    openQuickCash,
    closeQuickCash,
  }
}
