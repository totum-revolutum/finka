import type { Account } from '~/types/finance'

let createdCallback: ((acc: Account) => void) | null = null

export function useAccountModal() {
  const isOpen = useState<boolean>('finka-account-modal-open', () => false)
  const editingAccount = useState<Account | null>('finka-account-modal-editing', () => null)

  function openCreateAccount(onCreated?: (acc: Account) => void) {
    editingAccount.value = null
    createdCallback = onCreated || null
    isOpen.value = true
  }

  function openEditAccount(account: Account) {
    editingAccount.value = account
    createdCallback = null
    isOpen.value = true
  }

  function closeAccountModal() {
    isOpen.value = false
    editingAccount.value = null
    createdCallback = null
  }

  function notifyCreated(account: Account) {
    if (createdCallback) {
      createdCallback(account)
      createdCallback = null
    }
  }

  return {
    isOpen,
    editingAccount,
    openCreateAccount,
    openEditAccount,
    closeAccountModal,
    notifyCreated,
  }
}
