// Dotted snow on a clear ground. Everything lands on one grid of 8.5 points and moves twelve times a second.
// Passes: "sky" keeps the clocks, "air" the wind the pointer stirs, "drift" the snow on the floor, "flakes" and "grains"
// what is in the air. "veil" is the storm's cover, one texel a cell. "show" draws it and the floor, "pine" the tree,
// "flying" and "thrown" what is in the air, then come the string of lights, the falling star and the fireworks.
// A storm is the veil, which thickens over the falling snow and thins out again. A picture has no `cover` to keep to, so
// however thick it gets, the app never hides it, and the flakes stay few enough for theirs.
import {
  abs, buffer, clamp, composer, cos, dt, exp, first, floor, fract, int, length, max, min, mix, mod, picture, pointers,
  px, scene, shader, shapes, sin, size, smoothstep, sqrt, step, still, time, unsigned, values, vec2, vec3, vec4,
} from 'claude-code/shader'
import type { Buffer } from 'claude-code/shader'

const CELL = 8.5
// Room for a snowfall. In calm at most CALM of them fly at the usual level.
const FLAKES = 3600
// They are kept in two rows: a buffer is 2048 wide at most.
const ROW = FLAKES / 2
const CALM = 1200
const GRAINS = 420
const COLUMNS = 512
const STORM_AFTER = 300
const STORM_EVERY = 60
const DRIFT_AFTER = 600
// How uneven the storm's cover is from cell to cell, and how softly its dots come and go.
const SPECK = 0.2
const SOFT = 0.12
const NONE = 9000
// In seconds from its call: each event swells until `up`, starts to fade at `down` and is over at `end`.
type Course = { up: number; down: number; end: number }
const STORM: Course = { up: 7, down: 17, end: 24.5 }
const FALL: Course = { up: 4, down: 19, end: 26 }
const WHIRL: Course = { up: 1.5, down: 12.5, end: 14 }
const BLAST: Course = { up: 0.9, down: 1.8, end: 5 }
const STAR_FOR = 1.7
// One round of fireworks: five shells of 12 rays, six dots a ray.
const ROUND_FOR = 7.2
const SHELLS = 5
const SPARKS = 72
// The midnight show: ten shells that take turns, each up again every five seconds, for two minutes.
const SHOW_FOR = 120
const SHOW_SHELLS = 10
const SHOW_EVERY = 5
// The app's own bar lies over the top of the window: 45 to 49 points. It tells a scene the window and the message box
// alone, so the room for the bar is set here.
const BAR = 49
// The tree is full at 40 turns: 39 lamps, then the star.
const LAMPS_FULL = 40
const SLOTS = 39
const RUSH_FOR = 14

// A shader takes 8 values at most, so some hold several things, each a whole number:
// gust is a storm, heavy a thick snowfall, whirl a whirlwind that crosses the window, blast a squall, star a falling star.
// Each calls its event when it flips.
// call: quiet + 2 rush + 4 shot + 8 midnight. quiet is 1 while no turn runs. The others call when they flip: rush grows the
// drifts in seconds, shot is a round of fireworks, midnight the long show.
// look: tree + 2 lights + 4 fireworks by themselves + 8 (level - 1) + 40 (how low the lights hang, 0 to 4).
// lamps: what the day's turns have lit on the tree. With n turns, m of them long, it is n (n + 1) / 2 + m.
const mood = values({
  gust: [0, 1], heavy: [0, 1], whirl: [0, 1], blast: [0, 1], star: [0, 1], call: [0, 15], look: [0, 199], lamps: [0, 860],
})

const rnd = (a: number, b: number): number => {
  let h = int(int(a) * 374761 + int(b) * 668265 + 1274126)
  h = int(h ^ (h >>> 13))
  h = int(h * 1274126177)
  h = int(h ^ (h >>> 16))
  h = int(h * 60493)
  h = int(h ^ (h >>> 15))
  return unsigned(h) / 4294967296
}
// Smooth noise, 0 to 1.
const cloud = (x: number, y: number, seed: number): number => {
  const ix = floor(x)
  const iy = floor(y)
  const fx = x - ix
  const fy = y - iy
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const row = iy + seed * 1013
  return mix(mix(rnd(ix, row), rnd(ix + 1, row), sx), mix(rnd(ix, row + 1), rnd(ix + 1, row + 1), sx), sy)
}

// One step is 1/12 s, or 2.5 frames of 1/30 s: the speeds below are in cells a frame.
const isBeat = (): boolean => first || floor(time * 12) > floor((time - dt) * 12)
const STEP = 2.5

// The grid is hung from the message box, so a flake can lie right on its top edge.
const grid = () => {
  const known = composer.z - composer.x > 0.02
  const top = known ? composer.w * size.y : 0
  const offset = mod(top + 0.35 * CELL, CELL)
  return {
    known,
    offset,
    cols: size.x / CELL,
    rows: size.y / CELL,
    left: known ? (composer.x * size.x) / CELL : -9,
    right: known ? (composer.z * size.x) / CELL : -9,
    top: known ? floor((top + 0.35 * CELL - offset) / CELL + 0.5) : -9,
  }
}

const speedOf = (at: vec2, was: vec2): vec2 => {
  const v = vec2((at - was) / max(dt, 0.008))
  return vec2(clamp(v.x, -1500, 1500), clamp(v.y, -1500, 1500))
}

// How strong an event is, 0 to 1, so many seconds after its call.
const swell = (t: number, c: Course): number => smoothstep(0, c.up, t) * smoothstep(c.end, c.down, t)
// Its clock when it is called again. One that is fading turns back at the strength it has, one at its height starts the
// height over, and one still growing goes on, so nothing ever jumps.
const again = (t: number, c: Course): number =>
  t >= c.end ? 0 : t > c.down ? (c.up * (c.end - t)) / (c.end - c.down) : min(t, c.up)

