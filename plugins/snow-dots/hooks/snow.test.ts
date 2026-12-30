import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'

const BACK = { plugin: 'snow-dots', component: 'Backdrop', requestId: 'b', props: { scene: 'dots', plugin: 'snow-dots', glass: { blur: 0, opacity: 0.5 } } } as const
// call: quiet + 2 rush + 4 shot + 8 midnight. look: tree + 2 lights + 4 fireworks + 8 (level - 1) + 40 (how low the lights hang).
const LOOK = 40 + 16
const CALM = { gust: 0, heavy: 0, whirl: 0, blast: 0, star: 0, call: 1, look: LOOK, lamps: 0 }
type Mood = typeof CALM
const start = new Date(2026, 11, 28, 12, 1).getTime()

let sets = 0

function world(on: On, { now = start, kept = {}, surfaces = ['desktop'] }: { now?: number; kept?: Record<string, unknown>; surfaces?: readonly string[] } = {}) {
  sets = 0
  mock.store(on, kept)
  on('command.register', () => ({ value: { command: 'snow' } }))
  on('theme.set', () => {
    sets += 1
    return { value: { isDrawn: true, requestId: 'b' } }
  })
  on('tool.register', () => ({ value: { tool: 'mcp__snow-dots__snow' } }) as never)
  on('session.surfaces', () => ({ value: surfaces }) as never)
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  return mock.clock(on, { now })
}

test('commands call events, a turn melts the drifts', async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BACK, surface: 'desktop' })
  const mood = async () => (await ui.find({ type: 'Shader' }))?.props.values
  expect(await mood()).toEqual(CALM)
  await $.command.run({ command: 'snow', args: 'storm' } as never)
  await $.command.run({ command: 'snow', args: 'drifts' } as never)
  // A command never sets the scene again: that would start the snow over.
  expect(sets).toBe(1)
  expect(await mood()).toEqual({ ...CALM, gust: 1, call: 3 })
  await $.turn.start({ text: 'x', turnId: 't1' })
  expect(await mood()).toEqual({ ...CALM, gust: 1, call: 2 })
  await ui.unmount()
})

test('something happens by itself, unless events are off', async ($, on) => {
  const clock = world(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BACK, surface: 'desktop' })
  const mood = async () => JSON.stringify((await ui.find({ type: 'Shader' }))?.props.values)
  await $.command.run({ command: 'snow', args: 'events off' } as never)
  const before = await mood()
  for (let i = 0; i < 45; i++) await clock.advance(20_000)
  expect(await mood()).toBe(before)
  await $.command.run({ command: 'snow', args: 'events on' } as never)
  const seen = new Set<string>()
  for (let i = 0; i < 45; i++) {
    await clock.advance(20_000)
    seen.add(await mood())
  }
  expect(seen.size > 1).toBe(true)
  await ui.unmount()
})

const begin = async ($: Parameters<TestBody>[0]) => {
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BACK, surface: 'desktop' })
  const mood = async () => (await ui.find({ type: 'Shader' }))?.props.values as Mood
  const say = async (args: string) => ((await $.command.run({ command: 'snow', args } as never)) as { text: string }).text
  const turn = async (rest: object = {}) =>
    $.turn.complete({ answer: 'x', durationMs: 5000, isAborted: false, turnId: 't', reason: 'answer', ...rest } as never)
  const ask = async (input: object) => (await $.tool.run({ tool: 'mcp__snow-dots__snow', ...input } as never)) as { result?: string; deny?: string }

  return { ui, mood, say, turn, ask }
}

test('the level and the trimmings are set one by one and kept', async ($, on) => {
  world(on)
  const { ui, mood, say } = await begin($)
  const look = async () => (await mood()).look
  await say('level 5')
  expect(await look()).toBe(40 + 32)
  // It stops at the ends and refuses anything else.
  await say('more')
  expect(await look()).toBe(40 + 32)
  await say('less')
  expect(await look()).toBe(40 + 24)
  expect(await say('level 9')).toBe('Snow is at 4 of 5. Set it: /snow level 1 to 5')
  await say('tree on')
  await say('lights on')
  expect(await look()).toBe(40 + 24 + 1 + 2)
  await say('tree off')
  expect(await look()).toBe(40 + 24 + 2)
  // One round flips its own bit and changes no choice.
  await say('fireworks')
  expect((await mood()).call).toBe(1 + 4)
  expect(await look()).toBe(40 + 24 + 2)
  await say('fireworks on')
  expect((await mood()).call).toBe(1)
  expect(await look()).toBe(40 + 24 + 2 + 4)
  await say('lights lower')
  expect(await look()).toBe(80 + 24 + 2 + 4)
  // A new session reads them back.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await look()).toBe(80 + 24 + 2 + 4)
  await say('lights higher')
  await say('lights higher')
  expect(await say('lights higher')).toBe('The lights cannot hang higher')
  expect(await say('fireworks off')).toBe('No more fireworks by themselves')
  expect(await look()).toBe(24 + 2)
  await ui.unmount()
})

test('a choice made while the snow is off waits for it', async ($, on) => {
  world(on)
  const { ui, say } = await begin($)
  await say('off')
  const before = sets
  expect(await say('lights on')).toBe('The lights are on. Snow is off, turn it on: /snow on')
  expect(sets).toBe(before)
  await ui.unmount()
})

