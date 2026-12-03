import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

// The collector (hooks/project/collect.ts), reached through /ec-projeto as a
// session does. Came from project-glance's own test.

type $T = Parameters<TestBody>[0]
type OnT = Parameters<TestBody>[1]

const NOW = 1700000000 * 1000 + 5 * 86_400_000

const GIT = (root: string): Record<string, string> => ({
  'rev-parse': `${root}\n`,
  status: [
    '# branch.oid abc',
    '# branch.head main',
    '# branch.upstream origin/main',
    '# branch.ab +2 -1',
    '1 M. N... 100644 100644 100644 a b src/app.ts',
    '1 .M N... 100644 100644 100644 a b src/util.ts',
    '? notes.txt',
  ].join('\n'),
  log: '96206aa\t1700000000\tfeat: add glance\n',
  remote: 'git@github.com:acme/acme.git\n',
  stash: 'stash@{0}: WIP\n',
  'ls-files': '9000 src/app.ts\n1000 src/style.css\n500000 vendor/big.js\n',
})

const ok = (stdout: string, exitCode = 0) => ({
  value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

type World = {
  cwd: string
  files: { name: string }[]
  read: Record<string, string>
  run?: (argv: readonly string[]) => Promise<ReturnType<typeof ok>> | ReturnType<typeof ok>
}

const world = (on: OnT, w: World): World => {
  on('session.cwd', () => ({ value: w.cwd }))
  on('clock.now', () => ({ value: NOW }))
  on('process.run', (_, e) => (w.run ? w.run(e.argv) : ok(GIT(w.cwd)[e.argv[1] ?? ''] ?? '')) as never)
  on('fs.list', () => ({
    value: w.files.map(one => ({ name: one.name, kind: 'file', size: 10, mtimeMs: 0, isLink: false }) as const),
  }))
  on('fs.read', (_, e) => {
    const path = String((e as { path: string }).path)
    const hit = Object.entries(w.read).find(([name]) => path.endsWith(`/${name}`))
    if (hit === undefined) throw new Error('ENOENT')

    return { value: hit[1] }
  })

  return w
}

const projeto = async ($: $T) =>
  (await $.command.run({ command: 'ec-projeto', args: '' } as Parameters<typeof $.command.run>[0])).text ?? ''

test('collects git and stack and prints the summary', async ($, on) => {
  world(on, {
    cwd: '/home/me/acme',
    files: [{ name: 'package.json' }, { name: 'pnpm-lock.yaml' }],
    read: { 'package.json': '{"version":"1.4.2","dependencies":{"react":"18"}}' },
  })

  const text = await projeto($)
  expect(text).toContain('acme v1.4.2')
  expect(text).toContain('main (↑2 ↓1) · 1 staged · 1 modificados · 1 novos · 1 stash')
  expect(text).toContain('remoto: acme/acme')
  expect(text).toContain('último commit: 96206aa feat: add glance (5d)')
  // vendor/big.js is 500 kB and does not count.
  expect(text).toContain('linguagens: TypeScript 90%, CSS 10%')
  expect(text).toContain('stack: React, pnpm')
})

test('outside a repository: says so and keeps the rest', async ($, on) => {
  world(on, {
    cwd: '/home/me/notes',
    files: [{ name: 'Makefile' }],
    read: {},
    run: argv => (argv[1] === 'rev-parse' ? ok('', 128) : ok('')),
  })

  const text = await projeto($)
  expect(text).toContain('notes — /home/me/notes')
  expect(text).toContain('git: não é um repositório')
  expect(text).toContain('stack: make')
})

test('a failing or slow command leaves its section empty, not the summary', async ($, on) => {
  world(on, {
    cwd: '/home/me/acme',
    files: [],
    read: {},
    run: argv => {
      if (argv[1] === 'ls-files') throw new Error('timed out after 10000 ms')

      return ok(GIT('/home/me/acme')[argv[1] ?? ''] ?? '')
    },
  })

  const text = await projeto($)
  expect(text).toContain('acme — /home/me/acme')
  expect(text).toContain('git: main')
  expect(text).not.toContain('linguagens:')
})

test('the stack keeps its order: frameworks and manager, Python, Docker, just over make', async ($, on) => {
  world(on, {
    cwd: '/home/me/app',
    files: [
      { name: 'package.json' },
      { name: 'pyproject.toml' },
      { name: 'uv.lock' },
      { name: 'Dockerfile' },
      { name: 'justfile' },
      { name: 'Makefile' },
    ],
    read: {
      'package.json': '{"dependencies":{"react":"18","next":"14"}}',
      'pyproject.toml': 'version = "2.0.0"\n',
    },
  })

  expect(await projeto($)).toContain('stack: Next.js, React, npm, uv, Docker, just')
})

test('a new folder during a read: the next read runs and the summary is the new folder', async ($, on) => {
  let release: () => void = () => undefined
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  let isFirst = true
  const w = world(on, {
    cwd: '/home/me/old',
    files: [],
    read: {},
    run: async argv => {
      if (argv[1] === 'rev-parse' && isFirst) {
        isFirst = false
        await gate

        return ok('/home/me/old\n')
      }

      return ok(GIT(w.cwd)[argv[1] ?? ''] ?? '')
    },
  })

  const first = projeto($)
  await Promise.resolve()
  w.cwd = '/home/me/new'
  const second = projeto($)
  release()

  expect(await second).toContain('new — /home/me/new')
  expect(await first).toContain('new — /home/me/new')
})
