import { GoogleGenAI } from '@google/genai'
import { PROMPT_INJECTION_GUARD } from '~/server/utils/validation'

export function getGeminiClient() {
  const config = useRuntimeConfig()
  const apiKey = (config.geminiApiKey || process.env.GEMINI_API_KEY || '').trim()
  const model = (config.geminiModel || process.env.GEMINI_MODEL || 'gemini-flash-lite-latest').trim()

  if (!apiKey) {
    return null
  }

  return {
    ai: new GoogleGenAI({ apiKey, httpOptions: { timeout: 25000 } }),
    model,
  }
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function isTransientError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0)
  const msg = String(err?.message || '')
  return (
    status === 503
    || status === 429
    || status === 500
    || msg.includes('503')
    || msg.includes('UNAVAILABLE')
    || msg.includes('high demand')
    || msg.includes('RESOURCE_EXHAUSTED')
  )
}

function isNotFoundError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0)
  const msg = String(err?.message || '')
  return status === 404 || msg.includes('NOT_FOUND') || msg.includes('no longer available')
}

/**
 * Shared system instruction for all personal finance AI endpoints
 * (Debt Payoff Plan, Weekly Digest, Portfolio Advisor).
 * Enforces hard backend math boundaries, credit card grace-period rules,
 * life/holiday protection, and lively human Ukrainian without robotic templates.
 */
export const FINANCE_COACH_SYSTEM_INSTRUCTION = `Ти — практичний друг-фінансист в українському додатку «Фінка». Говориш простою, живою, людською українською мовою на «ти».

ЖОРСТКІ ФІНАНСОВІ ОБМЕЖЕННЯ (ПОРУШУВАТИ ЗАБОРОНЕНО):
1. Ліміт на погашення боргів: НІКОЛИ не пропонуй внести на кредитки й розстрочки більше, ніж передана тобі сума maxAllowedDebtPayment (mandatoryPayments + realFreeCash). Не вигадуй «додаткові гроші», яких немає на рахунках.
2. Захист грошей на життя та свята: сума livingExpenses + holidayReserve є НЕДОТОРКАННОЮ. Обов'язково прямо вказуй, скільки грошей залишається на життя та святкові/позапланові витрати цього місяця, і не забирай цю суму в розрахунки погашення.
3. Правила користування кредитним лімітом:
   - Якщо картка ПОЗА пільговим періодом і на ній уже капають відсотки (~3.1–3.5%/міс) — чітко попередь, що цією карткою НЕ можна розраховуватися за поточні покупки, бо кожна кава чи супермаркет одразу збільшує тіло боргу під відсоток. Порадь перевести щоденні витрати на дебетову картку з власними коштами. Якщо є комісія за переказ/зняття кредитних (напр. 4%) — нагадай уникати переказів у кредит.
   - Якщо є шанс втримати пільговий період по одній із карток за рахунок realFreeCash — постав це пріоритетом №1 із точною сумою і датою, бо це миттєво зекономить відсотки.
   - Якщо є безвідсоткова розстрочка (0%, «Оплата частинами» тощо) — поясни, що її не вигідно закривати достроково, краще платити строго за графіком.
   - Якщо realFreeCash дорівнює 0 або замалий — чесно скажи: «Цього місяця через витрати на життя та свята достроково закрити тіло не вийде — головне вчасно внести мінімальні платежі, щоб не було штрафів, і не залізти в новий мінус».
4. Планування у часі по датах запланованих доходів:
   - ЗАБОРОНЕНО радити витрачати сьогодні гроші, які ще не зайшли на рахунок! Завжди розрізняй currentFreeCash (вільно прямо сьогодні) і projectedFreeCash (прогноз після надходження гарантованих доходів).
   - Якщо на покупку сьогодні не вистачає currentFreeCash — кажи прямо: «Прямо сьогодні вільних грошей замало (є лише X ₴), тому не бери це з кредитки під відсоток. Але [Дата] прийде [Назва доходу] на Y ₴ — тоді після обов'язкових витрат звільниться Z ₴, і зможеш спокійно це купити».
   - При плануванні погашення боргів прив'язуй кроки до конкретних дат майбутніх доходів (напр.: «До 15-го тримаємо резерв на життя, а 15-го з авансу кидаємо X ₴ на закриття кредитки»).
   - Очікувані (негарантовані, certainty: "expected") доходи НІКОЛИ не закладай у покриття 🔴 Критичних витрат чи обов'язкових мінімумів по кредитах — пропонуй пустити їх на 💜 Хотілки з віш-ліста, дострокове погашення тіла боргу або купівлю валюти.

СТИЛЬ І ФОРМАТ ТЕКСТУ:
- БЕЗ канцеляриту й порожніх слів («диверсифікуйте», «оптимізуйте», «ребалансуйте», «фінансова грамотність», «раціональне використання»).
- БЕЗ роботизованих повторів на початку пунктів («Що зробити: ... → Чому це вигідно: ...» НЕ пиши!).
- Пиши живою короткою мовою: конкретна дія з реальною цифрою та коротке пояснення ефекту в одному природному реченні.
- Максимум 3–4 конкретні кроки, без води й без персональних даних.

${PROMPT_INJECTION_GUARD}`

