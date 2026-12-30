import type { EngineInterface, Register } from 'claude-code'

import { STILL } from './still'

const MINUTE = 60_000
// A turn this long earns a falling star when it ends.
const LONG_TURN = 2 * MINUTE

type Happening = 'gust' | 'heavy' | 'whirl' | 'blast' | 'star'
const WORDS: Record<string, { event: Happening; says: string }> = {
  storm: { event: 'gust', says: 'A storm is building. It swells for 7 seconds, blows for 10 and calms down again' },
  snowfall: { event: 'heavy', says: 'Heavy snowfall for about 26 seconds' },
  whirl: { event: 'whirl', says: 'A whirlwind is crossing the window' },
  squall: { event: 'blast', says: 'A squall: about 5 seconds' },
  star: { event: 'star', says: 'A falling star. Make a wish' },
}
// What chance picks from. A storm is the rarest.
const LOT: readonly Happening[] = ['heavy', 'heavy', 'whirl', 'whirl', 'blast', 'blast', 'blast', 'star', 'star', 'gust']

// What the person chose. It is kept from session to session.
type Look = { level: number; tree: boolean; lights: boolean; fireworks: boolean }
type Trim = 'tree' | 'lights' | 'fireworks'
const PLAIN: Look = { level: 3, tree: false, lights: false, fireworks: false }
const NAMES: Record<Trim, { on: string; off: string }> = {
  tree: { on: 'The tree is up. It needs a free margin to the right of the message box', off: 'The tree is gone' },
  lights: { on: 'The lights are on', off: 'The lights are off' },
  fireworks: { on: 'Fireworks: a round now and one about every minute', off: 'No more fireworks by themselves' },
}
let look: Look = PLAIN
// Flips to call one round of fireworks.
let shot = 0
// The shader takes 8 values at most, so the choices go to it as one number.
const pack = () => shot + 2 * Number(look.tree) + 4 * Number(look.lights) + 8 * Number(look.fireworks) + 16 * (look.level - 1)

// The shader keeps the clocks. An event's value flips to call it.
let mood = { quiet: 1, rush: 0, gust: 0, heavy: 0, whirl: 0, blast: 0, star: 0, look: pack() }
let nextAt = 0
let halfHour = -1
let turnBegan = 0
// Whether the scene is up: setting it again would start the snow over.
let isUp = false

function change($: EngineInterface, next: Partial<typeof mood>) {
  mood = { ...mood, ...next }
  $.ui.invalidate('ui.render')
}

function play($: EngineInterface, event: Happening) {
  change($, { [event]: 1 - mood[event] })
}

async function recall($: EngineInterface) {
  const kept = (await $.store.get('look')) as Partial<Look> | undefined
  const level = Number(kept?.level)
  look = {
    level: Number.isInteger(level) && level >= 1 && level <= 5 ? level : PLAIN.level,
    tree: kept?.tree === true,
    lights: kept?.lights === true,
    fireworks: kept?.fireworks === true,
  }
  change($, { look: pack() })
}

async function choose($: EngineInterface, next: Partial<Look>) {
  look = { ...look, ...next }
  await $.store.set('look', look)
  change($, { look: pack() })
}

// Answers the words that set a choice, or undefined for any other.
async function setting($: EngineInterface, words: readonly string[]) {
  const [name = '', to = ''] = words
  if (name === 'level' || name === 'more' || name === 'less') {
    const level = name === 'level' ? Number(to) : Math.min(Math.max(look.level + (name === 'more' ? 1 : -1), 1), 5)
    if (!Number.isInteger(level) || level < 1 || level > 5) return `Snow is at ${look.level} of 5. Set it: /snow level 1 to 5`
    if (level === look.level) return `Snow is already at ${level} of 5`
    await choose($, { level })

    return `Snow is at ${level} of 5`
  }
  if (name !== 'tree' && name !== 'lights' && name !== 'fireworks') return undefined
  if (to !== 'on' && to !== 'off') return name === 'fireworks' && to === '' ? undefined : `Try: /snow ${name} on, /snow ${name} off`
  if (name === 'fireworks' && to === 'on') shot = 1 - shot
  await choose($, { [name]: to === 'on' })

  return NAMES[name][to]
}

