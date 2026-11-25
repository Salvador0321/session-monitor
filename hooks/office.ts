// The office: Claude and its agents as pixel dachshunds in three rooms, walking
// from one to the next as their state changes.
import type { OfficeMember } from '../types'

export type Room = 'work' | 'wait' | 'done'

const ROOMS: { id: Room; label: string; x: number }[] = [
  { id: 'work', label: '作業部屋', x: 4 },
  { id: 'wait', label: '待合室', x: 124 },
  { id: 'done', label: 'おわり', x: 244 },
]
const ROOM_W = 112
const COLS = 2
const ROWS = 2
const PER_ROOM = COLS * ROWS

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
  if (status === 'waiting' || status === 'idle') return 'wait'
  return 'done'
}

function slot(room: Room, i: number): { x: number; y: number } {
  const r = ROOMS.find(one => one.id === room)!
  const col = i % COLS
  const row = Math.floor(i / COLS) % ROWS
  return { x: r.x + 30 + col * 52, y: 58 + row * 54 }
}

type Who = { id: string; name: string; status: string; isMain?: boolean }

// Seats everyone, and gives each who changed seat since `prev` the seat it
// walks from.
export type Move = { fx: number; fy: number; x: number; y: number; at: number }
// How long a walk stays in the drawing, so a redraw right after keeps it.
const WALK_MS = 2000

export function layoutOffice(
  people: Who[],
  prev: Map<string, { x: number; y: number }>,
  moves: Map<string, Move>,
  now: number,
): OfficeMember[] {
  const byRoom: Record<Room, Who[]> = { work: [], wait: [], done: [] }
  for (const p of people) byRoom[roomOf(p.status)].push(p)
  const out: OfficeMember[] = []
  for (const room of ['work', 'wait', 'done'] as Room[]) {
    // The main session first, then the newest last; finished ones keep only the latest.
    const list = room === 'done' ? byRoom[room].slice(-PER_ROOM) : byRoom[room].slice(0, PER_ROOM)
    list.forEach((p, i) => {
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

// The dog: a long-haired chocolate dachshund in pixels, facing right, 24x13.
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
const DOG_SCALE = 1.7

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

function figure(m: OfficeMember): string {
  const collar = m.isMain ? MAIN_HEX : STATUS_HEX[m.status] ?? GRAY
  const walking = m.fx !== undefined && m.fy !== undefined
  const resting = m.room === 'done' && !walking
  const faded = resting && !m.isMain ? ' opacity="0.6"' : ''
  // Facing the way it walks: flipped when heading left.
  const flip = walking && m.fx! > m.x ? ' transform="translate(24 0) scale(-1 1)"' : ''

  let body: string
  if (resting) {
    // Lying down, eyes closed.
    body = pixels(DOG_BODY, 2, collar, { E: 'K' })
  } else if (walking) {
    // Two leg frames, swapped as it trots.
    body =
      pixels(DOG_BODY, 0, collar) +
      pixels([DOG_EAR_TIP], 11, collar) +
      `<g>${pixels(DOG_LEGS_A, 11, collar)}<animate attributeName="opacity" values="1;0" dur="0.3s" calcMode="discrete" repeatCount="5" fill="freeze"/></g>` +
      `<g opacity="0">${pixels(DOG_LEGS_B, 11, collar)}<animate attributeName="opacity" values="0;1" dur="0.3s" calcMode="discrete" repeatCount="5"/></g>`
  } else {
    body = pixels(DOG_BODY, 0, collar) + pixels([DOG_EAR_TIP], 11, collar) + pixels(DOG_LEGS_A, 11, collar)
  }
  // At work: a lick now and then, as in the photo, and a small bob.
  const lick =
    m.room === 'work' && !walking
      ? `<g opacity="0">${DOG_TONGUE.map(([y, x]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${DOG_PAL.P}"/>`).join('')}<animate attributeName="opacity" values="0;0;1;1;0" keyTimes="0;0.6;0.65;0.85;0.9" dur="2.4s" repeatCount="indefinite"/></g>`
      : ''
  const bob =
    m.room === 'work' && !walking
      ? '<animateTransform attributeName="transform" type="translate" values="0 0;0 -0.6;0 0" dur="0.8s" repeatCount="indefinite"/>'
      : ''
  const dots =
    m.room === 'wait' && !walking
      ? `<text x="13" y="-18" font-size="10" fill="${GRAY}">…<animate attributeName="opacity" values="0.2;1;0.2" dur="1.6s" repeatCount="indefinite"/></text>`
      : ''
  const zz =
    resting && m.status !== 'failed'
      ? `<text x="13" y="-8" font-size="9" fill="${GRAY}">z<animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite"/></text>`
      : ''
  const mark = m.status === 'failed' ? `<path d="M13 -16l4 4m0 -4l-4 4" stroke="#f85149" stroke-width="1.4" fill="none"/>` : ''
  const walk = walking
    ? `<animateTransform attributeName="transform" type="translate" from="${m.fx} ${m.fy}" to="${m.x} ${m.y}" dur="1.5s" fill="freeze"/>`
    : ''
  const sprite = `<g transform="translate(${-12 * DOG_SCALE} ${-9 * DOG_SCALE}) scale(${DOG_SCALE})" shape-rendering="crispEdges"><g${flip}><g>${bob}${body}${lick}</g></g></g>`
  return [
    `<g transform="translate(${m.x} ${m.y})"${faded}>${walk}`,
    `<ellipse cx="0" cy="${resting ? 6.5 : 7}" rx="15" ry="2" fill="#000" opacity="0.18"/>`,
    sprite,
    dots,
    zz,
    mark,
    `<text x="0" y="19" font-size="8" text-anchor="middle" fill="${GRAY}">${esc(m.isMain ? 'Claude' : short(m.name))}</text>`,
    '</g>',
  ].join('')
}

export function officeSvg(members: OfficeMember[], counts: Record<Room, number>): string {
  const rooms = ROOMS.map(r => {
    const extra = counts[r.id] - members.filter(m => m.room === r.id).length
    return [
      `<rect x="${r.x}" y="4" width="${ROOM_W}" height="142" rx="8" fill="none" stroke="${GRAY}" stroke-opacity="0.45"/>`,
      `<text x="${r.x + 10}" y="20" font-size="9" fill="${GRAY}">${r.label}</text>`,
      `<text x="${r.x + ROOM_W - 10}" y="20" font-size="9" fill="${GRAY}" text-anchor="end">${counts[r.id]}</text>`,
      extra > 0 ? `<text x="${r.x + ROOM_W / 2}" y="140" font-size="8" fill="${GRAY}" text-anchor="middle">ほか${extra}</text>` : '',
    ].join('')
  }).join('')
  const people = members.map(m => figure(m)).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 150" font-family="sans-serif">${rooms}${people}</svg>`
}
