import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { Type } from '@google/genai'
import type { CurrencyCode } from '~/types/finance'
import { requireAuthUser } from '~/server/utils/auth'
import { generateJsonWithFallback, getGeminiClient } from '~/server/utils/gemini'
import { enforceRateLimit } from '~/server/utils/rateLimit'
import { PROMPT_INJECTION_GUARD, wrapExternalData } from '~/server/utils/validation'

const ALLOWED_CURRENCIES = new Set<CurrencyCode>(['UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT'])
const MAX_URL_LENGTH = 2048
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024 // 2 MB hard cap
const MAX_REDIRECTS = 3

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some(p => !Number.isInteger(p) || p < 0 || p > 255)) return true
  const [a, b] = parts
  if (a === 0) return true // 0.0.0.0/8
  if (a === 10) return true // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12
  if (a === 192 && b === 168) return true // 192.168.0.0/16
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true
  if (a === 198 && (b === 18 || b === 19)) return true // benchmark
  if (a >= 224) return true // multicast & reserved
  return false
}

function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '')
  const version = isIP(ip)
  if (version === 4) return isPrivateIpv4(ip)
  if (version === 6) {
    if (ip === '::1' || ip === '::' || ip === '0:0:0:0:0:0:0:1') return true
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true // fc00::/7 unique local
    if (/^fe[89ab]/.test(ip)) return true // fe80::/10 link-local
    if (ip.startsWith('ff')) return true // multicast
    // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:169.254.169.254)
    const mappedMatch = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mappedMatch) return isPrivateIpv4(mappedMatch[1])
    return false
  }
  return true
}

function parseSafeExternalUrl(raw: string): URL | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null

  try {
    const u = new URL(trimmed)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (u.username || u.password) return null

    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (
      !host
      || host === 'localhost'
      || host.endsWith('.localhost')
      || host.endsWith('.local')
      || host.endsWith('.internal')
      || host === 'metadata.google.internal'
    ) {
      return null
    }

    // If hostname is an IP literal, validate immediately
    if (isIP(host) !== 0 && isPrivateIp(host)) {
      return null
    }

    return u
  }
  catch {
    return null
  }
}

async function resolveAndVerifyPublicUrl(raw: string): Promise<URL | null> {
  const u = parseSafeExternalUrl(raw)
  if (!u) return null

  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (isIP(host) !== 0) {
    return isPrivateIp(host) ? null : u
  }

  try {
    const records = await lookup(host, { all: true })
    if (!records || records.length === 0) return null
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        return null
      }
    }
    return u
  }
  catch {
    return null
  }
}

async function readResponseWithByteLimit(res: Response, maxBytes: number): Promise<string | null> {
  const cl = Number(res.headers.get('content-length') || 0)
  if (Number.isFinite(cl) && cl > maxBytes) {
    return null
  }

  const reader = res.body?.getReader()
  if (!reader) {
    const text = await res.text()
    return Buffer.byteLength(text, 'utf8') <= maxBytes ? text : null
  }

  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  }
  finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged)
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, '\'')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getMetaContent(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i')
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, 'i')
  const m = html.match(re1) || html.match(re2)
  return m?.[1] ? decodeHtmlEntities(m[1]) : null
}

function extractFromJsonLd(html: string): { title?: string; price?: number; currency?: string; image?: string } {
  const scripts = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
  for (const match of scripts) {
    try {
      const parsed = JSON.parse(match[1].trim())
      const nodes = Array.isArray(parsed) ? parsed : parsed['@graph'] ? parsed['@graph'] : [parsed]
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue
        const typeStr = Array.isArray(node['@type']) ? node['@type'].join(',') : String(node['@type'] || '')
        if (!typeStr.toLowerCase().includes('product')) continue

        const offersRaw = Array.isArray(node.offers) ? node.offers[0] : node.offers
        const rawPrice = offersRaw?.price ?? offersRaw?.lowPrice ?? node.price
        const priceNum = Number(String(rawPrice ?? '').replace(/[^\d.,]/g, '').replace(',', '.'))
        const imgRaw = Array.isArray(node.image) ? node.image[0] : (typeof node.image === 'object' ? node.image?.url : node.image)

        return {
          title: typeof node.name === 'string' ? decodeHtmlEntities(node.name) : undefined,
          price: Number.isFinite(priceNum) && priceNum > 0 ? priceNum : undefined,
          currency: offersRaw?.priceCurrency ? String(offersRaw.priceCurrency).toUpperCase() : undefined,
          image: typeof imgRaw === 'string' ? imgRaw : undefined,
        }
      }
    }
    catch {
      // ignore malformed json-ld block
    }
  }
  return {}
}

