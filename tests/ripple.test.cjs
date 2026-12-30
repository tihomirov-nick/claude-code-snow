// Whether the snow is easy on the eyes: how much it flickers, in numbers.
const test = require('node:test')
const assert = require('node:assert/strict')
const { begin } = require('./play.cjs')

// Ripple: how much the cells of the window change in a second, 1 for a whole large dot in each. Counted at each move.
const ripple = (s, seconds) => {
  let last = s.cells(), all = 0, words = 0, wordCells = 0, changed = 0, lit = 0
  const { W, H } = last, [left, , right, top] = s.G.composer
  const isWords = i => i % W > left * W + 1 && i % W < right * W - 1 && Math.floor(i / W) > H * top + 2
  for (let i = 0; i < W * H; i++) if (isWords(i)) wordCells++
  for (let f = 0; f < seconds * 30; f++) {
    const beat = Math.floor((s.G.time + 1e-6) * 12)
    s.step()
    if (f < seconds * 30 - 1 && Math.floor((s.G.time + 1e-6) * 12) === beat) continue
    const now = s.cells()
    now.light.forEach((x, i) => {
      const by = Math.abs(x - last.light[i])
      all += by
      if (isWords(i)) words += by
      if (x > 0.08 || last.light[i] > 0.08) { lit++; if (by > 0.08) changed++ }
    })
    last = now
  }
  return { all: all / (W * H) / seconds, words: words / wordCells / seconds, changed: changed / lit }
}
// The same count for the storm of 1.0.2 at its height, which was easy on the eyes: 1.0 to 1.15 for the window, 0.33 to 0.52
// for the words, 0.32 to 0.56 of the lit dots at each move. For 1.2.0, which was not: 2.6, 1.7 and 0.94.
const OLD_STORM = { all: 1.1, words: 0.45 }
const FULL = { width: 1512, height: 945, composer: [0.27, 0.03, 0.79, 0.13] }

for (const level of [3, 5]) {
  test(`level ${level}: a storm ripples less than that of 1.0.2`, () => {
    const s = begin({ level }, FULL)
    s.set({ gust: 1 })
    s.go(8)
    for (const wait of [0, 5]) {
      s.go(wait)
      const seen = ripple(s, 1.5)
      const says = JSON.stringify(seen)
      assert.ok(seen.all < OLD_STORM.all && seen.words < OLD_STORM.words && seen.changed < 0.5, says)
      console.log(`level ${level}, second ${wait ? 14.5 : 8}: ${says}`)
    }
  })
}

test('level 5: a snowfall, a squall and a whirlwind ripple less than that storm too', () => {
  for (const [name, at] of [['heavy', 6], ['blast', 0.7], ['whirl', 6]]) {
    const s = begin({ level: 5 }, FULL)
    s.set({ [name]: 1 })
    s.go(at)
    const seen = ripple(s, 1)
    assert.ok(seen.all < OLD_STORM.all && seen.words <= OLD_STORM.words * 1.05, `${name} ${JSON.stringify(seen)}`)
  }
})
