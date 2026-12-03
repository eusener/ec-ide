// ui-kit.ts: as cores, os glifos e os pedaços de desenho comuns aos mods
// project-glance, claude-ide e claude-spec.
// Origem: claude-project-glance/mods/project-glance/hooks/ui-kit.ts. As cópias em claude-ide e
// claude-spec são idênticas byte a byte (o release de cada um confere);
// edite só a origem e copie.

/**
 * Os papéis de cor. Os nomes (`claude`, `subtle`…) são do tema do Claude Code,
 * e os três hex são os acentos da faixa do glance.
 */
export const TONE = {
  /** Identidade, cursor, aba ativa. */
  brand: 'claude',
  /** Réguas, metadados, texto secundário. */
  dim: 'subtle',
  /** Texto comum. */
  fg: 'text',
  /** Texto sobre um fundo `brand`. */
  onBrand: 'inverseText',
  /** Pronto, limpo, sucesso. */
  ok: 'success',
  /** Pendente, modificado, atenção. */
  warn: 'warning',
  /** Falha, conflito, bloqueado. */
  bad: 'error',
  /** Git e branch. */
  git: '#c084fc',
  /** Commits, links, dependências. */
  link: '#60a5fa',
  /** Stack, revisão, avisos neutros. */
  note: '#f59e0b',
} as const

export type ToneName = keyof typeof TONE

/** Glifos usados por mais de um mod. Os Nerd Font vão como escapes. */
export const ICON = {
  refresh: '\u{f021}',
  check: '\u{f00c}',
  dot: '\u{f111}',
  warn: '\u{f071}',
  spin: '\u{f110}',
  folder: '\u{f07b}',
  file: '\u{f15b}',
  git: '\u{e725}',
  plus: '\u{f067}',
  back: '\u{f060}',
  edit: '\u{f044}',
  cross: '\u{f00d}',
  lock: '\u{f023}',
  link: '\u{f0c1}',
  identity: '◆',
  branch: '±',
  stack: '◈',
  commit: '◔',
  remote: '⌂',
} as const

/** Um pedaço de texto com o seu estilo: cada mod o desenha com o seu `Text`. */
export type Seg = {
  text: string
  color?: string
  backgroundColor?: string
  bold?: boolean
}

/**
 * A régua de título: `── nome v1.2.3 ─────`, até `width` colunas. `reserve`
 * deixa colunas livres no fim para o que vai à direita (chip, botões).
 */
export const rule = (label: string, version: string, width: number, reserve = 0): Seg[] => {
  const head: Seg[] = [
    { text: '──', color: TONE.dim },
    { text: ` ${label} `, color: TONE.brand },
    ...(version === '' ? [] : [{ text: `v${version} `, color: TONE.dim }]),
  ]
  const used = head.reduce((sum, seg) => sum + seg.text.length, 0)

  return [...head, { text: '─'.repeat(Math.max(0, width - reserve - used)), color: TONE.dim }]
}

/** Uma etiqueta em destaque: `CODE · spec`. */
export const chip = (text: string): Seg => ({
  text: ` ${text} `,
  color: TONE.onBrand,
  backgroundColor: TONE.brand,
  bold: true,
})

/** O rótulo de uma aba: o número da posição e o nome; a ativa em destaque. */
export const tabLabel = (position: number, label: string, isActive: boolean): Seg =>
  isActive
    ? { text: ` ${position} ${label} `, color: TONE.onBrand, backgroundColor: TONE.brand, bold: true }
    : { text: `${position} ${label}`, color: TONE.dim }

/** As colunas que os pedaços ocupam. */
export const segWidth = (segs: readonly Seg[]): number =>
  segs.reduce((sum, seg) => sum + seg.text.length, 0)

// ── Modo dos painéis (NORMAL / CODE / INSERT) ────────────────────────────────
// Cada painel (ide, spec) grava o seu modo num arquivo pequeno por sessão; a
// faixa do glance lê os arquivos para mostrar o chip. Ver design da change
// unify-mods-ui-modal-keys, decisão 5.

export type ModeName = 'normal' | 'code' | 'insert'

/** Os painéis que publicam modo. */
export const MODE_MODS = ['ide', 'spec'] as const

/** Sem renovação há mais que isto, o arquivo conta como `normal`. */
export const MODE_STALE_MS = 60_000

/** De quanto em quanto tempo um painel fora de `normal` renova o arquivo. */
export const MODE_BEAT_MS = 20_000

/** A pasta dos arquivos de modo da sessão. */
export const modeDir = (runtimeDir: string | undefined, sessionId: string): string =>
  `${runtimeDir === undefined || runtimeDir === '' ? '/tmp' : runtimeDir}/claude-mods/${sessionId}`

/** O conteúdo do arquivo: uma linha JSON. */
export const modeText = (mode: ModeName, at: number): string => `${JSON.stringify({ mode, at })}\n`

/** O modo que um arquivo diz, ou `normal` quando ausente, inválido ou velho. */
export const parseMode = (text: string | undefined, now: number): { mode: ModeName; at: number } => {
  const normal = { mode: 'normal' as const, at: 0 }

  if (text === undefined) {
    return normal
  }
  try {
    const told: unknown = JSON.parse(text)
    const mode = (told as { mode?: unknown }).mode
    const at = (told as { at?: unknown }).at

    if ((mode !== 'code' && mode !== 'insert') || typeof at !== 'number' || now - at > MODE_STALE_MS) {
      return normal
    }

    return { mode, at }
  } catch {
    return normal
  }
}

/** O painel fora de `normal` mais recente, ou nenhum. */
export const activeMode = (
  told: readonly { mod: string; text: string | undefined }[],
  now: number,
): { mod: string; mode: Exclude<ModeName, 'normal'> } | null => {
  let best: { mod: string; mode: Exclude<ModeName, 'normal'>; at: number } | null = null

  for (const { mod, text } of told) {
    const parsed = parseMode(text, now)

    if (parsed.mode !== 'normal' && (best === null || parsed.at > best.at)) {
      best = { mod, mode: parsed.mode, at: parsed.at }
    }
  }

  return best === null ? null : { mod: best.mod, mode: best.mode }
}

/** O texto do chip e da status line: `CODE · spec`. */
export const modeLabel = (mod: string, mode: Exclude<ModeName, 'normal'>): string =>
  `${mode.toUpperCase()} · ${mod}`

// ── Dados do projeto (project-glance → aba Projeto do claude-ide) ───────────
// O glance grava o que leu do projeto neste arquivo, na pasta de modo da
// sessão, a cada atualização; a aba Projeto do ide o lê. Uma linha JSON com
// os campos de `Glance` (types do glance) e `at`, o instante da gravação.

/** O nome do arquivo, dentro de `modeDir(...)`. */
export const GLANCE_FILE = 'project.json'
