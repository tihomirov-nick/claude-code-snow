// What the snow does over time, played on the CPU: `node --test tests/`. See sim.cjs for what it needs.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { HOOKS, LAYERS, CELL, WINDOW, set, begin, flakesOf } = require('./play.cjs')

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
    seen.push({ count: flakesOf(s).length, light: s.cells().sum, pace: pace(before, gone(s)) })
  }
  return seen
}
const jump = (seen, of) => Math.max(...seen.slice(1).map((x, i) => Math.abs(of(x) - of(seen[i]))))

test('a storm swells over the falling snow and thins out again, and the snow never goes missing', () => {
  const s = begin()
  const calm = record(s, 1)
  const least = Math.min(...calm.map(x => x.light))
  const seen = record(s, 16.5, { 0: { gust: 1 } })
  const light = seen.map(x => x.light)
  const peak = Math.max(...light)
  assert.ok(Math.min(...light) >= least * 0.9, `least ${Math.min(...light)} of ${least}`)
  assert.ok(peak > least * 10, `peak ${peak} of ${least}`)
  // It takes its time both ways: no more than a ninth of the peak comes or goes in a sixth of a second.
  assert.ok(jump(seen, x => x.light) < peak / 9, `light jumps by ${jump(seen, x => x.light)} of ${peak}`)
  assert.ok(jump(seen, x => x.pace.x) < 0.45, `wind jumps by ${jump(seen, x => x.pace.x)}`)
  assert.ok(jump(seen, x => x.pace.y) < 0.12, `fall jumps by ${jump(seen, x => x.pace.y)}`)
  // It shows before its fourth second, and has gone by its end.
  assert.ok(light[21] > least * 1.5, `${light[21]} of ${least}`)
  assert.ok(light.at(-1) < least * 1.6)
  // The strength of the wind: up for seven seconds, ten at its height, then down.
  const top = Math.max(...seen.map(x => -x.pace.x))
  assert.ok(top > 2.2, `wind reaches ${top}`)
  const strong = seen.filter(x => -x.pace.x > top * 0.95).length / 6
  assert.ok(strong > 9 && strong < 14, `at its height for ${strong} s`)
})

test('not one flake goes missing in any frame of a storm: its cell is lit by it or by the veil', () => {
  const s = begin()
  const ids = s.draw('flying').filter(d => d.a[1] > 0.31).map(d => d.id)
  assert.ok(ids.length > 200)
  s.set({ gust: 1 })
  for (let i = 0; i < 26 * 30; i++) {
    s.step()
    if (i % 5) continue
    const { W, H, light } = s.cells()
    for (const id of ids) {
      const { at } = s.layer.flying.place(0, id)
      const col = Math.floor(((at[0] + 1) / 2) * 700 / CELL), row = Math.floor(((at[1] + 1) / 2) * 500 / CELL)
      if (col < 0 || row < 0 || col >= W || row >= H) continue
      assert.ok(light[row * W + col] > 0.05, `flake ${id} at second ${i / 30}`)
    }
  }
})

test('it calms down to the snow there was before', () => {
  const s = begin()
  const [before] = record(s, 0.1)
  s.set({ gust: 1 })
  s.go(26)
  const [after] = record(s, 0.1)
  assert.ok(Math.abs(after.light - before.light) < before.light * 0.15, `${after.light} after ${before.light}`)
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
    const light = seen.map(x => x.light)
    const peak = Math.max(...light)
    assert.ok(Math.min(...light) >= calm.light * 0.8, `least ${Math.min(...light)} of ${calm.light}`)
    assert.ok(jump(seen, x => x.light) < Math.max(peak * 0.14, 14), `light jumps by ${jump(seen, x => x.light)} of ${peak}`)
  })
}

