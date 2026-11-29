import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'neon-sidebar',
  component: 'Pane',
  requestId: 'neon-sidebar',
  props: {
    title: 'Neon',
    isFocused: false,
    bodyColumns: 44,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const STATUS = ['## main...origin/main [ahead 2]', ' M src/app.ts', 'A  novo.md', '?? solto.txt', ''].join('\0')

test('the pane browses, stages, and opens Helix in a zoomed herdr pane', async ($, on) => {
  const ran: string[][] = []

  // Nothing sits beneath the plugin: each hook here stands for the engine.
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('theme.set', () => ({ value: { isDrawn: false, reason: 'no-surface' } as never }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('env.get', () => ({ value: 'w1:p1' }))
  on('fs.list', () => ({
    value: [
      { name: '.git', kind: 'dir', size: 0 },
      { name: 'src', kind: 'dir', size: 0 },
      { name: 'novo.md', kind: 'file', size: 3 },
    ] as never,
  }))
  on('process.run', (_, e) => {
    const argv = [...(e as { argv: readonly string[] }).argv]
    ran.push(argv)
    const line = argv.join(' ')
    const stdout = line.includes('rev-parse')
      ? '/repo\n'
      : line.includes('status')
        ? STATUS
        : line.includes('worktree list')
          ? 'worktree /repo\nHEAD abc\nbranch refs/heads/main\n'
          : line.includes('pane split')
            ? '{"result":{"pane":{"pane_id":"w1:p9"}}}'
            : ''
    const exitCode = line.includes('pane get') ? 1 : 0

    return { value: { exitCode, stdout, stderr: '' } as never }
  })

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    // Files: .git is hidden, and a press on a file opens Helix.
    expect(await ui.find({ key: 'dir:.git' })).toBeUndefined()
    expect(await ui.find({ key: 'dir:src' })).toBeDefined()
    ran.length = 0
    await ui.press({ key: 'file:novo.md' })
    expect(ran.slice(0, 3).map(argv => argv.slice(0, 3).join(' '))).toEqual([
      'herdr pane split',
      'herdr pane zoom',
      'herdr pane run',
    ])
    expect(ran[2]?.[4]).toBe("hx '/repo/novo.md'; exit")

    // Git: the staged file and the two pending ones, and a press stages one.
    await ui.press({ key: 'tab-git' })
    expect(await ui.find({ key: 'staged:novo.md' })).toBeDefined()
    expect(await ui.find({ key: 'tree:solto.txt' })).toBeDefined()
    ran.length = 0
    await ui.press({ key: 'tree:src/app.ts' })
    expect(ran).toContainEqual(['git', 'add', '--', 'src/app.ts'])

    await ui.press({ key: 'tab-files' })
    await ui.unmount()
  }
})
