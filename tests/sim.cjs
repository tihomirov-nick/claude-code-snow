// Plays hooks/snow.ts on the CPU, so the snow can be measured and looked at without the app or a GPU.
// It needs TypeScript: `npm install --no-save typescript@5`, or TYPESCRIPT=<path to the package>.
const fs = require('fs')
const zlib = require('zlib')
const ts = require(process.env.TYPESCRIPT || 'typescript')

class V extends Array {}
const mk = (...a) => {
  const v = new V(a.length)
  for (let i = 0; i < a.length; i++) v[i] = a[i]
  return v
}
for (const set of ['xyzw', 'rgba']) {
  for (let i = 0; i < 4; i++) Object.defineProperty(V.prototype, set[i], { get() { return this[i] } })
  for (const w of [set.slice(0, 2), set.slice(2), set.slice(0, 3)]) {
    const at = [...w].map(c => set.indexOf(c))
    Object.defineProperty(V.prototype, w, { get() { return mk(...at.map(i => this[i])) } })
  }
}
class Int { constructor(v) { this.v = v | 0 } }
const num = x => (x instanceof Int ? x.v : x)
const lift = g => (a, b, c) => {
  if (!(a instanceof V) && !(b instanceof V) && !(c instanceof V)) return g(a, b, c)
  const n = (a instanceof V ? a : b instanceof V ? b : c).length
  const r = new V(n)
  for (let i = 0; i < n; i++) r[i] = g(a instanceof V ? a[i] : a, b instanceof V ? b[i] : b, c instanceof V ? c[i] : c)
  return r
}
const floats = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => (b === 0 ? 0 : a / b) }
const ints = {
  '+': (a, b) => a + b, '-': (a, b) => a - b, '*': Math.imul, '/': () => { throw Error('no int division') }, '^': (a, b) => a ^ b, '&': (a, b) => a & b, '|': (a, b) => a | b,
  '>>>': (a, b) => a >>> b, '>>': (a, b) => a >> b, '<<': (a, b) => a << b,
}
const op = {}
for (const k in ints) {
  const lanes = floats[k] && lift(floats[k])
  op[k] = (a, b) => {
    if (typeof a === 'number' && typeof b === 'number') return floats[k](a, b)
    return a instanceof Int || b instanceof Int ? new Int(ints[k](num(a), num(b))) : lanes(a, b)
  }
}
const NAMES = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '^': 'xor', '&': 'and', '|': 'or', '>>>': 'ushr', '>>': 'shr', '<<': 'shl' }

