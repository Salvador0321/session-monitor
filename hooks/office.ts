// The office: Claude and its agents as pixel dachshunds in four rooms (at
// work, waiting on the person's approval, on a break, on a problem), wandering about each room and walking to
// another as their state changes.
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
// How much wider the rooms are than the 112 the furniture was laid out in.
const WIDE = ROOM_W - 112
const PER_ROOM = 4
// The inner walls, and a door in each between two neighbouring rooms.
const WALL_X = 180
const WALL_Y = 154
const DOOR_W = 24
type Door = { a: Room; b: Room; x: number; y: number; isVertical: boolean }
const DOORS: Door[] = [
  { a: 'work', b: 'approval', x: WALL_X, y: 100, isVertical: true },
  { a: 'rest', b: 'trouble', x: WALL_X, y: 214, isVertical: true },
  { a: 'work', b: 'rest', x: 140, y: WALL_Y, isVertical: false },
  { a: 'approval', b: 'trouble', x: 310, y: WALL_Y, isVertical: false },
]

const GRAY = '#8b919c'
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
  if (status === 'running' || status === 'pending') return 'work'
  if (status === 'failed') return 'trouble'
  if (status === 'approval') return 'approval'
  return 'rest'
}

// Four spots on the floor of each room, two by two; each dog strolls about its own,
// never far enough to bump into its neighbour.
function slot(room: Room, i: number): { x: number; y: number } {
  const r = ROOMS.find(one => one.id === room)!
  return { x: r.x + 36 + (i % 2) * (ROOM_W - 72), y: r.y + 82 + Math.floor(i / 2) * 44 }
}

// The cushion across the break room, and its three places.
const BED_Y = 96
const BED_SPOTS = 3
function bedSpot(j: number): { x: number; y: number } {
  const r = ROOMS.find(one => one.id === 'rest')!
  return { x: r.x + 30 + j * 57, y: r.y + BED_Y + 4 }
}

type Who = { id: string; name: string; status: string; isMain?: boolean }

export type Move = { fx: number; fy: number; x: number; y: number; at: number }
// How long a walk to another room stays in the drawing, so a redraw right after keeps it.
const WALK_MS = 3800
const WALK_S = 3.2

