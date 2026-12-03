// pane/trees.tsx: the Trees tab: the worktrees, a new one beside the main
// tree (n), and removing one (z, twice; the main one has no row to remove).
import type { EngineInterface, RenderChildren } from 'claude-code'

import type { Worktree } from '../../types'
import { addWorktree as addTree, gitIn, removeWorktree } from '../git.js'
import { ICON } from '../icons.js'
import { focusField } from '../mode.js'
import { busy, fail, patch } from '../repo.js'
import { TONE } from '../ui-kit.js'
import type { PaneCtx } from './context.js'

type Engine = EngineInterface

export function treesTab($: Engine, ctx: PaneCtx): RenderChildren {
  const { chosen, state, act, sel, empty, tabKey, noRepo, backToCode } = ctx
  const { Box, Text, Button, Input } = ctx.ui
  const addWorktree = (typed: string) =>
    busy($, 'criando worktree…', async () => {
      const branch = typed.trim()
      const main = state.worktrees.find(tree => tree.isMain)?.path ?? state.root

      if (branch === '') {
        return
      }
      await backToCode('tree-focus')
      const added = await addTree(gitIn($, state.root), { main, branch })

      if (added.kind === 'invalid') {
        $.ui.toast(`${ICON.warn} "${branch}" não é um nome de branch válido`)
      } else if (added.kind === 'failed') {
        fail($, 'worktree', added.ran)
      } else {
        $.ui.toast(`${ICON.trees} worktree criada em ${added.target}`)
      }
    })

  if (!state.isRepo) {
    return noRepo
  }
  const newTree = () => void focusField($, 'tree-new')
  tabKey('create', 'n', 'nova worktree', newTree)
  tabKey('insert', 'i', 'campo', newTree)
  // Two presses: the first arms (the label asks), the second removes.
  const remove = (tree: Worktree) => async () => {
    if (chosen.armed !== tree.path) {
      await patch($, { armed: tree.path })

      return
    }
    await busy($, 'removendo worktree…', async () => {
      await patch($, { armed: '' })
      // No --force: git refuses a worktree that holds work.
      const removed = await removeWorktree(gitIn($, state.root), tree.path)

      if (!fail($, 'worktree', removed)) {
        $.ui.toast(`${ICON.trash} worktree removida`)
      }
    })
  }
  // z acts on the worktree under the cursor; the main one has no row to remove.
  const underCursor = state.worktrees.find(tree => chosen.cursor === `rm:${tree.path}`)
  if (underCursor !== undefined) {
    tabKey('remove', 'z', chosen.armed === underCursor.path ? 'remover? z de novo' : 'remover', remove(underCursor))
  }
  const others = state.worktrees.filter(tree => !tree.isMain)

  return (
    <Box flexDirection="column">
      {state.worktrees.map(tree => (
        <Box key={`tree:${tree.path}`} flexDirection="column" marginBottom={1}>
          <Box flexDirection="row" justifyContent="space-between">
            <Text color={tree.isCurrent ? TONE.ok : TONE.git} bold wrap="truncate-end">
              {tree.isCurrent ? ICON.check : ICON.trees} {tree.branch}
              {tree.isMain ? ' (principal)' : ''}
            </Text>
            {!tree.isMain && !tree.isCurrent && (
              <Button key={`rm:${tree.path}`} plain onPress={act(`rm:${tree.path}`, remove(tree))}>
                {sel(`rm:${tree.path}`)}
                <Text color={TONE.bad} bold={chosen.armed === tree.path}>
                  {ICON.trash}
                  {chosen.armed === tree.path ? ' remover? z de novo' : ''}
                </Text>
              </Button>
            )}
          </Box>
          <Text color={TONE.dim} wrap="truncate-start">
            {tree.path}
          </Text>
        </Box>
      ))}
      {others.length === 0 && empty('Nenhuma worktree além da principal.', 'n', 'nova worktree')}
      <Button key="tree-focus" plain onPress={newTree}>
        <Text color={TONE.brand}>{ICON.plus} nova worktree</Text>
      </Button>
      <Input
        key="tree-new"
        placeholder="nome do branch"
        submitLabel="criar"
        onSubmit={value => {
          void addWorktree(value)
        }}
      />
    </Box>
  )
}
