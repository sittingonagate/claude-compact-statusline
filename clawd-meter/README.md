# clawd-meter

A Claude Code mod that puts a small pixel-art mascot, a fan-made take on the orange
Claude mascot, in the bottom right corner of the conversation. His expression follows how
full the context window is, on the same scale as the [compact status line](../):

| Context used | Mood     |
|-------------:|----------|
| under 40%    | sharp    |
| 40 to 60%    | coasting |
| 60 to 75%    | foggy    |
| 75 to 90%    | cooked   |
| 90% and up   | dumb     |

![the five moods](assets/preview.png)

## Where he stands

- **In a terminal** he floats over the last lines of the conversation, 12 columns by 4 rows,
  and takes no room of his own: text runs behind him and nothing moves.
- **In the desktop app** (Code tab) he stands in the empty margin beside the message box, with
  the percentage and token count under him. With no margin to spare he floats, as in a terminal.
- **On a short terminal** (under 24 rows, such as a phone with its keyboard up) he steps out,
  and the status line folds from its box to one row with his face on it.

He needs Claude Code 2.1.331 or later, and in a terminal, fullscreen rendering (`/tui fullscreen`).

## The uncle

When a turn ends with the context past **33%**, the `dumb` mascot stumbles in from the left,
stares at the resident one for a while, tells him to wrap up before he ends up the same way, and stumbles off. He is back,
less patient, at 60% and 75%. At 90% the resident *is* him, and says so himself. Each happens
once per conversation, and a fresh context starts the count again. On a short terminal he barges
into the status line instead.

**He won't tell you the percentage, and that is not a bug.** Called while everything is fine, he
can't be bothered to look: you get a brushoff and no number. He starts reading it out ten points
short of the first nudge, so from 23% with the default of 33%. At a flat 0% he makes an
exception, because he is offended. For the real figure at any time, look at the status line,
or under the mascot in the desktop app.

## Commands

| Command | Does |
|---|---|
| `/crab` | Hides him, or brings him back. Remembered across sessions; hidden, he doesn't nudge. |
| `/crab sharp`, `coasting`, `foggy`, `cooked`, `dumb` | Shows that mood for a few seconds |
| `/crab uncle` | Calls the uncle in. With nothing wrong he brushes you off, sometimes without coming all the way in; past the wrap point he means it. |
| `/crab room` | Says how much room he is given, for when something does not show |
| `/ask <question>` | A side question while Claude keeps working, answered in the conversation. It forks the session at low effort and counts toward your usage. |

Nothing else here calls a model. For a watcher that points out what you may have missed, turn on
Claude Code's own "You should know" in `/plugin`.

## Options

Environment variables, set in the `env` block of `~/.claude/settings.json`:

| Variable | Default | Effect |
|---|---:|---|
| `CLAWD_METER_WRAP` | `33` | Percent of context at which to nudge first; `0` turns nudges off |
| `CLAWD_METER_UNCLE` | `1` | `0`: the mascot nudges in a plain speech bubble, no uncle |
| `CLAWD_METER_SHORT_ROWS` | `24` | Rows under which he steps out; keep it the same as `PHONE_SL_SHORT_ROWS` |
| `CLAWD_METER_MODE` | auto | `image` or `cells` to force a renderer |

## Install

clawd-meter lives in the [claude-compact-statusline](../) marketplace and depends on the
status line, which it installs too. At the prompt of a Claude Code terminal session:

```
/plugin install clawd-meter --marketplace sittingonagate/claude-compact-statusline
```

Answer `y` to add the marketplace, then pick a scope (user is first).

## Rendering

- **Ghostty and kitty** (`TERM` contains `ghostty` or `kitty`): a real PNG, the 24x16 sprite.
- **Everything else, the desktop app included:** a 12x8 sprite drawn as half-block cells.

## Editing the art

The sprites are drawn in code in `tools/make_sprites.py` (standard library only). Change them
there and run `python3 tools/make_sprites.py`. That rebuilds `assets/*.png`, `assets/preview.png`
and `hooks/sprites.ts`. What he and the uncle say, and the uncle's walk, are in `hooks/scenes.ts`.

Tests: `claude plugin test` in this folder.

## License

MIT. Fan art; not affiliated with Anthropic.
