import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'ide',
  component: 'Pane',
  requestId: 'ide',
  props: {
    title: 'claude-ide',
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
  const opened: unknown[] = []

  // Nothing sits beneath the plugin: each hook here stands for the engine.
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', (_, e) => {
    opened.push(e)

    return { value: { isPlaced: true } }
  })
  on('theme.set', () => ({ value: { isDrawn: false, reason: 'no-surface' } as never }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('env.get', () => ({ value: 'w1:p1' }))
  on('fs.read', () => ({ value: '{"name":"ide","version":"9.8.7"}' as never }))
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

    // The header names the mod and the version its manifest states, and the
    // legend of the keys is drawn in the column.
    expect((await ui.find({ key: 'brand' }))?.text).toContain('claude-ide v9.8.7')
    expect((await ui.find({ key: 'nav-back' }))?.text).toContain('alt+h volta')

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

    // Keys: alt+↓ and alt+↑ walk the rows around the ends with no focus on
    // the pane, alt+l opens the row under the cursor, alt+h leaves a folder.
    const cursor = async () =>
      (await ui.findAll({ type: 'Button' })).filter(found => found.text.startsWith('❯')).map(found => found.key)
    expect((await ui.find({ key: 'nav-down' }))?.props['action']).toBe('app:diffFileListDown')
    expect((await ui.find({ key: 'nav-down' }))?.props['hotkey']).toBe('j')
    expect((await ui.find({ key: 'nav-focus' }))?.props['action']).toBe('diff:previousSource')
    expect((await ui.find({ key: 'refresh' }))?.props['action']).toBe('help:dismiss')
    expect(await cursor()).toEqual([])
    await ui.press({ key: 'nav-down' })
    expect(await cursor()).toEqual(['dir:src'])
    await ui.press({ key: 'nav-down' })
    await ui.press({ key: 'nav-down' })
    await ui.press({ key: 'nav-up' })
    expect(await cursor()).toEqual(['file:novo.md'])
    ran.length = 0
    await ui.press({ key: 'nav-open' })
    expect(ran[2]?.[4]).toBe("hx '/repo/novo.md'; exit")
    await ui.press({ key: 'nav-up' })
    await ui.press({ key: 'nav-open' })
    expect(await ui.find({ key: 'dir-up' })).toBeDefined()
    await ui.press({ key: 'nav-back' })
    expect(await ui.find({ key: 'dir-up' })).toBeUndefined()
    expect(await cursor()).toEqual(['dir:src'])
    // The chord of the tab already shown asks for the keyboard.
    opened.length = 0
    await ui.press({ key: 'tab-files' })
    expect(opened).toContainEqual(expect.objectContaining({ focus: true }))

    // Git: the staged file and the two pending ones, and a press stages one.
    await ui.press({ key: 'tab-git' })
    expect(await ui.find({ key: 'staged:novo.md' })).toBeDefined()
    expect(await ui.find({ key: 'tree:solto.txt' })).toBeDefined()
    ran.length = 0
    await ui.press({ key: 'tree:src/app.ts' })
    expect(ran).toContainEqual(['git', 'add', '--', 'src/app.ts'])
    expect((await ui.find({ key: 'message-focus' }))?.props['hotkey']).toBe('m')
    await ui.press({ key: 'message-focus' })

    await ui.press({ key: 'tab-files' })
    await ui.unmount()
  }
})
