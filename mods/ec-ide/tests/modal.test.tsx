import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

// The pane's look and its modal keyboard (change unify-mods-ui-modal-keys).

type On = Parameters<TestBody>[1]
type Engine = Parameters<TestBody>[0]
type Found = { key: string | undefined; text: string; props: Record<string, unknown> }
type Mounted = { findAll: (query: { type: string }) => Promise<readonly Found[]> }

const RUNTIME = '/run/user/1000'
const MODE_FILE = `${RUNTIME}/claude-mods/sess-1/ec-ide.mode`

const pane = (isFocused: boolean, bodyColumns = 46) =>
  ({
    plugin: 'ec-ide',
    component: 'Pane',
    requestId: 'ec-ide',
    surface: 'terminal',
    props: {
      title: 'ec-ide',
      isFocused,
      bodyColumns,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 40 },
      view: {},
    },
  }) as const

const STATUS_LINE = {
  plugin: 'ec-ide',
  component: 'StatusLine',
  requestId: 'status',
  surface: 'terminal',
  props: { text: null, isManaged: false, isWorking: false, maxRows: 2, columns: 120 },
} as const

type World = {
  status: string
  trees: string
  isMerging: boolean
  top: 'repo' | 'not-repo' | 'missing'
  entries: { name: string; kind: string }[]
  ran: string[][]
  writes: Map<string, string>
  toasts: string[]
  opened: { focus?: boolean }[]
  isFocused: boolean
  clock: ReturnType<typeof mock.clock>
  /** A stale project.json left by project-glance, or undefined for none. */
  project?: string
  /** The last commit as the collector's `git log -1` prints it. */
  log: string
  /** Every command.register the mod made. */
  commands: string[]
  /** session.cwd fails, so nothing of the project can be read. */
  isCwdBroken?: boolean
}

