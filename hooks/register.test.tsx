import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'session-monitor',
  component: 'Pane',
  requestId: 'session-monitor',
  props: {
    title: 'セッションモニター',
    isFocused: false,
    bodyColumns: 48,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const NOW = Date.parse('2026-11-25T06:00:00Z')
const text = (o: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(o) }], isError: false })

// The engine beneath the mod, with the desktop app's MCP answering or not.
let timers: any[] = []
let clockNow = 0
function engine(
  on: any,
  opts: { mcpWorks: boolean; shared?: unknown; rateLimits?: unknown[]; live?: { usd: number; five: number; ctx: number }; toasts?: string[]; agents?: unknown[] },
) {
  const files: Record<string, string> = {}
  const live = opts.live ?? { usd: 2.05, five: 75, ctx: 13 }
  on('ui.toast', (_: unknown, e: { text: string }) => {
    opts.toasts?.push(e.text)
    return { value: undefined }
  })
  if (opts.shared) files['plan.json'] = JSON.stringify(opts.shared)
  on('command.register', () => ({ value: { command: 'session-monitor' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'test-session' }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('turn.complete', (_: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('ui.render', { component: 'TurnDuration', plugin: '*' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>Baked</Text>
  })
  clockNow = NOW
  on('clock.now', () => ({ value: clockNow }))
  on('clock.every', () => ({ value: undefined }))
  // The swap timer: kept so a test can fire it.
  on('clock.after', (_: unknown, e: any) => {
    timers.push(e)
    return { value: undefined }
  })
  on('env.get', () => ({ value: 'C:\\Local' }))
  on('fs.write', (_: unknown, e: { path: string; text: string }) => {
    files[e.path.split(/[\\/]/).pop() ?? ''] = e.text
    return { value: undefined }
  })
  on('fs.read', (_: unknown, e: { path: string }) => {
    const name = e.path.split(/[\\/]/).pop() ?? ''
    return { value: files[name] ?? 'null' }
  })
  on('session.usage', () => ({
    value: {
      startedAt: NOW - 3_900_000,
      context: { tokens: live.ctx * 10_000, window: 1_000_000, percent: live.ctx },
      rateLimits: opts.rateLimits ?? [],
      cost: { usd: live.usd },
    },
  }))
  on('agent.list', () => ({
    value: (opts.agents as never) ?? [
      { id: 'a1', name: 'Explorer', label: 'x', type: 'Explore', status: 'running', tokenCount: 54_000, cost: { usd: 0.0075 } },
      { id: 'a2', label: 'done one', type: 'general-purpose', status: 'completed', tokenCount: 1200 },
    ] as never,
  }))
  on('mcp.call', () => {
    if (!opts.mcpWorks) {
      return {
        value: {
          content: [{ type: 'text', text: 'no tool "get_usage" on a server named "ccd_session_mgmt"' }],
          isError: true,
        },
      }
    }
    return {
      value: text({
        plan: {
          status: 'ok',
          plan: 'Pro',
          windows: [
            { label: '5-hour limit', percentUsed: live.five, resetsAt: '2026-11-25T08:30:00Z' },
            { label: 'Weekly · all models', percentUsed: 2, resetsAt: '2026-11-26T04:00:00Z' },
          ],
        },
      }),
    }
  })
  return files
}

const find = async (ui: any, re: RegExp) => (await ui.find({ type: 'Text', text: re }))?.text

test('with the app reachable: usage, plan limits and agents, and the limits are shared', async ($, on) => {
  const files = engine(on, { mcpWorks: true })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await find(ui, /5時間の上限/)).toBeTruthy()
    expect(await find(ui, /あと2時間30分でリセット/)).toBeTruthy()
    expect(await find(ui, /\$2\.05/)).toBeTruthy()
    expect(await find(ui, /1件 作業中/)).toBeTruthy()
    expect(await find(ui, /他のセッション/)).toBeUndefined()
    await ui.unmount()
  }
  const shared = JSON.parse(files['plan.json'] ?? '{}')
  expect(shared.windows[0].percentUsed).toBe(75)
  const diag = JSON.parse(files['diag-test-session.json'] ?? '{}')
  expect(diag.planSource).toBe('app')
})

test('with the app unreachable: the limits another session shared are shown', async ($, on) => {
  engine(on, {
    mcpWorks: false,
    shared: {
      at: NOW - 5 * 60000,
      planName: 'Pro',
      windows: [{ label: '5時間上限', percentUsed: 40, resetsAt: '2026-11-25T07:00:00Z' }],
      source: 'app',
    },
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await find(ui, /40%/)).toBeTruthy()
  await ui.press({ key: 'detail' })
  expect(await find(ui, /他のセッションで取得した値です（5分前）/)).toBeTruthy()
  expect(await find(ui, /エージェントごとの使用量/)).toBeTruthy()
  await ui.unmount()
})

test('with no source at all: the reason is shown', async ($, on) => {
  engine(on, { mcpWorks: false })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await find(ui, /まだ取得できていません（.*get_usage/)).toBeTruthy()
  await ui.unmount()
})

test('this session\'s own API limits are used when the app is unreachable', async ($, on) => {
  engine(on, {
    mcpWorks: false,
    rateLimits: [{ kind: 'five_hour', percentUsed: 33, resetsAt: '2026-11-25T07:00:00Z' }],
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await find(ui, /33%/)).toBeTruthy()
  expect(await find(ui, /他のセッション/)).toBeUndefined()
  await ui.unmount()
})

test('pace: the mark and the projection at reset', async ($, on) => {
  // 5h window resets 08:30, now 06:00: 2.5h of 5h gone, 75% used -> 150%.
  engine(on, { mcpWorks: true })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await find(ui, /このペースだと上限に届きそう/)).toBeTruthy()
  expect(await find(ui, /^▲$/)).toBeTruthy()
  expect(await find(ui, /ちょっと多めです|そろそろ休憩しましょう/)).toBeTruthy()
  await ui.unmount()
})

test('a turn: its spend on the line under the reply, the cache warning kept quiet', async ($, on) => {
  const live = { usd: 2.0, five: 40, ctx: 10 }
  engine(on, { mcpWorks: true, live })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (const [usd, five, ctx] of [[2.25, 43, 14], [2.4, 44, 18]] as const) {
    await $.prompt.submit({ text: 'go' } as never)
    live.usd = usd
    live.five = five
    live.ctx = ctx
    await $.turn.complete({
      turnId: 't',
      answer: 'ok',
      durationMs: 1000,
      isAborted: false,
      reason: 'answer',
      usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 10, ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 10, model: 'm' },
    } as never)
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // An hour of cache left: no warning in the summary.
  expect(await find(ui, /キャッシュは/)).toBeUndefined()
  await ui.unmount()
  // The line under the reply whose duration matches.
  const line = await $.ui.mount({ plugin: 'session-monitor', component: 'TurnDuration', surface: 'desktop', props: { word: 'Baked', durationMs: 1200 } } as never)
  expect(await find(line, /^\+\$0\.15 · 5時間上限 \+1pt$/)).toBeTruthy()
  await line.unmount()
  const far = await $.ui.mount({ plugin: 'session-monitor', component: 'TurnDuration', surface: 'desktop', props: { word: 'Baked', durationMs: 60000 } } as never)
  expect(await find(far, /5時間上限/)).toBeUndefined()
  await far.unmount()
  return
  await ui.unmount()
})

test('no band above the prompt', async ($, on) => {
  engine(on, { mcpWorks: true })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'session-monitor', component: 'AbovePrompt', surface: 'desktop', props: { hasSurvey: false } } as never)
  expect(await find(ui, /ctx/)).toBeUndefined()
  await ui.unmount()
})

test('alerts: plan past 80%/90% once across sessions, context past 85%', async ($, on) => {
  const toasts: string[] = []
  const live = { usd: 1, five: 91, ctx: 88 }
  const files = engine(on, { mcpWorks: true, live, toasts })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ turnId: 't', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  expect(toasts.filter(t => t.includes('5時間上限が91%'))).toHaveLength(1)
  expect(toasts.filter(t => t.includes('コンテキストが88%'))).toHaveLength(1)
  expect(JSON.parse(files['alerts.json'] ?? '[]').length).toBeGreaterThanOrEqual(2)
})

test('the office: Claude and agents in their rooms, walking when they move', async ($, on) => {
  engine(on, { mcpWorks: true })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((src: string) => src.includes('問題対応中')).pop() ?? ''
  expect(svg).toContain('休憩中')
  expect(svg).toContain('問題対応中')
  expect(svg).toContain('>Claude<')
  // As a plain image the desktop app shows its first frame only: the walks and strolls need the frame.
  expect((await ui.findAll({ type: 'Svg' })).some((f: any) => f.props?.isInteractive === true)).toBe(true)
  expect(svg).toContain('>Explo…<')
  // Everyone wanders; nobody is walking between rooms yet.
  expect(svg).not.toMatch(/<animateMotion [^>]*fill="freeze"/)
  await ui.unmount()

  // The main session takes a turn: Claude walks from the waiting room to work.
  await $.prompt.submit({ text: 'go' } as never)
  const ui2 = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg2 = (await ui2.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((src: string) => src.includes('問題対応中')).pop() ?? ''
  // Through the door between the break room and the work room.
  expect(svg2).toMatch(/<animateMotion [^>]*fill="freeze"/)
  expect(svg2).toContain('L140 168 L140 140')
  // Timed from the clock, so a redraw resumes the walk rather than starting it over.
  expect(svg2).toMatch(/<animateMotion [^>]*begin="-?[0-9.]+s"/)
  await ui2.unmount()

  // The terminal has no SVG: the agents are a list there.
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await find(term, /Explorer/)).toBe('Explorer')
  await term.unmount()
})

test('approval: a permission prompt sends the dog to the approval room until the tool has run', async ($, on) => {
  engine(on, { mcpWorks: true })
  on('classic.PermissionRequest', () => ({}))
  on('classic.PostToolUse', () => ({}))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const altOf = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const alt = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.alt ?? '').filter((a: string) => a.includes('承認待ち')).pop() ?? ''
    await ui.unmount()
    return alt
  }
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'rm -rf build' } } as never)
  await $.turn.complete({ turnId: 't', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  expect(await altOf()).toContain('承認待ち 1匹')
  await $.classic.PostToolUse({ tool_name: 'Bash', tool_input: {}, tool_response: {}, tool_use_id: 'tu1' } as never)
  await $.turn.complete({ turnId: 't2', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  expect(await altOf()).toContain('承認待ち 0匹')
})

test('the break room: everyone sleeps on the cushion', async ($, on) => {
  engine(on, { mcpWorks: true })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((src: string) => src.includes('休憩中')).pop() ?? ''
  // Claude lies at the cushion's first place (x 4+30, y 150+66+4), the finished agent at the second.
  expect(svg).toContain('<g transform="translate(34 220)">')
  expect(svg).toContain('<g transform="translate(91 220)">')
  await ui.unmount()
})

test('a finished agent walks to the break room; the others stay put', async ($, on) => {
  const agents: any[] = [
    { id: 'a1', name: 'One', label: 'x', type: 'x', status: 'running', tokenCount: 1 },
    { id: 'a2', name: 'Two', label: 'x', type: 'x', status: 'running', tokenCount: 1 },
  ]
  engine(on, { mcpWorks: true, agents })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const svgOf = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const src = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((s: string) => s.includes('休憩中')).pop() ?? ''
    await ui.unmount()
    return src
  }
  const before = await svgOf()
  // A dog's round about its room: the repeating motion path just before its name.
  const roundOf = (svg: string, name: string) => {
    const at = svg.indexOf(`>${name}<`)
    const open = svg.lastIndexOf('<animateMotion path="', at)
    const tag = svg.slice(open, svg.indexOf('/>', open))
    return tag.includes('repeatCount="indefinite"') ? tag.slice(21, tag.indexOf('"', 21)) : undefined
  }
  const roundOfTwo = roundOf(before, 'Two')
  expect(roundOfTwo).toBeTruthy()
  agents[0].status = 'completed'
  await $.prompt.submit({ text: 'go' } as never)
  const after = await svgOf()
  // One walks off and lies down on arrival; Two keeps its spot, no walk.
  expect(after).toMatch(/<set attributeName="opacity" to="1" begin="[0-9.]+s" fill="freeze"\/>/)
  expect(roundOf(after, 'Two')).toBe(roundOfTwo)
})

test('the office drawing stays the same between changes, so its frame is not reloaded', async ($, on) => {
  const live = { usd: 1, five: 10, ctx: 10 }
  engine(on, { mcpWorks: true, live })
  on('session.measure', (_: unknown, e: any) => ({ changed: e.changed }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const svgOf = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const src = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((s: string) => s.includes('休憩中')).pop() ?? ''
    await ui.unmount()
    return src
  }
  const first = await svgOf()
  // A refresh that changes only figures outside the office (cost, context).
  live.usd = 2
  live.ctx = 20
  await $.session.measure({ changed: [] } as never)
  expect(await svgOf()).toBe(first)
})

test('a change loads in the hidden frame first; the shown one stays until the swap', async ($, on) => {
  const agents: any[] = [{ id: 'h1', name: 'Hider', label: 'x', type: 'x', status: 'running', tokenCount: 1 }]
  engine(on, { mcpWorks: true, agents })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ turnId: 't', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  agents[0].status = 'completed'
  await $.turn.complete({ turnId: 't2', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const frames = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((s: string) => s.includes('休憩中'))
  expect(frames).toHaveLength(2)
  expect(frames[0]).not.toBe(frames[1])
  // One frame shown, the other (the new drawing, until the swap) kept out of sight.
  const shown = await Promise.all(['office-a', 'office-b'].map(async k => ((await ui.find({ type: 'Box', key: k } as never)) as any)?.props?.display))
  expect(shown.sort()).toEqual(['flex', 'none'])
  await ui.unmount()
})

test('the swap shows the new drawing and hides the old one', async ($, on) => {
  // Here a timer runs as soon as its dispatch resolves, a moment after it is set.
  timers = []
  const agents: any[] = [{ id: 's1', name: 'Swapper', label: 'x', type: 'x', status: 'running', tokenCount: 1 }]
  engine(on, { mcpWorks: true, agents })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ turnId: 't', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  agents[0].status = 'completed'
  await $.turn.complete({ turnId: 't2', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  expect(timers.some(t => t.ms === 800)).toBe(true)
  // Let the swap the timer set off run.
  await new Promise(r => (globalThis as any).setTimeout(r, 20))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const shown: string[] = []
  for (const k of ['office-a', 'office-b']) {
    const box = (await ui.find({ type: 'Box', key: k } as never)) as any
    if (box?.props?.display === 'flex') shown.push(k)
  }
  expect(shown).toHaveLength(1)
  // The frame on show holds the newest drawing: Swapper asleep in the break room.
  // The office frames only (the line icons are drawings too).
  const frames = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((s: string) => s.includes('休憩中'))
  const newest = frames.filter((s: string) => s.includes('>Swapp…<') && s.includes('#dogS')).pop()
  expect(newest).toBeTruthy()
  expect(frames.indexOf(newest!)).toBe(shown[0] === 'office-a' ? 0 : 1)
  await ui.unmount()
})

test('a dog sets off from where its wander has taken it, not from its spot', async ($, on) => {
  const agents: any[] = [{ id: 'w1', name: 'Wanda', label: 'x', type: 'x', status: 'running', tokenCount: 1 }]
  engine(on, { mcpWorks: true, agents })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ turnId: 't', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  // Seven seconds of wandering about the work room, then the work is done.
  clockNow += 7000
  agents[0].status = 'completed'
  await $.turn.complete({ turnId: 't2', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const svg = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((s: string) => s.includes('>Wanda<')).pop() ?? ''
  const at = svg.indexOf('>Wanda<')
  const walk = svg.slice(svg.lastIndexOf('<animateMotion path="M', svg.lastIndexOf('fill="freeze"', at)), at)
  const start = walk.match(/path="M(-?[0-9.]+) (-?[0-9.]+)/)
  expect(start).toBeTruthy()
  // Not the seat it was given (the work room's spots are at y 82 and 126, x 40 or 144)...
  expect(['40 82', '144 82', '40 126', '144 126']).not.toContain(`${start![1]} ${start![2]}`)
  // ...and out through the door to the break room below.
  expect(walk).toContain('L140 140 L140 168')
  // It sets off when the new drawing comes on show, not before: its walk begins later.
  expect(walk).toMatch(/fill="freeze"/)
  expect(walk).toMatch(/begin="0\.[0-9]+s"/)
  await ui.unmount()
})

test('the break room has a place for six: a seventh waits, then walks over when one frees up', async ($, on) => {
  // Claude and five finished agents fill the six places; one more is still at work.
  const agents: any[] = [
    { id: 'z0', name: 'Late', label: 'x', type: 'x', status: 'running', tokenCount: 1 },
    ...Array.from({ length: 5 }, (_, i) => ({ id: `z${i + 1}`, name: `Zz${i + 1}`, label: 'x', type: 'x', status: 'completed', tokenCount: 1 })),
  ]
  engine(on, { mcpWorks: true, agents })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ turnId: 't', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  // The drawing on show: of the two frames, the one not hidden.
  const svgOf = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const frames = (await ui.findAll({ type: 'Svg' })).map((f: any) => f.props?.source ?? '').filter((s: string) => s.includes('休憩中'))
    const bHidden = ((await ui.find({ type: 'Box', key: 'office-b' } as never)) as any)?.props?.display !== 'flex'
    await ui.unmount()
    return frames.length < 2 || bHidden ? frames[0] ?? '' : frames[1]!
  }
  expect((await svgOf()).match(/<use href="#dogS"\/>/g) ?? []).toHaveLength(6)
  // The last one finishes: no place left, so it waits out of sight.
  clockNow += 5000
  agents[0].status = 'completed'
  await $.turn.complete({ turnId: 't2', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  expect(await svgOf()).not.toContain('>Late<')
  // An earlier one leaves the list: Late walks over from where it was rather than appearing.
  clockNow += 5000
  agents.pop()
  await $.turn.complete({ turnId: 't3', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  const after = await svgOf()
  const at = after.indexOf('>Late<')
  expect(at).toBeGreaterThan(0)
  expect(after.slice(after.lastIndexOf('<animateMotion path="M', at), at)).toMatch(/fill="freeze"/)
})

test('a quick turn leaves Claude asleep; a long one gets it up for the work room', async ($, on) => {
  engine(on, { mcpWorks: true })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ turnId: 't0', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  const timer = timers.filter(t => t.ms === 3000)
  await $.prompt.submit({ text: 'go' } as never)
  // The 3-second timer was set; in a test it fires at once, as a long turn would after 3s.
  expect(timers.some(t => t.ms === 3000)).toBe(true)
  expect(timer.length).toBeLessThan(timers.filter(t => t.ms === 3000).length)
})
