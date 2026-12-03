import type { Category, TransactionType } from '~/types/finance'

let createdCallback: ((cat: Category) => void) | null = null

export function useCategoryModal() {
  const isOpen = useState<boolean>('finka-category-modal-open', () => false)
  const mode = useState<'create' | 'manage'>('finka-category-modal-mode', () => 'create')
  const defaultType = useState<TransactionType>('finka-category-modal-type', () => 'expense')

  function openCreateCategory(type: TransactionType = 'expense', onCreated?: (cat: Category) => void) {
    mode.value = 'create'
    defaultType.value = type === 'transfer' ? 'expense' : type
    createdCallback = onCreated || null
    isOpen.value = true
  }

  function openManageCategories(type: TransactionType = 'expense') {
    mode.value = 'manage'
    defaultType.value = type === 'transfer' ? 'expense' : type
    createdCallback = null
    isOpen.value = true
  }

  function closeCategoryModal() {
    isOpen.value = false
    createdCallback = null
  }

  function notifyCreated(cat: Category) {
    if (createdCallback) {
      createdCallback(cat)
      createdCallback = null
    }
  }

  return {
    isOpen,
    mode,
    defaultType,
    openCreateCategory,
    openManageCategories,
    closeCategoryModal,
    notifyCreated,
  }
}