// Loads a shader file. options: width, height, composer (left, bottom, right, top, 0 to 1), light, px (points a pixel).
exports.load = (file, options = {}) => {
  const G = {
    time: 0, dt: 1 / 30, first: true, fresh: true, frame: 0, turn: 0, still: 0, pointers: [], PI: Math.PI,
    size: mk(options.width || 1000, options.height || 700), composer: mk(...(options.composer || [0.14, 0.04, 0.86, 0.16])),
    px: options.px || 0.5, res: mk(1, 1),
  }
  Object.defineProperty(G, 'pointerCount', { get: () => G.pointers.length })
  const vec = n => (...parts) => {
    const a = []
    for (const x of parts) x instanceof V ? a.push(...x) : a.push(num(x))
    if (a.length === 1) while (a.length < n) a.push(a[0])
    if (a.length !== n) throw Error(`vec${n} got ${a.length}`)
    return mk(...a)
  }
  Object.assign(G, { vec2: vec(2), vec3: vec(3), vec4: vec(4) })
  for (const k of ['abs', 'sign', 'floor', 'trunc', 'sqrt', 'sin', 'cos', 'exp', 'log', 'tanh']) {
    G[k] = lift(x => { const r = Math[k](x); return Number.isFinite(r) ? r : 0 })
  }
  G.fract = lift(x => x - Math.floor(x))
  G.min = lift((a, b) => (a < b ? a : b))
  G.max = lift((a, b) => (a > b ? a : b))
  G.mod = lift((a, b) => a - b * Math.floor(a / b))
  G.pow = lift((a, b) => Math.pow(a, b))
  G.step = lift((e, x) => (x < e ? 0 : 1))
  G.atan = lift((a, b) => Math.atan2(a, b))
  G.mix = lift((a, b, t) => a + (b - a) * t)
  G.clamp = lift((x, a, b) => Math.min(Math.max(x, a), b))
  G.smoothstep = lift((a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t) })
  G.length = v => (v instanceof V ? Math.hypot(...v) : Math.abs(v))
  G.dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)
  G.int = x => new Int(x instanceof Int ? x.v : Math.trunc(x))
  G.unsigned = i => num(i) >>> 0
  G.signed = i => num(i)
  // The app eases each value to what the mod set, by about a third of a second.
  const goals = {}
  const values = {}
  G.values = ranges => { for (const k in ranges) goals[k] = values[k] = ranges[k][0]; return values }
  G.table = rows => ({ length: rows.length, at: i => { const x = rows[Math.min(Math.max(Math.floor(i), 0), rows.length - 1)]; return Array.isArray(x) ? mk(...x) : x } })
  G.scene = { sample: () => (options.light ? mk(0.02, 0.02, 0.02, 0.02) : mk(0, 0, 0, 0.02)) }

  class Buf {
    constructor(o, color) { this.o = o; this.color = color; this.w = 0 }
    fit() {
      const [w, h] = this.o.size || [0, 1].map(i => Math.max(1, Math.round(G.size[i] * (this.o.scale || 1))))
      if (w === this.w && h === this.h) return
      this.w = w; this.h = h; this.d = new Float32Array(w * h * 4)
    }
    get size() { return mk(this.w, this.h) }
    texel(x, y) {
      const i = (Math.min(Math.max(Math.floor(y), 0), this.h - 1) * this.w + Math.min(Math.max(Math.floor(x), 0), this.w - 1)) * 4
      return mk(this.d[i], this.d[i + 1], this.d[i + 2], this.d[i + 3])
    }
    at(cell) { this.w || this.fit(); return this.texel(cell[0], cell[1]) }
    sample(uv) {
      this.w || this.fit()
      if (this.o.filter === 'nearest') return this.texel(uv[0] * this.w, uv[1] * this.h)
      const x = uv[0] * this.w - 0.5, y = uv[1] * this.h - 0.5, ix = Math.floor(x), iy = Math.floor(y)
      return G.mix(G.mix(this.texel(ix, iy), this.texel(ix + 1, iy), x - ix), G.mix(this.texel(ix, iy + 1), this.texel(ix + 1, iy + 1), x - ix), y - iy)
    }
    run() {
      this.fit()
      const { w, h } = this, next = new Float32Array(this.d.length)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const uv = mk((x + 0.5) / w, (y + 0.5) / h)
        next.set(this.color({ cell: mk(x, y), pixel: mk(x + 0.5, y + 0.5), uv, point: mk(uv[0] * G.size[0], uv[1] * G.size[1]), px: G.size[0] / w }), (y * w + x) * 4)
      }
      this.d = next
    }
  }
  G.buffer = (o, color) => new Buf(o, color)
  G.picture = picture => ({ picture })
  G.shapes = (o, place, paint) => ({ o, place, paint })
  let passes
  G.shader = o => { passes = o.passes; return o }

  // Vectors take + - * / in the shader language, so each operator becomes a call.
  const swap = context => root => {
    const F = context.factory
    const visit = node => {
      const n = ts.visitEachChild(node, visit, context)
      const name = ts.isBinaryExpression(n) && NAMES[ts.tokenToString(n.operatorToken.kind)]
      if (name) return F.createCallExpression(F.createIdentifier('$' + name), undefined, [n.left, n.right])
      if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken && !ts.isNumericLiteral(n.operand)) {
        return F.createCallExpression(F.createIdentifier('$sub'), undefined, [F.createNumericLiteral(0), n.operand])
      }
      return n
    }
    return ts.visitNode(root, visit)
  }
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, transformers: { before: [swap] },
  }).outputText
  const calls = Object.fromEntries(Object.entries(NAMES).map(([k, name]) => ['$' + name, op[k]]))
  new Function('require', 'exports', ...Object.keys(calls), js)(() => G, {}, ...Object.values(calls))

  const buffers = passes.filter(p => p instanceof Buf)
  const layers = passes.filter(p => p.place)
  const set = next => Object.assign(goals, next)
  // One frame. move(time) may answer where the pointer is.
  const step = move => {
    for (const k in goals) values[k] += (goals[k] - values[k]) * (1 - Math.exp(-G.dt / 0.3))
    const last = G.pointers[0]?.at
    G.pointers = []
    const at = move && move(G.time)
    if (at) G.pointers.push({ at: mk(...at), was: last || mk(...at), age: last ? 1 : 0, down: 0, over: 0, gone: 0 })
    for (const b of buffers) b.run()
    G.first = G.fresh = false
    G.frame++
    G.time += G.dt
  }
  const go = (seconds, move) => { for (let i = Math.round(seconds * 30); i > 0; i--) step(move) }

  // What a layer draws now: x, y, size in points, a, b, and whether it is a strip of the older kind.
  const dots = layer => {
    const all = []
    for (let i = 0; i < layer.o.instances; i++) {
      const d = layer.place(0, i)
      if (d.hide) continue
      const c = layer.o.draw === 'points' ? d.at : layer.place(3, i).at
      const x = ((d.at[0] + c[0]) / 4 + 0.5) * G.size[0], y = ((d.at[1] + c[1]) / 4 + 0.5) * G.size[1]
      all.push({ id: i, x, y, wide: layer.o.draw === 'points' ? Math.min(Math.max(d.size, 1), 64) * G.px : Math.abs(c[0] - d.at[0]) / 2 * G.size[0], a: d.a, b: d.b, isStrip: layer.o.draw !== 'points' })
    }
    return all
  }
  // Square points the app counts for a layer. Past `cover` windows of 1512x945 it hides the whole layer.
  const covers = (layer, px = G.px, all = dots(layer)) => all.reduce((sum, d) => {
    if (!d.isStrip) return sum + (d.wide + 2 * px) ** 2
    const box = d.wide + 3 * px
    return sum + 2 * Math.min(box * box, d.wide * d.wide / 2 + 8 * box * px)
  }, 0)

  // How bright each cell of the grid is, floor and air together: 1 is a whole large dot. What the app would hide is left out.
  const cells = () => {
    const CELL = 8.5, W = Math.ceil(G.size[0] / CELL), H = Math.ceil(G.size[1] / CELL), light = new Float32Array(W * H)
    const picture = passes.find(p => p.picture).picture
    const top = G.composer[2] - G.composer[0] > 0.02 ? G.composer[3] * G.size[1] : 0, offset = (top + 0.35 * CELL) % CELL
    const ask = (x, y) => picture({ uv: mk(x / G.size[0], y / G.size[1]), point: mk(x, y), cell: mk(0, 0), pixel: mk(0, 0), px: 0.5 })[3]
    const small = 0.43
    for (let i = 0; i < light.length; i++) {
      const x = ((i % W) + 0.5) * CELL, y = Math.floor(i / W) * CELL + offset, a = ask(x, y)
      // Whether the dot is a large one shows between the two radii.
      if (a > 0) light[i] = a * (small + (1 - small) * Math.min(ask(x + 1.33, y) / a, 1))
    }
    for (const layer of layers) {
      const all = dots(layer)
      if (covers(layer, G.px, all) > layer.o.cover * 1.0625 * 1512 * 945) continue
      for (const d of all) {
        const col = Math.floor(d.x / CELL), row = Math.round((d.y - offset) / CELL), i = row * W + col
        if (col >= 0 && col < W && row >= 0 && row < H) light[i] += d.a[1] * (d.a[0] / 1.6) ** 2 * (1 - Math.min(light[i], 1))
      }
    }
    return { W, H, light, sum: light.reduce((a, b) => a + b, 0) }
  }

  // Paints a frame, RGB, `scale` pixels a point.
  const paint = (scale = 1) => {
    const W = Math.round(G.size[0] * scale), H = Math.round(G.size[1] * scale), d = new Float32Array(W * H * 3)
    const ground = options.light ? [250, 249, 245] : [38, 38, 36], box = options.light ? [255, 255, 255] : [48, 48, 46], c = G.composer
    for (let i = 0; i < d.length; i++) d[i] = ground[i % 3]
    const over = (x, y, v) => { const i = (y * W + x) * 3; for (let j = 0; j < 3; j++) d[i + j] = d[i + j] * (1 - v[3]) + v[j] * 255 }
    const kept = G.px
    G.px = 1 / scale
    const picture = passes.find(p => p.picture).picture
    // Without a storm the picture is the floor alone, so what is above it is skipped.
    const isStorm = buffers.some(b => b.o.scale === 1 / 8.5 && b.d?.some((x, i) => i % 4 === 0 && x > 0))
    const deep = options.whole || isStorm ? null : buffers.find(b => b.w === 512 && b.h === 1)
    const top = deep ? Math.max(...Array.from({ length: 512 }, (_, i) => deep.d[i * 4])) + 12 : G.size[1]
    for (let y = Math.max(0, Math.floor(H - top * scale)); y < H; y++) for (let x = 0; x < W; x++) {
      const uv = mk((x + 0.5) / W, 1 - (y + 0.5) / H)
      const v = picture({ uv, point: mk(uv[0] * G.size[0], uv[1] * G.size[1]), cell: mk(x, H - 1 - y), pixel: mk(x + 0.5, H - y - 0.5), px: 1 / scale })
      if (v[3] > 0) over(x, y, v)
    }
    for (const layer of layers) {
      const limit = (layer.o.cover * 1.0625 * 1512 * 945)
      if (covers(layer) > limit) continue
      for (const q of dots(layer)) {
        const x0 = (q.x - q.wide / 2) * scale, y0 = H - (q.y + q.wide / 2) * scale, n = q.wide * scale
        for (let y = Math.max(0, Math.ceil(y0 - 0.5)); y + 0.5 < Math.min(H, y0 + n); y++) for (let x = Math.max(0, Math.ceil(x0 - 0.5)); x + 0.5 < Math.min(W, x0 + n); x++) {
          const u = (x + 0.5 - x0) / n, w = (y + 0.5 - y0) / n
          const a = q.isStrip ? mk((u - 0.5) * q.wide, (0.5 - w) * q.wide, q.a[2], q.a[3]) : q.a
          const v = layer.paint({ a, b: q.b, coord: mk(u, w), px: 1 / scale })
          if (v[3] > 0) over(x, y, v)
        }
      }
    }
    G.px = kept
    if (c[2] - c[0] > 0.02) for (let y = Math.floor((1 - c[3]) * H); y < (1 - c[1]) * H; y++) for (let x = Math.floor(c[0] * W); x < c[2] * W; x++) for (let j = 0; j < 3; j++) d[(y * W + x) * 3 + j] = box[j]
    return { width: W, height: H, data: Buffer.from(Uint8ClampedArray.from(d).buffer) }
  }

  return { G, passes, set, go, step, buffers, layers, dots, covers, cells, paint, values }
}

exports.png = ({ width, height, data }) => {
  const chunk = (type, body) => {
    const n = Buffer.alloc(8), x = Buffer.concat([Buffer.from(type), body])
    n.writeUInt32BE(body.length, 0); n.writeUInt32BE(zlib.crc32(x) >>> 0, 4)
    return Buffer.concat([n.subarray(0, 4), x, n.subarray(4)])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) data.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
