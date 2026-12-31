import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement } from 'claude-code'

import {
  DEFAULT_WRAP, PEEK_IN, PEEK_MS, PEEK_OUT, PREVIEW, SAY_MS, STARE_MS, STEP_MS, TALK_MS, WALK_IN, WALK_OUT,
  brushoffs, contextRow, human, isOurs, levelOf, moodNamed, moodOf, nudgeFor, placeBubble, runsOf,
} from './scenes'
import { BANDS, PALETTE, PEEK, SPRITES, type Band } from './sprites'

const percent = atom({ plugin: 'clawd-meter', key: 'percent' } as const, 0)
const tokens = atom({ plugin: 'clawd-meter', key: 'tokens' } as const, 0)
const nudged = atom({ plugin: 'clawd-meter', key: 'nudged' } as const, 0)

// ── sizes, in cells ───────────────────────────────────────────────────────
const CRAB_W = 12
const CRAB_H = 4
const LABEL_H = 1 // under him in the desktop app, which has no status line to say it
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
  | { kind: 'peek'; text: string; short: string; shows: number; talks: boolean }

let mode: 'image' | 'cells' = 'cells'
let calls = 0 // times he was called with nothing wrong, to go round his lines
let wrapAt = DEFAULT_WRAP
let uncleOn = true
let shortRows = SHORT_ROWS
let hidden = false
let act: Act | undefined
let room = 'not drawn yet' // what the corner was last offered, for /crab room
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

/** He stumbles in, stares, has his say, and stumbles off. */
function uncle($: EngineInterface, text: string, short: string) {
  endAct($)
  const stare = WALK_IN.length + Math.round(STARE_MS / STEP_MS)
  const leave = stare + Math.round(TALK_MS / STEP_MS)
  let step = 0
  const frame = () => {
    const out = step - leave
    if (step < WALK_IN.length) show($, { kind: 'uncle', text, short, gap: WALK_IN[step] ?? 1, talks: false })
    else if (step === stare) show($, { kind: 'uncle', text, short, gap: 1, talks: true })
    else if (out >= WALK_OUT.length) return endAct($)
    else if (out >= 0) show($, { kind: 'uncle', text, short, gap: WALK_OUT[out] ?? 22, talks: false })
    step += 1
  }
  frame()
  const timer = $.clock.every(STEP_MS, frame)
  stopAct = () => timer.cancel()
}

/** He leans in from the right edge, shoving the crab over, complains, and is gone. */
function peek($: EngineInterface, text: string, short: string) {
  endAct($)
  const leave = PEEK_IN.length + Math.round(PEEK_MS / STEP_MS)
  let step = 0
  const frame = () => {
    const out = step - leave
    if (step < PEEK_IN.length) show($, { kind: 'peek', text, short, shows: PEEK_IN[step] ?? 6, talks: false })
    else if (step === PEEK_IN.length + 3) show($, { kind: 'peek', text, short, shows: 6, talks: true })
    else if (out >= PEEK_OUT.length) return endAct($)
    else if (out >= 0) show($, { kind: 'peek', text, short, shows: PEEK_OUT[out] ?? 2, talks: false })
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
    if (word === 'room') return { text: `The crab has ${room}.` }
    if (word && word !== 'uncle' && !mood) {
      return { text: `Usage: /crab hides or shows him. /crab ${BANDS.join(', ')} or uncle shows one off.` }
    }
    if (word || hidden) {
      if (hidden) {
        hidden = false
        await $.store.set('hidden', false)
      }
      if (word === 'uncle') {
        const level = levelOf(p, wrapAt || DEFAULT_WRAP)
        const lines = brushoffs(p, wrapAt || DEFAULT_WRAP)
        const said = level ? { ...nudgeFor(level, p), peeks: false } : lines[calls++ % lines.length]
        if (said?.peeks) peek($, said.says, said.short)
        else if (said) uncle($, said.says, said.short)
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
    room = `${floatRows} rows by ${floatColumns} columns to float in, ${maxColumns} columns beside the prompt (${e.surface})`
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

    // `cols` draws only his left part, for peeking round the edge.
    const crab = (band: Band, face: string, cols = CRAB_W): RenderElement => {
      if (mode === 'image' && 'Image' in ui && e.surface === 'terminal') {
        const { Image } = ui
        const png = cols < CRAB_W ? PEEK[cols] : SPRITES[band].png
        if (png) return <Image source={{ png }} columns={cols} rows={4} alt={face} />
      }
      return (
        <Box flexDirection="column" width={cols} height={4} flexShrink={0}>
          {runsOf(SPRITES[band].rows.map(r => r.slice(0, cols)), PALETTE).map((line, y) => (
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
    const peeker = now?.kind === 'peek' ? now : undefined
    const spare = floatColumns - CRAB_W * (inMargin ? 1 : 2)
    const alone = !!visitor && !inMargin && spare < 1
    const gap = visitor ? Math.max(0, Math.min(visitor.gap, spare)) : 0
    const line = now?.kind === 'say' ? now.text : visitor?.talks ? visitor.text : peeker?.talks ? peeker.text : undefined
    const figures = (visitor ? CRAB_W + gap : 0) + (peeker?.shows ?? 0) + (inMargin || alone ? 0 : CRAB_W)
    const spot = line
      ? placeBubble(line, { rows: floatRows - (figures ? tall : 0), columns: floatColumns },
        { rows: floatRows, columns: figures ? floatColumns - figures : 0 })
      : undefined
    const stage = !inMargin || visitor || peeker || line
    const cell = inMargin ? resident : null
    const bubble = spot ? (
      <Box borderStyle="round" borderColor={visitor || peeker ? 'warning' : mood.color} paddingX={1} width={spot.width} flexShrink={0}>
        <Text maxLines={spot.lines}>{line}</Text>
      </Box>
    ) : null
    if (!stage || (inMargin && floatColumns < CRAB_W)) return <Box mono width={CRAB_W}>{cell}</Box>

    return (
      <Box mono width={inMargin ? CRAB_W : 0}>
        {cell}
        <Box position="absolute" anchor="above" right={0} flexDirection="column" alignItems="flex-end">
          {spot?.place === 'above' ? bubble : null}
          <Box flexDirection="row" alignItems="flex-end">
            {spot?.place === 'beside' ? bubble : null}
            <Box flexDirection="row" alignItems="flex-start" flexShrink={0}>
              {visitor ? crab('dumb', '(°﹃°)') : null}
              {visitor && gap > 0 ? <Box width={gap} height={1} /> : null}
              {inMargin || alone || (peeker && floatColumns < CRAB_W + peeker.shows) ? null : resident}
              {peeker ? crab('dumb', ' ', peeker.shows) : null}
            </Box>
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
    if (act?.kind === 'uncle' || act?.kind === 'peek') {
      return next({ ...e, props: { ...e.props, text: `\u001b[33m(°﹃°) ${act.short}\u001b[0m` } })
    }
    const row = contextRow(text)
    if (row === undefined) return next(e) // already on one row, face and all
    const { face } = moodOf(await read($, percent))
    return next({ ...e, props: { ...e.props, text: row.includes(face) ? row : `${row} ${face}` } })
  })
}
