// The office: Claude and its agents as pixel dachshunds in four rooms (at work, waiting on
// the person's approval, on a break, on a problem), wandering about each room and walking
// to another as their state changes.
import type { OfficeMember } from '../types'

export type Room = 'work' | 'approval' | 'rest' | 'trouble'
export const ROOM_IDS: Room[] = ['work', 'approval', 'rest', 'trouble']

// One house, two rooms by two, sharing their walls; each room drawn in its own
// frame, its top at y 4.
const ROOMS: { id: Room; label: string; x: number; y: number }[] = [
  { id: 'work', label: '作業中', x: 4, y: 0 },
  { id: 'approval', label: '承認待ち', x: 180, y: 0 },
  { id: 'rest', label: '休憩中', x: 4, y: 150 },
  { id: 'trouble', label: '問題対応中', x: 180, y: 150 },
]
const ROOM_W = 176
const PER_ROOM = 4
// The inner walls, and a door in each between two neighbouring rooms.
const WALL_X = 180
const WALL_Y = 154
const DOOR_W = 24
type Door = { a: Room; b: Room; x: number; y: number; isVertical: boolean }
const DOORS: Door[] = [
  { a: 'work', b: 'approval', x: WALL_X, y: 100, isVertical: true },
  { a: 'rest', b: 'trouble', x: WALL_X, y: 288, isVertical: true },
  { a: 'work', b: 'rest', x: 140, y: WALL_Y, isVertical: false },
  { a: 'approval', b: 'trouble', x: 310, y: WALL_Y, isVertical: false },
]

const GRAY = '#8b919c'
const LABEL = '#a3a9b3'
const STATUS_HEX: Record<string, string> = {
  running: '#3fb950',
  pending: '#58a6ff',
  waiting: '#d29922',
  idle: '#d29922',
  completed: GRAY,
  killed: GRAY,
  failed: '#f85149',
  approval: '#a371f7',
}
const MAIN_HEX = '#d97757'

export function roomOf(status: string): Room {
  // `waiting`: held while a command or an agent of its own runs. Still at work.
  if (status === 'running' || status === 'pending' || status === 'waiting') return 'work'
  if (status === 'failed') return 'trouble'
  if (status === 'approval') return 'approval'
  return 'rest'
}

// Four spots on the floor of each room, two by two; each dog strolls about its own.
function slot(room: Room, i: number): { x: number; y: number } {
  const r = ROOMS.find(one => one.id === room)!
  return { x: r.x + 36 + (i % 2) * (ROOM_W - 72), y: r.y + 82 + Math.floor(i / 2) * 44 }
}

// Two cushions across the break room, three places on each.
const BED_YS = [64, 110]
const BED_SPOTS = 6
function bedSpot(j: number): { x: number; y: number } {
  const r = ROOMS.find(one => one.id === 'rest')!
  return { x: r.x + 30 + (j % 3) * 57, y: r.y + BED_YS[Math.floor(j / 3)]! + 4 }
}

type Who = { id: string; name: string; status: string; isMain?: boolean }

type Pt = [number, number]

// Where each dog is and since when: its room and spot, the moment its wander there
// began, and the walk that brought it, while that lasts.
export type Track = { room: Room; spot: Pt; epoch: number; walk?: { pts: Pt[]; at: number; dur: number } }

// How fast dogs go, in drawing units a second: walking between rooms, and about a room.
const WALK_SPEED = 55
const WANDER: Record<Room, { rx: number; ry: number; speed: number; trot: string }> = {
  work: { rx: 46, ry: 26, speed: 16, trot: '0.32s' },
  approval: { rx: 12, ry: 6, speed: 6, trot: '0.5s' },
  rest: { rx: 0, ry: 0, speed: 1, trot: '' },
  trouble: { rx: 48, ry: 28, speed: 42, trot: '0.18s' },
}

// Room floor a dog's feet may stand on (clear of the furniture along the top).
function floor(room: Room): { x0: number; x1: number; y0: number; y1: number } {
  const r = ROOMS.find(one => one.id === room)!
  return { x0: r.x + 30, x1: r.x + ROOM_W - 30, y0: r.y + 62, y1: r.y + 140 }
}

// Each dog's round about its spot: four points, the same for that dog in that room every time.
function loopFor(room: Room, id: string, spot: Pt): Pt[] {
  const w = WANDER[room]
  if (!w.rx) return [spot]
  const f = floor(room)
  let h = seed(`${room}:${id}`)
  const rnd = () => ((h = (h * 1103515245 + 12345) >>> 0) / 0xffffffff)
  const pts: Pt[] = [spot]
  for (let i = 1; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + (rnd() - 0.5) * 1.2
    const x = Math.round(Math.min(f.x1, Math.max(f.x0, spot[0] + Math.cos(a) * w.rx * (0.6 + rnd() * 0.4))))
    const y = Math.round(Math.min(f.y1, Math.max(f.y0, spot[1] + Math.sin(a) * w.ry * (0.6 + rnd() * 0.4))))
    pts.push([x, y])
  }
  return pts
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1])
}

