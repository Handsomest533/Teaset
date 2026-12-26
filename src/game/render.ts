// Adapted from the supplied organized-puppet-minimal-ui.html (CardmonyOS, MIT).
import { useSyncExternalStore, useEffect } from 'react'
import { asset } from './assets'
import cardPack from 'virtual:teaset-card-pack'
import { fonts, layers } from './cardFiles'
type Ctx = CanvasRenderingContext2D
const CM_CDN = 'https://cdn.jsdelivr.net/gh/Wolceorght/CardmonyOS@main/src/assets/img/'

const CM_RAW = 'https://raw.githubusercontent.com/Wolceorght/CardmonyOS/main/src/assets/img/'
const FONT_LISU = '"AR LisuGB Medium", "LiSu", "STLiti", "STKaiti",serif'
const FONT_DESC = '"BlizzardGlobal",' + FONT_LISU
const imgPool: Record<string, HTMLImageElement> = {}
const portraits = new Map<string, HTMLImageElement>()
const pending = new Set<string>()
const liveCardCache = new Map<string, string>()
const numbers = new Map<string, HTMLCanvasElement>()
const listeners = new Set<() => void>()
let version = 0
function subscribe(f: () => void) {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}
const current = () => version
let scheduled = false
function refresh() {
  liveCardCache.clear()
  numbers.clear()
  deckBackLayerCache = null
  notify()
}
function notify() {
  if (scheduled) return
  scheduled = true
  requestAnimationFrame(() => {
    scheduled = false
    version++
    listeners.forEach((f) => f())
  })
}
function image(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image()
    im.crossOrigin = 'anonymous'
    im.onload = () => resolve(im)
    im.onerror = () => reject(Error('图层不可用'))
    im.src = url
  })
}
export function preloadArt(paths: (string | undefined)[]) {
  for (const key of paths)
    if (key && asset(key) && !pending.has(key)) {
      pending.add(key)
      image(asset(key))
        .then((im) => {
          portraits.set(key, im)
          notify()
        })
        .catch(() => pending.delete(key))
    }
}
export function useLayers(art?: string) {
  useEffect(() => {
    preloadArt([art])
  }, [art])
  useSyncExternalStore(subscribe, current)
  return imgPool.frameNeutral ? 'layers' : imgPool.blankFrame ? 'local' : 'loading'
}
async function preloadCardLayers() {
  // Show the local frame immediately. Never display partially loaded frame sets.
  image(asset('blank_hs_card_frame.png'))
    .then((im) => {
      imgPool.blankFrame = im
      refresh()
    })
    .catch(() => {})
  if (!cardPack && import.meta.env.PROD) return
  const frames = Promise.all(
    Object.entries(layers).map(async ([key, file]) => {
      if (cardPack) return [key, await image(cardPack[file])] as const
      if (import.meta.env.DEV) {
        const img = await image(CM_CDN + file).catch(() => image(CM_RAW + file))
        return [key, img] as const
      }
      throw Error('缺少图层 ' + file)
    }),
  )
  // Switch fonts and frame layers together so the first complete card is deterministic.
  const resources = cardPack
  const faces = resources
    ? Promise.all(
        fonts.map(({ file, family, weight }) =>
          new FontFace(family, 'url("' + resources[file] + '") format("woff2")', { weight }).load(),
        ),
      )
    : []
  const [images, loaded] = await Promise.all([frames, faces])
  for (const face of loaded) document.fonts.add(face)
  Object.assign(imgPool, Object.fromEntries(images))
  refresh()
}
function placeholder(name: string) {
  const c = document.createElement('canvas')
  c.width = 260
  c.height = 340
  const g = c.getContext('2d')!
  const bg = g.createLinearGradient(0, 0, 180, 320)
  bg.addColorStop(0, '#597478')
  bg.addColorStop(1, '#201b28')
  g.fillStyle = bg
  g.fillRect(0, 0, 260, 340)
  g.font = '94px ' + FONT_LISU
  g.textAlign = 'center'
  g.fillStyle = '#fde8b9'
  g.fillText(name[0], 130, 190)
  return c
}
// Exact CardmonyOS drawStrokedNumber() (64-pass #111 shadow stroke + clean fill + 0.2px edge sharpen)
function drawStrokedNumber(
  output: Ctx,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  fill = '#ffffff',
) {
  const key = fontSize + '|' + fill + '|' + text
  const old = numbers.get(key)
  if (old) {
    output.drawImage(old, x - 108, y - 82)
    return
  }
  const layer = document.createElement('canvas')
  layer.width = 216
  layer.height = 164
  const ctx = layer.getContext('2d')!
  ctx.save()
  ctx.translate(108 - x, 82 - y)
  ctx.font = `${fontSize}px ${FONT_LISU}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#111'
  ctx.shadowColor = '#111'
  ctx.shadowBlur = 3.2
  for (let i = 0; i < 64; i++) {
    ctx.fillText(text, x, y)
  }
  ctx.shadowBlur = 0
  ctx.shadowColor = 'transparent'
  ctx.fillStyle = fill
  ctx.fillText(text, x, y)
  ctx.strokeStyle = '#111'
  ctx.lineWidth = 0.2
  ctx.strokeText(text, x, y)
  ctx.restore()
  if (numbers.size >= 80) numbers.delete(numbers.keys().next().value!)
  numbers.set(key, layer)
  output.drawImage(layer, x - 108, y - 82)
}

// Exact CardmonyOS drawRace() (AR LisuGB Medium, 34.07px, (271.3, 603.1), lineWidth 4.5 + 0.2)
function drawRace(ctx: Ctx, tribe: string) {
  if (!tribe) return
  ctx.save()
  ctx.font = `34.07px ${FONT_LISU}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#111'
  ctx.lineWidth = 4.5
  ctx.strokeText(tribe, 271.3, 603.1)
  ctx.fillStyle = '#fff'
  ctx.fillText(tribe, 271.3, 603.1)
  ctx.lineWidth = 0.2
  ctx.strokeText(tribe, 271.3, 603.1)
  ctx.restore()
}

