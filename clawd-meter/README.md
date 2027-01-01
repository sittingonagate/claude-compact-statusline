# clawd-meter

A Claude Code mod that puts a small pixel-art mascot, a fan-made take on the orange
Claude mascot, in the bottom right corner of a terminal conversation, or beside a row of dials
over the message box in the desktop app. His expression follows how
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
- **In the desktop app** (Code tab) he stands on the message box at the right end of
  [a strip](#the-strip), moving: each mood has its own habits.
- **On a short terminal** (under 24 rows, such as a phone with its keyboard up) he steps out,
  and the status line folds from its box to one row with his face on it.

He needs Claude Code 2.1.331 or later, and in a terminal, fullscreen rendering (`/tui fullscreen`).

## The strip

The desktop app has no status line, so there the numbers are dials over the message box:

| Dial | Ring | Small print |
|---|---|---|
| **context** | How full the window is, in the mood's color. The white mark is the wrap point. | Tokens in the window |
| **cache** | How long the conversation stays cheap to carry on: full when just used, draining until it goes cold. Amber near the end. | The cache's lifetime, `1h` or `5m`; once cold, the tokens the next message has to store again |
| **5h**, **week** | How much of the plan's limit is used. Amber from 60%, red from 85%. | Time until it resets |

A cold cache is grey under 150k tokens, where it hardly matters, and a full red ring above that.
The two limits appear once Claude Code has a reading for them, so not without a subscription.
The figures are Claude Code's own, and reading them costs nothing. Before the first reply there is
no figure for the context yet, so the dial shows an estimate of what is already loaded, such as `~8%`.

Between the dials and the mascot:

- **Claude's suggested prompt**, the grey one in the empty message box, is held here when you start
  typing and it disappears. Press it to add it to the end of what you wrote, on a line of its own, or
  on the same line if you left a space there. It stays until you use it or the next one comes.
- **The deck**: up to six slash commands as buttons, set with `/crab deck brief wrap-up`. Pressing
  one puts the command in front of what you wrote.
- **Your plugins**, listed when nothing is suggested. One that failed to load says so.

None of these buttons sends anything: you still press Enter. They make way while he or the uncle is talking.

On a narrow window everything shrinks to fit, and the dials make way while the uncle is in.
Claude Code's types offer the same spot to the mobile app and VS Code, so the strip is drawn
there too if they ask for it. Neither has been tried yet.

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
or the context dial in the desktop app.

## Commands

| Command | Does |
|---|---|
| `/crab` | Hides him, or brings him back. Remembered across sessions; hidden, he doesn't nudge. |
| `/crab sharp`, `coasting`, `foggy`, `cooked`, `dumb` | Shows that mood for a few seconds |
| `/crab uncle` | Calls the uncle in. With nothing wrong he brushes you off, sometimes without coming all the way in; past the wrap point he means it. |
| `/crab dials` | Hides the dials in the apps, or brings them back. Remembered too. |
| `/crab deck <names>` | Puts those commands on the strip as buttons, in that order. The last part of a plugin's command is enough: `wrap-up` for `/wrap-up:wrap-up`. `/crab deck` lists them, `/crab deck off` clears them. |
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
| `CLAWD_METER_MOTION` | `1` | `0`: he holds still in the apps |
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
- **Other terminals:** a 12x8 sprite drawn as half-block cells.
- **The apps:** the 24x16 sprite as an SVG that plays by itself, so the conversation is not redrawn
  for every blink. The uncle's whole visit is one such picture.

## Editing the art

The sprites are drawn in code in `tools/make_sprites.py` (standard library only). Change them
there and run `python3 tools/make_sprites.py`. That rebuilds `assets/*.png`, `assets/preview.png`
and `hooks/sprites.ts`. What he and the uncle say, and the uncle's walk, are in `hooks/scenes.ts`. The dials and how he moves in the apps are in `hooks/strip.ts`, the words of the panel between them in `hooks/panel.ts`.

Tests: `claude plugin test` in this folder.

## Credits

The segmented dials, and playing each animation as one self-running SVG, come from
[fynn-mods](https://github.com/FynnXland/fynn-mods) by Fynn Hansen (MIT). If you want many more
gauges, or a far busier mascot, go there. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## License

MIT. Fan art; not affiliated with Anthropic.
