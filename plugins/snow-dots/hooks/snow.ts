// Dotted snow on a clear ground. Everything lands on one grid of 8.5 points and moves twelve times a second.
// Passes: "sky" keeps the clocks, "air" the wind the pointer stirs, "drift" the snow on the floor, "flakes" and "grains"
// what is in the air. "veil" is the storm's cover, one texel a cell. "show" draws it and the floor, then
// "flying" and "thrown" what is in the air.
import {
  abs, atan, buffer, clamp, composer, cos, dt, exp, first, floor, fract, int, length, max, min, mix, mod, picture, pointers,
  scene, shader, shapes, sin, size, smoothstep, sqrt, step, table, time, unsigned, values, vec2, vec3, vec4,
} from 'claude-code/shader'
import type { Buffer } from 'claude-code/shader'

const CELL = 8.5
const FLAKES = 1200
const GRAINS = 420
const COLUMNS = 512
const STORM_AFTER = 300
const STORM_EVERY = 60
const STORM_END = 537
const DRIFT_AFTER = 600
const NONE = 9000
const FALL_FOR = 26
const WHIRL_FOR = 14
const BLAST_FOR = 5
const STAR_FOR = 1.7
const RUSH_FOR = 14

// quiet: 1 while no turn runs. The rest each call one event when they flip: rush grows the drifts in seconds, gust is a
// storm, heavy a thick snowfall, whirl a whirlwind that crosses the window, blast a squall, star a falling star.
const mood = values({ quiet: [0, 1], rush: [0, 1], gust: [0, 1], heavy: [0, 1], whirl: [0, 1], blast: [0, 1], star: [0, 1] })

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

// 0: still seconds, storm frame, how far it has faded, 1 if it was called. 1: quiet seconds, amount of snow, the last
// `gust`, seconds since the last storm began. 2 is what the pictures read, renewed once a beat: storm frame, fade,
// blown, fallen. For heavy, whirl, blast and star in turn: 3 is seconds since each was called, 4 the flips last seen,
// 5 a number from chance drawn at the call. 6: seconds since the drifts were rushed, and the last `rush`.
const sky: Buffer = buffer({ size: [7, 1], float: 32, filter: 'nearest' }, p => {
  const a = sky.at(vec2(0, 0))
  const b = sky.at(vec2(1, 0))
  const c = sky.at(vec2(2, 0))
  // A cleared buffer reads as zeros: start over then too.
  if (first || (a.y === 0 && b.w === 0 && c.x === 0)) {
    if (p.cell.x < 0.5) return vec4(0, NONE, 0, 0)
    if (p.cell.x < 1.5) return vec4(0, 0, mood.gust, 999)
    if (p.cell.x < 2.5) return vec4(NONE, 0, 0, 0)
    if (p.cell.x > 5.5) return vec4(999, mood.rush, 0, 0)
    return p.cell.x < 3.5 ? vec4(999) : p.cell.x < 4.5 ? vec4(mood.heavy, mood.whirl, mood.blast, mood.star) : vec4(0.5)
  }
  if (p.cell.x > 5.5) {
    const last = sky.at(p.cell)
    return abs(mood.rush - last.y) > 0.5 ? vec4(0, mood.rush, 0, 0) : vec4(min(last.x + dt, 999), last.y, 0, 0)
  }
  if (p.cell.x > 2.5) {
    const since = sky.at(vec2(3, 0))
    const seen = sky.at(vec2(4, 0))
    const flips = vec4(mood.heavy, mood.whirl, mood.blast, mood.star)
    // 1 in each lane whose value has flipped.
    const called = vec4(step(0.5, abs(flips - seen)))
    if (p.cell.x < 3.5) return vec4(min(mix(since + dt, vec4(0), called), 999))
    if (p.cell.x < 4.5) return vec4(mix(seen, flips, called))
    const roll = floor(time * 30)
    return vec4(mix(sky.at(p.cell), vec4(rnd(roll, 1), rnd(roll, 2), rnd(roll, 3), rnd(roll, 4)), called))
  }
  let moved = false
  for (const one of pointers) if (one.gone <= 0 && length(one.at - one.was) > 0.5) moved = true
  const isStill = !moved && mood.quiet > 0.5
  const still = isStill ? a.x + dt : 0
  const isCalled = abs(mood.gust - b.z) > 0.5
  const due = still > STORM_AFTER && b.w > STORM_EVERY && a.y >= STORM_END
  const isOn = a.y < STORM_END && a.z < 1

  if (p.cell.x < 0.5) {
    if (isCalled) return vec4(still, 0, 0, 1)
    if (due) return vec4(still, 0, 0, 0)
    if (!isOn) return vec4(still, NONE, 0, 0)
    // Any stir lets a storm of its own die down over four seconds. A called one runs to its end.
    const fade = a.w > 0.5 || still > STORM_AFTER ? a.z : min(a.z + dt / 4, 1)
    return vec4(still, a.y + dt * 30, fade, a.w)
  }
  if (p.cell.x < 1.5) {
    return vec4(mood.quiet > 0.5 ? b.x + dt : 0, min(b.y + dt / 1.5, 1), isCalled ? mood.gust : b.z, isCalled || due ? 0 : b.w + dt)
  }
  if (!isBeat()) return c
  const s = stormOf(a.y, a.z)
  const f = time * 30
  // Light gusts come every ten seconds or so while it is calm.
  const n = floor(f / 300)
  const breath = max(sin(((mod(f, 300) - 90 * rnd(n, 96)) / 95) * 3.14159), 0) * step01(90 * rnd(n, 96), mod(f, 300), 90 * rnd(n, 96) + 95)
  const wind = isOn ? 1.05 * sqrt(s.strength) * s.strength + 0.2 * s.white : 0.16 * breath * breath * (0.85 + 0.3 * rnd(n, 97))
  return vec4(isOn ? a.y : NONE, a.z, c.z + (wind - 0.01) * STEP, c.w + (0.11 + 0.2 * s.strength) * STEP)
})
function step01(low: number, x: number, high: number): number {
  return x >= low && x <= high ? 1 : 0
}
// How a storm goes, by its frame: it builds, whites out, holds, and thins from about the twelfth second.
function stormOf(frame: number, fade: number) {
  const on = frame < STORM_END ? 1 - fade : 0
  const build = 0.4 * smoothstep(0, 60, frame) + 0.6 * smoothstep(24, 160, frame)
  return {
    strength: on * 0.88 * build * smoothstep(537, 372, frame),
    white: on * smoothstep(140, 190, frame) * smoothstep(300, 250, frame),
    tails: on * smoothstep(0, 74, frame) * smoothstep(220, 120, frame),
    grown: on > 0 ? smoothstep(24, 132, frame) : 0,
    thinned: max(fade, clamp((frame - 372) / 145, 0, 1)),
  }
}
const now = () => {
  const c = sky.at(vec2(2, 0))
  return { frame: c.x, fade: c.y, blown: c.z, fallen: c.w }
}

