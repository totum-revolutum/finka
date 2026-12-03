import type { CurrencyCode, ParsedPdfTransaction, TransactionType } from '~/types/finance'

const SKIP_LINE_PATTERNS = [
  'залишок на початок',
  'залишок на кінець',
  'всього витрат',
  'всього надходжень',
  'підсумок',
  'разом за період',
  'виписка по картці',
  'виписка за рахунком',
  'виписка за період',
  '--- сторінка',
  '--- аркуш',
]

const TRANSFER_HINTS = [
  'переказ на свою',
  'переказ між власними',
  'переказ між своїми',
  'на білу картку',
  'з чорної картки',
  'на чорну картку',
  'на банку',
  'з банки',
  'між своїми',
  'власних рахунків',
  'поповнення своєї',
  'переказ між картками',
  'обмін валют',
]

/**
 * Maps Ukrainian bank statement categories (Privat24, Monobank, PUMB, Sense, Raiffeisen)
 * into the app's canonical Ukrainian category names.
 */
const BANK_CATEGORY_MAP: Array<{ match: string[]; target: string }> = [
  { match: ['продукт', 'супермаркет', 'бакалія', 'їжа', 'харчуван', 'grocer'], target: 'Продукти' },
  { match: ['кафе', 'ресторан', 'фастфуд', 'бар', 'кав\'ярн', 'доставка їжі', 'заклад', 'dining'], target: 'Кафе та ресторани' },
  { match: ['транспорт', 'авто', 'азс', 'азк', 'пальне', 'бензин', 'таксі', 'поїздк', 'паркуван', 'залізниц', 'метро', 'квитк', 'проїзд', 'transport', 'fuel'], target: 'Транспорт' },
  { match: ['комунал', 'зв\'язок', 'мобільн', 'інтернет', 'телеком', 'електроенерг', 'газ', 'вода', 'квартплат', 'utility'], target: 'Комунальні та зв\'язок' },
  { match: ['аптек', 'здоров', 'медиц', 'лікар', 'клінік', 'краса', 'спорт', 'фітнес', 'стоматол', 'health', 'pharmacy', 'beauty'], target: 'Здоров\'я та аптеки' },
  { match: ['одяг', 'взуття', 'покупк', 'технік', 'електронік', 'дім', 'ремонт', 'мебл', 'побут', 'зоотовар', 'тварин', 'книг', 'діти', 'іграшк', 'косметик', 'квіт', 'подарунк', 'маркетплейс', 'shop', 'cloth', 'home'], target: 'Покупки та одяг' },
  { match: ['розваг', 'кіно', 'ігри', 'дозвіл', 'подорож', 'готел', 'відпочин', 'театр', 'музик', 'entertain', 'travel'], target: 'Розваги та дозвілля' },
  { match: ['підписк', 'цифров', 'сервіс', 'онлайн-сервіс', 'софт', 'хмарн', 'реклам', 'subscription', 'digital'], target: 'Підписки та сервіси' },
  { match: ['пошт', 'доставк', 'кур\'єр', 'логістик', 'delivery', 'post'], target: 'Доставка та пошта' },
  { match: ['зарплат', 'заробітн', 'аванс', 'salary'], target: 'Зарплата' },
  { match: ['фріланс', 'підробіт', 'гонорар', 'дохід від підприєм'], target: 'Фріланс та підробіток' },
  { match: ['кешбек', 'відсотк', 'бонус', 'дивіденд', 'cashback', 'interest'], target: 'Кешбек та відсотки' },
  { match: ['переказ між своїми', 'власні кошти', 'накопичен', 'банка'], target: 'Внутрішній переказ' },
]

