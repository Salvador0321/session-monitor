// The office: Claude and its agents as pixel dachshunds in three rooms (at
// work, on a break, on a problem), wandering about each room and walking to
// another as their state changes.
import type { OfficeMember } from '../types'

export type Room = 'work' | 'rest' | 'trouble'
export const ROOM_IDS: Room[] = ['work', 'rest', 'trouble']

const ROOMS: { id: Room; label: string; x: number }[] = [
  { id: 'work', label: '作業中', x: 4 },
  { id: 'rest', label: '休憩中', x: 124 },
  { id: 'trouble', label: '問題対応中', x: 244 },
]
const ROOM_W = 112
const PER_ROOM = 4
const FLOOR_Y = 50

const GRAY = '#8b919c'
const STATUS_HEX: Record<string, string> = {
  running: '#3fb950',
  pending: '#58a6ff',
  waiting: '#d29922',
  idle: '#d29922',
  completed: GRAY,
  killed: GRAY,
  failed: '#f85149',
}
const MAIN_HEX = '#d97757'

export function roomOf(status: string): Room {
  if (status === 'running' || status === 'pending') return 'work'
  if (status === 'failed') return 'trouble'
  return 'rest'
}

// Four spots on the floor of each room, two by two; each dog strolls about its own.
function slot(room: Room, i: number): { x: number; y: number } {
  const r = ROOMS.find(one => one.id === room)!
  return { x: r.x + 26 + (i % 2) * 50, y: 80 + Math.floor(i / 2) * 44 }
}

type Who = { id: string; name: string; status: string; isMain?: boolean }

export type Move = { fx: number; fy: number; x: number; y: number; at: number }
// How long a walk to another room stays in the drawing, so a redraw right after keeps it.
const WALK_MS = 2000
const WALK_S = 1.5

