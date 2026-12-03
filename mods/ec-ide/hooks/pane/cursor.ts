// pane/cursor.ts: the cursor (❯) over the rows a tab registered: j/k walk
// them, g jumps between the ends, l presses the row, h goes back a level.
import type { EngineInterface } from 'claude-code'

import { PANE } from '../mode.js'
import { basename, dirname, join } from '../paths.js'
import { patch, refresh } from '../repo.js'
import type { PaneCtx, Press } from './context.js'

type Engine = EngineInterface

/** The cursor's row; a cursor on a row that went away (a filter, a refresh) lands on the first. */
export const cursorOf = (ctx: PaneCtx): string =>
  ctx.chosen.cursor === '' || ctx.acts.some(([key]) => key === ctx.chosen.cursor)
    ? ctx.chosen.cursor
    : (ctx.acts[0]?.[0] ?? '')

/** Puts the cursor on a row and scrolls to it. */
export async function moveTo($: Engine, cursor: string): Promise<void> {
  await patch($, { cursor, armed: '' })
  // Best effort: a surface that cannot scroll leaves the row where it is.
  await $.ui.scroll({ to: { key: cursor }, in: PANE }).catch(() => undefined)
}

/** One row down or up, round the ends. */
export async function move($: Engine, ctx: PaneCtx, by: 1 | -1): Promise<void> {
  const { acts } = ctx

  if (acts.length === 0) {
    return
  }
  const at = acts.findIndex(([key]) => key === cursorOf(ctx))
  const to = at === -1 ? (by === 1 ? 0 : acts.length - 1) : (at + by + acts.length) % acts.length
  await moveTo($, acts[to]?.[0] ?? '')
}

/** To the first row; on the first, to the last. */
export async function topOrEnd($: Engine, ctx: PaneCtx): Promise<void> {
  const at = ctx.acts.findIndex(([key]) => key === cursorOf(ctx))
  await moveTo($, ctx.acts[at === 0 ? ctx.acts.length - 1 : 0]?.[0] ?? '')
}

/** Presses the cursor's row; with none, moves to the first. */
export async function open($: Engine, ctx: PaneCtx): Promise<void> {
  const hit = ctx.acts.find(([key]) => key === cursorOf(ctx))

  if (hit === undefined) {
    await move($, ctx, 1)

    return
  }
  await hit[1]()
}

/** Whether h has a level to go back to: a folder above, or out of a diff. */
export const hasBack = (ctx: PaneCtx): boolean =>
  (ctx.chosen.tab === 'files' && ctx.chosen.dir !== '') || (ctx.chosen.tab === 'diff' && ctx.chosen.diffPath !== '')

/** Up a folder, or out of a diff, with the cursor on what was left. */
export async function back($: Engine, ctx: PaneCtx): Promise<void> {
  const { chosen } = ctx

  if (chosen.tab === 'files' && chosen.dir !== '') {
    await patch($, { dir: dirname(chosen.dir), cursor: `dir:${basename(chosen.dir)}`, filter: '', isFiltering: false })
  } else if (chosen.tab === 'diff' && chosen.diffPath !== '') {
    await patch($, { diffPath: '', cursor: `diff:${chosen.diffPath}` })
  } else {
    return
  }
  await refresh($)
}

/** The file under the stored cursor (Files, Diffs), asked while the rows still register. */
export const cursorFile = (ctx: PaneCtx): string | undefined => {
  const { chosen } = ctx
  const key = chosen.cursor

  if (chosen.tab === 'files' && key.startsWith('file:')) {
    return join(chosen.dir, key.slice('file:'.length)).replace(/^\//, '')
  }
  if (chosen.tab === 'diff' && key.startsWith('diff:')) {
    return key.slice('diff:'.length)
  }

  return undefined
}

export type KeyDef = { id: string; hotkey: string; label: string; press: Press }

/** The keys every tab shares, each only while it acts. */
export function commonKeys($: Engine, ctx: PaneCtx): KeyDef[] {
  const count = ctx.acts.length
  const all: (KeyDef & { when: boolean })[] = [
    { id: 'down', hotkey: 'j', label: 'desce', when: count > 0, press: () => move($, ctx, 1) },
    { id: 'up', hotkey: 'k', label: 'sobe', when: count > 0, press: () => move($, ctx, -1) },
    { id: 'open', hotkey: 'l', label: 'abre', when: count > 0, press: () => open($, ctx) },
    { id: 'back', hotkey: 'h', label: 'volta', when: hasBack(ctx), press: () => back($, ctx) },
    { id: 'ends', hotkey: 'g', label: 'topo/fim', when: count > 1, press: () => topOrEnd($, ctx) },
  ]

  return all.filter(one => one.when).map(({ when: _when, ...one }) => one)
}
