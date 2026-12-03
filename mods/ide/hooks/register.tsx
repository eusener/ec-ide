import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type {
  Change,
  Entry,
  ModeName,
  Operation,
  ProjectInfo,
  Repo,
  Tab,
  View,
  Worktree,
} from '../types'
import { NEON_THEME, currentGeneration, loadTheme, lookOf } from './omarchy-theme.js'
import { GLANCE_FILE, ICON as KIT, MODE_BEAT_MS, TONE, chip, modeDir, modeLabel, modeText, rule, tabLabel } from './ui-kit.js'
import type { Seg } from './ui-kit.js'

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

const FILE_ICONS: Record<string, readonly [string, string]> = {
  php: ['', TONE.git],
  js: ['', TONE.warn],
  mjs: ['', TONE.warn],
  cjs: ['', TONE.warn],
  jsx: ['', TONE.link],
  ts: ['', TONE.link],
  tsx: ['', TONE.link],
  vue: ['', TONE.ok],
  json: ['', TONE.warn],
  md: ['', TONE.link],
  css: ['', TONE.link],
  scss: ['', TONE.brand],
  html: ['', TONE.note],
  py: ['', TONE.warn],
  rs: ['', TONE.note],
  go: ['', TONE.link],
  rb: ['', TONE.bad],
  sh: ['', TONE.ok],
  bash: ['', TONE.ok],
  zsh: ['', TONE.ok],
  toml: ['', TONE.dim],
  yaml: ['', TONE.dim],
  yml: ['', TONE.dim],
  lock: ['', TONE.dim],
  env: ['', TONE.warn],
  sql: ['', TONE.brand],
  png: ['', TONE.git],
  jpg: ['', TONE.git],
  jpeg: ['', TONE.git],
  svg: ['', TONE.git],
  gif: ['', TONE.git],
  webp: ['', TONE.git],
}

const EMPTY_VIEW: View = {
  tab: 'files',
  dir: '',
  diffPath: '',
  message: '',
  busy: '',
  armed: '',
  cursor: '',
  help: false,
  filter: '',
  isFiltering: false,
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
  gitError: '',
}

