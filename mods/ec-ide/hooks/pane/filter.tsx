// pane/filter.tsx: the filter of the Files tab (this folder, no subfolders)
// and of the Diffs tab (the paths): its field, the line that shows it, and
// what it lets through.
import type { EngineInterface, RenderChildren } from 'claude-code'

import { focusField } from '../mode.js'
import { patch } from '../repo.js'
import { TONE } from '../ui-kit.js'
import type { PaneCtx } from './context.js'

type Engine = EngineInterface

export type Filter = {
  /** Whether a name or path gets through the stored filter. */
  holds: (text: string) => boolean
  /** Opens the field (f). */
  openFilter: () => Promise<void>
  /** The field while typing, `filtro: … ×` while one holds, else nothing. */
  line: RenderChildren
}

export function filterOf($: Engine, ctx: PaneCtx): Filter {
  const { chosen, state } = ctx
  const { Box, Text, Button, Input } = ctx.ui
  const needle = chosen.filter.trim().toLowerCase()
  const holds = (text: string) => needle === '' || text.toLowerCase().includes(needle)
  const openFilter = async () => {
    await patch($, { isFiltering: true })
    await focusField($, 'filter')
  }
  // The keys of the rows a filter leaves, in the order drawn.
  const visibleKeys = (filter: string): string[] => {
    const lower = filter.trim().toLowerCase()
    const has = (text: string) => lower === '' || text.toLowerCase().includes(lower)

    return chosen.tab === 'files'
      ? state.entries.filter(entry => has(entry.name)).map(entry => `${entry.isDir ? 'dir' : 'file'}:${entry.name}`)
      : state.changes.filter(change => has(change.path)).map(change => `diff:${change.path}`)
  }
  const applyFilter = async (typed: string) => {
    const filter = typed.trim()
    const keys = visibleKeys(filter)
    // A cursor on a row the filter hides goes to the first one left.
    const cursor = chosen.cursor === '' || keys.includes(chosen.cursor) ? chosen.cursor : (keys[0] ?? '')
    await patch($, { filter, isFiltering: false, cursor })
    await ctx.backToCode(cursor === '' ? 'refresh' : cursor)
  }
  const line = chosen.isFiltering ? (
    <Input
      key="filter"
      value={chosen.filter}
      placeholder={chosen.tab === 'files' ? 'filtrar esta pasta' : 'filtrar pelo caminho'}
      submitLabel="filtrar"
      onInput={value => {
        void patch($, { filter: value })
      }}
      onSubmit={value => {
        void applyFilter(value)
      }}
    />
  ) : needle !== '' ? (
    <Box key="filter-line" flexDirection="row">
      <Text color={TONE.dim}>filtro: </Text>
      <Text color={TONE.brand}>{chosen.filter} </Text>
      <Button key="filter-clear" plain onPress={() => patch($, { filter: '' })}>
        <Text color={TONE.dim}>×</Text>
      </Button>
    </Box>
  ) : undefined

  return { holds, openFilter, line }
}
