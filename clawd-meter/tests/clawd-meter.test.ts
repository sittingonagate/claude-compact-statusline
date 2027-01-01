import { expect, mock, test } from 'claude-code/testing'

import { clip, deal, equipped, played, seam, uses } from '../hooks/panel'
import { brushoffs, linesAt, nudgeFor } from '../hooks/scenes'
import { BANDS } from '../hooks/sprites'
import { cacheDial, contextDial, crabPicture, limitDials, span, visitPicture } from '../hooks/strip'

const view = {} as never
const corner = (over: Record<string, unknown> = {}, rows = 40) => ({
  plugin: 'clawd-meter',
  component: 'BesidePrompt',
  viewport: { columns: 45, rows, isFullscreen: true },
  props: { maxColumns: 0, floatRows: 30, floatColumns: 45, isWorking: false, view, ...over },
}) as const
const strip = (surface: string, bodyColumns = 100) => ({
  plugin: 'clawd-meter',
  component: 'AbovePrompt',
  surface,
  viewport: { columns: bodyColumns, rows: 40, isFullscreen: true },
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns, view,
    scroll: { offset: 0, bodyRows: 20, contentRows: 1 },
  },
}) as never
/** The strip's picture whose words match `alt`. */
const pictures = async (ui: any, alt: RegExp) => {
  for (const key of ['dials', 'crab']) {
    const props = (await ui.find({ type: 'Svg', key }))?.props
    if (props && alt.test(props.alt)) return props
  }
  return undefined
}
const line = (text: string | null, rows: number) => ({
  plugin: 'clawd-meter',
  component: 'StatusLine',
  viewport: { columns: 45, rows, isFullscreen: true },
  props: { text, isManaged: false, isWorking: false, maxRows: 5, columns: 45 },
}) as const

const BOX = [
  '\u001b[90m╭─ Opus ──────────────────────── 08:28 ╮\u001b[0m',
  '\u001b[90m│\u001b[0m \u001b[32m████\u001b[90m░░░░░░\u001b[0m  37% 371k/1.0M sharp \u001b[90m│\u001b[0m',
  '\u001b[90m│\u001b[0m /tmp                                  \u001b[90m│\u001b[0m',
  '\u001b[90m╰───────────────────────────────────────╯\u001b[0m',
].join('\n')

function stubs(on: any, stored: Record<string, unknown> = {}, env: Record<string, string> = {}, usage: Record<string, unknown> = {}) {
  const clock = mock.clock(on)
  mock.env(on, env)
  const saved = new Map(Object.entries(stored))
  on('store.get', (_: unknown, e: any) => ({ value: saved.get(e.key) }))
  on('store.set', (_: unknown, e: any) => { saved.set(e.key, e.value); return { value: undefined } })
  on('command.register', () => ({ value: undefined }))
  on('session.start', () => ({ cwd: '/work' }))
  let context: Record<string, unknown> = { window: 1_000_000 }
  on('session.usage', (_: unknown, e: any) => ({
    value: {
      startedAt: 0, rateLimits: [], ...usage,
      context: { ...context, ...(e.breakdown ? { breakdown: { totalTokens: 82_900 } } : {}) },
    },
  }))
  on('session.measure', (_: unknown, e: any) => { context = e.context; return { changed: e.changed } })
  on('prompt.suggest', () => ({ isShown: true }))
  on('prompt.submit', (_: unknown, e: any) => ({ text: e.text }))
  on('ui.toast', () => ({ value: undefined }))
  on('state.get', { plugin: 'engine' }, () => ({ value: { value: PLUGINS, version: 1 } }))
  on('command.list', () => ({ value: ['compact', 'brief', 'wrap-up:wrap-up', 'reddit:reddit'].map(name => ({ name, description: '', source: 'plugin' })) }))
  return { clock, saved }
}
const PLUGINS = [
  { name: 'verbatim-recall', scope: 'user', state: 'enabled' }, { name: 'clawd-meter', scope: 'user', state: 'enabled' },
  { name: 'built-in-thing', scope: 'builtin', state: 'enabled' }, { name: 'asleep', scope: 'user', state: 'disabled' },
]
/** A message box: `sees` false for an app that will not say what is in it until it is written to. */
function messageBox(on: any, text = '', { sees = true, takes = true } = {}) {
  const box = { text }
  on('prompt.read', () => ({ value: { text: sees ? box.text : '', cursor: 0 } }))
  on('prompt.fill', (_: unknown, e: any) => {
    if (!takes) return { value: { isFilled: false, refusal: 'dialog', text: box.text, cursor: 0 } }
    box.text = e.mode === 'append' ? box.text + e.text : e.text
    return { value: { isFilled: true, text: box.text, cursor: box.text.length } }
  })
  return box
}
const suggest = ($: any, text: string) => $.prompt.suggest({ text, origin: { kind: 'suggestion' } })
const start = ($: any) => $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
const fill = ($: any, percent: number) => $.session.measure({
  context: { tokens: percent * 10_000, window: 1_000_000, percent }, rateLimits: [], changed: ['context'],
})