const world = (on: On): World => {
  const w: World = {
    status: ['## main...origin/main', ' M src/app.ts', 'A  novo.md', ''].join('\0'),
    trees: 'worktree /repo\nHEAD abc\nbranch refs/heads/main\n',
    isMerging: false,
    top: 'repo',
    entries: [
      { name: 'src', kind: 'dir' },
      { name: 'app.ts', kind: 'file' },
      { name: 'novo.md', kind: 'file' },
      { name: 'notes.md', kind: 'file' },
    ],
    ran: [],
    writes: new Map(),
    toasts: [],
    opened: [],
    isFocused: false,
    clock: undefined as never,
    log: '96206aa\t1800000000\tfeat: glance\n',
    commands: [],
  }

  on('command.register', (_, e) => {
    const name = String((e as { name: string }).name)
    w.commands.push(name)

    return { value: { command: name } }
  })
  on('ui.open', (_, e) => {
    w.opened.push(e as { focus?: boolean })
    if ((e as { focus?: boolean }).focus === true) w.isFocused = true

    return { value: { isPlaced: true } }
  })
  on('ui.close', () => ({ value: {} as never }))
  on('ui.panes', () => ({
    value: [{ id: 'ec-ide', title: 'ec-ide', isShown: true, isFocused: w.isFocused, isPlaced: true }] as never,
  }))
  on('ui.toast', (_, e) => {
    w.toasts.push(String((e as { text?: string }).text ?? e))

    return { value: undefined as never }
  })
  on('theme.set', () => ({ value: { isDrawn: false, reason: 'no-surface' } as never }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => {
    if (w.isCwdBroken === true) throw new Error('no cwd')

    return { value: '/repo' }
  })
  on('session.id', () => ({ value: 'sess-1' }))
  on('env.get', (_, e) => {
    const name = (e as { name?: string }).name

    return { value: (name === 'XDG_RUNTIME_DIR' ? RUNTIME : name === 'HERDR_PANE_ID' ? 'w1:p1' : undefined) as never }
  })
  w.clock = mock.clock(on, { now: 1_800_000_000_000 })
  on('fs.read', (_, e) => {
    if (String((e as { path: string }).path).endsWith('/project.json')) {
      if (w.project === undefined) throw new Error('ENOENT')

      return { value: w.project as never }
    }

    return { value: '{"name":"ec-ide","version":"9.8.7"}' as never }
  })
  on('fs.exists', (_, e) => ({
    value: (w.isMerging && String((e as { path: string }).path).endsWith('MERGE_HEAD')) as never,
  }))
  on('fs.list', () => ({ value: w.entries.map(one => ({ ...one, size: 0 })) as never }))
  on('fs.write', (_, e) => {
    const { path, text } = e as unknown as { path: string; text: string }
    w.writes.set(path, text)

    return { value: undefined as never }
  })
  on('process.run', (_, e) => {
    const argv = [...(e as { argv: readonly string[] }).argv]
    w.ran.push(argv)
    const line = argv.join(' ')

    if (line.includes('--show-toplevel')) {
      if (w.top === 'missing') throw new Error('spawn git ENOENT')
      if (w.top === 'not-repo') {
        return { value: { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' } as never }
      }
    }
    const stdout = line.includes('--porcelain=v2')
      ? ['# branch.oid abc', '# branch.head main', '# branch.upstream origin/main', '# branch.ab +2 -0',
          '1 M. N... 100644 100644 100644 a b src/app.ts'].join('\n')
      : line.startsWith('git log -1')
        ? w.log
        : line.includes('ls-files')
          ? '9000 src/app.ts\n1000 src/style.css\n'
          : line.includes('remote get-url')
            ? 'git@github.com:acme/acme.git\n'
            : line.includes('--git-path')
      ? ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'].map(mark => `.git/${mark}`).join('\n')
      : line.includes('rev-parse')
        ? '/repo\n'
        : line.includes('for-each-ref')
          ? 'main\nfeature/x\n'
          : line.includes('status')
            ? w.status
            : line.includes('worktree list')
              ? w.trees
              : line.includes('pane split')
                ? '{"result":{"pane":{"pane_id":"w1:p9"}}}'
                : ''

    return { value: { exitCode: line.includes('pane get') ? 1 : 0, stdout, stderr: '' } as never }
  })

  return w
}

const start = async ($: Engine, w: World, isFocused: boolean, bodyColumns = 46) => {
  w.isFocused = isFocused
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  const first = await $.ui.mount(pane(isFocused, bodyColumns))
  await first.press({ key: 'refresh' })
  // A drawing mounted while session.start's own refresh lands can keep the
  // older tree: draw again once the data is in.
  await first.unmount()

  return $.ui.mount(pane(isFocused, bodyColumns))
}

const legend = async (ui: Mounted) =>
  (await ui.findAll({ type: 'Button' }))
    .map(one => one.key ?? '')
    .filter(key => key.startsWith('key-') && key !== 'key-enter')
    .map(key => key.slice(4))

const marked = async (ui: Mounted) =>
  (await ui.findAll({ type: 'Button' })).filter(one => one.text.startsWith('❯')).map(one => one.key)

const ALLOWED = new Set(['claude', 'subtle', 'text', 'inverseText', 'success', 'warning', 'error', '#c084fc', '#60a5fa', '#f59e0b'])
const GIT_KEYS = ['commit', 'generate', 'push', 'stage-all', 'unstage-all', 'fetch', 'pull', 'insert']

// ── 5.2 – 5.3: colors, header, tabs, footer ─────────────────────────────────

test('NORMAL: header rule without folder or branch, numbered tabs, entry chords', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, false)

  const header = await ui.find({ key: 'header' })
  expect(header?.text.startsWith('── ec-ide v9.8.7 ─')).toBe(true)
  expect(header?.text).not.toContain('CODE')
  expect(header?.text).not.toContain('main')
  expect(await ui.find({ type: 'Text', text: /repo/ })).toBeUndefined()
  const tabs = await ui.find({ key: 'tabs' })
  expect(tabs?.text).toContain('1 Arquivos')
  expect(tabs?.text).toContain('4 Git')
  expect(tabs?.text).not.toContain(':')
  expect((await ui.find({ key: 'key-enter' }))?.text).toBe('ctrl+x 0 entrar · ctrl+x 1-4 abas')

  for (const one of await ui.findAll({ type: 'Text' })) {
    const { color, backgroundColor } = one.props as { color?: string; backgroundColor?: string }
    if (color !== undefined) expect(ALLOWED.has(color)).toBe(true)
    if (backgroundColor !== undefined) expect(ALLOWED.has(backgroundColor)).toBe(true)
  }
  await ui.unmount()
})

test('CODE in Git: tab keys first, 0 ajuda last; at 30 columns one row each', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, true, 30)

  expect((await ui.find({ key: 'header' }))?.text).toContain(' CODE ')
  await ui.press({ key: 'tab-git' })
  expect(await legend(ui)).toEqual([...GIT_KEYS, 'down', 'up', 'open', 'ends', 'collapse', 'help'])
  for (const key of ['header', 'tabs', 'keys']) {
    const box = await ui.find({ key })
    expect(box?.props.height).toBe(1)
    expect(box?.props.overflow).toBe('hidden')
  }
  await ui.unmount()
})

