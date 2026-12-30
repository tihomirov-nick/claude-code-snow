// What the snow does over time, played on the CPU: `node --test tests/`. See sim.cjs for what it needs.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { load } = require('./sim.cjs')

const HOOKS = path.join(__dirname, '../plugins/snow-dots/hooks')
const LAYERS = ['pine', 'flying', 'thrown', 'garland', 'star', 'rounds']
const CELL = 8.5
const WINDOW = 1512 * 945
const look = ({ level = 3, tree = 0, lights = 0, auto = 0, shot = 0 } = {}) => shot + 2 * tree + 4 * lights + 8 * auto + 16 * (level - 1)

// A window with snow that has been falling for four seconds.
const begin = (choices, options = { width: 700, height: 500 }) => {
  const s = load(path.join(HOOKS, 'snow.ts'), options)
  s.set({ quiet: 1, look: look(choices) })
  const layer = Object.fromEntries(LAYERS.map((name, i) => [name, s.layers[i]]))
  s.go(4)
  return { ...s, layer, draw: name => s.dots(layer[name]) }
}
const flakesOf = s => s.draw('flying').filter(d => d.id % 3 === 0 && d.a[1] > 0.05)
const total = dots => dots.reduce((sum, d) => sum + d.a[1], 0)
// How far each flake has gone, in cells, by its own count, whatever the window's edges do.
const gone = s => Float32Array.from(s.buffers.find(b => b.w === 1800).d)
const pace = (before, after) => {
  let x = 0, y = 0, n = 0
  for (let i = 0; i < before.length; i += 4) { x += after[i] - before[i]; y += after[i + 1] - before[i + 1]; n++ }
  return { x: x / n, y: y / n }
}

// Plays an event and answers what was seen at each beat of a twelfth of a second or so.
const record = (s, seconds, calls = {}) => {
  const seen = []
  const steps = Math.round(seconds * 10)
  for (let i = 0; i < steps; i++) {
    if (calls[i]) s.set(calls[i])
    const before = gone(s)
    // Five frames hold two beats exactly.
    s.go(1 / 6)
    const f = flakesOf(s)
    seen.push({ count: f.length, light: total(f), large: f.filter(d => d.a[0] > 1.3).length, ids: new Set(f.map(d => d.id)), pace: pace(before, gone(s)), storm: s.buffers[0].d[1] })
  }
  return seen
}
const jump = (seen, of) => Math.max(...seen.slice(1).map((x, i) => Math.abs(of(x) - of(seen[i]))))

test('in a storm the same flakes speed up, and none of them ever goes missing', () => {
  const s = begin()
  const calm = record(s, 1)
  const least = Math.min(...calm.map(x => x.count))
  const seen = record(s, 16.5, { 0: { gust: 1 } })
  const peak = Math.max(...seen.map(x => x.count))
  assert.ok(Math.min(...seen.map(x => x.count)) >= least * 0.94, `least ${Math.min(...seen.map(x => x.count))} of ${least}`)
  assert.ok(peak > least * 3, `peak ${peak} of ${least}`)
  // No more than a twelfth of the peak comes or goes in a sixth of a second.
  assert.ok(jump(seen, x => x.count) < peak / 12, `count jumps by ${jump(seen, x => x.count)}`)
  assert.ok(jump(seen, x => x.pace.x) < 0.45, `wind jumps by ${jump(seen, x => x.pace.x)}`)
  assert.ok(jump(seen, x => x.pace.y) < 0.12, `fall jumps by ${jump(seen, x => x.pace.y)}`)
  const top = Math.max(...seen.map(x => -x.pace.x))
  assert.ok(top > 3, `wind reaches ${top}`)
  assert.ok(Math.max(...seen.map(x => x.large / x.count)) > (calm[0].large / calm[0].count) * 1.5)
  // The strength of the wind: up for seven seconds, ten at its height, then down.
  const strong = seen.filter(x => -x.pace.x > top * 0.95).length / 6
  assert.ok(strong > 9 && strong < 14, `at its height for ${strong} s`)
})

test('it calms down to the snow there was before', () => {
  const s = begin()
  const [before] = record(s, 0.1)
  s.set({ gust: 1 })
  s.go(26)
  const [after] = record(s, 0.1)
  assert.ok(Math.abs(after.count - before.count) < before.count * 0.12)
  assert.ok(Math.abs(after.pace.x - before.pace.x) < 0.6)
})

for (const [name, at, seconds] of [['gust', [30, 72, 125], 25], ['heavy', [15, 60, 135], 28], ['blast', [3, 7, 18], 7], ['whirl', [20, 60], 20]]) {
  test(`${name}: calling it again goes on from where it is`, () => {
    const s = begin()
    const [calm] = record(s, 0.1)
    let flip = 1
    const calls = { 0: { [name]: 1 } }
    for (const i of at) calls[i] = { [name]: (flip = 1 - flip) }
    const seen = record(s, seconds * 0.6, calls)
    const peak = Math.max(...seen.map(x => x.count))
    assert.ok(Math.min(...seen.map(x => x.count)) >= calm.count * 0.88, `least ${Math.min(...seen.map(x => x.count))} of ${calm.count}`)
    assert.ok(jump(seen, x => x.light) < Math.max(peak * 0.14, 14), `light jumps by ${jump(seen, x => x.light)} of ${peak}`)
  })
}

