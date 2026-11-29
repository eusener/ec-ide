// omarchy-theme.ts: the palette the pane paints with, read from the Omarchy
// theme in use. The same file lives in claude-ide and claude-spec: keep them equal.
import type { EngineInterface, ThemeSetArgs } from 'claude-code'

import type { Palette, ThemeInfo } from '../types'
import { makeColors } from './make-colors.js'

// The neon palette: what the pane shows when there is no Omarchy theme.
export const NEON_PALETTE: Palette = {
  cyan: '#00f0ff',
  pink: '#ff2bd6',
  green: '#39ff14',
  yellow: '#ffe600',
  orange: '#ff9e3d',
  purple: '#b388ff',
  red: '#ff3864',
  muted: '#7a80a8',
  ink: '#0b0b16',
  surface: '#0b0b16',
  text: '#eef0ff',
}

export const NEON_THEME: ThemeInfo = {
  generation: '',
  name: 'Neon',
  isDark: true,
  palette: NEON_PALETTE,
}

const THEME_DIR = '.local/state/omarchy/current'

const HEX = /^#[0-9a-fA-F]{6}$/

/** The `key = "value"` lines of a colors.toml; anything else is skipped. */
export const parseColors = (text: string): Record<string, string> => {
  const found: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const match = /^\s*([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/.exec(line)
    if (match?.[1] !== undefined && match[2] !== undefined) {
      found[match[1]] = match[2]
    }
  }
  return found
}

const luminance = (hex: string): number => {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/**
 * The pane's palette from a theme's colors. Omarchy 4 names them (accent,
 * red, ...); Omarchy 3 themes may carry only color0..15, the fallbacks below.
 * Undefined when the theme has no usable background and foreground.
 */
export const paletteOf = (
  colors: Record<string, string>,
): { palette: Palette; isDark: boolean } | undefined => {
  const pick = (...keys: string[]): string | undefined =>
    keys.map(key => colors[key]).find(value => value !== undefined && HEX.test(value))

  const surface = pick('background', 'color0')
  const text = pick('foreground', 'color7', 'color15')
  if (surface === undefined || text === undefined) {
    return undefined
  }
  const isDark =
    colors.mode === 'light' ? false : colors.mode === 'dark' ? true : luminance(surface) < 0.5
  const or = (value: string | undefined, fallback: string) => value ?? fallback

  return {
    isDark,
    palette: {
      cyan: or(pick('accent', 'cyan', 'color6'), NEON_PALETTE.cyan),
      pink: or(pick('magenta', 'color5'), NEON_PALETTE.pink),
      green: or(pick('green', 'color2'), NEON_PALETTE.green),
      yellow: or(pick('yellow', 'color3'), NEON_PALETTE.yellow),
      orange: or(pick('orange', 'bright_yellow', 'yellow', 'color11', 'color3'), NEON_PALETTE.orange),
      purple: or(pick('blue', 'color4'), NEON_PALETTE.purple),
      red: or(pick('red', 'color1'), NEON_PALETTE.red),
      muted: or(pick('dark_foreground', 'color8'), NEON_PALETTE.muted),
      // Text on a bright fill: the dark one of the two.
      ink: isDark ? surface : text,
      surface,
      text,
    },
  }
}

/** `a` moved toward `b` by `t` (0..1), channel by channel. */
const mix = (a: string, b: string, t: number): string =>
  `#${[1, 3, 5]
    .map(i => {
      const x = parseInt(a.slice(i, i + 2), 16)
      const y = parseInt(b.slice(i, i + 2), 16)
      return Math.round(x + (y - x) * t)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`

// How far toward the background the muted text may go, the faintest first:
// the desktop refuses a theme whose muted text falls under its contrast floor.
const MUTED_STEPS = [0.5, 0.42, 0.34, 0.26, 0.18, 0.1]

const isRefusal = (problem: string) => problem.includes("won't paint")

/** The desktop and mobile look for a palette; the neon one when it fails. */
export const lookOf = (theme: ThemeInfo): ThemeSetArgs => {
  const p = theme.palette
  const mode = theme.isDark ? 'dark' : 'light'
  const label = theme.generation === '' ? 'Neon' : `Omarchy ${theme.name}`.trim()
  const attempt = (step: number) =>
    makeColors({
      label,
      only: mode,
      roles: { accent: p.cyan, danger: p.red, success: p.green, warning: p.yellow, pro: p.pink },
      [mode]: {
        gray: {
          anchors: {
            'surface-0': p.surface,
            'text-primary': p.text,
            'text-secondary': mix(p.text, p.surface, step / 2),
            'text-muted': mix(p.text, p.surface, step),
          },
        },
        git: { added: p.green, removed: p.red, modified: p.yellow, merged: p.purple },
      },
    })
  try {
    let best: ReturnType<typeof attempt> | undefined
    for (const step of MUTED_STEPS) {
      const made = attempt(step)
      const refused = made.problems.filter(isRefusal).length
      if (best === undefined || refused < best.problems.filter(isRefusal).length) {
        best = made
      }
      if (refused === 0) {
        break
      }
    }
    return best === undefined ? {} : { colors: best.theme }
  } catch {
    return theme.generation === '' ? {} : lookOf(NEON_THEME)
  }
}

let home: string | undefined

async function themeDir($: EngineInterface): Promise<string> {
  home ??= await $.env.get('HOME')
  return `${home}/${THEME_DIR}`
}

/** The generation of the theme Omarchy has on now; '' when there is none. */
export async function currentGeneration($: EngineInterface): Promise<string> {
  try {
    return (await $.fs.read(`${await themeDir($)}/theme.generation`)).trim()
  } catch {
    return ''
  }
}

/** The theme Omarchy has on now, or the neon one when it can't be read. */
export async function loadTheme($: EngineInterface, generation: string): Promise<ThemeInfo> {
  if (generation === '') {
    return NEON_THEME
  }
  try {
    const dir = await themeDir($)
    const made = paletteOf(parseColors(await $.fs.read(`${dir}/theme/colors.toml`)))
    if (made === undefined) {
      return NEON_THEME
    }
    const name = await $.fs.read(`${dir}/theme.name`).then(
      text => text.trim(),
      () => '',
    )
    return { generation, name, ...made }
  } catch {
    return NEON_THEME
  }
}
