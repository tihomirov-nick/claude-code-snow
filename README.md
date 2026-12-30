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
- **Storms build up.** The same flakes pick up speed and size for seven seconds and more join them. The storm blows for ten seconds, then calms down the way it came. The cursor clears a path through it.
- **How much snow** is up to you, from 1 to 5. Every event starts from that level.
- **Trimmings**, all off until you ask: a tree beside the message box, a string of lights along the top, fireworks.
- **A storm** if the cursor has not moved for five minutes and nothing runs.
- Snow is dimmed behind the text, so replies stay readable. It follows light and dark mode and rests under Reduce Motion.

## Commands

| Command | What happens |
| --- | --- |
| `/snow on`, `/snow off` | Turn the snow on or off, in new sessions too |
| `/snow level 1` to `/snow level 5` | How much snow falls. 3 is the usual |
| `/snow more`, `/snow less` | One level up or down |
| `/snow tree on`, `/snow tree off` | A dotted tree in the bottom right corner. A little snow settles on it |
| `/snow lights on`, `/snow lights off` | A string of lights along the top edge |
| `/snow fireworks` | One round now |
| `/snow fireworks on`, `/snow fireworks off` | A round about every minute |
| `/snow events on`, `/snow events off` | Random and hourly events |
| `/snow storm`, `snowfall`, `whirl`, `squall`, `star` | Call one now. Called again, it goes on from where it is |
| `/snow random` | Call any of them |
| `/snow drifts` | Grow the drifts in 15 seconds |

## Good to know

- It draws in the desktop app only. The terminal shows nothing.
- It sends nothing anywhere. It stores your settings on your computer: snow on or off, events on or off, the level and the trimmings. An open session keeps its own, a new one reads the last.
- The tree needs a free margin of about 80 points to the right of the message box. In a narrower window it waits until there is room.
- Under Reduce Motion the snow is a still picture without the trimmings.
- The plugin can't see your keyboard, so a storm may start while you type without moving the cursor.

Inspired by the holiday snow Anthropic hid in Claude in December 2026. This is an independent plugin with its own code, not made or endorsed by Anthropic.

## Tests

```bash
claude plugin test plugins/snow-dots
npm install --no-save typescript && node --test tests/
```

The second plays the shader on the CPU and checks that no flake goes missing in a storm. It takes a few minutes.

## License

MIT
