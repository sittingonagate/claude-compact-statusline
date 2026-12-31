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
 * warn the sharp one. From 90 the resident crab is him, so nobody barges in.
 */
export function nudgeFor(level: number, p: number): Nudge {
  if (level >= 90) return { says: `${p}%. told you. we're the same guy now. wrap up.`, short: 'told you. wrap up.', uncle: false }
  if (level >= 75) return { says: `${p}%. *hic* welcome to the family, kid. wrap up, start fresh.`, short: '*hic* wrap up, start fresh', uncle: true }
  if (level >= 60) return { says: `${p}%?! I SAID wrap it up. you know what happens at 75? *hic* ...me neither.`, short: '*hic* I SAID wrap it up', uncle: true }
  return { says: `*hic* hey. kid. ${p}% already. wrap up soon or you'll end up like me.`, short: '*hic* wrap up soon, kid', uncle: true }
}

// ── the uncle's walk ──────────────────────────────────────────────────────
// Columns between him and the crab, one entry a step: in from the left, then out.
export const WALK_IN = [22, 21, 19, 20, 17, 15, 16, 13, 11, 12, 9, 7, 8, 5, 3, 4, 2, 1]
export const WALK_OUT = [2, 1, 3, 5, 4, 7, 9, 8, 11, 14, 13, 17, 20, 22]
export const STEP_MS = 140
export const STAY_MS = 12_000
export const SAY_MS = 9_000

export function human(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return String(n)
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
