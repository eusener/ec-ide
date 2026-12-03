import { expect, test } from 'claude-code/testing'

import {
  abort,
  addWorktree,
  buildPrompt,
  cleanMessage,
  commit,
  fetchAll,
  hasConflictMarkers,
  keepSide,
  markResolved,
  merge,
  parseStatus,
  parseWorktrees,
  proceed,
  pull,
  push,
  readDiff,
  readOperation,
  readStaged,
  removeWorktree,
  stage,
  stageAll,
  unstage,
  unstageAll,
} from '../hooks/git.js'
import type { Git, Ran } from '../hooks/git.js'

// What the pane asks of git, without the pane: a fake runner records each
// call and answers from a table. The argv and timeouts are the ones ec-ide
// 0.8.0 used (design of split-ide-register, decision 3).

type Call = { args: string[]; timeoutMs: number | undefined }

const fake = (answer: (line: string) => Partial<Ran> = () => ({})) => {
  const calls: Call[] = []
  const runner: Git = async (args, timeoutMs) => {
    calls.push({ args: [...args], timeoutMs })

    return { exitCode: 0, stdout: '', stderr: '', ...answer(args.join(' ')) }
  }

  return { calls, runner }
}

// ── Parsers ─────────────────────────────────────────────────────────────────

test('parseStatus: branch, upstream, ahead and behind, and each change', () => {
  const parsed = parseStatus(['## main...origin/main [ahead 2, behind 1]', ' M src/app.ts', '?? solto.txt', ''].join('\0'))

  expect(parsed.branch).toBe('main')
  expect(parsed.hasUpstream).toBe(true)
  expect(parsed.ahead).toBe(2)
  expect(parsed.behind).toBe(1)
  expect(parsed.changes).toEqual([
    { path: 'src/app.ts', x: ' ', y: 'M', added: 0, removed: 0 },
    { path: 'solto.txt', x: '?', y: '?', added: 0, removed: 0 },
  ])
})

test('parseStatus: no commits yet, a detached HEAD, and a rename followed by where it came from', () => {
  expect(parseStatus('## No commits yet on main\0').branch).toBe('main')
  expect(parseStatus('## No commits yet on main\0').hasUpstream).toBe(false)
  expect(parseStatus('## HEAD (no branch)\0').branch).toBe('HEAD solto')

  const renamed = parseStatus(['## main', 'R  novo.ts', 'velho.ts', ' M outro.ts', ''].join('\0'))
  expect(renamed.changes.map(change => change.path)).toEqual(['novo.ts', 'outro.ts'])
})

test('parseWorktrees: the first is the main one; bare and detached ones are named so', () => {
  const trees = parseWorktrees(
    [
      'worktree /repo\nHEAD abc\nbranch refs/heads/main',
      'worktree /repo-x\nHEAD def\nbranch refs/heads/feature/x',
      'worktree /repo-y\nHEAD 123\ndetached',
      'worktree /repo.git\nbare',
      '',
    ].join('\n\n'),
    '/repo-x',
  )

  expect(trees).toEqual([
    { path: '/repo', branch: 'main', isCurrent: false, isMain: true },
    { path: '/repo-x', branch: 'feature/x', isCurrent: true, isMain: false },
    { path: '/repo-y', branch: 'HEAD solto', isCurrent: false, isMain: false },
    { path: '/repo.git', branch: 'bare', isCurrent: false, isMain: false },
  ])
})

// ── readOperation and readDiff ──────────────────────────────────────────────

const MARKS = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']

test('readOperation asks git where each mark lives and names the one that is there', async () => {
  const cases: [string, string][] = [
    ['MERGE_HEAD', 'merge'],
    ['rebase-merge', 'rebase'],
    ['rebase-apply', 'rebase'],
    ['CHERRY_PICK_HEAD', 'cherry-pick'],
    ['REVERT_HEAD', 'revert'],
  ]

  for (const [mark, operation] of cases) {
    const { calls, runner } = fake(() => ({ stdout: MARKS.map(one => `.git/${one}`).join('\n') }))
    const seen: string[] = []
    const found = await readOperation(runner, async path => {
      seen.push(path)

      return path.endsWith(`/${mark}`)
    }, '/repo')

    expect(found).toBe(operation)
    expect(calls[0]).toEqual({ args: ['rev-parse', ...MARKS.flatMap(one => ['--git-path', one])], timeoutMs: undefined })
    // A relative path is joined to the root; an absolute one is kept.
    expect(seen[0]).toBe('/repo/.git/MERGE_HEAD')
  }

  const absolute = fake(() => ({ stdout: MARKS.map(one => `/elsewhere/${one}`).join('\n') }))
  const seen: string[] = []
  expect(await readOperation(absolute.runner, async path => (seen.push(path), false), '/repo')).toBe('')
  expect(seen[0]).toBe('/elsewhere/MERGE_HEAD')
})

