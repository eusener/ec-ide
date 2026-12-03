// project/collect.ts: lê o projeto em que a sessão está (identidade, git,
// linguagens, stack) para a aba Projeto e o /ec-projeto. Veio do project-glance
// 0.4.0 sem mudar a lógica; a fila é a do refresh do ide. Quem chama guarda o
// resultado: o atom `overview` fica no módulo de hooks, onde o validador o lê.
import type { EngineInterface } from 'claude-code'

import type { Overview, OverviewLang } from '../../types'

/** De quanto em quanto tempo a coleta roda sozinha. */
export const OVERVIEW_MS = 20_000

const LANGS: Record<string, [string, string]> = {
  py: ['Python', '#3572A5'], js: ['JavaScript', '#f1e05a'], mjs: ['JavaScript', '#f1e05a'],
  cjs: ['JavaScript', '#f1e05a'], jsx: ['JavaScript', '#f1e05a'], ts: ['TypeScript', '#3178c6'],
  tsx: ['TypeScript', '#3178c6'], mts: ['TypeScript', '#3178c6'], php: ['PHP', '#777bb4'],
  lua: ['Lua', '#51a0cf'], sh: ['Shell', '#89e051'], bash: ['Shell', '#89e051'],
  zsh: ['Shell', '#89e051'], fish: ['Shell', '#89e051'], rb: ['Ruby', '#cc342d'],
  rs: ['Rust', '#dea584'], go: ['Go', '#00ADD8'], java: ['Java', '#b07219'],
  kt: ['Kotlin', '#A97BFF'], c: ['C', '#a8b9cc'], h: ['C', '#a8b9cc'], cpp: ['C++', '#f34b7d'],
  cc: ['C++', '#f34b7d'], hpp: ['C++', '#f34b7d'], cs: ['C#', '#178600'],
  swift: ['Swift', '#F05138'], dart: ['Dart', '#00B4AB'], ex: ['Elixir', '#6e4a7e'],
  exs: ['Elixir', '#6e4a7e'], vue: ['Vue', '#41b883'], svelte: ['Svelte', '#ff3e00'],
  astro: ['Astro', '#ff5a03'], html: ['HTML', '#e34c26'], htm: ['HTML', '#e34c26'],
  css: ['CSS', '#8a5cf6'], scss: ['SCSS', '#c6538c'], yml: ['YAML', '#cb171e'],
  yaml: ['YAML', '#cb171e'], j2: ['Jinja', '#d4a94a'], jinja: ['Jinja', '#d4a94a'],
  qml: ['QML', '#44a51c'], nix: ['Nix', '#7e7eff'], sql: ['SQL', '#e38c00'],
  zig: ['Zig', '#ec915c'], hs: ['Haskell', '#5e5086'], scala: ['Scala', '#c22d40'],
}
const SKIPPED_DIRS = /(^|\/)(vendor|node_modules|dist|build|\.venv|third_party|public\/build)\//
const OTHER_COLOR = '#6b7280'

type Run = (argv: string[]) => Promise<string | null>

function runner($: EngineInterface, cwd: string): Run {
  return async argv => {
    try {
      const { exitCode, stdout } = await $.process.run(argv, { cwd, timeoutMs: 10_000 })
      return exitCode === 0 ? stdout : null
    } catch {
      return null
    }
  }
}

