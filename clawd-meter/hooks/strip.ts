// The strip over the message box in the apps: dials on the left, the crab on the right.
// Pure drawing, no `$`. Each picture is one SVG that plays by itself (SMIL), so the
// conversation is not redrawn for every blink. That method, and the segmented dials, are
// Fynn Hansen's, from fynn-mods (MIT): see THIRD-PARTY-NOTICES.md.
import type { SessionPromptCache, SessionRateLimit } from 'claude-code'

import { PEEK_IN, PEEK_MS, PEEK_OUT, STARE_MS, STEP_MS, TALK_MS, WALK_IN, WALK_OUT, human, moodOf, wrapLines } from './scenes'
import { DETAIL, PALETTE, type Band } from './sprites'

export const STRIP_H = 80
/** Layout in the apps counts in cells of about this many pixels (fynn-mods' measurement). */
export const PX_PER_CELL = 7.8
const S = 3 // screen pixels to a sprite pixel
export const CRAB_PX = 24 * S
const FONT = "ui-monospace, 'Cascadia Mono', Consolas, Menlo, monospace"
// Plain greys and mid tones, readable on a light or a dark app alike.
const GREY = '#8f8f8f'
const GREEN = '#4fb477'
const AMBER = '#d9a13b'
const RED = '#d9534f'
const MOOD: Record<Band, string> = { sharp: GREEN, coasting: '#6f97ea', foggy: AMBER, cooked: RED, dumb: '#d97757' }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const num = (n: number) => String(Math.round(n * 100) / 100)
const svg = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`

export type Picture = { source: string; alt: string; width: number; height: number }

// ── dials ─────────────────────────────────────────────────────────────────
export type Dial = {
  label: string
  /** 0 to 1. */
  fill: number
  color: string
  main: string
  sub?: string
  /** 0 to 1: a mark across the ring. */
  notch?: number
  alt: string
}

const SEGMENTS = 28
const DIAL_W = 68
const R = 25

const MIN = 60_000
/** `12m`, `2h14`, `3d4h`. */
export function span(ms: number): string {
  const m = Math.max(0, Math.floor(ms / MIN))
  if (m < 1) return '<1m'
  if (m < 60) return `${m}m`
  if (m < 24 * 60) return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`
  return `${Math.floor(m / 1440)}d${Math.floor((m % 1440) / 60)}h`
}

/** `guess`: the figure is an estimate of what is loaded before the first reply. */
export function contextDial(p: number | undefined, tokens: number, wrap: number, guess = false): Dial {
  const notch = wrap > 0 ? wrap / 100 : undefined
  if (p === undefined) return { label: 'context', fill: 0, color: GREY, main: '–', notch, alt: 'Context: not measured yet' }
  const { band } = moodOf(p)
  const full = `${guess ? '~' : ''}${Math.round(p)}%`
  return {
    label: 'context', fill: p / 100, color: MOOD[band], main: full, sub: tokens > 0 ? human(tokens) : undefined, notch,
    alt: guess ? `Context about ${Math.round(p)}% full before the first reply` : `Context ${full} full, ${band}`,
  }
}

/** From this many tokens, a cold cache is worth a red dial. */
export const BIG = 150_000

/** How long the conversation stays cheap to carry on. Full when just used, draining until it is cold. */
export function cacheDial(cache: SessionPromptCache | undefined, now: number): Dial {
  const dial = { label: 'cache', fill: 0, color: GREY }
  if (!cache) return { ...dial, main: '–', alt: 'Cache: nothing sent yet' }
  const ttl = cache.ttl === '5m' ? 5 * MIN : 60 * MIN
  const left = (cache.expiresAt ?? 0) - now
  if (left > 0) {
    return {
      ...dial, fill: Math.min(1, left / ttl), color: left <= (cache.ttl === '5m' ? MIN : 5 * MIN) ? AMBER : GREEN,
      main: span(left), sub: `of ${cache.ttl}`, alt: `Cache warm for ${span(left)} more of ${cache.ttl}`,
    }
  }
  const again = cache.recacheTokens ?? 0
  const big = again >= BIG
  return {
    ...dial, fill: big ? 1 : 0, color: big ? RED : GREY, main: 'cold', sub: again > 0 ? human(again) : undefined,
    alt: `Cache cold${again > 0 ? `: the next message stores ${human(again)} tokens again` : ''}`,
  }
}