// 0: still seconds, storm clock, the last `gust`, 1 if the storm was called. 1: quiet seconds, amount of snow, seconds
// since the last storm began, always 1. 2: level from -2 to 2, tree, lights, fireworks by themselves. For heavy, whirl,
// blast and star in turn: 3 is seconds since each was called, 4 the flips last seen, 5 a number from chance drawn at the
// call. 6: seconds since the drifts were rushed. 7: `look` a frame ago, the choices as last read or -1 before that, snow
// on the branches, how low the lights hang. 8: two rounds of fireworks, the seconds since each began and its seed. 9: `call`
// and `lamps` a frame ago, each followed by what was last read. 10: lamps lit by turns, by long ones, the star, seconds
// since it was lit. 11: seconds since the midnight show began, and its seed. 12: the storm as the veil draws it, renewed
// once a beat: how far it has blown and fallen, in cells, its strength, and how white it is.
const sky: Buffer = buffer({ size: [13, 1], float: 32, filter: 'nearest' }, p => {
  const a = sky.at(vec2(0, 0))
  const b = sky.at(vec2(1, 0))
  const cell = p.cell.x
  const old = sky.at(p.cell)
  const choices = sky.at(vec2(7, 0)).y
  // A cleared buffer reads as zeros: start over then too.
  if (first || b.w < 0.5) {
    if (cell < 0.5) return vec4(0, NONE, mood.gust, 0)
    if (cell < 1.5) return vec4(0, 0, 999, 1)
    if (cell < 2.5) return vec4(levelOf(floor(mood.look + 0.5)), 0, 0, 0)
    if (cell < 3.5) return vec4(999)
    if (cell < 4.5) return vec4(mood.heavy, mood.whirl, mood.blast, mood.star)
    if (cell < 5.5) return vec4(0.5)
    if (cell < 6.5) return vec4(999, 0, 0, 0)
    if (cell < 7.5) return vec4(mood.look, -1, 0.3, floor(floor(mood.look + 0.5) / 40))
    if (cell < 8.5) return vec4(999, 999, 0, 0)
    if (cell < 9.5) return vec4(mood.call, -1, mood.lamps, -1)
    return cell < 10.5 ? vec4(0, 0, 0, 999) : cell < 11.5 ? vec4(999, 0, 0, 0) : vec4(0)
  }
  if (cell > 11.5) {
    if (!isBeat()) return old
    const storm = swell(a.y, STORM)
    // It whites out as it reaches its height, then settles into banks. Eased, so a storm called again whitens slowly too.
    const white = a.y > STORM.up - 1.5 && a.y < STORM.up + 3 ? 1 : 0
    return vec4(
      old.x + windOf(storm) * STEP,
      old.y + (storm > 0 ? (0.11 + 0.2 * storm) * STEP : 0),
      storm,
      storm > 0 ? old.w + (white - old.w) * 0.06 : 0,
    )
  }
  if (cell > 10.5) {
    return isFlipped(8) && old.x > SHOW_FOR ? vec4(0, floor(time * 30), 0, 0) : vec4(min(old.x + dt, 999), old.y, 0, 0)
  }
  if (cell > 9.5) {
    const read = sky.at(vec2(9, 0)).w
    if (read < 0) return old
    const n = floor((sqrt(8 * read + 1) - 1) / 2)
    const long = read - (n * (n + 1)) / 2
    const isFull = n >= LAMPS_FULL ? 1 : 0
    const goal = vec2(min(n, SLOTS) - min(long, SLOTS), min(long, SLOTS))
    // What was lit before this session is there at once. Later each lamp takes a second or so, and a new day puts all out.
    if (old.w > 900) return vec4(goal, isFull, 899)
    const far = vec2(goal - old.xy)
    const most = dt * max(0.8, length(far) / 1.2)
    const isLit = isFull > 0.5 && old.z === 0
    return vec4(
      old.x + clamp(far.x, -most, most),
      old.y + clamp(far.y, -most, most),
      clamp(old.z + (isFull > 0.5 ? dt : -dt) / 1.5, 0, 1),
      isLit ? 0 : min(old.w + dt, 899),
    )
  }
  if (cell > 8.5) {
    return vec4(
      mood.call, isAtRest(mood.call, old.x) ? floor(mood.call + 0.5) : old.y,
      mood.lamps, isAtRest(mood.lamps, old.z) ? floor(mood.lamps + 0.5) : old.w,
    )
  }
  if (cell > 7.5) {
    const isCalled = isFlipped(4)
    // By themselves: once in each 70 seconds, at a moment from chance.
    const turn = floor(time / 70)
    const at = turn * 70 + 8 + 50 * rnd(turn, 71)
    const isDue = sky.at(vec2(2, 0)).w > 0.5 && time >= at && time - dt < at && sky.at(vec2(11, 0)).x > SHOW_FOR
    const isFirst = old.x >= old.y
    const isFree = max(old.x, old.y) > ROUND_FOR
    const isOn = (isCalled || isDue) && isFree
    const seed = floor(time * 30)
    return vec4(
      isOn && isFirst ? 0 : min(old.x + dt, 999),
      isOn && !isFirst ? 0 : min(old.y + dt, 999),
      isOn && isFirst ? seed : old.z,
      isOn && !isFirst ? seed : old.w,
    )
  }
  if (cell > 6.5) {
    const storm = swell(a.y, STORM)
    const full = 0.45 + 0.1 * sky.at(vec2(2, 0)).x + 0.4 * max(storm, eventsNow().heavy)
    const low = floor(max(choices, 0) / 40)
    return vec4(
      mood.look, isAtRest(mood.look, old.x) ? floor(mood.look + 0.5) : old.y,
      old.z + (full - old.z) * (1 - exp(-dt / 14)),
      choices < 0 ? old.w : old.w + clamp(low - old.w, -dt * 2.5, dt * 2.5),
    )
  }
  if (cell > 5.5) {
    return vec4(isFlipped(2) ? 0 : min(old.x + dt, 999), 0, 0, 0)
  }
  if (cell > 2.5) {
    const since = sky.at(vec2(3, 0))
    const seen = sky.at(vec2(4, 0))
    const flips = vec4(mood.heavy, mood.whirl, mood.blast, mood.star)
    // 1 in each lane whose value has flipped.
    const called = vec4(step(0.5, abs(flips - seen)))
    // A whirlwind past the middle goes back the way it came.
    const isBack = since.y > WHIRL.end / 2 && since.y < WHIRL.end
    if (cell < 3.5) {
      const renewed = vec4(
        again(since.x, FALL),
        since.y >= WHIRL.end ? 0 : isBack ? WHIRL.end - since.y : since.y,
        again(since.z, BLAST),
        since.w > STAR_FOR ? 0 : since.w,
      )
      return vec4(min(mix(since + dt, renewed, called), 999))
    }
    if (cell < 4.5) return vec4(mix(seen, flips, called))
    const roll = floor(time * 30)
    // What is still going on keeps its way.
    const drawn = vec4(
      rnd(roll, 1),
      since.y >= WHIRL.end ? rnd(roll, 2) : isBack ? fract(old.y + 0.5) : old.y,
      since.z >= BLAST.end ? rnd(roll, 3) : old.z,
      since.w > STAR_FOR ? rnd(roll, 4) : old.w,
    )
    return vec4(mix(old, drawn, called))
  }
  if (cell > 1.5) {
    if (choices < 0) return old
    const slow = 1 - exp(-dt / 0.9)
    const level = levelOf(choices)
    return vec4(
      old.x + (level - old.x) * slow,
      old.y + (bitOf(choices, 1) - old.y) * slow,
      old.z + (bitOf(choices, 2) - old.z) * slow,
      bitOf(choices, 4),
    )
  }
  let moved = false
  for (const one of pointers) if (one.gone <= 0 && length(one.at - one.was) > 0.5) moved = true
  const isStill = !moved && isQuiet()
  const calm = isStill ? a.x + dt : 0
  const isCalled = abs(mood.gust - a.z) > 0.5
  const due = calm > STORM_AFTER && b.z > STORM_EVERY && a.y >= STORM.end

  if (cell < 0.5) {
    if (isCalled) return vec4(calm, again(a.y, STORM), mood.gust, 1)
    if (due) return vec4(calm, 0, a.z, 0)
    if (a.y >= STORM.end) return vec4(calm, NONE, a.z, 0)
    // Any stir lets a storm of its own die down from the strength it has. A called one runs to its end.
    const isLeft = a.w < 0.5 && calm <= STORM_AFTER && a.y < STORM.down
    const t = isLeft ? STORM.end - (min(a.y, STORM.up) / STORM.up) * (STORM.end - STORM.down) : a.y
    return vec4(calm, t + dt, a.z, a.w)
  }
  return vec4(isQuiet() ? b.x + dt : 0, min(b.y + dt / 1.5, 1), isCalled || due ? 0 : b.z + dt, 1)
})
// The app eases a value to what the mod sent, so a whole number counts once the value has come to rest on it.
function isAtRest(value: number, last: number): boolean {
  return abs(value - last) < 0.01 && abs(value - floor(value + 0.5)) < 0.1
}
function bitOf(n: number, bit: number): number {
  return mod(floor(n / bit), 2)
}
function levelOf(look: number): number {
  return mod(floor(look / 8), 5) - 2
}
function isFlipped(bit: number): boolean {
  const was = sky.at(vec2(9, 0))
  return was.y >= 0 && isAtRest(mood.call, was.x) && bitOf(floor(mood.call + 0.5), bit) !== bitOf(was.y, bit)
}
function isQuiet(): boolean {
  const read = sky.at(vec2(9, 0)).y
  return read < 0 || bitOf(read, 1) > 0.5
}
// The storm, 0 to 1. It swells for seven seconds, blows for ten and calms for seven and a half.
const stormNow = (): number => swell(sky.at(vec2(0, 0)).y, STORM)
// Its wind, in cells a frame.
function windOf(storm: number): number {
  return 0.87 * storm * sqrt(storm)
}
// The choices, eased: how much snow, from -2 to 2, then the tree and the lights, 0 to 1.
const chosen = (): vec4 => sky.at(vec2(2, 0))

