// tabs.ts: the pane's tabs, in order, with the engine action each chord from
// the prompt borrows. The one source for the row above the prompt, the tab
// row, the help and the NORMAL legend; keybindings.example.json binds the same
// chords to the same actions (tests/tabs.test.tsx keeps them equal).
//
// A mod has no key of its own from the prompt: each tab borrows an engine
// action that only acts in a window of Claude Code's own, and the person binds
// it to a ctrl+x chord in ~/.claude/keybindings.json.
import type { Tab } from '../types'

export type TabDef = { readonly tab: Tab; readonly label: string; readonly action: string; readonly chord: string }

export const TABS: readonly TabDef[] = [
  { tab: 'files', label: 'Arquivos', action: 'app:toggleDiffNoiseFilter', chord: 'ctrl+x 1' },
  { tab: 'diff', label: 'Diffs', action: 'app:toggleDiffPreSession', chord: 'ctrl+x 2' },
  { tab: 'trees', label: 'Trees', action: 'app:cycleDiffBase', chord: 'ctrl+x 3' },
  { tab: 'git', label: 'Git', action: 'app:toggleReplTab', chord: 'ctrl+x 4' },
  { tab: 'project', label: 'Projeto', action: 'modelPicker:decreaseEffort', chord: 'ctrl+x 8' },
]

// From the prompt, this chord enters CODE (and opens a closed pane).
export const ENTER_ACTION = 'diff:previousSource'
export const ENTER_CHORD = 'ctrl+x 0'

// The tabs whose chords run on from ctrl+x 1, and the ones bound elsewhere.
const isInRun = (def: TabDef, index: number): boolean => def.chord === `ctrl+x ${index + 1}`
export const RUN_TABS: readonly TabDef[] = TABS.filter(isInRun)
export const OTHER_TABS: readonly TabDef[] = TABS.filter((def, index) => !isInRun(def, index))

/** `1-5`: the digits that pick a tab in CODE. */
export const TAB_DIGITS = `1-${TABS.length}`
/** `ctrl+x 1-4`: the run of chords from the prompt. */
export const RUN_CHORDS = `ctrl+x 1-${RUN_TABS.length}`
export const labelsOf = (defs: readonly TabDef[]): string => defs.map(def => def.label).join(' · ')
