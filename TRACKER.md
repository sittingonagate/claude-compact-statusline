---
name: "Compact status line and clawd-meter"
created: 2026-11-14
updated: 2026-12-10
status: done
last:
  - "clawd-meter: the speech bubble's buttons sit in a row under it (2026-11-14)"
  - "clawd-meter merged into this repo; both install as plugins with one line each (2026-11-14)"
  - "The status line fills a wide terminal and follows the Omarchy theme (2026-11-14)"
next:
  - "Finished and in use. Fix what turns up"
blockers: none
---

> This file is internal project tracking. The repo does not need it to
> work; please disregard it.

<!-- Current state only, never a log. At the end of a work session, rewrite
last / next / blockers and set `updated` to today. Status is one of:
active, paused, blocked, idea, done. Put double quotes around any line that
contains a colon. Free notes go below. -->

To ship a change: raise the version in the `plugin.json` of each plugin it touches (the root and
`clawd-meter/`), commit, push, then update the plugins.
