import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } })

const MAX_SIDE = 2400

function pixels(bitmap: ImageBitmap, scale: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

export async function findQr(bitmap: ImageBitmap): Promise<string | null> {
  const long = Math.max(bitmap.width, bitmap.height)
  const base = Math.min(1, MAX_SIDE / long)
  const passes: [number, ReaderOptions['binarizer']][] = [
    [base, 'LocalAverage'],
    [base, 'GlobalHistogram'],
  ]
  if (long < 1600) passes.push([2, 'LocalAverage'], [2, 'GlobalHistogram'])
  for (const [scale, binarizer] of passes) {
    const [hit] = await readBarcodes(pixels(bitmap, scale), { formats: ['QRCode'], tryHarder: true, binarizer, maxNumberOfSymbols: 1 })
    if (hit?.isValid && hit.text) return hit.text
  }
  return null
}