test('a terminal gets the corner and no strip; the apps the strip and no corner', async ($, on) => {
  stubs(on)
  await start($)
  await fill($, 21)
  const terminal = await $.ui.mount({ ...corner(), surface: 'terminal' } as never)
  expect(await terminal.find({ type: 'Text', text: '▀' })).toBeDefined()
  await terminal.unmount()
  const none = await $.ui.mount(strip('terminal'))
  expect(await none.find({ type: 'Svg' })).toBeUndefined()
  await none.unmount()
  for (const surface of ['desktop', 'mobile', 'vscode']) {
    const ui = await $.ui.mount(strip(surface))
    expect(await pictures(ui, /Context 21% full, sharp\. Cache/)).toBeDefined()
    expect(await pictures(ui, /mascot, sharp/)).toBeDefined()
    await ui.unmount()
  }
  const margin = await $.ui.mount({ ...corner({ maxColumns: 30, floatColumns: 120 }), surface: 'desktop' } as never)
  expect(await margin.find({ type: 'Text', text: '▀' })).toBeUndefined()
})

test('he steps out on a short terminal', async ($, on) => {
  stubs(on)
  await start($)
  await fill($, 21)
  const short = await $.ui.mount({ ...corner({}, 16), surface: 'terminal' } as never)
  expect(await short.find({ type: 'Text', text: '▀' })).toBeUndefined()
})

test('the dials: context, cache, and the limits when there are any', async ($, on) => {
  const reset = new Date(2 * 3_600_000 + 14 * 60_000).toISOString()
  const { clock } = stubs(on, {}, {}, {
    promptCache: { isWarm: true, expiresAt: 42 * 60_000 + 5_000, ttl: '1h', recacheTokens: 330_000 },
    rateLimits: [{ kind: 'seven_day', percentUsed: 64 }, { kind: 'five_hour', percentUsed: 38.4, resetsAt: reset }],
  })
  await start($)
  await fill($, 33)
  const ui = await $.ui.mount(strip('desktop'))
  expect((await pictures(ui, /Context/)).alt)
    .toBe('Context 33% full, sharp. Cache warm for 42m more of 1h. 5-hour limit 38% used, resets in 2h14. Weekly limit 64% used')
  await clock.advance(10 * 60_000)
  expect((await pictures(ui, /Context/)).alt).toMatch(/warm for 32m more/)
  await clock.advance(33 * 60_000)
  expect((await pictures(ui, /Context/)).alt).toMatch(/Cache cold: the next message stores 330k tokens again/)
})

test('the cache dial greys out when cold, and goes red only when that is dear', async () => {
  const cold = (recacheTokens?: number) => cacheDial({ isWarm: false, ttl: '1h', recacheTokens }, 0)
  expect(`${cold(40_000).fill} ${cold(330_000).fill} ${cold().fill}`).toBe('0 1 0')
  expect(cacheDial(undefined, 0).main).toBe('–')
  const five = (left: number) => cacheDial({ isWarm: true, expiresAt: left, ttl: '5m' }, 0)
  expect(five(150_000).fill).toBe(0.5)
  expect(five(50_000).color).not.toBe(five(150_000).color)
  expect(span(59_000) + span(3_600_000) + span(3 * 86_400_000 + 4 * 3_600_000)).toBe('<1m1h003d4h')
  // A reading from before the reset says nothing about the new window.
  expect(limitDials([{ kind: 'five_hour', percentUsed: 97, resetsAt: new Date(1000).toISOString() }], 2000)[0]?.main).toBe('0%')
  expect(contextDial(12, 120_000, 0).notch).toBeUndefined()
})

