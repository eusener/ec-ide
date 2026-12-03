// git.ts: everything the pane asks of git, and what it reads back. The parts
// that take no engine (the parsers, the commands through a `Git` runner) are
// tested on their own in tests/git.test.ts, with a fake runner.
import type { EngineInterface } from 'claude-code'

import type { Change, Operation, Repo, Worktree } from '../types'
import { ICON } from './icons.js'
import { join } from './paths.js'

type Engine = EngineInterface

// The branches the git tab offers to merge, the most recently touched first.
export const MAX_BRANCHES = 8
export const MAX_DIFF_LINES = 400
export const MAX_PROMPT_DIFF = 14000

export type Ran = { exitCode: number; stdout: string; stderr: string }
/** Runs `git <args>` in one folder. The real one is `gitIn($, root)`. */
export type Git = (args: readonly string[], timeoutMs?: number) => Promise<Ran>
/** Whether a path exists. The real one is `$.fs.exists`. */
export type Exists = (path: string) => Promise<boolean>

export function run($: Engine, argv: readonly string[], cwd?: string, timeoutMs = 20000): Promise<Ran> {
  return (async () => {
    try {
      const init = cwd === undefined || cwd === '' ? { timeoutMs } : { cwd, timeoutMs }
      const { exitCode, stdout, stderr } = await $.process.run(argv, init)

      return { exitCode, stdout, stderr }
    } catch (error) {
      return { exitCode: -1, stdout: '', stderr: String(error) }
    }
  })()
}

export function git($: Engine, cwd: string, args: readonly string[], timeoutMs?: number): Promise<Ran> {
  return run($, ['git', ...args], cwd, timeoutMs)
}

/** The runner of git in `root`, for the functions below. */
export function gitIn($: Engine, root: string): Git {
  return (args, timeoutMs) => git($, root, args, timeoutMs)
}

export const isStaged = (change: Change): boolean => change.x !== ' ' && change.x !== '?'
export const isUnstaged = (change: Change): boolean => change.y !== ' '
// The pairs `git status` gives a path both sides changed and git could not join.
export const CONFLICT_PAIRS = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])
export const isConflict = (change: Change): boolean => CONFLICT_PAIRS.has(change.x + change.y)
/** A conflict marker left in a file's text: a line of seven < or >. */
export const hasConflictMarkers = (text: string): boolean => /^(<{7}|>{7})( |$)/m.test(text)