/** The plan's windows, as far as the last response reported them. */
export function limitDials(limits: readonly SessionRateLimit[], now: number): Dial[] {
  return ([['five_hour', '5h'], ['seven_day', 'week']] as const).flatMap(([kind, label]) => {
    const w = limits.find(l => l.kind === kind)
    if (!w) return []
    const at = w.resetsAt ? Date.parse(w.resetsAt) : NaN
    const left = at - now
    // Past its reset the reading is from the window before.
    const used = left <= 0 ? 0 : w.percentUsed
    const sub = left > 0 ? span(left) : undefined
    return [{
      label, fill: used / 100, color: used >= 85 ? RED : used >= 60 ? AMBER : GREEN, main: `${Math.round(used)}%`, sub,
      alt: `${label === '5h' ? '5-hour' : 'Weekly'} limit ${Math.round(used)}% used${sub ? `, resets in ${sub}` : ''}`,
    }]
  })
}

function dialSvg(d: Dial, x: number): string {
  const cx = x + DIAL_W / 2
  const cy = 31
  const at = (a: number, r: number) => `${num(cx + r * Math.sin(a))} ${num(cy - r * Math.cos(a))}`
  const on = d.fill > 0 ? Math.max(1, Math.min(SEGMENTS, Math.round(d.fill * SEGMENTS))) : 0
  const step = (2 * Math.PI) / SEGMENTS
  const arcs = (from: number, to: number) => {
    let path = ''
    for (let i = from; i < to; i++) path += `M${at(i * step + 0.03, R)}A${R} ${R} 0 0 1 ${at((i + 1) * step - 0.03, R)}`
    return path
  }
  let out = ''
  if (on < SEGMENTS) out += `<path d="${arcs(on, SEGMENTS)}" fill="none" stroke="#808080" stroke-opacity="0.32" stroke-width="6"/>`
  if (on > 0) out += `<path d="${arcs(0, on)}" fill="none" stroke="${d.color}" stroke-width="6"/>`
  if (d.notch !== undefined) {
    const line = `M${at(2 * Math.PI * d.notch, R - 6)}L${at(2 * Math.PI * d.notch, R + 6)}`
    out += `<path d="${line}" stroke="#2a2a2a" stroke-width="5"/><path d="${line}" stroke="#f4f1ea" stroke-width="2.5"/>`
  }
  const text = (y: number, size: number, fill: string, s: string, weight = '') =>
    `<text x="${cx}" y="${y}" text-anchor="middle" font-family="${FONT}" font-size="${size}" fill="${fill}"${weight}>${esc(s)}</text>`
  out += text(cy + (d.sub ? 2 : 5), d.main.length > 4 ? 11 : 13, d.color, d.main, ' font-weight="600"')
  if (d.sub) out += text(cy + 13, 9, GREY, d.sub)
  return out + text(75, 11, GREY, d.label)
}

export function dialsPicture(dials: readonly Dial[]): Picture {
  const width = dials.length * DIAL_W
  return { source: svg(width, STRIP_H, dials.map((d, i) => dialSvg(d, i * DIAL_W)).join('')), alt: dials.map(d => d.alt).join('. '), width, height: STRIP_H }
}

// ── things that move ──────────────────────────────────────────────────────
/** What shows from `from` milliseconds until the next cut. */
type Cut = { from: number; body: string }
type Play = { period: number; loops: boolean; lag?: number }

/** The cuts as one self-playing group: each distinct body once, switched on and off by opacity. */
function play(cuts: readonly Cut[], { period, loops, lag = 0 }: Play): string {
  const bodies = [...new Set(cuts.map(c => c.body))]
  if (bodies.length === 1) return bodies[0] ?? ''
  const begin = lag > 0 ? ` begin="-${(lag / 1000).toFixed(2)}s"` : ''
  const ends = loops ? ' repeatCount="indefinite"' : ' fill="freeze"'
  return bodies.map(body => {
    if (!body) return ''
    const keys: Array<[number, 0 | 1]> = []
    for (const c of cuts) {
      const shown = c.body === body ? 1 : 0
      if (keys[keys.length - 1]?.[1] !== shown) keys.push([c.from / period, shown])
    }
    return `<g opacity="${keys[0]?.[1]}"><animate attributeName="opacity" calcMode="discrete" dur="${(period / 1000).toFixed(2)}s"${begin}${ends}` +
      ` values="${keys.map(k => k[1]).join(';')}" keyTimes="${keys.map(k => String(+k[0].toFixed(5))).join(';')}"/>${body}</g>`
  }).join('')
}