async function fall($: EngineInterface) {
  // Clear glass: the app's own panels, the strip around the message box among them, let the snow through at half strength.
  const set = await $.theme.set({ backdrop: { scene: 'dots', glass: { blur: 0, opacity: 0.5 } } })
  isUp = set.isDrawn

  return set
}

// By chance every 4 to 12 minutes, and by the clock: a storm on the hour, a snowfall at half past.
async function watch($: EngineInterface) {
  const now = await $.clock.now()
  const slot = Math.floor(now / (30 * MINUTE))
  const isNewSlot = halfHour >= 0 && slot !== halfHour
  const isDue = nextAt > 0 && now >= nextAt
  halfHour = slot
  if (isNewSlot || isDue || nextAt === 0) nextAt = now + (4 + 8 * Math.random()) * MINUTE
  if (!isNewSlot && !isDue) return
  if ((await $.store.get('isOff')) === true || (await $.store.get('isCalm')) === true) return
  play($, isNewSlot ? (slot % 2 === 0 ? 'gust' : 'heavy') : (LOT[Math.floor(Math.random() * LOT.length)] ?? 'star'))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'snow',
      description:
        'Snow: on, off, level 1-5, more, less, tree on/off, lights on/off, fireworks (on/off), storm, snowfall, whirl, squall, star, drifts, random, events on/off',
    })
    await recall($)
    if ((await $.store.get('isOff')) !== true) await fall($)
    await watch($)
    $.clock.every(20_000, () => watch($))

    return next(e)
  })

  on('command.run', { command: 'snow' }, async ($, e) => {
    const words = e.args.trim().toLowerCase().split(/\s+/)
    const word = words.join(' ')
    if (word === 'off') {
      await $.store.set('isOff', true)
      await $.theme.clear()
      isUp = false

      return { text: 'Snow is off. Turn it on: /snow on' }
    }
    if (word === 'events on' || word === 'events off') {
      await $.store.set('isCalm', word === 'events off')

      return { text: word === 'events off' ? 'Only quiet snow from now on' : 'Random and hourly events are on' }
    }
    const said = await setting($, words)
    if (said !== undefined) {
      if ((await $.store.get('isOff')) === true) return { text: `${said}. Snow is off, turn it on: /snow on` }
      if (!isUp) await fall($)

      return { text: said }
    }
    if (!isUp || word === 'on') {
      await $.store.set('isOff', false)
      const set = await fall($)
      if (!set.isDrawn) return { text: `Snow is not drawn yet: ${set.reason}` }
    }
    if (word === 'drifts') {
      change($, { rush: 1 - mood.rush })

      return { text: 'Drifts are growing: about 15 seconds' }
    }
    if (word === 'fireworks') {
      shot = 1 - shot
      change($, { look: pack() })

      return { text: 'Fireworks: five shells' }
    }
    if (word === 'random') {
      play($, LOT[Math.floor(Math.random() * LOT.length)] ?? 'star')

      return { text: 'Something is coming' }
    }
    const called = WORDS[word]
    if (called !== undefined) {
      play($, called.event)

      return { text: called.says }
    }

    return { text: 'It is snowing. Try: storm, more, less, tree on, lights on, fireworks, snowfall, whirl, squall, star, drifts, random' }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      turnBegan = await $.clock.now()
      change($, { quiet: 0 })
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const isLong = turnBegan > 0 && (await $.clock.now()) - turnBegan > LONG_TURN
      const isCalm = (await $.store.get('isCalm')) === true
      change($, isLong && !isCalm ? { quiet: 1, star: 1 - mood.star } : { quiet: 1 })
    }

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.plugin !== 'snow-dots') return next(e)
    const { Shader, Svg } = $.ui.resolve(e)

    return (
      <Shader module="./snow.ts" values={mood}>
        <Svg source={STILL} alt="Dotted snow" />
      </Shader>
    )
  })
}
