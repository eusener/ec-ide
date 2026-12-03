// pane/conflicts.tsx: the part of the Git tab for an operation that stopped
// (continue, abort) and for conflicted files (ours, theirs, resolved).
import type { EngineInterface, RenderChildren } from 'claude-code'

import type { Change } from '../../types'
import { abort as abortOp, gitIn, hasConflictMarkers, keepSide, markResolved, proceed as proceedOp, readOperation } from '../git.js'
import type { Ran } from '../git.js'
import { openHelix } from '../helix.js'
import { ICON } from '../icons.js'
import { basename, join } from '../paths.js'
import { busy, fail, patch } from '../repo.js'
import { TONE } from '../ui-kit.js'
import type { PaneCtx } from './context.js'

type Engine = EngineInterface

/**
 * A merge that stops on a conflict is not a failure to tell: the tab shows the
 * conflicts and the way out. True when `ran` failed (told one way or the other).
 */
export async function toldConflicts($: Engine, root: string, what: string, ran: Ran): Promise<boolean> {
  if (ran.exitCode === 0) {
    return false
  }
  if ((await readOperation(gitIn($, root), path => $.fs.exists(path), root)) !== '') {
    $.ui.toast(`${ICON.warn} ${what} parou em conflitos: resolva na aba Git`)

    return true
  }
  fail($, what, ran)

  return true
}

/**
 * The band of an operation that waits (merge, rebase, cherry-pick, revert),
 * with continue (o) and abort (z, twice), and a row per conflicted file:
 * Helix, ours, theirs (two presses each) and resolved. Conflicts outside an
 * operation (a stash pop, an apply) get rows too.
 */
