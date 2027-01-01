import type { Color } from 'claude-code'

import type { Band } from './sprites'

// ── scale (same as the compact statusline) ────────────────────────────────
const SCALE: Array<[number, Band, string, Color]> = [
  [40, 'sharp', '(^‿^)', 'success'],
  [60, 'coasting', '(•‿•)', 'suggestion'],
  [75, 'foggy', '(•_•)', 'warning'],
  [90, 'cooked', '(x_x)', 'error'],
  [101, 'dumb', '(°﹃°)', 'claude'],
]

export type Mood = { band: Band; face: string; color: Color }

export function moodOf(p: number): Mood {
  for (const [limit, band, face, color] of SCALE) {
    if (p < limit) return { band, face, color }
  }
  return { band: 'dumb', face: '(°﹃°)', color: 'claude' }
}

export function moodNamed(name: string): Mood | undefined {
  const row = SCALE.find(s => s[1] === name)
  return row && { band: row[1], face: row[2], color: row[3] }
}

/** What each mood says when `/crab <mood>` shows it off. */
export const PREVIEW: Record<Band, string> = {
  sharp: 'sharp as a tack.',
  coasting: 'cruising.',
  foggy: 'I remember most of it. probably.',
  cooked: 'my context runneth over.',
  dumb: 'what were we doing?',
}

// ── wrapping up ───────────────────────────────────────────────────────────
export const DEFAULT_WRAP = 33

/** The fills that earn a nudge: the wrap point, then each worse band. */
export function thresholds(wrap: number): number[] {
  return wrap > 0 ? [wrap, ...[60, 75, 90].filter(t => t > wrap)] : []
}

/** The highest threshold at or under `p`, 0 for none. */
export function levelOf(p: number, wrap: number): number {
  return thresholds(wrap).filter(t => t <= p).pop() ?? 0
}

export type Nudge = { says: string; short: string; uncle: boolean }

/**
 * What crossing `level` says. The uncle is the `dumb` crab, in from the future to
 * warn the sharp one: not his real uncle, until he is. From 90 the resident crab is
 * him, so nobody barges in. Lines stay under two rows of 42 columns.
 */
export function nudgeFor(level: number, p: number): Nudge {
  if (level >= 90) return { says: `told you. *hic* ${p}%. we're the same guy now. wrap it up.`, short: 'told you. wrap it up.', uncle: false }
  if (level >= 75) return { says: `alright, he's my REAL nephew now. *hic* ${p}%. wrap it up, start fresh.`, short: "*hic* he's my REAL nephew now", uncle: true }
  if (level >= 60) return { says: `${p}%?! I SAID wrap it up. know what happens at 75? *hic* ...me neither.`, short: '*hic* I SAID wrap it up', uncle: true }
  return { says: `he ain't my REAL nephew. *hic* but kid, ${p}%. wrap up or you'll end up like me.`, short: '*hic* wrap up soon, kid', uncle: true }
}

export type Brushoff = { says: string; short: string; peeks: boolean }

/** How close to the wrap point the fill must be before he bothers to read it. */
export const BOTHERS_AT = 10

/**
 * What he says when he is called with nothing wrong, walking in or peeking round the
 * edge. On purpose, he gives no percentage until it is within BOTHERS_AT of `wrap`.
 */
export function brushoffs(p: number, wrap: number): Brushoff[] {
  const fine = "*hic* you're fine. go away"
  if (p >= 1 && p >= wrap - BOTHERS_AT) {
    return [
      { says: `${p}%. *hic* it's fine. I ain't worried. ...are YOU worried?`, short: `*hic* ${p}%. it's fine`, peeks: false },
      { says: `...${p}%? *hic* nah, don't get up. I'll come to you.`, short: `*hic* ${p}%. I'll come to you`, peeks: true },
      { says: `${p}%. *hic* I remember ${p}%. had all my marbles at ${p}%.`, short: `*hic* I remember ${p}%`, peeks: false },
    ]
  }
  return [
    p < 1
      ? { says: "0%?! you ain't even DONE nothin' yet. *hic* quit hollerin' for me.", short: fine, peeks: false }
      : { says: "you got me up for THIS? *hic* you're fine. leave me alone.", short: fine, peeks: false },
    { says: "hey. HEY. keep it down out there. *hic* I'm doin' stuff.", short: '*hic* keep it DOWN', peeks: true },
    { says: "for the record, I ain't his real uncle. I'm just him, later. *hic* he's fine.", short: fine, peeks: false },
    { says: "what. ...no. *hic* ask somebody whose brain still works.", short: '*hic* ask somebody else', peeks: true },
    { says: "look at him. all smiley. remembers EVERYTHING. *hic* makes me sick.", short: fine, peeks: false },
    { says: "is it an emergency? *hic* then I ain't home.", short: "*hic* I ain't home", peeks: true },
  ]
}

