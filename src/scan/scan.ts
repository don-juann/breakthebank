import { ApiError } from '../lib/api'
import { categorize } from '../lib/categorize'
import type { Item, ReceiptScan } from '../types'
import { fiscalLink, loadFiscal, shortPlace, type FiscalItem, type FiscalReceipt } from './fiscal'
import type { ParsedReceipt } from './parse'

export type ScanStage = 'qr' | 'fiscal' | 'engine' | 'reading'
export type ScanNote = { kind: 'unsupported'; host: string } | { kind: 'fiscal_failed' }
export type ScanFailure = 'unreadable' | 'no_link' | 'not_found' | 'unavailable' | 'unsupported' | 'network'

export class ScanError extends Error {
  constructor(
    readonly reason: ScanFailure,
    readonly note?: ScanNote,
  ) {
    super(reason)
  }
}

export type ScanResult = { kind: 'fiscal'; link: string; receipt: FiscalReceipt } | { kind: 'photo'; parsed: ParsedReceipt }

export interface ScanDraft {
  title: string
  service: number
  items: Omit<Item, 'id'>[]
  scan: ReceiptScan
}

export interface Progress {
  stage: ScanStage
  note?: ScanNote
  progress?: number
}

const failureOf = (e: unknown): ScanFailure => {
  if (!(e instanceof ApiError)) throw e
  if (e.status === 0) return 'network'
  return e.code === 'not_found' || e.code === 'unsupported' ? e.code : 'unavailable'
}

export async function scanLink(text: string, signal: AbortSignal): Promise<ScanResult> {
  const fl = fiscalLink(text)
  if (!fl) throw new ScanError('no_link')
  if (!fl.supported) throw new ScanError('unsupported')
  try {
    return { kind: 'fiscal', link: fl.link, receipt: await loadFiscal(fl.link, signal) }
  } catch (e) {
    throw new ScanError(failureOf(e))
  }
}

export async function scanPhoto(file: Blob, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<ScanResult> {
  const bitmap = await createImageBitmap(file)
  try {
    onProgress({ stage: 'qr' })
    const { findQr } = await import('./qr')
    const fl = fiscalLink((await findQr(bitmap)) ?? '')
    let note: ScanNote | undefined
    if (fl?.supported) {
      onProgress({ stage: 'fiscal' })
      try {
        return { kind: 'fiscal', link: fl.link, receipt: await loadFiscal(fl.link, signal) }
      } catch (e) {
        if (signal.aborted) throw e
        failureOf(e)
        note = { kind: 'fiscal_failed' }
      }
    } else if (fl) note = { kind: 'unsupported', host: fl.host }
    signal.throwIfAborted()
    const { readPhoto } = await import('./ocr')
    const parsed = await readPhoto(bitmap, (stage, progress) => onProgress({ stage, note, progress }), signal)
    signal.throwIfAborted()
    if (!parsed.items.length) throw new ScanError('unreadable', note)
    return { kind: 'photo', parsed }
  } finally {
    bitmap.close()
  }
}

const SERVICE = /обслуж|сервис|service|қызмет/i
const round1 = (n: number) => Math.round(n * 10) / 10
const round2 = (n: number) => Math.round(n * 100) / 100
const lineSum = (it: FiscalItem) => it.sum || it.price * it.qty

const item = (name: string, qty: number, price: number): Omit<Item, 'id'> => ({ name, qty, price, category: categorize(name, 'dining'), to: [] })

export function draftOf(result: ScanResult): ScanDraft {
  if (result.kind === 'photo') {
    const { parsed } = result
    return {
      title: '',
      service: parsed.service ?? 0,
      items: parsed.items.map((it) => item(it.name, it.qty, it.price)),
      scan: { kind: 'photo', subtotal: parsed.subtotal },
    }
  }
  const { receipt, link } = result
  const goods = receipt.items.filter((it) => !SERVICE.test(it.name))
  const subtotal = goods.reduce((s, it) => s + lineSum(it), 0)
  const fee = receipt.markup + receipt.items.filter((it) => SERVICE.test(it.name)).reduce((s, it) => s + lineSum(it), 0)
  return {
    title: shortPlace(receipt.place),
    service: subtotal > 0 ? round1((fee / subtotal) * 100) : 0,
    items: goods.map((it) => item(it.name, it.qty, round2(lineSum(it) / it.qty))),
    scan: { kind: 'fiscal', link, total: receipt.total },
  }
}
