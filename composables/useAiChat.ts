import type { AiChatMessage } from '~/types/finance'

export function useAiChat() {
  const messages = useState<AiChatMessage[]>('finka-ai-chat-messages', () => [])
  const pendingPrompt = useState<string | null>('finka-ai-chat-pending', () => null)
  const sending = useState<boolean>('finka-ai-chat-sending', () => false)
  const lastSnapshot = useState<{
    ownCashUah: number
    protectedLifeAndHolidayUah: number
    plannedRequiredUah: number
    mandatoryDebtPaymentsUah: number
    realFreeCashUah: number
    currentFreeCashUah: number
    projectedFreeCashUah: number
    upcomingGuaranteedIncomeUah: number
    upcomingExpectedIncomeUah: number
  } | null>('finka-ai-chat-snapshot', () => null)

  async function sendMessage(text: string) {
    const clean = text.trim()
    if (!clean || sending.value) return

    messages.value.push({
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
      createdAt: new Date().toISOString(),
    })

    sending.value = true
    try {
      const historyPayload = messages.value.slice(-12).map(m => ({
        role: m.role,
        content: m.content,
      }))

      let paidKeys: string[] = []
      if (import.meta.client) {
        try {
          const now = new Date()
          const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
          const raw = localStorage.getItem('finka-debts-paid-v1')
          const parsed = raw ? JSON.parse(raw) : null
          if (parsed && Array.isArray(parsed[monthKey])) {
            paidKeys = parsed[monthKey]
          }
        }
        catch {
          // ignore storage errors
        }
      }

      const res = await $fetch<{
        reply: string
        snapshot?: {
          ownCashUah: number
          protectedLifeAndHolidayUah: number
          plannedRequiredUah: number
          mandatoryDebtPaymentsUah: number
          realFreeCashUah: number
          currentFreeCashUah: number
          projectedFreeCashUah: number
          upcomingGuaranteedIncomeUah: number
          upcomingExpectedIncomeUah: number
        }
      }>('/api/ai/chat', {
        method: 'POST',
        body: { messages: historyPayload, paidKeys },
      })

      if (res.snapshot) {
        lastSnapshot.value = res.snapshot
      }

      messages.value.push({
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        createdAt: new Date().toISOString(),
      })
    }
    catch (err: any) {
      messages.value.push({
        id: `e-${Date.now()}`,
        role: 'assistant',
        content: err?.data?.message || err?.message || 'Зараз не вдалося отримати відповідь від ШІ. Спробуй ще раз за кілька секунд.',
        createdAt: new Date().toISOString(),
      })
    }
    finally {
      sending.value = false
    }
  }

  async function askFromAnywhere(question: string) {
    pendingPrompt.value = question
    await navigateTo('/chat')
  }

  function clearChat() {
    messages.value = []
  }

  return {
    messages,
    pendingPrompt,
    sending,
    lastSnapshot,
    sendMessage,
    askFromAnywhere,
    clearChat,
  }
}
