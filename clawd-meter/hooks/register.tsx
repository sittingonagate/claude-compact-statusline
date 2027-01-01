import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement } from 'claude-code'

import {
  DEFAULT_WRAP, PEEK_IN, PEEK_MS, PEEK_OUT, PREVIEW, SAY_MS, STARE_MS, STEP_MS, TALK_MS, WALK_IN, WALK_OUT,
  brushoffs, contextRow, isOurs, levelOf, moodNamed, moodOf, nudgeFor, placeBubble, runsOf,
} from './scenes'
import { DECK_MAX, clip, deal, equipped, played, seam, uses, type Card } from './panel'
import { BANDS, PALETTE, PEEK, SPRITES, type Band } from './sprites'
import {
  CRAB_PX, PX_PER_CELL, cacheDial, contextDial, crabPicture, dialsPicture, limitDials, visitPicture,
  type Picture, type Visit,
} from './strip'

const percent = atom({ plugin: 'clawd-meter', key: 'percent' } as const, 0)
const tokens = atom({ plugin: 'clawd-meter', key: 'tokens' } as const, 0)
const nudged = atom({ plugin: 'clawd-meter', key: 'nudged' } as const, 0)

// ── sizes, in cells ───────────────────────────────────────────────────────
const CRAB_W = 12
const CRAB_H = 4
// Under this many rows (a phone with its keyboard up) the crab steps out and the
// status line folds to one row. compact.py uses the same number.
const SHORT_ROWS = 24
// The strip in the apps, in pixels.
const GAP_PX = 16
const STAGE_PX = 300 // a visit needs this much to be worth watching
const STAGE_MAX_PX = 560
const PANEL_CELLS = 24 // narrower than this beside the dials, the panel gets a row of its own
const LOOK_MS = 10_000 // between estimates of a conversation that has had no reply yet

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
let dials = true
let moves = true
let act: Act | undefined
let actNo = 0
let began: Promise<number> | undefined // when it did, for a strip drawn part way through
let inTerminal = false // a terminal has drawn the corner, so a visit needs its every step
let ticker: { cancel(): void } | undefined // keeps the strip's clocks honest
let visit: { act: number; width: number; resident: Band; picture: Picture } | undefined
let room = 'not drawn yet' // what the corner was last offered, for /crab room
let stopAct: (() => void) | undefined
let held: string | undefined // Claude's suggested prompt, kept until it is used or the next one comes
let deck: Card[] = []
let early: { at: number; percent?: number; tokens: number } | undefined // what is loaded before the first reply

function plain(md: string): string {
  return md.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim()
}

/**
 * Writes in the message box without losing what is there: `text` after the draft, or the whole
 * draft as `rewrite` gives it back. Not every app lets a draft be read beforehand, but the fill
 * answers with the box as it then stands, so a draft only seen afterwards is put right.
 */
async function write($: EngineInterface, text: string, rewrite: (draft: string) => string): Promise<boolean> {
  const { text: draft } = await $.prompt.read()
  const whole = rewrite(draft)
  const box = whole.startsWith(draft)
    ? await $.prompt.fill({ text: whole.slice(draft.length), mode: 'append' })
    : await $.prompt.fill({ text: whole })
  if (box.isFilled && !draft && box.text.length > text.length && box.text.endsWith(text)) {
    await $.prompt.fill({ text: rewrite(box.text.slice(0, -text.length)) })
  }
  if (!box.isFilled) $.ui.toast('The message box did not take that.')
  return box.isFilled
}

/** Estimates what is loaded before any reply, which the usual figures leave out. Local, so free. */
async function lookAhead($: EngineInterface, now: number) {
  if (early && now - early.at < LOOK_MS) return
  const first = !early
  early = { tokens: 0, ...early, at: now }
  try {
    const { context } = await $.session.usage({ breakdown: 'summary' })
    const used = context.breakdown?.totalTokens
    if (!used || !context.window) return
    early = { at: now, tokens: used, percent: (used / context.window) * 100 }
    $.ui.invalidate('ui.render')
  } catch {
    // The dial keeps its dash.
  }
  if (first) $.clock.after(LOOK_MS, () => $.ui.invalidate('ui.render')) // servers still connecting then
}

