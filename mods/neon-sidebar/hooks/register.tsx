import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeSetArgs } from 'claude-code'

import type { Change, Entry, Repo, Tab, View, Worktree } from '../types'
import { makeColors } from './make-colors.js'

type Engine = EngineInterface

const PLUGIN = 'neon-sidebar'
const PANE = 'neon-sidebar'
const TITLE = 'Neon'
const REFRESH_MS = 6000
const MAX_ENTRIES = 300
const MAX_DIFF_LINES = 400
const MAX_PROMPT_DIFF = 14000

// The neon palette. Raw colors: the terminal draws them as written.
const CYAN = '#00f0ff'
const PINK = '#ff2bd6'
const GREEN = '#39ff14'
const YELLOW = '#ffe600'
const ORANGE = '#ff9e3d'
const PURPLE = '#b388ff'
const RED = '#ff3864'
const MUTED = '#7a80a8'
const INK = '#0b0b16'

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
} as const

const FILE_ICONS: Record<string, readonly [string, string]> = {
  php: ['', PURPLE],
  js: ['', YELLOW],
  mjs: ['', YELLOW],
  cjs: ['', YELLOW],
  jsx: ['', CYAN],
  ts: ['', CYAN],
  tsx: ['', CYAN],
  vue: ['', GREEN],
  json: ['', YELLOW],
  md: ['', CYAN],
  css: ['', CYAN],
  scss: ['', PINK],
  html: ['', ORANGE],
  py: ['', YELLOW],
  rs: ['', ORANGE],
  go: ['', CYAN],
  rb: ['', RED],
  sh: ['', GREEN],
  bash: ['', GREEN],
  zsh: ['', GREEN],
  toml: ['', MUTED],
  yaml: ['', MUTED],
  yml: ['', MUTED],
  lock: ['', MUTED],
  env: ['', YELLOW],
  sql: ['', PINK],
  png: ['', PURPLE],
  jpg: ['', PURPLE],
  jpeg: ['', PURPLE],
  svg: ['', PURPLE],
  gif: ['', PURPLE],
  webp: ['', PURPLE],
}

const EMPTY_VIEW: View = {
  tab: 'files',
  dir: '',
  diffPath: '',
  message: '',
  busy: '',
  armed: '',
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
}

// Change a tag when its value's fields change: a reload keeps what was stored.
const view = atom({ plugin: 'neon-sidebar', key: 'view' } as const, EMPTY_VIEW, {
  shape: 'view-1',
})
const repo = atom({ plugin: 'neon-sidebar', key: 'repo' } as const, EMPTY_REPO, {
  shape: 'repo-1',
})

// What the person is typing in the message field. Kept out of `$.state` so a
// key does not redraw the pane under the field; a reload falls back to the
// stored message.
let draft: string | undefined
let isRefreshing = false
// The keys of the rows j and k walk, in the order last drawn, and the one the
// focus ring is on. Module state: a reload starts the walk from the top.
let rows: readonly string[] = []
let ring = ''

