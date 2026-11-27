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
const FLOOR_Y = 50
// The inner walls, and a door in each between two neighbouring rooms.
const WALL_X = 180
const WALL_Y = 154
const DOOR_W = 24
type Door = { a: Room; b: Room; x: number; y: number; isVertical: boolean }
const DOORS: Door[] = [
  { a: 'work', b: 'approval', x: WALL_X, y: 118, isVertical: true },
  { a: 'rest', b: 'trouble', x: WALL_X, y: 268, isVertical: true },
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
): OfficeMember[] {
  const byRoom: Record<Room, Who[]> = { work: [], approval: [], rest: [], trouble: [] }
  for (const p of people) byRoom[roomOf(p.status)].push(p)
  const out: OfficeMember[] = []
  const seated: { p: Who; room: Room; at: { x: number; y: number } }[] = []
  for (const room of ROOM_IDS) {
    if (room === 'rest') {
      // Everyone here sleeps on the cushion: the main session first, then the latest.
      ;[...byRoom.rest.filter(p => p.isMain), ...byRoom.rest.filter(p => !p.isMain).reverse()]
        .slice(0, BED_SPOTS)
        .forEach((p, j) => seated.push({ p, room, at: bedSpot(j) }))
      continue
    }
    byRoom[room].slice(0, PER_ROOM).forEach((p, i) => seated.push({ p, room, at: slot(room, i) }))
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
        ...(walking ? { fx: walking.fx, fy: walking.fy } : {}),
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
// legs, a feathered tail and a starry diaper. Facing right, 46x27, built from shapes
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
  '...OFFUUUUUBSBBBBBBBBBBBFEEFEEETTTTTOOPPPO....',
  '...OUUUUUUUSUBBBBBBBBBBBFEFEEEBTTTTTO.OOO.....',
  '...OUUSUUUUUUBBBBBBBBBBBBBFEEBBTTTTTO.........',
  '..OUUUUUUUUUUUBBBBBBBBBBBBBECCCCCTTTO.........',
  '..OUUUUUUUSUUUBBBBBBBBBBBBBBBBBBBTOO..........',
  '..OUUUUUUUUUUUBBBBBBBBBBBBBBBBBBBO............',
  '...OUUUSUUUUUBBBBBBBBBBBBBBBBBBBO.............',
  '...OUUUUUUUUUBBBBBBBBBBBBBBBBBBBBO............',
  '....OOUUUUUBOOOOOOOOOOOOOOOOOBBBBO............',
  '......OOBBBBO...............OBBBBO............',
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
  '...OFFUUUUUBSBBBBBBBBBBBFEEFEEETTTTTOOPPPO....',
  '...OUUUUUUUSUBBBBBBBBBBBFEFEEEBTTTTTO.OOO.....',
  '...OUUSUUUUUUBBBBBBBBBBBBBFEEBBTTTTTO.........',
  '..OUUUUUUUUUUUBBBBBBBBBBBBBECCCCCTTTO.........',
  '..OUUUUUUUSUUUBBBBBBBBBBBBBBBBBBBTOO..........',
  '..OUUUUUUUUUUUBBBBBBBBBBBBBBBBBBBO............',
  '...OUUUSUUUUUBBBBBBBBBBBBBBBBBBBBBO...........',
  '...OUUUUUUUUUBBBBBBBBBBBBBBBBBOBBBBO..........',
  '....OOUUUUUOOOOOOOOOOOOOOOOOOOOBBBBO..........',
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
  'FFFFFFUUUUUBSBBBBBBBBBBBEFEEEEEBBBBBTTTTTTTO..',
  'OOOOUUUUUUUSUBBBBBBBBBBBBFEFEEBBBBBBBTTTTTO...',
  '...OUUSUUUUUUBBBBBBBBBBBFEEFEEBBBBOOOOOOOO....',
  '..OUUUUUUUUUUUBBBBBBBBBBFBFEBBBBBBO...........',
  '..OUUUUUUUSUUUBBBBBBBBBBBBFBBBBBBOOOOOOO......',
  '...OUUUUUUUUUBBBBBBBBBBBBBBBBBBBBOTTTTTTO.....',
  '...OUUUSUUUUUBBBBBBBBBBBBBBBBBBBOOTTTTTTO.....',
  '....OOUUUUUBBBBBBBBBBBBBBBBBBBOO..OOOOOO......',
  '......OOOOOOOOOOOOOOOOOOOOOOOO................',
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
  if (d.isVertical) return ` L${d.x + sign * 12} ${d.y} L${d.x - sign * 12} ${d.y}`
  const lowerFloor = d.y + FLOOR_Y + 8
  const steps = [WALL_Y - 12, WALL_Y + 6, lowerFloor]
  return (sign < 0 ? steps : [...steps].reverse()).map(y => ` L${d.x} ${y}`).join('')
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

function figure(m: OfficeMember): string {
  const collar = m.isMain ? MAIN_HEX : STATUS_HEX[m.status] ?? GRAY
  const walking = m.fx !== undefined && m.fy !== undefined
  const asleep = m.room === 'rest' && !walking
  const pace = PACES[m.room]
  const begin = walking ? `${WALK_S}s` : `${(seed(m.id) % 20) / 10}s`
  const dx = asleep ? 0 : pace.dx
  const dur = pace.dur + (seed(m.id) % 5) / 2

  // Walking over through the corridor, facing the way it heads overall.
  const place = walking
    ? `<g><animateMotion path="${walkPath(m.fx!, m.fy!, m.x, m.y)}" dur="${WALK_S}s" fill="freeze"/>`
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

  const sprite = asleep
    ? `<g transform="translate(${-23 * DOG_SCALE} ${-20 * DOG_SCALE}) scale(${DOG_SCALE})" shape-rendering="crispEdges"><use href="#dogS"/></g>`
    : `<g transform="translate(${-23 * DOG_SCALE} ${-22 * DOG_SCALE}) scale(${DOG_SCALE})" shape-rendering="crispEdges">${trotting(collar, walking || dx ? pace.trot : '')}</g>`

  const above =
    m.room === 'approval'
      ? `<text x="12" y="-26" font-size="13" font-weight="bold" fill="#a371f7" text-anchor="middle">?<animate attributeName="opacity" values="1;0.3;1" dur="1.2s" repeatCount="indefinite"/></text>`
      : m.room === 'trouble'
        ? `<text x="12" y="-26" font-size="14" font-weight="bold" fill="#f85149" text-anchor="middle">!<animate attributeName="opacity" values="1;0.2;1" dur="0.6s" repeatCount="indefinite"/></text>`
        : asleep
          ? `<text x="20" y="-10" font-size="11" fill="${GRAY}">z<animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite"/></text>`
          : ''

  return [
    place,
    `<g>${stroll}`,
    asleep ? '' : `<ellipse cx="0" cy="4" rx="22" ry="2.2" fill="#000" opacity="0.18"/>`,
    `<g transform="scale(${walkFacing} 1)">${turn}${sprite}</g>`,
    above,
    `<text x="0" y="${asleep ? 22 : 16}" font-size="10.5" text-anchor="middle" fill="${GRAY}">${esc(m.isMain ? 'Claude' : short(m.name))}</text>`,
    '</g></g>',
  ].join('')
}

// ---- Each room's furnishings, in the same pixel style.
function px(x: number, y: number, w: number, h: number, fill: string, extra = ''): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${extra}/>`
}

function plant(x: number, y: number): string {
  return (
    px(x + 2, y + 8, 6, 6, '#b5651d') +
    px(x + 1, y + 7, 8, 2, '#c97a32') +
    px(x + 4, y + 1, 2, 7, '#3f8f4a') +
    px(x + 1, y + 2, 3, 3, '#5fb36a') +
    px(x + 6, y, 3, 3, '#5fb36a') +
    px(x + 5, y + 4, 4, 2, '#4caf50') +
    px(x, y + 5, 4, 2, '#4caf50')
  )
}

function workRoom(x: number): string {
  const desk = (dx: number, blinkDur: string) =>
    px(x + dx, FLOOR_Y - 4, 30, 3, '#9a7350') +
    px(x + dx + 2, FLOOR_Y - 1, 2, 6, '#7a5a3e') +
    px(x + dx + 26, FLOOR_Y - 1, 2, 6, '#7a5a3e') +
    px(x + dx + 8, FLOOR_Y - 17, 14, 11, '#2b2f36') +
    `<rect x="${x + dx + 9}" y="${FLOOR_Y - 16}" width="12" height="8" fill="#58a6ff"><animate attributeName="opacity" values="0.75;1;0.8;1" dur="${blinkDur}" repeatCount="indefinite"/></rect>` +
    px(x + dx + 10, FLOOR_Y - 14, 6, 1, '#cfe3ff') +
    px(x + dx + 10, FLOOR_Y - 12, 8, 1, '#cfe3ff') +
    px(x + dx + 13, FLOOR_Y - 6, 4, 2, '#2b2f36')
  // A wall clock.
  const clock = `<circle cx="${x + 100 + WIDE}" cy="30" r="5" fill="#f3efe6" stroke="${GRAY}" stroke-width="1"/>` + px(x + 99.5 + WIDE, 26.5, 1, 4, '#333') + px(x + 100 + WIDE, 29.5, 3, 1, '#333')
  return desk(12, '2.2s') + desk(70 + WIDE / 2, '2.9s') + clock + plant(x + 95 + WIDE, FLOOR_Y - 14)
}

function restRoom(x: number): string {
  // A window with sky, a cushion, a bowl and a plant like the ones in the photos.
  const window =
    px(x + 46 + WIDE / 2, 26, 20, 12, '#cfe8ff') +
    px(x + 46 + WIDE / 2, 26, 20, 1, '#a9b4bf') +
    px(x + 46 + WIDE / 2, 37, 20, 1, '#a9b4bf') +
    px(x + 46 + WIDE / 2, 26, 1, 12, '#a9b4bf') +
    px(x + 65 + WIDE / 2, 26, 1, 12, '#a9b4bf') +
    px(x + 55.5 + WIDE / 2, 26, 1, 12, '#a9b4bf') +
    `<rect x="${x + 48 + WIDE / 2}" y="29" width="5" height="2" fill="#fff" opacity="0.9"><animate attributeName="x" values="${x + 48 + WIDE / 2};${x + 52 + WIDE / 2};${x + 48 + WIDE / 2}" dur="14s" repeatCount="indefinite"/></rect>`
  const shelf =
    px(x + 8, FLOOR_Y - 14, 22, 2, '#9a7350') +
    px(x + 10, FLOOR_Y - 20, 4, 6, '#d97757') +
    px(x + 15, FLOOR_Y - 19, 3, 5, '#58a6ff') +
    px(x + 19, FLOOR_Y - 21, 4, 7, '#3f8f4a') +
    px(x + 8, FLOOR_Y - 2, 22, 3, '#7a5a3e')
  const cushion =
    `<rect x="${x + 4}" y="${BED_Y}" width="${104 + WIDE}" height="20" rx="7" fill="#c98b8b"/>` +
    `<rect x="${x + 7}" y="${BED_Y + 2}" width="${98 + WIDE}" height="8" rx="4" fill="#e0a8a8"/>` +
    px(x + 4 + (104 + WIDE) / 3, BED_Y + 1, 1, 18, '#b57878', ' opacity="0.6"') +
    px(x + 4 + ((104 + WIDE) * 2) / 3, BED_Y + 1, 1, 18, '#b57878', ' opacity="0.6"')
  const bowl = px(x + 102, FLOOR_Y - 2, 10, 3, '#d97757') + px(x + 103, FLOOR_Y - 3, 8, 1, '#8a5a3a')
  return window + shelf + cushion + bowl + plant(x + 160, FLOOR_Y - 14)
}

function troubleRoom(x: number): string {
  const sign =
    `<path d="M${x + 18} 24 L${x + 28} 42 L${x + 8} 42 Z" fill="#f2c744" stroke="#8a6d1d" stroke-width="1"/>` +
    px(x + 17, 30, 2, 6, '#3a2f12') +
    px(x + 17, 38, 2, 2, '#3a2f12')
  const lamp =
    px(x + 52 + WIDE / 2, 30, 12, 3, '#555') +
    `<rect x="${x + 54 + WIDE / 2}" y="22" width="8" height="8" rx="2" fill="#f85149"><animate attributeName="opacity" values="1;0.25;1" dur="0.8s" repeatCount="indefinite"/></rect>`
  const toolbox =
    px(x + 92, FLOOR_Y - 8, 20, 9, '#d6453b') +
    px(x + 92, FLOOR_Y - 5, 20, 1, '#a8322a') +
    px(x + 98, FLOOR_Y - 11, 8, 1, '#555') +
    px(x + 98, FLOOR_Y - 11, 1, 3, '#555') +
    px(x + 105, FLOOR_Y - 11, 1, 3, '#555')
  const hazard = Array.from({ length: Math.floor((ROOM_W - 10) / 14) }, (_, i) => px(x + 6 + i * 14, 146, 7, 2, '#f2c744', ' opacity="0.7"')).join('')
  return sign + lamp + toolbox + hazard
}

function approvalRoom(x: number): string {
  // A reception counter with a bell that rings now and then, a call lamp, a
  // notice on the wall and a bench to wait on.
  const counter =
    px(x + 6, FLOOR_Y - 12, 34, 13, '#9a7350') +
    px(x + 6, FLOOR_Y - 13, 34, 2, '#b88b62') +
    px(x + 9, FLOOR_Y - 9, 28, 1, '#7a5a3e')
  const bell =
    `<g transform="translate(${x + 23} ${FLOOR_Y - 13})"><g>` +
    `<path d="M-4 0 A4 4 0 0 1 4 0 Z" fill="#e3b341"/>` +
    px(-0.5, -6, 1, 2, '#c7972a') +
    px(-5, 0, 10, 1, '#c7972a') +
    `<animateTransform attributeName="transform" type="rotate" values="0;-14;12;-8;0;0" keyTimes="0;0.04;0.08;0.12;0.16;1" dur="3s" repeatCount="indefinite"/></g></g>`
  const lamp =
    px(x + 52 + WIDE / 2, 30, 12, 3, '#555') +
    `<rect x="${x + 54 + WIDE / 2}" y="22" width="8" height="8" rx="2" fill="#a371f7"><animate attributeName="opacity" values="1;0.35;1" dur="1.4s" repeatCount="indefinite"/></rect>`
  const notice =
    px(x + 76 + WIDE, 22, 16, 20, '#f3efe6') +
    px(x + 76 + WIDE, 22, 16, 1, '#a9b4bf') +
    px(x + 79 + WIDE, 26, 10, 1, '#8b919c') +
    px(x + 79 + WIDE, 29, 8, 1, '#8b919c') +
    px(x + 79 + WIDE, 32, 10, 1, '#8b919c') +
    px(x + 82 + WIDE, 36, 4, 4, '#a371f7')
  const bench =
    px(x + 66 + WIDE / 2, FLOOR_Y - 6, 38 + WIDE / 2, 3, '#7a5a3e') +
    px(x + 68 + WIDE / 2, FLOOR_Y - 3, 2, 4, '#5e4430') +
    px(x + 100 + WIDE, FLOOR_Y - 3, 2, 4, '#5e4430')
  return counter + bell + lamp + notice + bench
}

const FURNISH: Record<Room, (x: number) => string> = { work: workRoom, approval: approvalRoom, rest: restRoom, trouble: troubleRoom }

// The line where the back wall meets the floor, open where a door comes in from above.
function floorLine(r: (typeof ROOMS)[number]): string {
  const cuts = DOORS.filter(d => !d.isVertical && d.y <= r.y + 4 && d.x > r.x && d.x < r.x + ROOM_W).map(d => d.x - r.x)
  const segs: [number, number][] = []
  let at = 2
  for (const c of cuts.sort((a, b) => a - b)) {
    segs.push([at, c - DOOR_W / 2])
    at = c + DOOR_W / 2
  }
  segs.push([at, ROOM_W - 2])
  return segs.map(([a, b]) => `<line x1="${a}" y1="${FLOOR_Y + 1}" x2="${b}" y2="${FLOOR_Y + 1}" stroke="${GRAY}" stroke-opacity="0.3"/>`).join('')
}

export function officeSvg(members: OfficeMember[], counts: Record<Room, number>): string {
  const rooms = ROOMS.map(r => {
    const extra = counts[r.id] - members.filter(m => m.room === r.id).length
    return [
      `<g transform="translate(${r.x} ${r.y})">`,
      floorLine(r),
      `<text x="9" y="18" font-size="11" fill="${GRAY}">${r.label}</text>`,
      `<text x="${ROOM_W - 9}" y="18" font-size="11" fill="${GRAY}" text-anchor="end">${counts[r.id]}</text>`,
      `<g shape-rendering="crispEdges">${FURNISH[r.id](0)}</g>`,
      extra > 0 ? `<text x="${ROOM_W - 9}" y="144" font-size="9" fill="${GRAY}" text-anchor="end">ほか${extra}</text>` : '',
      '</g>',
    ].join('')
  }).join('')
  // The house: its outer wall, the inner walls with a gap for each door, and the doors' jambs.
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
  const wall = `stroke="${GRAY}" stroke-opacity="0.7" stroke-width="2"`
  const house =
    `<rect x="4" y="4" width="352" height="300" rx="10" fill="none" ${wall}/>` +
    wallSegments(4, 304, gaps(true)).map(([a, b]) => `<line x1="${WALL_X}" y1="${a}" x2="${WALL_X}" y2="${b}" ${wall}/>`).join('') +
    wallSegments(4, 356, gaps(false)).map(([a, b]) => `<line x1="${a}" y1="${WALL_Y}" x2="${b}" y2="${WALL_Y}" ${wall}/>`).join('') +
    DOORS.map(d =>
      d.isVertical
        ? `<rect x="${d.x - 3}" y="${d.y - DOOR_W / 2 - 2}" width="6" height="3" fill="#9a7350"/><rect x="${d.x - 3}" y="${d.y + DOOR_W / 2 - 1}" width="6" height="3" fill="#9a7350"/>`
        : `<rect x="${d.x - DOOR_W / 2}" y="${d.y - 2}" width="${DOOR_W}" height="4" fill="#9a7350" opacity="0.8"/>`,
    ).join('')
  const people = members.map(m => figure(m)).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 308" font-family="sans-serif"><defs>${DOG_DEFS}</defs>${rooms}${house}${people}</svg>`
}
