import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement } from 'claude-code'

import {
  DEFAULT_WRAP, PREVIEW, SAY_MS, STAY_MS, STEP_MS, WALK_IN, WALK_OUT,
  contextRow, human, isOurs, levelOf, moodNamed, moodOf, nudgeFor, runsOf,
} from './scenes'
import { BANDS, PALETTE, SPRITES, type Band } from './sprites'

const percent = atom({ plugin: 'clawd-meter', key: 'percent' } as const, 0)
const tokens = atom({ plugin: 'clawd-meter', key: 'tokens' } as const, 0)
const nudged = atom({ plugin: 'clawd-meter', key: 'nudged' } as const, 0)

// ── sizes, in cells ───────────────────────────────────────────────────────
const CRAB_W = 12
const CRAB_H = 4
const LABEL_H = 1 // under him in the desktop app, which has no status line to say it
const BUBBLE_H = 6 // up to four lines and a border
// Under this many rows (a phone with its keyboard up) the crab steps out and the
// status line folds to one row. compact.py uses the same number.
const SHORT_ROWS = 24

const ASK_PROMPT = (q: string) =>
  'Side question from the user, asked with /ask while you keep working. Answer it directly from ' +
  'what is in this conversation, in at most two short sentences (under 200 characters), plain text, ' +
  "no markdown, no preamble. If the conversation doesn't say, answer that in one line.\n\nQuestion: " + q

/** Something happening for a few seconds: the crab talking, or the uncle's visit. */
type Act =
  | { kind: 'say'; text: string; band?: Band }
  | { kind: 'uncle'; text: string; short: string; gap: number; talks: boolean }

let mode: 'image' | 'cells' = 'cells'
let wrapAt = DEFAULT_WRAP
let uncleOn = true
let shortRows = SHORT_ROWS
let hidden = false
let act: Act | undefined
let stopAct: (() => void) | undefined

function plain(md: string): string {
  return md.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim()
}

function show($: EngineInterface, next: Act | undefined) {
  act = next
  $.ui.invalidate('ui.render')
}

function endAct($: EngineInterface) {
  stopAct?.()
  stopAct = undefined
  show($, undefined)
}

/** The crab says `text` for `ms`, wearing `band`'s face if one is named. */
function say($: EngineInterface, text: string, ms: number, band?: Band) {
  endAct($)
  show($, { kind: 'say', text, band })
  const timer = $.clock.after(ms, () => endAct($))
  stopAct = () => timer.cancel()
}

/** He stumbles in, has his say, and stumbles off. */
function uncle($: EngineInterface, text: string, short: string) {
  endAct($)
  const stay = Math.round(STAY_MS / STEP_MS)
  let step = 0
  const frame = () => {
    const out = step - WALK_IN.length - stay
    if (step < WALK_IN.length) show($, { kind: 'uncle', text, short, gap: WALK_IN[step] ?? 1, talks: false })
    else if (step === WALK_IN.length) show($, { kind: 'uncle', text, short, gap: 1, talks: true })
    else if (out >= WALK_OUT.length) return endAct($)
    else if (out >= 0) show($, { kind: 'uncle', text, short, gap: WALK_OUT[out] ?? 22, talks: false })
    step += 1
  }
  frame()
  const timer = $.clock.every(STEP_MS, frame)
  stopAct = () => timer.cancel()
}

