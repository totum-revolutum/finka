export interface PiiSanitizeResult {
  sanitizedText: string
  redactedCount: number
  stats: {
    headersRemoved: number
    cards: number
    ibans: number
    phones: number
    emails: number
    taxIds: number
    names: number
  }
}

const SENSITIVE_HEADER_LINE_REGEX = /^\s*(?:клієнт|власник(?:\s+рахунку)?|піб|прізвище|ім['’]я|адреса|телефон|тел\.?|e-?mail|іпн|рнокпп|єдрпоу|паспорт|ідентифікаційний\s+код|договір\s*№|номер\s+рахунку|номер\s+картки|картка\s*№|client|cardholder|account\s+holder|address|tax\s+id)\s*[:|–-]/i

/**
 * Deterministically removes personal identifiable information (PII) from bank statements
 * and transaction descriptions BEFORE any data is sent to Gemini AI.
 * Leaves only dates, amounts, currencies, merchant names, and transaction types ("цифри і що куди").
 */
export function sanitizePiiText(rawText: string): PiiSanitizeResult {
  const stats = {
    headersRemoved: 0,
    cards: 0,
    ibans: 0,
    phones: 0,
    emails: 0,
    taxIds: 0,
    names: 0,
  }

  if (!rawText) {
    return { sanitizedText: '', redactedCount: 0, stats }
  }

  const cleanedLines: string[] = []

  for (const line of rawText.split(/\r?\n/)) {
    // 1. Drop full header lines containing client profile metadata (if the line doesn't look like a transaction row with a date + amount)
    const looksLikeTxRow = /\d{2}[./-]\d{2}[./-]\d{2,4}/.test(line) && /[+-]?\d+[.,]\d{2}/.test(line)
    if (!looksLikeTxRow && SENSITIVE_HEADER_LINE_REGEX.test(line)) {
      stats.headersRemoved++
      continue
    }

    let text = line

    // 2. Ukrainian & international IBANs (e.g. UA123456789012345678901234567)
    text = text.replace(/\bUA\s?\d{2}(?:[\s-]?\d{4,6}){4,6}\b/gi, () => {
      stats.ibans++
      return '[IBAN]'
    })

    // 3. Bank card numbers (full 16-digit or masked like 4441 11** **** 1234, 537541******1234, **** 1234)
    text = text.replace(/\b(?:\d{4}[\s-]?){3}\d{4}\b/g, () => {
      stats.cards++
      return '[КАРТКА]'
    })
    text = text.replace(/\b\d{4,6}[\s-]?[*•xX]{4,8}[\s-]?\d{4}\b/g, () => {
      stats.cards++
      return '[КАРТКА]'
    })
    text = text.replace(/(?:[*•]{4}[\s-]?){1,3}\d{4}\b/g, () => {
      stats.cards++
      return '[КАРТКА]'
    })

    // 4. Emails
    text = text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, () => {
      stats.emails++
      return '[EMAIL]'
    })

    // 5. Ukrainian phone numbers (+380..., 380..., 0XX XXX XX XX)
    text = text.replace(/(?:\+?38\s?)?\(?0\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b/g, () => {
      stats.phones++
      return '[ТЕЛЕФОН]'
    })

    // 6. Tax IDs (ІПН / РНОКПП / ЄДРПОУ — labeled or standalone 10-digit numbers)
    text = text.replace(/\b(?:ІПН|РНОКПП|ЄДРПОУ|ЕДРПОУ|ОКПО|ИНН)\s*[:№#]?\s*\d{8,12}\b/gi, () => {
      stats.taxIds++
      return '[ІПН]'
    })
    text = text.replace(/(?<!\d)\d{10}(?!\d)/g, () => {
      stats.taxIds++
      return '[ID]'
    })

    // 7. Personal names in P2P transfers & FOP / client mentions:
    //    - "Від: Іваненко Іван Іванович" / "Отримувач: Петренко О. В." / "Платник: ..."
    text = text.replace(
      /\b(від|отримувач|платник|переказ\s+(?:від|на|для)|зарахування\s+від|p2p)\s*[:\-]?\s*([А-ЯІЇЄҐ][а-яіїєґ']{2,}(?:\s+[А-ЯІЇЄҐ][а-яіїєґ']{1,}\.?){1,2})/gi,
      (_, prefix) => {
        stats.names++
        return `${prefix} [ФІЗ. ОСОБА]`
      },
    )

    //    - Full 3-word Cyrillic name (Прізвище Ім'я По-батькові)
    text = text.replace(
      /\b[А-ЯІЇЄҐ][а-яіїєґ']{2,}\s+[А-ЯІЇЄҐ][а-яіїєґ']{2,}\s+[А-ЯІЇЄҐ][а-яіїєґ']{3,}(?:ович|евич|ійович|івна|ївна|овна|евна)\b/g,
      () => {
        stats.names++
        return '[ФІЗ. ОСОБА]'
      },
    )

    //    - Surname + initials (e.g. "Іваненко І. І." or "Іваненко О.В.")
    text = text.replace(
      /\b[А-ЯІЇЄҐ][а-яіїєґ']{2,}\s+[А-ЯІЇЄҐ]\.\s?[А-ЯІЇЄҐ]\./g,
      () => {
        stats.names++
        return '[ФІЗ. ОСОБА]'
      },
    )

    //    - ФОП + personal name ("ФОП Іваненко І. І." -> "ФОП")
    text = text.replace(
      /\b(ФОП|ФЛП)\s+[А-ЯІЇЄҐ][а-яіїєґ']{2,}(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'.]{1,20}){0,2}/gi,
      (_, fop) => {
        stats.names++
        return `${fop} [ПРИХОВАНО]`
      },
    )

    cleanedLines.push(text)
  }

  const redactedCount = stats.headersRemoved
    + stats.cards
    + stats.ibans
    + stats.phones
    + stats.emails
    + stats.taxIds
    + stats.names

  return {
    sanitizedText: cleanedLines.join('\n'),
    redactedCount,
    stats,
  }
}

/**
 * Lightweight scrubber for short merchant/description strings sent to AI analytics.
 */
export function sanitizeShortLabel(label: string): string {
  if (!label) return ''
  return sanitizePiiText(label).sanitizedText.replace(/\s+/g, ' ').trim()
}
