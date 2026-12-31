/** Context window fill, 0 to 100, of the model's whole window. */
export type ContextPercent = number

declare module 'claude-code' {
  interface PluginState {
    'clawd-meter': {
      percent: ContextPercent
      /** Tokens in the window; 0 until a response reports them. */
      tokens: number
      /** The highest wrap-up threshold already announced in this conversation. */
      nudged: number
    }
  }
}
