<script setup lang="ts">
import {
  ArrowLeftRight,
  CheckCircle2,
  FileText,
  FileUp,
  Info,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
} from 'lucide-vue-next'
import type { ParsedPdfTransaction, ReviewImportRow } from '~/types/finance'
import { resolveTransactionCategory } from '~/utils/categorization'
import { formatMoney } from '~/utils/format'
import { computeTxHashClient } from '~/utils/hash'
import {
  consumeSharedStatementFromCache,
  extractTextFromStatementFile,
  isSupportedStatementFile,
} from '~/utils/pdfParser'
import { sanitizePiiText } from '~/utils/piiMasker'

const route = useRoute()
const supabase = useSupabaseClient<any>()
const user = useSupabaseUser()
const store = useFinanceStore()
const { getRateToUah } = useRates()
const { openCreateAccount } = useAccountModal()
const { openCreateCategory } = useCategoryModal()

const targetAccountId = ref<string>('')
const applyToAccountBalance = ref(true)
const fileInputRef = ref<HTMLInputElement | null>(null)
const dragOver = ref(false)

const step = ref<'upload' | 'parsing' | 'review' | 'done'>('upload')
const statusText = ref('')
const errorMsg = ref<string | null>(null)
const infoBanner = ref<string | null>(null)
const privacySummary = ref<string | null>(null)
const localOnlyMode = ref<boolean>(false)
const parsedByLocalEngine = ref<boolean>(false)
const detectedBankLabel = ref<string>('')
const parsedFileName = ref<string>('')

const reviewRows = ref<ReviewImportRow[]>([])
const saving = ref(false)
const importResult = ref<{ added: number; duplicates: number; rulesSaved: number } | null>(null)

watch(
  () => store.accounts.value,
  (list) => {
    if (!targetAccountId.value && list.length > 0) {
      targetAccountId.value = list[0].id
    }
  },
  { immediate: true },
)

// Handle Web Share Target redirect (?shared=1) from Service Worker
onMounted(async () => {
  await store.loadAll()
  if (route.query.shared === '1') {
    const sharedFile = await consumeSharedStatementFromCache()
    if (sharedFile) {
      await processStatementFile(sharedFile)
    }
  }
})

const duplicateCount = computed(() => reviewRows.value.filter(r => r.isDuplicate).length)
const newCount = computed(() => reviewRows.value.filter(r => !r.isDuplicate).length)
const selectedNewCount = computed(() => reviewRows.value.filter(r => !r.isDuplicate && r.selected).length)

async function handleFileInput(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    await processStatementFile(file)
  }
  input.value = ''
}

async function handleDrop(event: DragEvent) {
  dragOver.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file && isSupportedStatementFile(file)) {
    await processStatementFile(file)
  }
  else {
    errorMsg.value = 'Підтримуються файли у форматах .pdf, .xlsx, .xls або .csv'
  }
}

async function processStatementFile(file: File) {
  errorMsg.value = null
  importResult.value = null
  parsedFileName.value = file.name
  step.value = 'parsing'
  const lowerName = file.name.toLowerCase()
  statusText.value = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')
    ? 'Читаємо Excel-таблицю (.xlsx) прямо у браузері...'
    : lowerName.endsWith('.csv')
      ? 'Читаємо CSV-виписку прямо у браузері...'
      : 'Витягуємо текст із PDF прямо у браузері (pdfjs-dist)...'

  try {
    const extracted = await extractTextFromStatementFile(file)
    if (!extracted.text.trim()) {
      throw new Error('Не вдалося знайти дані у файлі. Перевірте, що виписка не порожня і не є скан-зображенням.')
    }

    const bankLabels: Record<string, string> = {
      monobank: 'Monobank',
      privatbank: 'ПриватБанк',
      pumb: 'ПУМБ',
      sense: 'Sense Bank',
      raiffeisen: 'Райффайзен',
      unknown: 'Український банк',
    }
    detectedBankLabel.value = `${bankLabels[extracted.detectedBank]} · ${extracted.fileFormat.toUpperCase()} (${extracted.unitLabel})`

    // Auto-pick matching bank account if available
    const matchedAcc = store.accounts.value.find(a => a.bank === extracted.detectedBank)
    if (matchedAcc) targetAccountId.value = matchedAcc.id

    await parseTextWithGemini(extracted.text, extracted.detectedBank)
  }
  catch (err: any) {
    errorMsg.value = err?.data?.statusMessage || err?.message || 'Помилка обробки файлу виписки.'
    step.value = 'upload'
  }
}