// The called events: how strong each is now, 0 to 1, and which way it goes.
function eventsNow() {
  const t = sky.at(vec2(3, 0))
  const luck = sky.at(vec2(5, 0))
  const side = luck.y < 0.5 ? -1 : 1
  const across = side * (clamp(t.y / WHIRL.end, 0, 1) * 1.3 - 0.65)
  return {
    heavy: swell(t.x, FALL),
    whirl: swell(t.y, WHIRL),
    eye: vec2(size.x * (0.5 + across), size.y * (0.52 + 0.14 * sin(across * 9))),
    spin: fract(luck.y * 2) < 0.5 ? -1 : 1,
    blast: swell(t.z, BLAST) * (luck.z < 0.5 ? -1 : 1),
    star: t.w,
    from: luck.w,
  }
}

// Wind the pointer leaves behind it, in points a second: a jet that curls back at its sides.
const air: Buffer = buffer({ scale: 1 / 28, float: 16, filter: 'linear' }, p => {
  let v = first ? vec2(0) : vec2(air.at(p.cell).xy * exp(-dt / 1.05))
  for (const one of pointers) {
    if (one.gone <= 0 && one.age > 0) {
      const gone = vec2(one.at - one.was)
      const far = length(gone)
      if (far > 0.5 && far < 600) {
        const to = vec2(p.point - one.at)
        const push = min(0.45 + (0.6 * far) / max(dt * 1000, 8), 1.25)
        const near = exp(-(to.x * to.x + to.y * to.y) / 39200)
        const spin = (gone.x * to.y - gone.y * to.x) / 19600
        v = vec2(v + vec2(gone.x - spin * to.y, gone.y + spin * to.x) * push * near)
      }
    }
  }
  return vec4(clamp(v.x, -900, 900), clamp(v.y, -900, 900), 0, 1)
})
const airAt = (at: vec2): vec2 => {
  const v = air.sample(vec2(at / size)).xy
  const soft = length(v) / 340
  return vec2((v * 0.65) / sqrt(1 + soft * soft))
}