// Exact CardmonyOS minion <path d="M -165.0601 15.4342 c 0 0 27.869 12.5645 96.9358 -5.684 c 61.5273 -16.1543 118.6117 -20.1929 140.2876 -20.1929 c 21.5413 0 63.0082 3.1411 87.7807 20.1929">
// Pre-sampled into an arc-length lookup table for exact 1:1 SVG textPath placement without canvas tainting
const MINION_RIBBON_LUT = (() => {
  const segs = [
    [
      [-165.0601, 15.4342],
      [-165.0601, 15.4342],
      [-137.1911, 27.9987],
      [-68.1243, 9.7502],
    ],
    [
      [-68.1243, 9.7502],
      [-6.597, -6.4041],
      [50.4874, -10.4427],
      [72.1633, -10.4427],
    ],
    [
      [72.1633, -10.4427],
      [93.7046, -10.4427],
      [135.1715, -7.3016],
      [159.944, 9.7502],
    ],
  ]
  const pts: { x: number; y: number; angle: number; s: number }[] = []
  let totalLen = 0
  const steps = 60
  for (const [p0, p1, p2, p3] of segs) {
    for (let i = 0; i <= steps; i++) {
      if (pts.length > 0 && i === 0) continue
      const t = i / steps,
        mt = 1 - t
      const x =
        mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0]
      const y =
        mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1]
      const dx =
        3 * mt * mt * (p1[0] - p0[0]) + 6 * mt * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0])
      const dy =
        3 * mt * mt * (p1[1] - p0[1]) + 6 * mt * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1])
      const angle = Math.atan2(dy, dx)
      if (pts.length > 0) {
        const prev = pts[pts.length - 1]
        totalLen += Math.hypot(x - prev.x, y - prev.y)
      }
      pts.push({ x, y, angle, s: totalLen })
    }
  }
  return { pts, totalLen }
})()

function sampleRibbonAt(s: number) {
  const { pts, totalLen } = MINION_RIBBON_LUT
  const clamped = Math.max(0, Math.min(totalLen, s))
  let lo = 0,
    hi = pts.length - 1
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1
    if (pts[mid].s < clamped) lo = mid
    else hi = mid
  }
  const a = pts[lo],
    b = pts[hi]
  const f = b.s > a.s ? (clamped - a.s) / (b.s - a.s) : 0
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    angle: a.angle + (b.angle - a.angle) * f,
  }
}