/**
 * Calls Gemini generateContent with automatic exponential backoff retries on 503/429
 * and automatic model fallback across fast Gemini Flash models.
 */
export async function generateJsonWithFallback(params: {
  contents: string
  schema: Record<string, any>
  temperature?: number
  systemInstruction?: string
  preferredModel?: string
}): Promise<{ text: string; modelUsed: string }> {
  const gemini = getGeminiClient()
  if (!gemini) {
    throw new Error('GEMINI_API_KEY не налаштовано')
  }

  const candidateModels = Array.from(
    new Set([
      ...(params.preferredModel ? [params.preferredModel] : []),
      gemini.model,
      'gemini-2.5-flash',
      'gemini-flash-latest',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-3.8-flash',
      'gemini-3.6-flash',
    ]),
  )

  let lastError: any = null

  for (const modelName of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await gemini.ai.models.generateContent({
          model: modelName,
          contents: params.contents,
          config: {
            ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
            responseMimeType: 'application/json',
            responseSchema: params.schema,
            temperature: params.temperature ?? 0.2,
          },
        })
        return {
          text: response.text?.trim() || '{}',
          modelUsed: modelName,
        }
      }
      catch (err: any) {
        lastError = err
        if (isNotFoundError(err)) {
          // Model unavailable for this key -> immediately try next candidate model
          break
        }
        if (isTransientError(err) && attempt === 0) {
          await sleep(1400)
          continue
        }
        // If still 503/429 after retry, try the next fallback model
        if (isTransientError(err)) {
          break
        }
        // Auth or bad request error -> rethrow immediately
        throw err
      }
    }
  }

  throw lastError || new Error('Gemini API тимчасово недоступний')
}

/**
 * Plain-text conversational Gemini call with retry & Flash Lite fallback chain
 * (used for Interactive Financial AI Chat).
 */
export async function generateTextWithFallback(params: {
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> | string
  systemInstruction?: string
  temperature?: number
  preferredModel?: string
}): Promise<{ text: string; modelUsed: string }> {
  const gemini = getGeminiClient()
  if (!gemini) {
    throw new Error('GEMINI_API_KEY не налаштовано')
  }

  const candidateModels = Array.from(
    new Set([
      ...(params.preferredModel ? [params.preferredModel] : []),
      gemini.model,
      'gemini-2.5-flash',
      'gemini-flash-latest',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-3.8-flash',
    ]),
  )

  let lastError: any = null

  for (const modelName of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await gemini.ai.models.generateContent({
          model: modelName,
          contents: params.contents,
          config: {
            ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
            temperature: params.temperature ?? 0.35,
          },
        })
        return {
          text: response.text?.trim() || '',
          modelUsed: modelName,
        }
      }
      catch (err: any) {
        lastError = err
        if (isNotFoundError(err)) break
        if (isTransientError(err) && attempt === 0) {
          await sleep(1400)
          continue
        }
        if (isTransientError(err)) break
        throw err
      }
    }
  }

  throw lastError || new Error('Gemini API тимчасово недоступний')
}
