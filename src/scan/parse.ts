export interface ParsedItem {
  name: string
  qty: number
  price: number
}

export interface ParsedReceipt {
  items: ParsedItem[]
  subtotal: number | null
  service: number | null
  total: number | null
  checked: boolean
}

interface Reading {
  name: string
  qty: number
  sum: number
  cost: number
}

const LOOK: Record<string, string> = { О: '0', о: '0', O: '0', o: '0', З: '3', з: '3', б: '6', l: '1', I: '1', '|': '1', і: '1' }
const fixDigits = (s: string) => s.replace(/[ОоOoЗзбlI|і]/g, (c) => LOOK[c])
const MONEY = /(\d{1,3}(?:[  ]\d{3})+|\d+)\s?[.,]\s?(\d{2})\s*$/
const CUT_MONEY = /(\d{1,3}(?:[  ]\d{3})+|\d{3,})\s?[.,]\s?(\d)\s*$/
const toNum =(int: string, dec: string) => Number(int.replace(/\D/g, '')) + Number(dec) / 100
const round2 = (n: number) => Math.round(n * 100) / 100

function tailMoney(line: string) {
  const cut = line.search(/(?:^|\s)=?[\dОоOoЗзбlI|і][\dОоOoЗзбlI|і  .,—–―=-]*$/)
  const head = cut >= 0 ? line.slice(0, cut) : ''
  const tail = cut >= 0 ? fixDigits(line.slice(cut)).replace(/(\d)\s*[—–―-]+\s*(\d)/g, '$1 $2').replace(/=\s*/g, ' ') : line
  const m = tail.match(MONEY) ?? (/\p{L}{3}/u.test(head) ? tail.match(CUT_MONEY) : null)
  if (!m || m.index === undefined) return null
  return { head: (head + ' ' + tail.slice(0, m.index)).trim(), int: m[1], dec: m[2].padEnd(2, '0') }
}

const QTY = /\s(\d{1,3}(?:[.,]\d{1,3})?)\s*(?:порц\.?|шт\.?|pcs\.?)?$/i
const TIMES = /\s(\d{1,3}(?:[.,]\d{1,3})?)\s*[xх×*]\s*\d[\d\s.,]*$/i

function readings(head: string, int: string, dec: string): Reading[] {
  const sum = toNum(int, dec)
  const out: Reading[] = []
  const times = head.match(TIMES)
  const q = head.match(QTY)
  const qty = q ? Number(q[1].replace(',', '.')) : 1
  if (times?.index !== undefined) out.push({ name: head.slice(0, times.index), qty: Number(times[1].replace(',', '.')), sum, cost: 0 })
  else out.push(q?.index !== undefined && qty > 0 && qty <= 30 ? { name: head.slice(0, q.index), qty, sum, cost: 0 } : { name: head, qty: 1, sum, cost: 0 })
  if (!times && /^1\d/.test(int.replace(/\D/g, ''))) {
    const rest = int.replace(/^1\s?/, '')
    if (/^(\d{1,3}(?:[  ]\d{3})+|\d{1,6})$/.test(rest) && toNum(rest, dec) > 0) out.push({ name: head, qty: 1, sum: toNum(rest, dec), cost: q ? 2 : 1 })
  }
  if (dec !== '00') for (const r of [...out]) out.push({ ...r, sum: Math.trunc(r.sum), cost: r.cost + 1 })
  return out
}