/** Sets the scene. A `step` of a visit is a terminal's alone: the strip plays it by itself. */
function show($: EngineInterface, next: Act | undefined, step = false) {
  act = next
  if (!step || inTerminal) $.ui.invalidate('ui.render')
}

function endAct($: EngineInterface) {
  stopAct?.()
  stopAct = undefined
  visit = undefined
  show($, undefined)
}

function begin($: EngineInterface) {
  endAct($)
  actNo += 1
  began = $.clock.now()
}

/** The crab says `text` for `ms`, wearing `band`'s face if one is named. */
function say($: EngineInterface, text: string, ms: number, band?: Band) {
  begin($)
  show($, { kind: 'say', text, band })
  const timer = $.clock.after(ms, () => endAct($))
  stopAct = () => timer.cancel()
}

/** He stumbles in, stares, has his say, and stumbles off. */
function uncle($: EngineInterface, text: string, short: string) {
  begin($)
  const stare = WALK_IN.length + Math.round(STARE_MS / STEP_MS)
  const leave = stare + Math.round(TALK_MS / STEP_MS)
  let step = 0
  const frame = () => {
    const out = step - leave
    if (step < WALK_IN.length) show($, { kind: 'uncle', text, short, gap: WALK_IN[step] ?? 1, talks: false }, step > 0)
    else if (step === stare) show($, { kind: 'uncle', text, short, gap: 1, talks: true }, true)
    else if (out >= WALK_OUT.length) return endAct($)
    else if (out >= 0) show($, { kind: 'uncle', text, short, gap: WALK_OUT[out] ?? 22, talks: false }, true)
    step += 1
  }
  frame()
  const timer = $.clock.every(STEP_MS, frame)
  stopAct = () => timer.cancel()
}