test('the app never hides a layer for covering more than it declares', () => {
  for (const [width, height, px] of [[1512, 945, 0.5], [2560, 1440, 1.33], [520, 800, 0.5]]) {
    const s = begin({ level: 5, tree: 1, lights: 1, auto: 1, turns: 40, long: 20 }, { width, height, px })
    s.set({ gust: 1, heavy: 1, star: 1, ...set({ level: 5, tree: 1, lights: 1, auto: 1, shot: 1, midnight: 1, turns: 40, long: 20 }) })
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
  const seen = record(s, 3, { 0: set({ level: 5 }) })
  assert.ok(jump(seen, x => x.count) < counts[4] / 5, `jumps by ${jump(seen, x => x.count)} of ${counts[4]}`)
  // A storm starts from the level.
  const storm = level => {
    const s = begin({ level })
    s.set({ gust: 1 })
    s.go(9)
    return s.cells().sum
  }
  assert.ok(storm(1) < storm(3) * 0.92)
})

test('the trimmings are off until asked for, each on its own', () => {
  const s = begin({}, { width: 1000, height: 700 })
  for (const name of ['pine', 'garland', 'rounds']) assert.equal(s.draw(name).length, 0)
  s.set(set({ tree: 1 }))
  s.go(4)
  assert.ok(s.draw('pine').length > 60)
  assert.equal(s.draw('garland').length, 0)
  // The tree keeps clear of the words.
  const edge = s.G.composer[2] * s.G.size[0]
  assert.ok(s.draw('pine').every(d => d.x > edge))
  s.set(set({ lights: 1 }))
  s.go(6)
  assert.equal(s.draw('pine').length, 0)
  assert.ok(s.draw('garland').length > 80)
  // They hang under the app's bar, 49 points at most, and close to it.
  assert.ok(s.draw('garland').every(d => d.y + d.a[0] < s.G.size[1] - 49 && d.y > s.G.size[1] - 120))
  s.set(set({ lights: 1, hang: 4 }))
  const before = s.draw('garland')[0].y
  s.go(5)
  assert.ok(s.draw('garland')[0].y < before - 30)
  s.set(set({ lights: 1 }))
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
  s.set(set({ shot: 1 }))
  const lit = []
  for (let i = 0; i < 20; i++) { s.go(0.5); lit.push(s.draw('rounds').length) }
  assert.ok(Math.max(...lit) > 60)
  assert.equal(lit.at(-1), 0)
  const alone = begin({ auto: 1 })
  let on = 0
  for (let i = 0; i < 80; i++) { alone.go(1); if (alone.draw('rounds').length > 0) on++ }
  assert.ok(on >= 5 && on < 30, `${on} s of 80`)
})

test('a storm leaves the drifts alone, and the pointer clears a path in it, which closes again', () => {
  // Two alike: the pointer moves in the first alone.
  const both = [begin(), begin()]
  const deep = s => s.buffers.find(b => b.w === 512).d.reduce((sum, x, i) => (i % 4 ? sum : sum + x), 0)
  const near = s => {
    const { W, light } = s.cells()
    return light.reduce((sum, x, i) => sum + (Math.abs(Math.floor(i / W) * CELL - 300) < 40 && (i % W) * CELL > 200 && (i % W) * CELL < 500 ? x : 0), 0)
  }
  for (const s of both) { s.set(set({ rush: 1 })); s.go(15) }
  const before = deep(both[0])
  for (const s of both) { s.set({ gust: 1 }); s.go(10) }
  assert.ok(deep(both[0]) >= before * 0.99)
  const from = both[0].G.time
  both[0].go(0.6, t => [150 + 700 * (t - from), 300])
  both[1].go(0.6)
  const [swept, full] = both.map(near)
  assert.ok(swept < full * 0.4, `${swept} of ${full}`)
  for (const s of both) s.go(4)
  const [closed, still] = both.map(near)
  assert.ok(closed > still * 0.75, `${closed} of ${still}`)
})

test('Reduce Motion: a still picture, and no fireworks', () => {
  assert.ok(!/animation|<animate|@keyframes/.test(fs.readFileSync(path.join(HOOKS, 'still.ts'), 'utf8')))
  const s = begin({ tree: 1, lights: 1 })
  s.G.still = 1
  s.set(set({ tree: 1, lights: 1, shot: 1 }))
  for (let i = 0; i < 6; i++) { s.go(1); assert.equal(s.draw('rounds').length, 0) }
})

test('nothing flies up under the bar: fireworks and falling stars', () => {
  for (const [width, height] of [[1512, 945], [520, 800], [1000, 420]]) {
    const s = begin({}, { width, height })
    s.set({ ...set({ shot: 1, midnight: 1 }), star: 1 })
    for (let i = 0; i < 24; i++) {
      s.go(0.5)
      for (const name of ['rounds', 'star']) assert.ok(s.draw(name).every(d => d.y < height - 44), `${name} at ${width}x${height}`)
    }
  }
})

const lampsOn = s => s.draw('pine').filter(d => d.id >= 19 * 27)

test('each turn lights one more lamp, a long one a larger lamp, the star comes last', () => {
  const s = begin({ tree: 1 }, { width: 1100, height: 800 })
  s.go(2)
  // Dark at first, but there to be seen.
  assert.equal(lampsOn(s).length, 0)
  assert.ok(s.draw('pine').length > 150)
  let last = new Set()
  for (const [turns, long] of [[1, 0], [2, 0], [3, 1], [20, 4], [39, 9]]) {
    s.set(set({ tree: 1, turns, long }))
    // Each comes slowly.
    let least = 1
    const known = new Map(lampsOn(s).map(d => [d.id, d.a[1]]))
    for (let i = 0; i < 15; i++) {
      s.step()
      for (const d of lampsOn(s)) {
        least = Math.min(least, 1 - (d.a[1] - (known.get(d.id) ?? 0)))
        known.set(d.id, d.a[1])
      }
    }
    assert.ok(least > 0.5)
    s.go(6)
    const on = lampsOn(s)
    assert.equal(on.length, turns)
    assert.equal(on.filter(d => d.a[0] > 2.5).length, long)
    assert.equal(new Set(on.map(d => `${d.x},${d.y}`)).size, turns)
    // What was lit stays lit.
    for (const id of last) assert.ok(on.some(d => d.id === id))
    last = new Set(on.map(d => d.id))
  }
  const star = () => s.draw('pine').find(d => d.id < 19 * 27 && d.y === Math.max(...s.draw('pine').map(q => q.y)))
  assert.ok(star().a[0] < 1.6)
  s.set(set({ tree: 1, turns: 40, long: 9 }))
  let most = 0
  for (let i = 0; i < 120; i++) { s.step(); most = Math.max(most, star().a[0]) }
  s.go(3)
  assert.ok(star().a[0] > 2.4 && most > star().a[0] + 0.3, `${star().a[0]}, at most ${most}`)
  // A new day.
  s.set(set({ tree: 1 }))
  s.go(12)
  assert.equal(lampsOn(s).length, 0)
  assert.ok(star().a[0] < 1.6)
})

test('what the day has lit is there when a session opens, with no blink of the star', () => {
  const s = begin({ tree: 1, turns: 40, long: 3 }, { width: 1100, height: 800 })
  assert.equal(lampsOn(s).length, 39)
  assert.ok(Math.max(...s.draw('pine').map(d => d.a[0])) < 2.75)
})

test('the midnight show lasts two minutes, calls no storm of light and goes on if called again', () => {
  const s = begin()
  s.set(set({ midnight: 1 }))
  let dark = 0, most = 0
  for (let t = 1; t <= 118; t++) {
    if (t === 30) s.set(set({ midnight: 0 }))
    s.go(1)
    const now = s.draw('rounds').length
    most = Math.max(most, now)
    if (t > 3 && now === 0) dark++
  }
  assert.ok(dark < 6, `${dark} dark seconds`)
  assert.ok(most <= 8 * 72, `${most} dots`)
  s.go(6)
  assert.equal(s.draw('rounds').length, 0)
})

test('a party in a storm keeps every layer', () => {
  const s = begin({ level: 4, tree: 1, lights: 1, turns: 25, long: 5 }, { width: 1512, height: 945 })
  const least = s.cells().sum
  s.set({ gust: 1, ...set({ level: 4, tree: 1, lights: 1, turns: 25, long: 5, midnight: 1 }) })
  for (let t = 0; t < 10; t++) {
    s.go(2.4)
    assert.ok(s.cells().sum > least * 0.9)
    for (const name of LAYERS) assert.ok(s.covers(s.layer[name]) < s.layer[name].o.cover * WINDOW * 0.95, name)
  }
})
