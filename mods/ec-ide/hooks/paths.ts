// paths.ts: path and text helpers, with no engine.
export const basename = (path: string): string => path.split('/').filter(Boolean).pop() ?? path
export const dirname = (path: string): string => path.split('/').slice(0, -1).join('/')
export const join = (root: string, rest: string): string => (rest === '' ? root : `${root}/${rest}`)
export const shellQuote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`
export const firstLine = (text: string): string => text.trim().split('\n')[0] ?? ''