// Change a tag when its value's fields change: a reload keeps what was stored.
const view = atom({ plugin: 'ide', key: 'view' } as const, EMPTY_VIEW, {
  shape: 'view-3',
})
const repo = atom({ plugin: 'ide', key: 'repo' } as const, EMPTY_REPO, {
  shape: 'repo-3',
})
// NORMAL (the prompt has the keys), CODE (the pane has them), INSERT (a field has them).
const modeAtom = atom({ plugin: 'ide', key: 'mode' } as const, 'normal' as ModeName, { shape: 'mode-1' })
// True after [-], `-` or the command closed the pane: a row above the prompt offers the way back.
const closedAtom = atom({ plugin: 'ide', key: 'closed' } as const, false, { shape: 'closed-1' })
// What project-glance published of the project, for the Projeto tab; null without it.
const project = atom({ plugin: 'ide', key: 'project' } as const, null as ProjectInfo | null, {
  shape: 'project-1',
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
let refreshing: Promise<void> | undefined
let isRefreshAgain = false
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

let projectPath: string | undefined

/** Reads what project-glance published (ui-kit); writes the atom only when it changed. */
const readProject = async ($: Engine): Promise<void> => {
  let told: ProjectInfo | null = null
  try {
    projectPath ??= `${modeDir(await $.env.get('XDG_RUNTIME_DIR'), await $.session.id())}/${GLANCE_FILE}`
    const parsed: unknown = JSON.parse(await $.fs.read(projectPath))
    const one = parsed as Partial<Record<keyof ProjectInfo, unknown>> | null
    if (typeof one?.name === 'string' && Array.isArray(one.langs) && Array.isArray(one.stack)) {
      told = parsed as ProjectInfo
    }
  } catch {
    // No file yet, or no project-glance: the tab says so.
  }
  // `at` changes at every write: compare without it, so an idle project draws nothing new.
  const strip = (info: ProjectInfo | null) => (info === null ? 'null' : JSON.stringify({ ...info, at: 0 }))
  if (strip(told) !== strip(await read($, project))) {
    await update($, project, () => told)
  }
}

/**
 * Reads the disk and git again, and writes only what changed. A call while
 * one runs asks for one more round and waits for it, so whoever asked sees
 * fresh data when it settles.
 */
const refresh = ($: Engine): Promise<void> => {
  if (refreshing !== undefined) {
    isRefreshAgain = true

    return refreshing
  }
  refreshing = (async () => {
    do {
      isRefreshAgain = false
      await refreshOnce($)
    } while (isRefreshAgain)
  })().finally(() => {
    refreshing = undefined
  })

  return refreshing
}

const refreshOnce = async ($: Engine): Promise<void> => {
  try {
    const cwd = await $.session.cwd()
    const top = await git($, cwd, ['rev-parse', '--show-toplevel'])
    const isRepo = top.exitCode === 0 && top.stdout.trim() !== ''
    const root = isRepo ? top.stdout.trim() : cwd
    const chosen = await read($, view)
    const fresh: Repo = { ...EMPTY_REPO, root, isRepo }
    // -1: the process never started (run() caught it); 127: the shell's "not found".
    fresh.gitError = isRepo ? '' : top.exitCode === -1 || top.exitCode === 127 ? 'missing' : 'not-repo'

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
    await readProject($)
    const before = JSON.stringify(await read($, repo))

    if (JSON.stringify(fresh) !== before) {
      await update($, repo, () => fresh)
    }
  } catch (error) {
    $.ui.log(`${PLUGIN}: ${String(error)}`, { to: 'debug' })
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


const openPane = async ($: Engine, isFocusAsked = false) => {
  await $.ui.open({
    id: PANE,
    title: TITLE,
    columns: 46,
    backgroundColor: 'transparent',
    ...(isFocusAsked ? { focus: true as const } : {}),
  })
  await update($, closedAtom, () => false)
}

/** A tab chord from a hidden dock tab: brings the pane forward on that tab, in CODE (only a focused open shows a hidden tab). */
const showTab = async ($: Engine, tab: Tab): Promise<void> => {
  await patch($, { tab })
  await openPane($, true)
  await syncMode($)
}

/**
 * Collapses the pane: closes the dock (the conversation takes the whole width)
 * and leaves the way back in one row above the prompt. Tab, cursor and filter stay in
 * the view, so the pane comes back as it was.
 */
const closePane = async ($: Engine): Promise<void> => {
  await $.ui.close({ id: PANE }).catch(() => undefined)
  await update($, closedAtom, () => true)
  await syncMode($)
}

/** Asks for the ring on one element; a refusal or a surface without one is a no. */
const focusOn = async ($: Engine, key: string): Promise<boolean> => {
  try {
    return (await $.ui.focus({ requestId: PANE, key })).deny === undefined
  } catch {
    return false
  }
}

// ── Mode (NORMAL / CODE / INSERT) ───────────────────────────────────────────
// The fields whose ring means INSERT: keys go to the field, not the map.
const FIELDS = new Set(['message', 'tree-new', 'filter'])
// The field this pane last put the ring on; '' when the ring is on a button.
// A plugin's own `$.ui.focus` raises no `ui.focus` hook to hear, so it is kept here.
let insertField = ''
// Whether the last look had the keyboard: leaving CODE is the change from true.
let wasFocused = false
let modeNow: ModeName = 'normal'
let modePath: string | undefined
// How often the pane's focus is looked at: esc raises no event to hear.
const MODE_POLL_MS = 1000

/** Publishes the mode where project-glance reads it (ui-kit). */
const writeMode = async ($: Engine): Promise<void> => {
  try {
    modePath ??= `${modeDir(await $.env.get('XDG_RUNTIME_DIR'), await $.session.id())}/${PLUGIN}.mode`
    await $.fs.write(modePath, modeText(modeNow, await $.clock.now()))
  } catch {
    // No session id or no folder: the chip in the band just doesn't show.
  }
}

const setMode = async ($: Engine, mode: ModeName): Promise<void> => {
  if (mode === modeNow) {
    return
  }
  modeNow = mode
  await update($, modeAtom, () => mode)
  await writeMode($)
}

/**
 * Reads whether the pane holds the keyboard ($.ui.panes) and records the
 * mode: drawing may not write. Leaving CODE drops a pending second press,
 * the help and an open filter field.
 */
const syncMode = async ($: Engine): Promise<void> => {
  const panes = await $.ui.panes().catch(() => [])
  const isFocused = panes.some(pane => pane.id === PANE && pane.isFocused)
  const chosen = await read($, view)

  if (!isFocused) {
    insertField = ''
  }
  if (wasFocused && !isFocused && (chosen.armed !== '' || chosen.help || chosen.isFiltering)) {
    await update($, view, now => ({ ...now, armed: '', help: false, isFiltering: false }))
  }
  wasFocused = isFocused
  await setMode($, !isFocused ? 'normal' : insertField !== '' ? 'insert' : 'code')
}

/** From the prompt or a key, the field's ring needs the pane's keys first. */
const focusField = async ($: Engine, key: string): Promise<boolean> => {
  insertField = FIELDS.has(key) ? key : ''
  await openPane($, true)
  const isMoved = await focusOn($, key)
  await syncMode($)

  return isMoved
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
    await patch($, { busy: '', armed: '', help: false, isFiltering: false })
    // A new session (or a reload) starts in NORMAL; out of it, the file is
    // renewed so a pane that died stops counting after a minute.
    insertField = ''
    modeNow = 'normal'
    await update($, modeAtom, () => 'normal' as ModeName)
    await writeMode($)
    $.clock.every(MODE_POLL_MS, () => void syncMode($))
    $.clock.every(MODE_BEAT_MS, () => {
      if (modeNow !== 'normal') {
        void writeMode($)
      }
    })
    void refresh($)
    // An open pane keeps the background it was opened with: seat it anew.
    void (async () => {
      await $.ui.close({ id: PANE }).catch(() => undefined)
      await openPane($)
    })()
    $.clock.every(REFRESH_MS, () => void refresh($))

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // The API has no remove: NORMAL in the file reads as no chip.
    modeNow = 'normal'
    await writeMode($)

    return next(e)
  }).catch(($, e, next) => next(e))

  // The person moving the ring (Tab, a click) into a field or out of it.
  on('ui.focus', async ($, e, next) => {
    const moved = await next(e)

    if (e.component === 'Pane' && e.requestId === PANE) {
      insertField = e.element !== undefined && FIELDS.has(e.element) ? e.element : ''
      await syncMode($)
    }

    return moved
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'sidebar' }, async $ => {
    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)

    if (isOpen) {
      await closePane($)

      return { text: 'Coluna lateral fechada.' }
    }
    await openPane($)
    void refresh($)

    return { text: 'Coluna lateral aberta.' }
  })

  // The status line shows only the mode: branch and clean/dirty live in the
  // project-glance band, once.
  // The band carries the chord that enters the pane when the pane cannot:
  // collapsed ([-] or -), one row with the way back; open, an unseen Button.
  // The status line takes no Button, and a closed or hidden pane draws none.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.plugin !== PLUGIN || e.props.hasSurvey) {
      return next(e)
    }
    const { Box, Text, Button } = $.ui.resolve(e)

    // Open but on a hidden tab of the dock, the pane draws no Button: this
    // unseen one keeps its chord alive. A drawn pane's Button wins over it.
    if (!(await read($, closedAtom))) {
      return (
        <Box width={0} height={0} overflow="hidden">
          <Button key="enter-hidden" plain action={'diff:previousSource'} onPress={() => openPane($, true)}>
            <Text> </Text>
          </Button>
          {([['files', 'app:toggleDiffNoiseFilter'], ['diff', 'app:toggleDiffPreSession'], ['trees', 'app:cycleDiffBase'], ['git', 'app:toggleReplTab'], ['project', 'modelPicker:decreaseEffort']] as const).map(([tab, action]) => (
            <Button key={`tab-hidden-${tab}`} plain action={action} onPress={() => showTab($, tab)}>
              <Text> </Text>
            </Button>
          ))}
        </Box>
      )
    }

    return (
      <Box flexDirection="row" height={1} overflow="hidden">
        <Button key="reopen" plain action={'diff:previousSource'} onPress={() => openPane($, true)}>
          <Text color={TONE.dim}>── </Text>
          <Text color={TONE.brand}>{TITLE} </Text>
          <Text color={TONE.dim}>[+] </Text>
          <Text color={TONE.brand}>ctrl+x 0</Text>
          <Text color={TONE.dim}> abre</Text>
        </Button>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { Box, Text } = $.ui.resolve(e)
    const mode = await read($, modeAtom)
    const beneath = await next(e)

    if (mode === 'normal') {
      return beneath
    }
    const modeChip = chip(modeLabel(PLUGIN, mode))

    return (
      <Box flexDirection="column">
        {beneath}
        <Box flexDirection="row">
          <Text color={modeChip.color} backgroundColor={modeChip.backgroundColor} bold>
            {modeChip.text}
          </Text>
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Code } = $.ui.resolve(e)
    const chosen = await read($, view)
    const state = await read($, repo)
    const info = await read($, project)
    const version = await readVersion($)
    const width = Math.max(20, e.props.bodyColumns)
    const byPath = new Map(state.changes.map(change => [change.path, change]))

    // ── Mode ──
    // CODE while the pane holds the keyboard, INSERT while a field of it does.
    // Drawing only reads: syncMode records it, from the clock and the pane's own moves.
    const isFocused = e.props.isFocused === true
    // Read so that a move into or out of a field (syncMode) draws again.
    await read($, modeAtom)
    const mode: ModeName = !isFocused ? 'normal' : insertField !== '' ? 'insert' : 'code'
    // In a field, letters belong to it: no key of the map is armed.
    // Keys are armed only in CODE: in NORMAL the prompt has the keyboard, and in
    // a field (INSERT) letters belong to it. An armed Button gets the engine's
    // `<key>: ` drawn before it, so its own text leaves the key out.
    const hk = (key: string | undefined) => (mode === 'code' ? key : undefined)
    const showHelp = chosen.help && isFocused

    const statusColor = (change: Change): string =>
      change.x === '?'
        ? TONE.ok
        : change.x === 'D' || change.y === 'D'
          ? TONE.bad
          : change.x === 'A'
            ? TONE.ok
            : TONE.warn
    const statusMark = (change: Change): string =>
      change.x === '?' ? 'N' : change.y !== ' ' ? change.y : change.x

    const enter = async () => {
      await openPane($, true)
      await syncMode($)
    }
    // Back on a button of the pane: the keys are the map's again (CODE).
    const backToCode = async (key: string) => {
      insertField = ''
      await focusOn($, key)
      await syncMode($)
    }

    // A mod has no key of its own from the prompt: each tab borrows an engine
    // action the person binds to ctrl+x 1..4 in ~/.claude/keybindings.json. The
    // chord of a hidden tab switches and keeps the mode; of the tab on show,
    // it enters CODE.
    const TABS: readonly (readonly [Tab, string, string])[] = [
      ['files', 'Arquivos', 'app:toggleDiffNoiseFilter'],
      ['diff', 'Diffs', 'app:toggleDiffPreSession'],
      ['trees', 'Trees', 'app:cycleDiffBase'],
      ['git', 'Git', 'app:toggleReplTab'],
      ['project', 'Projeto', 'modelPicker:decreaseEffort'],
    ]
    const setTab = async (tab: Tab) => {
      if (chosen.tab === tab && !isFocused) {
        await enter()
      }
      await patch(
        $,
        chosen.tab === tab
          ? { armed: '' }
          : { tab, armed: '', cursor: '', filter: '', isFiltering: false, help: false },
      )
      await refresh($)
    }

    const segText = (seg: Seg, key?: string) => (
      <Text key={key} color={seg.color} backgroundColor={seg.backgroundColor} bold={seg.bold === true}>
        {seg.text}
      </Text>
    )
    // ── Header: one rule, the mode chip and refresh ──
    const modeChip = mode === 'normal' ? undefined : chip(mode.toUpperCase())
    const head = rule(TITLE, version, width, 2 + (hk('r') === undefined ? 0 : 3) + 4 + (modeChip === undefined ? 0 : modeChip.text.length + 1))
    // A tab's number is the engine's `1: ` once armed (CODE), its own text otherwise.
    const tabSeg = (position: number, label: string, isActive: boolean): Seg => {
      const seg = tabLabel(position, label, isActive)

      return hk(String(position)) === undefined ? seg : { ...seg, text: seg.text.replace(`${position} `, '') }
    }
    const header = (
      <Box flexDirection="column">
        <Box key="header" flexDirection="row" height={1} overflow="hidden">
          {/* ctrl+x 0 borrows diff:previousSource: from the prompt, it enters CODE. */}
          <Button key="brand" plain action="diff:previousSource" onPress={enter}>
            <Text wrap="truncate-end">{head.slice(0, -1).map(seg => segText(seg))}</Text>
          </Button>
          {/* The rule gives way first: the chip and refresh stay at the right edge. */}
          <Box flexGrow={1} flexShrink={1} overflow="hidden">
            <Text wrap="clip">{segText(head[head.length - 1] ?? { text: '' })}</Text>
          </Box>
          <Box flexShrink={0} flexDirection="row">
            {modeChip !== undefined && <Text> </Text>}
            {modeChip !== undefined && segText(modeChip, 'mode-chip')}
            <Text> </Text>
            <Button key="refresh" plain hotkey={hk('r')} onPress={() => refresh($)}>
              <Text color={TONE.brand}>{ICON.refresh}</Text>
            </Button>
            <Text> </Text>
            <Button key="collapse" plain onPress={() => closePane($)}>
              <Text color={TONE.dim}>[-]</Text>
            </Button>
          </Box>
        </Box>
        <Box key="tabs" flexDirection="row" columnGap={1} height={1} overflow="hidden">
          {TABS.map(([tab, label, action], index) => (
            <Button key={`tab-${tab}`} plain hotkey={hk(String(index + 1))} action={action} onPress={() => setTab(tab)}>
              {segText(tabSeg(index + 1, label, chosen.tab === tab))}
            </Button>
          ))}
        </Box>
        {chosen.busy !== '' && (
          <Text color={TONE.warn}>
            {ICON.spin} {chosen.busy}
          </Text>
        )}
      </Box>
    )

    const empty = (words: string, key?: string, label?: string) => (
      <Box flexDirection="column">
        <Text color={TONE.dim} italic>
          {words}
        </Text>
        {key !== undefined && (
          <Text>
            <Text color={TONE.brand}>{key}</Text>
            <Text color={TONE.dim}> {label}</Text>
          </Text>
        )}
      </Box>
    )

    // ── Cursor ──
    // The rows of the tab in the order drawn, each with what a press does:
    // what j/k/g walk and l presses.
    const acts: (readonly [string, () => unknown])[] = []
    const act = <F extends () => unknown>(key: string, press: F): F => {
      acts.push([key, press])

      return press
    }
    // A cursor on a row that went away (a filter, a refresh) lands on the first.
    const cursorOf = (): string =>
      chosen.cursor === '' || acts.some(([key]) => key === chosen.cursor) ? chosen.cursor : (acts[0]?.[0] ?? '')
    // Drawn while the rows still register: the stored cursor, as it is.
    const sel = (key: string) =>
      chosen.cursor === key ? (
        <Text color={TONE.brand} bold>
          {'❯ '}
        </Text>
      ) : (
        ''
      )
    const moveTo = async (cursor: string) => {
      await patch($, { cursor, armed: '' })
      // Best effort: a surface that cannot scroll leaves the row where it is.
      await $.ui.scroll({ to: { key: cursor }, in: PANE }).catch(() => undefined)
    }
    const move = async (by: 1 | -1) => {
      if (acts.length === 0) {
        return
      }
      const at = acts.findIndex(([key]) => key === cursorOf())
      const to = at === -1 ? (by === 1 ? 0 : acts.length - 1) : (at + by + acts.length) % acts.length
      await moveTo(acts[to]?.[0] ?? '')
    }
    const topOrEnd = async () => {
      const at = acts.findIndex(([key]) => key === cursorOf())
      await moveTo(acts[at === 0 ? acts.length - 1 : 0]?.[0] ?? '')
    }
    const open = async () => {
      const hit = acts.find(([key]) => key === cursorOf())

      if (hit === undefined) {
        await move(1)

        return
      }
      await hit[1]()
    }
    // Up a folder, or out of a diff, with the cursor on what was left.
    const back = async () => {
      if (chosen.tab === 'files' && chosen.dir !== '') {
        await patch($, { dir: dirname(chosen.dir), cursor: `dir:${basename(chosen.dir)}`, filter: '', isFiltering: false })
      } else if (chosen.tab === 'diff' && chosen.diffPath !== '') {
        await patch($, { diffPath: '', cursor: `diff:${chosen.diffPath}` })
      } else {
        return
      }
      await refresh($)
    }
    const hasBack = (chosen.tab === 'files' && chosen.dir !== '') || (chosen.tab === 'diff' && chosen.diffPath !== '')

    // The keys of the tab on show, valid now: each tab registers its own.
    type TabKey = { id: string; hotkey: string; label: string; press: () => unknown }
    const tabKeys: TabKey[] = []
    const tabKey = (id: string, hotkey: string, label: string, press: () => unknown) => {
      tabKeys.push({ id, hotkey, label, press })
    }

    // ── Filter (Files: this folder; Diffs: the paths) ──
    const needle = chosen.filter.trim().toLowerCase()
    const holds = (text: string) => needle === '' || text.toLowerCase().includes(needle)
    const openFilter = async () => {
      await patch($, { isFiltering: true })
      await focusField($, 'filter')
    }
    // The keys of the rows a filter leaves, in the order drawn.
    const visibleKeys = (filter: string): string[] => {
      const lower = filter.trim().toLowerCase()
      const has = (text: string) => lower === '' || text.toLowerCase().includes(lower)

      return chosen.tab === 'files'
        ? state.entries.filter(entry => has(entry.name)).map(entry => `${entry.isDir ? 'dir' : 'file'}:${entry.name}`)
        : state.changes.filter(change => has(change.path)).map(change => `diff:${change.path}`)
    }
    const applyFilter = async (typed: string) => {
      const filter = typed.trim()
      const keys = visibleKeys(filter)
      // A cursor on a row the filter hides goes to the first one left.
      const cursor = chosen.cursor === '' || keys.includes(chosen.cursor) ? chosen.cursor : (keys[0] ?? '')
      await patch($, { filter, isFiltering: false, cursor })
      await backToCode(cursor === '' ? 'refresh' : cursor)
    }
    const filterLine = chosen.isFiltering ? (
      <Input
        key="filter"
        value={chosen.filter}
        placeholder={chosen.tab === 'files' ? 'filtrar esta pasta' : 'filtrar pelo caminho'}
        submitLabel="filtrar"
        onInput={value => {
          void patch($, { filter: value })
        }}
        onSubmit={value => {
          void applyFilter(value)
        }}
      />
    ) : needle !== '' ? (
      <Box key="filter-line" flexDirection="row">
        <Text color={TONE.dim}>filtro: </Text>
        <Text color={TONE.brand}>{chosen.filter} </Text>
        <Button key="filter-clear" plain onPress={() => patch($, { filter: '' })}>
          <Text color={TONE.dim}>×</Text>
        </Button>
      </Box>
    ) : undefined

    // What failed, the likely cause, and what to do about it.
    const noRepo =
      state.gitError === 'missing' ? (
        <Box key="no-repo" flexDirection="column">
          <Text color={TONE.bad} bold>
            {ICON.warn} `git` não encontrado
          </Text>
          <Text color={TONE.dim} wrap="wrap">
            instale o git ou confira o PATH, e tecle r para tentar de novo
          </Text>
        </Box>
      ) : (
        <Box key="no-repo" flexDirection="column">
          <Text color={TONE.fg}>esta pasta não é um repositório git</Text>
          <Text color={TONE.dim} wrap="wrap">
            rode `git init` para começar
          </Text>
        </Box>
      )

    // Asked while the rows still register: the stored cursor, as it is.
    const cursorFile = (): string | undefined => {
      const key = chosen.cursor

      if (chosen.tab === 'files' && key.startsWith('file:')) {
        return join(chosen.dir, key.slice('file:'.length)).replace(/^\//, '')
      }
      if (chosen.tab === 'diff' && key.startsWith('diff:')) {
        return key.slice('diff:'.length)
      }

      return undefined
    }

    const filesTab = () => {
      const entries = state.entries.filter(entry => holds(entry.name))
      tabKey('filter', 'f', 'filtro', openFilter)
      if (cursorFile() !== undefined) {
        tabKey('helix', 'e', 'helix', () => openHelix($, state.root, cursorFile() ?? ''))
      }

      return (
        <Box flexDirection="column">
          <Text color={TONE.link} wrap="truncate-start">
            {ICON.home} /{chosen.dir}
          </Text>
          {filterLine}
          {chosen.dir !== '' && (
            <Button
              key="dir-up"
              plain
              onPress={act('dir-up', async () => {
                await patch($, { dir: dirname(chosen.dir), filter: '', isFiltering: false })
                await refresh($)
              })}
            >
              {sel('dir-up')}
              <Text color={TONE.dim}>{ICON.up} ..</Text>
            </Button>
          )}
          {state.entries.length === 0 && empty('Pasta vazia.')}
          {state.entries.length > 0 && entries.length === 0 && empty(`nada com «${chosen.filter.trim()}»`)}
          {entries.map(entry => {
            const path = join(chosen.dir, entry.name).replace(/^\//, '')

            if (entry.isDir) {
              const isTouched = state.changes.some(change => change.path.startsWith(`${path}/`))

              return (
                <Button
                  key={`dir:${entry.name}`}
                  plain
                  onPress={act(`dir:${entry.name}`, async () => {
                    await patch($, { dir: path, filter: '', isFiltering: false, cursor: '' })
                    await refresh($)
                  })}
                >
                  {sel(`dir:${entry.name}`)}
                  <Text color={TONE.brand}>{ICON.folder} </Text>
                  <Text color={TONE.fg} bold>
                    {entry.name}
                  </Text>
                  {isTouched ? <Text color={TONE.warn}> {ICON.dot}</Text> : ''}
                </Button>
              )
            }
            const change = byPath.get(path)
            const extension = entry.name.includes('.') ? (entry.name.split('.').pop() ?? '') : ''
            const [icon, color] = FILE_ICONS[extension.toLowerCase()] ?? [ICON.file, TONE.dim]

            return (
              <Button
                key={`file:${entry.name}`}
                plain
                onPress={act(`file:${entry.name}`, () => openHelix($, state.root, path))}
              >
                {sel(`file:${entry.name}`)}
                <Text color={color}>{icon} </Text>
                <Text color={change === undefined ? TONE.fg : statusColor(change)}>{entry.name}</Text>
                {change === undefined ? '' : <Text color={statusColor(change)}> {statusMark(change)}</Text>}
              </Button>
            )
          })}
        </Box>
      )
    }

    const diffTab = () => {
      if (!state.isRepo) {
        return noRepo
      }

      if (chosen.diffPath !== '') {
        tabKey('helix', 'e', 'helix', () => openHelix($, state.root, chosen.diffPath))

        return (
          <Box flexDirection="column">
            <Box flexDirection="row" columnGap={2}>
              <Button
                key="diff-back"
                plain
                onPress={act('diff-back', async () => {
                  await patch($, { diffPath: '' })
                  await refresh($)
                })}
              >
                {sel('diff-back')}
                <Text color={TONE.dim}>{ICON.back} voltar</Text>
              </Button>
              <Button
                key="diff-edit"
                plain
                onPress={act('diff-edit', () => openHelix($, state.root, chosen.diffPath))}
              >
                {sel('diff-edit')}
                <Text color={TONE.brand}>{ICON.edit} abrir no helix</Text>
              </Button>
            </Box>
            <Text color={TONE.warn} bold wrap="truncate-start">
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
      const changes = state.changes.filter(change => holds(change.path))
      if (state.changes.length > 0) {
        tabKey('filter', 'f', 'filtro', openFilter)
      }
      if (cursorFile() !== undefined) {
        tabKey('helix', 'e', 'helix', () => openHelix($, state.root, cursorFile() ?? ''))
      }

      return (
        <Box flexDirection="column">
          {filterLine}
          {state.changes.length === 0 && (
            <Text color={TONE.ok}>{ICON.check} Árvore limpa, nenhum diff para ver.</Text>
          )}
          {state.changes.length > 0 && changes.length === 0 && empty(`nada com «${chosen.filter.trim()}»`)}
          {changes.map(change => (
            <Button
              key={`diff:${change.path}`}
              plain
              onPress={act(`diff:${change.path}`, async () => {
                await patch($, { diffPath: change.path })
                await refresh($)
              })}
            >
              {sel(`diff:${change.path}`)}
              <Text color={statusColor(change)} bold>
                {statusMark(change)}{' '}
              </Text>
              <Text color={TONE.fg}>{change.path}</Text>
              <Text color={TONE.ok}> +{change.added}</Text>
              <Text color={TONE.bad}> -{change.removed}</Text>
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
        await backToCode('tree-focus')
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
      const newTree = () => void focusField($, 'tree-new')
      tabKey('create', 'n', 'nova worktree', newTree)
      tabKey('insert', 'i', 'campo', newTree)
      // Two presses: the first arms (the label asks), the second removes.
      const remove = (tree: Worktree) => async () => {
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
      }
      // z acts on the worktree under the cursor; the main one has no row to remove.
      const underCursor = state.worktrees.find(tree => chosen.cursor === `rm:${tree.path}`)
      if (underCursor !== undefined) {
        tabKey('remove', 'z', chosen.armed === underCursor.path ? 'remover? z de novo' : 'remover', remove(underCursor))
      }
      const others = state.worktrees.filter(tree => !tree.isMain)

      return (
        <Box flexDirection="column">
          {state.worktrees.map(tree => (
            <Box key={`tree:${tree.path}`} flexDirection="column" marginBottom={1}>
              <Box flexDirection="row" justifyContent="space-between">
                <Text color={tree.isCurrent ? TONE.ok : TONE.git} bold wrap="truncate-end">
                  {tree.isCurrent ? ICON.check : ICON.trees} {tree.branch}
                  {tree.isMain ? ' (principal)' : ''}
                </Text>
                {!tree.isMain && !tree.isCurrent && (
                  <Button key={`rm:${tree.path}`} plain onPress={act(`rm:${tree.path}`, remove(tree))}>
                    {sel(`rm:${tree.path}`)}
                    <Text color={TONE.bad} bold={chosen.armed === tree.path}>
                      {ICON.trash}
                      {chosen.armed === tree.path ? ' remover? z de novo' : ''}
                    </Text>
                  </Button>
                )}
              </Box>
              <Text color={TONE.dim} wrap="truncate-start">
                {tree.path}
              </Text>
            </Box>
          ))}
          {others.length === 0 && empty('Nenhuma worktree além da principal.', 'n', 'nova worktree')}
          <Button key="tree-focus" plain onPress={newTree}>
            <Text color={TONE.brand}>{ICON.plus} nova worktree</Text>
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

    // ── Projeto: what project-glance read, drawn here so the column keeps one pane ──
    const projectTab = () => {
      const g = info
      if (g === null) {
        return empty('Sem dados do projeto. Instale o project-glance (eusener/claude-project-glance) ou espere a primeira leitura.')
      }
      const row = (key: string, content: unknown) => (
        <Box key={key} height={1} overflow="hidden">
          <Text wrap="truncate-end">{content as never}</Text>
        </Box>
      )
      const section = (label: string) => (
        <Box key={`section-${label}`} marginTop={1} height={1} overflow="hidden">
          <Text wrap="clip">
            <Text color={TONE.dim}>{`── ${label} ${'─'.repeat(Math.max(0, width - label.length - 4))}`}</Text>
          </Text>
        </Box>
      )
      const lines: unknown[] = [
        row('p-identity', (
          <Text>
            <Text color={TONE.brand}>{`${KIT.identity} `}</Text>
            <Text bold>{g.name}</Text>
            {g.version !== undefined && <Text color={TONE.dim}>{` v${g.version}`}</Text>}
          </Text>
        )),
        row('p-root', <Text color={TONE.dim}>{`  ${g.root}`}</Text>),
      ]
      if (g.remote !== undefined) {
        lines.push(row('p-remote', <Text color={TONE.dim}>{`${KIT.remote} ${g.remote}`}</Text>))
      }
      lines.push(section('git'))
      if (!g.isRepo) {
        lines.push(row('p-nogit', <Text color={TONE.dim}>sem git nesta pasta</Text>))
      } else {
        lines.push(row('p-branch', (
          <Text>
            <Text color={TONE.git}>{`${KIT.branch} `}</Text>
            <Text bold>{g.branch ?? 'HEAD'}</Text>
            {g.isDetached && <Text color={TONE.warn}> destacado</Text>}
            {g.hasUpstream && g.ahead > 0 && <Text color={TONE.ok}>{` ↑${g.ahead}`}</Text>}
            {g.hasUpstream && g.behind > 0 && <Text color={TONE.warn}>{` ↓${g.behind}`}</Text>}
            {!g.hasUpstream && <Text color={TONE.dim}> local</Text>}
          </Text>
        )))
        const counts: (readonly [number, string, string, string])[] = [
          [g.conflicts, '✕', 'conflitos', TONE.bad],
          [g.staged, '●', 'staged', TONE.ok],
          [g.modified, 'Δ', 'modificados', TONE.warn],
          [g.untracked, '?', 'novos', TONE.dim],
          [g.stashes, '≡', 'stash', TONE.link],
        ]
        if (g.staged + g.modified + g.untracked + g.conflicts === 0) {
          lines.push(row('p-clean', <Text color={TONE.ok}>✓ limpo</Text>))
        }
        for (const [n, mark, label, color] of counts.filter(([n]) => n > 0)) {
          lines.push(row(`p-count-${label}`, (
            <Text>
              <Text color={color}>{`${mark} `}</Text>
              {`${n} `}
              <Text color={TONE.dim}>{label}</Text>
            </Text>
          )))
        }
        if (g.commit !== undefined) {
          lines.push(row('p-commit', (
            <Text>
              <Text color={TONE.link}>{`${KIT.commit} `}</Text>
              <Text color={TONE.dim}>{`${g.commit.hash} · ${g.commit.age}`}</Text>
            </Text>
          )))
          lines.push(
            <Box key="p-subject" paddingLeft={2}>
              <Text wrap="wrap">{g.commit.subject}</Text>
            </Box>,
          )
        }
      }
      lines.push(section('linguagens'))
      if (g.langs.length === 0) {
        lines.push(row('p-nolangs', <Text color={TONE.dim}>sem código detectado</Text>))
      } else {
        let used = 0
        const bar = g.langs.map((lang, i) => {
          const n = i === g.langs.length - 1 ? width - used : Math.round(lang.share * width)
          const take = Math.max(0, Math.min(n, width - used))
          used += take

          return <Text key={`p-bar-${lang.name}`} color={lang.color}>{'━'.repeat(take)}</Text>
        })
        lines.push(row('p-bar', bar))
        for (const lang of g.langs) {
          const pct = `${Math.round(lang.share * 100)}%`
          const room = Math.max(1, width - 2 - pct.length)
          lines.push(row(`p-lang-${lang.name}`, (
            <Text>
              <Text color={lang.color}>●</Text>
              {` ${lang.name.slice(0, room - 1).padEnd(room)}`}
              <Text color={TONE.dim}>{pct}</Text>
            </Text>
          )))
        }
      }
      if (g.stack.length > 0) {
        lines.push(section('stack'))
        lines.push(
          <Box key="p-stack">
            <Text wrap="wrap">
              <Text color={TONE.note}>{`${KIT.stack} `}</Text>
              {g.stack.join(' · ')}
            </Text>
          </Box>,
        )
      }

      return <Box flexDirection="column">{lines as never}</Box>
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
      const stageAll = () =>
        busy($, 'stage…', async () => {
          fail($, 'git add', await git($, state.root, ['add', '-A']))
        })
      const unstageAll = () =>
        busy($, 'unstage…', async () => {
          fail($, 'git restore', await git($, state.root, ['restore', '--staged', '--', '.']))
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

          if (typed !== undefined) {
            await backToCode('commit')
          }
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

      // Keeps one side whole, on a second press. A side that deleted the file
      // keeps the deletion.
      const keep = (change: Change, side: 'ours' | 'theirs') => async () => {
        if (chosen.armed !== `${side}:${change.path}`) {
          await patch($, { armed: `${side}:${change.path}` })

          return
        }
        await busy($, side === 'ours' ? 'mantendo o nosso…' : 'mantendo o deles…', async () => {
          await patch($, { armed: '' })
          const isDeleted = side === 'ours' ? change.x === 'D' : change.y === 'D'
          const ran = isDeleted
            ? await git($, state.root, ['rm', '--quiet', '--', change.path])
            : await git($, state.root, ['checkout', `--${side}`, '--', change.path])

          if (!fail($, 'git checkout', ran) && !isDeleted) {
            fail($, 'git add', await git($, state.root, ['add', '--', change.path]))
          }
        })
      }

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

      const message = () => void focusField($, 'message')
      // The tab's own letters: the operation's two only while one waits.
      tabKey('commit', 'c', 'commit', () => commit())
      tabKey('generate', 'm', 'mensagem', generate)
      tabKey('push', 's', 'push', push)
      tabKey('stage-all', 'a', 'stage tudo', stageAll)
      tabKey('unstage-all', 'u', 'unstage tudo', unstageAll)
      tabKey('fetch', 't', 'fetch', fetch)
      tabKey('pull', 'p', 'pull', pull)
      tabKey('insert', 'i', 'campo', message)
      if (operation !== '') {
        tabKey('continue', 'o', 'continuar', proceed)
        tabKey('abort', 'z', chosen.armed === 'abort' ? 'abortar? z de novo' : 'abortar', abort)
      }

      const armedLabel = (key: string, words: string) => (chosen.armed === key ? `${words}? l de novo` : words)
      const conflictRow = (change: Change) => (
        <Box key={`conflict:${change.path}`} flexDirection="column">
          <Text color={TONE.bad} bold wrap="truncate-start">
            {ICON.warn} {change.x}
            {change.y} {change.path}
          </Text>
          <Box flexDirection="row" columnGap={2} flexWrap="wrap" marginLeft={2}>
            <Button
              key={`c-edit:${change.path}`}
              plain
              onPress={act(`c-edit:${change.path}`, () => openHelix($, state.root, change.path))}
            >
              {sel(`c-edit:${change.path}`)}
              <Text color={TONE.brand}>{ICON.edit} helix</Text>
            </Button>
            <Button key={`c-ours:${change.path}`} plain onPress={act(`c-ours:${change.path}`, keep(change, 'ours'))}>
              {sel(`c-ours:${change.path}`)}
              <Text color={chosen.armed === `ours:${change.path}` ? TONE.warn : TONE.link} bold={chosen.armed === `ours:${change.path}`}>
                {armedLabel(`ours:${change.path}`, 'nosso')}
              </Text>
            </Button>
            <Button
              key={`c-theirs:${change.path}`}
              plain
              onPress={act(`c-theirs:${change.path}`, keep(change, 'theirs'))}
            >
              {sel(`c-theirs:${change.path}`)}
              <Text color={chosen.armed === `theirs:${change.path}` ? TONE.warn : TONE.git} bold={chosen.armed === `theirs:${change.path}`}>
                {armedLabel(`theirs:${change.path}`, 'deles')}
              </Text>
            </Button>
            <Button key={`c-done:${change.path}`} plain onPress={act(`c-done:${change.path}`, () => resolved(change))}>
              {sel(`c-done:${change.path}`)}
              <Text color={TONE.ok}>{ICON.check} resolvido</Text>
            </Button>
          </Box>
        </Box>
      )

      const operationBox =
        operation === '' ? null : (
          <Box flexDirection="column" marginBottom={1}>
            <Text color={TONE.warn} bold>
              {ICON.merge} {operation} em andamento
              {conflicts.length > 0 ? ` · ${conflicts.length} conflito(s)` : ' · sem conflitos'}
            </Text>
            {conflicts.map(conflictRow)}
            <Box flexDirection="row" columnGap={2} flexWrap="wrap">
              <Button key="op-continue" plain onPress={act('op-continue', proceed)}>
                {sel('op-continue')}
                <Text color={conflicts.length > 0 ? TONE.dim : TONE.ok} bold>
                  {ICON.play} continuar
                </Text>
              </Button>
              <Button key="op-abort" plain onPress={act('op-abort', abort)}>
                {sel('op-abort')}
                <Text color={TONE.bad} bold={chosen.armed === 'abort'}>
                  {ICON.stop} {chosen.armed === 'abort' ? 'abortar? z de novo' : 'abortar'}
                </Text>
              </Button>
            </Box>
          </Box>
        )

      // Conflicts outside an operation (a stash pop, an apply) still get rows.
      const looseConflicts =
        operation === '' && conflicts.length > 0 ? (
          <Box flexDirection="column" marginBottom={1}>
            <Text color={TONE.bad} bold>
              {ICON.warn} Conflitos ({conflicts.length})
            </Text>
            {conflicts.map(conflictRow)}
          </Box>
        ) : null

      // A function, drawn in place: its rows register in the order drawn.
      const syncBox = () => (
        <Box flexDirection="column" marginTop={1}>
          <Text color={TONE.git} bold>
            {ICON.branch} Sincronizar e merge
          </Text>
          <Box flexDirection="row" columnGap={2} flexWrap="wrap">
            <Button key="fetch" plain onPress={act('fetch', fetch)}>
              {sel('fetch')}
              <Text color={TONE.link}>{ICON.fetch} fetch</Text>
            </Button>
            <Button key="pull" plain onPress={act('pull', pull)}>
              {sel('pull')}
              <Text color={TONE.link}>
                {ICON.pull} pull{state.behind > 0 ? ` ↓${state.behind}` : ''}
              </Text>
            </Button>
          </Box>
          {operation === '' && state.branches.length > 0 && (
            <Box flexDirection="column">
              <Text color={TONE.dim} wrap="truncate-end">
                merge em {state.branch}:
              </Text>
              {state.branches.map(branch => (
                <Button key={`merge:${branch}`} plain onPress={act(`merge:${branch}`, merge(branch))}>
                  {sel(`merge:${branch}`)}
                  <Text
                    color={chosen.armed === `merge:${branch}` ? TONE.warn : TONE.git}
                    bold={chosen.armed === `merge:${branch}`}
                  >
                    {ICON.merge} {branch}
                    {chosen.armed === `merge:${branch}` ? ' · merge? l de novo' : ''}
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
          onPress={act(`${isIndex ? 'staged' : 'tree'}:${change.path}`, () =>
            isIndex ? unstage(change.path) : stage(change.path),
          )}
        >
          {sel(`${isIndex ? 'staged' : 'tree'}:${change.path}`)}
          <Text color={isIndex ? TONE.ok : TONE.dim}>{isIndex ? ICON.check : ICON.plus} </Text>
          <Text color={statusColor(change)} bold>
            {isIndex ? change.x : statusMark(change)}{' '}
          </Text>
          <Text color={TONE.fg}>{change.path}</Text>
        </Button>
      )

      return (
        <Box flexDirection="column">
          {operationBox}
          {looseConflicts}
          <Text color={TONE.ok} bold>
            {ICON.check} Em stage ({staged.length})
          </Text>
          {staged.length === 0 && empty('Nada em stage.')}
          {staged.map(change => row(change, true))}
          <Box marginTop={1}>
            <Text color={TONE.warn} bold>
              {ICON.dot} Alterações ({unstaged.length})
            </Text>
          </Box>
          {unstaged.length === 0 && empty('Nada pendente.')}
          {unstaged.map(change => row(change, false))}
          <Box flexDirection="row" columnGap={2} marginTop={1} flexWrap="wrap">
            <Button key="stage-all" plain onPress={act('stage-all', stageAll)}>
              {sel('stage-all')}
              <Text color={TONE.ok}>{ICON.plus} tudo</Text>
            </Button>
            <Button key="unstage-all" plain onPress={act('unstage-all', unstageAll)}>
              {sel('unstage-all')}
              <Text color={TONE.note}>{ICON.minus} nada</Text>
            </Button>
            <Button key="message-focus" plain onPress={message}>
              <Text color={TONE.brand}>{ICON.edit} mensagem</Text>
            </Button>
          </Box>
          <Text color={TONE.dim} wrap="clip">
            {'─'.repeat(width)}
          </Text>
          <Input
            key="message"
            rows={4}
            placeholder="mensagem do commit (m gera uma)"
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
            <Button key="generate" plain onPress={act('generate', generate)}>
              {sel('generate')}
              <Text color={TONE.git} bold>
                {ICON.magic} gerar
              </Text>
            </Button>
            <Button key="commit" plain onPress={act('commit', () => commit())}>
              {sel('commit')}
              <Text color={TONE.onBrand} backgroundColor={TONE.ok} bold>
                {` ${ICON.commit} commit `}
              </Text>
            </Button>
            <Button key="push" plain onPress={act('push', push)}>
              {sel('push')}
              <Text color={TONE.link} bold>
                {ICON.push} push{state.ahead > 0 ? ` ↑${state.ahead}` : ''}
              </Text>
            </Button>
          </Box>
          {syncBox()}
        </Box>
      )
    }

    // ── Body first: drawing it registers the rows and the tab's keys ──
    const tabBody =
      chosen.tab === 'files'
        ? filesTab()
        : chosen.tab === 'diff'
          ? diffTab()
          : chosen.tab === 'trees'
            ? treesTab()
            : chosen.tab === 'project'
              ? projectTab()
              : gitTab()

    // ── Keymap ──
    // The tab's keys first, then the common ones; the legend's Buttons hold
    // the hotkeys, so only what acts here is armed.
    type KeyDef = { id: string; hotkey: string; label: string; press: () => unknown }
    const COMMON: (KeyDef & { when: boolean })[] = [
      { id: 'down', hotkey: 'j', label: 'desce', when: acts.length > 0, press: () => move(1) },
      { id: 'up', hotkey: 'k', label: 'sobe', when: acts.length > 0, press: () => move(-1) },
      { id: 'open', hotkey: 'l', label: 'abre', when: acts.length > 0, press: open },
      { id: 'back', hotkey: 'h', label: 'volta', when: hasBack, press: back },
      { id: 'ends', hotkey: 'g', label: 'topo/fim', when: acts.length > 1, press: topOrEnd },
    ]
    const legendEntries: KeyDef[] = showHelp ? [] : [...tabKeys, ...COMMON.filter(one => one.when)]

    // ── Help (0): every key of the mod, grouped, in place of the body ──
    const helpLine = (key: string, words: string, id: string) => (
      <Text key={id} wrap="truncate-end">
        <Text color={TONE.brand}>{`${key} `.padEnd(8)}</Text>
        <Text color={TONE.fg}>{words}</Text>
      </Text>
    )
    const help = (
      <Box key="help" flexDirection="column">
        <Text color={TONE.dim} bold>
          Comum
        </Text>
        {helpLine('j / k', 'desce / sobe o cursor', 'h-jk')}
        {helpLine('l', 'aciona a linha do cursor', 'h-l')}
        {helpLine('h', 'volta um nível (pasta acima, sai do diff)', 'h-h')}
        {helpLine('g', 'alterna entre a primeira e a última linha', 'h-g')}
        {helpLine('1-5', 'Arquivos · Diffs · Trees · Git · Projeto', 'h-tabs')}
        {helpLine('r', 'atualiza', 'h-r')}
        {helpLine('0', 'abre e fecha esta ajuda', 'h-0')}
        {helpLine('-', 'recolhe o painel numa linha acima do prompt', 'h-collapse')}
        {helpLine('esc', 'volta ao prompt (NORMAL)', 'h-esc')}
        <Box marginTop={1}>
          <Text color={TONE.dim} bold>
            Esta aba
          </Text>
        </Box>
        {tabKeys.length === 0 && empty('nenhuma tecla própria')}
        {tabKeys.map(one => helpLine(one.hotkey, one.label, `h-${one.id}`))}
        <Box marginTop={1}>
          <Text color={TONE.dim} bold>
            Pelo prompt
          </Text>
        </Box>
        {helpLine('ctrl+x 0', 'entra no CODE', 'h-enter')}
        {helpLine('ctrl+x 1-4', 'Arquivos · Diffs · Trees · Git (a aba à mostra entra no CODE)', 'h-chords')}
        {helpLine('ctrl+x 8', 'Projeto', 'h-chord-project')}
      </Box>
    )

    // ── Footer: a rule and one row of keys, cut at the end ──
    const keyText = (key: string, words: string) =>
      hk(key) === undefined ? (
        <Text wrap="truncate-end">
          <Text color={TONE.brand}>{key}</Text>
          <Text color={TONE.dim}> {words}</Text>
        </Text>
      ) : (
        <Text color={TONE.dim} wrap="truncate-end">
          {words}
        </Text>
      )
    const footerRows = 2
    // The keys the pane itself arms in CODE: header (r, 1–4), legend, help (0).
    const armedKeys = new Set(['r', '0', '1', '2', '3', '4', '5', ...legendEntries.map(one => one.hotkey)])
    const legend = (
      <Box flexDirection="column">
        <Text color={TONE.dim} wrap="clip">
          {'─'.repeat(width)}
        </Text>
        {/* In CODE every other letter and digit is armed to do nothing: the engine
            gives an unarmed key to the prompt and takes the keyboard back there. */}
        {mode === 'code' && (
          <Box key="traps" width={0} height={0} overflow="hidden">
            {[...'abcdefghijklmnopqrstuvwxyz0123456789']
              .filter(key => !armedKeys.has(key))
              .map(key => (
                <Button key={`trap-${key}`} plain hotkey={key} onPress={() => undefined}>
                  <Text> </Text>
                </Button>
              ))}
          </Box>
        )}
        {mode === 'normal' ? (
          <Box key="keys" flexDirection="row" height={1} overflow="hidden">
            <Button key="key-enter" plain onPress={enter}>
              <Text wrap="truncate-end">
                <Text color={TONE.brand}>ctrl+x 0</Text>
                <Text color={TONE.dim}> entrar · </Text>
                <Text color={TONE.brand}>ctrl+x 1-4</Text>
                <Text color={TONE.dim}> abas</Text>
              </Text>
            </Button>
          </Box>
        ) : (
          <Box key="keys" flexDirection="row" height={1} overflow="hidden">
            {/* A key that does not fit wraps to a hidden row: whole keys or none. */}
            <Box flexDirection="row" flexWrap="wrap" columnGap={2} flexGrow={1} flexShrink={1} height={1} overflow="hidden">
              {legendEntries.map(one => (
                <Button key={`key-${one.id}`} plain hotkey={hk(one.hotkey)} onPress={one.press}>
                  {keyText(one.hotkey, one.label)}
                </Button>
              ))}
              <Button key="key-collapse" plain hotkey={hk('-')} onPress={() => closePane($)}>
                {keyText('-', 'recolher')}
              </Button>
            </Box>
            <Box flexShrink={0} marginLeft={1}>
              <Button key="key-help" plain hotkey={hk('0')} onPress={() => patch($, { help: !chosen.help })}>
                {keyText('0', showHelp ? 'fechar' : 'ajuda')}
              </Button>
            </Box>
          </Box>
        )}
      </Box>
    )

    const body = showHelp ? help : tabBody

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