const KEYWORD_CATEGORIES: Array<{ keywords: string[]; category: string; pattern: string }> = [
  { keywords: ['сільпо', 'silpo'], category: 'Продукти', pattern: 'Сільпо' },
  { keywords: ['атб', 'atb'], category: 'Продукти', pattern: 'АТБ' },
  { keywords: ['novus', 'новус'], category: 'Продукти', pattern: 'Novus' },
  { keywords: ['фора', 'fora'], category: 'Продукти', pattern: 'Фора' },
  { keywords: ['varus', 'варус'], category: 'Продукти', pattern: 'Varus' },
  { keywords: ['ашан', 'auchan', 'метро', 'metro', 'велмарт', 'рукавичка', 'близенько', 'таврія', 'супермаркет', 'продукт', 'маркет'], category: 'Продукти', pattern: 'Продукти' },
  { keywords: ['glovo', 'глово', 'bolt food'], category: 'Кафе та ресторани', pattern: 'Glovo' },
  { keywords: ['mcdonald', 'макдональд', 'kfc', 'пузата', 'кава', 'coffee', 'кав\'ярня', 'ресторан', 'кафе', 'піца', 'pizza', 'sushi', 'суші', 'bakery', 'пекарн', 'bistro'], category: 'Кафе та ресторани', pattern: 'Кафе' },
  { keywords: ['wog'], category: 'Транспорт', pattern: 'WOG' },
  { keywords: ['okko', 'окко'], category: 'Транспорт', pattern: 'OKKO' },
  { keywords: ['upg', 'укрнафта', 'бром', 'socar', 'shell', 'азк', 'азс', 'пальне'], category: 'Транспорт', pattern: 'АЗК' },
  { keywords: ['bolt', 'болт'], category: 'Транспорт', pattern: 'Bolt' },
  { keywords: ['uklon', 'уклон', 'uber', 'таксі', 'укрзалізниця', 'метрополітен', 'kyiv digital', 'проїзд', 'парков'], category: 'Транспорт', pattern: 'Транспорт' },
  { keywords: ['аптека', 'apteka', 'анц', 'подорожник', 'доброго дня', 'ліки', 'медичн', 'клініка', 'лабораторія', 'сінево', 'діла', 'спортлайф', 'sportlife'], category: 'Здоров\'я та аптеки', pattern: 'Аптека' },
  { keywords: ['нова пошта', 'nova poshta', 'укрпошта', 'meest', 'доставка'], category: 'Доставка та пошта', pattern: 'Нова Пошта' },
  { keywords: ['netflix', 'spotify', 'youtube', 'apple.com', 'google', 'chatgpt', 'openai', 'claude', 'anthropic', 'telegram', 'megogo', 'sweet.tv', 'patreon', 'github', 'vercel', 'supabase', 'підписк'], category: 'Підписки та сервіси', pattern: 'Підписка' },
  { keywords: ['київстар', 'kyivstar', 'vodafone', 'водафон', 'lifecell', 'yasno', 'комунал', 'водоканал', 'теплоенерго', 'газмережі', 'інтернет', 'triolan', 'lanet', 'volia'], category: 'Комунальні та зв\'язок', pattern: 'Комунальні' },
  { keywords: ['rozetka', 'розетка', 'епіцентр', 'epicentr', 'comfy', 'алло', 'foxtrot', 'фокстрот', 'eva', 'єва', 'aurora', 'аврора', 'zara', 'reserved', 'sinsay', 'makeup', 'prom.ua', 'olx', 'aliexpress', 'temu', 'amazon'], category: 'Покупки та одяг', pattern: 'Покупки' },
  { keywords: ['multiplex', 'кіно', 'steam', 'playstation', 'xbox', 'розваг', 'booking', 'airbnb'], category: 'Розваги та дозвілля', pattern: 'Розваги' },
  { keywords: ['зарплат', 'аванс', 'виплата з/п', 'заробітн'], category: 'Зарплата', pattern: 'Зарплата' },
  { keywords: ['кешбек', 'cashback', 'відсотк', 'бонус'], category: 'Кешбек та відсотки', pattern: 'Кешбек' },
]