// Seats everyone, and gives each who changed spot since `prev` the spot it walks from.
export function layoutOffice(
  people: Who[],
  prev: Map<string, { x: number; y: number }>,
  moves: Map<string, Move>,
  now: number,
  seats: Map<string, number> = new Map(),
): OfficeMember[] {
  const byRoom: Record<Room, Who[]> = { work: [], approval: [], rest: [], trouble: [] }
  for (const p of people) byRoom[roomOf(p.status)].push(p)
  const out: OfficeMember[] = []
  const seated: { p: Who; room: Room; at: { x: number; y: number } }[] = []
  for (const room of ROOM_IDS) {
    const cap = room === 'rest' ? BED_SPOTS : PER_ROOM
    const spot = room === 'rest' ? bedSpot : (i: number) => slot(room, i)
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
  {
    seated.forEach(({ p, room, at }) => {
      const { x, y } = at
      const was = prev.get(p.id)
      if (was && (was.x !== x || was.y !== y)) moves.set(p.id, { fx: was.x, fy: was.y, x, y, at: now })
      const mv = moves.get(p.id)
      const walking = mv && mv.x === x && mv.y === y && now - mv.at < WALK_MS ? mv : undefined
      if (mv && !walking) moves.delete(p.id)
      out.push({
        id: p.id,
        name: p.name,
        status: p.status,
        room,
        x,
        y,
        isMain: p.isMain,
        ...(walking ? { fx: walking.fx, fy: walking.fy, walkAt: walking.at } : {}),
      })
    })
  }
  return out
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function short(name: string): string {
  const chars = Array.from(name)
  return chars.length > 6 ? `${chars.slice(0, 5).join('')}…` : name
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

// How each room moves its dogs about: a stroll out and back, with stops.
type Pace = { dx: number; dur: number; keyTimes: string; values: (dx: number) => string; trot: string }
const PACES: Record<Room, Pace> = {
  // Desk to desk: walk over, work a while, walk back, work again.
  work: { dx: 26, dur: 9, keyTimes: '0;0.15;0.5;0.65;1', values: dx => `0 0;${dx} 0;${dx} 0;0 0;0 0`, trot: '0.3s' },
  // An easy stroll.
  rest: { dx: 28, dur: 12, keyTimes: '0;0.4;0.5;0.9;1', values: dx => `0 0;${dx} 0;${dx} 0;0 0;0 0`, trot: '0.45s' },
  // Fidgeting by the counter.
  approval: { dx: 14, dur: 5, keyTimes: '0;0.5;1', values: dx => `0 0;${dx} 0;0 0`, trot: '0.5s' },
  // Back and forth in a hurry.
  trouble: { dx: 30, dur: 2.2, keyTimes: '0;0.5;1', values: dx => `0 0;${dx} 0;0 0`, trot: '0.18s' },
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
function doorSteps(from: Room, to: Room): string {
  const d = DOORS.find(one => (one.a === from && one.b === to) || (one.a === to && one.b === from))
  if (!d) return ''
  const r = ROOMS.find(one => one.id === from)!
  const sign = d.isVertical ? (r.x < d.x ? -1 : 1) : r.y + 4 < d.y ? -1 : 1
  return d.isVertical
    ? ` L${d.x + sign * 14} ${d.y} L${d.x - sign * 14} ${d.y}`
    : ` L${d.x} ${d.y + sign * 14} L${d.x} ${d.y - sign * 14}`
}

function walkPath(fx: number, fy: number, x: number, y: number): string {
  const from = roomAt(fx, fy)
  const to = roomAt(x, y)
  if (!from || !to) return `M${fx} ${fy} L${x} ${y}`
  const rooms = route(from.id, to.id)
  let path = `M${fx} ${fy}`
  for (let i = 0; i + 1 < rooms.length; i++) path += doorSteps(rooms[i]!, rooms[i + 1]!)
  return `${path} L${x} ${y}`
}

// Animations begin at a time worked out from the clock (negative: already under way), so a
// redraw carries on where the last one was instead of starting over.
function figure(m: OfficeMember, now: number): string {
  const collar = m.isMain ? MAIN_HEX : STATUS_HEX[m.status] ?? GRAY
  const walking = m.fx !== undefined && m.fy !== undefined
  const asleep = m.room === 'rest' && !walking
  // Walking into the break room: it lies down the moment it gets there.
  const liesDownOnArrival = m.room === 'rest' && walking
  const pace = PACES[m.room]
  const dx = m.room === 'rest' ? 0 : pace.dx
  const dur = pace.dur + (seed(m.id) % 5) / 2
  const walked = walking ? (now - (m.walkAt ?? now)) / 1000 : 0
  const begin = walking ? `${(WALK_S - walked).toFixed(2)}s` : `${(-(((now / 1000) + (seed(m.id) % 20) / 10) % dur)).toFixed(2)}s`

  // Walking over through the corridor, facing the way it heads overall.
  const place = walking
    ? `<g><animateMotion path="${walkPath(m.fx!, m.fy!, m.x, m.y)}" dur="${WALK_S}s" begin="${(-walked).toFixed(2)}s" fill="freeze"/>`
    : `<g transform="translate(${m.x} ${m.y})">`
  const walkFacing = walking && m.fx! > m.x ? -1 : 1
  // Strolling about its spot, turning at each end.
  const stroll = dx
    ? `<animateTransform attributeName="transform" type="translate" values="${pace.values(dx)}" keyTimes="${pace.keyTimes}" dur="${dur}s" begin="${begin}" repeatCount="indefinite"/>`
    : ''
  const half = pace.keyTimes.split(';').length === 3 ? '0;0.5' : '0;0.45'
  const turn = dx
    ? `<animateTransform attributeName="transform" type="scale" values="1 1;-1 1" keyTimes="${half}" calcMode="discrete" dur="${dur}s" begin="${begin}" repeatCount="indefinite"/>`
    : ''

  const lying = `<g transform="translate(${-23 * DOG_SCALE} ${-20 * DOG_SCALE}) scale(${DOG_SCALE})" shape-rendering="crispEdges"><use href="#dogS"/></g>`
  const standing = `<g transform="translate(${-23 * DOG_SCALE} ${-22 * DOG_SCALE}) scale(${DOG_SCALE})" shape-rendering="crispEdges">${trotting(collar, walking || dx ? pace.trot : '')}</g>`
  const arrive = `${Math.max(0, WALK_S - walked).toFixed(2)}s`
  const sprite = asleep
    ? lying
    : liesDownOnArrival
      ? `<g>${standing}<set attributeName="opacity" to="0" begin="${arrive}" fill="freeze"/></g><g opacity="0">${lying}<set attributeName="opacity" to="1" begin="${arrive}" fill="freeze"/></g>`
      : standing

  const above =
    m.room === 'approval'
      ? `<text x="12" y="-26" font-size="13" font-weight="bold" fill="#a371f7" text-anchor="middle">?<animate attributeName="opacity" values="1;0.3;1" dur="1.2s" repeatCount="indefinite"/></text>`
      : m.room === 'trouble'
        ? `<text x="12" y="-26" font-size="14" font-weight="bold" fill="#f85149" text-anchor="middle">!<animate attributeName="opacity" values="1;0.2;1" dur="0.6s" repeatCount="indefinite"/></text>`
        : asleep || liesDownOnArrival
          ? `<text x="20" y="-10" font-size="11" fill="${GRAY}" opacity="0">z<animate attributeName="opacity" values="0;1;0" dur="2s" begin="${asleep ? '0s' : arrive}" repeatCount="indefinite"/></text>`
          : ''

  return [
    place,
    `<g>${stroll}`,
    asleep ? '' : `<ellipse cx="0" cy="4" rx="22" ry="2.2" fill="#000" opacity="0.18">${liesDownOnArrival ? `<set attributeName="opacity" to="0" begin="${arrive}" fill="freeze"/>` : ''}</ellipse>`,
    `<g transform="scale(${walkFacing} 1)">${turn}${sprite}</g>`,
    above,
    `<text x="0" y="${asleep ? 22 : 16}" font-size="10.5" text-anchor="middle" fill="${GRAY}">${esc(m.isMain ? 'Claude' : short(m.name))}</text>`,
    '</g></g>',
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
  // A big cushion to sleep on, a water bowl, a bookshelf against the wall, plants and a rug.
  return (
    `<rect x="16" y="40" width="120" height="44" rx="12" fill="#e9c46a" opacity="0.12"/>` +
    `<rect x="6" y="24" width="10" height="56" rx="1" fill="#7a5a3e"/>` +
    px(8, 28, 6, 10, '#d97757') + px(8, 40, 6, 9, '#58a6ff') + px(8, 51, 6, 12, '#3f8f4a') + px(8, 65, 6, 10, '#e3b341') +
    `<circle cx="158" cy="40" r="6" fill="#d97757"/><circle cx="158" cy="40" r="3.5" fill="#8fd0ff"/>` +
    `<rect x="${4}" y="${BED_Y}" width="${ROOM_W - 12}" height="22" rx="8" fill="#c98b8b"/>` +
    `<rect x="${8}" y="${BED_Y + 3}" width="${ROOM_W - 20}" height="9" rx="4" fill="#e0a8a8"/>` +
    plant(160, 140)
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
    cone(24, 134) + cone(150, 134) +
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
