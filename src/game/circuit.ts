// BlogPO Racing. Pure TypeScript for the new simulation and road mesh.
// s is cumulative distance at the centre of the front bumper. x is right-positive.
// Ground plane XZ, Y up, forward at start = -Z. Positive curvature turns left.
export const LAP = 900
export const LAPS = 2
export const FINISH = LAP * LAPS
export const HALF_ROAD = 5.4
export const STATIONS = [125, 285, 455, 625, 790] as const
const TAU = 2 * Math.PI
const N = 1800
const DS = LAP / N
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const wrap = (s: number) => ((s % LAP) + LAP) % LAP
export const signedGap = (from: number, to: number) => wrap(to - from + LAP / 2) - LAP / 2
export const lapAt = (s: number) => clamp(1 + Math.floor(s / LAP), 1, LAPS)
export function crossings(before: number, after: number) {
  return [LAP, FINISH].filter(s => before < s && after >= s)
    .map(s => ({ s, fraction: (s - before) / (after - before), finish: s === FINISH }))
}

function heading(u: number) {
  return u - .4 * Math.sin(2*u) - .05 * Math.sin(4*u) + .22 * (1 - Math.cos(4*u))
}
// Opposite half turns have equal and opposite tangents. Midpoint integration
// gives a closed loop with an arc-length parameter, not a repeated open strip.
const X = new Float64Array(N+1)
const Z = new Float64Array(N+1)
for (let i=0; i<N; i++) {
  const a = heading(TAU * (i+.5) / N)
  X[i+1] = X[i] - DS * Math.sin(a)
  Z[i+1] = Z[i] - DS * Math.cos(a)
}
export const seamError = Math.hypot(X[N],Z[N])
export function road(s: number, lateral = 0) {
  const q = wrap(s) / DS, i = Math.floor(q), t = q-i
  const u = TAU * q / N, a = heading(u)
  const cos = Math.cos(a), sin = Math.sin(a)
  return {
    x: X[i] + (X[i+1]-X[i])*t + lateral*cos,
    z: Z[i] + (Z[i+1]-Z[i])*t - lateral*sin,
    tx: -sin, tz: -cos, rx: cos, rz: -sin,
    curvature: (1 - .8*Math.cos(2*u) - .2*Math.cos(4*u) + .88*Math.sin(4*u)) * TAU/LAP
  }
}

export type Drive = { x: number; vx: number }
export function steer(d: Drive, target: number, dt: number, halfWidth = .95): Drive {
  const bound = HALF_ROAD - halfWidth - .12
  const delta = clamp(target, -bound, bound) - d.x
  const acc = clamp(115*delta - 21*d.vx, -31, 31)
  const vx = clamp(d.vx + acc*dt, -6.8, 6.8)
  const x = clamp(d.x + vx*dt, -bound, bound)
  return { x, vx: Math.abs(x) >= bound && vx*x > 0 ? 0 : vx }
}

// Use cumulative distances (not modulo) for racers and unique gift appearances.
// s and x are linearly interpolated through one fixed step. Test both axes.
export type Movement = {
  id: string; s0: number; s1: number; x0: number; x1: number
  width: number; length: number
}
export type Box = { id: string; s: number; x: number; width: number; length: number }
function interval(a: number, b: number, lo: number, hi: number) {
  if (a === b) return a >= lo && a <= hi ? [0,1] : [1,0]
  const u = (lo-a)/(b-a), v = (hi-a)/(b-a)
  return [Math.min(u,v), Math.max(u,v)]
}
export function touch(m: Movement, b: Box): number | null {
  const r = (m.width + b.width) / 2
  const side = interval(m.x0,m.x1,b.x-r,b.x+r)
  const forward = interval(m.s0,m.s1,b.s-b.length/2,b.s+b.length/2+m.length)
  const enter = Math.max(0,side[0],forward[0])
  return enter <= Math.min(1,side[1],forward[1]) ? enter : null
}
export function claim(b: Box, racers: readonly Movement[], claimed: Set<string>) {
  if (claimed.has(b.id)) return null
  let winner: {id: string; fraction: number} | null = null
  for (const car of racers) {
    const t = touch(car,b)
    if (t === null) continue
    if (!winner || t < winner.fraction || (t === winner.fraction && car.id < winner.id)) {
      winner = {id: car.id, fraction: t}
    }
  }
  if (winner) claimed.add(b.id)
  return winner
}