async function parseTextWithGemini(text: string, bankHint = 'monobank') {
  step.value = 'parsing'
  errorMsg.value = null
  infoBanner.value = null
  privacySummary.value = null

  // Scrub all personal data (ПІБ, номери карток, IBAN, телефони, email, ІПН) strictly in the browser BEFORE sending anything out
  const scrubbed = sanitizePiiText(text)
  privacySummary.value = localOnlyMode.value
    ? '100% локальний режим: дані взагалі не надсилалися в ШІ.'
    : scrubbed.redactedCount > 0
      ? `Захист приватності: ще у браузері приховано ${scrubbed.redactedCount} особистих полів (ПІБ, картки, IBAN, телефони, ІПН). У ШІ передано лише дати, суми та назви операцій.`
      : 'Захист приватності активний: перед відправкою в ШІ перевірено й очищено особисті дані (передано лише цифри та категорії).'

  statusText.value = localOnlyMode.value
    ? 'Розбираємо виписку 100% локально (без ШІ)...'
    : 'Очищено особисті дані. Gemini структурує лише цифри та напрями витрат...'

  try {
    const res = await $fetch<{
      transactions: ParsedPdfTransaction[]
      usedFallback?: boolean
      fallbackNotice?: string
    }>('/api/import/parse', {
      method: 'POST',
      body: {
        text: scrubbed.sanitizedText,
        bankHint,
        localOnly: localOnlyMode.value,
        categories: store.categories.value.map(c => c.name),
      },
    })

    parsedByLocalEngine.value = Boolean(res.usedFallback || localOnlyMode.value)
    if (res.usedFallback && res.fallbackNotice) {
      infoBanner.value = res.fallbackNotice
    }

    if (!res.transactions?.length) {
      throw new Error('Не вдалося розпізнати жодної транзакції у тексті виписки.')
    }

    statusText.value = 'Перевіряємо SHA-256 хеші на дублікати в Supabase...'

    // Compute deterministic SHA-256 hashes client-side
    const hashes = await Promise.all(
      res.transactions.map(t =>
        computeTxHashClient({
          date: t.date,
          amount: t.amount,
          currency: t.currency,
          description: t.description || t.merchant,
        }),
      ),
    )

    // Query existing hashes in Supabase for this user
    const uid = user.value?.id || (user.value as any)?.sub
    const { data: existingRows } = await supabase
      .from('transactions')
      .select('tx_hash')
      .eq('user_id', uid)
      .in('tx_hash', hashes)

    const existingHashSet = new Set<string>((existingRows || []).map((r: any) => r.tx_hash))
    const seenInBatch = new Set<string>()

    reviewRows.value = res.transactions.map((tx, idx) => {
      const hash = hashes[idx]
      const isDuplicate = existingHashSet.has(hash) || seenInBatch.has(hash)
      seenInBatch.add(hash)

      const catMatch = resolveTransactionCategory({
        merchant: tx.merchant,
        description: tx.description,
        type: tx.type,
        suggestedCategory: tx.suggestedCategory,
        rules: store.categoryRules.value,
        categories: store.categories.value,
      })

      const matchedCatObj = store.getCategoryById(catMatch.categoryId)
      const isFallbackCat = !matchedCatObj || matchedCatObj.name.toLowerCase().includes('інш')
      const cleanRule = (tx.suggestedRulePattern || '').trim()
      const hasValidRulePattern = cleanRule.length >= 3 && !/^\d+$/.test(cleanRule) && !cleanRule.startsWith('[')

      return {
        ...tx,
        localId: `${idx}-${hash.slice(0, 8)}`,
        txHash: hash,
        isDuplicate,
        selected: !isDuplicate,
        categoryId: catMatch.categoryId,
        matchedBy: catMatch.matchedBy,
        saveRule: catMatch.matchedBy === 'ai' && tx.type !== 'transfer' && !isFallbackCat && hasValidRulePattern,
        rulePattern: hasValidRulePattern ? cleanRule : tx.merchant,
      }
    })

    step.value = 'review'
  }
  catch (err: any) {
    errorMsg.value = err?.data?.message || err?.data?.statusMessage || err?.message || 'Не вдалося розпізнати виписку через Gemini.'
    step.value = 'upload'
  }
}