test('on the strip the whole visit is one picture, even on a phone', async ($, on) => {
  const { clock } = stubs(on)
  await start($)
  await fill($, 20)
  for (const columns of [100, 48]) {
    const ui = await $.ui.mount(strip('desktop', columns))
    await fill($, 5)
    await fill($, 34)
    const first = await pictures(ui, /uncle says: .*34%/)
    expect(first).toBeDefined()
    await clock.advance(9000)
    expect((await pictures(ui, /uncle says/)).source).toBe(first.source)
    // Where there is no room beside the dials, they make way.
    if (columns === 48) expect(await pictures(ui, /Context/)).toBeUndefined()
    else expect(await pictures(ui, /Context/)).toBeDefined()
    await clock.advance(20_000)
    expect(await pictures(ui, /uncle says/)).toBeUndefined()
    expect(await pictures(ui, /Context/)).toBeDefined()
    await ui.unmount()
  }
})

test('/crab dials and /crab hide their halves of the strip', async ($, on) => {
  const { saved } = stubs(on)
  await start($)
  await fill($, 10)
  const ui = await $.ui.mount(strip('desktop'))
  const crab = (args: string) => $.command.run({ command: 'crab', args } as never)
  await crab('dials')
  expect(saved.get('dials')).toBe(false)
  expect(await pictures(ui, /Context/)).toBeUndefined()
  expect(await pictures(ui, /mascot/)).toBeDefined()
  await crab('')
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  await crab('dials')
  expect(await pictures(ui, /Context/)).toBeDefined()
  expect(await pictures(ui, /mascot/)).toBeUndefined()
})

test('no picture outgrows what the apps accept, and CLAWD_METER_MOTION=0 holds them still', async () => {
  const long = nudgeFor(33, 34).says
  for (const resident of BANDS) {
    for (const moves of [true, false]) {
      const all = [crabPicture(resident, moves), ...(['say', 'uncle', 'peek'] as const).flatMap(kind =>
        [130, 320, 560].map(width => visitPicture({ kind, text: long, band: resident }, resident, width, moves)))]
      for (const { source } of all) {
        expect(source.length < 131_072 ? 'fits' : source.length).toBe('fits')
        expect(source.includes('NaN') || source.includes('undefined')).toBe(false)
        if (!moves) expect(source.includes('<animate')).toBe(false)
      }
    }
  }
})