test('the app never hides a layer for covering more than it declares', () => {
  for (const [width, height, px] of [[1512, 945, 0.5], [2560, 1440, 1.33], [520, 800, 0.5]]) {
    const s = begin({ level: 5, tree: 1, lights: 1, auto: 1 }, { width, height, px })
    s.set({ gust: 1, heavy: 1, star: 1, look: look({ level: 5, tree: 1, lights: 1, auto: 1, shot: 1 }) })
    for (let t = 0; t < 8; t++) {
      s.go(1)
      for (const name of LAYERS) {
        const share = s.covers(s.layer[name]) / (s.layer[name].o.cover * WINDOW)
        assert.ok(share < 0.95, `${name} fills ${share} of its cover at ${width}x${height}`)
      }
    }
  }
})

test('five levels, each with more snow, and a change comes slowly', () => {
  const counts = [1, 2, 3, 4, 5].map(level => flakesOf(begin({ level })).length)
  for (let i = 1; i < 5; i++) assert.ok(counts[i] > counts[i - 1] * 1.25, counts.join())
  const s = begin({ level: 1 })
  const seen = record(s, 3, { 0: { look: look({ level: 5 }) } })
  assert.ok(jump(seen, x => x.count) < counts[4] / 5, `jumps by ${jump(seen, x => x.count)} of ${counts[4]}`)
  // A storm starts from the level.
  s.go(3)
  const calm = flakesOf(s).length
  s.set({ gust: 1 })
  s.go(9)
  assert.ok(flakesOf(s).length > calm * 1.4)
})

test('the trimmings are off until asked for, each on its own', () => {
  const s = begin({}, { width: 1000, height: 700 })
  for (const name of ['pine', 'garland', 'rounds']) assert.equal(s.draw(name).length, 0)
  s.set({ look: look({ tree: 1 }) })
  s.go(4)
  assert.ok(s.draw('pine').length > 60)
  assert.equal(s.draw('garland').length, 0)
  // The tree keeps clear of the words.
  const edge = s.G.composer[2] * s.G.size[0]
  assert.ok(s.draw('pine').every(d => d.x > edge))
  s.set({ look: look({ lights: 1 }) })
  s.go(6)
  assert.equal(s.draw('pine').length, 0)
  assert.ok(s.draw('garland').length > 80)
  assert.ok(s.draw('garland').every(d => d.y > s.G.size[1] - 60))
  assert.equal(s.draw('rounds').length, 0)
})

test('lights glimmer slowly', () => {
  const s = begin({ lights: 1, tree: 1 })
  s.go(3)
  let last = s.draw('garland').concat(s.draw('pine'))
  for (let i = 0; i < 60; i++) {
    s.step()
    const now = s.draw('garland').concat(s.draw('pine'))
    if (now.length === last.length) now.forEach((d, j) => assert.ok(Math.abs(d.a[1] - last[j].a[1]) < 0.04 || d.id !== last[j].id))
    last = now
  }
})

test('one round of fireworks, or rounds by themselves', () => {
  const s = begin()
  s.set({ look: look({ shot: 1 }) })
  const lit = []
  for (let i = 0; i < 20; i++) { s.go(0.5); lit.push(s.draw('rounds').length) }
  assert.ok(Math.max(...lit) > 60)
  assert.equal(lit.at(-1), 0)
  const alone = begin({ auto: 1 })
  let on = 0
  for (let i = 0; i < 80; i++) { alone.go(1); if (alone.draw('rounds').length > 0) on++ }
  assert.ok(on >= 5 && on < 30, `${on} s of 80`)
})

test('a storm leaves the drifts alone, and the pointer clears a path in it', () => {
  const s = begin()
  s.set({ rush: 1 })
  s.go(15)
  const drift = s.buffers.find(b => b.w === 512)
  const deep = () => drift.d.reduce((sum, x, i) => (i % 4 ? sum : sum + x), 0)
  const before = deep()
  s.set({ gust: 1 })
  s.go(10)
  assert.ok(deep() >= before * 0.99)
  const near = () => total(s.draw('flying').filter(d => Math.abs(d.y - 300) < 40 && d.x > 200 && d.x < 500))
  const full = near()
  const from = s.G.time
  s.go(0.6, t => [150 + 700 * (t - from), 300])
  assert.ok(near() < full * 0.4, `${near()} of ${full}`)
  s.go(4)
  assert.ok(near() > full * 0.6)
})

test('Reduce Motion: a still picture, and no fireworks', () => {
  assert.ok(!/animation|<animate|@keyframes/.test(fs.readFileSync(path.join(HOOKS, 'still.ts'), 'utf8')))
  const s = begin({ tree: 1, lights: 1 })
  s.G.still = 1
  s.set({ look: look({ tree: 1, lights: 1, shot: 1 }) })
  for (let i = 0; i < 6; i++) { s.go(1); assert.equal(s.draw('rounds').length, 0) }
})
