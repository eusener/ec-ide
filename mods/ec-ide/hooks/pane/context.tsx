// pane/context.tsx: what one drawing of the pane hands its parts. A tab
// registers its rows (what j/k/g walk and l presses) and its keys through the
// context while it draws; the legend and the help read them after.
//
// The context carries no `$`: a part gets `$` as its first argument, because
// the hooks loader follows `$` across an import only into a function
// declaration (design of split-ide-register, decision 0).
import type { ElementTable, EngineInterface, RenderChildren } from 'claude-code'

import type { Change, ModeName, Overview, Repo, Tab, View } from '../../types'
import { ICON } from '../icons.js'
import { focusOn, openPane, setInsertField, syncMode } from '../mode.js'
import { patch, refresh } from '../repo.js'
import { TONE } from '../ui-kit.js'

type Engine = EngineInterface

export type Elements = Pick<ElementTable, 'Box' | 'Text' | 'Button' | 'Input' | 'Code'>
export type Press = () => unknown
export type TabKey = { id: string; hotkey: string; label: string; press: Press }

export type PaneCtx = {
  ui: Elements
  chosen: View
  state: Repo
  info: Overview | null
  width: number
  mode: ModeName
  isFocused: boolean
  showHelp: boolean
  byPath: Map<string, Change>
  /** The rows of the tab in the order drawn, each with what a press does. */
  acts: (readonly [string, Press])[]
  /** Registers a row and hands its press back, for the Button's onPress. */
  act: <F extends Press>(key: string, press: F) => F
  /** The keys of the tab on show, valid now: each tab registers its own. */
  tabKeys: TabKey[]
  tabKey: (id: string, hotkey: string, label: string, press: Press) => void
  /** The key to arm on a Button: only in CODE. */
  hk: (key: string | undefined) => string | undefined
  /** The cursor mark, on the row the stored cursor names. */
  sel: (key: string) => RenderChildren
  empty: (words: string, key?: string, label?: string) => RenderChildren
  /** What failed (git missing, or not a repository) and what to do. */
  noRepo: RenderChildren
  enter: () => Promise<void>
  /** Back on a button of the pane: the keys are the map's again (CODE). */
  backToCode: (key: string) => Promise<void>
  setTab: (tab: Tab) => Promise<void>
  /** The refresh button: the repository and the project overview. */
  refreshAll: () => Promise<unknown>
}

export type CtxInput = {
  ui: Elements
  chosen: View
  state: Repo
  info: Overview | null
  width: number
  mode: ModeName
  isFocused: boolean
  refreshAll: () => Promise<unknown>
}

export const statusColor = (change: Change): string =>
  change.x === '?'
    ? TONE.ok
    : change.x === 'D' || change.y === 'D'
      ? TONE.bad
      : change.x === 'A'
        ? TONE.ok
        : TONE.warn

export const statusMark = (change: Change): string => (change.x === '?' ? 'N' : change.y !== ' ' ? change.y : change.x)

export function makeCtx($: Engine, input: CtxInput): PaneCtx {
  const { ui, chosen, state, mode, isFocused } = input
  const { Box, Text } = ui
  const acts: (readonly [string, Press])[] = []
  const tabKeys: TabKey[] = []

  const enter = async () => {
    await openPane($, true)
    await syncMode($)
  }
  const backToCode = async (key: string) => {
    setInsertField('')
    await focusOn($, key)
    await syncMode($)
  }
  // The chord of a hidden tab switches and keeps the mode; of the tab on
  // show, it enters CODE (tabs.ts).
  const setTab = async (tab: Tab) => {
    if (chosen.tab === tab && !isFocused) {
      await enter()
    }
    await patch(
      $,
      chosen.tab === tab ? { armed: '' } : { tab, armed: '', cursor: '', filter: '', isFiltering: false, help: false },
    )
    await refresh($)
  }

  const empty = (words: string, key?: string, label?: string) => (
    <Box flexDirection="column">
      <Text color={TONE.dim} italic>
        {words}
      </Text>
      {key !== undefined && (
        <Text>
          <Text color={TONE.brand}>{key}</Text>
          <Text color={TONE.dim}> {label}</Text>
        </Text>
      )}
    </Box>
  )

  // What failed, the likely cause, and what to do about it.
  const noRepo =
    state.gitError === 'missing' ? (
      <Box key="no-repo" flexDirection="column">
        <Text color={TONE.bad} bold>
          {ICON.warn} `git` não encontrado
        </Text>
        <Text color={TONE.dim} wrap="wrap">
          instale o git ou confira o PATH, e tecle r para tentar de novo
        </Text>
      </Box>
    ) : (
      <Box key="no-repo" flexDirection="column">
        <Text color={TONE.fg}>esta pasta não é um repositório git</Text>
        <Text color={TONE.dim} wrap="wrap">
          rode `git init` para começar
        </Text>
      </Box>
    )

  return {
    ...input,
    // In a field, letters belong to it: no key of the map is armed. An armed
    // Button gets the engine's `<key>: ` drawn before it, so its own text
    // leaves the key out.
    hk: key => (mode === 'code' ? key : undefined),
    showHelp: chosen.help && isFocused,
    byPath: new Map(state.changes.map(change => [change.path, change])),
    acts,
    act: (key, press) => {
      acts.push([key, press])

      return press
    },
    tabKeys,
    tabKey: (id, hotkey, label, press) => {
      tabKeys.push({ id, hotkey, label, press })
    },
    // Drawn while the rows still register: the stored cursor, as it is.
    sel: key =>
      chosen.cursor === key ? (
        <Text color={TONE.brand} bold>
          {'❯ '}
        </Text>
      ) : (
        ''
      ),
    empty,
    noRepo,
    enter,
    backToCode,
    setTab,
  }
}
