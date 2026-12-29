import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const BACK = { plugin: 'snow-dots', component: 'Backdrop', requestId: 'b', props: { scene: 'dots', plugin: 'snow-dots', glass: { blur: 0, opacity: 0.5 } } } as const
const CALM = { quiet: 1, rush: 0, gust: 0, heavy: 0, whirl: 0, blast: 0, star: 0 }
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