// The called events: how strong each is now, 0 to 1, and which way it goes.
const eventsNow = () => {
  const t = sky.at(vec2(3, 0))
  const luck = sky.at(vec2(5, 0))
  const side = luck.y < 0.5 ? -1 : 1
  const across = clamp(t.y / WHIRL_FOR, 0, 1)
  return {
    heavy: smoothstep(0, 4, t.x) * smoothstep(FALL_FOR, FALL_FOR - 7, t.x),
    whirl: smoothstep(0, 1.5, t.y) * smoothstep(WHIRL_FOR, WHIRL_FOR - 1.5, t.y),
    eye: vec2(size.x * (0.5 + side * (across * 1.3 - 0.65)), size.y * (0.52 + 0.14 * sin(t.y * 0.9 + luck.y * 6))),
    spin: side,
    blast: smoothstep(0, 0.9, t.z) * smoothstep(BLAST_FOR, 1.8, t.z) * (luck.z < 0.5 ? -1 : 1),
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
  const s = now()
  const force = stormOf(s.frame, s.fade).strength
  // A rush ends by itself, so what is dug after it stays dug.
  const isRushed = sky.at(vec2(6, 0)).x < RUSH_FOR
  const isGrowing = c.x > DRIFT_AFTER || isRushed
  let deep = old.r
  if (mood.quiet < 0.5) deep = deep * exp(-dt / 4)
  else if (isGrowing) {
    const rate = isRushed ? 1 / 4 : 1 / 1080 + 0.05 * force
    deep = deep + max(fullAt(x) - deep, 0) * (1 - exp(-dt * rate))
  }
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
const flakes: Buffer = buffer({ size: [FLAKES, 1], float: 32, filter: 'nearest' }, p => {
  const id = p.cell.x
  if (first) return vec4(0, 0, 0, 1)
  const old = flakes.at(p.cell)
  if (!isBeat()) return old
  const g = grid()
  const at = placeOf(id, old)
  const s = now()
  const isStorm = s.frame < STORM_END
  const storm = stormOf(s.frame, s.fade)
  const own = 0.6 + 0.5 * (0.55 + 0.9 * rnd(id, 3))
  const breath = max(sin(time * 0.31 + sin(time * 0.13) * 2), 0)
  const wind = isStorm ? 1.05 * sqrt(storm.strength) * storm.strength + 0.2 * storm.white : 0.14 * breath * breath * breath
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
  const held = max(pull.z * (1 - storm.strength), caught)
  const stir = vec2((airAt(spot) * 2.4 + pull.xy * (1 - 0.7 * storm.strength) + whirl * caught) / CELL / 12)
  const sway = 1.1 * (sin(0.02 * own * time * 30 + id) - sin(0.02 * own * (time * 30 - STEP) + id))
  const x = old.x - (wind - 0.01) * own * STEP * (1 - held) + event.blast * (0.6 + 0.5 * own) * STEP * (1 - held) + stir.x + sway * (1 - held)
  const fall = stir.y - (0.11 + 0.2 * storm.strength) * own * STEP * (1 - 0.9 * held)
  if (old.z > 0.5 && held < 0.1) {
    // Lying on the box: it holds still, then slips out of sight behind it.
    return vec4(old.x, old.z > 1.5 ? old.y : old.y - 1.5, old.z - 1, 1)
  }
  const isOver = g.known && at.x > g.left && at.x < g.right
  if (storm.strength < 0.4 && abs(event.blast) < 0.2 && isOver && at.y > g.top + 0.4 && at.y + fall <= g.top + 0.4) {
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

// The storm's cover in each cell: 0, 0.5 for a small dot, 1 for a large one.
const veil = buffer({ scale: 1 / CELL, filter: 'nearest' }, p => {
  const s = now()
  const storm = stormOf(s.frame, s.fade)
  if (storm.grown <= 0 || storm.thinned >= 1) return vec4(0, 0, 0, 1)
  const g = grid()
  const col = p.cell.x
  const row = p.cell.y
  const x = col + s.blown
  const y = row + s.fallen * 0.5
  const thin = storm.thinned
  // Broad banks roll by, and thin streaks run through them faster.
  const bank = cloud(x / 34, y / 13 + 2 * sin(x / 60), 3) * 0.7 + cloud(x / 12, y / 5, 7) * 0.3
  const roll = sin(x / 23 + y / 9 + bank * 3)
  const streak = cloud((x + s.blown * 0.5) / 46, y / 5.2 + 0.6 * sin(x / 31), 11) * 0.62 + cloud((x + s.blown * 0.5) / 13, y / 1.4, 13) * 0.38
  const shape = (0.85 * (smoothstep(0.28, 0.72, bank) * 2 - 1) * 0.42 + 0.17 * roll + 0.05 + 0.26 * storm.white) * storm.grown * (1 - thin)
  const cover = 0.05 - 0.1 * (1 - storm.white) - 1.4 * (1 - storm.grown) - 0.75 * thin * sqrt(thin)
  const speck = rnd(floor(x), row)
  const v = cover + shape + 0.68 * smoothstep(0.34, 0.72, streak) + (speck - 0.5) * 0.39
  // The message box breaks the wind for a short way behind it.
  const lee = g.known && row < g.top + 2 ? smoothstep(-14, 0, col - g.left) * smoothstep(g.right + 1, g.right - 1, col) : 0
  // The pointer sweeps a clear path through the storm, which closes again in a second or two.
  const swept = smoothstep(12, 90, length(airAt(vec2((col + 0.5) * CELL, row * CELL + g.offset))))
  const lit = v - 0.5 * lee - 1.2 * swept
  return vec4(lit < 0.25 ? 0 : lit > 0.62 ? 1 : 0.5, 0, 0, 1)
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
  const cell = vec2(col, max(row, 0))
  // On the floor: a bright crust, thicker where the slope faces the wind, and fine dots under it.
  const x = (col + 0.5) * CELL
  const deep = depthAt(x) / CELL
  const under = deep - (row + g.offset / CELL)
  let dot = veil.at(cell).r
  if (under > 0 && deep > 0.3) {
    const slope = (depthAt(x + 4 * CELL) - depthAt(x - 4 * CELL)) / (8 * CELL)
    const crust = 1.3 + (2.5 + 0.35 * deep * smoothstep(-0.1, 0.45, slope)) * (0.15 + 0.85 * cloud(col / 5, row / 3, 17))
    dot = under < crust ? 1 : 0.5
  }
  if (dot < 0.25) return vec4(0)
  const r = dot > 0.75 ? LARGE : SMALL
  const a = smoothstep(r + 0.5 * p.px, r - 0.5 * p.px, off) * (under > 0 ? 1 : 1 - 0.8 * wordsAt(x))
  return vec4(ink() * a, a)
})

// What flies is drawn over that, a small square a dot, each put in the middle of its cell.
const CORNERS = table([[-1, -1], [1, -1], [-1, 1], [1, 1]])
const dotAt = (vertex: number, col: number, row: number, r: number) => {
  const corner = CORNERS.at(vertex)
  const middle = vec2((col + 0.5) * CELL, row * CELL + grid().offset)
  const isBuried = middle.y < depthAt(middle.x)
  return { at: vec2(((middle + corner * (r + 1)) / size) * 2 - 1), a: vec4(corner * (r + 1), r, 1 - 0.68 * wordsAt(middle.x)), hide: isBuried }
}
const disc = (at: vec4, px: number): vec4 => {
  const a = smoothstep(at.z + 0.5 * px, at.z - 0.5 * px, length(at.xy)) * at.w
  return vec4(ink() * a, a)
}
// Each flake can drag a tail of three cells while the storm builds.
const flying = shapes(
  { count: 4, instances: FLAKES * 4, cover: 0.1, draw: 'strip' },
  (vertex, instance) => {
    const id = floor(instance / 4)
    const tail = instance - id * 4
    const g = grid()
    const s = now()
    const storm = stormOf(s.frame, s.fade)
    const strayed = flakes.at(vec2(id, 0))
    const flake = placeOf(id, strayed)
    const area = ((g.cols + 24) * (g.rows + 6)) / 11856
    const many = (330 + 230 * sqrt(storm.strength) * (1 - 0.4 * storm.strength)) * (1 - storm.white) * 1.29 * area * sky.at(vec2(1, 0)).y
    const event = eventsNow()
    const isShown = id < min(many * (1 + 1.4 * event.heavy + 0.5 * abs(event.blast)), FLAKES) && tail < 0.5 + 3.4 * storm.tails * (0.5 + 0.5 * rnd(id, 541))
    const isBehind = strayed.z < 0.5 && g.known && flake.y < g.top && flake.x > g.left && flake.x < g.right
    const lean = atan(0.11 + 0.2 * storm.strength, max(1.05 * storm.strength, 0.05))
    const isLarge = rnd(id, 5) < 0.3 + 0.35 * event.heavy && tail < 0.5
    const dot = dotAt(vertex, floor(flake.x + 0.5 + tail * cos(lean)), floor(flake.y + 0.5 + tail * sin(lean)), isLarge ? LARGE : SMALL)
    return { at: dot.at, a: dot.a, hide: !isShown || isBehind || dot.hide }
  },
  spot => disc(spot.a, spot.px),
)
const thrown = shapes(
  { count: 4, instances: GRAINS, cover: 0.02, draw: 'strip' },
  (vertex, instance) => {
    const at = grains.at(vec2(instance, 0))
    const dot = dotAt(vertex, floor(at.x / CELL), floor((at.y - grid().offset) / CELL + 0.5), rnd(instance, 43) < 0.6 ? SMALL : LARGE)
    return { at: dot.at, a: dot.a, hide: grains.at(vec2(instance, 1)).r <= 0 || dot.hide }
  },
  spot => disc(spot.a, spot.px),
)

// A falling star: a bright head and a tail of dots that thins out behind it.
const TAIL = 26
const star = shapes(
  { count: 4, instances: TAIL, cover: 0.01, draw: 'strip' },
  (vertex, instance) => {
    const event = eventsNow()
    const side = event.from < 0.5 ? 1 : -1
    const run = event.star * 760 - instance * CELL * 0.95
    const x = size.x * (0.5 - side * (0.2 + 0.25 * fract(event.from * 7))) + side * run * 0.89
    const y = size.y * 0.97 - run * 0.45
    const dot = dotAt(vertex, floor(x / CELL), floor((y - grid().offset) / CELL + 0.5), instance < 5 ? LARGE : SMALL)
    const glow = (1 - instance / TAIL) * smoothstep(STAR_FOR, STAR_FOR - 0.6, event.star)
    return { at: dot.at, a: vec4(dot.a.xyz, max(dot.a.w, 0.9) * glow), hide: event.star > STAR_FOR || run < 0 || dot.hide }
  },
  spot => disc(spot.a, spot.px),
)

export default shader({ fps: 30, passes: [sky, air, drift, flakes, grains, veil, show, flying, thrown, star] })