function toggleTransferRow(row: ReviewImportRow) {
  row.type = row.type === 'transfer' ? 'expense' : 'transfer'
  if (row.type === 'transfer') {
    const transferCat = store.categories.value.find(c => c.type === 'transfer')
    if (transferCat) row.categoryId = transferCat.id
    row.saveRule = false
  }
}

async function confirmImport() {
  const uid = user.value?.id || (user.value as any)?.sub
  if (!uid) return

  const toSave = reviewRows.value.filter(r => !r.isDuplicate && r.selected)
  saving.value = true
  errorMsg.value = null

  try {
    let added = 0
    const skippedDuplicates = reviewRows.value.filter(r => r.isDuplicate).length

    if (toSave.length > 0) {
      // Re-check existing hashes right before insert so we never hit PostgREST 42P10 on partial unique indexes
      const batchHashes = Array.from(new Set(toSave.map(r => r.txHash)))
      const { data: existingNow } = await supabase
        .from('transactions')
        .select('tx_hash')
        .eq('user_id', uid)
        .in('tx_hash', batchHashes)

      const existingSet = new Set<string>((existingNow || []).map((r: any) => r.tx_hash))
      const seenHashes = new Set<string>()
      const freshRows = toSave.filter((row) => {
        if (existingSet.has(row.txHash) || seenHashes.has(row.txHash)) return false
        seenHashes.add(row.txHash)
        return true
      })

      if (freshRows.length > 0) {
        const payload = freshRows.map((row) => {
          const rate = getRateToUah(row.currency)
          const isoDate = row.date.includes('T') ? new Date(row.date).toISOString() : new Date(`${row.date}T12:00:00`).toISOString()
          return {
            user_id: uid,
            account_id: targetAccountId.value || null,
            category_id: row.categoryId,
            type: row.type,
            amount: row.amount,
            currency: row.currency,
            amount_uah: Number((row.amount * rate).toFixed(2)),
            exchange_rate: rate,
            merchant: row.merchant,
            description: row.description,
            occurred_at: isoDate,
            tx_hash: row.txHash,
            source: 'pdf_import',
            is_demo: false,
          }
        })

        // Insert in chunks of 100 to stay fast and safe
        for (let i = 0; i < payload.length; i += 100) {
          const slice = payload.slice(i, i + 100)
          const { data: inserted, error: insErr } = await supabase
            .from('transactions')
            .insert(slice)
            .select('id')

          if (insErr) throw insErr
          added += inserted?.length ?? slice.length
        }

        // Update target account balance / credit_used if user enabled balance sync
        if (applyToAccountBalance.value && targetAccountId.value) {
          await store.applyBatchMovementsToAccount(
            targetAccountId.value,
            freshRows.map(r => ({ type: r.type, amount: r.amount, currency: r.currency })),
          )
        }
      }
    }

    // Save new AI/user category rules
    let rulesSaved = 0
    const savedPatterns = new Set<string>()
    for (const row of toSave) {
      const pattern = (row.rulePattern || '').trim()
      if (row.saveRule && row.categoryId && pattern && !savedPatterns.has(pattern.toLowerCase())) {
        savedPatterns.add(pattern.toLowerCase())
        await store.upsertCategoryRule(pattern, row.categoryId, row.matchedBy === 'ai' ? 'ai' : 'user')
        rulesSaved++
      }
    }

    await store.loadAll(true)
    importResult.value = {
      added,
      duplicates: skippedDuplicates + Math.max(0, toSave.length - added),
      rulesSaved,
    }
    step.value = 'done'
  }
  catch (err: any) {
    errorMsg.value = err?.message || 'Помилка запису транзакцій у Supabase'
  }
  finally {
    saving.value = false
  }
}

