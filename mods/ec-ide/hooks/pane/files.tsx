// pane/files.tsx: the Files tab: the folder's entries, a dot on a folder
// with changes, the git status of each file; a file opens in Helix.
import type { EngineInterface, RenderChildren } from 'claude-code'

import { openHelix } from '../helix.js'
import { FILE_ICONS, ICON } from '../icons.js'
import { dirname, join } from '../paths.js'
import { patch, refresh } from '../repo.js'
import { TONE } from '../ui-kit.js'
import { statusColor, statusMark } from './context.js'
import type { PaneCtx } from './context.js'
import { cursorFile } from './cursor.js'
import { filterOf } from './filter.js'

type Engine = EngineInterface

export function filesTab($: Engine, ctx: PaneCtx): RenderChildren {
  const { chosen, state, act, sel, empty, tabKey, byPath } = ctx
  const { Box, Text, Button } = ctx.ui
  const { holds, openFilter, line: filterLine } = filterOf($, ctx)

  const entries = state.entries.filter(entry => holds(entry.name))
  tabKey('filter', 'f', 'filtro', openFilter)
  if (cursorFile(ctx) !== undefined) {
    tabKey('helix', 'e', 'helix', () => openHelix($, state.root, cursorFile(ctx) ?? ''))
  }

  return (
    <Box flexDirection="column">
      <Text color={TONE.link} wrap="truncate-start">
        {ICON.home} /{chosen.dir}
      </Text>
      {filterLine}
      {chosen.dir !== '' && (
        <Button
          key="dir-up"
          plain
          onPress={act('dir-up', async () => {
            await patch($, { dir: dirname(chosen.dir), filter: '', isFiltering: false })
            await refresh($)
          })}
        >
          {sel('dir-up')}
          <Text color={TONE.dim}>{ICON.up} ..</Text>
        </Button>
      )}
      {state.entries.length === 0 && empty('Pasta vazia.')}
      {state.entries.length > 0 && entries.length === 0 && empty(`nada com «${chosen.filter.trim()}»`)}
      {entries.map(entry => {
        const path = join(chosen.dir, entry.name).replace(/^\//, '')

        if (entry.isDir) {
          const isTouched = state.changes.some(change => change.path.startsWith(`${path}/`))

          return (
            <Button
              key={`dir:${entry.name}`}
              plain
              onPress={act(`dir:${entry.name}`, async () => {
                await patch($, { dir: path, filter: '', isFiltering: false, cursor: '' })
                await refresh($)
              })}
            >
              {sel(`dir:${entry.name}`)}
              <Text color={TONE.brand}>{ICON.folder} </Text>
              <Text color={TONE.fg} bold>
                {entry.name}
              </Text>
              {isTouched ? <Text color={TONE.warn}> {ICON.dot}</Text> : ''}
            </Button>
          )
        }
        const change = byPath.get(path)
        const extension = entry.name.includes('.') ? (entry.name.split('.').pop() ?? '') : ''
        const [icon, color] = FILE_ICONS[extension.toLowerCase()] ?? [ICON.file, TONE.dim]

        return (
          <Button
            key={`file:${entry.name}`}
            plain
            onPress={act(`file:${entry.name}`, () => openHelix($, state.root, path))}
          >
            {sel(`file:${entry.name}`)}
            <Text color={color}>{icon} </Text>
            <Text color={change === undefined ? TONE.fg : statusColor(change)}>{entry.name}</Text>
            {change === undefined ? '' : <Text color={statusColor(change)}> {statusMark(change)}</Text>}
          </Button>
        )
      })}
    </Box>
  )
}