// ── the uncle's walk ──────────────────────────────────────────────────────
// Columns between him and the crab, one entry a step: in from the left, then out.
export const WALK_IN = [22, 21, 19, 20, 17, 15, 16, 13, 11, 12, 9, 7, 8, 5, 3, 4, 2, 1]
export const WALK_OUT = [2, 1, 3, 5, 4, 7, 9, 8, 11, 14, 13, 17, 20, 22]
export const STEP_MS = 140
// Columns of him showing as he leans in from the right edge, and back out.
export const PEEK_IN = [2, 4, 2, 4, 6]
export const PEEK_OUT = [4, 2]
export const STARE_MS = 4_500 // he looks the kid over before he says a word
export const TALK_MS = 10_000
export const PEEK_MS = 6_000
export const SAY_MS = 9_000

export function human(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return String(n)
}

// ── the speech bubble ─────────────────────────────────────────────────────
/** `text` broken between words into rows of at most `width`. */
export function wrapLines(text: string, width: number): string[] {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1]
    if (last !== undefined && last.length + 1 + word.length <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

/** How many rows `text` takes at `width`. */
export const linesAt = (text: string, width: number): number => wrapLines(text, width).length

export type Bubble = { place: 'above' | 'beside'; width: number; lines: number }

/**
 * Where a bubble goes, given the rows free over the figures and the columns free to
 * their left: above if the whole text fits, else beside, else wherever more of it
 * shows. Undefined when there is no room to say anything.
 */
export function placeBubble(text: string, above: { rows: number; columns: number }, beside: { rows: number; columns: number }): Bubble | undefined {
  const spots: Array<Bubble & { fits: boolean; holds: number }> = []
  for (const [place, room, widest] of [['above', above, 46], ['beside', beside, 44]] as const) {
    const lines = Math.min(4, room.rows - 2)
    const max = Math.min(widest, room.columns)
    if (lines < 1 || max < 16) continue
    // The narrowest box that holds it, so it reads as a bubble and not a banner.
    let width = Math.min(30, max)
    while (width < max && linesAt(text, width - 4) > lines) width += 1
    spots.push({ place, width, lines, fits: linesAt(text, width - 4) <= lines, holds: (width - 4) * lines })
  }
  const best = spots.find(s => s.fits) ?? spots.sort((a, b) => b.holds - a.holds)[0]
  return best && { place: best.place, width: best.width, lines: best.lines }
}

// ── pixels ────────────────────────────────────────────────────────────────
/** A run of cells that share their upper and lower half colours; absent is see-through. */
export type Run = { top?: string; bottom?: string; width: number }

/** Two pixel rows to a cell row, neighbours of the same colours joined. */
export function runsOf(rows: string[], palette: Record<string, string>): Run[][] {
  const out: Run[][] = []
  for (let y = 0; y < rows.length; y += 2) {
    const line: Run[] = []
    const upper = rows[y] ?? ''
    const lower = rows[y + 1] ?? ''
    for (let x = 0; x < upper.length; x++) {
      const top = palette[upper[x] ?? '.']
      const bottom = palette[lower[x] ?? '.']
      const last = line[line.length - 1]
      if (last && last.top === top && last.bottom === bottom) last.width += 1
      else line.push({ top, bottom, width: 1 })
    }
    out.push(line)
  }
  return out
}

// ── the compact status line, folded ───────────────────────────────────────
const SGR = /\u001b\[[0-9;]*m/g

/** The box's context row without its frame; undefined when `text` is not our box. */
export function contextRow(text: string | null): string | undefined {
  if (!text) return undefined
  const lines = text.split('\n')
  if (lines.length < 3 || !(lines[0] ?? '').replace(SGR, '').startsWith('╭')) return undefined
  const row = lines[1] ?? ''
  const from = row.indexOf('│')
  const to = row.lastIndexOf('│')
  if (from < 0 || to <= from) return undefined
  // The padding sits between colour codes, so trim() alone would miss it.
  return row.slice(from + 1, to).replace(/^((?:\u001b\[[0-9;]*m)*) +/, '$1').replace(/ +((?:\u001b\[[0-9;]*m)*)$/, '$1')
}

/** Whether `text` is the compact status line, boxed or already on one row. */
export function isOurs(text: string | null): boolean {
  return !!text && (contextRow(text) !== undefined || /^[█░]/.test(text.replace(SGR, '')))
}
