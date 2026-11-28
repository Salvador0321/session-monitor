import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import { layoutOffice, officeSvg, roomOf } from './office'
import type { Track } from './office'
import type { OfficeMember, AgentRowData, CacheInfo, PlanWindow, Snapshot, TurnDelta, TurnRecord } from '../types'

const PANE = 'session-monitor'
const TITLE = 'セッションモニター'
const MCP_SERVER = 'ccd_session_mgmt'
const TICK_MS = 5000
// Desktop-app MCP call (plan limits) every Nth tick.
const MCP_EVERY = 3
const HISTORY = 12
const PLAN_ALERTS = [80, 90]
const CONTEXT_ALERT = 85

const snap = atom({ plugin: 'session-monitor', key: 'snap' } as const, null, {
  shape: 'snap-7',
})

const detailOpen = atom({ plugin: 'session-monitor', key: 'detailOpen' } as const, false)
// Two frames for the office: a new drawing loads in the hidden one, which is shown once
// it has had time to load, so a change never flashes an empty frame.
const officeShow = atom({ plugin: 'session-monitor', key: 'officeShow' } as const, 'a')
const OFFICE_SWAP_MS = 800
type OfficeScene = { office: OfficeMember[]; counts: { work: number; approval: number; rest: number; trouble: number }; at: number }
const officeSlots: { a?: OfficeScene; b?: OfficeScene } = {}
let officeSlotShown: 'a' | 'b' = 'a'
let officeSwap: { cancel: () => void } | undefined
// Each turn's spend, matched to its duration line in the transcript.
const turns = atom({ plugin: 'session-monitor', key: 'turns' } as const, [], { shape: 'turns-1' })

let stopTimer: (() => void) | undefined
let ticks = 0
let lastMcp: Pick<Snapshot, 'planName' | 'planWindows' | 'planSource'> = { planWindows: [] }
let mcpError: string | undefined
// Kept by the turn hooks; a reload starts them over.
let turnBase: { usd: number; fiveHour?: number } | undefined
let lastTurn: TurnDelta | undefined
let cache: CacheInfo | undefined
let ctxHistory: number[] = []
let contextAlerted = false
// Whether the main session is mid-turn, and where each figure last stood.
let mainBusy = false
// Claude gets up for the work room only once a turn has gone on a while: a quick reply
// (to an agent's report, say) leaves it asleep.
let mainUp = false
let mainUpTimer: { cancel: () => void } | undefined
const MAIN_UP_MS = 3000
// The main session's last turn ended in an API error or a refusal.
let mainTrouble = false
// Tool calls put to the person (an ask, a question), by call id: who waits on each.
// Who is waiting on the person: 'main' or an agent's id. A permission prompt shown to
// them, or a question or a plan put to them; over once the tool has run or been refused.
const waiting = new Set<string>()
const waitingOn = (who: string) => waiting.has(who)
// Each dog's track: its room, spot, round and any walk under way.
const officeTracks = new Map<string, Track>()
// Each dog's spot in its room, kept while it stays there.
const officeSeats = new Map<string, number>()
// The office drawing only changes when someone moves or changes state: the time it last
// did is what its animations count from, so between changes the drawing stays the same
// and the frame is not reloaded (no flicker, no jumps).
let officeKey = ''
let officeAt = 0

