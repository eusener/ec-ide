// mode.ts: NORMAL (the prompt has the keys), CODE (the pane has them) and
// INSERT (a field of the pane has them), and opening and closing the pane.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { ModeName, Tab } from '../types'
import { PLUGIN, patch, readView } from './repo.js'
import { modeDir, modeText } from './ui-kit.js'

type Engine = EngineInterface

export { PLUGIN }
export const PANE = 'ec-ide'
export const TITLE = 'ec-ide'

// NORMAL (the prompt has the keys), CODE (the pane has them), INSERT (a field has them).
const modeAtom = atom({ plugin: 'ec-ide', key: 'mode' } as const, 'normal' as ModeName, { shape: 'mode-1' })
// True after [-], `-` or the command closed the pane: a row above the prompt offers the way back.
const closedAtom = atom({ plugin: 'ec-ide', key: 'closed' } as const, false, { shape: 'closed-1' })

// ── Mode (NORMAL / CODE / INSERT) ───────────────────────────────────────────
// The fields whose ring means INSERT: keys go to the field, not the map.
export const FIELDS = new Set(['message', 'tree-new', 'filter'])
// The field this pane last put the ring on; '' when the ring is on a button.
// A plugin's own `$.ui.focus` raises no `ui.focus` hook to hear, so it is kept here.
let insertField = ''
// Whether the last look had the keyboard: leaving CODE is the change from true.
let wasFocused = false
let modeNow: ModeName = 'normal'
let modePath: string | undefined
// How often the pane's focus is looked at: esc raises no event to hear.
export const MODE_POLL_MS = 1000

/** Publishes the mode in the runtime folder, where other mods read it (ui-kit). */
export async function writeMode($: Engine): Promise<void> {
  try {
    modePath ??= `${modeDir(await $.env.get('XDG_RUNTIME_DIR'), await $.session.id())}/${PLUGIN}.mode`
    await $.fs.write(modePath, modeText(modeNow, await $.clock.now()))
  } catch {
    // No session id or no folder: other mods just don't see the mode.
  }
}

export async function setMode($: Engine, mode: ModeName): Promise<void> {
  if (mode === modeNow) {
    return
  }
  modeNow = mode
  await update($, modeAtom, () => mode)
  await writeMode($)
}

/**
 * Reads whether the pane holds the keyboard ($.ui.panes) and records the
 * mode: drawing may not write. Leaving CODE drops a pending second press,
 * the help and an open filter field.
 */
export async function syncMode($: Engine): Promise<void> {
  const panes = await $.ui.panes().catch(() => [])
  const isFocused = panes.some(pane => pane.id === PANE && pane.isFocused)
  const chosen = await readView($)

  if (!isFocused) {
    insertField = ''
  }
  if (wasFocused && !isFocused && (chosen.armed !== '' || chosen.help || chosen.isFiltering)) {
    await patch($, { armed: '', help: false, isFiltering: false })
  }
  wasFocused = isFocused
  await setMode($, !isFocused ? 'normal' : insertField !== '' ? 'insert' : 'code')
}

/** From the prompt or a key, the field's ring needs the pane's keys first. */
export async function focusField($: Engine, key: string): Promise<boolean> {
  insertField = FIELDS.has(key) ? key : ''
  await openPane($, true)
  const isMoved = await focusOn($, key)
  await syncMode($)

  return isMoved
}

/** A new session (or a reload) starts in NORMAL, and says so in the mode file. */
export async function startMode($: Engine): Promise<void> {
  insertField = ''
  modeNow = 'normal'
  await update($, modeAtom, () => 'normal' as ModeName)
  await writeMode($)
}

/** The session ends: the API has no remove, and NORMAL in the file reads as no chip. */
export async function endMode($: Engine): Promise<void> {
  modeNow = 'normal'
  await writeMode($)
}

/** Out of NORMAL, the file is renewed so a pane that died stops counting after a minute. */
export async function beatMode($: Engine): Promise<void> {
  if (modeNow !== 'normal') {
    await writeMode($)
  }
}

/** The field the ring went to, or '' when it is not one of FIELDS (a button). */
export const setInsertField = (element: string | undefined): void => {
  insertField = element !== undefined && FIELDS.has(element) ? element : ''
}

/** The field that holds the keyboard, or '' (CODE or NORMAL). */
export const currentInsertField = (): string => insertField

// The atoms are read and written only in this file (see repo.ts): others read them here.

/** The mode as last recorded (a drawing that calls it draws again when it changes). */
export function readMode($: Engine): Promise<ModeName> {
  return read($, modeAtom)
}

/** Whether the pane was collapsed into the row above the prompt. */
export function readClosed($: Engine): Promise<boolean> {
  return read($, closedAtom)
}

// ── The pane ─────────────────────────────────────────────────────────────────

export async function openPane($: Engine, isFocusAsked = false): Promise<void> {
  await $.ui.open({
    id: PANE,
    title: TITLE,
    columns: 46,
    backgroundColor: 'transparent',
    ...(isFocusAsked ? { focus: true as const } : {}),
  })
  await update($, closedAtom, () => false)
}

/** A tab chord from a hidden dock tab: brings the pane forward on that tab, in CODE (only a focused open shows a hidden tab). */
export async function showTab($: Engine, tab: Tab): Promise<void> {
  await patch($, { tab })
  await openPane($, true)
  await syncMode($)
}

/**
 * Collapses the pane: closes the dock (the conversation takes the whole width)
 * and leaves the way back in one row above the prompt. Tab, cursor and filter stay in
 * the view, so the pane comes back as it was.
 */
export async function closePane($: Engine): Promise<void> {
  await $.ui.close({ id: PANE }).catch(() => undefined)
  await update($, closedAtom, () => true)
  await syncMode($)
}

/** Asks for the ring on one element; a refusal or a surface without one is a no. */
export async function focusOn($: Engine, key: string): Promise<boolean> {
  try {
    return (await $.ui.focus({ requestId: PANE, key })).deny === undefined
  } catch {
    return false
  }
}