// The tree stands in the right margin, clear of the words, and grows with the room there. In cells: the column of its
// trunk, its half width, its height. A margin under nine cells has no place for it.
const treeNow = () => {
  const g = grid()
  const room = g.known ? g.cols - g.right : g.cols * 0.2
  const half = min(floor((room - 3) / 2), 9)
  const high = min(floor(half * 2.6) + 3, floor(g.rows * 0.5))
  return { at: floor(g.cols - room * 0.5), half, high, on: half >= 3 ? chosen().y : 0 }
}
// Half its width at a height, below 0 where there is none: a trunk of two rows, then three tiers.
const treeWide = (half: number, high: number, h: number): number => {
  if (h < 0 || h >= high) return -1
  if (h < 2) return half > 5 ? 1 : 0
  const u = ((h - 2) / (high - 2)) * 3
  const tier = floor(u)
  const v = u - tier
  return half * (1 - 0.27 * tier) * (1 - (tier > 1.5 ? 1 : 0.62) * v)
}

// The full drifts: low hills across the window, the highest in the right corner. Points.
const hill = (u: number, at: number, high: number, left: number, right: number): number => {
  const n = (u - at) / (u < at ? left : right)
  return high * exp(-n * n)
}
const fullAt = (x: number): number => {
  const u = x / size.x
  const shape =
    0.03 + hill(u, 0.04, 0.13, 0.22, 0.135) + hill(u, 0.335, 0.055, 0.13, 0.075) + hill(u, 0.43, 0.03, 0.06, 0.05) +
    hill(u, 0.795, 0.105, 0.115, 0.17) + hill(u, 0.98, 0.15, 0.14, 0.16)
  const high = shape * 1.2 * min(size.x, size.y) + 2.5 * sin(x / 41) + 1.5 * sin(x / 17 + 2)
  // Between the margins it stays about as low as the message box, to leave the words alone.
  const known = composer.z - composer.x > 0.02
  const from = composer.x * size.x
  const to = composer.z * size.x
  const out = max(from - x, x - to)
  const room = known ? composer.w * size.y + 7 + max(out, 0) * 0.9 : size.y * 0.2
  return max(min(high, room), 0)
}

// r: depth in points. g: what it is falling to, or NONE. b: how fast it falls.
const drift: Buffer = buffer({ size: [COLUMNS, 1], float: 32, filter: 'linear' }, p => {
  if (first) return vec4(0, NONE, 0, 1)
  const old = drift.at(p.cell)
  const x = p.uv.x * size.x
  const c = sky.at(vec2(1, 0))
  const force = stormNow()
  // A rush ends by itself, so what is dug after it stays dug.
  const isRushed = sky.at(vec2(6, 0)).x < RUSH_FOR
  const isGrowing = c.x > DRIFT_AFTER || isRushed
  let deep = old.r
  if (!isQuiet()) deep = deep * exp(-dt / 4)
  else if (isGrowing) {
    const rate = isRushed ? 1 / 4 : 1 / 1080 + 0.05 * force
    deep = deep + max(fullAt(x) - deep, 0) * (1 - exp(-dt * rate))
  }
  // Round the tree the snow lies low, so it is never buried.
  const tree = treeNow()
  const low = tree.high * CELL * 0.2 + max(abs(x / CELL - tree.at) - tree.half, 0) * CELL * 0.8
  if (tree.on > 0.5) deep = deep - max(deep - low, 0) * (1 - exp(-dt * 1.5))
  let goal = old.g
  for (const one of pointers) {
    if (one.gone <= 0) {
      const from = min(one.at.x, one.was.x)
      const to = max(one.at.x, one.was.x)
      const here = drift.sample(vec2(one.at.x / size.x, 0.5)).r
      const isMoving = length(one.at - one.was) > 0.5
      if (isMoving && here > max(0.5, one.at.y - 18)) {
        const off = max(max(from - 20 - x, x - to - 20), 0)
        const cut = max(one.at.y - 36, 0) + 1.5 * (sqrt(off * off + 81) - 9)
        if (cut < deep) goal = min(goal, cut)
      }
    }
  }
  let fall = old.b
  if (goal < NONE - 1) {
    fall = fall + 4200 * dt
    deep = max(deep - (170 + fall) * dt, goal)
    if (deep <= goal + 0.01) {
      goal = NONE
      fall = 0
    }
  }
  // Sharp ridges slump.
  const mean = (drift.at(vec2(p.cell.x - 1, 0)).r + drift.at(vec2(p.cell.x + 1, 0)).r) / 2
  deep = deep - max(deep - mean - 0.25, 0) * min(dt * 20, 0.6)
  return vec4(max(deep, 0), goal, fall, 1)
})
const depthAt = (x: number): number => drift.sample(vec2(x / size.x, 0.5)).r

