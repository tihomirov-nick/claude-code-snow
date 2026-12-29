# Claude Code Snow

Dotted snow behind the chat in the Claude desktop app (Code tab). It reacts to your cursor, piles up while nothing runs, and now and then something happens by itself.

## Install

```bash
claude plugin install snow-dots --marketplace tihomirov-nick/claude-code-snow
```

Then open a new session.

## What it does

- **Cursor.** Move it and the snow is swept along. Hold it still and flakes gather round it in a slow ring.
- **Drifts.** They start to grow ten minutes after Claude's last reply. Dig them with the cursor. What you dig stays dug for a good while. They melt when Claude gets back to work.
- **Events by chance**, every 4 to 12 minutes: heavy snowfall, a whirlwind, a squall, a falling star or a storm.
- **Events by the clock.** A storm on the hour, a snowfall at half past.
- **A falling star** when Claude finishes a turn that took more than two minutes.
- **Sweep the storm.** The cursor clears a path through it.
- **A storm** if the cursor has not moved for five minutes and nothing runs.
- Snow is dimmed behind the text, so replies stay readable. It follows light and dark mode and rests under Reduce Motion.

## Commands

| Command | What happens |
| --- | --- |
| `/snow on`, `/snow off` | Turn the snow on or off, in new sessions too |
| `/snow events on`, `/snow events off` | Random and hourly events |
| `/snow storm`, `snowfall`, `whirl`, `squall`, `star` | Call one now |
| `/snow random` | Call any of them |
| `/snow drifts` | Grow the drifts in 15 seconds |

## Good to know

- It draws in the desktop app only. The terminal shows nothing.
- It sends nothing anywhere. It stores two settings: snow on or off, events on or off.
- The plugin can't see your keyboard, so a storm may start while you type without moving the cursor.

Inspired by the holiday snow Anthropic hid in Claude in December 2026. This is an independent plugin with its own code, not made or endorsed by Anthropic.

## License

MIT