// ── 5.4: keymap per tab ─────────────────────────────────────────────────────

test('each tab draws (and arms) only its keys', async ($, on) => {
  const w = world(on)
  w.trees += '\nworktree /repo-feat\nHEAD def\nbranch refs/heads/feat\n'
  const ui = await start($, w, true)

  // Files: e only on a file row; h only below the root.
  expect(await legend(ui)).toEqual(['filter', 'down', 'up', 'open', 'ends', 'collapse', 'help'])
  await ui.press({ key: 'key-down' })
  await ui.press({ key: 'key-down' })
  expect(await marked(ui)).toEqual(['file:app.ts'])
  expect(await legend(ui)).toEqual(['filter', 'helix', 'down', 'up', 'open', 'ends', 'collapse', 'help'])
  w.ran.length = 0
  await ui.press({ key: 'key-helix' })
  expect(w.ran.some(argv => argv.join(' ').includes("hx '/repo/app.ts'"))).toBe(true)
  await ui.press({ key: 'dir:src' })
  expect(await legend(ui)).toContain('back')

  // Diffs: the list filters; an open diff has e and h, no f.
  await ui.press({ key: 'tab-diff' })
  expect(await legend(ui)).toEqual(['filter', 'down', 'up', 'open', 'ends', 'collapse', 'help'])
  await ui.press({ key: 'diff:novo.md' })
  expect(await legend(ui)).toEqual(['helix', 'down', 'up', 'open', 'back', 'ends', 'collapse', 'help'])

  // Trees: n and i to the field; z only on a removable worktree under the cursor.
  await ui.press({ key: 'tab-trees' })
  expect(await legend(ui)).toEqual(['create', 'insert', 'down', 'up', 'open', 'collapse', 'help'])
  await ui.press({ key: 'key-down' })
  expect(await legend(ui)).toEqual(['create', 'insert', 'remove', 'down', 'up', 'open', 'collapse', 'help'])

  // Git: o and z only while an operation waits.
  await ui.press({ key: 'tab-git' })
  expect(await legend(ui)).not.toContain('continue')
  expect(await legend(ui)).not.toContain('abort')

  // 6–9 are no Button's hotkey (5 is the Projeto tab); the old chords (alt+c, …) are no Button's action.
  const buttons = await ui.findAll({ type: 'Button' })
  // Only a trap (a no-op that keeps the key in the pane) holds them.
  const hotkeys = buttons
    .filter(one => !(one.key ?? '').startsWith('trap-'))
    .map(one => (one.props as { hotkey?: string }).hotkey)
  for (const key of ['6', '7', '8', '9', 'x']) {
    expect(hotkeys).not.toContain(key)
    expect(buttons.some(one => one.key === `trap-${key}`)).toBe(true)
  }
  const all = buttons.map(one => (one.props as { hotkey?: string }).hotkey).filter(Boolean)
  expect([...all].sort()).toEqual([...'abcdefghijklmnopqrstuvwxyz0123456789-'].sort())
  expect(buttons.map(one => (one.props as { action?: string }).action).filter(Boolean).sort()).toEqual([
    'app:cycleDiffBase',
    'app:toggleDiffNoiseFilter',
    'app:toggleDiffPreSession',
    'app:toggleReplTab',
    'diff:previousSource',
    'modelPicker:decreaseEffort',
  ])
  await ui.unmount()
})

test('c out of the Git tab commits nothing; z on the main worktree asks nothing', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, true)

  expect(await legend(ui)).not.toContain('commit')
  await ui.press({ key: 'tab-trees' })
  expect(await legend(ui)).not.toContain('remove')
  expect(await ui.find({ type: 'Text', text: /Nenhuma worktree além da principal/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^n nova worktree$/ })).toBeDefined()
  await ui.unmount()
})