// How far each flake has strayed from its own place in the window, in cells, and the beats it still lies on the message
// box. The place itself is worked out from the size each time, so a new size or a cleared buffer can't bunch them up.
// A resting pointer draws the flakes near it into a slow ring, in points a second. Each lets go now and then, so the ring
// is always made of fresh snow. The third lane is how firmly it holds.
const REACH = 190
const pullAt = (id: number, at: vec2): vec3 => {
  let v = vec3(0)
  if (fract(time / 10 + rnd(id, 8)) > 0.75) return v
  for (const one of pointers) {
    if (one.gone <= 0) {
      const to = vec2(one.at - at)
      const far = max(length(to), 1)
      const hold = smoothstep(REACH, 60, far)
      const way = vec2(to / far)
      const inward = clamp((far - 24 - 60 * rnd(id, 9)) * 2.2, -120, 190)
      v = vec3(vec2(way.x * inward - way.y * 95, way.y * inward + way.x * 95) * hold, max(v.z, hold))
    }
  }
  return v
}
const placeOf = (id: number, strayed: vec4): vec2 => {
  const g = grid()
  return vec2(
    mod(rnd(id, 1) * (g.cols + 24) + strayed.x, g.cols + 24) - 12,
    mod(rnd(id, 2) * (g.rows + 6) + strayed.y, g.rows + 6) - 3,
  )
}
const flakes: Buffer = buffer({ size: [ROW, 2], float: 32, filter: 'nearest' }, p => {
  const id = p.cell.x + p.cell.y * ROW
  if (first) return vec4(0, 0, 0, 1)
  const old = flakes.at(p.cell)
  if (!isBeat()) return old
  const g = grid()
  const at = placeOf(id, old)
  const storm = stormNow()
  const own = 0.6 + 0.5 * (0.55 + 0.9 * rnd(id, 3))
  const breath = max(sin(time * 0.31 + sin(time * 0.13) * 2), 0)
  const wind = windOf(storm) + 0.14 * breath * breath * breath * (1 - storm)
  const pace = STEP * (1 + 0.08 * chosen().x)
  const spot = vec2((at.x + 0.5) * CELL, at.y * CELL + g.offset)
  const pull = pullAt(id, spot)
  const event = eventsNow()
  // The whirlwind draws in what it meets, carries it round and lets it go behind.
  const toEye = vec2(event.eye - spot)
  const fromEye = max(length(toEye), 1)
  const caught = event.whirl * smoothstep(300, 90, fromEye) * (fract(rnd(id, 12) + time / 7) < 0.85 ? 1 : 0)
  const wayIn = vec2(toEye / fromEye)
  const inward = clamp((fromEye - 20 - 110 * rnd(id, 13)) * 2, -160, 260)
  const round = event.spin * 330
  const whirl = vec2(wayIn.x * inward - wayIn.y * round, wayIn.y * inward + wayIn.x * round)
  const held = max(pull.z * (1 - storm), caught)
  const stir = vec2((airAt(spot) * 2.4 + pull.xy * (1 - storm) + whirl * caught) / CELL / 12)
  const sway = 1.1 * (sin(0.02 * own * time * 30 + id) - sin(0.02 * own * (time * 30 - STEP) + id))
  const x = old.x - (wind - 0.01) * own * pace * (1 - held) + event.blast * (0.6 + 0.5 * own) * STEP * (1 - held) + stir.x + sway * (1 - held)
  const fall = stir.y - (0.11 + 0.2 * storm + 0.04 * event.heavy) * own * pace * (1 - 0.9 * held)
  if (old.z > 0.5 && held < 0.1) {
    // Lying on the box: it holds still, then slips out of sight behind it.
    return vec4(old.x, old.z > 1.5 ? old.y : old.y - 1.5, old.z - 1, 1)
  }
  const isOver = g.known && at.x > g.left && at.x < g.right
  if (storm < 0.4 && abs(event.blast) < 0.2 && isOver && at.y > g.top + 0.4 && at.y + fall <= g.top + 0.4) {
    return vec4(x, old.y + g.top - at.y, 1 + floor(12 * (0.5 + rnd(id, floor(time)))), 1)
  }
  return vec4(x, old.y + fall, 0, 1)
})

// Row 0: place and speed in points. Row 1: seconds left. They wait out of sight until snow is dug.
const grains: Buffer = buffer({ size: [GRAINS, 2], float: 32, filter: 'nearest' }, p => {
  const id = p.cell.x
  const isLife = p.cell.y > 0.5
  const at = grains.at(vec2(id, 0))
  const life = grains.at(vec2(id, 1)).r
  if (first) return vec4(0)
  if (life > 0) {
    if (isLife) return vec4(at.y < depthAt(at.x) - 4 ? 0 : life - dt, 0, 0, 1)
    const drag = 2.2 + 3 * rnd(id, 41)
    const vx = at.z + (34 * sin(at.y / 37 + time * 1.7) - at.z) * drag * dt
    const vy = at.w - (at.w * drag + 430) * dt
    return vec4(at.x + vx * dt, at.y + vy * dt, vx, vy)
  }
  const roll = floor(time * 60)
  let born = vec4(0)
  let left = 0
  for (const one of pointers) {
    if (one.gone <= 0) {
      const x = one.at.x + (rnd(id, roll) - 0.5) * 34
      const snow = drift.sample(vec2(x / size.x, 0.5))
      const v = speedOf(one.at, one.was)
      if (length(v) > 40 && snow.r > 3 && one.at.y < snow.r + 14 && rnd(roll, id) < 0.3) {
        const kick = 0.2 + 0.6 * rnd(id + 3, roll)
        const lift = max(v.y, 0) * kick + (50 + 0.36 * length(v)) * (0.25 + 0.75 * rnd(id + 5, roll))
        born = vec4(x, min(snow.r, one.at.y + 14) * (0.75 + 0.25 * rnd(id, roll + 9)) + 3, (v.x * kick + (rnd(id + 7, roll) - 0.5) * 70) * 0.5, lift * 0.75)
        left = 0.32 + 0.51 * rnd(id + 9, roll)
      }
    }
  }
  return isLife ? vec4(left, 0, 0, 1) : born
})