const STATUS_JA: Record<string, string> = {
  pending: '開始待ち',
  running: '作業中',
  waiting: '待機中',
  idle: '待機中',
  completed: '完了',
  failed: '失敗',
  killed: '停止',
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function mcpJson($: EngineInterface, tool: string, args: Record<string, unknown>) {
  const r = await $.mcp.call(MCP_SERVER, tool, args)
  const block = r.content.find(c => c.type === 'text') as { text?: string } | undefined
  if (r.isError) throw new Error(block?.text ?? `${tool} failed`)
  return JSON.parse(block?.text ?? 'null') as unknown
}

// Plan limits are the account's, the same in every session: a session that
// reads them shares them through a file, and one that cannot reads them back.
type SharedPlan = { at: number; planName?: string; windows: PlanWindow[]; source: string }

let dataDir: string | undefined
async function getDataDir($: EngineInterface): Promise<string | undefined> {
  if (dataDir) return dataDir
  const base = await $.env.get('LOCALAPPDATA')
  if (!base) return undefined
  dataDir = `${base.replace(/\\/g, '/')}/claude-session-monitor`
  return dataDir
}

async function readJson<T>($: EngineInterface, name: string): Promise<T | undefined> {
  const dir = await getDataDir($)
  if (!dir) return undefined
  try {
    return (JSON.parse(await $.fs.read(`${dir}/${name}`)) ?? undefined) as T | undefined
  } catch {
    return undefined
  }
}

async function writeJson($: EngineInterface, name: string, value: unknown) {
  const dir = await getDataDir($)
  if (dir) await $.fs.write(`${dir}/${name}`, JSON.stringify(value, null, 1)).catch(() => undefined)
}

function jaLabel(label: string): string {
  return label
    .replace('5-hour limit', '5時間上限')
    .replace('Weekly', '週間')
    .replace('all models', '全モデル')
}

async function refreshMcp($: EngineInterface) {
  const next: typeof lastMcp = { planWindows: [] }
  mcpError = undefined
  try {
    const u = (await mcpJson($, 'get_usage', {})) as {
      plan?: {
        status?: string
        plan?: string
        note?: string
        windows?: { label: string; percentUsed: number; resetsAt?: string }[]
      }
    }
    const plan = u?.plan
    if (plan?.status === 'ok') {
      next.planName = plan.plan
      next.planWindows = (plan.windows ?? []).map(w => ({
        label: jaLabel(w.label),
        percentUsed: w.percentUsed,
        resetsAt: w.resetsAt,
      }))
      next.planSource = 'app'
      await writeJson($, 'plan.json', {
        at: await $.clock.now(),
        planName: next.planName,
        windows: next.planWindows,
        source: 'app',
      })
    } else {
      mcpError = `status ${plan?.status ?? '不明'}${plan?.note ? `: ${plan.note}` : ''}`
    }
  } catch (err) {
    mcpError = errText(err)
  }
  lastMcp = next
}

// How long a plan window is, from its label.
function windowMs(label: string): number | undefined {
  if (label.startsWith('5時間')) return 5 * 3600_000
  if (label.includes('週間')) return 7 * 24 * 3600_000
  return undefined
}

// Share of the window gone by, and where the usage lands at reset at this pace.
function pace(w: PlanWindow, now: number): { elapsed: number; projected?: number } | undefined {
  const len = windowMs(w.label)
  const end = w.resetsAt ? Date.parse(w.resetsAt) : NaN
  if (!len || !Number.isFinite(end)) return undefined
  const elapsed = Math.max(0, Math.min(1, 1 - (end - now) / len))
  return { elapsed, projected: elapsed >= 0.05 ? Math.round(w.percentUsed / elapsed) : undefined }
}

// One toast per window, threshold and reset, across every session.
async function alertPlan($: EngineInterface, windows: PlanWindow[]) {
  const due = windows.flatMap(w =>
    PLAN_ALERTS.filter(t => w.percentUsed >= t).map(t => ({ w, t, key: `${w.label}|${w.resetsAt ?? ''}|${t}` })),
  )
  if (due.length === 0) return
  const sent = (await readJson<string[]>($, 'alerts.json')) ?? []
  const fresh = due.filter(d => !sent.includes(d.key))
  if (fresh.length === 0) return
  const top = fresh.reduce((a, b) => (b.t > a.t ? b : a))
  $.ui.toast(`⚠ ${top.w.label}が${top.w.percentUsed}%に達しました`, { timeoutMs: 8000 })
  await writeJson($, 'alerts.json', [...sent, ...fresh.map(d => d.key)].slice(-50))
}

async function writeDiag($: EngineInterface, s: Snapshot) {
  const id = await $.session.id().catch(() => 'unknown')
  await writeJson($, `diag-${id}.json`, {
    session: id,
    at: s.updatedAt,
    planSource: s.planSource ?? null,
    planWindows: s.planWindows.length,
    mcpError: mcpError ?? null,
    planNote: s.planNote ?? null,
    contextPercent: s.contextPercent ?? null,
    agents: s.agents.map(a => `${a.name}:${a.status}`),
    lastTurn: s.lastTurn ?? null,
    cache: s.cache ?? null,
    ctxHistory: s.ctxHistory,
  })
}

async function refresh($: EngineInterface, withMcp: boolean): Promise<Snapshot> {
  if (withMcp) await refreshMcp($)
  const s: Snapshot = {
    updatedAt: await $.clock.now(),
    agents: [],
    ...lastMcp,
    lastTurn,
    cache,
    ctxHistory,
  }
  try {
    const u = await $.session.usage()
    s.startedAt = u.startedAt
    s.contextTokens = u.context.tokens
    s.contextWindow = u.context.window
    s.contextPercent = u.context.percent
    s.usd = u.cost?.usd
    s.hasUnknownPrice = u.cost?.hasUnknownPrice === true
    // Second source: the limits the last API response of this session reported.
    if (s.planWindows.length === 0 && u.rateLimits.length > 0) {
      s.planWindows = u.rateLimits.map(r => ({
        label: r.kind === 'five_hour' ? '5時間上限' : r.kind === 'seven_day' ? '週間上限' : r.kind,
        percentUsed: r.percentUsed,
        resetsAt: r.resetsAt,
      }))
      s.planSource = 'api'
      if (withMcp) await writeJson($, 'plan.json', { at: s.updatedAt, windows: s.planWindows, source: 'api' })
    }
  } catch (err) {
    s.agentsNote = `使用量を取得できません: ${errText(err)}`
  }
  // Third source: what another session read, while it is under an hour old.
  if (s.planWindows.length === 0) {
    const shared = await readJson<SharedPlan>($, 'plan.json')
    if (shared && Array.isArray(shared.windows) && s.updatedAt - shared.at < 3600_000) {
      s.planWindows = shared.windows
      s.planName = shared.planName
      s.planSource = 'shared'
      s.planAgeMin = Math.max(0, Math.round((s.updatedAt - shared.at) / 60000))
    } else {
      s.planNote = mcpError ? `まだ取得できていません（${mcpError}）` : 'まだ取得できていません'
    }
  }
  try {
    const agents = await $.agent.list()
    const order = ['running', 'waiting', 'pending', 'idle', 'failed', 'killed', 'completed']
    s.agents = agents
      .map(
        (a): AgentRowData => ({
          id: a.id,
          name: a.name ?? a.label.split('\n')[0]?.slice(0, 40) ?? a.type,
          status: a.status,
          tokens: a.tokenCount,
          usd: a.cost?.usd,
        }),
      )
      .sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status))
  } catch (err) {
    s.agentsNote = `エージェント一覧を取得できません: ${errText(err)}`
  }
  const people = [
    { id: 'main', name: 'Claude', status: waitingOn('main') ? 'approval' : mainUp ? 'running' : mainTrouble ? 'failed' : 'idle', isMain: true },
    ...[...s.agents].reverse().map(a => ({ id: a.id, name: a.name, status: waitingOn(a.id) ? 'approval' : a.status })),
  ]
  // Once the first drawing is up, a new one shows after the swap delay: walks set off then.
  s.office = layoutOffice(people, officeTracks, s.updatedAt, officeSeats, officeSlots.a ? OFFICE_SWAP_MS : 0)
  s.officeCounts = { work: 0, approval: 0, rest: 0, trouble: 0 }
  for (const p of people) s.officeCounts[roomOf(p.status)] += 1
  const key = JSON.stringify([s.office.map(m => [m.id, m.status, m.x, m.y, m.epoch]), s.officeCounts])
  if (key !== officeKey) {
    officeKey = key
    officeAt = s.updatedAt
    const scene = { office: s.office, counts: s.officeCounts, at: officeAt }
    if (!officeSlots.a) {
      officeSlots.a = scene
    } else {
      const hidden = officeSlotShown === 'a' ? 'b' : 'a'
      officeSlots[hidden] = scene
      officeSwap?.cancel()
      officeSwap = $.clock.after(OFFICE_SWAP_MS, () => {
        officeSlotShown = hidden
        void update($, officeShow, () => hidden).catch(() => undefined)
      })
    }
  }
  await update($, snap, () => s)
  if (withMcp) {
    await alertPlan($, s.planWindows)
    await writeDiag($, s)
  }
  if ((s.contextPercent ?? 0) >= CONTEXT_ALERT && !contextAlerted) {
    contextAlerted = true
    $.ui.toast(`⚠ コンテキストが${s.contextPercent}%です。区切りのいいところで新しいセッションを`, { timeoutMs: 8000 })
  } else if ((s.contextPercent ?? 0) < CONTEXT_ALERT - 10) {
    contextAlerted = false
  }
  return s
}

