import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ModeName, Overview } from '../types'
import { NEON_THEME, currentGeneration, loadTheme, lookOf } from './omarchy-theme.js'
import { OVERVIEW_MS, readOverview, summary } from './project/collect.js'
import { drawProjectTab } from './project/tab.js'
import { readVersion } from './version.js'
import { makeCtx } from './pane/context.js'
import { commonKeys } from './pane/cursor.js'
import { filesTab } from './pane/files.js'
import { diffTab } from './pane/diff.js'
import { treesTab } from './pane/trees.js'
import { gitTab } from './pane/git.js'
import { FOOTER_ROWS, drawHeader, drawHelp, drawLegend } from './pane/chrome.js'
import type { KeyDef } from './pane/cursor.js'
import {
  MODE_POLL_MS,
  PANE,
  TITLE,
  beatMode,
  closePane,
  currentInsertField,
  endMode,
  openPane,
  readClosed,
  readMode,
  setInsertField,
  showTab,
  startMode,
  syncMode,
} from './mode.js'
import { PLUGIN, REFRESH_MS, patch, readRepo, readView, refresh } from './repo.js'
import { ENTER_ACTION, ENTER_CHORD, TABS } from './tabs.js'
import { MODE_BEAT_MS, TONE, chip, modeLabel } from './ui-kit.js'

type Engine = EngineInterface

// What project/collect.ts last read of the project, for the Projeto tab and /ec-projeto.
const overview = atom({ plugin: 'ec-ide', key: 'overview' } as const, null as Overview | null, {
  shape: 'overview-1',
})
const theme = atom({ plugin: 'ec-ide', key: 'theme' } as const, NEON_THEME, {
  shape: 'theme-1',
})

// How often the Omarchy theme is looked at: one tiny file, so a switch shows fast.
const THEME_MS = 2000

/**
 * Follows the Omarchy theme: on a new generation, reads its colors, repaints
 * the desktop look and redraws what reads the palette. `isForced` repaints
 * even when the generation is the one stored (a new session's first look).
 */
const followTheme = async ($: Engine, isForced = false) => {
  const generation = await currentGeneration($)
  const stored = await read($, theme)
  if (!isForced && generation === stored.generation) {
    return
  }
  const next = await loadTheme($, generation)
  await update($, theme, () => next)
  try {
    await $.theme.set(lookOf(next))
  } catch (error) {
    $.ui.log(`${PLUGIN}: ${String(error)}`, { to: 'debug' })
  }
}

