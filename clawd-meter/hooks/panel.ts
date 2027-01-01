// The middle of the strip: Claude's suggested prompt, held while you type, and a deck of
// slash commands. Pure text work, no `$`. Nothing here ever sends a message.

export type Card = { label: string; command: string }

export const DECK_MAX = 6

/** `text` on one line, cut to `cells` characters. */
export function clip(text: string, cells: number): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length <= cells ? line : `${line.slice(0, Math.max(1, cells - 1)).trimEnd()}…`
}

/** What goes between a draft and the prompt added after it: its own line, unless left mid-sentence. */
export const seam = (draft: string) => (!draft || /\s$/.test(draft) ? '' : '\n')

/** A draft with `command` in front, in place of any slash command already there. */
export const played = (command: string, draft: string) => `/${command} ${draft.replace(/^\s*\/[\w:-]+(?=\s|$)/, '').trimStart()}`

/** Whether a sent message used the suggestion, so it need not be held any longer. */
export const uses = (sent: string, held: string) => sent.replace(/\s+/g, ' ').includes(held.replace(/\s+/g, ' ').trim())

/**
 * The cards named in `words`, and the names nothing answers to. A plugin's skill is listed as
 * `plugin:skill`; the last part is enough to name it, and is what its button says.
 */
export function deal(words: readonly string[], commands: readonly string[]): { cards: Card[]; unknown: string[] } {
  const cards: Card[] = []
  const unknown: string[] = []
  for (const word of words.map(w => w.replace(/^\//, '')).filter(Boolean)) {
    const command = commands.find(c => c === word) ?? commands.find(c => c.split(':').at(-1) === word)
    if (!command) unknown.push(word)
    else if (!cards.some(c => c.command === command)) cards.push({ label: `/${command.split(':').at(-1)}`, command })
  }
  return { cards, unknown }
}

/** The plugins that are on, a broken one marked. What ships with Claude Code is left out. */
export const equipped = (plugins: readonly { name: string; scope: string; state: string }[] = []) =>
  plugins.filter(p => p.scope !== 'builtin' && p.state !== 'disabled').map(p => (p.state === 'failed' ? `${p.name} (failed)` : p.name))
