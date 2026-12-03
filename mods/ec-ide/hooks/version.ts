// version.ts: the plugin's version, as its manifest states it.
import type { EngineInterface } from 'claude-code'

type Engine = EngineInterface

// The manifest's version, read once per load: a release rewrites the manifest
// and reloads the module, so the header never shows a stale one.
let versionRead: Promise<string> | undefined

export function readVersion($: Engine): Promise<string> {
  versionRead ??= (async () => {
    try {
      const manifest: unknown = JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`))
      const stated = (manifest as { version?: unknown }).version

      return typeof stated === 'string' ? stated : ''
    } catch {
      return ''
    }
  })()

  return versionRead
}
