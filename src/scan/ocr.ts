import Tesseract from 'tesseract.js'
import { binarize, grayToRgba, paperBox, stretch, toGray, type Box, type Gray } from './image'
import { parseReceiptText, type ParsedReceipt } from './parse'

const FIND_SIDE = 1200
const READ_WIDTH = 1800
const MAX_HEIGHT = 9000

function grayOf(bitmap: ImageBitmap, box: Box, width: number): Gray {
  const scale = Math.min(width / box.w, MAX_HEIGHT / box.h)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(box.w * scale))
  canvas.height = Math.max(1, Math.round(box.h * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height)
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return toGray(data, canvas.width, canvas.height)
}

function canvasOf(img: Gray) {
  const canvas = document.createElement('canvas')
  canvas.width = img.w
  canvas.height = img.h
  const ctx = canvas.getContext('2d')!
  const data = ctx.createImageData(img.w, img.h)
  grayToRgba(img, data.data)
  ctx.putImageData(data, 0, 0)
  return canvas
}

function findPaper(bitmap: ImageBitmap): Box {
  const scale = Math.min(1, FIND_SIDE / Math.max(bitmap.width, bitmap.height))
  const small = grayOf(bitmap, { x: 0, y: 0, w: bitmap.width, h: bitmap.height }, Math.round(bitmap.width * scale))
  const box = paperBox(small)
  const k = bitmap.width / small.w
  return { x: Math.round(box.x * k), y: Math.round(box.y * k), w: Math.round(box.w * k), h: Math.round(box.h * k) }
}

const itemsSum = (r: ParsedReceipt) => r.items.reduce((s, it) => s + it.qty * it.price, 0)

function better(a: ParsedReceipt, b: ParsedReceipt) {
  if (a.checked !== b.checked) return a.checked ? a : b
  if (a.subtotal !== null && b.subtotal !== null) return Math.abs(itemsSum(a) - a.subtotal) <= Math.abs(itemsSum(b) - b.subtotal) ? a : b
  return a.items.length >= b.items.length ? a : b
}

export type OcrStage = 'engine' | 'reading'

export async function readPhoto(bitmap: ImageBitmap, onStage: (stage: OcrStage, progress?: number) => void, signal: AbortSignal) {
  const plain = stretch(grayOf(bitmap, findPaper(bitmap), READ_WIDTH))
  onStage('engine')
  const worker = await Tesseract.createWorker('rus', Tesseract.OEM.LSTM_ONLY, {
    logger: (m) => m.status === 'recognizing text' && onStage('reading', m.progress),
  })
  const stop = () => void worker.terminate()
  signal.addEventListener('abort', stop)
  try {
    await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_COLUMN, preserve_interword_spaces: '1' })
    const read = async (img: Gray) => parseReceiptText((await worker.recognize(canvasOf(img), { rotateAuto: true })).data.text)
    onStage('reading', 0)
    const first = await read(plain)
    if (first.checked || signal.aborted) return first
    onStage('reading', 0)
    return better(first, await read(binarize(plain)))
  } finally {
    signal.removeEventListener('abort', stop)
    if (!signal.aborted) await worker.terminate()
  }
}