const cleanName = (s: string) =>
  s
    .replace(/\[[^\]]{1,4}\]/g, ' ')
    .replace(/^[^\p{L}\d(]+/u, '')
    .replace(/^\S\s+(?=\p{Lu})/u, '')
    .replace(/[\s\-—–―_.,:;|]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()

const joinWrapped = (name: string, part: string) => (/\([^)]*$/.test(name) ? name + part : name + ' ' + part)
const firstSum = (rows: Reading[][]) => rows.reduce((s, r) => s + r[0].sum, 0)

const MAX_COMBOS = 50_000

function reconcile(rows: Reading[][], target: number | null) {
  const first = rows.map(() => 0)
  const sumOf = (pick: number[]) => rows.reduce((s, r, i) => s + r[pick[i]].sum, 0)
  if (target === null) return { pick: first, checked: false }
  const combos = rows.reduce((n, r) => n * r.length, 1)
  if (combos > MAX_COMBOS) return { pick: first, checked: Math.abs(sumOf(first) - target) < 0.01 }
  let best: number[] | null = null
  let bestCost = Infinity
  const pick = [...first]
  for (let n = 0; n < combos; n++) {
    let rest = n
    let cost = 0
    for (let i = 0; i < rows.length; i++) {
      pick[i] = rest % rows[i].length
      rest = Math.floor(rest / rows[i].length)
      cost += rows[i][pick[i]].cost
    }
    if (cost < bestCost && Math.abs(sumOf(pick) - target) < 0.01) {
      best = [...pick]
      bestCost = cost
    }
  }
  return best ? { pick: best, checked: true } : { pick: first, checked: false }
}

export function parseReceiptText(text: string): ParsedReceipt {
  let subtotal: number | null = null
  let service: number | null = null
  let total: number | null = null
  const rows: Reading[][] = []
  const unpriced: string[] = []
  let last: Reading[] | null = null
  let done = false
  const finish = (amount: number | null) => {
    if (amount !== null && subtotal === null) subtotal = amount
    done = true
  }
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '')
    if (!line.trim() || done) continue
    if (/[-_=*~]{8,}/.test(line) || /наимен|кол-?\s?во/i.test(line) || /^\s*-\s*\p{L}/u.test(line)) {
      last = null
      continue
    }
    const money = tailMoney(line)
    const amount = money ? toNum(money.int, money.dec) : null
    if (/полн|подыто|промежуточ/i.test(line)) {
      finish(amount)
      continue
    }
    if (/итог|к\s*оплат|жиыны|платеж|плат\.|картой|налич|сдача|ндс|ққс/i.test(line)) {
      if (amount !== null && total === null && !/ндс|ққс/i.test(line)) total = amount
      done = true
      continue
    }
    if (/стол|заказ|открыт|официант|инн\b|сч[её]т|зал:|продаж|сату/i.test(line)) {
      last = null
      continue
    }
    if (!money) {
      const part = line.trim()
      if (last && part.length <= 16 && /^[\p{L}(]/u.test(part)) for (const r of last) r.name = joinWrapped(r.name, part)
      else if (rows.length && /\p{L}{4}/u.test(part) && !/:/.test(part)) unpriced.push(cleanName(part))
      last = null
      continue
    }
    const head = cleanName(money.head)
    if (!/\p{L}{2}/u.test(head)) {
      if (rows.length && amount) finish(amount)
      last = null
      continue
    }
    if (!amount) {
      last = null
      continue
    }
    if (rows.length > 1 && Math.abs(firstSum(rows) - amount) < 0.01) {
      finish(amount)
      continue
    }
    last = readings(head, money.int, money.dec)
    rows.push(last)
  }
  for (const raw of text.split('\n')) {
    const pct = /обслуж|надбав|сервис/i.test(raw) && raw.match(/(\d{1,2})\s*[%°‰]/)
    if (pct) service = Number(pct[1])
  }
  if (subtotal === null && service === null) subtotal = total
  let { pick, checked } = reconcile(rows, subtotal)
  const gap = subtotal === null ? 0 : subtotal - rows.reduce((s, r, i) => s + r[pick[i]].sum, 0)
  if (!checked && unpriced.length === 1 && gap > 0) {
    rows.push([{ name: unpriced[0], qty: 1, sum: gap, cost: 0 }])
    pick = [...pick, 0]
    checked = true
  }
  const items = rows.map((r, i) => {
    const { name, qty, sum } = r[pick[i]]
    return { name: cleanName(name), qty, price: round2(sum / qty) }
  })
  return { items, subtotal, service, total, checked }
}
