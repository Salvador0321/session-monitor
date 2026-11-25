// The office: Claude and its agents as line figures in three rooms, walking
// from one to the next as their state changes.
import type { OfficeMember } from '../types'

export type Room = 'work' | 'wait' | 'done'

const ROOMS: { id: Room; label: string; x: number }[] = [
  { id: 'work', label: '作業部屋', x: 4 },
  { id: 'wait', label: '待合室', x: 124 },
  { id: 'done', label: 'おわり', x: 244 },
]
const ROOM_W = 112
const COLS = 3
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
  return { x: r.x + 20 + col * 36, y: 52 + row * 46 }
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

function figure(m: OfficeMember): string {
  const color = m.isMain ? MAIN_HEX : STATUS_HEX[m.status] ?? GRAY
  const faded = m.room === 'done' && !m.isMain ? ' opacity="0.55"' : ''
  // Typing at the desk: a small bob. Waiting: dots above the head.
  const busy =
    m.room === 'work' && m.fx === undefined
      ? '<animateTransform attributeName="transform" type="translate" values="0 0;0 -1.5;0 0" dur="0.7s" repeatCount="indefinite"/>'
      : ''
  const desk = m.room === 'work' ? `<path d="M-9 9h18" stroke="${GRAY}"/>` : ''
  const dots =
    m.room === 'wait'
      ? `<text x="7" y="-17" font-size="9" fill="${GRAY}" stroke="none">…<animate attributeName="opacity" values="0.2;1;0.2" dur="1.6s" repeatCount="indefinite"/></text>`
      : ''
  const mark = m.status === 'failed' ? `<path d="M5 -20l4 4m0 -4l-4 4" stroke="#f85149"/>` : ''
  // Walking: from the old seat to the new one, with steps on the way.
  const walk =
    m.fx !== undefined && m.fy !== undefined
      ? `<animateTransform attributeName="transform" type="translate" from="${m.fx} ${m.fy}" to="${m.x} ${m.y}" dur="1.4s" fill="freeze"/>`
      : ''
  const steps =
    m.fx !== undefined
      ? '<animateTransform attributeName="transform" type="translate" values="0 0;0 -2;0 0" dur="0.35s" repeatCount="4"/>'
      : ''
  return [
    `<g transform="translate(${m.x} ${m.y})"${faded}>${walk}`,
    `<g fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${steps}${busy}`,
    `<circle cx="0" cy="-12" r="4.5"/><path d="M0 -7.5V3M-6 -3l6 -2 6 2M0 3l-4 8M0 3l4 8"/>`,
    `${desk}${dots}${mark}</g>`,
    `<text x="0" y="22" font-size="8" text-anchor="middle" fill="${GRAY}">${esc(m.isMain ? 'Claude' : short(m.name))}</text>`,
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