const age = (unixSeconds: number, nowMs: number): string => {
  const s = Math.max(0, Math.round(nowMs / 1000 - unixSeconds))
  if (s < 60) return 'agora'
  if (s < 3600) return `${Math.floor(s / 60)}min`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`
  if (s < 86_400 * 14) return `${Math.floor(s / 86_400)}d`
  if (s < 86_400 * 60) return `${Math.floor(s / (86_400 * 7))}sem`
  if (s < 86_400 * 365) return `${Math.floor(s / (86_400 * 30))}m`
  return `${Math.floor(s / (86_400 * 365))}a`
}

const shortRemote = (url: string): string => {
  const m = url.trim().match(/[:/]([^/:]+\/[^/]+?)(\.git)?$/)
  return m?.[1] ?? url.trim()
}

const languages = (listing: string): OverviewLang[] => {
  const bytes = new Map<string, number>()
  let total = 0
  for (const line of listing.split('\n')) {
    const space = line.indexOf(' ')
    if (space < 0) continue
    const size = Number(line.slice(0, space))
    const path = line.slice(space + 1)
    if (!Number.isFinite(size) || SKIPPED_DIRS.test(path) || path.endsWith('.min.js')) continue
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    const lang = LANGS[ext]
    if (!lang) continue
    bytes.set(lang[0], (bytes.get(lang[0]) ?? 0) + size)
    total += size
  }
  if (total === 0) return []
  const colorOf = new Map(Object.values(LANGS).map(([name, color]) => [name, color]))
  const ranked = [...bytes].sort((a, b) => b[1] - a[1])
  const top = ranked.slice(0, 4).map(([name, size]) => ({
    name,
    share: size / total,
    color: colorOf.get(name) ?? OTHER_COLOR,
  }))
  const rest = ranked.slice(4).reduce((sum, [, size]) => sum + size, 0)
  return rest > 0 ? [...top, { name: 'outros', share: rest / total, color: OTHER_COLOR }] : top
}

async function readText($: EngineInterface, path: string): Promise<string | null> {
  try {
    return await $.fs.read(path)
  } catch {
    return null
  }
}

async function stackOf($: EngineInterface, root: string) {
  let names: Set<string>
  try {
    names = new Set((await $.fs.list(root)).map(entry => entry.name))
  } catch {
    return { stack: [] as string[], version: undefined as string | undefined }
  }
  const stack: string[] = []
  let version: string | undefined
  const has = (name: string) => names.has(name)

  if (has('package.json')) {
    const text = (await readText($, `${root}/package.json`)) ?? '{}'
    let pkg: { version?: string; dependencies?: object; devDependencies?: object } = {}
    try { pkg = JSON.parse(text) } catch { /* not JSON */ }
    version ??= pkg.version
    const deps = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, unknown>
    const frameworks: [string, string][] = [
      ['next', 'Next.js'], ['nuxt', 'Nuxt'], ['astro', 'Astro'], ['@sveltejs/kit', 'SvelteKit'],
      ['react', 'React'], ['vue', 'Vue'], ['svelte', 'Svelte'], ['express', 'Express'],
      ['vite', 'Vite'], ['tailwindcss', 'Tailwind'],
    ]
    const found = frameworks.filter(([dep]) => dep in deps).map(([, label]) => label)
    stack.push(...found.slice(0, 3))
    const manager = has('bun.lock') || has('bun.lockb') ? 'bun' : has('pnpm-lock.yaml') ? 'pnpm'
      : has('yarn.lock') ? 'yarn' : 'npm'
    stack.push(manager)
  }
  if (has('composer.json')) {
    const text = (await readText($, `${root}/composer.json`)) ?? ''
    stack.push(has('artisan') || text.includes('laravel/framework') ? 'Laravel' : 'Composer')
    version ??= text.match(/"version"\s*:\s*"([^"]+)"/)?.[1]
  }
  if (has('pyproject.toml')) {
    const text = (await readText($, `${root}/pyproject.toml`)) ?? ''
    version ??= text.match(/^version\s*=\s*"([^"]+)"/m)?.[1]
    stack.push(has('uv.lock') ? 'uv' : has('poetry.lock') ? 'Poetry' : 'pyproject')
  } else if (has('requirements.txt')) {
    stack.push('pip')
  }
  if (has('Cargo.toml')) {
    const text = (await readText($, `${root}/Cargo.toml`)) ?? ''
    version ??= text.match(/^version\s*=\s*"([^"]+)"/m)?.[1]
    stack.push('Cargo')
  }
  if (has('go.mod')) stack.push('Go mod')
  if (has('Gemfile')) stack.push('Bundler')
  if (has('ansible.cfg') || has('site.yml') || has('playbook.yml')) stack.push('Ansible')
  if (has('Dockerfile') || has('compose.yml') || has('compose.yaml') || has('docker-compose.yml')) {
    stack.push('Docker')
  }
  if (has('flake.nix')) stack.push('Nix')
  if (has('justfile') || has('Justfile')) stack.push('just')
  else if (has('Makefile')) stack.push('make')
  if (!version && has('VERSION')) version = (await readText($, `${root}/VERSION`))?.trim()
  return { stack: [...new Set(stack)], version }
}

async function collect($: EngineInterface): Promise<Overview> {
  const cwd = await $.session.cwd()
  const run = runner($, cwd)
  const top = (await run(['git', 'rev-parse', '--show-toplevel']))?.trim()
  const root = top || cwd
  const name = root.split('/').filter(Boolean).pop() ?? root
  const base: Overview = {
    name, root, isRepo: Boolean(top), isDetached: false, hasUpstream: false,
    ahead: 0, behind: 0, staged: 0, modified: 0, untracked: 0, conflicts: 0, stashes: 0,
    langs: [], stack: [],
  }
  const [{ stack, version }, status, log, remote, stash, files] = await Promise.all([
    stackOf($, root),
    top ? run(['git', 'status', '--porcelain=v2', '--branch']) : null,
    top ? run(['git', 'log', '-1', '--format=%h%x09%ct%x09%s']) : null,
    top ? run(['git', 'remote', 'get-url', 'origin']) : null,
    top ? run(['git', 'stash', 'list']) : null,
    top ? run(['git', 'ls-files', '--format=%(objectsize) %(path)']) : null,
  ])
  const g: Overview = { ...base, stack, version }
  if (!top) return g

  for (const line of (status ?? '').split('\n')) {
    if (line.startsWith('# branch.head ')) {
      const head = line.slice(14)
      g.isDetached = head === '(detached)'
      g.branch = g.isDetached ? undefined : head
    } else if (line.startsWith('# branch.upstream ')) {
      g.hasUpstream = true
    } else if (line.startsWith('# branch.ab ')) {
      const m = line.match(/\+(\d+) -(\d+)/)
      if (m) { g.ahead = Number(m[1]); g.behind = Number(m[2]) }
    } else if (line.startsWith('? ')) {
      g.untracked += 1
    } else if (line.startsWith('u ')) {
      g.conflicts += 1
    } else if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const xy = line.slice(2, 4)
      if (xy[0] !== '.') g.staged += 1
      if (xy[1] !== '.') g.modified += 1
    }
  }
  if (log) {
    const [hash, ct, ...subject] = log.trim().split('\t')
    if (hash) g.commit = { hash, subject: subject.join('\t'), age: age(Number(ct), await $.clock.now()) }
  }
  if (remote) g.remote = shortRemote(remote)
  g.stashes = stash ? stash.split('\n').filter(Boolean).length : 0
  g.langs = files ? languages(files) : []
  return g
}

let running: Promise<Overview> | undefined
let isAgain = false

/**
 * Reads the project. A call while a read runs asks for one more round and
 * waits for it, so whoever asked (a /ec-projeto, a new folder) gets fresh data.
 * The caller keeps the result: this module holds no state of the session.
 */
export function readOverview($: EngineInterface): Promise<Overview> {
  if (running !== undefined) {
    isAgain = true

    return running
  }
  running = (async () => {
    let last: Overview
    do {
      isAgain = false
      last = await collect($)
    } while (isAgain)

    return last
  })().finally(() => {
    running = undefined
  })

  return running
}

/** The /ec-projeto text: everything the tab shows, one line each. */
export const summary = (g: Overview): string => {
  const lines = [
    `${g.name}${g.version ? ` v${g.version}` : ''} — ${g.root}`,
    g.isRepo
      ? `git: ${g.branch ?? 'HEAD destacado'}${g.hasUpstream ? ` (↑${g.ahead} ↓${g.behind})` : ' (sem upstream)'}`
        + ` · ${g.staged} staged · ${g.modified} modificados · ${g.untracked} novos`
        + (g.conflicts ? ` · ${g.conflicts} conflitos` : '')
        + (g.stashes ? ` · ${g.stashes} stash` : '')
      : 'git: não é um repositório',
    g.remote ? `remoto: ${g.remote}` : '',
    g.commit ? `último commit: ${g.commit.hash} ${g.commit.subject} (${g.commit.age})` : '',
    g.langs.length
      ? `linguagens: ${g.langs.map(l => `${l.name} ${Math.round(l.share * 100)}%`).join(', ')}`
      : '',
    g.stack.length ? `stack: ${g.stack.join(', ')}` : '',
  ]

  return lines.filter(Boolean).join('\n')
}