const basename = (path: string): string => path.split('/').filter(Boolean).pop() ?? path
const dirname = (path: string): string => path.split('/').slice(0, -1).join('/')
const join = (root: string, rest: string): string => (rest === '' ? root : `${root}/${rest}`)
const shellQuote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`
const firstLine = (text: string): string => text.trim().split('\n')[0] ?? ''

const isStaged = (change: Change): boolean => change.x !== ' ' && change.x !== '?'
const isUnstaged = (change: Change): boolean => change.y !== ' '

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
      const [status, numstat, trees] = await Promise.all([
        git($, root, ['status', '--porcelain=v1', '-b', '-z', '-uall']),
        git($, root, ['diff', '--numstat', 'HEAD']),
        git($, root, ['worktree', 'list', '--porcelain']),
      ])
      Object.assign(fresh, parseStatus(status.stdout))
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

const NEON = makeColors({
  label: 'Neon',
  only: 'dark',
  roles: { accent: CYAN, danger: RED, success: GREEN, warning: YELLOW, pro: PINK },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#0b0b16',
        'surface-1': '#11112a',
        'surface-2': '#161636',
        'surface-3': '#1a1a3e',
        'text-primary': '#eef0ff',
        'text-secondary': '#c3c8f0',
        'text-muted': '#9aa0d0',
      },
    },
    git: { added: GREEN, removed: RED, modified: YELLOW, merged: PURPLE },
  },
})
const LOOK: ThemeSetArgs = { colors: NEON.theme }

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

/** Moves the focus ring one row down or up the tab's list, around its ends. */
const step = async ($: Engine, by: 1 | -1): Promise<void> => {
  if (rows.length === 0) {
    return
  }
  const at = rows.indexOf(ring)
  const to = at === -1 ? (by === 1 ? 0 : rows.length - 1) : (at + by + rows.length) % rows.length
  const key = rows[to] ?? ''

  if (await focusOn($, key)) {
    ring = key
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'sidebar',
      description: 'Abre ou fecha a coluna lateral neon (arquivos, diffs, worktrees, git)',
    })

    try {
      // Desktop and mobile paint the look; the terminal gets its neon from
      // the pane and the status line below.
      await $.theme.set(LOOK)
    } catch (error) {
      $.ui.log(`${PLUGIN}: ${String(error)}`, { to: 'debug' })
    }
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

  // Where the ring is, whoever moved it: Tab, a click, or j and k below.
  on('ui.focus', { requestId: PANE }, async ($, e, next) => {
    const moved = await next(e)

    if (moved.deny === undefined) {
      ring = e.element ?? ''
    }

    return moved
  })

  // The terminal's share of the global neon: one bright row under the
  // person's own status line.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { Box, Text } = $.ui.resolve(e)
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
    const chosen = await read($, view)
    const state = await read($, repo)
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
          <Text color={PINK} bold wrap="truncate-end">
            {ICON.logo} {basename(state.root) || 'neon'}
          </Text>
          <Button key="refresh" plain hotkey="r" onPress={() => refresh($)}>
            <Text color={CYAN}>{ICON.refresh}</Text>
          </Button>
        </Box>
        {state.isRepo && (
          <Text color={PURPLE} wrap="truncate-end">
            {ICON.git} {state.branch}
            {state.ahead > 0 ? `  ↑${state.ahead}` : ''}
            {state.behind > 0 ? `  ↓${state.behind}` : ''}
          </Text>
        )}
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
                await patch($, { tab, armed: '' })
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
        <Box flexDirection="row" columnGap={2}>
          <Button key="nav-down" plain hotkey="j" onPress={() => step($, 1)}>
            <Text color={MUTED}>↓</Text>
          </Button>
          <Button key="nav-up" plain hotkey="k" onPress={() => step($, -1)}>
            <Text color={MUTED}>↑</Text>
          </Button>
          <Text color={MUTED} wrap="truncate-end">
            {e.props.isFocused ? 'enter abre · esc sai' : 'ctrl+x tab: foco'}
          </Text>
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
            onPress={async () => {
              await patch($, { dir: dirname(chosen.dir) })
              await refresh($)
            }}
          >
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
                onPress={async () => {
                  await patch($, { dir: path })
                  await refresh($)
                }}
              >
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
          const [icon, color] = FILE_ICONS[extension.toLowerCase()] ?? [ICON.file, MUTED]

          return (
            <Button
              key={`file:${entry.name}`}
              plain
              onPress={() => openHelix($, state.root, path)}
            >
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
                onPress={async () => {
                  await patch($, { diffPath: '' })
                  await refresh($)
                }}
              >
                <Text color={CYAN}>{ICON.back} voltar</Text>
              </Button>
              <Button
                key="diff-edit"
                plain
                hotkey="e"
                onPress={() => openHelix($, state.root, chosen.diffPath)}
              >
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
              onPress={async () => {
                await patch($, { diffPath: change.path })
                await refresh($)
              }}
            >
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
                    onPress={async () => {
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
                    }}
                  >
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
          <Button key="tree-focus" plain hotkey="n" onPress={() => void focusOn($, 'tree-new')}>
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
      const staged = state.changes.filter(isStaged)
      const unstaged = state.changes.filter(isUnstaged)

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

      const row = (change: Change, isIndex: boolean) => (
        <Button
          key={`${isIndex ? 'staged' : 'tree'}:${change.path}`}
          plain
          onPress={() => (isIndex ? unstage(change.path) : stage(change.path))}
        >
          <Text color={isIndex ? GREEN : MUTED}>{isIndex ? ICON.check : ICON.plus} </Text>
          <Text color={statusColor(change)} bold>
            {isIndex ? change.x : statusMark(change)}{' '}
          </Text>
          <Text color="text">{change.path}</Text>
        </Button>
      )

      return (
        <Box flexDirection="column">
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
              onPress={() =>
                busy($, 'stage…', async () => {
                  fail($, 'git add', await git($, state.root, ['add', '-A']))
                })
              }
            >
              <Text color={GREEN}>{ICON.plus} tudo</Text>
            </Button>
            <Button
              key="unstage-all"
              plain
              hotkey="u"
              onPress={() =>
                busy($, 'unstage…', async () => {
                  fail($, 'git restore', await git($, state.root, ['restore', '--staged', '--', '.']))
                })
              }
            >
              <Text color={ORANGE}>{ICON.minus} nada</Text>
            </Button>
            <Button key="message-focus" plain hotkey="m" onPress={() => void focusOn($, 'message')}>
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
            <Button key="generate" plain hotkey="g" onPress={generate}>
              <Text color={PURPLE} bold>
                {ICON.magic} gerar
              </Text>
            </Button>
            <Button key="commit" plain hotkey="c" onPress={() => commit()}>
              <Text color={INK} backgroundColor={GREEN} bold>
                {` ${ICON.commit} commit `}
              </Text>
            </Button>
            <Button key="push" plain hotkey="p" onPress={push}>
              <Text color={CYAN} bold>
                {ICON.push} push{state.ahead > 0 ? ` ↑${state.ahead}` : ''}
              </Text>
            </Button>
          </Box>
        </Box>
      )
    }

    // What j and k walk: the tab's rows and buttons, never a text field, where
    // a letter is typed (n and m reach those).
    rows =
      chosen.tab === 'files'
        ? [
            ...(chosen.dir === '' ? [] : ['dir-up']),
            ...state.entries.map(entry => `${entry.isDir ? 'dir' : 'file'}:${entry.name}`),
          ]
        : !state.isRepo
          ? []
          : chosen.tab === 'diff'
            ? chosen.diffPath === ''
              ? state.changes.map(change => `diff:${change.path}`)
              : ['diff-back', 'diff-edit']
            : chosen.tab === 'trees'
              ? [
                  ...state.worktrees
                    .filter(tree => !tree.isMain && !tree.isCurrent)
                    .map(tree => `rm:${tree.path}`),
                  'tree-focus',
                ]
              : [
                  ...state.changes.filter(isStaged).map(change => `staged:${change.path}`),
                  ...state.changes.filter(isUnstaged).map(change => `tree:${change.path}`),
                  'stage-all',
                  'unstage-all',
                  'message-focus',
                  'generate',
                  'commit',
                  'push',
                ]

    const body =
      chosen.tab === 'files'
        ? filesTab()
        : chosen.tab === 'diff'
          ? diffTab()
          : chosen.tab === 'trees'
            ? treesTab()
            : gitTab()

    return (
      <Box flexDirection="column">
        {header}
        {body}
      </Box>
    )
  })
}
