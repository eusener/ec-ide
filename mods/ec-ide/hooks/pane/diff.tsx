// pane/diff.tsx: the Diffs tab: the changed paths with their counts, and one
// diff at a time, colored, with the way back and Helix.
import type { EngineInterface, RenderChildren } from 'claude-code'

import { openHelix } from '../helix.js'
import { ICON } from '../icons.js'
import { patch, refresh } from '../repo.js'
import { TONE } from '../ui-kit.js'
import { statusColor, statusMark } from './context.js'
import type { PaneCtx } from './context.js'
import { cursorFile } from './cursor.js'
import { filterOf } from './filter.js'

type Engine = EngineInterface

export function diffTab($: Engine, ctx: PaneCtx): RenderChildren {
  const { chosen, state, act, sel, empty, tabKey, noRepo } = ctx
  const { Box, Text, Button, Code } = ctx.ui
  const { holds, openFilter, line: filterLine } = filterOf($, ctx)

  if (!state.isRepo) {
    return noRepo
  }

  if (chosen.diffPath !== '') {
    tabKey('helix', 'e', 'helix', () => openHelix($, state.root, chosen.diffPath))

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={2}>
          <Button
            key="diff-back"
            plain
            onPress={act('diff-back', async () => {
              await patch($, { diffPath: '' })
              await refresh($)
            })}
          >
            {sel('diff-back')}
            <Text color={TONE.dim}>{ICON.back} voltar</Text>
          </Button>
          <Button
            key="diff-edit"
            plain
            onPress={act('diff-edit', () => openHelix($, state.root, chosen.diffPath))}
          >
            {sel('diff-edit')}
            <Text color={TONE.brand}>{ICON.edit} abrir no helix</Text>
          </Button>
        </Box>
        <Text color={TONE.warn} bold wrap="truncate-start">
          {chosen.diffPath}
        </Text>
        {state.diff.trim() === '' ? (
          empty('Sem diferenças para mostrar.')
        ) : (
          <Code source={state.diff} format="diff" path={chosen.diffPath} wrap="truncate-end" />
        )}
      </Box>
    )
  }
  const changes = state.changes.filter(change => holds(change.path))
  if (state.changes.length > 0) {
    tabKey('filter', 'f', 'filtro', openFilter)
  }
  if (cursorFile(ctx) !== undefined) {
    tabKey('helix', 'e', 'helix', () => openHelix($, state.root, cursorFile(ctx) ?? ''))
  }

  return (
    <Box flexDirection="column">
      {filterLine}
      {state.changes.length === 0 && (
        <Text color={TONE.ok}>{ICON.check} Árvore limpa, nenhum diff para ver.</Text>
      )}
      {state.changes.length > 0 && changes.length === 0 && empty(`nada com «${chosen.filter.trim()}»`)}
      {changes.map(change => (
        <Button
          key={`diff:${change.path}`}
          plain
          onPress={act(`diff:${change.path}`, async () => {
            await patch($, { diffPath: change.path })
            await refresh($)
          })}
        >
          {sel(`diff:${change.path}`)}
          <Text color={statusColor(change)} bold>
            {statusMark(change)}{' '}
          </Text>
          <Text color={TONE.fg}>{change.path}</Text>
          <Text color={TONE.ok}> +{change.added}</Text>
          <Text color={TONE.bad}> -{change.removed}</Text>
        </Button>
      ))}
    </Box>
  )
}