test('the uncle barges in once at 33%, talks, and leaves', async ($, on) => {
  const { clock } = stubs(on)
  await start($)
  await fill($, 20)
  const ui = await $.ui.mount({ ...corner(), surface: 'terminal' } as never)
  await fill($, 34)
  expect(await ui.find({ type: 'Text', text: /hic/ })).toBeUndefined() // still stumbling
  await clock.advance(3000)
  expect(await ui.find({ type: 'Text', text: /hic/ })).toBeUndefined() // here, staring, silent
  await clock.advance(5000)
  expect(await ui.find({ type: 'Text', text: /34%\. wrap up or you'll end up like me/ })).toBeDefined()
  await clock.advance(20_000)
  expect(await ui.find({ type: 'Text', text: /hic/ })).toBeUndefined()
  await fill($, 36)
  await clock.advance(3000)
  expect(await ui.find({ type: 'Text', text: /hic/ })).toBeUndefined() // not again
  await fill($, 61)
  await clock.advance(8000)
  expect(await ui.find({ type: 'Text', text: /I SAID wrap it up/ })).toBeDefined()
})

test('a fresh context arms him again', async ($, on) => {
  const { clock } = stubs(on)
  await start($)
  await fill($, 40)
  await clock.advance(30_000)
  await fill($, 5)
  await fill($, 35)
  await clock.advance(8000)
  const ui = await $.ui.mount({ ...corner(), surface: 'terminal' } as never)
  expect(await ui.find({ type: 'Text', text: /kid, 35%/ })).toBeDefined()
})

test('without the uncle the crab says it himself; WRAP=0 says nothing', async ($, on) => {
  const { clock } = stubs(on, {}, { CLAWD_METER_UNCLE: '0' })
  await start($)
  await fill($, 34)
  await clock.advance(100)
  const ui = await $.ui.mount({ ...corner(), surface: 'terminal' } as never)
  expect(await ui.find({ type: 'Text', text: /good spot to wrap up/ })).toBeDefined()
})

test('CLAWD_METER_WRAP=0 turns nudges off', async ($, on) => {
  const { clock } = stubs(on, {}, { CLAWD_METER_WRAP: '0' })
  await start($)
  await fill($, 80)
  await clock.advance(3000)
  const ui = await $.ui.mount({ ...corner(), surface: 'terminal' } as never)
  expect(await ui.find({ type: 'Text', text: /hic|wrap/ })).toBeUndefined()
})

test('/crab hides, stays hidden, comes back, and shows moods off', async ($, on) => {
  const { clock, saved } = stubs(on)
  await start($)
  await fill($, 10)
  const ui = await $.ui.mount({ ...corner(), surface: 'terminal' } as never)
  await $.command.run({ command: 'crab', args: '' } as never)
  expect(saved.get('hidden')).toBe(true)
  expect(await ui.find({ type: 'Text', text: '▀' })).toBeUndefined()
  await $.command.run({ command: 'crab', args: 'cooked' } as never)
  expect(saved.get('hidden')).toBe(false)
  expect(await ui.find({ type: 'Text', text: 'my context runneth over.' })).toBeDefined()
  await clock.advance(10_000)
  expect(await ui.find({ type: 'Text', text: 'my context runneth over.' })).toBeUndefined()
  await $.command.run({ command: 'crab', args: 'uncle' } as never)
  await clock.advance(8000)
  expect(await ui.find({ type: 'Text', text: /you got me up for THIS/ })).toBeDefined()
  const usage = await $.command.run({ command: 'crab', args: 'banana' } as never)
  expect(usage.text).toMatch(/^Usage/)
})

test('/ask answers in the conversation', async ($, on) => {
  stubs(on)
  on('model.fork', () => ({ value: { isAnswered: true, text: 'the **blue** one' } }))
  await start($)
  const answer = await $.command.run({ command: 'ask', args: 'which?' } as never)
  expect(answer.text).toBe('clawd: the blue one')
})

test('the status box folds on a short screen, and the uncle barges into it', async ($, on) => {
  const { clock } = stubs(on)
  let drawn: string | null | undefined
  on('ui.render', { component: 'StatusLine' }, (_: unknown, e: any) => {
    drawn = e.props.text
    return { type: 'Text', props: {}, children: ['engine'] }
  })
  await start($)
  await fill($, 20)
  const draw = async (text: string | null, rows: number) => {
    const ui = await $.ui.mount({ ...line(text, rows), surface: 'terminal' } as never)
    await ui.unmount()
    return (drawn ?? '').replace(/\u001b\[[0-9;]*m/g, '')
  }
  expect(await draw(BOX, 40)).toMatch(/^╭/)
  expect(await draw(BOX, 16)).toBe('████░░░░░░  37% 371k/1.0M sharp (^‿^)')
  expect(await draw('someone else\nhas a line\nof their own', 16)).toMatch(/^someone else/)
  await fill($, 34)
  await clock.advance(500)
  expect(await draw(BOX, 16)).toBe('(°﹃°) *hic* wrap up soon, kid')
  expect(await draw('mine', 16)).toBe('mine')
})

test('he gets his line out however few rows there are to float in', async ($, on) => {
  const { clock } = stubs(on)
  await start($)
  await fill($, 34)
  await clock.advance(8000)
  for (const [floatRows, floatColumns] of [[30, 110], [9, 110], [8, 45], [7, 45], [6, 110], [5, 110], [4, 110]]) {
    const ui = await $.ui.mount({ ...corner({ floatRows, floatColumns }), surface: 'terminal' } as never)
    expect(await ui.find({ type: 'Text', text: /kid, 34%/ })).toBeDefined()
    await ui.unmount()
  }
  const said = await $.command.run({ command: 'crab', args: 'room' } as never)
  expect(said.text).toMatch(/4 rows by 110 columns/)
})

test('called with nothing wrong he brushes you off, walking in or peeking', async ($, on) => {
  const { clock } = stubs(on)
  await start($)
  {
    const ui = await $.ui.mount({ ...corner({ floatRows: 8 }), surface: 'terminal' } as never)
    for (const { says } of brushoffs(0, 33)) {
      await $.command.run({ command: 'crab', args: 'uncle' } as never)
      await clock.advance(1300)
      await ui.find({ type: 'Text', text: 'mid-scene' })
      if (!(await ui.find({ type: 'Text', text: says }))) await clock.advance(6700)
      expect(await ui.find({ type: 'Text', text: says })).toBeDefined()
      await clock.advance(20_000)
      expect(await ui.find({ type: 'Text', text: /hic/ })).toBeUndefined()
    }
    await $.command.run({ command: 'crab', args: 'uncle' } as never)
    await $.command.run({ command: 'crab', args: 'uncle' } as never)
    await clock.advance(1300)
    expect(await ui.find({ type: 'Text', text: /keep it down/ })).toBeDefined()
    await clock.advance(20_000)
    for (let i = 0; i < 4; i++) await $.command.run({ command: 'crab', args: 'uncle' } as never)
    await clock.advance(30_000)
    await ui.unmount()
  }
})

test('called when it is time to wrap up, he says so', async ($, on) => {
  const { clock } = stubs(on)
  await start($)
  await fill($, 62)
  await clock.advance(30_000)
  await $.command.run({ command: 'crab', args: 'uncle' } as never)
  await clock.advance(8000)
  const ui = await $.ui.mount({ ...corner({ floatRows: 8 }), surface: 'terminal' } as never)
  expect(await ui.find({ type: 'Text', text: /I SAID wrap it up/ })).toBeDefined()
})

test('every line fits two rows, the least a usual terminal gives him', async () => {
  const lines = [...[0, 9, 32].flatMap(p => brushoffs(p, 33)), ...[34, 62, 78, 95].map(p => nudgeFor(p, p))]
  for (const { says, short } of lines) {
    expect(linesAt(says, 42) <= 2 ? 'fits' : says).toBe('fits')
    expect(short.length <= 34 ? 'fits' : short).toBe('fits')
  }
})

test('he gives no percentage until ten short of the wrap point', async () => {
  for (const wrap of [33, 50]) {
    for (let p = 1; p < wrap; p++) {
      const precise = brushoffs(p, wrap).some(b => /\d/.test(b.says + b.short))
      expect(`${p} ${precise}`).toBe(`${p} ${p >= wrap - 10}`)
    }
  }
})

test('before the first reply the context dial shows an estimate of what is loaded', async ($, on) => {
  stubs(on)
  await start($)
  const ui = await $.ui.mount(strip('desktop'))
  expect(await pictures(ui, /Context about 8% full before the first reply/)).toBeDefined()
  await fill($, 12)
  expect(await pictures(ui, /Context 12% full, sharp/)).toBeDefined()
  expect(contextDial(undefined, 0, 33).main).toBe('–')
})

test('the suggestion is held until used, and is added after the draft', async ($, on) => {
  stubs(on)
  const box = messageBox(on, 'first check the save path')
  await start($)
  await fill($, 12)
  const ui = await $.ui.mount(strip('desktop'))
  expect(await ui.find({ type: 'Button', key: 'held' })).toBeUndefined()
  await suggest($, 'run the tests')
  await ($.prompt as any).submit({ text: 'something else first' }) // still held
  const button = await ui.find({ type: 'Button', key: 'held' }) as any
  expect(button.props.label).toBe('+ run the tests')
  await button.props.onPress({})
  expect(box.text).toBe('first check the save path\nrun the tests')
  expect(await ui.find({ type: 'Button', key: 'held' })).toBeUndefined()
  await suggest($, 'commit the change')
  await ($.prompt as any).submit({ text: 'ok, commit  the change' }) // taken by hand
  expect(await ui.find({ type: 'Button', key: 'held' })).toBeUndefined()
})

test('a draft the app would not show is not lost', async ($, on) => {
  const { saved } = stubs(on)
  const box = messageBox(on, 'look at the brief', { sees: false })
  await start($)
  await fill($, 12)
  await $.command.run({ command: 'crab', args: 'deck /brief' } as never)
  expect((saved.get('deck') as any)[0].command).toBe('brief')
  const ui = await $.ui.mount(strip('desktop'))
  await (await ui.find({ type: 'Button', key: 'deck-brief' }) as any).props.onPress({})
  expect(box.text).toBe('/brief look at the brief')
  box.text = 'first this'
  await suggest($, 'yes')
  await (await ui.find({ type: 'Button', key: 'held' }) as any).props.onPress({})
  expect(box.text).toBe('first this\nyes')
})

test('a box that refuses leaves the suggestion held', async ($, on) => {
  stubs(on)
  const box = messageBox(on, 'mine', { takes: false })
  await start($)
  await fill($, 12)
  const ui = await $.ui.mount(strip('desktop'))
  await suggest($, 'yes')
  await (await ui.find({ type: 'Button', key: 'held' }) as any).props.onPress({})
  expect(box.text).toBe('mine')
  expect(await ui.find({ type: 'Button', key: 'held' })).toBeDefined()
})

test('the deck is set by name, kept, and cleared; plugins fill in without a suggestion', async ($, on) => {
  const { clock, saved } = stubs(on)
  await start($)
  await fill($, 12)
  const ui = await $.ui.mount(strip('desktop'))
  expect(await ui.find({ type: 'Text', text: 'verbatim-recall, clawd-meter' })).toBeDefined()
  const run = async (args: string) => (await $.command.run({ command: 'crab', args } as never)).text
  expect(await run('deck')).toMatch(/^The deck is empty/)
  expect(await run('deck brief, /wrap-up nope')).toBe('On the deck: /brief /wrap-up. No command called nope.')
  expect((await ui.find({ type: 'Button', key: 'deck-wrap-up:wrap-up' }) as any).props.label).toBe('/wrap-up')
  expect(await run('deck nope')).toMatch(/^Nothing changed/)
  expect((saved.get('deck') as any).length).toBe(2)
  await suggest($, 'yes')
  expect(await ui.find({ type: 'Text', text: /verbatim/ })).toBeUndefined()
  await run('cooked') // he has the floor
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await clock.advance(10_000)
  expect(await ui.find({ type: 'Button', key: 'held' })).toBeDefined()
  expect(await run('deck off')).toBe('The deck is empty.')
  const narrow = await $.ui.mount(strip('desktop', 40)) // on a row of its own
  expect(await narrow.find({ type: 'Button', key: 'held' })).toBeDefined()
  expect(await pictures(narrow, /mascot/)).toBeDefined()
})

test('the words: seams, commands, names', async () => {
  expect(JSON.stringify(['', 'do x', 'do x, then '].map(seam))).toBe('["","\\n",""]')
  expect(played('coldread', '/brief the strip')).toBe('/coldread the strip')
  expect(played('coldread', '/home/me/brief.md please')).toBe('/coldread /home/me/brief.md please')
  expect(played('coldread', '')).toBe('/coldread ')
  expect(clip('run  the\ntests please', 10)).toBe('run the t…')
  expect(uses('first x\nrun the tests', 'run the tests')).toBe(true)
  expect(deal(['reddit', 'reddit:reddit', 'x'], ['reddit:reddit']).cards.length).toBe(1)
  expect(equipped([{ name: 'a', scope: 'user', state: 'failed' }]).join()).toBe('a (failed)')
})
