import { expect, mock, test } from 'claude-code/testing'

import { brushoffs, linesAt, nudgeFor } from '../hooks/scenes'

const view = {} as never
const corner = (over: Record<string, unknown> = {}, rows = 40) => ({
  plugin: 'clawd-meter',
  component: 'BesidePrompt',
  viewport: { columns: 45, rows, isFullscreen: true },
  props: { maxColumns: 0, floatRows: 30, floatColumns: 45, isWorking: false, view, ...over },
}) as const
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

function stubs(on: any, stored: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  const clock = mock.clock(on)
  mock.env(on, env)
  const saved = new Map(Object.entries(stored))
  on('store.get', (_: unknown, e: any) => ({ value: saved.get(e.key) }))
  on('store.set', (_: unknown, e: any) => { saved.set(e.key, e.value); return { value: undefined } })
  on('command.register', () => ({ value: undefined }))
  on('session.start', () => ({ cwd: '/work' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1_000_000 }, rateLimits: [] } }))
  on('session.measure', (_: unknown, e: any) => ({ changed: e.changed }))
  return { clock, saved }
}
const start = ($: any) => $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
const fill = ($: any, percent: number) => $.session.measure({
  context: { tokens: percent * 10_000, window: 1_000_000, percent }, rateLimits: [], changed: ['context'],
})

test('the crab draws everywhere, with the numbers under him in the desktop app', async ($, on) => {
  stubs(on)
  await start($)
  await fill($, 21)
  for (const [surface, props] of [['terminal', {}], ['desktop', { maxColumns: 30, floatColumns: 120 }], ['desktop', { maxColumns: 0 }]] as const) {
    const ui = await $.ui.mount({ ...corner(props), surface } as never)
    expect(await ui.find({ type: 'Text', text: '▀' })).toBeDefined()
    const label = await ui.find({ type: 'Text', text: '21% 210k' })
    if (surface === 'desktop') expect(label).toBeDefined()
    else expect(label).toBeUndefined() // the status line has them
    await ui.unmount()
  }
})

test('he steps out on a short terminal, and only there', async ($, on) => {
  stubs(on)
  await start($)
  await fill($, 21)
  const short = await $.ui.mount({ ...corner({}, 16), surface: 'terminal' } as never)
  expect(await short.find({ type: 'Text', text: '▀' })).toBeUndefined()
  await short.unmount()
  const app = await $.ui.mount({ ...corner({ maxColumns: 20 }, 16), surface: 'desktop' } as never)
  expect(await app.find({ type: 'Text', text: '21% 210k' })).toBeDefined()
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
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...corner({ floatRows: 8 }), surface } as never)
    for (const { says } of brushoffs(0, 33)) {
      if (surface === 'desktop') continue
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
