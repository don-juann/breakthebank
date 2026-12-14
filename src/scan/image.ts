export interface Gray {
  d: Uint8Array
  w: number
  h: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export function toGray(rgba: Uint8ClampedArray, w: number, h: number): Gray {
  const d = new Uint8Array(w * h)
  for (let i = 0, j = 0; j < d.length; i += 4, j++) d[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000
  return { d, w, h }
}

export function grayToRgba({ d }: Gray, out: Uint8ClampedArray) {
  for (let i = 0, j = 0; j < d.length; i += 4, j++) {
    out[i] = out[i + 1] = out[i + 2] = d[j]
    out[i + 3] = 255
  }
}

function otsu(d: Uint8Array) {
  const hist = new Float64Array(256)
  for (const v of d) hist[v]++
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0
  let weightB = 0
  let best = 0
  let threshold = 128
  for (let i = 0; i < 256; i++) {
    weightB += hist[i]
    if (!weightB) continue
    const weightF = d.length - weightB
    if (!weightF) break
    sumB += i * hist[i]
    const between = weightB * weightF * (sumB / weightB - (sum - sumB) / weightF) ** 2
    if (between > best) {
      best = between
      threshold = i
    }
  }
  return threshold
}

export function paperBox(img: Gray): Box {
  const step = Math.max(1, Math.round(Math.max(img.w, img.h) / 400))
  const sw = Math.floor(img.w / step)
  const sh = Math.floor(img.h / step)
  const small = new Uint8Array(sw * sh)
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) small[y * sw + x] = img.d[y * step * img.w + x * step]
  const t = otsu(small)
  const seen = new Uint8Array(sw * sh)
  let box: [number, number, number, number] = [0, 0, sw - 1, sh - 1]
  let biggest = 0
  for (let i = 0; i < small.length; i++) {
    if (seen[i] || small[i] <= t) continue
    const stack = [i]
    seen[i] = 1
    let n = 0
    let x0 = sw
    let y0 = sh
    let x1 = 0
    let y1 = 0
    while (stack.length) {
      const j = stack.pop()!
      n++
      const x = j % sw
      const y = (j / sw) | 0
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      if (x > 0) visit(j - 1)
      if (x < sw - 1) visit(j + 1)
      if (y > 0) visit(j - sw)
      if (y < sh - 1) visit(j + sw)
    }
    if (n > biggest) {
      biggest = n
      box = [x0, y0, x1, y1]
    }
    function visit(k: number) {
      if (seen[k] || small[k] <= t) return
      seen[k] = 1
      stack.push(k)
    }
  }
  const pad = 2
  const x = Math.max(0, (box[0] - pad) * step)
  const y = Math.max(0, (box[1] - pad) * step)
  return { x, y, w: Math.min(img.w, (box[2] + pad + 1) * step) - x, h: Math.min(img.h, (box[3] + pad + 1) * step) - y }
}

export function stretch(img: Gray, clip = 0.02): Gray {
  const hist = new Uint32Array(256)
  for (const v of img.d) hist[v]++
  const cut = img.d.length * clip
  let lo = 0
  let hi = 255
  for (let acc = 0; lo < 255 && (acc += hist[lo]) < cut; lo++);
  for (let acc = 0; hi > 0 && (acc += hist[hi]) < cut; hi--);
  const k = 255 / Math.max(1, hi - lo)
  const d = new Uint8Array(img.d.length)
  for (let i = 0; i < d.length; i++) d[i] = Math.max(0, Math.min(255, (img.d[i] - lo) * k))
  return { ...img, d }
}

export function binarize(img: Gray, win = 41, c = 12): Gray {
  const { w, h } = img
  const sat = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += img.d[y * w + x]
      sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + row
    }
  }
  const r = win >> 1
  const d = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r)
    const yb = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r)
      const xb = Math.min(w, x + r + 1)
      const area = sat[yb * (w + 1) + xb] - sat[ya * (w + 1) + xb] - sat[yb * (w + 1) + xa] + sat[ya * (w + 1) + xa]
      d[y * w + x] = img.d[y * w + x] < area / ((yb - ya) * (xb - xa)) - c ? 0 : 255
    }
  }
  return { ...img, d }
}