function length(pts: Pt[], closed = false): number {
  let n = 0
  for (let i = 1; i < pts.length; i++) n += dist(pts[i - 1]!, pts[i]!)
  return closed && pts.length > 1 ? n + dist(pts[pts.length - 1]!, pts[0]!) : n
}

// The point `d` along a path (closed: around and around).
function along(pts: Pt[], d: number, closed = false): Pt {
  if (pts.length === 1) return pts[0]!
  const segs: [Pt, Pt][] = []
  for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1]!, pts[i]!])
  if (closed) segs.push([pts[pts.length - 1]!, pts[0]!])
  const total = segs.reduce((n, [a, b]) => n + dist(a, b), 0)
  let left = closed ? ((d % total) + total) % total : Math.max(0, Math.min(total, d))
  for (const [a, b] of segs) {
    const l = dist(a, b)
    if (left <= l) return l ? [a[0] + ((b[0] - a[0]) * left) / l, a[1] + ((b[1] - a[1]) * left) / l] : a
    left -= l
  }
  return segs[segs.length - 1]![1]
}

// Where a dog is at `now`: on its walk, or on its round, or lying on its spot.
function positionOf(t: Track, id: string, now: number): Pt {
  if (t.walk && now < t.walk.at + t.walk.dur * 1000) return along(t.walk.pts, ((now - t.walk.at) / 1000) * WALK_SPEED)
  const loop = loopFor(t.room, id, t.spot)
  return along(loop, Math.max(0, (now - t.epoch) / 1000) * WANDER[t.room].speed, true)
}

function roomAt(x: number, y: number): (typeof ROOMS)[number] | undefined {
  return ROOMS.find(r => x >= r.x && x < r.x + ROOM_W && y >= r.y + 4 && y < r.y + 154)
}

// The rooms on the way from one to another: next door, or across by way of a neighbour.
function route(from: Room, to: Room): Room[] {
  if (from === to) return [from]
  const next = (r: Room) => DOORS.flatMap(d => (d.a === r ? [d.b] : d.b === r ? [d.a] : []))
  if (next(from).includes(to)) return [from, to]
  const via = next(from).find(r => next(r).includes(to))
  return via ? [from, via, to] : [from, to]
}

// Through a door from one room into the next: a step either side of it.
function doorSteps(from: Room, to: Room): Pt[] {
  const d = DOORS.find(one => (one.a === from && one.b === to) || (one.a === to && one.b === from))
  if (!d) return []
  const r = ROOMS.find(one => one.id === from)!
  const sign = d.isVertical ? (r.x < d.x ? -1 : 1) : r.y + 4 < d.y ? -1 : 1
  return d.isVertical
    ? [[d.x + sign * 14, d.y], [d.x - sign * 14, d.y]]
    : [[d.x, d.y + sign * 14], [d.x, d.y - sign * 14]]
}