// Exact 1:1 CardmonyOS drawStrokedName() for minion:
// viewBox="-170 -35, 340, 70" at (98.57, 349.56), svgText transform="scale(1, 0.9) skewX(-2)",
// alphabetic baseline + dy="6.67", startOffset="50%", stroke-width="5", paint-order="stroke"
function drawStrokedName(ctx: Ctx, name: string) {
  if (!name) return
  let len = 0
  for (const ch of name) len += ch.charCodeAt(0) > 255 ? 2 : 1
  let size = 37
  let y = 349.56
  for (let i = 0; i < len; i++) {
    if (i < 18) continue
    else if (i < 22) {
      size *= 0.935
      y -= 0.75
    } else {
      size *= 0.98
      y -= 0.25
    }
  }

  const chars = Array.from(name)
  size = Math.min(size, 645 / Math.max(1, len))
  ctx.save()
  ctx.font = `${size}px ${FONT_LISU}`
  const tracking = size * 0.01
  const widths = chars.map((ch) => ctx.measureText(ch).width)
  const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * tracking

  // Move to SVG viewBox (0, 0) = (98.57 + 170, y + 35), then apply svgText transform="scale(1, 0.9) skewX(-2)"
  ctx.translate(98.57 + 170, y + 35)
  ctx.transform(1, 0, Math.tan((-2 * Math.PI) / 180), 0.9, 0, 0)

  // Center on startOffset="50%" along the exact minion Bezier curve
  let sCur = MINION_RIBBON_LUT.totalLen * 0.5 - totalW * 0.5

  chars.forEach((ch, idx) => {
    const cw = widths[idx]
    const pt = sampleRibbonAt(sCur + cw * 0.5)
    sCur += cw + tracking

    ctx.save()
    ctx.translate(pt.x, pt.y)
    ctx.rotate(pt.angle)
    ctx.font = `${size}px ${FONT_LISU}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 5
    ctx.strokeText(ch, 0, 6.67)
    ctx.fillStyle = '#fff'
    ctx.fillText(ch, 0, 6.67)
    ctx.restore()
  })
  ctx.restore()
}

// Exact CardmonyOS drawText() for minion: box (121, 454, 300, 128), BlizzardGlobal 400/700, #1e1710, lineHeight 1.13
function drawCardDescription(ctx: Ctx, kws: string[], desc: string) {
  const runs = []
  if (kws.length) {
    runs.push({ text: kws.join('，'), bold: true })
    if (desc) runs.push({ text: '\n', bold: false })
  }
  if (desc) {
    const kwRe =
      /(战吼，亡语：|亡语：?|战吼：?|复生|剧毒|圣盾|烈毒|渗透|坚韧|暴怒：?|荣誉消灭：?|超杀：?|修理)/g
    let last = 0,
      m
    while ((m = kwRe.exec(desc)) !== null) {
      if (m.index > last) runs.push({ text: desc.slice(last, m.index), bold: false })
      runs.push({ text: m[0], bold: true })
      last = m.index + m[0].length
    }
    if (last < desc.length) runs.push({ text: desc.slice(last), bold: false })
  }
  if (!runs.length) return

  let strLen = 0
  for (const r of runs) {
    for (const ch of r.text) strLen += ch.charCodeAt(0) > 255 ? 2 : 1
  }
  const fontSize = strLen <= 50 ? 30.5 : strLen <= 70 ? 27.5 : strLen <= 90 ? 24 : 22.5
  const lineH = fontSize * 1.13
  const tracking = fontSize * 0.01
  const maxW = 286

  const lines: { ch: string; bold: boolean; w: number }[][] = [[]]
  let curW = 0
  const measure = (ch: string, bold: boolean) => {
    ctx.font = `${bold ? '700' : '400'} ${fontSize}px ${FONT_DESC}`
    return ctx.measureText(ch).width + tracking
  }
  for (const r of runs) {
    for (const ch of Array.from(r.text)) {
      if (ch === '\n') {
        lines.push([])
        curW = 0
        continue
      }
      const w = measure(ch, r.bold)
      const isPunct = '。，！？：；、）'.includes(ch)
      if (curW + w > maxW && lines[lines.length - 1].length > 0 && !isPunct) {
        lines.push([])
        curW = 0
      }
      lines[lines.length - 1].push({ ch, bold: r.bold, w })
      curW += w
    }
  }

  const cx = 121 + 150
  const cy = 454 + 64
  const startY = cy - ((lines.length - 1) * lineH) / 2
  ctx.save()
  ctx.translate(cx, cy)
  const scale = Math.min(1, 128 / (lines.length * lineH))
  ctx.scale(scale, scale)
  ctx.translate(-cx, -cy)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#1e1710'
  lines.forEach((ln, li) => {
    const lw = ln.reduce((a, g) => a + g.w, 0)
    let x = cx - lw / 2
    const y = startY + li * lineH
    ln.forEach((g) => {
      ctx.font = `${g.bold ? '700' : '400'} ${fontSize}px ${FONT_DESC}`
      ctx.fillText(g.ch, x, y)
      x += g.w
    })
  })
  ctx.restore()
}

export type Face = {
  name: string
  attack: number
  health: number
  maxHp: number
  baseHealth: number
  baseAttack: number
  atkOverride?: boolean
  cost?: number
  tribe?: string
  rarity: string
  dragon?: boolean
  keywords: string[]
  desc: string
  art?: string
}
const gem: Record<string, string> = {
  common: '#ebe7e2',
  rare: '#2dc2ff',
  epic: '#d553fd',
  legendary: '#ff991b',
}
function statSize(n: number) {
  return n < 10 ? 106.7 : n < 100 ? 88 : Math.min(64, 175 / String(n).length)
}
export function renderLiveCardDataURL(m: Face, halfSplit = false): string {
  const hasOfficial = !!imgPool.frameNeutral

  const name = m.name || '随从'
  const cost = m.cost != null ? m.cost : Math.min(9, Math.max(1, m.attack || 1))
  const atk = m.attack
  const hp = m.health
  const baseAtk = m.baseAttack != null ? m.baseAttack : atk
  const baseHp = m.baseHealth
  const atkOverride = !!m.atkOverride
  const tribe = m.tribe || ''
  const rarity = m.rarity || 'free'
  const dragon = !!m.dragon || rarity === 'legendary'
  const kws = Array.isArray(m.keywords) ? m.keywords : []
  const desc = m.desc || ''
  const artKey = m.art || ''

  const cacheKey = `cm1to1|${name}|${cost}|${atk}|${baseAtk}|${atkOverride ? 1 : 0}|${hp}|${baseHp}|${m.maxHp}|${tribe}|${rarity}|${dragon ? 1 : 0}|${kws.join(',')}|${desc}|${artKey}|${portraits.has(artKey)}|half:${halfSplit ? 1 : 0}`
  if (liveCardCache.has(cacheKey)) return liveCardCache.get(cacheKey)!

  const W = 540,
    H = 670
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const ctx = cv.getContext('2d')!

  // ===== LAYER 1: ILLUSTRATION (Exact CardmonyOS ellipse(271, 243, 163, 117, Math.PI/2) + inner shadow) =====
  const artImg = portraits.get(artKey) || placeholder(name)
  if (artImg) {
    const cIllu = document.createElement('canvas')
    cIllu.width = W
    cIllu.height = H
    const ic = cIllu.getContext('2d')!
    ic.beginPath()
    ic.ellipse(271, 243, 163, 117, Math.PI / 2, 0, Math.PI * 2)
    ic.fillStyle = '#fff'
    ic.fill()
    ic.globalCompositeOperation = 'source-in'
    // Cover-fit portrait inside the 234x326 oval
    const ow = 260,
      oh = 340
    ic.drawImage(artImg, 271 - ow / 2, 243 - oh / 2, ow, oh)

    // Inner shadow pass (CardmonyOS shadowBlur = 16)
    const cShad = document.createElement('canvas')
    cShad.width = W
    cShad.height = H
    const sc = cShad.getContext('2d')!
    sc.fillStyle = '#000'
    sc.fillRect(0, 0, W, H)
    sc.globalCompositeOperation = 'destination-out'
    sc.beginPath()
    sc.ellipse(271, 243, 163, 117, Math.PI / 2, 0, Math.PI * 2)
    sc.fill()
    ic.globalCompositeOperation = 'source-atop'
    ic.shadowColor = '#000'
    ic.shadowBlur = 16
    ic.drawImage(cShad, 0, 0)

    // The supplied one-piece fallback has a taller, slightly wider opening.
    if (hasOfficial) ctx.drawImage(cIllu, 0, 0)
    else ctx.drawImage(cIllu, 154, 80, 234, 326, 145, 47, 261, 354)
  }

  // ===== LAYER 2: OFFICIAL CARDMONYOS FRAME LAYERS (all 540x670 at (0,0) in exact drawFrame order) =====
  if (hasOfficial) {
    const drawLayer = (k: string) => {
      if (imgPool[k]) ctx.drawImage(imgPool[k], 0, 0)
    }
    drawLayer('frameNeutral')
    if (dragon) drawLayer('dragon')
    drawLayer('textBg')
    if (tribe) drawLayer('raceBg')
    if (rarity !== 'free') {
      drawLayer('raBase')
      const raMap: Record<string, string> = {
        common: 'raCommon',
        rare: 'raRare',
        epic: 'raEpic',
        legendary: 'raLegendary',
      }
      if (raMap[rarity]) drawLayer(raMap[rarity])
    }
    drawLayer('nameBg')
    drawLayer('costIcon')
    drawLayer('atkIcon')
    drawLayer('hpIcon')
  } else if (imgPool.blankFrame) {
    ctx.drawImage(imgPool.blankFrame, 44, 34, 452, 610)
    if (rarity !== 'free') {
      ctx.save()
      ctx.translate(271, 417)
      ctx.rotate(Math.PI / 4)
      ctx.fillStyle = gem[rarity]
      ctx.strokeStyle = '#644127'
      ctx.lineWidth = 4
      ctx.fillRect(-11, -11, 22, 22)
      ctx.strokeRect(-11, -11, 22, 22)
      ctx.restore()
    }
  }

  // ===== LAYER 3: EXACT CARDMONYOS TEXT & NUMBERS =====
  ctx.save()
  if (!hasOfficial) ctx.translate(0, -16)
  drawStrokedName(ctx, name)
  ctx.restore()
  ctx.save()
  if (!hasOfficial) ctx.translate(0, -16)
  drawCardDescription(ctx, kws, desc)
  ctx.restore()
  drawRace(ctx, tribe)

  // Cost: 114px at (112, 123)
  drawStrokedNumber(ctx, String(cost), 112, 123, statSize(cost) + 6, '#fff')

  // Attack: 106.7px at (118, 592) — live color feedback (gold override / green buff / white base)
  const atkColor = atkOverride ? '#fde047' : atk > baseAtk ? '#4ade80' : '#fff'
  drawStrokedNumber(ctx, String(atk), 118, 592, statSize(atk), atkColor)

  // Health: 106.7px at (432, 594) — live color feedback (green buff / white base)
  const hpColor = hp < Math.max(baseHp, m.maxHp) ? '#f87171' : hp > baseHp ? '#4ade80' : '#fff'
  drawStrokedNumber(ctx, String(hp), 432, 594, statSize(hp), hpColor)

  // Crop transparent outer padding (CardmonyOS 540x670 has ~45px transparent margin around the card)
  const trim = document.createElement('canvas')
  trim.width = 488
  trim.height = 640
  const tctx = trim.getContext('2d')!
  tctx.drawImage(cv, 26, 15, 488, 640, 0, 0, 488, 640)

  // Half-deployment visual: crisp vertical split down the center (left half bright, right half dark)
  if (halfSplit) {
    const midX = 245 // exact card centerline (271 - 26)
    const rw = trim.width - midX
    const imgData = tctx.getImageData(midX, 0, rw, trim.height)
    const d = imgData.data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue
      const r = d[i],
        g = d[i + 1],
        b = d[i + 2]
      const lum = 0.299 * r + 0.587 * g + 0.114 * b
      d[i] = Math.round((r * 0.22 + lum * 0.78) * 0.28)
      d[i + 1] = Math.round((g * 0.22 + lum * 0.78) * 0.29)
      d[i + 2] = Math.round((b * 0.22 + lum * 0.78) * 0.34)
    }
    tctx.putImageData(imgData, midX, 0)
    // Subtle seam clipped strictly inside the card silhouette
    tctx.save()
    tctx.globalCompositeOperation = 'source-atop'
    tctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
    tctx.fillRect(midX, 0, 2, trim.height)
    tctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
    tctx.fillRect(midX - 1, 0, 1, trim.height)
    tctx.restore()
  }

  const url = trim.toDataURL('image/png')
  if (liveCardCache.size >= 64) liveCardCache.delete(liveCardCache.keys().next().value!)
  liveCardCache.set(cacheKey, url)
  return url
}

let deckBackLayerCache: string | null = null
export function renderDeckBackLayerDataURL() {
  if (deckBackLayerCache) return deckBackLayerCache

  const cv = document.createElement('canvas')
  cv.width = 540
  cv.height = 670
  const ctx = cv.getContext('2d')!
  if (imgPool.frameNeutral) {
    ctx.drawImage(imgPool.frameNeutral, 0, 0)
  } else if (imgPool.blankFrame) {
    ctx.drawImage(imgPool.blankFrame, 44, 34, 452, 610)
  }
  const trim = document.createElement('canvas')
  trim.width = 488
  trim.height = 640
  trim.getContext('2d')!.drawImage(cv, 26, 15, 488, 640, 0, 0, 488, 640)
  deckBackLayerCache = trim.toDataURL('image/png')
  return deckBackLayerCache
}
if (typeof document !== 'undefined') {
  void preloadCardLayers().catch((error) => {
    if (cardPack) console.error('本地卡面素材解码失败', error)
  })
  if (import.meta.env.DEV && !cardPack) {
    void import('./webfonts.css').then(async () => {
      await Promise.allSettled(
        fonts.map(({ weight, family }) => document.fonts.load(weight + ' 30px "' + family + '"')),
      )
      refresh()
    })
  }
}