/** Reads the project (collect.ts) and writes the atom only when it changed. */
async function refreshOverview($: Engine): Promise<void> {
  try {
    const next = await readOverview($)

    if (JSON.stringify(next) !== JSON.stringify(await read($, overview))) {
      await update($, overview, () => next)
    }
  } catch (error) {
    $.ui.log(`${PLUGIN}: overview: ${String(error)}`, { to: 'debug' })
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'ec-sidebar',
      description: 'Abre ou fecha a coluna lateral (arquivos, diffs, worktrees, git)',
    })
    await $.command.register({
      name: 'ec-projeto',
      description: 'Atualiza e resume os detalhes do projeto atual (git, linguagens, stack)',
    })

    // Desktop and mobile paint the look; the terminal gets the theme's colors
    // from the pane and the status line below.
    await followTheme($, true)
    $.clock.every(THEME_MS, () => void followTheme($))
    await patch($, { busy: '', armed: '', help: false, isFiltering: false })
    // A new session (or a reload) starts in NORMAL; out of it, the file is
    // renewed so a pane that died stops counting after a minute.
    await startMode($)
    $.clock.every(MODE_POLL_MS, () => void syncMode($))
    $.clock.every(MODE_BEAT_MS, () => void beatMode($))
    void refresh($)
    // An open pane keeps the background it was opened with: seat it anew.
    void (async () => {
      await $.ui.close({ id: PANE }).catch(() => undefined)
      await openPane($)
    })()
    $.clock.every(REFRESH_MS, () => void refresh($))
    void refreshOverview($)
    $.clock.every(OVERVIEW_MS, () => void refreshOverview($))

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    await endMode($)

    return next(e)
  }).catch(($, e, next) => next(e))

  // The person moving the ring (Tab, a click) into a field or out of it.
  on('ui.focus', async ($, e, next) => {
    const moved = await next(e)

    if (e.component === 'Pane' && e.requestId === PANE) {
      setInsertField(e.element)
      await syncMode($)
    }

    return moved
  }).catch(($, e, next) => next(e))

  // The project's overview (Projeto tab, /ec-projeto): read again at a turn's end
  // and in a new folder, besides the clock and the refresh button.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    await refreshOverview($)

    return done
  })

  on('classic.CwdChanged', async ($, e, next) => {
    const done = await next(e)
    await refreshOverview($)

    return done
  })

  on('command.run', { command: 'ec-projeto' }, async $ => {
    await refreshOverview($)
    const told = await read($, overview)

    return { text: told === null ? 'Não consegui ler o projeto.' : summary(told) }
  })

  on('command.run', { command: 'ec-sidebar' }, async $ => {
    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)

    if (isOpen) {
      await closePane($)

      return { text: 'Coluna lateral fechada.' }
    }
    await openPane($)
    void refresh($)

    return { text: 'Coluna lateral aberta.' }
  })

  // The status line shows only the mode: branch and clean/dirty live in the
  // Projeto tab, once.
  // The band carries the chord that enters the pane when the pane cannot:
  // collapsed ([-] or -), one row with the way back; open, an unseen Button.
  // The status line takes no Button, and a closed or hidden pane draws none.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.plugin !== PLUGIN || e.props.hasSurvey) {
      return next(e)
    }
    const { Box, Text, Button } = $.ui.resolve(e)

    // Open but on a hidden tab of the dock, the pane draws no Button: this
    // unseen one keeps its chord alive. A drawn pane's Button wins over it.
    if (!(await readClosed($))) {
      return (
        <Box width={0} height={0} overflow="hidden">
          <Button key="enter-hidden" plain action={ENTER_ACTION} onPress={() => openPane($, true)}>
            <Text> </Text>
          </Button>
          {TABS.map(({ tab, action }) => (
            <Button key={`tab-hidden-${tab}`} plain action={action} onPress={() => showTab($, tab)}>
              <Text> </Text>
            </Button>
          ))}
        </Box>
      )
    }

    return (
      <Box flexDirection="row" height={1} overflow="hidden">
        <Button key="reopen" plain action={ENTER_ACTION} onPress={() => openPane($, true)}>
          <Text color={TONE.dim}>── </Text>
          <Text color={TONE.brand}>{TITLE} </Text>
          <Text color={TONE.dim}>[+] </Text>
          <Text color={TONE.brand}>{ENTER_CHORD}</Text>
          <Text color={TONE.dim}> abre</Text>
        </Button>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const { Box, Text } = $.ui.resolve(e)
    const mode = await readMode($)
    const beneath = await next(e)

    if (mode === 'normal') {
      return beneath
    }
    const modeChip = chip(modeLabel(PLUGIN, mode))

    return (
      <Box flexDirection="column">
        {beneath}
        <Box flexDirection="row">
          <Text color={modeChip.color} backgroundColor={modeChip.backgroundColor} bold>
            {modeChip.text}
          </Text>
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Code } = $.ui.resolve(e)
    const chosen = await readView($)
    const state = await readRepo($)
    const info = await read($, overview)
    const version = await readVersion($)
    const width = Math.max(20, e.props.bodyColumns)

    // ── Mode ──
    // CODE while the pane holds the keyboard, INSERT while a field of it does.
    // Drawing only reads: syncMode records it, from the clock and the pane's own moves.
    const isFocused = e.props.isFocused === true
    // Read so that a move into or out of a field (syncMode) draws again.
    await readMode($)
    const mode: ModeName = !isFocused ? 'normal' : currentInsertField() !== '' ? 'insert' : 'code'
    const ctx = makeCtx($, {
      ui: { Box, Text, Button, Input, Code },
      chosen,
      state,
      info,
      width,
      mode,
      isFocused,
      refreshAll: () => Promise.all([refresh($), refreshOverview($)]),
    })
    const { tabKeys, empty, showHelp } = ctx

    // The order is the contract: the tab registers its rows and keys while it
    // draws, and the keymap, the help and the legend read them after. Draw the
    // tab first.
    const tabBody =
      chosen.tab === 'files'
        ? filesTab($, ctx)
        : chosen.tab === 'diff'
          ? diffTab($, ctx)
          : chosen.tab === 'trees'
            ? treesTab($, ctx)
            : chosen.tab === 'project'
              ? drawProjectTab({ Box, Text, empty }, info, width)
              : gitTab($, ctx)

    // ── Keymap ──
    // The tab's keys first, then the common ones; the legend's Buttons hold
    // the hotkeys, so only what acts here is armed.
    const legendEntries: KeyDef[] = showHelp ? [] : [...tabKeys, ...commonKeys($, ctx)]

    const header = drawHeader($, ctx, version)
    const legend = drawLegend($, ctx, legendEntries)
    const footerRows = FOOTER_ROWS
    const body = showHelp ? drawHelp(ctx) : tabBody

    // Inline the frame fits the tree: the legend closes it, in the flow.
    if (e.props.placement === 'inline') {
      return (
        <Box flexDirection="column">
          {header}
          {body}
          {legend}
        </Box>
      )
    }
    const { offset, bodyRows } = e.props.scroll

    return (
      // Docked, the legend is pinned to the last rows of the pane's window: out
      // of the flow, placed where the window ends, so the tab scrolls beneath
      // it. The padding keeps the tab's last rows clear of it.
      <Box flexDirection="column" minHeight={Math.max(0, bodyRows)} paddingBottom={footerRows}>
        {header}
        {body}
        <Box
          position="absolute"
          top={Math.max(0, offset + bodyRows - footerRows)}
          left={0}
          width={width}
          height={footerRows}
          flexDirection="column"
        >
          {legend}
        </Box>
      </Box>
    )
  })
}