// Seats everyone, and gives each who changed spot since `prev` the spot it walks from.
export function layoutOffice(
  people: Who[],
  prev: Map<string, { x: number; y: number }>,
  moves: Map<string, Move>,
  now: number,
): OfficeMember[] {
  const byRoom: Record<Room, Who[]> = { work: [], rest: [], trouble: [] }
  for (const p of people) byRoom[roomOf(p.status)].push(p)
  const out: OfficeMember[] = []
  for (const room of ROOM_IDS) {
    // The main session first; in the break room the latest arrivals.
    const list = room === 'rest' ? [...byRoom[room].filter(p => p.isMain), ...byRoom[room].filter(p => !p.isMain).slice(-(PER_ROOM - 1))] : byRoom[room].slice(0, PER_ROOM)
    list.slice(0, PER_ROOM).forEach((p, i) => {
      const { x, y } = slot(room, i)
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

// ---- The dog: a long-haired chocolate dachshund in pixels, facing right, 24x13.
const DOG_PAL: Record<string, string> = {
  D: '#4a2b1f',
  B: '#7b4a32',
  L: '#a8754f',
  T: '#c9935f',
  E: '#8fa9cf',
  K: '#241612',
  N: '#2e2222',
  P: '#e3758c',
}
const DOG_BODY = [
  '................BBBB....',
  '...............BBBBBB...',
  '...............BBTBBBB..',
  'LL.............BBBEKBBB.',
  'LLL...........DBBBBBBBBN',
  '.LLBBBBBBBBBBBDDBBBBBTT.',
  '..BBBBLLBBBBCCDDBLB.....',
  '..BBBBBBBLLBBBDDBL......',
  '..LBBLLBBBBBBBDDBL......',
  '..LBBBBBBBBLLBDDBL......',
  '...LLBLLLBLLLLLDBL......',
]
const DOG_EAR_TIP = '................LL......'
const DOG_LEGS_A = ['....BB.......BB.........', '....DD.......DD.........']
const DOG_LEGS_B = ['...B..B.....B..B........', '...D..D.....D..D........']
const DOG_TONGUE = [
  [5, 21],
  [5, 22],
  [4, 22],
]
const DOG_SCALE = 1.4

function pixels(rows: string[], top: number, collar: string, swap: Record<string, string> = {}): string {
  let out = ''
  rows.forEach((row, y) => {
    Array.from(row).forEach((ch, x) => {
      if (ch === '.') return
      const c = swap[ch] ?? ch
      const fill = c === 'C' ? collar : DOG_PAL[c]
      out += `<rect x="${x}" y="${y + top}" width="1" height="1" fill="${fill}"/>`
    })
  })
  return out
}

// Two leg frames swapped as it trots; `still` stands it on the first.
function legs(collar: string, trot: string): string {
  if (!trot) return pixels(DOG_LEGS_A, 11, collar)
  return (
    `<g>${pixels(DOG_LEGS_A, 11, collar)}<animate attributeName="opacity" values="1;0" dur="${trot}" calcMode="discrete" repeatCount="indefinite"/></g>` +
    `<g opacity="0">${pixels(DOG_LEGS_B, 11, collar)}<animate attributeName="opacity" values="0;1" dur="${trot}" calcMode="discrete" repeatCount="indefinite"/></g>`
  )
}

// How each room moves its dogs about: a stroll out and back, with stops.
type Pace = { dx: number; dur: number; keyTimes: string; values: (dx: number) => string; trot: string }
const PACES: Record<Room, Pace> = {
  // Desk to desk: walk over, work a while, walk back, work again.
  work: { dx: 26, dur: 9, keyTimes: '0;0.15;0.5;0.65;1', values: dx => `0 0;${dx} 0;${dx} 0;0 0;0 0`, trot: '0.3s' },
  // An easy stroll.
  rest: { dx: 30, dur: 12, keyTimes: '0;0.4;0.5;0.9;1', values: dx => `0 0;${dx} 0;${dx} 0;0 0;0 0`, trot: '0.45s' },
  // Back and forth in a hurry.
  trouble: { dx: 34, dur: 2.2, keyTimes: '0;0.5;1', values: dx => `0 0;${dx} 0;0 0`, trot: '0.18s' },
}

function figure(m: OfficeMember): string {
  const collar = m.isMain ? MAIN_HEX : STATUS_HEX[m.status] ?? GRAY
  const walking = m.fx !== undefined && m.fy !== undefined
  const asleep = m.status === 'completed' || m.status === 'killed'
  const faded = asleep && !m.isMain ? ' opacity="0.6"' : ''
  const pace = PACES[m.room]
  const begin = walking ? `${WALK_S}s` : `${(seed(m.id) % 20) / 10}s`
  const dx = asleep ? 0 : pace.dx
  const dur = pace.dur + (seed(m.id) % 5) / 2

  // Walking over from the room it was in, facing the way it goes.
  const walk = walking
    ? `<animateTransform attributeName="transform" type="translate" from="${m.fx} ${m.fy}" to="${m.x} ${m.y}" dur="${WALK_S}s" fill="freeze"/>`
    : ''
  const walkFacing = walking && m.fx! > m.x ? -1 : 1
  // Strolling about its spot, turning at each end.
  const stroll = dx
    ? `<animateTransform attributeName="transform" type="translate" values="${pace.values(dx)}" keyTimes="${pace.keyTimes}" dur="${dur}s" begin="${begin}" repeatCount="indefinite"/>`
    : ''
  const half = pace.keyTimes.split(';').length === 3 ? '0;0.5' : '0;0.45'
  const turn = dx
    ? `<animateTransform attributeName="transform" type="scale" values="1 1;-1 1" keyTimes="${half}" calcMode="discrete" dur="${dur}s" begin="${begin}" repeatCount="indefinite"/>`
    : ''

  let body: string
  if (asleep) {
    body = pixels(DOG_BODY, 2, collar, { E: 'K' })
  } else {
    body = pixels(DOG_BODY, 0, collar) + pixels([DOG_EAR_TIP], 11, collar) + legs(collar, walking || dx ? pace.trot : '')
  }
  const lick =
    m.room === 'work'
      ? `<g opacity="0">${DOG_TONGUE.map(([y, x]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${DOG_PAL.P}"/>`).join('')}<animate attributeName="opacity" values="0;0;1;1;0" keyTimes="0;0.6;0.65;0.85;0.9" dur="2.4s" repeatCount="indefinite"/></g>`
      : ''
  const sprite = `<g transform="translate(${-12 * DOG_SCALE} ${-9 * DOG_SCALE}) scale(${DOG_SCALE})" shape-rendering="crispEdges">${body}${lick}</g>`

  const above =
    m.room === 'trouble'
      ? `<text x="0" y="-16" font-size="11" font-weight="bold" fill="#f85149" text-anchor="middle">!<animate attributeName="opacity" values="1;0.2;1" dur="0.6s" repeatCount="indefinite"/></text>`
      : asleep
        ? `<text x="8" y="-6" font-size="8" fill="${GRAY}">z<animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite"/></text>`
        : m.status === 'waiting' || m.status === 'idle'
          ? `<text x="8" y="-14" font-size="9" fill="${GRAY}">…<animate attributeName="opacity" values="0.2;1;0.2" dur="1.6s" repeatCount="indefinite"/></text>`
          : ''

  return [
    `<g transform="translate(${m.x} ${m.y})"${faded}>${walk}`,
    `<g>${stroll}`,
    `<ellipse cx="0" cy="${asleep ? 5 : 6}" rx="12" ry="1.8" fill="#000" opacity="0.18"/>`,
    `<g transform="scale(${walkFacing} 1)">${turn}${sprite}</g>`,
    above,
    `<text x="0" y="16" font-size="7.5" text-anchor="middle" fill="${GRAY}">${esc(m.isMain ? 'Claude' : short(m.name))}</text>`,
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
  const clock = `<circle cx="${x + 100}" cy="30" r="5" fill="#f3efe6" stroke="${GRAY}" stroke-width="1"/>` + px(x + 99.5, 26.5, 1, 4, '#333') + px(x + 100, 29.5, 3, 1, '#333')
  return desk(8, '2.2s') + desk(58, '2.9s') + clock + plant(x + 95, FLOOR_Y - 14)
}

function restRoom(x: number): string {
  // A window with sky, a cushion, a bowl and a plant like the ones in the photos.
  const window =
    px(x + 38, 24, 34, 18, '#cfe8ff') +
    px(x + 38, 24, 34, 1, '#a9b4bf') +
    px(x + 38, 41, 34, 1, '#a9b4bf') +
    px(x + 38, 24, 1, 18, '#a9b4bf') +
    px(x + 71, 24, 1, 18, '#a9b4bf') +
    px(x + 54.5, 24, 1, 18, '#a9b4bf') +
    `<rect x="${x + 42}" y="29" width="7" height="2" fill="#fff" opacity="0.9"><animate attributeName="x" values="${x + 40};${x + 46};${x + 40}" dur="14s" repeatCount="indefinite"/></rect>`
  const cushion =
    `<rect x="${x + 8}" y="${FLOOR_Y - 6}" width="26" height="8" rx="3" fill="#c98b8b"/>` +
    `<rect x="${x + 10}" y="${FLOOR_Y - 5}" width="22" height="3" rx="1.5" fill="#e0a8a8"/>`
  const bowl = px(x + 84, FLOOR_Y - 2, 10, 3, '#d97757') + px(x + 85, FLOOR_Y - 3, 8, 1, '#8a5a3a')
  return window + cushion + bowl + plant(x + 98, FLOOR_Y - 14)
}

function troubleRoom(x: number): string {
  const sign =
    `<path d="M${x + 18} 24 L${x + 28} 42 L${x + 8} 42 Z" fill="#f2c744" stroke="#8a6d1d" stroke-width="1"/>` +
    px(x + 17, 30, 2, 6, '#3a2f12') +
    px(x + 17, 38, 2, 2, '#3a2f12')
  const lamp =
    px(x + 52, 30, 12, 3, '#555') +
    `<rect x="${x + 54}" y="22" width="8" height="8" rx="2" fill="#f85149"><animate attributeName="opacity" values="1;0.25;1" dur="0.8s" repeatCount="indefinite"/></rect>`
  const toolbox =
    px(x + 80, FLOOR_Y - 8, 20, 9, '#d6453b') +
    px(x + 80, FLOOR_Y - 5, 20, 1, '#a8322a') +
    px(x + 86, FLOOR_Y - 11, 8, 1, '#555') +
    px(x + 86, FLOOR_Y - 11, 1, 3, '#555') +
    px(x + 93, FLOOR_Y - 11, 1, 3, '#555')
  const hazard = Array.from({ length: 7 }, (_, i) => px(x + 6 + i * 14, 144, 7, 3, '#f2c744', ' opacity="0.7"')).join('')
  return sign + lamp + toolbox + hazard
}

const FURNISH: Record<Room, (x: number) => string> = { work: workRoom, rest: restRoom, trouble: troubleRoom }

export function officeSvg(members: OfficeMember[], counts: Record<Room, number>): string {
  const rooms = ROOMS.map(r => {
    const extra = counts[r.id] - members.filter(m => m.room === r.id).length
    return [
      `<rect x="${r.x}" y="4" width="${ROOM_W}" height="146" rx="8" fill="none" stroke="${GRAY}" stroke-opacity="0.45"/>`,
      `<line x1="${r.x + 1}" y1="${FLOOR_Y + 1}" x2="${r.x + ROOM_W - 1}" y2="${FLOOR_Y + 1}" stroke="${GRAY}" stroke-opacity="0.3"/>`,
      `<text x="${r.x + 8}" y="16" font-size="9" fill="${GRAY}">${r.label}</text>`,
      `<text x="${r.x + ROOM_W - 8}" y="16" font-size="9" fill="${GRAY}" text-anchor="end">${counts[r.id]}</text>`,
      `<g shape-rendering="crispEdges">${FURNISH[r.id](r.x)}</g>`,
      extra > 0 ? `<text x="${r.x + ROOM_W - 8}" y="140" font-size="7.5" fill="${GRAY}" text-anchor="end">ほか${extra}</text>` : '',
    ].join('')
  }).join('')
  const people = members.map(m => figure(m)).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 154" font-family="sans-serif">${rooms}${people}</svg>`
}
