import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type {
  Change,
  Entry,
  Operation,
  Palette,
  PaletteName,
  Repo,
  Tab,
  View,
  Worktree,
} from '../types'
import {
  NEON_PALETTE,
  NEON_THEME,
  currentGeneration,
  loadTheme,
  lookOf,
} from './omarchy-theme.js'

type Engine = EngineInterface

const PLUGIN = 'ide'
const PANE = 'ide'
const TITLE = 'claude-ide'
const REFRESH_MS = 6000
const MAX_ENTRIES = 300
// The branches the git tab offers to merge, the most recently touched first.
const MAX_BRANCHES = 8
const MAX_DIFF_LINES = 400
const MAX_PROMPT_DIFF = 14000
// The four key legends on one row: "j: alt+↓  k: alt+↑  l: alt+l abre  alt+h volta".
const KEYS_COLUMNS = 46

// The palette, the Omarchy theme's colors (neon without one). Raw colors: the
// terminal draws them as written. Each drawing seats them from the `theme` atom.
let CYAN = NEON_PALETTE.cyan
let PINK = NEON_PALETTE.pink
let GREEN = NEON_PALETTE.green
let YELLOW = NEON_PALETTE.yellow
let ORANGE = NEON_PALETTE.orange
let PURPLE = NEON_PALETTE.purple
let RED = NEON_PALETTE.red
let MUTED = NEON_PALETTE.muted
let INK = NEON_PALETTE.ink

const usePalette = (palette: Palette): Palette => {
  ;({ cyan: CYAN, pink: PINK, green: GREEN, yellow: YELLOW, orange: ORANGE } = palette)
  ;({ purple: PURPLE, red: RED, muted: MUTED, ink: INK } = palette)
  return palette
}

/** Seats the palette of the theme in use; a change of it redraws the reader. */
const seatPalette = async ($: Engine): Promise<Palette> =>
  usePalette((await read($, theme)).palette)

// Nerd Font glyphs, written as escapes so no editor mangles them.
const ICON = {
  logo: '',
  files: '',
  diff: '',
  trees: '',
  git: '',
  folder: '',
  file: '',
  up: '',
  back: '',
  refresh: '',
  plus: '',
  minus: '',
  check: '',
  magic: '',
  commit: '',
  push: '',
  trash: '',
  edit: '',
  dot: '',
  home: '',
  warn: '',
  spin: '',
  merge: '\ue727',
  branch: '\ue725',
  pull: '\uf019',
  fetch: '\uf0ed',
  play: '\uf04b',
  stop: '\uf00d',
} as const

const FILE_ICONS: Record<string, readonly [string, PaletteName]> = {
  php: ['', 'purple'],
  js: ['', 'yellow'],
  mjs: ['', 'yellow'],
  cjs: ['', 'yellow'],
  jsx: ['', 'cyan'],
  ts: ['', 'cyan'],
  tsx: ['', 'cyan'],
  vue: ['', 'green'],
  json: ['', 'yellow'],
  md: ['', 'cyan'],
  css: ['', 'cyan'],
  scss: ['', 'pink'],
  html: ['', 'orange'],
  py: ['', 'yellow'],
  rs: ['', 'orange'],
  go: ['', 'cyan'],
  rb: ['', 'red'],
  sh: ['', 'green'],
  bash: ['', 'green'],
  zsh: ['', 'green'],
  toml: ['', 'muted'],
  yaml: ['', 'muted'],
  yml: ['', 'muted'],
  lock: ['', 'muted'],
  env: ['', 'yellow'],
  sql: ['', 'pink'],
  png: ['', 'purple'],
  jpg: ['', 'purple'],
  jpeg: ['', 'purple'],
  svg: ['', 'purple'],
  gif: ['', 'purple'],
  webp: ['', 'purple'],
}

const EMPTY_VIEW: View = {
  tab: 'files',
  dir: '',
  diffPath: '',
  message: '',
  busy: '',
  armed: '',
  cursor: '',
}

const EMPTY_REPO: Repo = {
  root: '',
  isRepo: false,
  branch: '',
  hasUpstream: false,
  ahead: 0,
  behind: 0,
  changes: [],
  worktrees: [],
  entries: [],
  diff: '',
  branches: [],
  operation: '',
}

// Change a tag when its value's fields change: a reload keeps what was stored.
const view = atom({ plugin: 'ide', key: 'view' } as const, EMPTY_VIEW, {
  shape: 'view-2',
})
const repo = atom({ plugin: 'ide', key: 'repo' } as const, EMPTY_REPO, {
  shape: 'repo-2',
})
const theme = atom({ plugin: 'ide', key: 'theme' } as const, NEON_THEME, {
  shape: 'theme-1',
})

// How often the Omarchy theme is looked at: one tiny file, so a switch shows fast.
const THEME_MS = 2000

/**
 * Follows the Omarchy theme: on a new generation, reads its colors, repaints
 * the desktop look and redraws what reads the palette. `isForced` repaints
 * even when the generation is the one stored (a new session's first look).
 */
const followTheme = async ($: Engine, isForced = false) => {
  const generation = await currentGeneration($)
  const stored = await read($, theme)
  if (!isForced && generation === stored.generation) {
    return
  }
  const next = await loadTheme($, generation)
  await update($, theme, () => next)
  try {
    await $.theme.set(lookOf(next))
  } catch (error) {
    $.ui.log(`${PLUGIN}: ${String(error)}`, { to: 'debug' })
  }
}

// What the person is typing in the message field. Kept out of `$.state` so a
// key does not redraw the pane under the field; a reload falls back to the
// stored message.
let draft: string | undefined
let isRefreshing = false
// The manifest's version, read once per load: a release rewrites the manifest
// and reloads the module, so the header never shows a stale one.
let versionRead: Promise<string> | undefined

