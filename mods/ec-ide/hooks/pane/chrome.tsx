// pane/chrome.tsx: the frame of the pane around the tab: the header (rule,
// mode chip, refresh, collapse, the numbered tabs), the help (0) and the
// legend (one row of the keys valid here, pinned to the bottom).
import type { EngineInterface, RenderChildren } from 'claude-code'

import { ICON } from '../icons.js'
import { TITLE, closePane } from '../mode.js'
import { patch } from '../repo.js'
import { ENTER_ACTION, ENTER_CHORD, OTHER_TABS, RUN_CHORDS, RUN_TABS, TABS, TAB_DIGITS, labelsOf } from '../tabs.js'
import { TONE, chip, rule, tabLabel } from '../ui-kit.js'
import type { Seg } from '../ui-kit.js'
import type { PaneCtx } from './context.js'
import type { KeyDef } from './cursor.js'

type Engine = EngineInterface

/** The legend's rows: a rule and one row of keys. */
export const FOOTER_ROWS = 2

/** The header: one rule with the name and version, the mode chip, refresh and [-]; then the tabs. */
export function drawHeader($: Engine, ctx: PaneCtx, version: string): RenderChildren {
  const { chosen, mode, width, hk, enter, setTab } = ctx
  const { Box, Text, Button } = ctx.ui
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
  return (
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
}

/** The help (0): every key of the mod, grouped, in place of the tab. Drawn after the tab, whose keys it lists. */
export function drawHelp(ctx: PaneCtx): RenderChildren {
  const { tabKeys, empty } = ctx
  const { Box, Text } = ctx.ui
  // ── Help (0): every key of the mod, grouped, in place of the body ──
  const helpLine = (key: string, words: string, id: string) => (
    <Text key={id} wrap="truncate-end">
      <Text color={TONE.brand}>{`${key} `.padEnd(8)}</Text>
      <Text color={TONE.fg}>{words}</Text>
    </Text>
  )
  return (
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
}

/** The legend: in NORMAL the chords from the prompt; in CODE the keys given, then - and 0. */
export function drawLegend($: Engine, ctx: PaneCtx, legendEntries: readonly KeyDef[]): RenderChildren {
  const { chosen, mode, width, hk, enter, showHelp } = ctx
  const { Box, Text, Button } = ctx.ui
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
  // The keys the pane itself arms in CODE: header (r, 1–4), legend, help (0).
  const armedKeys = new Set(['r', '0', '1', '2', '3', '4', '5', ...legendEntries.map(one => one.hotkey)])
  return (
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
}