type Pixel = [x: number, y: number, c: string]

/** Sprite pixels as paths, one a colour; `x` and the clip are in sprite pixels. */
function paint(pixels: readonly Pixel[], x = 0, clip = 24): string {
  const grid = new Map<string, string>() // later pixels paint over earlier ones
  for (const [px, py, c] of pixels) if (px >= 0 && px < clip && py < 16) grid.set(`${py},${px}`, c)
  const runs: Record<string, string> = {}
  for (let y = -8; y < 16; y++) {
    for (let at = 0; at < 24;) {
      const c = grid.get(`${y},${at}`)
      let to = at + 1
      while (c && grid.get(`${y},${to}`) === c) to++
      if (c) {
        // Sprite row 14 is his feet: they stand on the bottom edge.
        const w = (to - at) * S
        runs[c] = `${runs[c] ?? ''}M${(x + at) * S} ${STRIP_H - 15 * S + y * S}h${w}v${S}h-${w}z`
      }
      at = to
    }
  }
  return Object.entries(runs).map(([c, d]) => `<path fill="${PALETTE[c]}" d="${d}"/>`).join('')
}

const TICK = 120
/** A loop of `ticks`, asking `at` for each and keeping only the changes. */
function loop(ticks: number, at: (tick: number) => string, moves: boolean): string {
  const cuts: Cut[] = []
  for (let t = 0; t < (moves ? ticks : 1); t++) {
    const body = at(t)
    if (cuts[cuts.length - 1]?.body !== body) cuts.push({ from: t * TICK, body })
  }
  return play(cuts, { period: ticks * TICK, loops: true })
}

/** Which pixels of a sprite are not him: the sparkle, the fog, the steam, the drool. */
const isExtra = (band: Band, c: string) =>
  band === 'sharp' ? c === 'Y' : band === 'foggy' ? c === 'g' || c === 'G' : band === 'dumb' ? c === 'B' || c === 'G' : c === 'G'

const LEG_TOP = 12
const isEye = (c: string, y: number) => (c === 'K' || c === 'W') && y >= 4 && y < 8

/**
 * The crab in one mood, each part on its own loop so the whole never quite repeats.
 * `walks` lifts alternate legs: 1 or 2 for the two steps, 0 standing.
 */
function crab(band: Band, x: number, moves: boolean, { clip = 24, walks = 0 } = {}): string {
  const all: Pixel[] = DETAIL[band].flatMap((row, y) => [...row].flatMap((c, px): Pixel[] => (c === '.' ? [] : [[px, y, c]])))
  const his = all.filter(([, , c]) => !isExtra(band, c))
  const legs = his.filter(([, y]) => y >= LEG_TOP)
  const body = his.filter(([, y]) => y < LEG_TOP)
  // Where an extra covered him, he is there underneath.
  if (band === 'dumb') body.push([11, 11, 'o'])
  if (band === 'foggy') for (let px = 4; px < 20; px++) body.unshift([px, 2, 'h'], [px, 3, px < 19 ? 'O' : 'o'])
  const draw = (pixels: readonly Pixel[]) => paint(pixels, x, clip)
  const skin = band === 'cooked' ? 'c' : 'O'

  const legsAt = (lift: (leg: number) => boolean) =>
    draw(legs.map(([px, y, c]): Pixel => [px, y - (lift(Math.floor((px - 5) / 4)) ? 1 : 0), c]))
  const feet = walks
    ? legsAt(leg => (leg + walks) % 2 === 1)
    : loop(50, t => legsAt(leg => band === 'sharp' && leg === 3 && t > 42 && t % 2 === 1), moves)

  const slow = band === 'foggy' || band === 'dumb' ? 16 : 11
  const torso = loop(slow * 8, t => {
    const down = Math.floor(t / slow) % 2
    const shut = (band === 'coasting' || band === 'foggy') && (t % 41 < 2 || (band === 'foggy' && t % 53 < 9))
    const look = band === 'coasting' && t > slow * 6 ? (t > slow * 7 ? -1 : 1) : 0
    const shake = band === 'cooked' && t % 23 < 3 ? t % 2 : 0
    const face: Pixel[] = []
    const rest = body.map(([px, y, c]): Pixel => {
      if (!(shut || look) || !isEye(c, y)) return [px, y, c]
      face.push(shut ? [px, y, y === 7 ? 'K' : skin] : [px + look, y, c])
      return [px, y, skin]
    })
    return draw([...rest, ...face].map(([px, y, c]): Pixel => [px + shake, y + down, c]))
  }, moves && !walks)

  return feet + torso + extras(band, draw, moves)
}