function fiveHourOf(s: Snapshot | null): number | undefined {
  return s?.planWindows.find(w => w.label.startsWith('5時間'))?.percentUsed
}

function fmtDuration(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000))
  return m >= 60 ? `${Math.floor(m / 60)}時間${m % 60}分` : `${m}分`
}

function fmtResets(resetsAt: string | undefined, now: number): string | undefined {
  if (!resetsAt) return undefined
  const ms = Date.parse(resetsAt) - now
  if (!Number.isFinite(ms)) return undefined
  return ms <= 0 ? 'まもなく' : fmtDuration(ms)
}

function fmtTokens(n?: number): string {
  if (n === undefined) return '—'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

function fmtUsd(n: number): string {
  return n < 0.1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`
}

// Green under 70%, amber under 90%, red past it.
function levelColor(p: number): string {
  return p >= 90 ? 'error' : p >= 70 ? 'warning' : 'success'
}

const SPARK = '▁▂▃▄▅▆▇█'
function spark(values: number[]): string {
  const max = Math.max(1, ...values)
  return values.map(v => SPARK[Math.min(7, Math.floor((v / max) * 7.999))]).join('')
}

function cacheLeft(c: CacheInfo | undefined, now: number): number | undefined {
  if (!c) return undefined
  return c.at + (c.ttl === '1h' ? 3600_000 : 300_000) - now
}

// Simple line icons (24px grid, 2px stroke), drawn in a gray that reads on dark and light.
const ICON_PATHS: Record<string, string> = {
  memory: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .9-3 2s1.3 1.7 3 2 3 .9 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2M12 16v2"/>',
  agents: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.3.6 3.5 2.8 3.5 6"/>',
  timer: '<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9"/>',
}

function iconSvg(name: string, color = '#8b919c'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name] ?? ''}</svg>`
}

const STATUS_COLOR: Record<string, string> = {
  running: 'success',
  pending: 'suggestion',
  waiting: 'warning',
  idle: 'warning',
  completed: 'inactive',
  failed: 'error',
  killed: 'inactive',
}

const STATUS_ICON: Record<string, string> = {
  running: '●',
  pending: '◌',
  waiting: '◐',
  idle: '◐',
  completed: '✓',
  failed: '✕',
  killed: '■',
}

function startWait($: EngineInterface, who: string) {
  if (waiting.has(who)) return
  waiting.add(who)
  void refresh($, false).catch(() => undefined)
}

function endWait($: EngineInterface, who: string) {
  if (waiting.delete(who)) void refresh($, false).catch(() => undefined)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'session-monitor',
      description: 'セッションモニターのペインを開く',
    })
    void $.ui.open({ id: PANE, title: TITLE })
    stopTimer?.()
    ticks = 0
    void refresh($, true).catch(() => undefined)
    const t = $.clock.every(TICK_MS, () => {
      ticks += 1
      void refresh($, ticks % MCP_EVERY === 0).catch(() => undefined)
    })
    stopTimer = () => t.cancel()

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    void refresh($, false).catch(() => undefined)
    return next(e)
  })

  // A turn's baseline, taken as the person sends it.
  on('prompt.submit', async ($, e, next) => {
    const s = await read($, snap)
    const usd = (await $.session.usage().catch(() => undefined))?.cost?.usd ?? s?.usd ?? 0
    turnBase = { usd, fiveHour: fiveHourOf(s) }
    mainBusy = true
    mainTrouble = false
    waiting.delete('main')
    mainUpTimer?.cancel()
    mainUpTimer = $.clock.after(MAIN_UP_MS, () => {
      if (!mainBusy) return
      mainUp = true
      void refresh($, false).catch(() => undefined)
    })
    void refresh($, false).catch(() => undefined)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    mainBusy = false
    mainUp = false
    mainUpTimer?.cancel()
    mainTrouble = e.reason === 'error' || e.reason === 'refusal'
    const now = await $.clock.now()
    const u = e.usage
    if (u) {
      // A read renews the lifetime the last write was given.
      const ttl = (u.ephemeral_1h_input_tokens ?? 0) > 0 ? '1h' : (u.ephemeral_5m_input_tokens ?? 0) > 0 ? '5m' : cache?.ttl ?? '1h'
      cache = { at: now, ttl }
    }
    const s = await refresh($, true)
    if (turnBase) {
      const five = fiveHourOf(s)
      lastTurn = {
        usd: Math.max(0, (s.usd ?? 0) - turnBase.usd),
        fiveHour: five !== undefined && turnBase.fiveHour !== undefined ? Math.max(0, five - turnBase.fiveHour) : undefined,
        at: now,
      }
      turnBase = undefined
      const rec: TurnRecord = { durationMs: e.durationMs, usd: lastTurn.usd, fiveHour: lastTurn.fiveHour }
      await update($, turns, list => [...list, rec].slice(-100))
    }
    if (s.contextPercent !== undefined) ctxHistory = [...ctxHistory, s.contextPercent].slice(-HISTORY)
    await refresh($, false)
    return r
  })

  // Waiting on the person: a call the rules put to them, or a question asked.
  // Waiting on the person. Only events that do not wrap a tool's run are used for
  // permissions (a hook on every tool call would stop commands moving to the background).
  on('classic.PermissionRequest', ($, e, next) => {
    startWait($, e.agent_id ?? 'main')
    return next(e)
  })
  on('classic.PostToolUse', ($, e, next) => {
    endWait($, e.agent_id ?? 'main')
    return next(e)
  })
  on('classic.PostToolUseFailure', ($, e, next) => {
    endWait($, e.agent_id ?? 'main')
    return next(e)
  })
  on('classic.PermissionDenied', ($, e, next) => {
    endWait($, e.agent_id ?? 'main')
    return next(e)
  })
  // A question or a plan put to the person: those two tools alone.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const who = e.agentId ?? 'main'
    startWait($, who)
    try {
      return await next(e)
    } finally {
      endWait($, who)
    }
  })
  on('tool.call', { tool: 'ExitPlanMode' }, async ($, e, next) => {
    const who = e.agentId ?? 'main'
    startWait($, who)
    try {
      return await next(e)
    } finally {
      endWait($, who)
    }
  })

  on('command.run', { command: 'session-monitor' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    void refresh($, true).catch(() => undefined)
    return { text: 'セッションモニターを開きました。' }
  })

  // A quiet line under each reply: what that turn spent.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const drawn = await next(e)
    if (e.props.isExpanded) return drawn
    const list = await read($, turns)
    const best = list.reduce<TurnRecord | undefined>((found, t) => {
      const gap = Math.abs(t.durationMs - e.props.durationMs)
      return gap <= 1500 && (!found || gap <= Math.abs(found.durationMs - e.props.durationMs)) ? t : found
    }, undefined)
    if (!best) return drawn
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {drawn}
        <Text size="caption" color="subtle">
          +{fmtUsd(best.usd)}
          {best.fiveHour !== undefined ? ` · 5時間上限 +${best.fiveHour}pt` : ''}
        </Text>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Button, Text } = els
    // Line icons where the surface draws SVG (desktop); none on the terminal.
    const Svg = e.surface !== 'terminal' && 'Svg' in els ? els.Svg : undefined
    const s = await read($, snap)
    if (!s) return <Text color="subtle">読み込み中…</Text>

    const icon = (name: string, alt: string) =>
      Svg ? <Svg source={iconSvg(name)} alt={alt} width={14} height={14} /> : null
    const label = (name: string, text: string) => (
      <Box flexDirection="row" gap={1} alignItems="center">
        {icon(name, text)}
        <Text>{text}</Text>
      </Box>
    )
    const isOpen = await read($, detailOpen)

    // A usage bar, with a mark where the time gone by would put it.
    const meter = (percent: number, mark?: number) => {
      const p = Math.max(0, Math.min(100, Math.round(percent)))
      const m = mark === undefined ? undefined : Math.max(0, Math.min(99, Math.round(mark * 100)))
      return (
        <Box flexDirection="column" width="100%">
          <Box flexDirection="row" width="100%" backgroundColor="promptBorder">
            {p > 0 ? (
              <Box width={`${p}%`} backgroundColor={levelColor(p)}>
                <Text> </Text>
              </Box>
            ) : (
              <Text> </Text>
            )}
          </Box>
          {m !== undefined ? (
            <Box flexDirection="row" width="100%">
              {m > 0 ? <Box width={`${m}%`} /> : null}
              <Text size="caption" color="subtle">
                ▲
              </Text>
            </Box>
          ) : null}
        </Box>
      )
    }

    const gauge = (name: string, text: string, percent: number | undefined, mark?: number, note?: RenderChildren) => (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          {text ? label(name, text) : icon(name, name)}
          <Text tabular weight="semibold" color={percent === undefined ? 'subtle' : levelColor(percent)}>
            {percent === undefined ? '—' : `${percent}%`}
          </Text>
        </Box>
        {meter(percent ?? 0, mark)}
        {note ?? null}
      </Box>
    )

    const row = (label: string, value: string, color?: string) => (
      <Box flexDirection="row" justifyContent="space-between">
        <Text>{label}</Text>
        <Text tabular weight="semibold" color={color}>
          {value}
        </Text>
      </Box>
    )

    const badge = (status: string) => (
      <Text backgroundColor={STATUS_COLOR[status] ?? 'inactive'} color="inverseText" weight="semibold">
        {` ${STATUS_ICON[status] ?? '○'} ${STATUS_JA[status] ?? status} `}
      </Text>
    )

    const ctxP = s.contextPercent ?? 0
    const five = s.planWindows.find(w => w.label.startsWith('5時間'))
    const week = s.planWindows.find(w => w.label.includes('週間'))
    const fivePace = five ? pace(five, s.updatedAt) : undefined
    const weekPace = week ? pace(week, s.updatedAt) : undefined
    const working = s.agents.filter(a => a.status === 'running' || a.status === 'pending').length
    const left = cacheLeft(s.cache, s.updatedAt)

    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          {gauge('memory', '', s.contextPercent)}
          {five ? gauge('clock', '', five.percentUsed) : null}
          {week ? gauge('calendar', '', week.percentUsed) : null}
        </Box>
      )
    }

    // How things stand, in a word.
    const level = Math.max(ctxP, five?.percentUsed ?? 0, Math.min(100, fivePace?.projected ?? 0) * 0.9)
    const mood =
      level >= 90
        ? { text: 'そろそろ休憩しましょう', color: 'error' }
        : level >= 70
          ? { text: 'ちょっと多めです', color: 'warning' }
          : level >= 50
            ? { text: '順調です', color: 'success' }
            : { text: '余裕があります', color: 'success' }

    const paceNote = (p: { projected?: number } | undefined, resetsAt: string | undefined) => {
      const resets = fmtResets(resetsAt, s.updatedAt)
      return (
        <Box flexDirection="row" justifyContent="space-between">
          <Text size="footnote" color="subtle">
            {resets ? `あと${resets}でリセット` : ''}
          </Text>
          {p?.projected !== undefined ? (
            <Text size="footnote" color={levelColor(p.projected)}>
              {p.projected >= 100 ? 'このペースだと上限に届きそう' : `このペースだと約${p.projected}%`}
            </Text>
          ) : null}
        </Box>
      )
    }

    // Which frame is shown outlives a reload, the frames themselves do not: show one that has a drawing.
    const wanted = await read($, officeShow)
    const shownSlot = officeSlots[wanted] ? wanted : 'a'
    // A frame takes no width by itself: about 8px a column of the pane's body, within reason.
    const officeW = Math.max(300, Math.min(760, Math.round((e.props.bodyColumns || 50) * 8) - 24))
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column" borderStyle="round" borderColor="promptBorder" paddingX={1} paddingY={1} gap={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            <Text color={mood.color}>●</Text>
            <Text size="heading" weight="semibold">
              {mood.text}
            </Text>
          </Box>

          {gauge('memory', 'このセッションの記憶', s.contextPercent)}
          {five ? gauge('clock', '5時間の上限', five.percentUsed, fivePace?.elapsed, paceNote(fivePace, five.resetsAt)) : null}
          {week ? gauge('calendar', '1週間の上限', week.percentUsed, weekPace?.elapsed, paceNote(weekPace, week.resetsAt)) : null}
          {!five && !week ? <Text color="subtle">{s.planNote ?? '上限はまだ取得できていません'}</Text> : null}

          <Box flexDirection="row" justifyContent="space-between">
            {label('coin', '推定コスト')}
            <Text tabular weight="semibold">
              {fmtUsd(s.usd ?? 0)}
            </Text>
          </Box>

          <Box flexDirection="column">
            <Box flexDirection="row" justifyContent="space-between">
              {label('agents', 'エージェント')}
              <Text color={working > 0 ? 'success' : 'subtle'}>{working > 0 ? `${working}件 作業中` : 'お休み中'}</Text>
            </Box>
            {s.agentsNote ? <Text color="warning">{s.agentsNote}</Text> : null}
            {Svg
              ? (['a', 'b'] as const).map(slot => {
                  const scene = officeSlots[slot]
                  if (!scene) return null
                  return (
                    <Box key={`office-${slot}`} display={shownSlot === slot ? 'flex' : 'none'}>
                      <Svg
                        source={officeSvg(scene.office, scene.counts, scene.at)}
                        // Drawn in a frame of its own so its animations run; as a plain image they stand still.
                        isInteractive
                        width={officeW}
                        height={Math.round((officeW * 308) / 360)}
                        alt={`作業中 ${scene.counts.work}匹、承認待ち ${scene.counts.approval}匹、休憩中 ${scene.counts.rest}匹、問題対応中 ${scene.counts.trouble}匹`}
                      />
                    </Box>
                  )
                })
              : null}
            {(Svg ? [] : s.agents.slice(0, 8)).map(a => (
              <Box flexDirection="row" gap={1}>
                {badge(a.status)}
                <Text wrap="truncate-end" color={a.status === 'completed' || a.status === 'killed' ? 'subtle' : undefined}>
                  {a.name}
                </Text>
              </Box>
            ))}
            {!Svg && s.agents.length > 8 ? (
              <Text size="footnote" color="subtle">
                ほか {s.agents.length - 8}件
              </Text>
            ) : null}
          </Box>

          {left !== undefined && left < 10 * 60000 ? (
            <Box flexDirection="row" gap={1} alignItems="center">
              {icon('timer', 'キャッシュ')}
              <Text color="warning">
                {left > 0 ? `キャッシュはあと${fmtDuration(left)}。続けるなら今がお得です` : 'キャッシュが切れました。次の送信は少し割高です'}
              </Text>
            </Box>
          ) : null}

          <Button key="detail" plain onPress={() => update($, detailOpen, v => !v)}>
            {isOpen ? '▾ とじる' : '▸ くわしく見る'}
          </Button>
        </Box>

        {isOpen ? (
          <Box flexDirection="column" borderStyle="round" borderColor="promptBorder" paddingX={1} gap={1}>
            <Text weight="semibold" color="claude">
              くわしく
            </Text>
            {row('記憶の量', `${fmtTokens(s.contextTokens)} / ${fmtTokens(s.contextWindow)} トークン`)}
            {s.ctxHistory.length >= 2 ? (
              <Box flexDirection="row" justifyContent="space-between">
                <Text>記憶の増え方（直近{s.ctxHistory.length}回）</Text>
                <Text color={levelColor(ctxP)} mono>
                  {spark(s.ctxHistory)}
                </Text>
              </Box>
            ) : null}
            {left !== undefined ? row('キャッシュ', left > 0 ? `あと約${fmtDuration(left)}` : '切れています', left > 0 ? undefined : 'warning') : null}
            {s.startedAt !== undefined ? row('はじめてから', fmtDuration(s.updatedAt - s.startedAt)) : null}
            {s.planSource === 'shared' ? (
              <Text size="footnote" color="subtle">
                上限は他のセッションで取得した値です（{s.planAgeMin ?? 0}分前）
              </Text>
            ) : null}
            {s.hasUnknownPrice ? (
              <Text size="footnote" color="warning">
                価格不明のモデルを含みます
              </Text>
            ) : null}
            {s.agents.length > 0 ? (
              <Text weight="semibold" color="claude">
                エージェントごとの使用量
              </Text>
            ) : null}
            {s.agents.slice(0, 12).map(a => (
              <Box flexDirection="column">
                <Box flexDirection="row" gap={1}>
                  {badge(a.status)}
                  <Text wrap="truncate-end" color={a.status === 'completed' || a.status === 'killed' ? 'subtle' : undefined}>
                    {a.name}
                  </Text>
                </Box>
                <Text size="footnote" color="subtle" tabular>
                  {fmtTokens(a.tokens)} トークン{a.usd !== undefined ? ` · ${fmtUsd(a.usd)}` : ''}
                </Text>
              </Box>
            ))}
            <Text size="caption" color="subtle">
              ▲ は時間の経過位置。バーがこれより右なら、ペースが速めです
            </Text>
          </Box>
        ) : null}
      </Box>
    )
  })
}