test('readOperation: git failing or a check that throws reads as none', async () => {
  const failing = fake(() => ({ exitCode: 128 }))
  expect(await readOperation(failing.runner, async () => true, '/repo')).toBe('')

  const ok = fake(() => ({ stdout: MARKS.map(one => `.git/${one}`).join('\n') }))
  expect(await readOperation(ok.runner, async () => Promise.reject(new Error('EACCES')), '/repo')).toBe('')
})

test('readDiff: against HEAD, a new file against nothing, cut at 400 lines', async () => {
  const tracked = fake(() => ({ stdout: 'diff\n' }))
  expect(await readDiff(tracked.runner, { path: 'a.ts', x: ' ', y: 'M', added: 0, removed: 0 }, 'a.ts')).toBe('diff\n')
  expect(tracked.calls[0]?.args).toEqual(['diff', '--no-color', 'HEAD', '--', 'a.ts'])

  const fresh = fake()
  await readDiff(fresh.runner, { path: 'n.ts', x: '?', y: '?', added: 0, removed: 0 }, 'n.ts')
  expect(fresh.calls[0]?.args).toEqual(['diff', '--no-color', '--no-index', '--', '/dev/null', 'n.ts'])

  const long = fake(() => ({ stdout: Array.from({ length: 500 }, (_, index) => `l${index}`).join('\n') }))
  const cut = await readDiff(long.runner, undefined, 'big.ts')
  expect(cut.split('\n').length).toBe(401)
  expect(cut.endsWith('l399\n')).toBe(true)

  const none = fake()
  expect(await readDiff(none.runner, undefined, '')).toBe('')
  expect(none.calls).toEqual([])
})

// ── Conflict markers ────────────────────────────────────────────────────────

test('hasConflictMarkers: a line of seven < or >, alone or followed by a space', () => {
  expect(hasConflictMarkers('a\n<<<<<<< HEAD\nb')).toBe(true)
  expect(hasConflictMarkers('a\n>>>>>>> feature\n')).toBe(true)
  expect(hasConflictMarkers('>>>>>>>')).toBe(true)
  expect(hasConflictMarkers('a\n=======\nb')).toBe(false)
  expect(hasConflictMarkers('x <<<<<<< not at the start')).toBe(false)
  expect(hasConflictMarkers('<<<<<<<<< eight')).toBe(false)
})

// ── Commit message ──────────────────────────────────────────────────────────

test('readStaged asks for the staged summary and diff', async () => {
  const { calls, runner } = fake(line => ({ stdout: line.includes('--stat') ? 'stat' : 'diff' }))

  expect(await readStaged(runner)).toEqual({ stat: 'stat', diff: 'diff' })
  expect(calls.map(call => call.args)).toEqual([
    ['diff', '--cached', '--stat'],
    ['diff', '--cached', '--no-color'],
  ])
  expect(calls.every(call => call.timeoutMs === undefined)).toBe(true)
})

test('buildPrompt cuts the diff at 14000 characters and says so', () => {
  expect(buildPrompt('1 file', 'small')).toBe('Resumo:\n1 file\nDiff staged:\nsmall')

  const prompt = buildPrompt('s', 'x'.repeat(15000))
  expect(prompt).toBe(`Resumo:\ns\nDiff staged:\n${'x'.repeat(14000)}\n[diff cortado]`)
})

test('cleanMessage drops code fences and Co-Authored-By lines', () => {
  expect(cleanMessage('```text\nfeat: algo\n\n- um\nCo-Authored-By: X <x@y>\n```')).toBe('feat: algo\n\n- um')
  expect(cleanMessage('  fix: outro  ')).toBe('fix: outro')
  expect(cleanMessage('feat: x\n  co-authored-by: y')).toBe('feat: x')
})

// ── Operations: argv and timeout as in 0.8.0 ────────────────────────────────

const ok = (): ReturnType<typeof fake> => fake()
const change = (path: string, x: string, y: string) => ({ path, x, y, added: 0, removed: 0 })

test('stage, unstage and their all-at-once forms', async () => {
  const g = ok()
  await stage(g.runner, 'a.ts')
  await unstage(g.runner, 'a.ts')
  await stageAll(g.runner)
  await unstageAll(g.runner)

  expect(g.calls).toEqual([
    { args: ['add', '--', 'a.ts'], timeoutMs: undefined },
    { args: ['restore', '--staged', '--', 'a.ts'], timeoutMs: undefined },
    { args: ['add', '-A'], timeoutMs: undefined },
    { args: ['restore', '--staged', '--', '.'], timeoutMs: undefined },
  ])
})