function extras(band: Band, draw: (pixels: readonly Pixel[]) => string, moves: boolean): string {
  if (band === 'sharp') {
    const arms: Pixel[] = [[22, 0, 'Y'], [21, 1, 'Y'], [23, 1, 'Y'], [22, 2, 'Y']]
    return loop(17, t => (t > 11 ? '' : draw([[22, 1, 'Y'], ...(t < 2 || t > 9 ? [] : arms)])), moves)
  }
  if (band === 'foggy') {
    const fog = DETAIL.foggy.slice(0, 4).flatMap((row, y) => [...row].flatMap((c, px): Pixel[] => (c === 'g' || c === 'G' ? [[px, y, c]] : [])))
    return loop(88, t => draw(fog.map(([px, y, c]): Pixel => [px + Math.round(2 - 2 * Math.cos((t / 88) * 2 * Math.PI)), y, c])), moves)
  }
  if (band === 'cooked') {
    // Each wisp rises from his head and is gone.
    return [7, 12, 17].map((px, i) => loop(12 + i, t => {
      const k = (t + i * 4) % (12 + i)
      if (k > 8) return ''
      const up = Math.floor(k / 3)
      const bend = Math.floor(k / 2) % 2
      return draw([[px + bend, 1 - up, 'G'], [px + 1 - bend, -up, 'G']])
    }, moves)).join('')
  }
  if (band === 'dumb') {
    const drool = loop(34, t => {
      if (t >= 27) return ''
      if (t >= 23) return draw([[11, 14, 'B'], [11, 15, 'B']])
      return draw(Array.from({ length: Math.min(4, 1 + Math.floor(t / 5)) }, (_, i): Pixel => [11, 11 + i, 'B']))
    }, moves)
    const nothing = loop(21, t => (t > 14 ? '' : draw(([[20, 1, 'G'], [21, 0, 'G'], [22, 1, 'G']] as Pixel[]).filter((_, i) => t >= i * 3))), moves)
    return drool + nothing
  }
  return ''
}

const still = (band: Band) => `The mascot, ${band}`

/** The crab on his own. */
export function crabPicture(band: Band, moves: boolean): Picture {
  return { source: svg(CRAB_PX, STRIP_H, crab(band, 0, moves)), alt: still(band), width: CRAB_PX, height: STRIP_H }
}

// ── visits ────────────────────────────────────────────────────────────────
export type Visit = { kind: 'say' | 'uncle' | 'peek'; text: string; band: Band }

const CHAR = 7.22 // a 12 px monospace glyph
const LINE = 15

