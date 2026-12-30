import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const BACK = { plugin: 'snow-dots', component: 'Backdrop', requestId: 'b', props: { scene: 'dots', plugin: 'snow-dots', glass: { blur: 0, opacity: 0.5 } } } as const
const CALM = { quiet: 1, rush: 0, gust: 0, heavy: 0, whirl: 0, blast: 0, star: 0, look: 32 }
const start = 1_800_000 * 1000 + 60_000

let sets = 0

function world(on: On) {
  sets = 0
  mock.store(on)
  on('command.register', () => ({ value: { command: 'snow' } }))
  on('theme.set', () => {
    sets += 1
    return { value: { isDrawn: true, requestId: 'b' } }
  })
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  return mock.clock(on, { now: start })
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
  expect(await mood()).toEqual({ ...CALM, gust: 1, rush: 1 })
  await $.turn.start({ text: 'x', turnId: 't1' })
  expect(await mood()).toEqual({ ...CALM, gust: 1, rush: 1, quiet: 0 })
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

test('the level and the trimmings are set one by one and kept', async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BACK, surface: 'desktop' })
  const look = async () => ((await ui.find({ type: 'Shader' }))?.props.values as { look: number }).look
  const say = async (args: string) => (await $.command.run({ command: 'snow', args } as never)) as { text: string }
  await say('level 5')
  expect(await look()).toBe(64)
  // It stops at the ends and refuses anything else.
  await say('more')
  expect(await look()).toBe(64)
  await say('less')
  expect(await look()).toBe(48)
  expect((await say('level 9')).text).toBe('Snow is at 4 of 5. Set it: /snow level 1 to 5')
  expect(await look()).toBe(48)
  await say('tree on')
  await say('lights on')
  expect(await look()).toBe(48 + 2 + 4)
  await say('tree off')
  expect(await look()).toBe(48 + 4)
  // One round flips the lowest bit and is not kept.
  await say('fireworks')
  expect(await look()).toBe(48 + 4 + 1)
  await say('fireworks on')
  expect(await look()).toBe(48 + 4 + 8)
  // A new session reads them back.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await look()).toBe(48 + 4 + 8)
  expect((await say('fireworks off')).text).toBe('No more fireworks by themselves')
  expect(await look()).toBe(48 + 4)
  await ui.unmount()
})

test('a choice made while the snow is off waits for it', async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'snow', args: 'off' } as never)
  const before = sets
  const said = (await $.command.run({ command: 'snow', args: 'lights on' } as never)) as { text: string }
  expect(said.text).toBe('The lights are on. Snow is off, turn it on: /snow on')
  expect(sets).toBe(before)
})