test('a party sets the scene and gives back what there was', async ($, on) => {
  world(on)
  const { ui, mood, say } = await begin($)
  await say('level 2')
  await say('lights on')
  await say('party on')
  expect((await mood()).look).toBe(40 + 24 + 3)
  // A second one forgets nothing.
  await say('party on')
  await say('party off')
  expect((await mood()).look).toBe(40 + 8 + 2)
  expect(await say('party off')).toBe('There is no party to end')
  await ui.unmount()
})

const lampsOf = (turns: number, long: number) => (turns * (turns + 1)) / 2 + long

test('every finished turn lights the tree, and a new day puts it out', async ($, on) => {
  const clock = world(on)
  const { ui, mood, say, turn } = await begin($)
  await say('tree on')
  await turn()
  expect((await mood()).lamps).toBe(lampsOf(1, 0))
  // Only a turn that was answered counts, and only the person's own.
  await turn({ reason: 'aborted', isAborted: true })
  await turn({ reason: 'error' })
  await turn({ agentId: 'a1' })
  expect((await mood()).lamps).toBe(lampsOf(1, 0))
  await turn({ durationMs: 180_000 })
  expect((await mood()).lamps).toBe(lampsOf(2, 1))
  expect(await say('tree')).toBe('2 of 40 lights are lit today')
  for (let i = 0; i < 40; i++) await turn()
  expect((await mood()).lamps).toBe(lampsOf(40, 1))
  expect(await say('tree')).toBe('All 40 lights are lit, after 42 turns today')
  // Twelve hours on it is another day here.
  for (let i = 0; i < 13; i++) await clock.advance(3_600_000)
  expect((await mood()).lamps).toBe(0)
  expect(await say('tree')).toBe('0 of 40 lights are lit today')
  await ui.unmount()
})

test('sessions that end a turn at once lose none of them', async ($, on) => {
  world(on, { kept: { day: { date: '2026-12-28', turns: 10, long: 2 } } })
  const { ui, mood, say, turn } = await begin($)
  expect((await mood()).lamps).toBe(lampsOf(10, 2))
  await Promise.all(Array.from({ length: 8 }, () => turn()))
  expect(await say('tree')).toMatch(/18 of 40/)
  await ui.unmount()
})
test('a count that makes no sense starts over', async ($, on) => {
  world(on, { kept: { day: 'oops', look: { level: 'x', hang: 99 } } })
  const { ui, mood, turn } = await begin($)
  expect(await mood()).toEqual(CALM)
  await turn()
  expect((await mood()).lamps).toBe(lampsOf(1, 0))
  await ui.unmount()
})

test('the new year rings at midnight, local time, and not a second before', async ($, on) => {
  const clock = world(on, { now: new Date(2026, 11, 31, 23, 58, 30).getTime() })
  const { ui, mood } = await begin($)
  const at = async (ms: number) => { await clock.advance(ms); return mood() }
  expect((await at(89_000)).call).toBe(1)
  expect((await at(1_000)).call).toBe(1 + 8)
  // Rounds go up by themselves until a quarter past, and no storm hides the show.
  expect((await mood()).look).toBe(LOOK + 4)
  const quarter = await at(14 * 60_000)
  expect(quarter).toEqual({ ...CALM, call: 9, look: LOOK + 4 })
  expect((await at(2 * 60_000)).look).toBe(LOOK)
  await ui.unmount()
})

test('a session opened at five past gets the show, unless events are off', async ($, on) => {
  world(on, { now: new Date(2027, 0, 1, 0, 5).getTime() })
  const { ui, mood } = await begin($)
  expect((await mood()).call).toBe(9)
  await ui.unmount()
})
test('no show with events off, with the snow off, or on another night', async ($, on) => {
  const clock = world(on, { now: new Date(2026, 11, 31, 23, 59).getTime(), kept: { isCalm: true } })
  const { ui, mood, say } = await begin($)
  await clock.advance(5 * 60_000)
  expect(await mood()).toEqual(CALM)
  // It can be seen at any time.
  await say('midnight')
  expect((await mood()).call).toBe(9)
  await ui.unmount()
})
test('no show on another night', async ($, on) => {
  const clock = world(on, { now: new Date(2026, 11, 28, 23, 59).getTime() })
  const { ui, mood } = await begin($)
  await clock.advance(5 * 60_000)
  expect((await mood()).call).toBe(1)
  await ui.unmount()
})

test('the tool does what the command does and says how things are', async ($, on) => {
  world(on)
  const { ui, mood, ask } = await begin($)
  expect((await ask({ action: 'tree on' })).result).toMatch(/Snow is on at 3 of 5, with tree$/)
  expect((await ask({ action: 'more' })).result).toBe('Snow is at 4 of 5. Snow is on at 4 of 5, with tree')
  await ask({ action: 'level', level: 2 })
  expect((await mood()).look).toBe(40 + 8 + 1)
  expect((await ask({ action: 'level', level: 7 })).deny).toBe('level needs a whole number from 1 to 5')
  expect((await ask({ action: 'melt the disk' })).deny).toMatch(/^Unknown action. Use one of: on, off/)
  expect((await ask({})).deny).toMatch(/^Unknown action/)
  expect((await mood()).look).toBe(40 + 8 + 1)
  expect((await ask({ action: 'off' })).result).toBe('Snow is off. Turn it on: /snow on. Snow is off')
  await ui.unmount()
})
test('in a terminal the tool says where the snow is', async ($, on) => {
  world(on, { surfaces: ['terminal'] })
  const { ui, mood, ask } = await begin($)
  expect((await ask({ action: 'more' })).result).toBe('The snow is drawn in the Claude desktop app alone, not here. Nothing was changed')
  expect(await mood()).toEqual(CALM)
  await ui.unmount()
})