test('alt+<tab>: a hidden tab switches in NORMAL, the shown one enters CODE; alt+0 enters', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, false)
  w.opened.length = 0

  await ui.press({ key: 'tab-git' })
  expect((await ui.find({ key: 'tabs' }))?.text).toContain(' 4 Git ')
  expect(w.opened.some(one => one.focus === true)).toBe(false)
  await ui.press({ key: 'tab-git' })
  expect(w.opened.some(one => one.focus === true)).toBe(true)
  w.opened.length = 0
  await ui.press({ key: 'brand' })
  expect(w.opened.some(one => one.focus === true)).toBe(true)
  await ui.unmount()
})

// ── 5.5: two presses ────────────────────────────────────────────────────────

test('abort: z, z aborts; z, j, z does not', async ($, on) => {
  const w = world(on)
  w.status = ['## main', 'UU conflito.ts', ''].join('\0')
  w.isMerging = true
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-git' })
  expect(await legend(ui)).toContain('continue')

  const aborted = () => w.ran.some(argv => argv.join(' ') === 'git merge --abort')
  await ui.press({ key: 'key-abort' })
  expect((await ui.find({ key: 'key-abort' }))?.text).toContain('abortar? z de novo')
  await ui.press({ key: 'key-down' })
  expect((await ui.find({ key: 'key-abort' }))?.text).not.toContain('de novo')
  await ui.press({ key: 'key-abort' })
  expect(aborted()).toBe(false)
  await ui.press({ key: 'key-abort' })
  expect(aborted()).toBe(true)
  await ui.unmount()
})

test('nosso by the cursor: l, l', async ($, on) => {
  const w = world(on)
  w.status = ['## main', 'UU conflito.ts', ''].join('\0')
  w.isMerging = true
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-git' })

  await ui.press({ key: 'key-down' })
  await ui.press({ key: 'key-down' })
  expect(await marked(ui)).toEqual(['c-ours:conflito.ts'])
  await ui.press({ key: 'key-open' })
  expect(w.ran.some(argv => argv[1] === 'checkout')).toBe(false)
  expect((await ui.find({ key: 'c-ours:conflito.ts' }))?.text).toContain('nosso? l de novo')
  await ui.press({ key: 'key-open' })
  expect(w.ran).toContainEqual(['git', 'checkout', '--ours', '--', 'conflito.ts'])
  await ui.unmount()
})

test('merge: l, l merges; l, k does not', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-git' })
  const merged = () => w.ran.some(argv => argv[1] === 'merge')

  await ui.press({ key: 'key-up' }) // the last row: the merge of feature/x
  expect(await marked(ui)).toEqual(['merge:feature/x'])
  await ui.press({ key: 'key-open' })
  expect((await ui.find({ key: 'merge:feature/x' }))?.text).toContain('merge? l de novo')
  await ui.press({ key: 'key-up' })
  await ui.press({ key: 'key-down' })
  expect((await ui.find({ key: 'merge:feature/x' }))?.text).not.toContain('de novo')
  await ui.press({ key: 'key-open' })
  expect(merged()).toBe(false)
  await ui.press({ key: 'key-open' })
  expect(w.ran).toContainEqual(['git', 'merge', '--no-edit', 'feature/x'])
  await ui.unmount()
})

test('remove worktree: z, z', async ($, on) => {
  const w = world(on)
  w.trees += '\nworktree /repo-feat\nHEAD def\nbranch refs/heads/feat\n'
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-trees' })

  await ui.press({ key: 'key-down' })
  await ui.press({ key: 'key-remove' })
  expect((await ui.find({ key: 'key-remove' }))?.text).toContain('remover? z de novo')
  expect(w.ran.some(argv => argv.join(' ').includes('worktree remove'))).toBe(false)
  await ui.press({ key: 'key-remove' })
  expect(w.ran).toContainEqual(['git', 'worktree', 'remove', '/repo-feat'])
  await ui.unmount()
})

// ── 5.6: mode ───────────────────────────────────────────────────────────────

test('the status line shows only the mode, and ec-ide.mode follows it', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, false)
  const fileMode = () => JSON.parse(w.writes.get(MODE_FILE) ?? '{}').mode as string

  expect(fileMode()).toBe('normal')
  let status = await $.ui.mount(STATUS_LINE)
  expect((await status.findAll({ type: 'Text' })).length).toBe(0)
  await status.unmount()

  await ui.press({ key: 'brand' })
  expect(fileMode()).toBe('code')
  status = await $.ui.mount(STATUS_LINE)
  expect((await status.findAll({ type: 'Text' })).map(one => one.text)).toEqual([' CODE · ec-ide '])
  await status.unmount()

  await ui.press({ key: 'tab-git' })
  await ui.press({ key: 'message-focus' })
  expect(fileMode()).toBe('insert')
  status = await $.ui.mount(STATUS_LINE)
  expect(await status.find({ type: 'Text', text: /^ INSERT · ec-ide $/ })).toBeDefined()
  await status.unmount()

  w.isFocused = false
  await w.clock.advance(1000)
  expect(fileMode()).toBe('normal')
  await ui.unmount()
})