// Seats everyone and keeps each dog's track: a dog that changes room or spot walks from
// wherever it is right now, through the doors on the way, to the start of its new round.
// `delay`: how long before the new drawing is on show. A walk sets off then, from where the
// dog will be then, so the drawing on show hands over to the new one without a jump.
export function layoutOffice(
  people: Who[],
  tracks: Map<string, Track>,
  now: number,
  seats: Map<string, number> = new Map(),
  delay = 0,
): OfficeMember[] {
  const byRoom: Record<Room, Who[]> = { work: [], approval: [], rest: [], trouble: [] }
  for (const p of people) byRoom[roomOf(p.status)].push(p)
  const seated: { p: Who; room: Room; at: Pt }[] = []
  for (const room of ROOM_IDS) {
    const cap = room === 'rest' ? BED_SPOTS : PER_ROOM
    const spot = (i: number): Pt => {
      const s = room === 'rest' ? bedSpot(i) : slot(room, i)
      return [s.x, s.y]
    }
    const here = byRoom[room]
    const key = (p: Who) => `${room}:${p.id}`
    // Forget the seats of those who left this room.
    for (const k of [...seats.keys()]) if (k.startsWith(`${room}:`) && !here.some(p => key(p) === k)) seats.delete(k)
    const taken = new Set(here.map(p => seats.get(key(p))).filter((i): i is number => i !== undefined))
    // Those with a seat keep it; the main session first, then the latest, take the free ones.
    const waiting = [...here.filter(p => p.isMain), ...here.filter(p => !p.isMain).reverse()].filter(p => !seats.has(key(p)))
    for (const p of waiting) {
      let i = 0
      while (taken.has(i)) i++
      if (i >= cap) break
      seats.set(key(p), i)
      taken.add(i)
    }
    for (const p of here) {
      const i = seats.get(key(p))
      if (i !== undefined && i < cap) seated.push({ p, room, at: spot(i) })
    }
  }
  // Forget only those who are gone; one still waiting for a place keeps its track, so it
  // walks over from where it was once a place frees up instead of appearing there.
  const present = new Set(people.map(p => p.id))
  for (const id of [...tracks.keys()]) if (!present.has(id)) tracks.delete(id)
  return seated.map(({ p, room, at }) => {
    let t = tracks.get(p.id)
    if (!t) {
      t = { room, spot: at, epoch: now }
      tracks.set(p.id, t)
    } else if (t.room !== room || t.spot[0] !== at[0] || t.spot[1] !== at[1]) {
      const start = now + delay
      const from = positionOf(t, p.id, start)
      const fromRoom = roomAt(from[0], from[1])?.id ?? t.room
      const rooms = route(fromRoom, room)
      const pts: Pt[] = [from]
      for (let i = 0; i + 1 < rooms.length; i++) pts.push(...doorSteps(rooms[i]!, rooms[i + 1]!))
      pts.push(loopFor(room, p.id, at)[0]!)
      const dur = Math.max(0.6, length(pts) / WALK_SPEED)
      t = { room, spot: at, epoch: start + dur * 1000, walk: { pts, at: start, dur } }
      tracks.set(p.id, t)
    }
    if (t.walk && now >= t.walk.at + t.walk.dur * 1000) t.walk = undefined
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      room,
      x: at[0],
      y: at[1],
      isMain: p.isMain,
      epoch: t.epoch,
      ...(t.walk ? { walk: { pts: t.walk.pts.map(([x, y]) => [Math.round(x), Math.round(y)] as Pt), at: t.walk.at, dur: t.walk.dur } } : {}),
    }
  })
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Widths in half-width columns: kana and kanji take two.
const wide = (ch: string) => (ch.codePointAt(0)! > 0xff ? 2 : 1)
const widthOf = (text: string) => Array.from(text).reduce((n, ch) => n + wide(ch), 0)

// As many characters from the front (or the back) as fit in `max` columns.
function take(text: string, max: number, fromEnd = false): string {
  const chars = Array.from(text)
  if (fromEnd) chars.reverse()
  const out: string[] = []
  let n = 0
  for (const ch of chars) {
    if ((n += wide(ch)) > max) break
    out.push(ch)
  }
  return (fromEnd ? out.reverse() : out).join('')
}

// On a cushion there is one short line: the middle goes, as names tend to differ at the end.
function shorten(text: string, max: number): string {
  if (widthOf(text) <= max) return text
  const head = take(text, Math.ceil((max - 2) / 2))
  return `${head.trimEnd()}…${take(text, max - 2 - widthOf(head), true).trimStart()}`
}

// On the floor, two lines, broken at a space where there is one.
function twoLines(text: string, max: number): string[] {
  if (widthOf(text) <= max) return [text]
  let head = take(text, max)
  const space = head.lastIndexOf(' ')
  if (space > head.length / 3 && text[head.length] !== ' ') head = head.slice(0, space)
  const rest = text.slice(head.length).trim()
  return [head.trimEnd(), widthOf(rest) <= max ? rest : `${take(rest, max - 2)}…`]
}

// A stable small number from an id, to set each dog's pace apart.
function seed(id: string): number {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}