function sanitizeImageUrl(raw: string | null | undefined, baseUrl: URL): string | null {
  if (!raw || typeof raw !== 'string') return null
  try {
    const resolved = new URL(raw.trim(), baseUrl)
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null
    if (resolved.toString().length > MAX_URL_LENGTH) return null
    return resolved.toString()
  }
  catch {
    return null
  }
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireAuthUser(event)
  enforceRateLimit(event, userId, { bucket: 'wishlist-parse', maxRequests: 12, windowMs: 60_000 })

  const body = await readBody<{ url?: string }>(event)
  const initialUrl = await resolveAndVerifyPublicUrl(body?.url || '')
  if (!initialUrl) {
    return {
      ok: false,
      blocked: false,
      message: 'Введіть коректне публічне посилання (починається з https://...)',
    }
  }

  let finalUrl = initialUrl
  let html = ''
  try {
    let currentUrl = initialUrl
    let res: Response | null = null

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 5000)

      res = await fetch(currentUrl.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.7',
        },
      }).finally(() => clearTimeout(timer))

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        if (!location || hop === MAX_REDIRECTS) {
          return {
            ok: false,
            blocked: true,
            message: 'Забагато перенаправлень — просто заповни назву та ціну вручну.',
          }
        }
        const nextUrl = await resolveAndVerifyPublicUrl(new URL(location, currentUrl).toString())
        if (!nextUrl) {
          return {
            ok: false,
            blocked: true,
            message: 'Посилання перенаправляє на недоступну адресу — заповни поля вручну.',
          }
        }
        currentUrl = nextUrl
        continue
      }

      finalUrl = currentUrl
      break
    }

    if (!res || !res.ok) {
      return {
        ok: false,
        blocked: true,
        message: 'Сайт обмежив автоматичне зчитування — просто заповни назву та ціну вручну.',
      }
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase()
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return {
        ok: false,
        blocked: true,
        message: 'Посилання не є сторінкою товару — заповни назву та ціну вручну.',
      }
    }

    const rawHtml = await readResponseWithByteLimit(res, MAX_RESPONSE_BYTES)
    if (rawHtml === null) {
      return {
        ok: false,
        blocked: true,
        message: 'Сторінка перевищує ліміт 2 МБ — заповни назву та ціну вручну.',
      }
    }
    html = rawHtml.slice(0, 250_000)
  }
  catch {
    return {
      ok: false,
      blocked: true,
      message: 'Сайт не відповів за 5 секунд або заблокував парсинг — заповни поля вручну.',
    }
  }

  // 1. Structured JSON-LD Product data
  const ld = extractFromJsonLd(html)

  // 2. Fallback to OpenGraph / meta tags / <title>
  const ogTitle = getMetaContent(html, 'og:title') || getMetaContent(html, 'twitter:title')
  const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
  const pageTitle = titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]) : null

  const ogImage = getMetaContent(html, 'og:image') || getMetaContent(html, 'twitter:image')
  const ogPriceRaw = getMetaContent(html, 'product:price:amount')
    || getMetaContent(html, 'og:price:amount')
    || getMetaContent(html, 'price')
  const ogCurrency = getMetaContent(html, 'product:price:currency') || getMetaContent(html, 'og:price:currency')

  let title = ld.title || ogTitle || pageTitle || ''
  let price = ld.price || (ogPriceRaw ? Number(ogPriceRaw.replace(/[^\d.,]/g, '').replace(',', '.')) : 0)
  let currency = (ld.currency || ogCurrency || 'UAH').toUpperCase() as CurrencyCode
  const imageUrl = sanitizeImageUrl(ld.image || ogImage, finalUrl)

  if (!ALLOWED_CURRENCIES.has(currency)) {
    currency = 'UAH'
  }

  // 3. Optional Gemini fallback ONLY if price or clean title is still missing (isolated inside <external_data>)
  if ((!title || !price || !Number.isFinite(price)) && getGeminiClient()) {
    try {
      const visibleSnippet = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 2200)

      if (visibleSnippet.length > 40) {
        const res = await generateJsonWithFallback({
          systemInstruction: `Ти парсер картки товару інтернет-магазину. Повертай лише JSON із назвою товару, числовою ціною та валютою.\n\n${PROMPT_INJECTION_GUARD}`,
          contents: `Витягни назву товару, актуальну ціну (додатне число) та валюту (UAH, USD або EUR) із зовнішнього тексту сторінки.\nДомен: ${finalUrl.hostname}\n${wrapExternalData(`Заголовок: ${title}\nТекст: ${visibleSnippet}`, 2400)}`,
          schema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              price: { type: Type.NUMBER },
              currency: { type: Type.STRING },
            },
            required: ['title', 'price', 'currency'],
          },
          temperature: 0.1,
        })
        const parsed = JSON.parse(res.text || '{}')
        if (!title && parsed.title) title = String(parsed.title).trim()
        if ((!price || !Number.isFinite(price)) && Number.isFinite(Number(parsed.price)) && Number(parsed.price) > 0) {
          price = Number(parsed.price)
        }
        const ccy = String(parsed.currency || '').toUpperCase() as CurrencyCode
        if (ALLOWED_CURRENCIES.has(ccy)) currency = ccy
      }
    }
    catch {
      // silently keep metadata already parsed
    }
  }

  // Detect Cloudflare / bot-check titles
  if (/just a moment|access denied|attention required|captcha|403 forbidden/i.test(title)) {
    return {
      ok: false,
      blocked: true,
      message: 'Сайт увімкнув захист від ботів — просто заповни назву та ціну вручну.',
    }
  }

  return {
    ok: Boolean(title || price),
    blocked: false,
    title: title.slice(0, 140),
    price: Number.isFinite(price) && price > 0 ? Number(price.toFixed(2)) : 0,
    currency,
    imageUrl,
    message: title
      ? (price > 0 ? 'Дані товару підтягнуто!' : 'Назву підтягнуто — вкажи актуальну ціну вручну.')
      : 'Не вдалося витягти назву — заповни вручну.',
  }
})
