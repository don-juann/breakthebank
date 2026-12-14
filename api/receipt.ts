import { X509Certificate } from 'node:crypto'
import { get as httpGet } from 'node:http'
import { get as httpsGet, request } from 'node:https'
import { connect, rootCertificates } from 'node:tls'

const PARAMS = {
  f: /^\d{6,20}$/,
  i: /^\d{1,24}$/,
  s: /^\d{1,12}(?:\.\d{1,2})?$/,
  t: /^\d{8}T\d{4,6}Z?$/,
}
const TIMEOUT = 12_000

type Code = 'bad_link' | 'unsupported' | 'not_found' | 'unavailable'
type Params = Record<keyof typeof PARAMS, string>

export interface ReceiptItem {
  name: string
  qty: number
  price: number
  sum: number
}

export interface Receipt {
  place: string
  date: string
  total: number
  markup: number
  discount: number
  items: ReceiptItem[]
}

interface Operator {
  url: (p: Params) => URL
  read: (status: number, body: unknown) => Receipt | Code
  incompleteChain?: boolean
}

const fail = (code: Code, status: number) => Response.json({ code }, { status, headers: { 'cache-control': 'no-store' } })

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '')

const ITEM_COMMODITY = 1

function readOofd(status: number, body: unknown): Receipt | Code {
  const root = obj(body)
  if (status !== 200) return root.code === 'TICKET_NOT_FOUND' ? 'not_found' : 'unavailable'
  const ticket = obj(root.ticket)
  const items = (Array.isArray(ticket.items) ? ticket.items : [])
    .map(obj)
    .filter((it) => (it.itemType ?? ITEM_COMMODITY) === ITEM_COMMODITY)
    .map((it) => obj(it.commodity))
    .map((c) => ({ name: str(c.name), qty: num(c.quantity) || 1, price: num(c.price), sum: num(c.sum) }))
    .filter((it) => it.name || it.sum)
  return {
    place: str(root.orgTitle),
    date: str(ticket.transactionDate),
    total: num(ticket.totalSum),
    markup: num(root.totalMarkup) || num(obj(ticket.markup).sum),
    discount: num(root.totalDiscount) || num(obj(ticket.discount).sum),
    items,
  }
}

const AMOUNT = '(\\d[\\d\\s]*[.,]\\d{2})\\s*₸?'
const WK_LINE = new RegExp(`^(\\d[\\d\\s]*(?:[.,]\\d+)?)\\s*\\([^)]*\\)\\s*[xх×]\\s*${AMOUNT}\\s*=\\s*${AMOUNT}$`, 'i')
const WK_TAIL = new RegExp(`(-?)\\s*${AMOUNT}$`)
const money = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'))
const round2 = (n: number) => Math.round(n * 100) / 100

function tailAmount(line: string) {
  const m = line.match(WK_TAIL)
  return m ? money(m[2]) : null
}

function wkItem(name: string, qty: number, sum: number): ReceiptItem {
  const portions = name.match(/\s(\d{1,2})\s*порц\.?$/i)
  const clean = name.replace(/\s*\[[^\]]*\]/g, ' ').replace(/\s\d{1,2}\s*порц\.?$/i, '')
  const n = portions && qty === 1 ? Number(portions[1]) : 0
  const realQty = n > 1 ? n : qty
  return { name: str(clean), qty: realQty, price: round2(sum / realQty), sum }
}

export function readWebkassa(lines: string[]): Receipt {
  const text = lines.map((l) => l.replace(/\s+/g, ' ').trim())
  const start = text.findIndex((l) => /^\*{5,}$/.test(l))
  const items: ReceiptItem[] = []
  let name: string[] = []
  let i = start + 1
  for (; start >= 0 && i < text.length; i++) {
    const line = text[i]
    if (/^-{5,}$/.test(line)) break
    const m = line.match(WK_LINE)
    if (m) {
      const sum = money(m[3])
      if (sum > 0) items.push(wkItem(name.join(' '), money(m[1]) || 1, sum))
      name = []
      continue
    }
    if (/^(GTIN|NTIN|ҚҚС|НДС)\b|ҚҚС\/НДС/i.test(line)) continue
    const last = items.at(-1)
    const amount = tailAmount(line)
    if (last && !name.length && amount !== null && /жеңілдік|скидк|үстеме|наценк/i.test(line)) {
      last.sum = round2(last.sum + (/үстеме|наценк/i.test(line) ? amount : -amount))
      last.price = round2(last.sum / last.qty)
      continue
    }
    if (line) name.push(line)
  }
  let total = 0
  let markup = 0
  let discount = 0
  for (let j = i; j < text.length; j++) {
    const line = text[j]
    if (/итого/i.test(line)) total = tailAmount(line) ?? tailAmount(text[j + 1] ?? '') ?? 0
    else if (/наценки/i.test(line)) markup = tailAmount(line) ?? 0
    else if (/скидки/i.test(line)) discount = tailAmount(line) ?? 0
  }
  const when = text.find((l) => /ВРЕМЯ:/i.test(l))?.match(/(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)/)
  return {
    place: str(text[0]),
    date: when ? `${when[3]}-${when[2]}-${when[1]}T${when[4]}` : '',
    total,
    markup,
    discount,
    items,
  }
}