/** He leans in from the right edge, shoving the crab over, complains, and is gone. */
function peek($: EngineInterface, text: string, short: string) {
  begin($)
  const leave = PEEK_IN.length + Math.round(PEEK_MS / STEP_MS)
  let step = 0
  const frame = () => {
    const out = step - leave
    if (step < PEEK_IN.length) show($, { kind: 'peek', text, short, shows: PEEK_IN[step] ?? 6, talks: false }, step > 0)
    else if (step === PEEK_IN.length + 3) show($, { kind: 'peek', text, short, shows: 6, talks: true }, true)
    else if (out >= PEEK_OUT.length) return endAct($)
    else if (out >= 0) show($, { kind: 'peek', text, short, shows: PEEK_OUT[out] ?? 2, talks: false }, true)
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
    moves = (await $.env.get('CLAWD_METER_MOTION')) !== '0'

    await $.command.register({
      name: 'ask',
      description: 'Ask the mascot a quick side question while Claude keeps working',
      argumentHint: '<question>',
      immediate: true,
    })
    await $.command.register({
      name: 'crab',
      description: 'Hide or show the mascot, preview a mood, or call the uncle in',
      argumentHint: `[${BANDS.join(' | ')} | uncle | dials | deck]`,
      immediate: true,
    })
    hidden = (await $.store.get('hidden')) === true
    dials = (await $.store.get('dials')) !== false
    deck = ((await $.store.get('deck')) as Card[] | undefined) ?? []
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
    if (ticker) $.ui.invalidate('ui.render') // the strip is up: its cache and limits moved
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

  // Claude Code's own guess at the next prompt. It still shows dim in the box; this keeps a copy
  // for when you start typing and it goes.
  on('prompt.suggest', async ($, e, next) => {
    if (e.origin.kind === 'suggestion' && e.text.trim()) {
      held = e.text.trim()
      if (ticker) $.ui.invalidate('ui.render')
    }
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (held && uses(e.text, held)) {
      held = undefined
      if (ticker) $.ui.invalidate('ui.render')
    }
    return next(e)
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
    if (word === 'dials') {
      dials = !dials
      await $.store.set('dials', dials)
      $.ui.invalidate('ui.render')

      return dials ? {} : { text: 'The dials are hidden. /crab dials brings them back.' }
    }
    if (/^deck\b/.test(word)) {
      const words = e.args.trim().split(/[\s,]+/).slice(1)
      const names = deck.map(c => c.label).join(' ')
      if (!words.length) {
        return { text: `${names ? `On the deck: ${names}.` : 'The deck is empty.'} /crab deck <names> sets it, up to ${DECK_MAX} commands. /crab deck off clears it.` }
      }
      const off = words.length === 1 && words[0]?.toLowerCase() === 'off'
      const { cards, unknown } = deal(off ? [] : words, (await $.command.list()).map(c => c.name))
      const missing = unknown.length ? ` No command called ${unknown.join(', ')}.` : ''
      if (!off && !cards.length) return { text: `Nothing changed.${missing}` }
      deck = cards.slice(0, DECK_MAX)
      await $.store.set('deck', deck)
      $.ui.invalidate('ui.render')

      return { text: `${deck.length ? `On the deck: ${deck.map(c => c.label).join(' ')}.` : 'The deck is empty.'}${cards.length > DECK_MAX ? ` It holds ${DECK_MAX}.` : ''}${missing}` }
    }
    if (word && word !== 'uncle' && !mood) {
      return { text: `Usage: /crab hides or shows him. /crab ${BANDS.join(', ')} or uncle shows one off. /crab dials and /crab deck are for the apps.` }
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

  // The apps: a strip over the message box, dials on the left and the crab on the right.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface === 'terminal' || e.props.hasSurvey || (hidden && !dials && !held && !deck.length)) return next(e)
    const { bodyColumns, maxRows } = e.props
    room = `a strip ${bodyColumns} columns wide, ${maxRows} rows at most (${e.surface})`
    // Time passes on two of the dials whether or not anything happens.
    ticker ??= $.clock.every(60_000, () => $.ui.invalidate('ui.render'))

    const { Box, Button, Svg, Text } = $.ui.resolve(e)
    const usage = await $.session.usage()
    const now = await $.clock.now()
    const fresh = usage.context.percent === undefined // no reply yet, so nothing measured
    if (fresh) void lookAhead($, now)
    else early = undefined
    const known = fresh ? early?.percent : await read($, percent)
    const p = known ?? 0
    const used = fresh ? (early?.tokens ?? 0) : await read($, tokens)
    const width = Math.floor(bodyColumns * PX_PER_CELL)
    const left = dials
      ? dialsPicture([contextDial(known, used, wrapAt, fresh), cacheDial(usage.promptCache, now), ...limitDials(usage.rateLimits, now)])
      : undefined
    const draw = (key: string, pic: Picture, scale: number) => (
      <Svg key={key} source={pic.source} alt={pic.alt} width={Math.floor(pic.width * scale)} height={Math.floor(pic.height * scale)} />
    )

    const resident = moodOf(p).band
    let right: Picture | undefined
    let alone = false // a visit on a narrow screen has the strip to itself
    if (!hidden && act) {
      const beside = width - (left ? left.width + GAP_PX : 0)
      alone = !!left && beside < STAGE_PX
      const stage = Math.floor(Math.min(STAGE_MAX_PX, Math.max(alone ? width : beside, CRAB_PX)) / 3) * 3 // whole sprite pixels
      // One picture for the whole visit: a new one would start him over.
      if (visit?.act !== actNo || visit.width !== stage || visit.resident !== resident) {
        const shown: Visit = { kind: act.kind, text: act.text, band: (act.kind === 'say' && act.band) || resident }
        visit = { act: actNo, width: stage, resident, picture: visitPicture(shown, resident, stage, moves, now - ((await began) ?? now)) }
      }
      right = visit.picture
    } else if (!hidden) right = crabPicture(resident, moves)

    const wide = (left && !alone ? left.width + GAP_PX : 0) + (right?.width ?? 0)
    const scale = Math.min(1, width / wide)

    // Between the two: the suggestion if there is one, else what is plugged in, over the deck.
    // A visit has that room to itself.
    const spare = Math.floor((width - wide - GAP_PX) / PX_PER_CELL)
    const beside = spare >= PANEL_CELLS
    const cells = beside ? spare : bodyColumns
    const plugged = held ? [] : equipped((await $.state.get({ plugin: 'engine', key: 'plugins' } as const)).value)
    const take = held
    const panel = !act && (take || plugged.length || deck.length) ? (
      <Box flexDirection="column" alignSelf={beside ? 'center' : 'auto'} gap="xs" width={cells} flexShrink={1}>
        {take ? (
          <Button
            key="held"
            label={`+ ${clip(take, cells - 6)}`}
            onPress={async () => {
              if (!(await write($, take, draft => draft + seam(draft) + take))) return
              if (held === take) held = undefined
              $.ui.invalidate('ui.render')
            }}
          />
        ) : plugged.length ? <Text dimColor maxLines={deck.length ? 2 : 4}>{plugged.join(', ')}</Text> : null}
        {deck.length ? (
          <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
            {deck.map(card => (
              <Button key={`deck-${card.command}`} label={card.label} dimColor onPress={async () => { await write($, `/${card.command} `, draft => played(card.command, draft)) }} />
            ))}
          </Box>
        ) : null}
      </Box>
    ) : null

    const row = (
      <Box flexDirection="row" alignItems="flex-end" justifyContent="space-between" width={bodyColumns}>
        {left && !alone ? draw('dials', left, scale) : <Box />}
        {beside ? panel : null}
        {right ? draw('crab', right, scale) : null}
      </Box>
    )
    return panel && !beside ? <Box flexDirection="column" gap="xs" width={bodyColumns}>{panel}{row}</Box> : row
  })

  // The corner, in a terminal: a crab floating over the bottom right of the conversation,
  // moving nothing.
  on('ui.render', { component: 'BesidePrompt', surface: 'terminal' }, async ($, e, next) => {
    const { floatRows, floatColumns } = e.props
    inTerminal = true
    room = `${floatRows} rows by ${floatColumns} columns to float in (terminal)`
    if (hidden || (e.viewport?.rows ?? shortRows) < shortRows) return next(e)
    if (floatRows < CRAB_H || floatColumns < CRAB_W) return next(e)

    const ui = $.ui.resolve(e)
    const { Box, Text, Image } = ui
    const p = await read($, percent)
    const now = act
    const mood = (now?.kind === 'say' && now.band && moodNamed(now.band)) || moodOf(p)

    // `cols` draws only his left part, for peeking round the edge.
    const crab = (band: Band, face: string, cols = CRAB_W): RenderElement => {
      if (mode === 'image') {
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

    const resident = crab(mood.band, mood.face)

    // Who is on stage above the prompt, right to left: the crab, then the uncle if there
    // is room for two; if not, he takes the crab's place.
    const visitor = now?.kind === 'uncle' ? now : undefined
    const peeker = now?.kind === 'peek' ? now : undefined
    const spare = floatColumns - CRAB_W * 2
    const alone = !!visitor && spare < 1
    const gap = visitor ? Math.max(0, Math.min(visitor.gap, spare)) : 0
    const line = now?.kind === 'say' ? now.text : visitor?.talks ? visitor.text : peeker?.talks ? peeker.text : undefined
    const figures = (visitor ? CRAB_W + gap : 0) + (peeker?.shows ?? 0) + (alone ? 0 : CRAB_W)
    const spot = line
      ? placeBubble(line, { rows: floatRows - CRAB_H, columns: floatColumns }, { rows: floatRows, columns: floatColumns - figures })
      : undefined
    const bubble = spot ? (
      <Box borderStyle="round" borderColor={visitor || peeker ? 'warning' : mood.color} paddingX={1} width={spot.width} flexShrink={0}>
        <Text maxLines={spot.lines}>{line}</Text>
      </Box>
    ) : null

    return (
      <Box mono width={0}>
        <Box position="absolute" anchor="above" right={0} flexDirection="column" alignItems="flex-end">
          {spot?.place === 'above' ? bubble : null}
          <Box flexDirection="row" alignItems="flex-end">
            {spot?.place === 'beside' ? bubble : null}
            <Box flexDirection="row" alignItems="flex-start" flexShrink={0}>
              {visitor ? crab('dumb', '(°﹃°)') : null}
              {visitor && gap > 0 ? <Box width={gap} height={1} /> : null}
              {alone || (peeker && floatColumns < CRAB_W + peeker.shows) ? null : resident}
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