// The storm's cover in each cell, 0 to 1: up to a half a small dot comes up, from there it grows into a large one. It has
// no hard steps, so a cell dims and swells as the storm blows through it, and does not blink.
const veil = buffer({ scale: 1 / CELL, float: 16, filter: 'nearest' }, p => {
  const now = sky.at(vec2(12, 0))
  const storm = now.z
  if (storm <= 0) return vec4(0, 0, 0, 1)
  const g = grid()
  const col = p.cell.x
  const row = p.cell.y
  const tree = treeNow()
  if (tree.on > 0.5 && abs(col - tree.at) <= treeWide(tree.half, tree.high, row) + 0.25) return vec4(0, 0, 0, 1)
  const x = col + now.x
  const y = row + now.y * 0.5
  // Broad banks roll by, and thin streaks run through them faster.
  const bank = cloud(x / 34, y / 13 + 2 * sin(x / 60), 3) * 0.7 + cloud(x / 12, y / 5, 7) * 0.3
  const roll = sin(x / 23 + y / 9 + bank * 3)
  const along = x + now.x * 0.5
  const streak = cloud(along / 46, y / 5.2 + 0.6 * sin(x / 31), 11) * 0.62 + cloud(along / 13, y / 1.4, 13) * 0.38
  const shape = (0.85 * (smoothstep(0.28, 0.72, bank) * 2 - 1) * 0.42 + 0.17 * roll + 0.05 + 0.26 * now.w) * storm
  // A low level thins it. A high one adds nothing: the flakes are many already.
  const cover = 0.1 * now.w - 0.05 - 0.8 * (1 - storm) + 0.07 * min(chosen().x, 0)
  const speck = rnd(floor(x), row)
  const v = cover + shape + 0.68 * smoothstep(0.34, 0.72, streak) + (speck - 0.5) * SPECK
  // The pointer sweeps a clear path through the storm, which closes again in a second or two.
  const swept = smoothstep(12, 90, length(airAt(vec2((col + 0.5) * CELL, row * CELL + g.offset))))
  const lit = v - 1.2 * swept
  return vec4(0.5 * smoothstep(0.25 - SOFT, 0.25 + SOFT, lit) + 0.5 * smoothstep(0.62 - SOFT, 0.62 + SOFT, lit), 0, 0, 1)
})

// Dots, in points: their radii and their color.
const SMALL = 1.05
const LARGE = 1.6
// The Svg below is all but clear: white at 2% in a light window, black in a dark one.
const isLight = (): number => (scene.sample(vec2(0.5, 0.5)).r > 0.008 ? 1 : 0)

const ink = (): vec3 => mix(vec3(0.6, 0.592, 0.565), vec3(0.53, 0.522, 0.49), isLight())

// Where the words are, 0 to 1: between the message box's sides, with a soft edge in the margins.
const wordsAt = (x: number): number => {
  const known = composer.z - composer.x > 0.02
  const left = composer.x * size.x
  const right = composer.z * size.x
  return known ? smoothstep(left - 50, left + 10, x) * smoothstep(right + 50, right - 10, x) : 0
}

const show = picture(p => {
  const g = grid()
  const col = floor(p.point.x / CELL)
  const row = floor((p.point.y - g.offset) / CELL + 0.5)
  const off = length(vec2(p.point.x - (col + 0.5) * CELL, p.point.y - row * CELL - g.offset))
  if (off > 2.6) return vec4(0)
  // On the floor: a bright crust, thicker where the slope faces the wind, and fine dots under it.
  const x = (col + 0.5) * CELL
  const deep = depthAt(x) / CELL
  const under = deep - (row + g.offset / CELL)
  if (under <= 0 || deep <= 0.3) {
    const lit = veil.at(vec2(col, max(row, 0))).r
    if (lit < 0.01) return vec4(0)
    const wide = mix(SMALL, LARGE, clamp(lit * 2 - 1, 0, 1))
    const solid = smoothstep(wide + 0.5 * p.px, wide - 0.5 * p.px, off) * min(lit * 2, 1) * (1 - 0.8 * wordsAt(x))
    return vec4(ink() * solid, solid)
  }
  const slope = (depthAt(x + 4 * CELL) - depthAt(x - 4 * CELL)) / (8 * CELL)
  const crust = 1.3 + (2.5 + 0.35 * deep * smoothstep(-0.1, 0.45, slope)) * (0.15 + 0.85 * cloud(col / 5, row / 3, 17))
  const r = under < crust ? LARGE : SMALL
  const a = smoothstep(r + 0.5 * p.px, r - 0.5 * p.px, off)
  return vec4(ink() * a, a)
})

// Everything else is drawn over that, a point a dot, each put in the middle of its cell. a: its radius, how solid it is,
// how wide the point is, and how far a soft glow round it goes. b: its color.
const dotAt = (col: number, row: number, r: number, solid: number, color: vec3, glow: number) => {
  const middle = vec2((col + 0.5) * CELL, row * CELL + grid().offset)
  const wide = 2 * (max(r, glow) + 0.6)
  return {
    at: vec2((middle / size) * 2 - 1),
    size: wide / px,
    a: vec4(r, solid, wide, glow),
    b: vec4(color, 0),
    hide: solid < 0.01 || middle.y < depthAt(middle.x),
  }
}
const disc = (a: vec4, color: vec3, coord: vec2, px: number): vec4 => {
  const off = length(vec2(coord - 0.5)) * a.z
  const core = smoothstep(a.x + 0.5 * px, a.x - 0.5 * px, off)
  const halo = a.w > 0 ? 0.22 * smoothstep(a.w, a.x * 0.5, off) : 0
  const solid = max(core, halo) * a.y
  return vec4(color * solid, solid)
}
const rowAt = (y: number): number => floor((y - grid().offset) / CELL + 0.5)
const dimAt = (col: number, most: number): number => 1 - most * wordsAt((col + 0.5) * CELL)
// Three colors of light, chosen by a number from 0 to 1: amber, a soft red, a pale blue.
const lamp = (n: number): vec3 => {
  const day = isLight()
  if (n < 0.45) return mix(vec3(0.93, 0.72, 0.38), vec3(0.8, 0.54, 0.16), day)
  if (n < 0.75) return mix(vec3(0.85, 0.47, 0.42), vec3(0.77, 0.36, 0.31), day)
  return mix(vec3(0.58, 0.72, 0.84), vec3(0.34, 0.53, 0.7), day)
}
// A slow glimmer, each light at its own pace: one breath takes five to nine seconds.
const glimmer = (id: number): number => 0.68 + 0.32 * sin(time * (0.7 + 0.55 * rnd(id, 61)) + 6.28 * rnd(id, 62))