export const parseStatus = (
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

export const parseWorktrees = (stdout: string, root: string): Worktree[] =>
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
export const OPERATION_MARKS: readonly (readonly [string, Exclude<Operation, ''>])[] = [
  ['MERGE_HEAD', 'merge'],
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
]

/** The operation that waits for the person in `root`, or '' for none. */
export const readOperation = async (git: Git, exists: Exists, root: string): Promise<Operation> => {
  const ran = await git(['rev-parse', ...OPERATION_MARKS.flatMap(([mark]) => ['--git-path', mark])])
  const paths = ran.exitCode === 0 ? ran.stdout.split('\n').filter(Boolean) : []

  for (const [index, [, operation]] of OPERATION_MARKS.entries()) {
    const path = paths[index]

    const isThere =
      path !== undefined && (await exists(path.startsWith('/') ? path : join(root, path)).catch(() => false))

    if (isThere) {
      return operation
    }
  }

  return ''
}

/** The diff of one path against HEAD (a new file against nothing), cut at MAX_DIFF_LINES. */
export const readDiff = async (git: Git, change: Change | undefined, path: string): Promise<string> => {
  if (path === '') {
    return ''
  }
  const ran =
    change !== undefined && change.x === '?'
      ? await git(['diff', '--no-color', '--no-index', '--', '/dev/null', path])
      : await git(['diff', '--no-color', 'HEAD', '--', path])
  const lines = ran.stdout.split('\n')

  return lines.length > MAX_DIFF_LINES ? `${lines.slice(0, MAX_DIFF_LINES).join('\n')}\n` : ran.stdout
}

// ── Commit message ──────────────────────────────────────────────────────────

export const SYSTEM = [
  'Você escreve mensagens de commit no padrão Conventional Commits, em português do Brasil.',
  'Responda somente com a mensagem, nada antes nem depois.',
  'Primeira linha: tipo(escopo opcional): resumo, no imperativo, em minúsculas, sem ponto final, com até 72 caracteres.',
  'Tipos: feat, fix, refactor, docs, style, test, chore, perf, build, ci.',
  'Só quando a mudança pedir, uma linha em branco e até três tópicos curtos iniciados por "- ".',
  'Sem cercas de código, sem aspas em volta, sem trailers, sem Co-Authored-By e sem citar IA ou ferramentas.',
].join('\n')

/** What is staged: the summary and the diff. */
export const readStaged = async (git: Git): Promise<{ stat: string; diff: string }> => {
  const [stat, diff] = await Promise.all([
    git(['diff', '--cached', '--stat']),
    git(['diff', '--cached', '--no-color']),
  ])

  return { stat: stat.stdout, diff: diff.stdout }
}

/** The prompt for the model, with the diff cut at MAX_PROMPT_DIFF. */
export const buildPrompt = (stat: string, diff: string): string => {
  const body = diff.length > MAX_PROMPT_DIFF ? `${diff.slice(0, MAX_PROMPT_DIFF)}\n[diff cortado]` : diff

  return `Resumo:\n${stat}\nDiff staged:\n${body}`
}

/** The model's answer as a commit message: no code fences, no Co-Authored-By. */
export const cleanMessage = (text: string): string =>
  text
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/\n?```\s*$/, '')
    .split('\n')
    .filter(line => !/^\s*co-authored-by:/i.test(line))
    .join('\n')
    .trim()

export function generateMessage($: Engine, root: string): Promise<string | undefined> {
  return (async () => {
    const { stat, diff } = await readStaged(gitIn($, root))
    const answer = await $.model.complete({
      model: 'haiku',
      system: SYSTEM,
      prompt: buildPrompt(stat, diff),
      maxTokens: 400,
      timeoutMs: 45000,
    })

    if (!answer.isAnswered) {
      $.ui.toast(`${ICON.warn} não consegui gerar a mensagem (${answer.reason})`)

      return undefined
    }

    return cleanMessage(answer.text)
  })()
}

// ── Operations ──────────────────────────────────────────────────────────────
// Each one runs what the pane asks and gives back what git said: telling the
// person (toasts), the two presses and reading again stay with the pane.

export const stage = (git: Git, path: string): Promise<Ran> => git(['add', '--', path])
export const unstage = (git: Git, path: string): Promise<Ran> => git(['restore', '--staged', '--', path])
export const stageAll = (git: Git): Promise<Ran> => git(['add', '-A'])
export const unstageAll = (git: Git): Promise<Ran> => git(['restore', '--staged', '--', '.'])
export const commit = (git: Git, message: string): Promise<Ran> => git(['commit', '-m', message], 60000)

/** A branch without an upstream gets one on origin. */
export const push = (git: Git, on: { hasUpstream: boolean; branch: string }): Promise<Ran> =>
  git(on.hasUpstream ? ['push'] : ['push', '-u', 'origin', on.branch], 120000)

export const fetchAll = (git: Git): Promise<Ran> => git(['fetch', '--all', '--prune'], 120000)
/** Merge, not rebase, and git's own message. */
export const pull = (git: Git): Promise<Ran> => git(['pull', '--no-rebase', '--no-edit'], 120000)
export const merge = (git: Git, branch: string): Promise<Ran> => git(['merge', '--no-edit', branch], 120000)

/** Continues the operation with git's own message: an editor would hang the pane. */
export const proceed = (git: Git, operation: Operation): Promise<Ran> =>
  git(operation === 'merge' ? ['commit', '--no-edit'] : ['-c', 'core.editor=true', operation, '--continue'], 120000)

export const abort = (git: Git, operation: Operation): Promise<Ran> => git([operation, '--abort'], 60000)

/**
 * Keeps one side of a conflicted file whole. A side that deleted the file
 * keeps the deletion (rm); otherwise checkout that side, then add. Gives back
 * the step that failed, or the last one.
 */
export const keepSide = async (
  git: Git,
  change: Change,
  side: 'ours' | 'theirs',
): Promise<{ step: 'rm' | 'checkout' | 'add'; ran: Ran }> => {
  const isDeleted = side === 'ours' ? change.x === 'D' : change.y === 'D'

  if (isDeleted) {
    return { step: 'rm', ran: await git(['rm', '--quiet', '--', change.path]) }
  }
  const checkedOut = await git(['checkout', `--${side}`, '--', change.path])

  if (checkedOut.exitCode !== 0) {
    return { step: 'checkout', ran: checkedOut }
  }

  return { step: 'add', ran: await git(['add', '--', change.path]) }
}

export const markResolved = (git: Git, path: string): Promise<Ran> => git(['add', '-A', '--', path])

export type Added = { kind: 'invalid' } | { kind: 'failed'; ran: Ran } | { kind: 'done'; target: string }

/** A worktree beside the main one (`<main>-<branch>`), on the branch if it exists, else on a new one. */
export const addWorktree = async (git: Git, on: { main: string; branch: string }): Promise<Added> => {
  const { main, branch } = on
  const valid = await git(['check-ref-format', '--branch', branch])

  if (valid.exitCode !== 0) {
    return { kind: 'invalid' }
  }
  const target = `${main}-${branch.replaceAll('/', '-')}`
  const exists = await git(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
  const added = await git(
    exists.exitCode === 0 ? ['worktree', 'add', target, branch] : ['worktree', 'add', '-b', branch, target],
    120000,
  )

  return added.exitCode === 0 ? { kind: 'done', target } : { kind: 'failed', ran: added }
}

/** No --force: git refuses a worktree that holds work. */
export const removeWorktree = (git: Git, path: string): Promise<Ran> => git(['worktree', 'remove', path], 60000)
