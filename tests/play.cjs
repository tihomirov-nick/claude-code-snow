// What the tests share: a window with snow in it, and the packed values.
const path = require('node:path')
const { load } = require('./sim.cjs')

const HOOKS = path.join(__dirname, '../plugins/snow-dots/hooks')
const LAYERS = ['pine', 'flying', 'thrown', 'garland', 'star', 'rounds']
const CELL = 8.5
const WINDOW = 1512 * 945
// The packed values, as register.tsx sends them.
const set = ({ level = 3, tree = 0, lights = 0, auto = 0, hang = 1, quiet = 1, rush = 0, shot = 0, midnight = 0, turns = 0, long = 0 } = {}) => ({
  look: tree + 2 * lights + 4 * auto + 8 * (level - 1) + 40 * hang,
  call: quiet + 2 * rush + 4 * shot + 8 * midnight,
  lamps: (turns * (turns + 1)) / 2 + long,
})

// A window with snow that has been falling for four seconds.
const begin = (choices, options = { width: 700, height: 500 }) => {
  const s = load(path.join(HOOKS, 'snow.ts'), options)
  s.set(set(choices))
  const layer = Object.fromEntries(LAYERS.map((name, i) => [name, s.layers[i]]))
  s.go(4)
  return { ...s, layer, draw: name => s.dots(layer[name]) }
}
const flakesOf = s => s.draw('flying').filter(d => d.a[1] > 0.05)

module.exports = { HOOKS, LAYERS, CELL, WINDOW, set, begin, flakesOf }