const pine = shapes(
  { count: 1, instances: 19 * 27 + SLOTS, cover: 0.06, draw: 'points' },
  (vertex, instance) => {
    const tree = treeNow()
    const lit = sky.at(vec2(10, 0))
    const slot = instance - 19 * 27
    const isLamp = slot >= 0
    // A lamp has its place on the tree for good. Short turns light them from the first up, long ones from the last down.
    const spot = fract(slot * 0.6517 + 0.31)
    const lampAt = 2 + floor((tree.high - 4) * (1 - sqrt(1 - 0.96 * spot)))
    const lampIn = max(treeWide(tree.half, tree.high, lampAt) - 0.75, 0)
    const h = isLamp ? lampAt : floor(instance / 19)
    const dx = isLamp ? floor((fract(slot * 0.7186 + 0.17) * 2 - 1) * lampIn + 0.5) : instance - h * 19 - 9
    const small = clamp(lit.x - slot, 0, 1)
    const large = clamp(lit.y - (SLOTS - 1 - slot), 0, 1)
    const wide = treeWide(tree.half, tree.high, h)
    const isTop = !isLamp && dx === 0 && h === tree.high
    const isIn = abs(dx) <= wide + 0.25
    // Snow lies where a branch has nothing over it.
    const isOpen = isIn && h > 1 && abs(dx) > treeWide(tree.half, tree.high, h + 1) + 0.25
    const isSnowy = isOpen && rnd(instance, 51) < sky.at(vec2(7, 0)).z * 1.1
    const needle = mix(vec3(0.36, 0.5, 0.41), vec3(0.36, 0.53, 0.43), isLight())
    const wood = vec3(0.5, 0.42, 0.34)
    // The star comes last, with one slow swell of light.
    const swell = smoothstep(0, 1.6, lit.w) * smoothstep(4.2, 1.8, lit.w)
    const color = vec3(isLamp ? lamp(rnd(slot, 52)) : isTop ? mix(ink(), lamp(0), lit.z) : isSnowy ? ink() : h < 2 ? wood : needle)
    const full = clamp((lit.x + lit.y) / SLOTS, 0, 1)
    const r = isTop ? 1.4 + 1.1 * lit.z + 0.7 * swell : isLamp ? (large > 0 ? 2.7 : 1.9) : isSnowy ? LARGE + 0.1 : 1.15 + 0.3 * rnd(instance, 53)
    const solid = isTop ? 0.6 + 0.35 * lit.z : isLamp ? glimmer(slot) * max(small, large) : isSnowy ? 1 : 0.7 + 0.1 * full
    const glow = isTop ? (7 + 4 * swell) * step(0.01, lit.z) : isLamp ? (large > 0 ? 7 : 4.5) : 0
    const dot = dotAt(tree.at + dx, h, r, solid * tree.on, color, glow)
    return { at: dot.at, size: dot.size, a: dot.a, b: dot.b, hide: dot.hide || !(isIn || isTop) }
  },
  spot => disc(spot.a, spot.b.rgb, spot.coord, spot.px),
)

// A flake near the edge of the count is part clear, so each fades in and out in the air.
const flying = shapes(
  { count: 1, instances: FLAKES, cover: 0.2, draw: 'points' },
  (vertex, id) => {
    const g = grid()
    const storm = stormNow()
    const event = eventsNow()
    const level = chosen().x
    const flake = placeOf(id, flakes.at(vec2(mod(id, ROW), floor(id / ROW))))
    const area = ((g.cols + 24) * (g.rows + 6)) / 11856
    const calm = min(426 * area, CALM) * sky.at(vec2(1, 0)).y * exp(0.45 * level)
    // Above the usual level a squall and a storm add fewer: with so many in the air it would only flicker.
    const spare = 1 - 0.5 * max(level, 0)
    const many = min(calm * (1 + 1.4 * event.heavy + spare * (0.5 * abs(event.blast) + 0.3 * storm)), FLAKES * 1.1)
    const there = clamp((many - id) / (0.08 * many + 1), 0, 1)
    const col = floor(flake.x + 0.5)
    const row = floor(flake.y + 0.5)
    const share = 0.3 + 0.05 * level + 0.35 * event.heavy + 0.2 * storm
    const grown = smoothstep(-0.05, 0.05, share - rnd(id, 5))
    const r = mix(SMALL, LARGE, grown)
    // The pointer sweeps a clear path through the storm, which closes again in a second or two.
    const swept = storm > 0 ? storm * smoothstep(45, 120, length(airAt(vec2((col + 0.5) * CELL, row * CELL + g.offset)))) : 0
    const tree = treeNow()
    const isCaught = tree.on > 0.5 && abs(col - tree.at) <= treeWide(tree.half, tree.high, row) + 0.25
    const solid = there * (1 - swept) * dimAt(col, 0.68 + 0.12 * storm)
    // Over a dot of the veil it adds only what it has more, so the storm does not sparkle with flakes that cross it.
    const lit = min(veil.at(vec2(max(col, 0), max(row, 0))).r * 2, 1) * dimAt(col, 0.8)
    const dot = dotAt(col, row, r, storm > 0 ? max(solid - lit, 0) / max(1 - lit, 0.01) : solid, ink(), 0)
    return { at: dot.at, size: dot.size, a: dot.a, b: dot.b, hide: dot.hide || isCaught }
  },
  spot => disc(spot.a, spot.b.rgb, spot.coord, spot.px),
)
const thrown = shapes(
  { count: 1, instances: GRAINS, cover: 0.03, draw: 'points' },
  (vertex, instance) => {
    const at = grains.at(vec2(instance, 0))
    const col = floor(at.x / CELL)
    const dot = dotAt(col, rowAt(at.y), rnd(instance, 43) < 0.6 ? SMALL : LARGE, dimAt(col, 0.68), ink(), 0)
    return { at: dot.at, size: dot.size, a: dot.a, b: dot.b, hide: grains.at(vec2(instance, 1)).r <= 0 || dot.hide }
  },
  spot => disc(spot.a, spot.b.rgb, spot.coord, spot.px),
)