// ── 5.7: help, filter, empty states and git errors ──────────────────────────

test('0 opens the grouped help in place of the tab, 0 closes it', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-git' })

  await ui.press({ key: 'key-help' })
  for (const group of [/^Comum$/, /^Esta aba$/, /^Pelo prompt$/]) {
    expect(await ui.find({ type: 'Text', text: group })).toBeDefined()
  }
  expect(await ui.find({ type: 'Text', text: /^c\s+commit$/ })).toBeDefined()
  expect(await ui.find({ key: 'commit' })).toBeUndefined()
  await ui.press({ key: 'key-help' })
  expect(await ui.find({ type: 'Text', text: /^Pelo prompt$/ })).toBeUndefined()
  expect(await ui.find({ key: 'commit' })).toBeDefined()
  await ui.unmount()
})

test('the Files filter: this folder only, cleared by a folder or tab change', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, true)
  const fileMode = () => JSON.parse(w.writes.get(MODE_FILE) ?? '{}').mode as string
  const rows = async () =>
    (await ui.findAll({ type: 'Button' })).map(one => one.key ?? '').filter(key => /^(dir|file):/.test(key))

  // The cursor on app.ts, which the filter hides: it goes to the first left.
  await ui.press({ key: 'key-down' })
  await ui.press({ key: 'key-down' })
  await ui.press({ key: 'key-filter' })
  expect(fileMode()).toBe('insert')
  await ui.input({ key: 'filter', text: 'MD' })
  expect(await rows()).toEqual(['file:notes.md', 'file:novo.md'])
  expect((await ui.find({ key: 'filter-line' }))?.text).toBe('filtro: MD ×')
  expect(await marked(ui)).toEqual(['file:notes.md'])
  expect(fileMode()).toBe('code')

  await ui.press({ key: 'key-filter' })
  expect((await ui.find({ key: 'filter' }))?.props.value).toBe('MD')
  await ui.input({ key: 'filter', text: '' })
  expect((await rows()).length).toBe(4)

  await ui.press({ key: 'key-filter' })
  await ui.input({ key: 'filter', text: 'zzz' })
  expect(await ui.find({ type: 'Text', text: /nada com «zzz»/ })).toBeDefined()

  await ui.press({ key: 'filter-clear' })
  expect((await rows()).length).toBe(4)
  await ui.press({ key: 'key-filter' })
  await ui.input({ key: 'filter', text: 'src' })
  await ui.press({ key: 'dir:src' })
  expect(await ui.find({ key: 'filter-line' })).toBeUndefined()
  await ui.press({ key: 'key-filter' })
  await ui.input({ key: 'filter', text: 'md' })
  await ui.press({ key: 'tab-diff' })
  expect(await ui.find({ key: 'filter-line' })).toBeUndefined()
  await ui.unmount()
})

test('the Diffs filter goes by path', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-diff' })
  const rows = async () =>
    (await ui.findAll({ type: 'Button' })).map(one => one.key ?? '').filter(key => key.startsWith('diff:'))

  await ui.press({ key: 'key-filter' })
  await ui.input({ key: 'filter', text: 'src/' })
  expect(await rows()).toEqual(['diff:src/app.ts'])
  await ui.unmount()
})

test('git missing: says how to fix it', async ($, on) => {
  const w = world(on)
  w.top = 'missing'
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-git' })
  expect(await ui.find({ type: 'Text', text: /`git` não encontrado/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /instale o git ou confira o PATH/ })).toBeDefined()
  await ui.unmount()
})

test('not a repository: suggests git init', async ($, on) => {
  const w = world(on)
  w.top = 'not-repo'
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-diff' })
  expect(await ui.find({ type: 'Text', text: /esta pasta não é um repositório git/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /git init/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /não encontrado/ })).toBeUndefined()
  await ui.unmount()
})

// ── Collapse ([-] / -) ──────────────────────────────────────────────────────