async function testWithSampleMonoText() {
  parsedFileName.value = 'demo-monobank-statement.pdf'
  detectedBankLabel.value = 'Monobank (демо-виписка)'
  const today = new Date().toISOString().slice(0, 10)
  const sampleText = `Виписка по картці Monobank (Універсал Банк) | Валюта: UAH
Дата і час | Деталі операції | MCC | Сума в валюті картки (UAH)
${today} 09:42 | Сільпо супермаркет Київ | 5411 | -1 245.50
${today} 11:15 | Bolt.EU Поїздка | 4121 | -265.00
${today} 13:30 | Кав'ярня Takava Coffee | 5814 | -175.00
${today} 15:00 | Переказ на свою Білу картку | 4829 | -3 000.00
${today} 17:20 | WOG АЗК №14 | 5541 | -1 950.00
${today} 18:05 | Зарахування кешбеку | 0000 | +320.00`
  await parseTextWithGemini(sampleText, 'monobank')
}

function resetFlow() {
  step.value = 'upload'
  reviewRows.value = []
  importResult.value = null
  errorMsg.value = null
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold tracking-tight">Імпорт виписок (PDF, XLSX, CSV)</h1>
        <p class="text-xs sm:text-sm text-slate-500 dark:text-zinc-400">
          Клієнтський парсинг Monobank, ПриватБанк, ПУМБ та інших банків + Gemini категоризація + SHA-256 дедуплікація
        </p>
      </div>
    </div>

    <div
      v-if="errorMsg"
      class="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm"
    >
      {{ errorMsg }}
    </div>

    <div
      v-if="infoBanner"
      class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-xs sm:text-sm"
    >
      {{ infoBanner }}
    </div>

    <div
      v-if="privacySummary && step === 'review'"
      class="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2.5"
    >
      <ShieldCheck class="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
      <span>{{ privacySummary }}</span>
    </div>

    <!-- Step 1: Upload -->
    <div v-if="step === 'upload'" class="space-y-4">
      <div class="card-surface p-5 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div class="flex flex-col sm:flex-row sm:items-end gap-2.5 flex-1 max-w-md">
            <div class="flex-1">
              <label class="block text-xs font-medium text-slate-500 dark:text-zinc-400 mb-1.5">
                Рахунок / картка для імпорту
              </label>
              <select v-model="targetAccountId" class="input-base">
                <option v-for="acc in store.accounts.value" :key="acc.id" :value="acc.id">
                  {{ acc.name }} ({{ acc.currency }})
                </option>
              </select>
            </div>
            <button
              type="button"
              class="btn-secondary shrink-0 text-xs sm:text-sm"
              @click="openCreateAccount((acc) => { targetAccountId = acc.id })"
            >
              <Plus class="w-4 h-4 text-emerald-500" />
              <span>Нова картка</span>
            </button>
          </div>

          <label class="inline-flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 text-xs cursor-pointer">
            <input v-model="localOnlyMode" type="checkbox" class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500">
            <span class="text-slate-700 dark:text-zinc-300 font-medium">Тільки локальний парсер (без ШІ)</span>
          </label>
        </div>

        <div class="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
          <ShieldCheck class="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          <span>
            <strong>Приватність за замовчуванням:</strong> перед будь-яким запитом у ШІ у браузері автоматично вирізаються ПІБ, номери карток, IBAN, ІПН/ЄДРПОУ, телефони, email та імена у переказах — ШІ бачить лише дати, суми та куди пішли кошти.
          </span>
        </div>

        <div
          class="border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition cursor-pointer"
          :class="
            dragOver
              ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20'
              : 'border-slate-300 dark:border-zinc-700 hover:border-emerald-400'
          "
          @click="fileInputRef?.click()"
          @dragover.prevent="dragOver = true"
          @dragleave.prevent="dragOver = false"
          @drop.prevent="handleDrop"
        >
          <input
            ref="fileInputRef"
            type="file"
            accept=".pdf,.xlsx,.xls,.csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
            class="hidden"
            @change="handleFileInput"
          >
          <div class="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3">
            <FileUp class="w-7 h-7" />
          </div>
          <h2 class="font-semibold text-base">Оберіть або перетягніть виписку (.PDF, .XLSX, .XLS, .CSV)</h2>
          <p class="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-md mx-auto">
            PDF та Excel/CSV розбираються локально у вашому браузері. На сервер передається лише очищений текст рядків для Gemini.
          </p>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
          <div class="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
            <Info class="w-4 h-4 text-emerald-500 shrink-0" />
            <span>На смартфоні після встановлення PWA просто натисніть «Поділитися» PDF з Monobank/Приват24 → <strong>Фінка</strong>.</span>
          </div>

          <button
            type="button"
            class="btn-secondary text-xs"
            @click="testWithSampleMonoText"
          >
            <Sparkles class="w-3.5 h-3.5 text-emerald-500" />
            <span>Протестувати на прикладі Monobank</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Step 2: Parsing Loader -->
    <div v-else-if="step === 'parsing'" class="card-surface p-10 text-center space-y-4">
      <Loader2 class="w-10 h-10 mx-auto text-emerald-500 animate-spin" />
      <div>
        <h2 class="font-semibold text-base">Обробка виписки...</h2>
        <p class="text-xs text-slate-500 dark:text-zinc-400 mt-1">{{ statusText }}</p>
      </div>
    </div>

    <!-- Step 3: Review & Confirmation Screen -->
    <div v-else-if="step === 'review'" class="space-y-4">
      <div class="card-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="space-y-0.5">
          <div class="flex items-center gap-2 text-sm font-semibold">
            <FileText class="w-4 h-4 text-emerald-500" />
            <span>{{ parsedFileName }}</span>
            <span class="text-xs font-normal text-slate-500">· {{ detectedBankLabel }}</span>
          </div>
          <div class="text-xs text-slate-500 dark:text-zinc-400">
            Знайдено {{ reviewRows.length }} операцій:
            <strong class="text-emerald-600 dark:text-emerald-400">{{ newCount }} нових</strong>,
            <strong class="text-amber-600 dark:text-amber-400">{{ duplicateCount }} дублікатів (будуть пропущені)</strong>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn-secondary text-xs" @click="openCreateCategory('expense')">
            <Plus class="w-3.5 h-3.5 text-emerald-500" />
            <span>Категорія</span>
          </button>
          <button type="button" class="btn-secondary text-xs" @click="resetFlow">
            Скасувати
          </button>
          <button
            type="button"
            class="btn-primary text-xs sm:text-sm"
            :disabled="saving"
            @click="confirmImport"
          >
            <ShieldCheck class="w-4 h-4" />
            <span>{{ saving ? 'Зберігаю...' : `Імпортувати (${selectedNewCount})` }}</span>
          </button>
        </div>
      </div>

      <div class="card-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <label class="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700 dark:text-zinc-200">
          <input
            v-model="applyToAccountBalance"
            type="checkbox"
            class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          >
          <span>Оновити баланс / борг обраної картки на суму нових операцій</span>
        </label>
        <span class="text-[11px] text-slate-500 dark:text-zinc-400">
          Зніми галочку, якщо баланс картки вже враховує цю виписку
        </span>
      </div>

      <div class="text-[11px] text-slate-500 dark:text-zinc-400 px-1">
        Підказка: галочка <strong>«Запам'ятати»</strong> зберігає правило автокатегоризації (<em>мерчант → категорія</em>), щоб у наступних виписках ця категорія підставлялась автоматично.
      </div>

      <div class="space-y-2.5">
        <div
          v-for="row in reviewRows"
          :key="row.localId"
          class="card-surface p-4 transition"
          :class="row.isDuplicate ? 'opacity-55 bg-slate-50 dark:bg-zinc-900/50' : ''"
        >
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div class="flex items-start gap-3 min-w-0 flex-1">
              <input
                v-model="row.selected"
                type="checkbox"
                :disabled="row.isDuplicate"
                class="mt-1 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              >
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-semibold text-sm">{{ row.merchant }}</span>
                  <span
                    v-if="row.isDuplicate"
                    class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                  >
                    Дублікат (SHA-256)
                  </span>
                  <span
                    v-else-if="row.matchedBy === 'rule'"
                    class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  >
                    За правилом
                  </span>
                  <span
                    v-else-if="parsedByLocalEngine"
                    class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                  >
                    З виписки
                  </span>
                  <span
                    v-else
                    class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                  >
                    Gemini ШІ
                  </span>
                  <span
                    v-if="row.type === 'transfer'"
                    class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                  >
                    Внутрішній переказ
                  </span>
                </div>
                <div class="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  {{ row.date.slice(0, 10) }} · {{ row.description }}
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2.5 lg:justify-end">
              <select
                v-model="row.categoryId"
                :disabled="row.isDuplicate"
                class="rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs"
              >
                <option :value="null">Без категорії</option>
                <option v-for="cat in store.categories.value" :key="cat.id" :value="cat.id">
                  {{ cat.name }}
                </option>
              </select>

              <button
                type="button"
                :disabled="row.isDuplicate"
                class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs transition"
                :class="
                  row.type === 'transfer'
                    ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-zinc-700 text-slate-500 hover:border-indigo-400'
                "
                @click="toggleTransferRow(row)"
              >
                <ArrowLeftRight class="w-3.5 h-3.5" />
                <span>Переказ</span>
              </button>

              <label
                v-if="!row.isDuplicate && row.type !== 'transfer'"
                class="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400 cursor-pointer"
                :title="`Запам'ятати правило: «${row.rulePattern}» → обрана категорія (для наступних імпортів)`"
              >
                <input v-model="row.saveRule" type="checkbox" class="rounded border-slate-300 text-emerald-600">
                <span>Запам'ятати</span>
              </label>

              <div
                class="font-bold text-sm tabular-nums min-w-[88px] text-right"
                :class="
                  row.type === 'income'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : row.type === 'transfer'
                      ? 'text-indigo-500'
                      : ''
                "
              >
                {{ row.type === 'income' ? '+' : row.type === 'expense' ? '−' : '' }}{{ formatMoney(row.amount, row.currency, { decimals: 2 }) }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Step 4: Done -->
    <div v-else-if="step === 'done' && importResult" class="card-surface p-8 text-center space-y-4">
      <div class="w-14 h-14 mx-auto rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
        <CheckCircle2 class="w-8 h-8" />
      </div>
      <div class="space-y-1">
        <h2 class="text-lg font-bold">
          Додано {{ importResult.added }} нових, пропущено {{ importResult.duplicates }} дублікатів
        </h2>
        <p class="text-xs text-slate-500 dark:text-zinc-400">
          Збережено нових правил автокатегоризації: {{ importResult.rulesSaved }}
        </p>
      </div>
      <div class="flex items-center justify-center gap-3 pt-2">
        <button type="button" class="btn-secondary" @click="resetFlow">
          Завантажити ще PDF
        </button>
        <NuxtLink to="/transactions" class="btn-primary">
          Перейти до транзакцій
        </NuxtLink>
      </div>
    </div>
  </div>
</template>