// A string of lights under the app's bar: a wire of fine dots in even swags, and a lamp under every fourth.
const topRow = (): number => floor((size.y - BAR - 9 - 14 * (sky.at(vec2(7, 0)).w - 1) - grid().offset) / CELL)
const WIRE = 440
const LAMPS = 110
const garland = shapes(
  { count: 1, instances: WIRE + LAMPS, cover: 0.05, draw: 'points' },
  (vertex, instance) => {
    const g = grid()
    const isLamp = instance >= WIRE
    const col = isLamp ? (instance - WIRE) * 4 + 2 : instance
    const swags = max(floor(g.cols / 24 + 0.5), 1)
    const along = fract((col / g.cols) * swags) * 2 - 1
    const row = topRow() - floor(3.6 * (1 - along * along) + 0.5) - (isLamp ? 1 : 0)
    const solid = isLamp ? glimmer(instance) * dimAt(col, 0.6) : 0.5 * dimAt(col, 0.6)
    const color = vec3(isLamp ? lamp(fract((instance - WIRE) * 0.381)) : ink())
    const dot = dotAt(col, row, isLamp ? 2.1 : 0.9, solid * chosen().z, color, isLamp ? 5.5 : 0)
    return { at: dot.at, size: dot.size, a: dot.a, b: dot.b, hide: dot.hide || col > g.cols }
  },
  spot => disc(spot.a, spot.b.rgb, spot.coord, spot.px),
)

// A falling star: a bright head and a tail of dots that thins out behind it.
const TAIL = 26
const star = shapes(
  { count: 1, instances: TAIL, cover: 0.01, draw: 'points' },
  (vertex, instance) => {
    const event = eventsNow()
    const side = event.from < 0.5 ? 1 : -1
    const run = event.star * 760 - instance * CELL * 0.95
    const x = size.x * (0.5 - side * (0.2 + 0.25 * fract(event.from * 7))) + side * run * 0.89
    const y = min(size.y * 0.97, size.y - BAR - 9) - run * 0.45
    const glow = (1 - instance / TAIL) * smoothstep(STAR_FOR, STAR_FOR - 0.6, event.star)
    const dot = dotAt(floor(x / CELL), rowAt(y), instance < 5 ? LARGE : SMALL, 0.9 * glow, ink(), 0)
    return { at: dot.at, size: dot.size, a: dot.a, b: dot.b, hide: event.star > STAR_FOR || run < 0 || dot.hide }
  },
  spot => disc(spot.a, spot.b.rgb, spot.coord, spot.px),
)

// Fireworks: two rounds of five shells and the ten of the midnight show, all kept under the bar. Each shell climbs for a second as a short trail, opens into a ball of dots, sinks a little and goes out.
const rounds = shapes(
  { count: 1, instances: (2 * SHELLS + SHOW_SHELLS) * SPARKS, cover: 0.1, draw: 'points' },
  (vertex, instance) => {
    const f = sky.at(vec2(8, 0))
    const shell = floor(instance / SPARKS)
    const id = instance - shell * SPARKS
    const isSecond = shell >= SHELLS
    const n = mod(shell, SHELLS)
    const show = sky.at(vec2(11, 0))
    const isShow = shell >= 2 * SHELLS
    const turn = shell - 2 * SHELLS
    const began = show.x - turn * (SHOW_EVERY / SHOW_SHELLS)
    const lap = max(floor(began / SHOW_EVERY), 0)
    const isOver = isShow && (show.x > SHOW_FOR || lap * SHOW_EVERY + turn * (SHOW_EVERY / SHOW_SHELLS) > SHOW_FOR - 4)
    const base = isShow ? show.y + lap * 5 : isSecond ? f.w : f.z
    const seed = isShow ? show.y + lap * 211 + turn * 17 : base + n * 17
    const t = isShow ? began - lap * SHOW_EVERY - 0.3 * rnd(seed, 81) : (isSecond ? f.y : f.x) - n * 0.85 - 0.45 * rnd(seed, 81)
    // They take turns, left and right of the middle.
    const side = mod(n + floor(rnd(base, 80) * 2), 2) < 0.5 ? -1 : 1
    const x = size.x * (0.5 + side * ((isShow ? 0.05 : 0.12) + (isShow ? 0.36 : 0.28) * rnd(seed, 82)))
    const spread = min((isShow ? 0.21 : 0.17) * min(size.x, size.y), isShow ? 185 : 150) * (0.8 + 0.4 * rnd(seed, 85))
    const top = min(size.y * ((isShow ? 0.5 : 0.6) + (isShow ? 0.34 : 0.24) * rnd(seed, 83)), size.y - BAR - spread)
    const isUp = t < 1
    const climb = clamp(t - id * 0.04, 0, 1)
    // Every second ray is a short one. The dots of a ray follow one another out.
    const ray = floor(id / 6)
    const nth = id - ray * 6
    const open = max(t - 1, 0)
    const out = 1 - exp(-2.4 * max(open - nth * 0.075, 0))
    const angle = (ray + 0.3 * rnd(seed, ray + 90)) * 0.5236 + 6.28 * rnd(seed, 84)
    const reach = spread * (mod(ray, 2) < 0.5 ? 1 : 0.6) * out
    const atX = isUp ? x : x + reach * cos(angle)
    const atY = isUp ? top * (1 - (1 - climb) * (1 - climb)) : top + reach * sin(angle) - 18 * open * open
    const rising = id < 6 ? 0.75 * (1 - id / 6) * smoothstep(0, 0.2, t) : 0
    const solid = isUp ? rising : (1 - 0.13 * nth) * smoothstep(0, 0.25, open) * smoothstep(1.9, 0.7, open)
    const col = floor(atX / CELL)
    const color = vec3(isUp ? ink() : lamp(fract(rnd(seed, 86) + (mod(ray, 2) < 0.5 ? 0 : 0.4))))
    const dot = dotAt(col, rowAt(atY), nth < 1.5 ? LARGE + 0.2 : 1.3, solid * dimAt(col, isShow ? 0.12 : 0.3), color, 0)
    return { at: dot.at, size: dot.size, a: dot.a, b: dot.b, hide: dot.hide || isOver || t < 0 || open > 1.9 || still > 0.5 }
  },
  spot => disc(spot.a, spot.b.rgb, spot.coord, spot.px),
)

export default shader({ fps: 30, passes: [sky, air, drift, flakes, grains, veil, show, pine, flying, thrown, garland, star, rounds] })
