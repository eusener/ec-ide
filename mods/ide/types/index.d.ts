export type Tab = 'files' | 'diff' | 'trees' | 'git' | 'project'

/** One changed path, as `git status` tells it: `x` the index, `y` the tree. */
export type Change = {
  path: string
  x: string
  y: string
  added: number
  removed: number
}

export type Worktree = {
  path: string
  branch: string
  isCurrent: boolean
  isMain: boolean
}

export type Entry = { name: string; isDir: boolean }

/** What the person chose in the pane. */
export type View = {
  tab: Tab
  /** The folder the files tab shows, relative to the root; '' is the root. */
  dir: string
  /** The file whose diff is open; '' shows the list. */
  diffPath: string
  /** The commit message as last generated or submitted. */
  message: string
  /** What is running now, as a line to show; '' when idle. */
  busy: string
  /** The worktree whose removal waits for a second press; '' for none. */
  armed: string
  /** The key of the row the keyboard cursor is on; '' for none. */
  cursor: string
  /** The help (`0`) shows in place of the tab's body. */
  help: boolean
  /** Files (this folder) and Diffs show only names holding this, case ignored. */
  filter: string
  /** The filter's field is open. */
  isFiltering: boolean
}

/** NORMAL (the prompt has the keys), CODE (the pane has them), INSERT (a field has them). */
export type ModeName = 'normal' | 'code' | 'insert'

/** An operation git stopped in the middle of, for the person to finish. */
export type Operation = '' | 'merge' | 'rebase' | 'cherry-pick' | 'revert'

/** What the disk and git said at the last refresh. */
export type Repo = {
  root: string
  isRepo: boolean
  branch: string
  hasUpstream: boolean
  ahead: number
  behind: number
  changes: Change[]
  worktrees: Worktree[]
  entries: Entry[]
  diff: string
  /** Local branches other than the current one, most recent first. */
  branches: string[]
  operation: Operation
  /** Why there is no repository: git missing, or the folder is not one. */
  gitError: '' | 'missing' | 'not-repo'
}

/** The colors the pane paints with, from the Omarchy theme (neon without one). */
export type PaletteName =
  | 'cyan'
  | 'pink'
  | 'green'
  | 'yellow'
  | 'orange'
  | 'purple'
  | 'red'
  | 'muted'
  | 'ink'
  | 'surface'
  | 'text'

export type Palette = Record<PaletteName, string>

/** What the last look came from: `generation` is '' for the neon fallback. */
export type ThemeInfo = {
  generation: string
  name: string
  isDark: boolean
  palette: Palette
}

/**
 * What the project-glance mod read of the project, from the file it publishes
 * in the session's mode folder (ui-kit `GLANCE_FILE`); `at` is when it wrote it.
 */
export type ProjectInfo = {
  name: string
  root: string
  version?: string
  isRepo: boolean
  branch?: string
  isDetached: boolean
  hasUpstream: boolean
  ahead: number
  behind: number
  staged: number
  modified: number
  untracked: number
  conflicts: number
  stashes: number
  remote?: string
  commit?: { hash: string; subject: string; age: string }
  langs: { name: string; share: number; color: string }[]
  stack: string[]
  at: number
}

declare module 'claude-code' {
  interface PluginState {
    'ide': { view: Shaped<View>; repo: Shaped<Repo>; theme: Shaped<ThemeInfo>; mode: Shaped<ModeName>; closed: Shaped<boolean>; project: Shaped<ProjectInfo | null> }
  }
}
