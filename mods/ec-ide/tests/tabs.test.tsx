import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { ENTER_ACTION, TABS } from '../hooks/tabs.js'

// The tab table: what the help says about the tabs and which engine action
// each chord borrows. Written against 0.8.0 before the table got one source
// (change split-ide-register), so a refactor that changes a word shows here.

type On = Parameters<TestBody>[1]
type Engine = Parameters<TestBody>[0]

const pane = {
  plugin: 'ec-ide',
  component: 'Pane',
  requestId: 'ec-ide',
  surface: 'terminal',
  props: {
    title: 'ec-ide',
    isFocused: true,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 60 },
    view: {},
  },
} as const

const band = {
  plugin: 'ec-ide',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 3,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 3 },
    view: {},
  },
  surface: 'terminal',
} as const

/** The least of an engine the mod needs to start, in a clean repository. */
const engine = (on: On) => {
  on('command.register', (_, e) => ({ value: { command: String((e as { name: string }).name) } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: {} as never }))
  on('ui.panes', () => ({
    value: [{ id: 'ec-ide', title: 'ec-ide', isShown: true, isFocused: true, isPlaced: true }] as never,
  }))
  on('ui.toast', () => ({ value: undefined as never }))
  on('theme.set', () => ({ value: { isDrawn: false, reason: 'no-surface' } as never }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('session.id', () => ({ value: 'sess-1' }))
  on('env.get', () => ({ value: undefined as never }))
  mock.clock(on, { now: 1_800_000_000_000 })
  on('fs.read', () => ({ value: '{"name":"ec-ide","version":"9.8.7"}' as never }))
  on('fs.exists', () => ({ value: false as never }))
  on('fs.list', () => ({ value: [] as never }))
  on('fs.write', () => ({ value: undefined as never }))
  on('process.run', (_, e) => {
    const line = [...(e as { argv: readonly string[] }).argv].join(' ')
    const stdout = line.includes('--show-toplevel') ? '/repo\n' : line.includes('status') ? '## main\0' : ''

    return { value: { exitCode: 0, stdout, stderr: '' } as never }
  })
}

const start = async ($: Engine, on: On) => {
  engine(on)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
}

const helpRow = (key: string, words: string) => `${`${key} `.padEnd(8)}${words}`
/** The help row that starts with `key`, as drawn. */
const rowOf = async (ui: { find: (q: { type: string; text: RegExp }) => Promise<{ text: string } | undefined> }, key: string) =>
  (await ui.find({ type: 'Text', text: new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} `) }))?.text

test('the help names the tabs and the chords from the prompt word for word', async ($, on) => {
  await start($, on)
  const ui = await $.ui.mount(pane)
  await ui.press({ key: 'key-help' })

  expect(await rowOf(ui, '1-5')).toBe(helpRow('1-5', 'Arquivos · Diffs · Trees · Git · Projeto'))
  expect(await rowOf(ui, 'ctrl+x 0')).toBe(helpRow('ctrl+x 0', 'entra no CODE'))
  expect(await rowOf(ui, 'ctrl+x 1-4')).toBe(
    helpRow('ctrl+x 1-4', 'Arquivos · Diffs · Trees · Git (a aba à mostra entra no CODE)'),
  )
  expect(await rowOf(ui, 'ctrl+x 8')).toBe(helpRow('ctrl+x 8', 'Projeto'))
  await ui.unmount()
})

test('open, the row above the prompt keeps every chord alive, in tab order', async ($, on) => {
  await start($, on)
  const ui = await $.ui.mount(band)
  const actions = (await ui.findAll({ type: 'Button' })).map(one => (one.props as { action?: string }).action)

  expect(actions).toEqual([
    'diff:previousSource',
    'app:toggleDiffNoiseFilter',
    'app:toggleDiffPreSession',
    'app:cycleDiffBase',
    'app:toggleReplTab',
    'modelPicker:decreaseEffort',
  ])
  await ui.unmount()
})

// ── One source: the row above the prompt reads tabs.ts ─────────────────────
// keybindings.example.json is not checked here: the test loader takes only
// code files, and a .json import is refused.

test('the row above the prompt takes its actions from tabs.ts, in order', async ($, on) => {
  await start($, on)
  const ui = await $.ui.mount(band)
  const actions = (await ui.findAll({ type: 'Button' })).map(one => (one.props as { action?: string }).action)

  expect(actions).toEqual([ENTER_ACTION, ...TABS.map(def => def.action)])
  await ui.unmount()
})