function parseUkrainianDate(cell: string): string | null {
  const s = cell.trim()
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/)
  if (iso) {
    return iso[4] ? `${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}` : `${iso[1]}-${iso[2]}-${iso[3]}`
  }

  const dmy = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?/)
  if (dmy) {
    let part1 = Number(dmy[1])
    let part2 = Number(dmy[2])
    let year = dmy[3]
    if (year.length === 2) year = `20${year}`
    if (part2 > 12 && part1 <= 12) {
      const tmp = part1
      part1 = part2
      part2 = tmp
    }
    if (part2 >= 1 && part2 <= 12 && part1 >= 1 && part1 <= 31) {
      const day = String(part1).padStart(2, '0')
      const month = String(part2).padStart(2, '0')
      return dmy[4] ? `${year}-${month}-${day}T${dmy[4].padStart(5, '0')}` : `${year}-${month}-${day}`
    }
  }
  return null
}

function parseAmountCell(cell: string): { value: number; hasExplicitSign: boolean } | null {
  const cleaned = cell
    .replace(/\u00A0/g, ' ')
    .replace(/(UAH|USD|EUR|GBP|PLN|USDT|грн\.?|₴|\$|€)/gi, '')
    .trim()

  if (!cleaned || !/\d/.test(cleaned)) return null
  if (/^\d{4}$/.test(cleaned) || /\d{2}\.\d{2}\.\d{4}/.test(cleaned) || /\d{4}-\d{2}-\d{2}/.test(cleaned) || /\d{4}\*+\d{4}/.test(cleaned)) {
    return null
  }

  const normalized = cleaned
    .replace(/\s+/g, '')
    .replace(/,(?=\d{1,2}$)/, '.')
    .replace(/,/g, '')

  if (!/^[+-]?\d+(?:\.\d{1,4})?$/.test(normalized)) return null
  const num = Number(normalized)
  if (Number.isNaN(num) || num === 0) return null
  return {
    value: num,
    hasExplicitSign: /^[+-]/.test(normalized),
  }
}

function detectCurrency(rowText: string): CurrencyCode {
  const upper = rowText.toUpperCase()
  if (/\bUSD\b|\$/.test(upper)) return 'USD'
  if (/\bEUR\b|€/.test(upper)) return 'EUR'
  if (/\bPLN\b/.test(upper)) return 'PLN'
  if (/\bGBP\b/.test(upper)) return 'GBP'
  if (/\bUSDT\b/.test(upper)) return 'USDT'
  return 'UAH'
}

function mapBankCategory(bankCategoryRaw: string, type: TransactionType): string | null {
  const lower = (bankCategoryRaw || '').toLowerCase().trim()
  if (!lower) return null

  for (const entry of BANK_CATEGORY_MAP) {
    if (entry.match.some(m => lower.includes(m))) {
      // Avoid mapping income to expense category if clearly income, except transfers/cashback/salary
      if (type === 'income' && !['Зарплата', 'Фріланс та підробіток', 'Кешбек та відсотки', 'Внутрішній переказ'].includes(entry.target)) {
        return null
      }
      return entry.target
    }
  }
  return null
}

function inferCategoryAndPattern(params: {
  description: string
  bankCategory: string
  type: TransactionType
}): { category: string; pattern: string } {
  if (params.type === 'transfer') {
    return { category: 'Внутрішній переказ', pattern: '' }
  }

  const lower = `${params.description} ${params.bankCategory}`.toLowerCase()

  // 1. Specific merchant/keyword match first
  for (const rule of KEYWORD_CATEGORIES) {
    if (rule.keywords.some(k => lower.includes(k))) {
      return { category: rule.category, pattern: rule.pattern }
    }
  }

  // 2. Map bank statement's own "Категорія" column into user's categories
  const mappedBankCat = mapBankCategory(params.bankCategory, params.type)
  if (mappedBankCat) {
    return { category: mappedBankCat, pattern: '' }
  }

  if (params.type === 'income') {
    return { category: 'Інший дохід', pattern: '' }
  }
  return { category: 'Інші витрати', pattern: '' }
}