const readVersion = ($: Engine): Promise<string> =>
  (versionRead ??= (async () => {
    try {
      const manifest: unknown = JSON.parse(
        await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`),
      )
      const stated = (manifest as { version?: unknown }).version

      return typeof stated === 'string' ? stated : ''
    } catch {
      return ''
    }
  })())

const basename = (path: string): string => path.split('/').filter(Boolean).pop() ?? path
const dirname = (path: string): string => path.split('/').slice(0, -1).join('/')
const join = (root: string, rest: string): string => (rest === '' ? root : `${root}/${rest}`)
const shellQuote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`
const firstLine = (text: string): string => text.trim().split('\n')[0] ?? ''

const isStaged = (change: Change): boolean => change.x !== ' ' && change.x !== '?'
const isUnstaged = (change: Change): boolean => change.y !== ' '
// The pairs `git status` gives a path both sides changed and git could not join.
const CONFLICT_PAIRS = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])
const isConflict = (change: Change): boolean => CONFLICT_PAIRS.has(change.x + change.y)

type Ran = { exitCode: number; stdout: string; stderr: string }

const run = async (
  $: Engine,
  argv: readonly string[],
  cwd?: string,
  timeoutMs = 20000,
): Promise<Ran> => {
  try {
    const init = cwd === undefined || cwd === '' ? { timeoutMs } : { cwd, timeoutMs }
    const { exitCode, stdout, stderr } = await $.process.run(argv, init)

    return { exitCode, stdout, stderr }
  } catch (error) {
    return { exitCode: -1, stdout: '', stderr: String(error) }
  }
}

const git = (
  $: Engine,
  cwd: string,
  args: readonly string[],
  timeoutMs?: number,
): Promise<Ran> => run($, ['git', ...args], cwd, timeoutMs)

const parseStatus = (
  stdout: string,
): Pick<Repo, 'branch' | 'hasUpstream' | 'ahead' | 'behind' | 'changes'> => {
  const parsed = { branch: '', hasUpstream: false, ahead: 0, behind: 0, changes: [] as Change[] }
  const parts = stdout.split('\0')

  for (let index = 0; index < parts.length; index++) {
    const part = parts[index] ?? ''

    if (part.startsWith('## ')) {
      const head = part.slice(3)
      const name = head.replace(/^No commits yet on /, '').split('...')[0] ?? ''
      parsed.branch = (name.split(' ')[0] ?? '') === 'HEAD' ? 'HEAD solto' : name.split(' ')[0] ?? ''
      parsed.hasUpstream = head.includes('...')
      parsed.ahead = Number(/ahead (\d+)/.exec(head)?.[1] ?? 0)
      parsed.behind = Number(/behind (\d+)/.exec(head)?.[1] ?? 0)
    } else if (part.length > 3) {
      const x = part[0] ?? ' '
      const y = part[1] ?? ' '
      parsed.changes.push({ path: part.slice(3), x, y, added: 0, removed: 0 })

      // A rename or copy is followed by the path it came from.
      if (x === 'R' || x === 'C') {
        index++
      }
    }
  }

  return parsed
}

const parseWorktrees = (stdout: string, root: string): Worktree[] =>
  stdout
    .split('\n\n')
    .map(block => block.trim())
    .filter(block => block.startsWith('worktree '))
    .map((block, index) => {
      const lines = block.split('\n')
      const path = (lines[0] ?? '').slice('worktree '.length)
      const branchLine = lines.find(line => line.startsWith('branch '))
      const branch =
        branchLine === undefined
          ? lines.includes('bare')
            ? 'bare'
            : 'HEAD solto'
          : branchLine.slice('branch '.length).replace(/^refs\/heads\//, '')

      return { path, branch, isCurrent: path === root, isMain: index === 0 }
    })

// What git leaves in its folder while each operation waits for the person.
const OPERATION_MARKS: readonly (readonly [string, Exclude<Operation, ''>])[] = [
  ['MERGE_HEAD', 'merge'],
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
]

const readOperation = async ($: Engine, root: string): Promise<Operation> => {
  const ran = await git($, root, ['rev-parse', ...OPERATION_MARKS.flatMap(([mark]) => ['--git-path', mark])])
  const paths = ran.exitCode === 0 ? ran.stdout.split('\n').filter(Boolean) : []

  for (const [index, [, operation]] of OPERATION_MARKS.entries()) {
    const path = paths[index]

    const isThere =
      path !== undefined &&
      (await $.fs.exists(path.startsWith('/') ? path : join(root, path)).catch(() => false))

    if (isThere) {
      return operation
    }
  }

  return ''
}

const readDiff = async ($: Engine, root: string, change: Change | undefined, path: string) => {
  if (path === '') {
    return ''
  }
  const ran =
    change !== undefined && change.x === '?'
      ? await git($, root, ['diff', '--no-color', '--no-index', '--', '/dev/null', path])
      : await git($, root, ['diff', '--no-color', 'HEAD', '--', path])
  const lines = ran.stdout.split('\n')

  return lines.length > MAX_DIFF_LINES
    ? `${lines.slice(0, MAX_DIFF_LINES).join('\n')}\n`
    : ran.stdout
}

const listEntries = async ($: Engine, folder: string): Promise<Entry[]> => {
  try {
    const listed = await $.fs.list(folder)

    return listed
      .filter(entry => entry.name !== '.git')
      .map(entry => ({ name: entry.name, isDir: entry.kind === 'dir' }))
      .sort((a, b) =>
        a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1,
      )
      .slice(0, MAX_ENTRIES)
  } catch {
    return []
  }
}

/** Reads the disk and git again, and writes only what changed. */
const refresh = async ($: Engine): Promise<void> => {
  if (isRefreshing) {
    return
  }
  isRefreshing = true

  try {
    const cwd = await $.session.cwd()
    const top = await git($, cwd, ['rev-parse', '--show-toplevel'])
    const isRepo = top.exitCode === 0 && top.stdout.trim() !== ''
    const root = isRepo ? top.stdout.trim() : cwd
    const chosen = await read($, view)
    const fresh: Repo = { ...EMPTY_REPO, root, isRepo }

    if (isRepo) {
      const [status, numstat, trees, heads, operation] = await Promise.all([
        git($, root, ['status', '--porcelain=v1', '-b', '-z', '-uall']),
        git($, root, ['diff', '--numstat', 'HEAD']),
        git($, root, ['worktree', 'list', '--porcelain']),
        git($, root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads']),
        readOperation($, root),
      ])
      Object.assign(fresh, parseStatus(status.stdout))
      fresh.operation = operation
      fresh.branches = heads.stdout
        .split('\n')
        .filter(name => name !== '' && name !== fresh.branch)
        .slice(0, MAX_BRANCHES)
      const counts = new Map<string, readonly [number, number]>()

      for (const line of numstat.stdout.split('\n')) {
        const [added, removed, path] = line.split('\t')

        if (path !== undefined) {
          counts.set(path, [Number(added) || 0, Number(removed) || 0])
        }
      }
      fresh.changes = fresh.changes.map(change => {
        const [added, removed] = counts.get(change.path) ?? [0, 0]

        return { ...change, added, removed }
      })
      fresh.worktrees = parseWorktrees(trees.stdout, root)
      fresh.diff = await readDiff(
        $,
        root,
        fresh.changes.find(change => change.path === chosen.diffPath),
        chosen.diffPath,
      )
    }
    fresh.entries = await listEntries($, join(root, chosen.dir))
    const before = JSON.stringify(await read($, repo))

    if (JSON.stringify(fresh) !== before) {
      await update($, repo, () => fresh)
    }
  } catch (error) {
    $.ui.log(`${PLUGIN}: ${String(error)}`, { to: 'debug' })
  } finally {
    isRefreshing = false
  }
}

const patch = ($: Engine, change: Partial<View>): Promise<View> =>
  update($, view, current => ({ ...current, ...change }))

/** Runs one action under a busy line, tells a failure, then reads again. */
const busy = async ($: Engine, line: string, action: () => Promise<void>): Promise<void> => {
  await patch($, { busy: line })

  try {
    await action()
  } catch (error) {
    $.ui.toast(`${ICON.warn} ${String(error)}`)
  }
  await patch($, { busy: '' })
  await refresh($)
}

const fail = ($: Engine, what: string, ran: Ran): boolean => {
  if (ran.exitCode === 0) {
    return false
  }
  $.ui.toast(`${ICON.warn} ${what}: ${firstLine(ran.stderr || ran.stdout) || `saiu com ${ran.exitCode}`}`)

  return true
}

/**
 * Opens the file in Helix as a modal: a herdr pane, zoomed over the whole
 * tab, that closes itself when Helix exits and gives the screen back.
 */
const openHelix = async ($: Engine, root: string, path: string): Promise<void> => {
  const file = join(root, path)
  const herdrPane = await $.env.get('HERDR_PANE_ID')

  if (herdrPane === undefined || herdrPane === '') {
    // No herdr: the desktop's default terminal, in a window of its own.
    void (async () => {
      try {
        for await (const _ of $.process.spawn({ argv: ['xdg-terminal-exec', 'hx', file], cwd: root })) {
          // The window's life is the loop's; nothing to read.
        }
      } catch (error) {
        $.ui.toast(`${ICON.warn} Helix: ${String(error)}`)
      }
      await refresh($)
    })()

    return
  }
  const split = await run($, [
    'herdr', 'pane', 'split', herdrPane, '--direction', 'right', '--cwd', root, '--focus',
  ])

  if (fail($, 'herdr', split)) {
    return
  }
  const id = /"pane_id":"([^"]+)"/.exec(split.stdout)?.[1]

  if (id === undefined) {
    $.ui.toast(`${ICON.warn} herdr não disse qual pane abriu`)

    return
  }
  await run($, ['herdr', 'pane', 'zoom', id, '--on'])
  const started = await run($, ['herdr', 'pane', 'run', id, `hx ${shellQuote(file)}; exit`])

  if (fail($, 'herdr', started)) {
    await run($, ['herdr', 'pane', 'close', id])

    return
  }
  // Read git again once the editor's pane is gone.
  const watch = $.clock.every(1500, () => {
    void (async () => {
      const alive = await run($, ['herdr', 'pane', 'get', id])

      if (alive.exitCode !== 0) {
        watch.cancel()
        await refresh($)
      }
    })()
  })
}

const SYSTEM = [
  'Você escreve mensagens de commit no padrão Conventional Commits, em português do Brasil.',
  'Responda somente com a mensagem, nada antes nem depois.',
  'Primeira linha: tipo(escopo opcional): resumo, no imperativo, em minúsculas, sem ponto final, com até 72 caracteres.',
  'Tipos: feat, fix, refactor, docs, style, test, chore, perf, build, ci.',
  'Só quando a mudança pedir, uma linha em branco e até três tópicos curtos iniciados por "- ".',
  'Sem cercas de código, sem aspas em volta, sem trailers, sem Co-Authored-By e sem citar IA ou ferramentas.',
].join('\n')

const generateMessage = async ($: Engine, root: string): Promise<string | undefined> => {
  const [stat, diff] = await Promise.all([
    git($, root, ['diff', '--cached', '--stat']),
    git($, root, ['diff', '--cached', '--no-color']),
  ])
  const body =
    diff.stdout.length > MAX_PROMPT_DIFF
      ? `${diff.stdout.slice(0, MAX_PROMPT_DIFF)}\n[diff cortado]`
      : diff.stdout
  const answer = await $.model.complete({
    model: 'haiku',
    system: SYSTEM,
    prompt: `Resumo:\n${stat.stdout}\nDiff staged:\n${body}`,
    maxTokens: 400,
    timeoutMs: 45000,
  })

  if (!answer.isAnswered) {
    $.ui.toast(`${ICON.warn} não consegui gerar a mensagem (${answer.reason})`)

    return undefined
  }

  return answer.text
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/\n?```\s*$/, '')
    .split('\n')
    .filter(line => !/^\s*co-authored-by:/i.test(line))
    .join('\n')
    .trim()
}


const openPane = ($: Engine, isFocusAsked = false) =>
  $.ui.open({
    id: PANE,
    title: TITLE,
    columns: 46,
    backgroundColor: 'transparent',
    ...(isFocusAsked ? { focus: true as const } : {}),
  })

/** Asks for the ring on one element; a refusal or a surface without one is a no. */
const focusOn = async ($: Engine, key: string): Promise<boolean> => {
  try {
    return (await $.ui.focus({ requestId: PANE, key })).deny === undefined
  } catch {
    return false
  }
}

/** From the prompt (an alt chord), the field's ring needs the pane's keys first. */
const focusField = async ($: Engine, key: string): Promise<boolean> => {
  await openPane($, true)
  return focusOn($, key)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'sidebar',
      description: 'Abre ou fecha a coluna lateral (arquivos, diffs, worktrees, git)',
    })

    // Desktop and mobile paint the look; the terminal gets the theme's colors
    // from the pane and the status line below.
    await followTheme($, true)
    $.clock.every(THEME_MS, () => void followTheme($))
    await patch($, { busy: '', armed: '' })
    void refresh($)
    // An open pane keeps the background it was opened with: seat it anew.
    void (async () => {
      await $.ui.close({ id: PANE }).catch(() => undefined)
      await openPane($)
    })()
    $.clock.every(REFRESH_MS, () => void refresh($))

    return next(e)
  })

  on('command.run', { command: 'sidebar' }, async $ => {
    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)

    if (isOpen) {
      await $.ui.close({ id: PANE })

      return { text: 'Coluna lateral fechada.' }
    }
    await openPane($)
    void refresh($)

    return { text: 'Coluna lateral aberta.' }
  })

  // The terminal's share of the theme: one bright row under the
  // person's own status line.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { Box, Text } = $.ui.resolve(e)
    await seatPalette($)
    const state = await read($, repo)
    const beneath = await next(e)

    if (!state.isRepo) {
      return beneath
    }
    const staged = state.changes.filter(isStaged).length

    return (
      <Box flexDirection="column">
        {beneath}
        <Box flexDirection="row" gap={1}>
          <Text color={PINK} bold>
            {ICON.git} {state.branch}
          </Text>
          <Text color={state.changes.length === 0 ? GREEN : YELLOW}>
            {state.changes.length === 0
              ? `${ICON.check} limpo`
              : `${ICON.dot} ${state.changes.length} alterado${state.changes.length === 1 ? '' : 's'}`}
          </Text>
          {staged > 0 && (
            <Text color={GREEN}>
              {ICON.plus} {staged} staged
            </Text>
          )}
          {state.ahead > 0 && <Text color={CYAN}>↑{state.ahead}</Text>}
          {state.behind > 0 && <Text color={ORANGE}>↓{state.behind}</Text>}
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Code } = $.ui.resolve(e)
    const palette = await seatPalette($)
    const chosen = await read($, view)
    const state = await read($, repo)
    const version = await readVersion($)
    const width = Math.max(20, e.props.bodyColumns)
    const byPath = new Map(state.changes.map(change => [change.path, change]))

    const statusColor = (change: Change): string =>
      change.x === '?' ? GREEN : change.x === 'D' || change.y === 'D' ? RED : change.x === 'A' ? GREEN : YELLOW
    const statusMark = (change: Change): string =>
      change.x === '?' ? 'N' : change.y !== ' ' ? change.y : change.x

    // A mod has no key of its own from the prompt: each tab borrows an engine
    // action the person binds to alt+1..4 in ~/.claude/keybindings.json. The
    // engine keeps the action while its own handler (the diff panel) is up.
    // The chord of the tab already shown asks for the keyboard instead.
    const TABS: readonly (readonly [Tab, string, string, string, string])[] = [
      ['files', ICON.files, 'Arquivos', '1', 'app:toggleDiffNoiseFilter'],
      ['diff', ICON.diff, 'Diffs', '2', 'app:toggleDiffPreSession'],
      ['trees', ICON.trees, 'Trees', '3', 'app:cycleDiffBase'],
      ['git', ICON.git, 'Git', '4', 'app:toggleReplTab'],
    ]

    const header = (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Box key="brand" flexDirection="row">
            <Text color={PINK} bold>
              {ICON.logo} {TITLE}
            </Text>
            {version !== '' && <Text color={MUTED}> v{version}</Text>}
          </Box>
          <Button key="refresh" plain hotkey="r" action="help:dismiss" onPress={() => refresh($)}>
            <Text color={CYAN}>{ICON.refresh}</Text>
          </Button>
        </Box>
        <Text color={PURPLE} wrap="truncate-end">
          {ICON.folder} {basename(state.root)}
          {state.isRepo ? `  ${ICON.git} ${state.branch}` : ''}
          {state.ahead > 0 ? `  ↑${state.ahead}` : ''}
          {state.behind > 0 ? `  ↓${state.behind}` : ''}
        </Text>
        <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
          {TABS.map(([tab, icon, label, hotkey, action]) => (
            <Button
              key={`tab-${tab}`}
              plain
              hotkey={hotkey}
              action={action}
              onPress={async () => {
                if (chosen.tab === tab && !e.props.isFocused) {
                  await openPane($, true)
                }
                await patch($, { tab, armed: '', cursor: '' })
                await refresh($)
              }}
            >
              {chosen.tab === tab ? (
                <Text color={INK} backgroundColor={CYAN} bold>
                  {` ${icon} ${label} `}
                </Text>
              ) : (
                <Text color={MUTED}>
                  {icon} {label}
                </Text>
              )}
            </Button>
          ))}
        </Box>
        <Text color={PINK} wrap="clip">
          {'━'.repeat(width)}
        </Text>
        {chosen.busy !== '' && (
          <Text color={YELLOW}>
            {ICON.spin} {chosen.busy}
          </Text>
        )}
      </Box>
    )

    const empty = (words: string) => (
      <Text color={MUTED} italic>
        {words}
      </Text>
    )

    // The rows of the tab in the order drawn, each with what a press does:
    // what the cursor walks and opens, with no need of the pane's focus.
    const acts: (readonly [string, () => unknown])[] = []
    const act = <F extends () => unknown>(key: string, press: F): F => {
      acts.push([key, press])

      return press
    }
    const sel = (key: string) =>
      chosen.cursor === key ? (
        <Text color={PINK} bold>
          {'❯ '}
        </Text>
      ) : (
        ''
      )

    const move = async (by: 1 | -1) => {
      if (acts.length === 0) {
        return
      }
      const at = acts.findIndex(([key]) => key === chosen.cursor)
      const to = at === -1 ? (by === 1 ? 0 : acts.length - 1) : (at + by + acts.length) % acts.length
      const cursor = acts[to]?.[0] ?? ''
      await patch($, { cursor, armed: '' })
      // Best effort: a surface that cannot scroll leaves the row where it is.
      await $.ui.scroll({ to: { key: cursor }, in: PANE }).catch(() => undefined)
    }
    const open = async () => {
      const hit = acts.find(([key]) => key === chosen.cursor)

      if (hit === undefined) {
        await move(1)

        return
      }
      await hit[1]()
    }
    // Up a folder, or out of a diff, with the cursor on what was left.
    const back = async () => {
      if (chosen.tab === 'files' && chosen.dir !== '') {
        await patch($, { dir: dirname(chosen.dir), cursor: `dir:${basename(chosen.dir)}` })
      } else if (chosen.tab === 'diff' && chosen.diffPath !== '') {
        await patch($, { diffPath: '', cursor: `diff:${chosen.diffPath}` })
      } else {
        return
      }
      await refresh($)
    }

    // Each borrows an engine action, as the tabs do: the person binds
    // alt+l and alt+h to them in ~/.claude/keybindings.json. alt+↓ and alt+↑
    // are the engine's own chords for the two it borrows to walk the rows.
    // With the pane focused, j, k and l press them as bare letters; h is the
    // letter of the back buttons the tabs draw.
    const KEYS: readonly (readonly [string, string, string, string, () => unknown, string?])[] = [
      ['nav-down', '↓', '', 'app:diffFileListDown', () => move(1), 'j'],
      ['nav-up', '↑', '', 'app:diffFileListUp', () => move(-1), 'k'],
      ['nav-open', 'l', 'abre', 'diff:nextSource', open, 'l'],
      ['nav-back', 'h', 'volta', 'diff:back', back],
    ]
    // The legend is as many rows as it is told here, never as many as a wrap
    // makes it: the dock pins it by that count.
    const keyRows = width >= KEYS_COLUMNS ? [KEYS] : [KEYS.slice(0, 2), KEYS.slice(2)]
    const footerRows = keyRows.length + 2
    const legend = (
      <Box flexDirection="column">
        <Text color={PINK} wrap="clip">
          {'─'.repeat(width)}
        </Text>
        {keyRows.map((row, index) => (
          <Box key={`keys-${index}`} flexDirection="row" columnGap={2} height={1} overflow="hidden">
            {row.map(([key, letter, label, action, press, hotkey]) => (
              <Button key={key} plain hotkey={hotkey} action={action} onPress={press}>
                <Text color={CYAN}>alt+{letter}</Text>
                {label !== '' && <Text color={MUTED}> {label}</Text>}
              </Button>
            ))}
          </Box>
        ))}
        <Box flexDirection="row" height={1} overflow="hidden">
          <Text color={MUTED} wrap="truncate-end">
            alt+1-4 abas · alt+letra ·{' '}
          </Text>
          {/* alt+0 borrows diff:previousSource and asks the pane for the keys. */}
          <Button key="nav-focus" plain action="diff:previousSource" onPress={() => void openPane($, true)}>
            <Text color={CYAN}>alt+0</Text>
            <Text color={MUTED}> foco</Text>
          </Button>
        </Box>
      </Box>
    )

    const noRepo = empty('Esta pasta não é um repositório git.')

    const filesTab = () => (
      <Box flexDirection="column">
        <Text color={CYAN} wrap="truncate-start">
          {ICON.home} /{chosen.dir}
        </Text>
        {chosen.dir !== '' && (
          <Button
            key="dir-up"
            plain
            hotkey="h"
            onPress={act('dir-up', async () => {
              await patch($, { dir: dirname(chosen.dir) })
              await refresh($)
            })}
          >{sel('dir-up')}
            <Text color={MUTED}>{ICON.up} ..</Text>
          </Button>
        )}
        {state.entries.length === 0 && empty('Pasta vazia.')}
        {state.entries.map(entry => {
          const path = join(chosen.dir, entry.name).replace(/^\//, '')

          if (entry.isDir) {
            const isTouched = state.changes.some(change => change.path.startsWith(`${path}/`))

            return (
              <Button
                key={`dir:${entry.name}`}
                plain
                onPress={act(`dir:${entry.name}`, async () => {
                  await patch($, { dir: path })
                  await refresh($)
                })}
              >{sel(`dir:${entry.name}`)}
                <Text color={PINK}>{ICON.folder} </Text>
                <Text color={CYAN} bold>
                  {entry.name}
                </Text>
                {isTouched ? <Text color={YELLOW}> {ICON.dot}</Text> : ''}
              </Button>
            )
          }
          const change = byPath.get(path)
          const extension = entry.name.includes('.') ? entry.name.split('.').pop() ?? '' : ''
          const [icon, tone] = FILE_ICONS[extension.toLowerCase()] ?? [ICON.file, 'muted']
          const color = palette[tone]

          return (
            <Button
              key={`file:${entry.name}`}
              plain
              onPress={act(`file:${entry.name}`, () => openHelix($, state.root, path))}
            >{sel(`file:${entry.name}`)}
              <Text color={color}>{icon} </Text>
              <Text color={change === undefined ? 'text' : statusColor(change)}>{entry.name}</Text>
              {change === undefined ? '' : <Text color={statusColor(change)}> {statusMark(change)}</Text>}
            </Button>
          )
        })}
      </Box>
    )

    const diffTab = () => {
      if (!state.isRepo) {
        return noRepo
      }

      if (chosen.diffPath !== '') {
        return (
          <Box flexDirection="column">
            <Box flexDirection="row" columnGap={2}>
              <Button
                key="diff-back"
                plain
                hotkey="h"
                onPress={act('diff-back', async () => {
                  await patch($, { diffPath: '' })
                  await refresh($)
                })}
              >{sel('diff-back')}
                <Text color={CYAN}>{ICON.back} voltar</Text>
              </Button>
              <Button
                key="diff-edit"
                plain
                hotkey="e"
                action="diff:nextFile"
                onPress={act('diff-edit', () => openHelix($, state.root, chosen.diffPath))}
              >{sel('diff-edit')}
                <Text color={PINK}>{ICON.edit} abrir no helix</Text>
              </Button>
            </Box>
            <Text color={YELLOW} bold wrap="truncate-start">
              {chosen.diffPath}
            </Text>
            {state.diff.trim() === '' ? (
              empty('Sem diferenças para mostrar.')
            ) : (
              <Code source={state.diff} format="diff" path={chosen.diffPath} wrap="truncate-end" />
            )}
          </Box>
        )
      }

      return (
        <Box flexDirection="column">
          {state.changes.length === 0 && (
            <Text color={GREEN}>{ICON.check} Árvore limpa, nada alterado.</Text>
          )}
          {state.changes.map(change => (
            <Button
              key={`diff:${change.path}`}
              plain
              onPress={act(`diff:${change.path}`, async () => {
                await patch($, { diffPath: change.path })
                await refresh($)
              })}
            >{sel(`diff:${change.path}`)}
              <Text color={statusColor(change)} bold>
                {statusMark(change)}{' '}
              </Text>
              <Text color="text">{change.path}</Text>
              <Text color={GREEN}> +{change.added}</Text>
              <Text color={RED}> -{change.removed}</Text>
            </Button>
          ))}
        </Box>
      )
    }

    const addWorktree = (typed: string) =>
      busy($, 'criando worktree…', async () => {
        const branch = typed.trim()
        const main = state.worktrees.find(tree => tree.isMain)?.path ?? state.root

        if (branch === '') {
          return
        }
        const valid = await git($, state.root, ['check-ref-format', '--branch', branch])

        if (valid.exitCode !== 0) {
          $.ui.toast(`${ICON.warn} "${branch}" não é um nome de branch válido`)

          return
        }
        const target = `${main}-${branch.replaceAll('/', '-')}`
        const exists = await git($, state.root, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
        const added = await git(
          $,
          state.root,
          exists.exitCode === 0
            ? ['worktree', 'add', target, branch]
            : ['worktree', 'add', '-b', branch, target],
          120000,
        )

        if (!fail($, 'worktree', added)) {
          $.ui.toast(`${ICON.trees} worktree criada em ${target}`)
        }
      })

    const treesTab = () => {
      if (!state.isRepo) {
        return noRepo
      }

      return (
        <Box flexDirection="column">
          {state.worktrees.map(tree => (
            <Box key={`tree:${tree.path}`} flexDirection="column" marginBottom={1}>
              <Box flexDirection="row" justifyContent="space-between">
                <Text color={tree.isCurrent ? GREEN : CYAN} bold wrap="truncate-end">
                  {tree.isCurrent ? ICON.check : ICON.trees} {tree.branch}
                  {tree.isMain ? ' (principal)' : ''}
                </Text>
                {!tree.isMain && !tree.isCurrent && (
                  <Button
                    key={`rm:${tree.path}`}
                    plain
                    onPress={act(`rm:${tree.path}`, async () => {
                      if (chosen.armed !== tree.path) {
                        await patch($, { armed: tree.path })

                        return
                      }
                      await busy($, 'removendo worktree…', async () => {
                        await patch($, { armed: '' })
                        // No --force: git refuses a worktree that holds work.
                        const removed = await git($, state.root, ['worktree', 'remove', tree.path], 60000)

                        if (!fail($, 'worktree', removed)) {
                          $.ui.toast(`${ICON.trash} worktree removida`)
                        }
                      })
                    })}
                  >{sel(`rm:${tree.path}`)}
                    <Text color={RED} bold={chosen.armed === tree.path}>
                      {ICON.trash}
                      {chosen.armed === tree.path ? ' confirmar?' : ''}
                    </Text>
                  </Button>
                )}
              </Box>
              <Text color={MUTED} wrap="truncate-start">
                {tree.path}
              </Text>
            </Box>
          ))}
          <Button key="tree-focus" plain hotkey="n" action="diff:previousFile" onPress={() => void focusField($, 'tree-new')}>
            <Text color={PINK}>{ICON.plus} nova worktree</Text>
          </Button>
          <Input
            key="tree-new"
            placeholder="nome do branch"
            submitLabel="criar"
            onSubmit={value => {
              void addWorktree(value)
            }}
          />
        </Box>
      )
    }

    const gitTab = () => {
      if (!state.isRepo) {
        return noRepo
      }
      // A conflicted path is neither staged nor pending: adding it marks it
      // resolved, so it gets its own list and its own buttons.
      const conflicts = state.changes.filter(isConflict)
      const staged = state.changes.filter(change => !isConflict(change) && isStaged(change))
      const unstaged = state.changes.filter(change => !isConflict(change) && isUnstaged(change))
      const operation = state.operation

      const stage = (path: string) =>
        busy($, 'stage…', async () => {
          fail($, 'git add', await git($, state.root, ['add', '--', path]))
        })
      const unstage = (path: string) =>
        busy($, 'unstage…', async () => {
          fail($, 'git restore', await git($, state.root, ['restore', '--staged', '--', path]))
        })

      const generate = () =>
        busy($, 'gerando mensagem…', async () => {
          if (staged.length === 0) {
            $.ui.toast(`${ICON.warn} nada em stage para descrever`)

            return
          }
          const message = await generateMessage($, state.root)

          if (message !== undefined && message !== '') {
            draft = message
            await patch($, { message })
          }
        })

      const commit = (typed?: string) =>
        busy($, 'commit…', async () => {
          const message = (typed ?? draft ?? chosen.message).trim()

          if (staged.length === 0) {
            $.ui.toast(`${ICON.warn} nada em stage: marque os arquivos primeiro`)

            return
          }

          if (message === '') {
            // No words yet: write them, and leave the commit for a second press.
            const generated = await generateMessage($, state.root)

            if (generated !== undefined && generated !== '') {
              draft = generated
              await patch($, { message: generated })
              $.ui.toast(`${ICON.magic} mensagem gerada: revise e confirme o commit`)
            }

            return
          }
          const done = await git($, state.root, ['commit', '-m', message], 60000)

          if (!fail($, 'commit', done)) {
            draft = ''
            await patch($, { message: '' })
            $.ui.toast(`${ICON.commit} ${firstLine(message)}`)
          }
        })

      const push = () =>
        busy($, 'push…', async () => {
          const pushed = await git(
            $,
            state.root,
            state.hasUpstream ? ['push'] : ['push', '-u', 'origin', state.branch],
            120000,
          )

          if (!fail($, 'push', pushed)) {
            $.ui.toast(`${ICON.push} push de ${state.branch} feito`)
          }
        })

      const fetch = () =>
        busy($, 'fetch…', async () => {
          if (!fail($, 'fetch', await git($, state.root, ['fetch', '--all', '--prune'], 120000))) {
            $.ui.toast(`${ICON.fetch} fetch feito`)
          }
        })

      // A merge that stops on a conflict is not a failure to tell: the tab
      // shows the conflicts and the way out.
      const toldConflicts = async (what: string, ran: Ran): Promise<boolean> => {
        if (ran.exitCode === 0) {
          return false
        }
        if ((await readOperation($, state.root)) !== '') {
          $.ui.toast(`${ICON.warn} ${what} parou em conflitos: resolva na aba Git`)

          return true
        }
        fail($, what, ran)

        return true
      }

      const pull = () =>
        busy($, 'pull…', async () => {
          if (!state.hasUpstream) {
            $.ui.toast(`${ICON.warn} ${state.branch} não tem upstream: faça push primeiro`)

            return
          }
          const pulled = await git($, state.root, ['pull', '--no-rebase', '--no-edit'], 120000)

          if (!(await toldConflicts('pull', pulled))) {
            $.ui.toast(`${ICON.pull} pull de ${state.branch} feito`)
          }
        })

      // The first press arms, the second merges: a merge rewrites the branch.
      const merge = (branch: string) => async () => {
        if (chosen.armed !== `merge:${branch}`) {
          await patch($, { armed: `merge:${branch}` })

          return
        }
        await busy($, `merge de ${branch}…`, async () => {
          await patch($, { armed: '' })
          const merged = await git($, state.root, ['merge', '--no-edit', branch], 120000)

          if (!(await toldConflicts('merge', merged))) {
            $.ui.toast(`${ICON.merge} ${branch} entrou em ${state.branch}`)
          }
        })
      }

      // Continue takes git's own message: an editor would hang the pane.
      const proceed = () =>
        busy($, `continuando ${operation}…`, async () => {
          if (conflicts.length > 0) {
            $.ui.toast(`${ICON.warn} ainda há ${conflicts.length} conflito(s)`)

            return
          }
          const ran = await git(
            $,
            state.root,
            operation === 'merge'
              ? ['commit', '--no-edit']
              : ['-c', 'core.editor=true', operation, '--continue'],
            120000,
          )

          if (!(await toldConflicts(operation, ran))) {
            $.ui.toast(`${ICON.check} ${operation} concluído`)
          }
        })

      const abort = async () => {
        if (chosen.armed !== 'abort') {
          await patch($, { armed: 'abort' })

          return
        }
        await busy($, `abortando ${operation}…`, async () => {
          await patch($, { armed: '' })

          if (!fail($, `${operation} --abort`, await git($, state.root, [operation, '--abort'], 60000))) {
            $.ui.toast(`${ICON.stop} ${operation} abortado`)
          }
        })
      }

      // Keeps one side whole. A side that deleted the file keeps the deletion.
      const keep = (change: Change, side: 'ours' | 'theirs') =>
        busy($, side === 'ours' ? 'mantendo o nosso…' : 'mantendo o deles…', async () => {
          const isDeleted = side === 'ours' ? change.x === 'D' : change.y === 'D'
          const ran = isDeleted
            ? await git($, state.root, ['rm', '--quiet', '--', change.path])
            : await git($, state.root, ['checkout', `--${side}`, '--', change.path])

          if (!fail($, 'git checkout', ran) && !isDeleted) {
            fail($, 'git add', await git($, state.root, ['add', '--', change.path]))
          }
        })

      // Marks it resolved only once no conflict marker is left in it.
      const resolved = (change: Change) =>
        busy($, 'marcando resolvido…', async () => {
          const file = join(state.root, change.path)
          let text = ''

          try {
            text = (await $.fs.exists(file)) ? await $.fs.read(file) : ''
          } catch {
            text = ''
          }
          if (/^(<{7}|>{7})( |$)/m.test(text)) {
            $.ui.toast(`${ICON.warn} ${basename(change.path)} ainda tem marcadores de conflito`)

            return
          }
          fail($, 'git add', await git($, state.root, ['add', '-A', '--', change.path]))
        })

      const conflictRow = (change: Change) => (
        <Box key={`conflict:${change.path}`} flexDirection="column">
          <Text color={RED} bold wrap="truncate-start">
            {ICON.warn} {change.x}{change.y} {change.path}
          </Text>
          <Box flexDirection="row" columnGap={2} flexWrap="wrap" marginLeft={2}>
            <Button
              key={`c-edit:${change.path}`}
              plain
              onPress={act(`c-edit:${change.path}`, () => openHelix($, state.root, change.path))}
            >{sel(`c-edit:${change.path}`)}
              <Text color={PINK}>{ICON.edit} helix</Text>
            </Button>
            <Button
              key={`c-ours:${change.path}`}
              plain
              onPress={act(`c-ours:${change.path}`, () => keep(change, 'ours'))}
            >{sel(`c-ours:${change.path}`)}
              <Text color={CYAN}>nosso</Text>
            </Button>
            <Button
              key={`c-theirs:${change.path}`}
              plain
              onPress={act(`c-theirs:${change.path}`, () => keep(change, 'theirs'))}
            >{sel(`c-theirs:${change.path}`)}
              <Text color={PURPLE}>deles</Text>
            </Button>
            <Button
              key={`c-done:${change.path}`}
              plain
              onPress={act(`c-done:${change.path}`, () => resolved(change))}
            >{sel(`c-done:${change.path}`)}
              <Text color={GREEN}>{ICON.check} resolvido</Text>
            </Button>
          </Box>
        </Box>
      )

      const operationBox =
        operation === '' ? null : (
          <Box flexDirection="column" marginBottom={1}>
            <Text color={ORANGE} bold>
              {ICON.merge} {operation} em andamento
              {conflicts.length > 0 ? ` · ${conflicts.length} conflito(s)` : ' · sem conflitos'}
            </Text>
            {conflicts.map(conflictRow)}
            <Box flexDirection="row" columnGap={2} flexWrap="wrap">
              <Button key="op-continue" plain hotkey="o" onPress={act('op-continue', proceed)}>{sel('op-continue')}
                <Text color={conflicts.length > 0 ? MUTED : GREEN} bold>
                  {ICON.play} continuar
                </Text>
              </Button>
              <Button key="op-abort" plain hotkey="x" onPress={act('op-abort', abort)}>{sel('op-abort')}
                <Text color={RED} bold={chosen.armed === 'abort'}>
                  {ICON.stop} {chosen.armed === 'abort' ? 'abortar? confirmar' : 'abortar'}
                </Text>
              </Button>
            </Box>
          </Box>
        )

      // Conflicts outside an operation (a stash pop, an apply) still get rows.
      const looseConflicts =
        operation === '' && conflicts.length > 0 ? (
          <Box flexDirection="column" marginBottom={1}>
            <Text color={RED} bold>
              {ICON.warn} Conflitos ({conflicts.length})
            </Text>
            {conflicts.map(conflictRow)}
          </Box>
        ) : null

      const syncBox = (
        <Box flexDirection="column" marginTop={1}>
          <Text color={CYAN} bold>
            {ICON.branch} Sincronizar e merge
          </Text>
          <Box flexDirection="row" columnGap={2} flexWrap="wrap">
            <Button key="fetch" plain hotkey="f" onPress={act('fetch', fetch)}>{sel('fetch')}
              <Text color={CYAN}>{ICON.fetch} fetch</Text>
            </Button>
            <Button key="pull" plain hotkey="p" onPress={act('pull', pull)}>{sel('pull')}
              <Text color={CYAN}>
                {ICON.pull} pull{state.behind > 0 ? ` ↓${state.behind}` : ''}
              </Text>
            </Button>
          </Box>
          {operation === '' && state.branches.length > 0 && (
            <Box flexDirection="column">
              <Text color={MUTED} wrap="truncate-end">
                merge em {state.branch}:
              </Text>
              {state.branches.map(branch => (
                <Button
                  key={`merge:${branch}`}
                  plain
                  onPress={act(`merge:${branch}`, merge(branch))}
                >{sel(`merge:${branch}`)}
                  <Text color={chosen.armed === `merge:${branch}` ? ORANGE : PURPLE} bold={chosen.armed === `merge:${branch}`}>
                    {ICON.merge} {branch}
                    {chosen.armed === `merge:${branch}` ? ' · confirmar?' : ''}
                  </Text>
                </Button>
              ))}
            </Box>
          )}
        </Box>
      )

      const row = (change: Change, isIndex: boolean) => (
        <Button
          key={`${isIndex ? 'staged' : 'tree'}:${change.path}`}
          plain
          onPress={act(`${isIndex ? 'staged' : 'tree'}:${change.path}`, () => (isIndex ? unstage(change.path) : stage(change.path)))}
        >{sel(`${isIndex ? 'staged' : 'tree'}:${change.path}`)}
          <Text color={isIndex ? GREEN : MUTED}>{isIndex ? ICON.check : ICON.plus} </Text>
          <Text color={statusColor(change)} bold>
            {isIndex ? change.x : statusMark(change)}{' '}
          </Text>
          <Text color="text">{change.path}</Text>
        </Button>
      )

      return (
        <Box flexDirection="column">
          {operationBox}
          {looseConflicts}
          <Text color={GREEN} bold>
            {ICON.check} Em stage ({staged.length})
          </Text>
          {staged.length === 0 && empty('Nada em stage.')}
          {staged.map(change => row(change, true))}
          <Box marginTop={1}>
            <Text color={YELLOW} bold>
              {ICON.dot} Alterações ({unstaged.length})
            </Text>
          </Box>
          {unstaged.length === 0 && empty('Nada pendente.')}
          {unstaged.map(change => row(change, false))}
          <Box flexDirection="row" columnGap={2} marginTop={1} flexWrap="wrap">
            <Button
              key="stage-all"
              plain
              hotkey="a"
              action="historySearch:next"
              onPress={act('stage-all', () =>
                busy($, 'stage…', async () => {
                  fail($, 'git add', await git($, state.root, ['add', '-A']))
                }))}
            >{sel('stage-all')}
              <Text color={GREEN}>{ICON.plus} tudo</Text>
            </Button>
            <Button
              key="unstage-all"
              plain
              hotkey="u"
              action="diff:dismiss"
              onPress={act('unstage-all', () =>
                busy($, 'unstage…', async () => {
                  fail($, 'git restore', await git($, state.root, ['restore', '--staged', '--', '.']))
                }))}
            >{sel('unstage-all')}
              <Text color={ORANGE}>{ICON.minus} nada</Text>
            </Button>
            <Button key="message-focus" plain hotkey="m" action="theme:editCustom" onPress={() => void focusField($, 'message')}>
              <Text color={PINK}>{ICON.edit} mensagem</Text>
            </Button>
          </Box>
          <Text color={PINK} wrap="clip">
            {'─'.repeat(width)}
          </Text>
          <Input
            key="message"
            rows={4}
            placeholder="mensagem do commit (ou gere uma)"
            value={draft ?? chosen.message}
            submitLabel="commit"
            onInput={value => {
              draft = value
            }}
            onSubmit={value => {
              void commit(value)
            }}
          />
          <Box flexDirection="row" columnGap={2} flexWrap="wrap">
            <Button key="generate" plain hotkey="g" action="transcript:toggleShowAll" onPress={act('generate', generate)}>{sel('generate')}
              <Text color={PURPLE} bold>
                {ICON.magic} gerar
              </Text>
            </Button>
            <Button key="commit" plain hotkey="c" action="historySearch:cycleScope" onPress={act('commit', () => commit())}>{sel('commit')}
              <Text color={INK} backgroundColor={GREEN} bold>
                {` ${ICON.commit} commit `}
              </Text>
            </Button>
            <Button key="push" plain hotkey="s" action="theme:toggleSyntaxHighlighting" onPress={act('push', push)}>{sel('push')}
              <Text color={CYAN} bold>
                {ICON.push} push{state.ahead > 0 ? ` ↑${state.ahead}` : ''}
              </Text>
            </Button>
          </Box>
          {syncBox}
        </Box>
      )
    }

    const body =
      chosen.tab === 'files'
        ? filesTab()
        : chosen.tab === 'diff'
          ? diffTab()
          : chosen.tab === 'trees'
            ? treesTab()
            : gitTab()

    // Inline the frame fits the tree: the legend closes it, in the flow.
    if (e.props.placement === 'inline') {
      return (
        <Box flexDirection="column">
          {header}
          {body}
          {legend}
        </Box>
      )
    }
    const { offset, bodyRows } = e.props.scroll

    return (
      // Docked, the legend is pinned to the last rows of the pane's window: out
      // of the flow, placed where the window ends, so the tab scrolls beneath
      // it. The padding keeps the tab's last rows clear of it.
      <Box flexDirection="column" minHeight={Math.max(0, bodyRows)} paddingBottom={footerRows}>
        {header}
        {body}
        <Box
          position="absolute"
          top={Math.max(0, offset + bodyRows - footerRows)}
          left={0}
          width={width}
          height={footerRows}
          flexDirection="column"
        >
          {legend}
        </Box>
      </Box>
    )
  })
}
