import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type {
  Change,
  ModeName,
  Overview,
  Tab,
  Worktree,
} from '../types'
import { NEON_THEME, currentGeneration, loadTheme, lookOf } from './omarchy-theme.js'
import { OVERVIEW_MS, readOverview, summary } from './project/collect.js'
import { drawProjectTab } from './project/tab.js'
import { FILE_ICONS, ICON } from './icons.js'
import { basename, dirname, firstLine, join, shellQuote } from './paths.js'
import { readVersion } from './version.js'
import { openHelix } from './helix.js'
import { makeCtx, statusColor, statusMark } from './pane/context.js'
import { commonKeys, cursorFile } from './pane/cursor.js'
import { filterOf } from './pane/filter.js'
import { filesTab } from './pane/files.js'
import { diffTab } from './pane/diff.js'
import { treesTab } from './pane/trees.js'
import { gitTab } from './pane/git.js'
import type { KeyDef } from './pane/cursor.js'
import {
  MODE_POLL_MS,
  PANE,
  TITLE,
  beatMode,
  closePane,
  currentInsertField,
  endMode,
  focusField,
  focusOn,
  openPane,
  readClosed,
  readMode,
  setInsertField,
  showTab,
  startMode,
  syncMode,
} from './mode.js'
import { PLUGIN, REFRESH_MS, busy, fail, patch, readRepo, readView, refresh } from './repo.js'
import {
  MAX_BRANCHES,
  generateMessage,
  git,
  gitIn,
  hasConflictMarkers,
  isConflict,
  isStaged,
  isUnstaged,
  parseStatus,
  parseWorktrees,
  readDiff,
  readOperation,
  run,
} from './git.js'
import type { Ran } from './git.js'
import * as ops from './git.js'
import { ENTER_ACTION, ENTER_CHORD, OTHER_TABS, RUN_CHORDS, RUN_TABS, TABS, TAB_DIGITS, labelsOf } from './tabs.js'
import { MODE_BEAT_MS, TONE, chip, modeLabel, rule, tabLabel } from './ui-kit.js'
import type { Seg } from './ui-kit.js'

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
    const { acts, act, tabKeys, tabKey, hk, sel, empty, noRepo, enter, backToCode, setTab, showHelp, byPath } = ctx

    const segText = (seg: Seg, key?: string) => (
      <Text key={key} color={seg.color} backgroundColor={seg.backgroundColor} bold={seg.bold === true}>
        {seg.text}
      </Text>
    )
    // ── Header: one rule, the mode chip and refresh ──
    const modeChip = mode === 'normal' ? undefined : chip(mode.toUpperCase())
    const head = rule(TITLE, version, width, 2 + (hk('r') === undefined ? 0 : 3) + 4 + (modeChip === undefined ? 0 : modeChip.text.length + 1))
    // A tab's number is the engine's `1: ` once armed (CODE), its own text otherwise.
    const tabSeg = (position: number, label: string, isActive: boolean): Seg => {
      const seg = tabLabel(position, label, isActive)

      return hk(String(position)) === undefined ? seg : { ...seg, text: seg.text.replace(`${position} `, '') }
    }
    const header = (
      <Box flexDirection="column">
        <Box key="header" flexDirection="row" height={1} overflow="hidden">
          {/* ctrl+x 0 borrows ENTER_ACTION: from the prompt, it enters CODE. */}
          <Button key="brand" plain action={ENTER_ACTION} onPress={enter}>
            <Text wrap="truncate-end">{head.slice(0, -1).map(seg => segText(seg))}</Text>
          </Button>
          {/* The rule gives way first: the chip and refresh stay at the right edge. */}
          <Box flexGrow={1} flexShrink={1} overflow="hidden">
            <Text wrap="clip">{segText(head[head.length - 1] ?? { text: '' })}</Text>
          </Box>
          <Box flexShrink={0} flexDirection="row">
            {modeChip !== undefined && <Text> </Text>}
            {modeChip !== undefined && segText(modeChip, 'mode-chip')}
            <Text> </Text>
            <Button key="refresh" plain hotkey={hk('r')} onPress={ctx.refreshAll}>
              <Text color={TONE.brand}>{ICON.refresh}</Text>
            </Button>
            <Text> </Text>
            <Button key="collapse" plain onPress={() => closePane($)}>
              <Text color={TONE.dim}>[-]</Text>
            </Button>
          </Box>
        </Box>
        <Box key="tabs" flexDirection="row" columnGap={1} height={1} overflow="hidden">
          {TABS.map(({ tab, label, action }, index) => (
            <Button key={`tab-${tab}`} plain hotkey={hk(String(index + 1))} action={action} onPress={() => setTab(tab)}>
              {segText(tabSeg(index + 1, label, chosen.tab === tab))}
            </Button>
          ))}
        </Box>
        {chosen.busy !== '' && (
          <Text color={TONE.warn}>
            {ICON.spin} {chosen.busy}
          </Text>
        )}
      </Box>
    )

    // ── Filter (Files: this folder; Diffs: the paths) ──
    const { holds, openFilter, line: filterLine } = filterOf($, ctx)

    // ── Body first: drawing it registers the rows and the tab's keys ──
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

    // ── Help (0): every key of the mod, grouped, in place of the body ──
    const helpLine = (key: string, words: string, id: string) => (
      <Text key={id} wrap="truncate-end">
        <Text color={TONE.brand}>{`${key} `.padEnd(8)}</Text>
        <Text color={TONE.fg}>{words}</Text>
      </Text>
    )
    const help = (
      <Box key="help" flexDirection="column">
        <Text color={TONE.dim} bold>
          Comum
        </Text>
        {helpLine('j / k', 'desce / sobe o cursor', 'h-jk')}
        {helpLine('l', 'aciona a linha do cursor', 'h-l')}
        {helpLine('h', 'volta um nível (pasta acima, sai do diff)', 'h-h')}
        {helpLine('g', 'alterna entre a primeira e a última linha', 'h-g')}
        {helpLine(TAB_DIGITS, labelsOf(TABS), 'h-tabs')}
        {helpLine('r', 'atualiza', 'h-r')}
        {helpLine('0', 'abre e fecha esta ajuda', 'h-0')}
        {helpLine('-', 'recolhe o painel numa linha acima do prompt', 'h-collapse')}
        {helpLine('esc', 'volta ao prompt (NORMAL)', 'h-esc')}
        <Box marginTop={1}>
          <Text color={TONE.dim} bold>
            Esta aba
          </Text>
        </Box>
        {tabKeys.length === 0 && empty('nenhuma tecla própria')}
        {tabKeys.map(one => helpLine(one.hotkey, one.label, `h-${one.id}`))}
        <Box marginTop={1}>
          <Text color={TONE.dim} bold>
            Pelo prompt
          </Text>
        </Box>
        {helpLine(ENTER_CHORD, 'entra no CODE', 'h-enter')}
        {helpLine(RUN_CHORDS, `${labelsOf(RUN_TABS)} (a aba à mostra entra no CODE)`, 'h-chords')}
        {OTHER_TABS.map(def => helpLine(def.chord, def.label, `h-chord-${def.tab}`))}
      </Box>
    )

    // ── Footer: a rule and one row of keys, cut at the end ──
    const keyText = (key: string, words: string) =>
      hk(key) === undefined ? (
        <Text wrap="truncate-end">
          <Text color={TONE.brand}>{key}</Text>
          <Text color={TONE.dim}> {words}</Text>
        </Text>
      ) : (
        <Text color={TONE.dim} wrap="truncate-end">
          {words}
        </Text>
      )
    const footerRows = 2
    // The keys the pane itself arms in CODE: header (r, 1–4), legend, help (0).
    const armedKeys = new Set(['r', '0', '1', '2', '3', '4', '5', ...legendEntries.map(one => one.hotkey)])
    const legend = (
      <Box flexDirection="column">
        <Text color={TONE.dim} wrap="clip">
          {'─'.repeat(width)}
        </Text>
        {/* In CODE every other letter and digit is armed to do nothing: the engine
            gives an unarmed key to the prompt and takes the keyboard back there. */}
        {mode === 'code' && (
          <Box key="traps" width={0} height={0} overflow="hidden">
            {[...'abcdefghijklmnopqrstuvwxyz0123456789']
              .filter(key => !armedKeys.has(key))
              .map(key => (
                <Button key={`trap-${key}`} plain hotkey={key} onPress={() => undefined}>
                  <Text> </Text>
                </Button>
              ))}
          </Box>
        )}
        {mode === 'normal' ? (
          <Box key="keys" flexDirection="row" height={1} overflow="hidden">
            <Button key="key-enter" plain onPress={enter}>
              <Text wrap="truncate-end">
                <Text color={TONE.brand}>{ENTER_CHORD}</Text>
                <Text color={TONE.dim}> entrar · </Text>
                <Text color={TONE.brand}>{RUN_CHORDS}</Text>
                <Text color={TONE.dim}> abas</Text>
              </Text>
            </Button>
          </Box>
        ) : (
          <Box key="keys" flexDirection="row" height={1} overflow="hidden">
            {/* A key that does not fit wraps to a hidden row: whole keys or none. */}
            <Box flexDirection="row" flexWrap="wrap" columnGap={2} flexGrow={1} flexShrink={1} height={1} overflow="hidden">
              {legendEntries.map(one => (
                <Button key={`key-${one.id}`} plain hotkey={hk(one.hotkey)} onPress={one.press}>
                  {keyText(one.hotkey, one.label)}
                </Button>
              ))}
              <Button key="key-collapse" plain hotkey={hk('-')} onPress={() => closePane($)}>
                {keyText('-', 'recolher')}
              </Button>
            </Box>
            <Box flexShrink={0} marginLeft={1}>
              <Button key="key-help" plain hotkey={hk('0')} onPress={() => patch($, { help: !chosen.help })}>
                {keyText('0', showHelp ? 'fechar' : 'ajuda')}
              </Button>
            </Box>
          </Box>
        )}
      </Box>
    )

    const body = showHelp ? help : tabBody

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