// ---- The dog: a chibi long-haired dachshund in fine pixels, after the person's art:
// a big round head on a short neck, a long ear, a smile, a long low body on short
// legs and a feathered tail. Facing right, 46x27, built from shapes
// and outlined; two trot frames and a lying-down pose.
const DOG_PAL: Record<string, string> = {
  O: '#2a1812',
  B: '#7a4426',
  M: '#8f5432',
  E: '#5a301e',
  F: '#9a5c36',
  T: '#c08048',
  Y: '#4a2612',
  W: '#ffffff',
  N: '#24150f',
  P: '#e27c88',
  U: '#f2f6fb',
  S: '#7fb2e6',
  K: '#2a1812',
}
const DOG_TROT_A = [
  '.............................OOOOOOOO.........',
  '............................OBBBBBBBBO........',
  '...........................OBBBBBBBBBBO.......',
  '..........................OEBBBBBTTBBBBO......',
  '.........................OEEEBBBBBBBBBBBO.....',
  'OOO.....................OEEEEEBBBWWBBBBBO.....',
  'FFFO...................OEEFEEEEBBYYYBBBBOO....',
  'FFFFO..................OEEFEFEEBBBYBBTTTTTOO..',
  'EFFFFO.................OEFEEFEEBBBBBTTTTTTWNO.',
  'OEEFFFO................OEFEFEEEBBBBTTTTTTTNNNO',
  '.OEEFFO..OOOOOOOOOOOOOOOEEEFEEEBBBBTTTTTTTTNO.',
  '.OFFEFFOOBBBBBBBBBBBBBBBEFEEEEEBBBBBTTTTTTTO..',
  '..OFFFFBBMMMMMMMMMMMMMMMEFEFEEEBBBBBKKKKKKO...',
  '...OFFBBBBBBBBBBBBBBBBBBFEEFEEETTTTTOOPPPO....',
  '....OFBBBBBBBBBBBBBBBBBBFEFEEEBTTTTTO.OOO.....',
  '....OBBBBBBBBBBBBBBBBBBBBBFEEBBTTTTTO.........',
  '....OBBBBBBBBBBBBBBBBBBBBBBECCCCCTTTO.........',
  '.....OBBBBBBBBBBBBBBBBBBBBBBBBBBBTOO..........',
  '.....OBBBBBBBBBBBBBBBBBBBBBBBBBBBO............',
  '......OBBBBBBBBBBBBBBBBBBBBBBBBBO.............',
  '.......OBBBBBBBBBBBBBBBBBBBBBBBBBO............',
  '.......OBBBBOOOOOOOOOOOOOOOOOBBBBO............',
  '.......OBBBBO...............OBBBBO............',
  '.......OTTTTO...............OTTTTO............',
  '........OOOO.................OOOO.............',
  '..............................................',
  '..............................................',
]
const DOG_TROT_B = [
  '.............................OOOOOOOO.........',
  '............................OBBBBBBBBO........',
  '...........................OBBBBBBBBBBO.......',
  '..........................OEBBBBBTTBBBBO......',
  '.........................OEEEBBBBBBBBBBBO.....',
  'OOO.....................OEEEEEBBBWWBBBBBO.....',
  'FFFO...................OEEFEEEEBBYYYBBBBOO....',
  'FFFFO..................OEEFEFEEBBBYBBTTTTTOO..',
  'EFFFFO.................OEFEEFEEBBBBBTTTTTTWNO.',
  'OEEFFFO................OEFEFEEEBBBBTTTTTTTNNNO',
  '.OEEFFO..OOOOOOOOOOOOOOOEEEFEEEBBBBTTTTTTTTNO.',
  '.OFFEFFOOBBBBBBBBBBBBBBBEFEEEEEBBBBBTTTTTTTO..',
  '..OFFFFBBMMMMMMMMMMMMMMMEFEFEEEBBBBBKKKKKKO...',
  '...OFFBBBBBBBBBBBBBBBBBBFEEFEEETTTTTOOPPPO....',
  '....OFBBBBBBBBBBBBBBBBBBFEFEEEBTTTTTO.OOO.....',
  '....OBBBBBBBBBBBBBBBBBBBBBFEEBBTTTTTO.........',
  '....OBBBBBBBBBBBBBBBBBBBBBBECCCCCTTTO.........',
  '.....OBBBBBBBBBBBBBBBBBBBBBBBBBBBTOO..........',
  '.....OBBBBBBBBBBBBBBBBBBBBBBBBBBBO............',
  '......OBBBBBBBBBBBBBBBBBBBBBBBBBBBO...........',
  '.....OBBBBBBBBBBBBBBBBBBBBBBBBOBBBBO..........',
  '.....OBBBBOOOOOOOOOOOOOOOOOOOOOBBBBO..........',
  '.....OBBBBO...................OBBBBO..........',
  '.....OTTTTO...................OTTTTO..........',
  '......OOOO.....................OOOO...........',
  '..............................................',
  '..............................................',
]
const DOG_SLEEP = [
  '..............................................',
  '..............................................',
  '..............................................',
  '..............................................',
  '..............................................',
  '..............................................',
  '..............................................',
  '.............................OOOOOOOO.........',
  '............................OBBBBBBBBO........',
  '...........................OBBBBBBBBBBO.......',
  '..........................OBBBBBBTTBBBBO......',
  '.........................OBBBBBBBBBBBBBBO.....',
  '.........................OBEBBBBBBBBBBBBO.....',
  '........................OEFEEEBBBKKKBBBBOO....',
  '........................OEFEFEBBBBBBBTTTTTOO..',
  'OOOOOOOO.OOOOOOOOOOOOOOOEFEEFEEBBBBBTTTTTTTNO.',
  'FFFFFFFFOBBBBBBBBBBBBBBBEFEFEEEBBBBTTTTTTTNNNO',
  'FFFFFFFBBMMMMMMMMMMMMMMMEEEFEEEBBBBTTTTTTTTNO.',
  'FFFFFFBBBBBBBBBBBBBBBBBBEFEEEEEBBBBBTTTTTTTO..',
  'OOOOOOBBBBBBBBBBBBBBBBBBBFEFEEBBBBBBBTTTTTO...',
  '....OBBBBBBBBBBBBBBBBBBBFEEFEEBBBBOOOOOOOO....',
  '....OBBBBBBBBBBBBBBBBBBBFBFEBBBBBBO...........',
  '.....OBBBBBBBBBBBBBBBBBBBBFBBBBBBOOOOOOO......',
  '.....OBBBBBBBBBBBBBBBBBBBBBBBBBBBOTTTTTTO.....',
  '......OBBBBBBBBBBBBBBBBBBBBBBBBBOOTTTTTTO.....',
  '.......OOBBBBBBBBBBBBBBBBBBBBBOO..OOOOOO......',
  '.........OOOOOOOOOOOOOOOOOOOOO................',
]
const DOG_SCALE = 1.2