export function conflictsOf(
  $: Engine,
  ctx: PaneCtx,
  conflicts: readonly Change[],
): { operationBox: RenderChildren; looseConflicts: RenderChildren } {
  const { chosen, state, act, sel, tabKey } = ctx
  const { Box, Text, Button } = ctx.ui
  const operation = state.operation

  // Continue takes git's own message: an editor would hang the pane.
  const proceed = () =>
    busy($, `continuando ${operation}…`, async () => {
      if (conflicts.length > 0) {
        $.ui.toast(`${ICON.warn} ainda há ${conflicts.length} conflito(s)`)

        return
      }
      const ran = await proceedOp(gitIn($, state.root), operation)

      if (!(await toldConflicts($, state.root, operation, ran))) {
        $.ui.toast(`${ICON.check} ${operation} concluído`)
      }
    })

  const abort = async () => {
    if (chosen.armed !== 'abort') {
      await patch($, { armed: 'abort' })

      return
    }
    await busy($, `abortando ${operation}…`, async () => {
      await patch($, { armed: '' })

      if (!fail($, `${operation} --abort`, await abortOp(gitIn($, state.root), operation))) {
        $.ui.toast(`${ICON.stop} ${operation} abortado`)
      }
    })
  }

  // Keeps one side whole, on a second press. A side that deleted the file
  // keeps the deletion.
  const keep = (change: Change, side: 'ours' | 'theirs') => async () => {
    if (chosen.armed !== `${side}:${change.path}`) {
      await patch($, { armed: `${side}:${change.path}` })

      return
    }
    await busy($, side === 'ours' ? 'mantendo o nosso…' : 'mantendo o deles…', async () => {
      await patch($, { armed: '' })
      const kept = await keepSide(gitIn($, state.root), change, side)

      fail($, kept.step === 'add' ? 'git add' : 'git checkout', kept.ran)
    })
  }

  // Marks it resolved only once no conflict marker is left in it.
  const resolved = (change: Change) =>
    busy($, 'marcando resolvido…', async () => {
      const file = join(state.root, change.path)
      let text = ''

      try {
        text = (await $.fs.exists(file)) ? await $.fs.read(file) : ''
      } catch {
        text = ''
      }
      if (hasConflictMarkers(text)) {
        $.ui.toast(`${ICON.warn} ${basename(change.path)} ainda tem marcadores de conflito`)

        return
      }
      fail($, 'git add', await markResolved(gitIn($, state.root), change.path))
    })

  const armedLabel = (key: string, words: string) => (chosen.armed === key ? `${words}? l de novo` : words)
  const conflictRow = (change: Change) => (
    <Box key={`conflict:${change.path}`} flexDirection="column">
      <Text color={TONE.bad} bold wrap="truncate-start">
        {ICON.warn} {change.x}
        {change.y} {change.path}
      </Text>
      <Box flexDirection="row" columnGap={2} flexWrap="wrap" marginLeft={2}>
        <Button
          key={`c-edit:${change.path}`}
          plain
          onPress={act(`c-edit:${change.path}`, () => openHelix($, state.root, change.path))}
        >
          {sel(`c-edit:${change.path}`)}
          <Text color={TONE.brand}>{ICON.edit} helix</Text>
        </Button>
        <Button key={`c-ours:${change.path}`} plain onPress={act(`c-ours:${change.path}`, keep(change, 'ours'))}>
          {sel(`c-ours:${change.path}`)}
          <Text color={chosen.armed === `ours:${change.path}` ? TONE.warn : TONE.link} bold={chosen.armed === `ours:${change.path}`}>
            {armedLabel(`ours:${change.path}`, 'nosso')}
          </Text>
        </Button>
        <Button
          key={`c-theirs:${change.path}`}
          plain
          onPress={act(`c-theirs:${change.path}`, keep(change, 'theirs'))}
        >
          {sel(`c-theirs:${change.path}`)}
          <Text color={chosen.armed === `theirs:${change.path}` ? TONE.warn : TONE.git} bold={chosen.armed === `theirs:${change.path}`}>
            {armedLabel(`theirs:${change.path}`, 'deles')}
          </Text>
        </Button>
        <Button key={`c-done:${change.path}`} plain onPress={act(`c-done:${change.path}`, () => resolved(change))}>
          {sel(`c-done:${change.path}`)}
          <Text color={TONE.ok}>{ICON.check} resolvido</Text>
        </Button>
      </Box>
    </Box>
  )

  const operationBox =
    operation === '' ? null : (
      <Box flexDirection="column" marginBottom={1}>
        <Text color={TONE.warn} bold>
          {ICON.merge} {operation} em andamento
          {conflicts.length > 0 ? ` · ${conflicts.length} conflito(s)` : ' · sem conflitos'}
        </Text>
        {conflicts.map(conflictRow)}
        <Box flexDirection="row" columnGap={2} flexWrap="wrap">
          <Button key="op-continue" plain onPress={act('op-continue', proceed)}>
            {sel('op-continue')}
            <Text color={conflicts.length > 0 ? TONE.dim : TONE.ok} bold>
              {ICON.play} continuar
            </Text>
          </Button>
          <Button key="op-abort" plain onPress={act('op-abort', abort)}>
            {sel('op-abort')}
            <Text color={TONE.bad} bold={chosen.armed === 'abort'}>
              {ICON.stop} {chosen.armed === 'abort' ? 'abortar? z de novo' : 'abortar'}
            </Text>
          </Button>
        </Box>
      </Box>
    )

  // Conflicts outside an operation (a stash pop, an apply) still get rows.
  const looseConflicts =
    operation === '' && conflicts.length > 0 ? (
      <Box flexDirection="column" marginBottom={1}>
        <Text color={TONE.bad} bold>
          {ICON.warn} Conflitos ({conflicts.length})
        </Text>
        {conflicts.map(conflictRow)}
      </Box>
    ) : null

  // The operation's two letters, only while one waits.
  if (operation !== '') {
    tabKey('continue', 'o', 'continuar', proceed)
    tabKey('abort', 'z', chosen.armed === 'abort' ? 'abortar? z de novo' : 'abortar', abort)
  }

  return { operationBox, looseConflicts }
}
