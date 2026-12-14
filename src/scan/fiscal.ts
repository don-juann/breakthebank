import { api } from '../lib/api'

export interface FiscalItem {
  name: string
  qty: number
  price: number
  sum: number
}

export interface FiscalReceipt {
  place: string
  date: string
  total: number
  markup: number
  discount: number
  items: FiscalItem[]
}

export interface FiscalLink {
  link: string
  host: string
  supported: boolean
}

const SUPPORTED = new Set(['consumer.oofd.kz', 'consumer.wofd.kz'])

export function fiscalLink(text: string): FiscalLink | null {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }
  if (!/^https?:$/.test(url.protocol) || !['i', 'f', 's', 't'].every((k) => url.searchParams.get(k))) return null
  const host = url.hostname.toLowerCase()
  return { link: url.href, host, supported: SUPPORTED.has(host) }
}

export function sameFiscal(a: string, b: string) {
  const key = (link: string) => {
    const f = fiscalLink(link)
    if (!f) return link
    const p = new URL(f.link).searchParams
    return `${f.host}|${p.get('f')}|${p.get('i')}`
  }
  return key(a) === key(b)
}

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export async function loadFiscal(link: string, signal: AbortSignal): Promise<FiscalReceipt> {
  const r = await api<Partial<FiscalReceipt>>(`/api/receipt?${new URLSearchParams({ link })}`, { signal })
  return {
    place: String(r.place ?? ''),
    date: String(r.date ?? ''),
    total: finite(r.total),
    markup: finite(r.markup),
    discount: finite(r.discount),
    items: (Array.isArray(r.items) ? r.items : []).map((it) => ({
      name: String(it.name ?? ''),
      qty: finite(it.qty) || 1,
      price: finite(it.price),
      sum: finite(it.sum),
    })),
  }
}

export function shortPlace(org: string) {
  const quoted = org.match(/[«"“]([^»"”]+)[»"”]/)
  const name = quoted ? quoted[1] : org.replace(/^(ТОО|ИП|АО|ТОВАРИЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ|ИНДИВИДУАЛЬНЫЙ ПРЕДПРИНИМАТЕЛЬ)\s+/i, '')
  const trimmed = name.trim().slice(0, 40)
  return trimmed === trimmed.toUpperCase() ? trimmed.charAt(0) + trimmed.slice(1).toLowerCase() : trimmed
}