/** A bubble whose right edge is at `right`, in the room from the left edge to there. */
function bubble(text: string, right: number, stroke: string): string {
  const room = Math.floor((right - 2 - 20) / CHAR)
  if (room < 8) return ''
  let wide = Math.min(room, 26)
  while (wide < room && wrapLines(text, wide).length > 3) wide++
  const all = wrapLines(text, wide)
  const lines = all.slice(0, 4)
  if (all.length > 4) lines[3] = `${(lines[3] ?? '').slice(0, wide - 1)}…`
  const w = Math.ceil(Math.max(...lines.map(l => l.length)) * CHAR) + 20
  const h = lines.length * LINE + 11
  const x = right - w
  const y = Math.max(2, Math.round((STRIP_H - h) / 2) - 4)
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="#1e1e1e" stroke="${stroke}" stroke-width="1.5"/>` +
    lines.map((l, i) => `<text x="${x + 10}" y="${y + 16 + i * LINE}" font-family="${FONT}" font-size="12" fill="#ece9e2">${esc(l)}</text>`).join('')
}

/** How long a visit takes, start to finish. */
export const UNCLE_MS = WALK_IN.length * STEP_MS + STARE_MS + TALK_MS + WALK_OUT.length * STEP_MS

/**
 * Someone saying something: the crab, or the uncle's whole visit as one picture that
 * plays through once. `lag` is how far in it already is, for a picture drawn late.
 */
export function visitPicture(visit: Visit, resident: Band, width: number, moves: boolean, lag = 0): Picture {
  const cols = Math.floor(width / S)
  const home = cols - 24
  const at = (px: number) => px * S - 6 // a bubble's right edge, beside a figure at `px`
  const base = { alt: `${still(resident)}. ${visit.kind === 'say' ? 'He says' : 'His uncle says'}: ${visit.text}`, width, height: STRIP_H }
  const once = (cuts: Cut[], period: number) => play(cuts, { period, loops: false, lag })

  if (visit.kind === 'say') return { ...base, source: svg(width, STRIP_H, crab(visit.band, home, moves) + bubble(visit.text, at(home), MOOD[visit.band])) }

  if (visit.kind === 'peek') {
    const leave = PEEK_IN.length * STEP_MS + PEEK_MS
    const period = leave + PEEK_OUT.length * STEP_MS + TICK
    const scene = (cells: number) => {
      const shows = cells * 2 // terminal columns are two sprite pixels
      return crab(resident, home - shows, moves) + (shows ? crab('dumb', cols - shows, moves, { clip: shows }) : '')
    }
    if (!moves) return { ...base, source: svg(width, STRIP_H, scene(6) + bubble(visit.text, at(home - 12), AMBER)) }
    const cuts = [
      ...PEEK_IN.map((n, i) => ({ from: i * STEP_MS, body: scene(n) })),
      ...PEEK_OUT.map((n, i) => ({ from: leave + i * STEP_MS, body: scene(n) })),
      { from: period - TICK, body: scene(0) },
    ]
    const from = (PEEK_IN.length + 3) * STEP_MS
    return { ...base, source: svg(width, STRIP_H, once(cuts, period) + once([{ from: 0, body: '' }, { from, body: bubble(visit.text, at(home - 12), AMBER) }, { from: leave, body: '' }], period)) }
  }

  // The uncle. His gaps to the crab are terminal columns; here they stretch to the room there is.
  const near = Math.max(0, home - 24 - 2)
  const far = near / Math.max(...WALK_IN)
  const spot = (gap: number) => Math.max(0, Math.round(near - (gap - 1) * far))
  const arrive = WALK_IN.length * STEP_MS
  const talk = arrive + STARE_MS
  const leave = talk + TALK_MS
  // No room for two: he takes the crab's place, as in a narrow terminal.
  const alone = home < 24
  const host = alone ? '' : crab(resident, home, moves)
  const stand = alone ? home : spot(1)
  if (!moves) return { ...base, source: svg(width, STRIP_H, host + crab('dumb', stand, false) + bubble(visit.text, at(stand), AMBER)) }
  const step = (gap: number, i: number) => crab('dumb', alone ? home : spot(gap), false, { walks: 1 + (i % 2) })
  const cuts = [
    ...WALK_IN.map((gap, i) => ({ from: i * STEP_MS, body: step(gap, i) })),
    { from: arrive, body: crab('dumb', stand, true) },
    ...WALK_OUT.map((gap, i) => ({ from: leave + i * STEP_MS, body: step(gap, i) })),
    { from: UNCLE_MS, body: '' },
  ]
  const period = UNCLE_MS + TICK
  return {
    ...base,
    source: svg(width, STRIP_H, host + once(cuts, period) + once([{ from: 0, body: '' }, { from: talk, body: bubble(visit.text, at(stand), AMBER) }, { from: leave, body: '' }], period)),
  }
}
