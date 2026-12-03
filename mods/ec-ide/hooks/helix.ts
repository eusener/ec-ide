// helix.ts: opens a file in Helix, as a modal over the tab when herdr is
// there, in a terminal window of its own when it is not.
import type { EngineInterface } from 'claude-code'

import { fail, refresh } from './repo.js'
import { run } from './git.js'
import { ICON } from './icons.js'
import { join, shellQuote } from './paths.js'

type Engine = EngineInterface

/**
 * Opens the file in Helix as a modal: a herdr pane, zoomed over the whole
 * tab, that closes itself when Helix exits and gives the screen back.
 */
export async function openHelix($: Engine, root: string, path: string): Promise<void> {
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