// Runs of one colour along a row drawn as one rect, keeping the drawing small. `only`
// draws just that letter (the collar); otherwise the collar is left out.
function pixels(rows: string[], only?: string, fill?: string): string {
  let out = ''
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const ch = row[x]!
      let end = x + 1
      while (end < row.length && row[end] === ch) end++
      const draw = only ? ch === only : ch !== '.' && ch !== 'C'
      if (draw) out += `<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${only ? fill : DOG_PAL[ch]}"/>`
      x = end
    }
  })
  return out
}

// Each pose drawn once, in the drawing's defs; every dog uses them and adds its collar.
const DOG_DEFS =
  `<g id="dogA">${pixels(DOG_TROT_A)}</g>` + `<g id="dogB">${pixels(DOG_TROT_B)}</g>` + `<g id="dogS">${pixels(DOG_SLEEP)}</g>`

// The two trot frames swapped as it moves; standing still, the first.
function trotting(collar: string, trot: string): string {
  const a = `<use href="#dogA"/>${pixels(DOG_TROT_A, 'C', collar)}`
  if (!trot) return a
  const b = `<use href="#dogB"/>${pixels(DOG_TROT_B, 'C', collar)}`
  return (
    `<g>${a}<animate attributeName="opacity" values="1;0" dur="${trot}" calcMode="discrete" repeatCount="indefinite"/></g>` +
    `<g opacity="0">${b}<animate attributeName="opacity" values="0;1" dur="${trot}" calcMode="discrete" repeatCount="indefinite"/></g>`
  )
}

function pathD(pts: Pt[], closed = false): string {
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ') + (closed ? ' Z' : '')
}

// Facing along a path: right on a leg that heads right, left on one that heads left,
// switched at the moment each leg begins (the motion is paced: even speed throughout).
function facing(pts: Pt[], closed: boolean, timing: string): string {
  const legs: [Pt, Pt][] = []
  for (let i = 1; i < pts.length; i++) legs.push([pts[i - 1]!, pts[i]!])
  if (closed && pts.length > 1) legs.push([pts[pts.length - 1]!, pts[0]!])
  const total = legs.reduce((n, [a, b]) => n + dist(a, b), 0)
  if (!total) return ''
  let at = 0
  let face = 1
  const values: string[] = []
  const times: string[] = []
  for (const [a, b] of legs) {
    if (b[0] !== a[0]) face = b[0] > a[0] ? 1 : -1
    values.push(`${face} 1`)
    times.push((at / total).toFixed(4))
    at += dist(a, b)
  }
  return `<animateTransform attributeName="transform" type="scale" calcMode="discrete" values="${values.join(';')}" keyTimes="${times.join(';')}" ${timing}/>`
}

// What it is working on, under the dog. Lying on a cushion the label sits below that, from
// the moment it arrives.
function labelOf(m: OfficeMember, resting: boolean, arrive?: string): string {
  const lines = m.isMain ? ['Claude'] : resting ? [shorten(m.name, 11)] : twoLines(m.name, 14)
  const y = resting && !arrive ? 27 : 15
  const drop = resting && arrive ? `<set attributeName="y" to="27" begin="${arrive}" fill="freeze"/>` : ''
  const body = lines.length === 1 ? esc(lines[0]!) : lines.map((l, i) => `<tspan x="0" dy="${i ? 9 : 0}">${esc(l)}</tspan>`).join('')
  return `<text x="0" y="${y}" font-size="${m.isMain ? 10.5 : 8.5}" text-anchor="middle" fill="${LABEL}">${body}${drop}</text>`
}