const bandOf = ($: Engine) =>
  $.ui.mount({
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
  } as never)

test('- closes the pane into a row above the prompt; the row reopens it focused', async ($, on) => {
  const w = world(on)
  const ui = await start($, w, true)

  const before = await bandOf($)
  expect(await before.find({ key: 'reopen' })).toBeUndefined()
  // Open, an unseen Button keeps the chord alive for a hidden dock tab.
  expect(await before.find({ key: 'enter-hidden' })).toBeDefined()
  await before.unmount()

  expect((await ui.find({ key: 'collapse' }))?.text).toBe('[-]')
  await ui.press({ key: 'key-collapse' }) // - in CODE
  await ui.unmount()

  const band = await bandOf($)
  const row = await band.find({ key: 'reopen' })
  expect(row?.text).toBe('── ec-ide [+] ctrl+x 0 abre')
  w.opened.length = 0
  await band.press({ key: 'reopen' })
  expect(w.opened.some(one => one.focus === true)).toBe(true)
  await band.unmount()

  const after = await bandOf($)
  expect(await after.find({ key: 'reopen' })).toBeUndefined()
  await after.unmount()
})

// ── Projeto: read by the ide itself (project/collect.ts) ────────────────────

const lsFiles = (w: World) => w.ran.filter(argv => argv.includes('ls-files')).length

const projeto = async ($: Engine) =>
  (await $.command.run({ command: 'ec-projeto', args: '' } as Parameters<typeof $.command.run>[0])).text ?? ''

test('Projeto: the ide alone reads the project; a stale project.json is ignored', async ($, on) => {
  const w = world(on)
  w.project = JSON.stringify({ name: 'velho', root: '/old', isRepo: false, langs: [], stack: [] })
  w.entries.push({ name: 'package.json', kind: 'file' })
  const ui = await start($, w, true)

  await ui.press({ key: 'tab-project' })
  await ui.unmount()
  const tab = await $.ui.mount(pane(true))
  expect((await tab.find({ key: 'tabs' }))?.text).toContain('Projeto')
  expect(await tab.find({ type: 'Text', text: /repo v9\.8\.7/ })).toBeDefined()
  expect(await tab.find({ type: 'Text', text: /1 staged/ })).toBeDefined()
  expect(await tab.find({ type: 'Text', text: /TypeScript/ })).toBeDefined()
  expect(await tab.find({ type: 'Text', text: /acme\/acme/ })).toBeDefined()
  expect(await tab.find({ type: 'Text', text: /velho|project-glance/ })).toBeUndefined()
  await tab.unmount()
})

test('Projeto: a turn that commits shows the new commit; r and every 20 s read again', async ($, on) => {
  const w = world(on)
  on('turn.complete', (_, e) => ({ text: (e as { answer: string }).answer }))
  const ui = await start($, w, true)
  await ui.press({ key: 'tab-project' })
  await ui.unmount()

  w.log = '1234567\t1800000000\tfix: novo commit\n'
  await $.turn.complete({ turnId: 't1', answer: 'feito', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  const shown = await $.ui.mount(pane(true))
  expect(await shown.find({ type: 'Text', text: /novo commit/ })).toBeDefined()

  const before = lsFiles(w)
  await shown.press({ key: 'refresh' })
  expect(lsFiles(w)).toBe(before + 1)
  await w.clock.advance(20_000)
  expect(lsFiles(w)).toBeGreaterThan(before + 1)
  await shown.unmount()
})

test('/ec-projeto: waits for the first read, with the pane collapsed too', async ($, on) => {
  const w = world(on)
  w.entries.push({ name: 'package.json', kind: 'file' })
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  expect(w.commands).toContain('ec-projeto')
  expect(w.commands).not.toContain('projeto')
  expect(w.commands).not.toContain('sidebar')

  const text = await projeto($)
  expect(text).toContain('repo v9.8.7 — /repo')
  expect(text).toContain('último commit: 96206aa feat: glance')
  expect(text).toContain('stack:')

  const ui = await $.ui.mount(pane(true))
  await ui.press({ key: 'brand' })
  await ui.press({ key: 'key-collapse' })
  await ui.unmount()
  expect(await projeto($)).toContain('repo v9.8.7')
})

test('/ec-projeto with nothing read: says it could not', async ($, on) => {
  world(on).isCwdBroken = true
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })

  expect(await projeto($)).toBe('Não consegui ler o projeto.')
})
