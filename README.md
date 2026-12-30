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
- **Storms build up.** Snow keeps falling while a storm thickens over it for seven seconds, in banks and streaks. It blows for ten seconds, then thins out the way it came. The cursor clears a path through it.
- **How much snow** is up to you, from 1 to 5. Every event starts from that level.
- **Trimmings**, all off until you ask: a tree beside the message box, a string of lights under the top bar, fireworks.
- **The tree lights up as you work.** Each day it starts dark. Every turn Claude finishes lights one lamp, and a turn over two minutes lights a larger one. At 40 turns the star on top comes on.
- **New Year.** At midnight on January 1, your local time, fireworks go up for two minutes, then a round now and then until a quarter past. Open the app a few minutes late and you still get them.
- **Just ask.** "Put up the tree", "a bit more snow", "launch the fireworks", in any language.
- **A storm** if the cursor has not moved for five minutes and nothing runs.
- Snow is dimmed behind the text, so replies stay readable. It follows light and dark mode and rests under Reduce Motion.

## Commands

| Command | What happens |
| --- | --- |
| `/snow on`, `/snow off` | Turn the snow on or off, in new sessions too |
| `/snow level 1` to `/snow level 5` | How much snow falls. 3 is the usual |
| `/snow more`, `/snow less` | One level up or down |
| `/snow tree on`, `/snow tree off` | A dotted tree in the bottom right corner. A little snow settles on it |
| `/snow tree` | How many lamps are lit today |
| `/snow lights on`, `/snow lights off` | A string of lights under the top bar |
| `/snow lights lower`, `/snow lights higher` | Move the string, if the bar covers it or it is too close to the text |
| `/snow party on`, `/snow party off` | The tree, the lights and snow at level 4. Off brings back what you had |
| `/snow midnight` | The New Year fireworks now |
| `/snow fireworks` | One round now |
| `/snow fireworks on`, `/snow fireworks off` | A round about every minute |
| `/snow events on`, `/snow events off` | Random and hourly events, and the New Year fireworks |
| `/snow storm`, `snowfall`, `whirl`, `squall`, `star` | Call one now. Called again, it goes on from where it is |
| `/snow random` | Call any of them |
| `/snow drifts` | Grow the drifts in 15 seconds |

## Good to know

- It draws in the desktop app only. The terminal shows nothing.
- It sends nothing anywhere. It stores your settings on your computer, and for the tree the date with two numbers: turns finished today and how many of them were long. An open session keeps its own, a new one reads the last.
- **What the tree counts.** Turns Claude finished with an answer, in every session on this computer that has the plugin, the terminal and scheduled sessions included. It counts even while the tree is off. Turns you stopped and turns that failed do not count, nor do subagents. It never reads or keeps what a chat says. It measures how often Claude answered, not how much you got done.
- **Asking in words** goes through one small tool that changes the snow alone. Depending on your permission mode, the app asks before Claude uses it. In the terminal it only answers that the snow lives in the desktop app.
- A show that has begun runs to its end. `/snow off` stops it.
- The tree needs a free margin of about 80 points to the right of the message box. In a narrower window it waits until there is room.
- Under Reduce Motion the snow is a still picture without the trimmings, and there are no fireworks.
- The plugin can't see your keyboard, so a storm may start while you type without moving the cursor.

Inspired by the holiday snow Anthropic hid in Claude in December 2026. This is an independent plugin with its own code, not made or endorsed by Anthropic.

## Tests

```bash
claude plugin test plugins/snow-dots
npm install --no-save typescript@5 && node --test tests/
```

The second plays the shader on the CPU. It checks that no flake goes missing in a storm and that no storm ripples more than that of 1.0.2. It takes ten minutes or more.

## License

MIT