// Animations begin at a time worked out from the clock (negative: already under way), so a
// redraw carries on where the last one was instead of starting over.
function figure(m: OfficeMember, now: number): string {
  const collar = m.isMain ? MAIN_HEX : STATUS_HEX[m.status] ?? GRAY
  const walk = m.walk
  const wander = WANDER[m.room]
  const loop = loopFor(m.room, m.id, [m.x, m.y])
  const loopDur = length(loop, true) / wander.speed
  const resting = m.room === 'rest'
  const s = (n: number) => `${n.toFixed(2)}s`

  // Moving: the walk here (from wherever it was), then its round about the room.
  let motion = ''
  let turn = ''
  if (walk) {
    const elapsed = (now - walk.at) / 1000
    motion += `<animateMotion path="${pathD(walk.pts)}" dur="${s(walk.dur)}" begin="${s(-elapsed)}" fill="freeze"/>`
    turn += facing(walk.pts, false, `dur="${s(walk.dur)}" begin="${s(-elapsed)}" fill="freeze"`)
  }
  const roundBegin = walk ? s((m.epoch - now) / 1000) : s(-(((now - m.epoch) / 1000) % (loopDur || 1)))
  if (!resting && loopDur > 0) {
    motion += `<animateMotion path="${pathD(loop, true)}" dur="${s(loopDur)}" begin="${roundBegin}" repeatCount="indefinite"/>`
    turn += facing(loop, true, `dur="${s(loopDur)}" begin="${roundBegin}" repeatCount="indefinite"`)
  }
  const place = motion ? `<g>${motion}` : `<g transform="translate(${m.x} ${m.y})">`

  const lying = `<g transform="translate(${-23 * DOG_SCALE} ${-20 * DOG_SCALE}) scale(${DOG_SCALE})" shape-rendering="crispEdges"><use href="#dogS"/></g>`
  const standing = `<g transform="translate(${-23 * DOG_SCALE} ${-22 * DOG_SCALE}) scale(${DOG_SCALE})" shape-rendering="crispEdges">${trotting(collar, walk || !resting ? wander.trot || '0.3s' : '')}</g>`
  // Walking into the break room: it lies down the moment it gets there.
  const arrive = roundBegin
  const sprite = resting
    ? walk
      ? `<g>${standing}<set attributeName="opacity" to="0" begin="${arrive}" fill="freeze"/></g><g opacity="0">${lying}<set attributeName="opacity" to="1" begin="${arrive}" fill="freeze"/></g>`
      : lying
    : standing

  const above =
    m.room === 'approval'
      ? `<text x="12" y="-26" font-size="13" font-weight="bold" fill="#a371f7" text-anchor="middle">?<animate attributeName="opacity" values="1;0.3;1" dur="1.2s" repeatCount="indefinite"/></text>`
      : m.room === 'trouble'
        ? `<text x="12" y="-26" font-size="14" font-weight="bold" fill="#f85149" text-anchor="middle">!<animate attributeName="opacity" values="1;0.2;1" dur="0.6s" repeatCount="indefinite"/></text>`
        : resting
          ? `<text x="20" y="-10" font-size="11" fill="${GRAY}" opacity="0">z<animate attributeName="opacity" values="0;1;0" dur="2s" begin="${walk ? arrive : '0s'}" repeatCount="indefinite"/></text>`
          : ''
  const shadow = resting && !walk ? '' : `<ellipse cx="0" cy="4" rx="22" ry="2.2" fill="#000" opacity="0.18">${resting ? `<set attributeName="opacity" to="0" begin="${arrive}" fill="freeze"/>` : ''}</ellipse>`

  return [
    place,
    // Shown when the pointer rests on the dog: its task in full.
    `<title>${esc(m.isMain ? 'Claude' : m.name)}（${ROOMS.find(one => one.id === m.room)!.label}）</title>`,
    shadow,
    `<g>${turn}${sprite}</g>`,
    above,
    labelOf(m, resting, walk ? arrive : undefined),
    '</g>',
  ].join('')
}

