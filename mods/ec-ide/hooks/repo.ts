// repo.ts: what the pane shows of the repository (the `repo` atom) and what
// the person chose in it (the `view` atom), read again on demand.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Entry, Repo, View } from '../types'
import { MAX_BRANCHES, git, gitIn, parseStatus, parseWorktrees, readDiff, readOperation } from './git.js'
import type { Ran } from './git.js'
import { ICON } from './icons.js'
import { firstLine, join } from './paths.js'

type Engine = EngineInterface

export const PLUGIN = 'ec-ide'
export const REFRESH_MS = 6000
export const MAX_ENTRIES = 300
export const EMPTY_VIEW: View = {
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

export const EMPTY_REPO: Repo = {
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
const view = atom({ plugin: 'ec-ide', key: 'view' } as const, EMPTY_VIEW, {
  shape: 'view-3',
})
const repo = atom({ plugin: 'ec-ide', key: 'repo' } as const, EMPTY_REPO, {
  shape: 'repo-3',
})

// A refresh that runs, and whether one more round was asked for meanwhile.
let refreshing: Promise<void> | undefined
let isRefreshAgain = false

async function listEntries($: Engine, folder: string): Promise<Entry[]> {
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

/**
 * Reads the disk and git again, and writes only what changed. A call while
 * one runs asks for one more round and waits for it, so whoever asked sees
 * fresh data when it settles.
 */
export function refresh($: Engine): Promise<void> {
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

async function refreshOnce($: Engine): Promise<void> {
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
        readOperation(gitIn($, root), path => $.fs.exists(path), root),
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
        gitIn($, root),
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
  }
}

export function patch($: Engine, change: Partial<View>): Promise<View> {
  return update($, view, current => ({ ...current, ...change }))
}

/** Runs one action under a busy line, tells a failure, then reads again. */
export async function busy($: Engine, line: string, action: () => Promise<void>): Promise<void> {
  await patch($, { busy: line })

  try {
    await action()
  } catch (error) {
    $.ui.toast(`${ICON.warn} ${String(error)}`)
  }
  await patch($, { busy: '' })
  await refresh($)
}

export function fail($: Engine, what: string, ran: Ran): boolean {
  if (ran.exitCode === 0) {
    return false
  }
  $.ui.toast(`${ICON.warn} ${what}: ${firstLine(ran.stderr || ran.stdout) || `saiu com ${ran.exitCode}`}`)

  return true
}

// The atoms are read and written only in this file (the loader lists what a
// module reads and writes from the atoms of its own file): others go through
// these.

/** The view, read (a drawing that calls it draws again when it changes). */
export function readView($: Engine): Promise<View> {
  return read($, view)
}

/** The repository as last read (a drawing that calls it draws again when it changes). */
export function readRepo($: Engine): Promise<Repo> {
  return read($, repo)
}
