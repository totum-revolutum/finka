<script setup lang="ts">
import { Loader2, Send, Sparkles, Trash2 } from 'lucide-vue-next'
import { formatMoney } from '~/utils/format'

const { messages, pendingPrompt, sending, lastSnapshot, sendMessage, clearChat } = useAiChat()

const draft = ref('')
const chatScrollRef = ref<HTMLElement | null>(null)

const QUICK_PROMPTS = [
  'Скільки можу безпечно витратити на подарунок прямо зараз?',
  'Коли краще купити мою хотілку з урахуванням майбутньої зарплати?',
  'Як розподілити вільні гроші по датах до кінця місяця?',
  'Чи є гроші закрити щось по кредитці зараз або після найближчого доходу?',
]

function scrollToBottom() {
  nextTick(() => {
    if (chatScrollRef.value) {
      chatScrollRef.value.scrollTop = chatScrollRef.value.scrollHeight
    }
  })
}

watch(
  () => messages.value.length,
  () => scrollToBottom(),
)

onMounted(async () => {
  if (pendingPrompt.value) {
    const q = pendingPrompt.value
    pendingPrompt.value = null
    await sendMessage(q)
  }
  scrollToBottom()
})

async function onSubmit() {
  const text = draft.value.trim()
  if (!text || sending.value) return
  draft.value = ''
  await sendMessage(text)
}
</script>

<template>
  <div class="flex flex-col h-[calc(100dvh-10.5rem)] lg:h-[calc(100dvh-5rem)] max-w-3xl mx-auto">
    <!-- Chat Header -->
    <div class="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-zinc-800 shrink-0">
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
          <Sparkles class="w-5 h-5" />
        </div>
        <div class="min-w-0">
          <h1 class="font-bold text-base sm:text-lg leading-tight truncate">Фінансовий ШІ-чат</h1>
          <p class="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
            Бачить залишок зараз, майбутні доходи, план, віш-ліст і грейс кредиток
          </p>
        </div>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <span
          v-if="lastSnapshot"
          class="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums"
        >
          Зараз вільно: {{ formatMoney(lastSnapshot.currentFreeCashUah ?? lastSnapshot.realFreeCashUah, 'UAH', { decimals: 0 }) }}
        </span>
        <span
          v-if="lastSnapshot"
          class="hidden md:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 tabular-nums"
        >
          Прогноз міс.: {{ formatMoney(lastSnapshot.projectedFreeCashUah ?? lastSnapshot.realFreeCashUah, 'UAH', { decimals: 0 }) }}
        </span>
        <button
          v-if="messages.length > 0"
          type="button"
          class="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-zinc-800"
          title="Очистити чат"
          @click="clearChat"
        >
          <Trash2 class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- Live Snapshot Strip on Mobile -->
    <div
      v-if="lastSnapshot"
      class="sm:hidden flex items-center justify-between gap-2 py-2 px-3 mt-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/50 text-[11px] tabular-nums shrink-0"
    >
      <div>
        <span class="text-slate-600 dark:text-zinc-300">Зараз: </span>
        <strong class="text-emerald-700 dark:text-emerald-300">{{ formatMoney(lastSnapshot.currentFreeCashUah ?? lastSnapshot.realFreeCashUah, 'UAH', { decimals: 0 }) }}</strong>
      </div>
      <div>
        <span class="text-slate-600 dark:text-zinc-300">Прогноз міс.: </span>
        <strong class="text-indigo-700 dark:text-indigo-300">{{ formatMoney(lastSnapshot.projectedFreeCashUah ?? lastSnapshot.realFreeCashUah, 'UAH', { decimals: 0 }) }}</strong>
      </div>
    </div>

    <!-- Messages Area -->
    <div ref="chatScrollRef" class="flex-1 overflow-y-auto py-4 space-y-3 pr-1">
      <!-- Empty State with Quick Prompt Chips -->
      <div v-if="messages.length === 0" class="py-6 space-y-5">
        <div class="text-center space-y-1.5 max-w-md mx-auto">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Sparkles class="w-6 h-6" />
          </div>
          <h2 class="font-bold text-base">Запитай перед покупкою</h2>
          <p class="text-xs text-slate-500 dark:text-zinc-400">
            ШІ рахує відповідь із реальних власних коштів після життя, свят, боргів і важливих планів — і підкаже варіанти без залізання в кредит.
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            v-for="q in QUICK_PROMPTS"
            :key="q"
            type="button"
            class="text-left p-3 rounded-2xl card-surface hover:border-emerald-400 text-xs sm:text-sm text-slate-700 dark:text-zinc-200 transition"
            @click="sendMessage(q)"
          >
            {{ q }}
          </button>
        </div>
      </div>

      <!-- Conversation Turns -->
      <div
        v-for="msg in messages"
        :key="msg.id"
        class="flex"
        :class="msg.role === 'user' ? 'justify-end' : 'justify-start'"
      >
        <div
          class="max-w-[88%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line"
          :class="
            msg.role === 'user'
              ? 'bg-emerald-600 text-white rounded-br-md'
              : 'card-surface text-slate-800 dark:text-zinc-100 rounded-bl-md'
          "
        >
          {{ msg.content }}
        </div>
      </div>

      <div v-if="sending" class="flex justify-start">
        <div class="card-surface rounded-2xl rounded-bl-md px-4 py-3 text-xs text-slate-500 flex items-center gap-2">
          <Loader2 class="w-4 h-4 animate-spin text-emerald-500" />
          <span>Рахую твій реальний залишок і готую варіанти...</span>
        </div>
      </div>
    </div>

    <!-- Input Bar -->
    <form class="pt-2.5 border-t border-slate-200 dark:border-zinc-800 flex items-center gap-2 shrink-0" @submit.prevent="onSubmit">
      <input
        v-model="draft"
        type="text"
        placeholder="Напр. Скільки можу витратити на подарунок подрузі?"
        class="input-base flex-1 py-3"
        :disabled="sending"
      >
      <button
        type="submit"
        class="btn-primary px-4 py-3 shrink-0"
        :disabled="!draft.trim() || sending"
        aria-label="Надіслати"
      >
        <Send class="w-4 h-4" />
      </button>
    </form>
  </div>
</template>