// ---- Each room seen from above: a tinted floor and its furniture, top-down.
function px(x: number, y: number, w: number, h: number, fill: string, extra = ''): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${extra}/>`
}

// A potted plant from above: a round pot and leaves around it.
function plant(x: number, y: number): string {
  return (
    `<circle cx="${x}" cy="${y}" r="7" fill="#b5651d"/>` +
    `<circle cx="${x - 4}" cy="${y - 2}" r="4" fill="#4caf50"/><circle cx="${x + 4}" cy="${y - 1}" r="4" fill="#5fb36a"/>` +
    `<circle cx="${x}" cy="${y + 4}" r="4" fill="#3f8f4a"/><circle cx="${x + 1}" cy="${y - 4}" r="3.5" fill="#6cc178"/>`
  )
}

// A desk from above: the top, a monitor along its back edge, a chair in front.
function desk(x: number, y: number, blinkDur: string): string {
  return (
    `<rect x="${x}" y="${y}" width="40" height="18" rx="2" fill="#9a7350"/>` +
    `<rect x="${x + 10}" y="${y + 2}" width="20" height="4" rx="1" fill="#2b2f36"/>` +
    `<rect x="${x + 11}" y="${y + 3}" width="18" height="2" fill="#58a6ff"><animate attributeName="opacity" values="0.7;1;0.8;1" dur="${blinkDur}" repeatCount="indefinite"/></rect>` +
    `<rect x="${x + 14}" y="${y + 9}" width="12" height="5" rx="1" fill="#d9d4cb"/>` +
    `<circle cx="${x + 20}" cy="${y + 26}" r="6" fill="#5b6470"/><circle cx="${x + 20}" cy="${y + 26}" r="3.5" fill="#76808c"/>`
  )
}

function workRoom(): string {
  return desk(16, 24, '2.2s') + desk(76, 24, '2.9s') + plant(158, 38) + plant(18, 140)
}

function approvalRoom(): string {
  // A reception counter with a bell and a call light, a rug, and a bench by the wall.
  return (
    `<rect x="44" y="22" width="80" height="16" rx="3" fill="#9a7350"/>` +
    `<rect x="46" y="24" width="76" height="4" fill="#b88b62"/>` +
    `<g transform="translate(70 32)"><circle r="4" fill="#e3b341"/><circle r="1.5" fill="#c7972a"/><animateTransform attributeName="transform" type="translate" values="70 32;69 32;71 32;70 32;70 32" keyTimes="0;0.05;0.1;0.15;1" dur="3s" repeatCount="indefinite" additive="replace"/></g>` +
    `<circle cx="112" cy="30" r="4" fill="#a371f7"><animate attributeName="opacity" values="1;0.35;1" dur="1.4s" repeatCount="indefinite"/></circle>` +
    `<rect x="36" y="58" width="96" height="70" rx="10" fill="#a371f7" opacity="0.08"/>` +
    `<rect x="158" y="30" width="12" height="56" rx="2" fill="#7a5a3e"/>` +
    `<rect x="160" y="32" width="8" height="52" rx="1" fill="#9a7350"/>`
  )
}

function restRoom(): string {
  // Two cushions to sleep on; a bookshelf along the top wall, a water bowl and a plant beside it.
  const cushion = (y: number) =>
    `<rect x="4" y="${y}" width="${ROOM_W - 12}" height="22" rx="8" fill="#c98b8b"/>` +
    `<rect x="8" y="${y + 3}" width="${ROOM_W - 20}" height="9" rx="4" fill="#e0a8a8"/>`
  return (
    `<rect x="62" y="24" width="56" height="10" rx="1" fill="#7a5a3e"/>` +
    px(64, 26, 10, 6, '#d97757') + px(76, 26, 9, 6, '#58a6ff') + px(87, 26, 12, 6, '#3f8f4a') + px(101, 26, 15, 6, '#e3b341') +
    `<circle cx="160" cy="40" r="6" fill="#d97757"/><circle cx="160" cy="40" r="3.5" fill="#8fd0ff"/>` +
    plant(40, 32) +
    BED_YS.map(cushion).join('')
  )
}

function troubleRoom(): string {
  // A red toolbox, a flashing lamp, traffic cones and hazard tape along the far wall.
  const cone = (x: number, y: number) =>
    `<circle cx="${x}" cy="${y}" r="6" fill="#f08a24"/><circle cx="${x}" cy="${y}" r="3.5" fill="#fff4e6"/><circle cx="${x}" cy="${y}" r="1.8" fill="#f08a24"/>`
  return (
    `<rect x="148" y="30" width="20" height="14" rx="2" fill="#d6453b"/>` +
    `<rect x="148" y="35" width="20" height="2" fill="#a8322a"/>` +
    `<rect x="155" y="28" width="6" height="2" fill="#555"/>` +
    `<circle cx="96" cy="26" r="6" fill="#f85149"><animate attributeName="opacity" values="1;0.25;1" dur="0.8s" repeatCount="indefinite"/></circle>` +
    `<circle cx="96" cy="26" r="9" fill="none" stroke="#f85149" stroke-opacity="0.4"><animate attributeName="r" values="7;12;7" dur="0.8s" repeatCount="indefinite"/></circle>` +
    cone(70, 132) + cone(150, 132) +
    Array.from({ length: Math.floor((ROOM_W - 10) / 14) }, (_, i) => px(6 + i * 14, 146, 7, 2, '#f2c744', ' opacity="0.7"')).join('')
  )
}

const FURNISH: Record<Room, () => string> = { work: workRoom, approval: approvalRoom, rest: restRoom, trouble: troubleRoom }
const FLOOR_TINT: Record<Room, string> = { work: '#58a6ff', approval: '#a371f7', rest: '#e9c46a', trouble: '#f85149' }

// Windows on the house's outer walls only.
const WINDOWS: [number, number, number, number][] = [
  [40, 4, 90, 4],
  [220, 4, 270, 4],
  [60, 304, 110, 304],
  [240, 304, 290, 304],
  [4, 40, 4, 80],
  [356, 200, 356, 240],
]

export function officeSvg(members: OfficeMember[], counts: Record<Room, number>, now: number): string {
  const rooms = ROOMS.map(r => {
    const extra = counts[r.id] - members.filter(m => m.room === r.id).length
    return [
      `<g transform="translate(${r.x} ${r.y})">`,
      `<rect x="0" y="4" width="${ROOM_W}" height="150" fill="${FLOOR_TINT[r.id]}" opacity="0.06"/>`,
      `<text x="9" y="18" font-size="11" fill="${GRAY}">${r.label}</text>`,
      `<text x="${ROOM_W - 9}" y="18" font-size="11" fill="${GRAY}" text-anchor="end">${counts[r.id]}</text>`,
      `<g shape-rendering="crispEdges">${FURNISH[r.id]()}</g>`,
      extra > 0 ? `<text x="${ROOM_W - 9}" y="144" font-size="9" fill="${GRAY}" text-anchor="end">ほか${extra}</text>` : '',
      '</g>',
    ].join('')
  }).join('')
  // The house: its outer wall with windows, the inner walls with a gap for each door,
  // and each door's swing drawn as on a floor plan.
  const gaps = (isVertical: boolean) => DOORS.filter(d => d.isVertical === isVertical).map(d => (isVertical ? d.y : d.x)).sort((a, b) => a - b)
  const wallSegments = (from: number, to: number, cuts: number[]) => {
    const out: [number, number][] = []
    let at = from
    for (const c of cuts) {
      out.push([at, c - DOOR_W / 2])
      at = c + DOOR_W / 2
    }
    out.push([at, to])
    return out
  }
  const wall = `stroke="${GRAY}" stroke-opacity="0.75" stroke-width="2.5"`
  const house =
    `<rect x="4" y="4" width="352" height="300" rx="6" fill="none" ${wall}/>` +
    WINDOWS.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#8fd0ff" stroke-width="3.5"/>`).join('') +
    wallSegments(4, 304, gaps(true)).map(([a, b]) => `<line x1="${WALL_X}" y1="${a}" x2="${WALL_X}" y2="${b}" ${wall}/>`).join('') +
    wallSegments(4, 356, gaps(false)).map(([a, b]) => `<line x1="${a}" y1="${WALL_Y}" x2="${b}" y2="${WALL_Y}" ${wall}/>`).join('') +
    DOORS.map(d => {
      const h = DOOR_W / 2
      // A door hinged at one jamb, open into the room, with its swing.
      return d.isVertical
        ? `<line x1="${d.x}" y1="${d.y - h}" x2="${d.x + DOOR_W}" y2="${d.y - h}" stroke="#9a7350" stroke-width="2"/><path d="M${d.x + DOOR_W} ${d.y - h} A${DOOR_W} ${DOOR_W} 0 0 1 ${d.x} ${d.y + h}" fill="none" stroke="${GRAY}" stroke-opacity="0.4" stroke-dasharray="2 2"/>`
        : `<line x1="${d.x - h}" y1="${d.y}" x2="${d.x - h}" y2="${d.y + DOOR_W}" stroke="#9a7350" stroke-width="2"/><path d="M${d.x - h} ${d.y + DOOR_W} A${DOOR_W} ${DOOR_W} 0 0 0 ${d.x + h} ${d.y}" fill="none" stroke="${GRAY}" stroke-opacity="0.4" stroke-dasharray="2 2"/>`
    }).join('')
  const people = members.map(m => figure(m, now)).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 308" font-family="sans-serif"><defs>${DOG_DEFS}</defs>${rooms}${house}${people}</svg>`
}