test('commit, fetch, pull and merge', async () => {
  const g = ok()
  await commit(g.runner, 'feat: x')
  await fetchAll(g.runner)
  await pull(g.runner)
  await merge(g.runner, 'feature/x')

  expect(g.calls).toEqual([
    { args: ['commit', '-m', 'feat: x'], timeoutMs: 60000 },
    { args: ['fetch', '--all', '--prune'], timeoutMs: 120000 },
    { args: ['pull', '--no-rebase', '--no-edit'], timeoutMs: 120000 },
    { args: ['merge', '--no-edit', 'feature/x'], timeoutMs: 120000 },
  ])
})

test('push: plain with an upstream, setting it on origin without one', async () => {
  const g = ok()
  await push(g.runner, { hasUpstream: true, branch: 'main' })
  await push(g.runner, { hasUpstream: false, branch: 'feature/x' })

  expect(g.calls).toEqual([
    { args: ['push'], timeoutMs: 120000 },
    { args: ['push', '-u', 'origin', 'feature/x'], timeoutMs: 120000 },
  ])
})

test('proceed takes git’s own message; abort; markResolved', async () => {
  const g = ok()
  await proceed(g.runner, 'merge')
  await proceed(g.runner, 'rebase')
  await abort(g.runner, 'cherry-pick')
  await markResolved(g.runner, 'a.ts')

  expect(g.calls).toEqual([
    { args: ['commit', '--no-edit'], timeoutMs: 120000 },
    { args: ['-c', 'core.editor=true', 'rebase', '--continue'], timeoutMs: 120000 },
    { args: ['cherry-pick', '--abort'], timeoutMs: 60000 },
    { args: ['add', '-A', '--', 'a.ts'], timeoutMs: undefined },
  ])
})

test('keepSide: a side that deleted the file keeps the deletion; otherwise checkout, then add', async () => {
  const deleted = ok()
  const gone = await keepSide(deleted.runner, change('a.ts', 'D', 'U'), 'ours')
  expect(deleted.calls).toEqual([{ args: ['rm', '--quiet', '--', 'a.ts'], timeoutMs: undefined }])
  expect(gone.step).toBe('rm')
  expect(gone.ran.exitCode).toBe(0)

  const kept = ok()
  const done = await keepSide(kept.runner, change('a.ts', 'U', 'U'), 'theirs')
  expect(kept.calls).toEqual([
    { args: ['checkout', '--theirs', '--', 'a.ts'], timeoutMs: undefined },
    { args: ['add', '--', 'a.ts'], timeoutMs: undefined },
  ])
  expect(done.step).toBe('add')

  const failing = fake(line => (line.startsWith('checkout') ? { exitCode: 1, stderr: 'error: path' } : {}))
  const stopped = await keepSide(failing.runner, change('a.ts', 'U', 'U'), 'ours')
  expect(failing.calls.map(call => call.args[0])).toEqual(['checkout'])
  expect(stopped).toEqual({ step: 'checkout', ran: { exitCode: 1, stdout: '', stderr: 'error: path' } })
})

test('addWorktree: refuses a bad name, reuses a branch, or makes a new one beside the main tree', async () => {
  const bad = fake(line => (line.startsWith('check-ref-format') ? { exitCode: 1 } : {}))
  expect(await addWorktree(bad.runner, { main: '/repo', branch: 'a..b' })).toEqual({ kind: 'invalid' })
  expect(bad.calls).toEqual([{ args: ['check-ref-format', '--branch', 'a..b'], timeoutMs: undefined }])

  const existing = ok()
  expect(await addWorktree(existing.runner, { main: '/repo', branch: 'feature/x' })).toEqual({
    kind: 'done',
    target: '/repo-feature-x',
  })
  expect(existing.calls).toEqual([
    { args: ['check-ref-format', '--branch', 'feature/x'], timeoutMs: undefined },
    { args: ['show-ref', '--verify', '--quiet', 'refs/heads/feature/x'], timeoutMs: undefined },
    { args: ['worktree', 'add', '/repo-feature-x', 'feature/x'], timeoutMs: 120000 },
  ])

  const fresh = fake(line => (line.startsWith('show-ref') ? { exitCode: 1 } : {}))
  await addWorktree(fresh.runner, { main: '/repo', branch: 'nova' })
  expect(fresh.calls[2]).toEqual({ args: ['worktree', 'add', '-b', 'nova', '/repo-nova'], timeoutMs: 120000 })

  const broken = fake(line => (line.startsWith('worktree') ? { exitCode: 128, stderr: 'fatal: exists' } : {}))
  expect(await addWorktree(broken.runner, { main: '/repo', branch: 'nova' })).toEqual({
    kind: 'failed',
    ran: { exitCode: 128, stdout: '', stderr: 'fatal: exists' },
  })
})

test('removeWorktree never forces', async () => {
  const g = ok()
  await removeWorktree(g.runner, '/repo-x')

  expect(g.calls).toEqual([{ args: ['worktree', 'remove', '/repo-x'], timeoutMs: 60000 }])
})
