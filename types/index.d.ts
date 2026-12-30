export type AgentRowData = {
  id: string
  name: string
  // Its latest progress note, where it has one.
  doing?: string
  status: string
  tokens: number
  usd?: number
}

export type PlanWindow = { label: string; percentUsed: number; resetsAt?: string }

export type TurnDelta = { usd: number; fiveHour?: number; at: number }

export type TurnRecord = { durationMs: number; usd: number; fiveHour?: number }

export type OfficeMember = {
  id: string
  name: string
  status: string
  room: 'work' | 'approval' | 'rest' | 'trouble'
  x: number
  y: number
  isMain?: boolean
  // When its round in this room began (or begins, once a walk here ends), and that walk.
  epoch: number
  walk?: { pts: [number, number][]; at: number; dur: number }
}

export type CacheInfo = { at: number; ttl: '5m' | '1h' }

export type Snapshot = {
  updatedAt: number
  startedAt?: number
  contextTokens?: number
  contextWindow?: number
  contextPercent?: number
  usd?: number
  hasUnknownPrice?: boolean
  planName?: string
  planWindows: PlanWindow[]
  planNote?: string
  planSource?: 'app' | 'api' | 'shared'
  planAgeMin?: number
  agents: AgentRowData[]
  agentsNote?: string
  lastTurn?: TurnDelta
  cache?: CacheInfo
  ctxHistory: number[]
  office?: OfficeMember[]
  officeCounts?: { work: number; approval: number; rest: number; trouble: number }
}

declare module 'claude-code' {
  interface PluginState {
    'session-monitor': {
      snap: Shaped<Snapshot | null>
      detailOpen: boolean
      officeShow: 'a' | 'b'
      turns: Shaped<TurnRecord[]>
    }
  }
}
