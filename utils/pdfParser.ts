const SHARE_CACHE_NAME = 'finka-share-target-v1'
const SHARED_FILE_KEY = '/__shared-statement'
const LEGACY_SHARED_PDF_KEY = '/__shared-statement.pdf'
const MAX_STATEMENT_FILE_BYTES = 10 * 1024 * 1024 // 10 MB max statement file size
const MAX_EXTRACTED_TEXT_CHARS = 180_000

export interface ExtractedStatementResult {
  text: string
  unitLabel: string // e.g. "3 стор." or "1 арк., 84 рядки"
  fileName: string
  fileFormat: 'pdf' | 'xlsx' | 'csv'
  detectedBank: 'monobank' | 'privatbank' | 'pumb' | 'sense' | 'raiffeisen' | 'unknown'
}

export type ExtractedPdfResult = ExtractedStatementResult

function detectUkrainianBank(text: string): ExtractedStatementResult['detectedBank'] {
  const lower = text.toLowerCase()
  if (lower.includes('monobank') || lower.includes('універсал банк') || lower.includes('universal bank') || lower.includes('монобанк')) {
    return 'monobank'
  }
  if (lower.includes('приватбанк') || lower.includes('privatbank') || lower.includes('приват24') || lower.includes('privat24')) {
    return 'privatbank'
  }
  if (lower.includes('пумб') || lower.includes('pumb')) {
    return 'pumb'
  }
  if (lower.includes('sense') || lower.includes('сенс банк')) {
    return 'sense'
  }
  if (lower.includes('райффайзен') || lower.includes('raiffeisen') || lower.includes('аваль')) {
    return 'raiffeisen'
  }
  return 'unknown'
}

export function isSupportedStatementFile(file: File): boolean {
  if (!file || file.size <= 0 || file.size > MAX_STATEMENT_FILE_BYTES) {
    return false
  }
  const name = (file.name || '').toLowerCase()
  const type = (file.type || '').toLowerCase()
  const allowedExt = name.endsWith('.pdf') || name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv')
  const allowedMime = (
    type === 'application/pdf'
    || type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    || type === 'application/vnd.ms-excel'
    || type === 'text/csv'
    || type === 'application/csv'
    || type === ''
    || type === 'application/octet-stream'
  )
  return allowedExt && allowedMime
}

/**
 * Extracts structured row-preserving text from a PDF file directly in the browser
 * using pdfjs-dist so Vercel serverless memory/body limits are never hit.
 */
export async function extractTextFromPdfFile(file: File): Promise<ExtractedStatementResult> {
  if (!import.meta.client) {
    throw new Error('Парсинг файлів виконується лише в браузері')
  }
  if (file.size > MAX_STATEMENT_FILE_BYTES) {
    throw new Error('Файл занадто великий (максимум 10 МБ).')
  }
  if (file.type && file.type.toLowerCase() !== 'application/pdf' && file.type.toLowerCase() !== 'application/octet-stream') {
    throw new Error('Невірний MIME-тип файлу: очікується application/pdf.')
  }

  const arrayBuffer = await file.arrayBuffer()
  // Verify actual %PDF- magic bytes so renamed scripts/HTML are rejected before parsing
  const headerBytes = new Uint8Array(arrayBuffer.slice(0, 5))
  const headerStr = String.fromCharCode(...headerBytes)
  if (headerStr !== '%PDF-') {
    throw new Error('Файл не є коректним PDF-документом.')
  }

  const [pdfjsLib, workerUrlMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])

  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrlMod.default

  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer })
  const pdf = await loadingTask.promise

  const pageTexts: string[] = []

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum)
    const content = await page.getTextContent()

    const rows = new Map<number, Array<{ x: number; str: string }>>()

    for (const rawItem of content.items) {
      if (!('str' in rawItem) || !rawItem.str.trim()) continue
      const tx = rawItem.transform
      const x = tx[4] ?? 0
      const y = tx[5] ?? 0

      let matchedY: number | null = null
      for (const existingY of rows.keys()) {
        if (Math.abs(existingY - y) <= 3.5) {
          matchedY = existingY
          break
        }
      }
      const bucketKey = matchedY ?? Math.round(y)
      const list = rows.get(bucketKey) || []
      list.push({ x, str: rawItem.str.trim() })
      rows.set(bucketKey, list)
    }

    const sortedLines = Array.from(rows.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([, items]) =>
        items
          .sort((a, b) => a.x - b.x)
          .map(i => i.str)
          .join(' | '),
      )

    pageTexts.push(`--- Сторінка ${pageNum} ---\n${sortedLines.join('\n')}`)
  }

  const fullText = pageTexts.join('\n\n')
  return {
    text: fullText,
    unitLabel: `${pdf.numPages} стор.`,
    fileName: file.name,
    fileFormat: 'pdf',
    detectedBank: detectUkrainianBank(fullText),
  }
}

/**
 * Extracts structured pipe-delimited rows from .xlsx / .xls Excel bank statements
 * directly in the browser using SheetJS (xlsx).
 */