function readWofd(status: number, body: unknown): Receipt | Code {
  if (status !== 200) return 'unavailable'
  const root = obj(body)
  if (root.found !== 1 || !Array.isArray(root.ticket)) return 'not_found'
  return readWebkassa(root.ticket.map((l) => (typeof obj(l).text === 'string' ? (obj(l).text as string) : '')))
}

const OPERATORS: Record<string, Operator> = {
  'consumer.oofd.kz': {
    url: (p) => {
      const out = new URL('https://consumer.oofd.kz/api/consumer-proxy/api/tickets/get-by-url')
      for (const [key, value] of Object.entries(p)) out.searchParams.set(key, value)
      return out
    },
    read: readOofd,
    incompleteChain: true,
  },
  'consumer.wofd.kz': {
    url: (p) => {
      const out = new URL('https://cabinet.wofd.kz/api/tickets')
      out.searchParams.set('registrationNumber', p.f)
      out.searchParams.set('ticketNumber', p.i)
      out.searchParams.set('ticketDate', `${p.t.slice(0, 4)}-${p.t.slice(4, 6)}-${p.t.slice(6, 8)}`)
      return out
    },
    read: readWofd,
  },
}

function lookup(link: string): { operator: Operator; url: URL } | Code {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return 'bad_link'
  }
  if (!/^https?:$/.test(url.protocol)) return 'bad_link'
  const operator = OPERATORS[url.hostname.toLowerCase()]
  if (!operator) return 'unsupported'
  const params = {} as Params
  for (const [key, re] of Object.entries(PARAMS) as [keyof Params, RegExp][]) {
    const value = url.searchParams.get(key) ?? ''
    if (!re.test(value)) return 'bad_link'
    params[key] = value
  }
  return { operator, url: operator.url(params) }
}

const MAX_BYTES = 2 * 1024 * 1024
const issuers = new Map<string, Promise<string[]>>()

function download(url: string, signal: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const get = url.startsWith('https:') ? httpsGet : httpGet
    get(url, { signal }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => resolve(Buffer.concat(chunks)))
      res.on('error', reject)
    }).on('error', reject)
  })
}

function issuerUrl(host: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port: 443, servername: host, rejectUnauthorized: false }, () => {
      resolve(socket.getPeerCertificate().infoAccess?.['CA Issuers - URI']?.[0])
      socket.end()
    })
    socket.setTimeout(TIMEOUT, () => socket.destroy(new Error('timeout')))
    socket.on('error', reject)
  })
}

function issuerOf(host: string, signal: AbortSignal): Promise<string[]> {
  let found = issuers.get(host)
  if (!found) {
    found = issuerUrl(host)
      .then(async (url) => (url ? [new X509Certificate(await download(url, signal)).toString()] : []))
      .catch(() => {
        issuers.delete(host)
        return []
      })
    issuers.set(host, found)
  }
  return found
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function getJson(url: URL, extraCa: string[], signal: AbortSignal): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { headers: { accept: 'application/json' }, ca: [...rootCertificates, ...extraCa], signal }, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > MAX_BYTES) req.destroy(new Error('too large'))
        else chunks.push(c)
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: parseJson(Buffer.concat(chunks).toString('utf8')) }))
      res.on('error', reject)
    })
    req.on('error', reject)
    req.end()
  })
}

const STATUS: Record<Code, number> = { bad_link: 400, unsupported: 422, not_found: 404, unavailable: 502 }

export async function GET(request: Request) {
  const link = new URL(request.url).searchParams.get('link') ?? ''
  const target = link.length > 500 ? 'bad_link' : lookup(link)
  if (typeof target === 'string') return fail(target, STATUS[target])

  const signal = AbortSignal.timeout(TIMEOUT)
  let res: { status: number; body: unknown }
  try {
    const extraCa = target.operator.incompleteChain ? await issuerOf(target.url.hostname, signal) : []
    res = await getJson(target.url, extraCa, signal)
  } catch {
    return fail('unavailable', 504)
  }
  const receipt = target.operator.read(res.status, res.body)
  if (typeof receipt === 'string') return fail(receipt, STATUS[receipt])
  if (!receipt.items.length) return fail('not_found', 404)
  return Response.json(receipt, { headers: { 'cache-control': 'public, max-age=3600, s-maxage=86400' } })
}