function nudge($: EngineInterface, level: number, p: number) {
  const said = nudgeFor(level, p)
  if (said.uncle && uncleOn) uncle($, said.says, said.short)
  else say($, said.uncle ? `${p}%. good spot to wrap up once this thread's done.` : said.says, SAY_MS)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const forced = await $.env.get('CLAWD_METER_MODE')
    const term = (await $.env.get('TERM')) ?? ''
    mode = forced === 'image' || (forced !== 'cells' && forced !== 'raster' && /ghostty|kitty/.test(term)) ? 'image' : 'cells'
    const wrap = Number((await $.env.get('CLAWD_METER_WRAP')) || DEFAULT_WRAP)
    wrapAt = Number.isFinite(wrap) && wrap >= 0 && wrap < 100 ? wrap : DEFAULT_WRAP
    uncleOn = (await $.env.get('CLAWD_METER_UNCLE')) !== '0'
    const short = Number((await $.env.get('CLAWD_METER_SHORT_ROWS')) || SHORT_ROWS)
    shortRows = Number.isFinite(short) && short >= 0 ? short : SHORT_ROWS

    await $.command.register({
      name: 'ask',
      description: 'Ask the mascot a quick side question while Claude keeps working',
      argumentHint: '<question>',
      immediate: true,
    })
    await $.command.register({
      name: 'crab',
      description: 'Hide or show the mascot, preview a mood, or call the uncle in',
      argumentHint: `[${BANDS.join(' | ')} | uncle]`,
      immediate: true,
    })
    hidden = (await $.store.get('hidden')) === true
    const { context } = await $.session.usage()
    if (context.percent !== undefined) {
      const p = context.percent
      await update($, percent, () => p)
      await update($, tokens, () => context.tokens ?? 0)
    }

    return next(e)
  })

  // Raised after each turn of the main conversation, so a nudge lands between turns.
  on('session.measure', async ($, e, next) => {
    const result = await next(e)
    const p = e.context.percent
    if (p === undefined) return result
    await update($, percent, () => p)
    await update($, tokens, () => e.context.tokens ?? 0)
    const level = levelOf(p, wrapAt)
    const before = await read($, nudged)
    if (level !== before) await update($, nudged, () => level) // down again after a fresh start
    if (level > before && !hidden) nudge($, level, p)

    return result
  })

  on('command.run', { command: 'ask' }, async ($, e) => {
    const question = e.args.trim()
    if (!question) return { text: 'Usage: /ask <question>' }
    say($, 'hmm, let me think...', 60_000)
    try {
      const reply = await $.model.fork({ prompt: ASK_PROMPT(question), effort: 'low' })
      return { text: `clawd: ${reply.isAnswered ? plain(reply.text) : `couldn't answer (${reply.reason})`}` }
    } finally {
      endAct($)
    }
  })

  on('command.run', { command: 'crab' }, async ($, e) => {
    const word = e.args.trim().toLowerCase()
    const p = await read($, percent)
    const mood = moodNamed(word)
    if (word && word !== 'uncle' && !mood) {
      return { text: `Usage: /crab hides or shows him. /crab ${BANDS.join(', ')} or uncle shows one off.` }
    }
    if (word || hidden) {
      if (hidden) {
        hidden = false
        await $.store.set('hidden', false)
      }
      if (word === 'uncle') {
        const said = nudgeFor(wrapAt || DEFAULT_WRAP, p)
        uncle($, said.says, said.short)
      } else if (mood) say($, PREVIEW[mood.band], SAY_MS, mood.band)
      else endAct($)

      return {}
    }
    hidden = true
    await $.store.set('hidden', true)
    endAct($)

    return { text: 'The crab is hiding. /crab brings him back.' }
  })

  // The corner: a crab floating over the bottom right of the conversation, moving nothing.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const { maxColumns, floatRows, floatColumns } = e.props
    if (hidden) return next(e)
    if (e.surface === 'terminal' && (e.viewport?.rows ?? shortRows) < shortRows) return next(e)
    // The desktop app has an empty margin beside the message box: stand in it when it fits.
    const inMargin = e.surface !== 'terminal' && maxColumns >= CRAB_W
    const labelled = e.surface !== 'terminal'
    const tall = CRAB_H + (labelled ? LABEL_H : 0)
    if (!inMargin && (floatRows < tall || floatColumns < CRAB_W)) return next(e)

    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const p = await read($, percent)
    const used = await read($, tokens)
    const now = act
    const mood = (now?.kind === 'say' && now.band && moodNamed(now.band)) || moodOf(p)

    const crab = (band: Band, face: string): RenderElement => {
      if (mode === 'image' && 'Image' in ui && e.surface === 'terminal') {
        const { Image } = ui
        return <Image source={{ png: SPRITES[band].png }} columns={CRAB_W} rows={4} alt={face} />
      }
      return (
        <Box flexDirection="column" width={CRAB_W} height={4} flexShrink={0}>
          {runsOf(SPRITES[band].rows, PALETTE).map((line, y) => (
            <Box key={`y${y}`} height={1}>
              {line.map((r, x) => {
                const id = `x${x}`
                if (!r.top && !r.bottom) return <Box key={id} width={r.width} height={1} />
                if (r.top === r.bottom) return <Box key={id} width={r.width} height={1} backgroundColor={r.top} />
                // Half a cell: one box to a glyph, since a font may draw it off the grid.
                return Array.from({ length: r.width }, (_, i) => (
                  <Box key={`${id}-${i}`} width={1} height={1} {...(r.top && r.bottom ? { backgroundColor: r.bottom } : {})}>
                    <Text color={r.top ?? r.bottom}>{r.top ? '▀' : '▄'}</Text>
                  </Box>
                ))
              })}
            </Box>
          ))}
        </Box>
      )
    }

    const resident = (
      <Box flexDirection="column" width={CRAB_W} alignItems="center" flexShrink={0}>
        {crab(mood.band, mood.face)}
        {labelled ? (
          // Over the conversation it needs a solid ground; in the margin nothing is behind it.
          <Text color={mood.color} bold inverse={!inMargin} wrap="truncate">{used > 0 ? `${p}% ${human(used)}` : `${p}%`}</Text>
        ) : null}
      </Box>
    )

    // Who is on stage above the prompt, right to left: the crab (unless he stands in the
    // margin), then the uncle if there is room for two; if not, he takes the crab's place.
    const visitor = now?.kind === 'uncle' ? now : undefined
    const spare = floatColumns - CRAB_W * (inMargin ? 1 : 2)
    const alone = !!visitor && !inMargin && spare < 1
    const gap = visitor ? Math.max(0, Math.min(visitor.gap, spare)) : 0
    const line = now?.kind === 'say' ? now.text : visitor?.talks ? visitor.text : undefined
    const bubbleW = Math.min(30, floatColumns)
    const roomy = floatRows >= tall + BUBBLE_H
    const stage = !inMargin || visitor || line
    const cell = inMargin ? resident : null
    if (!stage || (inMargin && floatColumns < CRAB_W)) return <Box mono width={CRAB_W}>{cell}</Box>

    return (
      <Box mono width={inMargin ? CRAB_W : 0}>
        {cell}
        <Box position="absolute" anchor="above" right={0} flexDirection="column" alignItems="flex-end">
          {line && roomy ? (
            <Box borderStyle="round" borderColor={visitor ? 'warning' : mood.color} paddingX={1} width={bubbleW}>
              <Text maxLines={4}>{line}</Text>
            </Box>
          ) : null}
          <Box flexDirection="row" alignItems="flex-start">
            {visitor ? crab('dumb', '(°﹃°)') : null}
            {visitor && gap > 0 ? <Box width={gap} height={1} /> : null}
            {inMargin || alone ? null : resident}
          </Box>
        </Box>
      </Box>
    )
  })

  // On a short screen the status line gives its rows back, and the face (or the uncle)
  // moves in. Asked again as the height changes, so it follows a phone's keyboard.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const rows = e.viewport?.rows ?? shortRows
    const { text } = e.props
    if (rows >= shortRows || !isOurs(text)) return next(e)
    if (act?.kind === 'uncle') {
      return next({ ...e, props: { ...e.props, text: `\u001b[33m(°﹃°) ${act.short}\u001b[0m` } })
    }
    const row = contextRow(text)
    if (row === undefined) return next(e) // already on one row, face and all
    const { face } = moodOf(await read($, percent))
    return next({ ...e, props: { ...e.props, text: row.includes(face) ? row : `${row} ${face}` } })
  })
}
