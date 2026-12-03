import { Type } from '@google/genai'
import type { CurrencyCode, ParsedPdfTransaction, TransactionType } from '~/types/finance'
import { requireAuthUser } from '~/server/utils/auth'
import { parseStatementFallback } from '~/server/utils/fallbackParser'
import { generateJsonWithFallback, getGeminiClient } from '~/server/utils/gemini'
import { enforceRateLimit } from '~/server/utils/rateLimit'
import { assertTextLength, PROMPT_INJECTION_GUARD, wrapExternalData } from '~/server/utils/validation'
import { sanitizePiiText, sanitizeShortLabel } from '~/utils/piiMasker'

const MAX_CHUNK_CHARS = 9000

const ALLOWED_CURRENCIES = new Set<CurrencyCode>(['UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT'])
const ALLOWED_TYPES = new Set<TransactionType>(['expense', 'income', 'transfer'])

function splitTextIntoChunks(text: string): string[] {
  if (text.length <= MAX_CHUNK_CHARS) return [text]
  const lines = text.split('\n')
  const chunks: string[] = []
  let current = ''

  for (const line of lines) {
    if ((current.length + line.length + 1) > MAX_CHUNK_CHARS && current.length > 0) {
      chunks.push(current)
      current = line
    }
    else {
      current = current ? `${current}\n${line}` : line
    }
  }
  if (current) chunks.push(current)
  return chunks.slice(0, 8)
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireAuthUser(event)
  enforceRateLimit(event, userId, { bucket: 'import-parse', maxRequests: 8, windowMs: 60_000 })

  const body = await readBody<{
    text?: string
    categories?: string[]
    bankHint?: string
    localOnly?: boolean
  }>(event)

  const rawInput = assertTextLength(body?.text, 'text', { min: 10, max: 180_000 })

  // Defense-in-depth: ALWAYS strip PII (ПІБ, IBAN, card numbers, phones, emails, ІПН) on server before any AI call
  const piiCleaned = sanitizePiiText(rawInput)
  const rawText = piiCleaned.sanitizedText

  // If user chose local-only mode (zero bytes sent to AI), parse strictly with local table parser
  if (body?.localOnly) {
    const localRows = parseStatementFallback(rawText)
    if (localRows.length === 0) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Unprocessable Statement',
        message: 'Локальний парсер не зміг розпізнати структуру цього файлу. Спробуйте режим із ШІ (усі особисті дані все одно приховуються).',
      })
    }
    return {
      transactions: localRows,
      chunksProcessed: 1,
      modelUsed: 'local-table-parser',
      usedFallback: true,
      fallbackNotice: 'Виписку оброблено 100% локально — жодні дані не передавалися в ШІ.',
      redactedCount: piiCleaned.redactedCount,
    }
  }

  const gemini = getGeminiClient()
  if (!gemini) {
    const localRows = parseStatementFallback(rawText)
    if (localRows.length > 0) {
      return {
        transactions: localRows,
        chunksProcessed: 1,
        modelUsed: 'local-table-parser',
        usedFallback: true,
        fallbackNotice: 'GEMINI_API_KEY не налаштовано — використано локальний парсер виписок.',
        redactedCount: piiCleaned.redactedCount,
      }
    }
    throw createError({
      statusCode: 503,
      statusMessage: 'Gemini Not Configured',
      message: 'Не налаштовано GEMINI_API_KEY у змінних середовища. Додайте ключ у .env або Vercel Environment Variables.',
    })
  }

  const categoryList = (Array.isArray(body?.categories) ? body.categories : [])
    .filter(c => typeof c === 'string' && c.trim().length > 0)
    .slice(0, 60)
    .map(c => c.trim().slice(0, 60))
  const bankHint = typeof body?.bankHint === 'string' ? body.bankHint.trim().slice(0, 40) : 'unknown'
  const chunks = splitTextIntoChunks(rawText)

  const schema = {
    type: Type.OBJECT,
    properties: {
      transactions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            date: {
              type: Type.STRING,
              description: 'ISO дата-час транзакції YYYY-MM-DD або YYYY-MM-DDTHH:mm:ss',
            },
            amount: {
              type: Type.NUMBER,
              description: 'Додатна сума транзакції (без знаку мінус)',
            },
            currency: {
              type: Type.STRING,
              description: 'Код валюти: UAH, USD, EUR, GBP, PLN або USDT',
            },
            merchant: {
              type: Type.STRING,
              description: 'Коротка чиста назва мерчанта/отримувача (наприклад: Сільпо, Bolt, WOG, Rozetka)',
            },
            description: {
              type: Type.STRING,
              description: 'Оригінальний або очищений опис операції з виписки',
            },
            type: {
              type: Type.STRING,
              description: 'Тип: expense (витрата), income (дохід/поповнення), transfer (переказ між власними картками/банками/рахунками)',
            },
            suggestedCategory: {
              type: Type.STRING,
              description: 'Найкраща категорія зі списку категорій користувача',
            },
            suggestedRulePattern: {
              type: Type.STRING,
              description: 'Коротке ключове слово для майбутнього правила автокатегоризації (наприклад: Сільпо, Bolt, Netflix)',
            },
          },
          required: ['date', 'amount', 'currency', 'merchant', 'description', 'type', 'suggestedCategory', 'suggestedRulePattern'],
        },
      },
    },
    required: ['transactions'],
  }

  const allParsed: ParsedPdfTransaction[] = []
  let modelUsed = gemini.model
  let usedFallback = false
  let fallbackNotice = ''

  for (const chunk of chunks) {
    const prompt = `Ти фінансовий парсер банківських виписок України (Monobank, ПриватБанк, ПУМБ, Sense Bank, Райффайзен тощо) у форматі PDF, Excel (XLSX/XLS) або CSV.
Витягни ВСІ реальні транзакції з наведеного тексту виписки.

Правила:
1. КОНФІДЕНЦІЙНІСТЬ: ніколи не включай у merchant або description особисті дані (ПІБ людей, номери карток, IBAN, телефони, ІПН, адреси). Залишай лише суть операції (торгову точку / сервіс / «Переказ фіз. особі» / «Внутрішній переказ»).
2. Ігноруй заголовки сторінок/таблиць, підсумкові баланси ("Залишок на початок/кінець", "Всього витрат", номери рахунків, реквізити). У поле merchant НІКОЛИ не пиши дату або рік (напр. "2026") — там має бути назва магазину/сервісу або суть операції.
3. Сума (amount) завжди ДОДАТНЕ число. Якщо у рядку є сума в валюті картки (наприклад UAH) і сума в валюті операції — використовуй суму в валюті картки (зазвичай UAH). Кому як десятковий роздільник (напр. -1 245,50) перетворюй на число 1245.50.
4. Тип (type):
   - "expense": покупки, списання (часто зі знаком мінус або в колонці витрат), комісії, комуналка, доставка;
   - "income": зарплата, зарахування (зі знаком плюс), кешбек, повернення коштів;
   - "transfer": переказ між своїми картками/банками ("На білу картку", "З чорної картки", "На Банку", "Переказ між своїми рахунками", "Поповнення своєї картки").
5. Дата (date): перетворюй українські формати (DD.MM.YYYY, DD.MM.YYYY HH:mm:ss тощо) у формат ISO "YYYY-MM-DD" або "YYYY-MM-DDTHH:mm:ss".
6. КАТЕГОРИЗАЦІЯ (дуже важливо): якщо у виписці є колонка «Категорія» — ОБОВ'ЯЗКОВО враховуй її та підбирай найближчу категорію зі списку користувача:
   - Супермаркети / Продукти → Продукти
   - Кафе / Ресторани / Фастфуд / Доставка їжі → Кафе та ресторани
   - Авто / АЗС / Пальне / Таксі / Транспорт → Транспорт
   - Комунальні / Зв'язок / Поповнення мобільного / Інтернет → Комунальні та зв'язок
   - Аптеки / Медицина / Краса та здоров'я / Спорт → Здоров'я та аптеки
   - Одяг / Взуття / Техніка / Дім / Покупки / Маркетплейси → Покупки та одяг
   - Розваги / Кіно / Ігри / Подорожі → Розваги та дозвілля
   - Цифрові сервіси / Підписки / Хмарні сервіси → Підписки та сервіси
   - Пошта / Доставка → Доставка та пошта
   - Не став «Інші витрати», якщо за описом або банківською категорією зрозуміло, куди це віднести!
7. Доступні категорії користувача: ${categoryList.length ? categoryList.join(', ') : 'Продукти, Кафе та ресторани, Транспорт, Комунальні та зв\'язок, Здоров\'я та аптеки, Покупки та одяг, Розваги та дозвілля, Підписки та сервіси, Доставка та пошта, Інші витрати, Зарплата, Фріланс та підробіток, Кешбек та відсотки, Інший дохід, Внутрішній переказ'}.
8. Підказка банку: ${bankHint}.

Текст виписки:
${wrapExternalData(chunk, MAX_CHUNK_CHARS + 500)}`

    let jsonText = '{}'
    try {
      const res = await generateJsonWithFallback({
        systemInstruction: `Ти структурований парсер банківських виписок. Повертай лише JSON за схемою.\n\n${PROMPT_INJECTION_GUARD}`,
        contents: prompt,
        schema,
        temperature: 0.1,
      })
      jsonText = res.text
      modelUsed = res.modelUsed
    }
    catch (err: any) {
      // If Gemini is temporarily overloaded (503/429), automatically fall back to local deterministic table parser
      const localRows = parseStatementFallback(rawText)
      if (localRows.length > 0) {
        usedFallback = true
        modelUsed = 'local-table-parser'
        fallbackNotice = 'Gemini API тимчасово перевантажений (503) — виписку розпізнано локальним парсером. Перевірте категорії перед збереженням.'
        return {
          transactions: localRows,
          chunksProcessed: 1,
          modelUsed,
          usedFallback,
          fallbackNotice,
        }
      }
      throw createError({
        statusCode: 503,
        statusMessage: 'Gemini API Unavailable',
        message: 'Gemini API тимчасово перевантажений і локальний парсер не знайшов рядків транзакцій. Спробуйте ще раз через 10–20 секунд.',
      })
    }

    let parsed: { transactions?: ParsedPdfTransaction[] } = {}
    try {
      parsed = JSON.parse(jsonText)
    }
    catch {
      continue
    }

    for (const item of parsed.transactions || []) {
      const amount = Math.abs(Number(item.amount))
      if (!amount || Number.isNaN(amount)) continue

      const rawCurrency = (item.currency || 'UAH').toUpperCase() as CurrencyCode
      const currency: CurrencyCode = ALLOWED_CURRENCIES.has(rawCurrency) ? rawCurrency : 'UAH'
      const rawType = (item.type || 'expense').toLowerCase() as TransactionType
      const type: TransactionType = ALLOWED_TYPES.has(rawType) ? rawType : 'expense'

      let isoDate = (item.date || '').trim()
      if (!/^\d{4}-\d{2}-\d{2}/.test(isoDate)) {
        isoDate = new Date().toISOString().slice(0, 10)
      }

      allParsed.push({
        date: isoDate,
        amount: Number(amount.toFixed(2)),
        currency,
        merchant: sanitizeShortLabel(item.merchant || item.description || 'Операція').slice(0, 120),
        description: sanitizeShortLabel(item.description || item.merchant || '').slice(0, 300),
        type,
        suggestedCategory: (item.suggestedCategory || '').trim(),
        suggestedRulePattern: sanitizeShortLabel(item.suggestedRulePattern || item.merchant || '').slice(0, 60),
      })
    }
  }

  return {
    transactions: allParsed,
    chunksProcessed: chunks.length,
    modelUsed,
    usedFallback,
    fallbackNotice,
  }
})