export async function extractTextFromExcelFile(file: File): Promise<ExtractedStatementResult> {
  if (!import.meta.client) {
    throw new Error('Парсинг файлів виконується лише в браузері')
  }

  const XLSX = await import('xlsx')
  const arrayBuffer = await file.arrayBuffer()
  const workbook = XLSX.read(arrayBuffer, {
    type: 'array',
    cellDates: true,
    cellText: false,
  })

  const formatExcelCell = (cell: unknown): string => {
    if (cell == null) return ''
    if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
      const y = cell.getFullYear()
      const m = String(cell.getMonth() + 1).padStart(2, '0')
      const d = String(cell.getDate()).padStart(2, '0')
      const hh = String(cell.getHours()).padStart(2, '0')
      const mm = String(cell.getMinutes()).padStart(2, '0')
      const ss = String(cell.getSeconds()).padStart(2, '0')
      return (hh === '00' && mm === '00' && ss === '00')
        ? `${y}-${m}-${d}`
        : `${y}-${m}-${d} ${hh}:${mm}:${ss}`
    }
    return String(cell).replace(/\s+/g, ' ').trim()
  }

  const sheetBlocks: string[] = []
  let totalRows = 0

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue

    const rows = XLSX.utils.sheet_to_json<Array<unknown>>(sheet, {
      header: 1,
      raw: true,
      defval: '',
      blankrows: false,
    })

    const formattedLines: string[] = []
    for (const row of rows) {
      if (!Array.isArray(row)) continue
      const cleaned = row.map(formatExcelCell)
      if (cleaned.every(c => !c)) continue
      formattedLines.push(cleaned.join(' | '))
    }

    if (formattedLines.length > 0) {
      totalRows += formattedLines.length
      sheetBlocks.push(`--- Аркуш: ${sheetName} ---\n${formattedLines.join('\n')}`)
    }
  }

  const fullText = sheetBlocks.join('\n\n')
  return {
    text: fullText,
    unitLabel: `${workbook.SheetNames.length} арк., ${totalRows} рядк.`,
    fileName: file.name,
    fileFormat: 'xlsx',
    detectedBank: detectUkrainianBank(fullText),
  }
}

/**
 * Extracts text from .csv bank statements (UTF-8 with Windows-1251 fallback for older bank exports).
 */
export async function extractTextFromCsvFile(file: File): Promise<ExtractedStatementResult> {
  const buffer = await file.arrayBuffer()
  let text = new TextDecoder('utf-8', { fatal: false }).decode(buffer)

  // If UTF-8 produced replacement characters, retry as Windows-1251 (common in older Ukrainian exports)
  if (text.includes('\uFFFD')) {
    try {
      text = new TextDecoder('windows-1251').decode(buffer)
    }
    catch {
      // keep utf-8 fallback
    }
  }

  const lines = text
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)

  const fullText = lines.join('\n')
  return {
    text: fullText,
    unitLabel: `${lines.length} рядк.`,
    fileName: file.name,
    fileFormat: 'csv',
    detectedBank: detectUkrainianBank(fullText),
  }
}

/**
 * Unified client-side statement extractor supporting PDF, XLSX, XLS, and CSV.
 */
export async function extractTextFromStatementFile(file: File): Promise<ExtractedStatementResult> {
  if (!isSupportedStatementFile(file)) {
    throw new Error('Підтримуються файли PDF, XLSX, XLS та CSV розміром до 10 МБ.')
  }
  const name = (file.name || '').toLowerCase()
  const type = (file.type || '').toLowerCase()

  let result: ExtractedStatementResult
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || type.includes('spreadsheet') || type.includes('ms-excel')) {
    result = await extractTextFromExcelFile(file)
  }
  else if (name.endsWith('.csv') || type === 'text/csv') {
    result = await extractTextFromCsvFile(file)
  }
  else {
    result = await extractTextFromPdfFile(file)
  }

  return {
    ...result,
    text: result.text.slice(0, MAX_EXTRACTED_TEXT_CHARS),
  }
}

/**
 * Retrieves a statement file (.pdf / .xlsx / .xls / .csv) shared via OS Share menu
 * (Web Share Target API -> Service Worker Cache) and deletes it from cache immediately.
 */
export async function consumeSharedStatementFromCache(): Promise<File | null> {
  if (!import.meta.client || !('caches' in window)) return null

  try {
    const cache = await caches.open(SHARE_CACHE_NAME)
    let keyUsed = SHARED_FILE_KEY
    let response = await cache.match(SHARED_FILE_KEY)

    if (!response) {
      keyUsed = LEGACY_SHARED_PDF_KEY
      response = await cache.match(LEGACY_SHARED_PDF_KEY)
    }
    if (!response) return null

    const blob = await response.blob()
    const rawName = response.headers.get('X-File-Name')
    const fileName = rawName ? decodeURIComponent(rawName) : 'shared-statement.pdf'
    await cache.delete(keyUsed)

    return new File([blob], fileName, { type: blob.type || 'application/octet-stream' })
  }
  catch {
    return null
  }
}

export const consumeSharedPdfFromCache = consumeSharedStatementFromCache