function extractCleanMerchant(description: string, bankCategory: string): string {
  const clean = (description || '')
    .replace(/\[(?:КАРТКА|IBAN|ТЕЛЕФОН|EMAIL|ІПН|ID|ПРИХОВАНО)\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!clean || parseUkrainianDate(clean)) {
    return bankCategory || 'Банківська операція'
  }

  // Split only on strong separators (comma, semicolon, pipe, parenthesis), NOT hyphen inside dates/names
  const primary = clean.split(/[;|(]/)[0].trim()
  return (primary || clean).slice(0, 80)
}

/**
 * Deterministic fallback & local parser for Ukrainian bank statements
 * (PrivatBank, Monobank, PUMB, Sense, CSV, XLSX, PDF).
 */
export function parseStatementFallback(rawText: string): ParsedPdfTransaction[] {
  const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const results: ParsedPdfTransaction[] = []

  let dateCol = -1
  let categoryCol = -1
  let descCol = -1
  let cardAmountCol = -1
  let cardCurrencyCol = -1
  let balanceCol = -1
  let headerLineIdx = -1

  for (let idx = 0; idx < Math.min(lines.length, 30); idx++) {
    const cells = lines[idx].split(/\s*\|\s*|;/).map(c => c.trim().toLowerCase())
    if (cells.length < 3) continue
    const hasDate = cells.some(c => c.includes('дата') || c === 'date')
    const hasAmount = cells.some(c => c.includes('сума') || c.includes('amount') || c.includes('витрат') || c.includes('надходж'))
    if (hasDate && hasAmount) {
      headerLineIdx = idx
      dateCol = cells.findIndex(c => c.includes('дата') || c === 'date')

      categoryCol = cells.findIndex(
        (c, i) => i !== dateCol && (c.includes('категор') || c === 'category'),
      )

      // NEVER match "Дата операції" as description column!
      descCol = cells.findIndex(
        (c, i) =>
          i !== dateCol
          && i !== categoryCol
          && !c.includes('дата')
          && !c.includes('час')
          && !c.includes('сума')
          && !c.includes('валют')
          && !c.includes('баланс')
          && !c.includes('залиш')
          && !c.includes('коміс')
          && (c.includes('опис') || c.includes('детал') || c.includes('признач') || c.includes('коментар') || c.includes('мерчант') || c.includes('назва') || c.includes('description')),
      )

      cardAmountCol = cells.findIndex(
        c => c.includes('сума в валюті карт') || c.includes('сума у валюті карт') || c.includes('сума карт'),
      )
      if (cardAmountCol === -1) {
        cardAmountCol = cells.findIndex(c => (c.includes('сума') || c.includes('amount')) && !c.includes('коміс'))
      }

      cardCurrencyCol = cells.findIndex(
        c => c.includes('валюта карт') || c === 'валюта' || c === 'currency',
      )

      balanceCol = cells.findIndex(c => c.includes('залиш') || c.includes('баланс') || c.includes('balance'))
      break
    }
  }

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    if (lineIdx === headerLineIdx) continue
    const line = lines[lineIdx]
    const lower = line.toLowerCase()
    if (SKIP_LINE_PATTERNS.some(p => lower.includes(p))) continue

    const cells = line.split(/\s*\|\s*|;/).map(c => c.trim())
    if (cells.length < 2) continue

    // 1. Find date
    let isoDate: string | null = null
    let usedDateCol = dateCol
    if (dateCol >= 0 && cells[dateCol]) {
      isoDate = parseUkrainianDate(cells[dateCol])
    }
    if (!isoDate) {
      for (let i = 0; i < Math.min(cells.length, 3); i++) {
        isoDate = parseUkrainianDate(cells[i])
        if (isoDate) {
          usedDateCol = i
          break
        }
      }
    }
    if (!isoDate) continue

    // 2. Find amount
    let signedAmount: number | null = null
    let usedAmountCol = cardAmountCol
    if (cardAmountCol >= 0 && cells[cardAmountCol]) {
      const parsed = parseAmountCell(cells[cardAmountCol])
      if (parsed) signedAmount = parsed.value
    }
    if (signedAmount === null) {
      let fallbackVal: number | null = null
      for (let i = 0; i < cells.length; i++) {
        if (i === usedDateCol || i === descCol || i === categoryCol || i === balanceCol) continue
        const parsed = parseAmountCell(cells[i])
        if (!parsed) continue
        if (parsed.hasExplicitSign) {
          signedAmount = parsed.value
          usedAmountCol = i
          break
        }
        if (fallbackVal === null) {
          fallbackVal = parsed.value
          usedAmountCol = i
        }
      }
      if (signedAmount === null) signedAmount = fallbackVal
    }
    if (signedAmount === null) continue

    // 3. Bank category column (if present in statement)
    const bankCategory = (categoryCol >= 0 && cells[categoryCol]) ? cells[categoryCol].trim() : ''

    // 4. Find description (NEVER pick date/amount/currency/card-placeholder cells!)
    let description = ''
    if (descCol >= 0 && cells[descCol] && !parseUkrainianDate(cells[descCol])) {
      description = cells[descCol]
    }
    else {
      const textCells = cells.filter((c, i) =>
        i !== usedDateCol
        && i !== usedAmountCol
        && i !== categoryCol
        && i !== cardCurrencyCol
        && i !== balanceCol
        && /[a-zа-яіїєґ]/i.test(c)
        && !parseUkrainianDate(c)
        && !/^\[(?:КАРТКА|IBAN|ID|ІПН)\]$/.test(c)
        && !/^(UAH|USD|EUR|GBP|PLN|USDT)$/i.test(c),
      )
      description = textCells.sort((a, b) => b.length - a.length)[0] || bankCategory || 'Банківська операція'
    }

    // 5. Currency: check cardCurrencyCol first, then right next to amount cell, then row
    let currency: CurrencyCode = 'UAH'
    if (cardCurrencyCol >= 0 && cells[cardCurrencyCol]) {
      currency = detectCurrency(cells[cardCurrencyCol])
    }
    else if (usedAmountCol >= 0 && cells[usedAmountCol + 1] && /^(UAH|USD|EUR|GBP|PLN|USDT)$/i.test(cells[usedAmountCol + 1])) {
      currency = detectCurrency(cells[usedAmountCol + 1])
    }
    else if (usedAmountCol >= 0 && cells[usedAmountCol]) {
      currency = detectCurrency(cells[usedAmountCol])
    }
    else {
      currency = detectCurrency(line)
    }

    const descLower = `${description} ${bankCategory}`.toLowerCase()
    let type: TransactionType = signedAmount > 0 ? 'income' : 'expense'
    if (TRANSFER_HINTS.some(h => descLower.includes(h))) {
      type = 'transfer'
    }

    const merchant = extractCleanMerchant(description, bankCategory)
    const { category, pattern } = inferCategoryAndPattern({
      description,
      bankCategory,
      type,
    })

    const fullDesc = bankCategory && !description.toLowerCase().includes(bankCategory.toLowerCase())
      ? `${description} · ${bankCategory}`
      : description

    const isGenericPattern = !pattern && (/^(\[|переказ|операція|\d+$)/i.test(merchant) || merchant.length < 3)

    results.push({
      date: isoDate,
      amount: Number(Math.abs(signedAmount).toFixed(2)),
      currency,
      merchant,
      description: fullDesc.slice(0, 300),
      type,
      suggestedCategory: category,
      suggestedRulePattern: pattern || (isGenericPattern ? '' : merchant.slice(0, 35)),
    })
  }

  return results
}
