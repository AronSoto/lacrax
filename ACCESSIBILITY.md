# Accessibility

Lacrax asks people to read, decide and answer, so it has to work for whoever uses the keyboard alone, needs more contrast or cannot stand things that move. This file says what works today, what we know is missing, and how to tell us about a barrier.

## What works today

Checked in the interface of Lacrax with sample data, in both themes.

- **The keyboard is enough** to go through your tasks and agents, read them, decide and write. Tab goes through every control, and the one you are on has a visible outline.
  - The arrow keys walk the tabs, the menus and the effort in one of them, the search, the menu next to the clock and the edges that resize a panel.
  - Ctrl+K searches, Ctrl+N starts a new chat, Ctrl+B folds the sidebar and Ctrl+, opens the settings. The menu key, or Shift+F10, opens what can be done with the agent, project, task or chat that has the focus. Escape closes a dialog, a menu or the panel on the right, one step at a time, and the focus goes back to what opened it.
- **No single key allows or denies.** Letting an agent act takes reaching its button and pressing it. After a decision, Lacrax ignores the next press for a moment, so that a double one never decides what comes after. A click on something that has just appeared or moved does not count either: with the keyboard, it does.
- **Ctrl and + makes everything larger**, Ctrl and - smaller, and Ctrl and 0 takes it back to its size.
- **Text has a contrast of at least 4.5:1**, in the light and the dark theme.
- **A color never says something on its own.** The state of a task is always written next to it.
- **Every control has a name** for assistive technology, and the page says which language it is in, so that a screen reader can choose its voice.
- **Each part of a conversation starts with a heading** that says whose it is: yours, or of the agent or the AI that does the task.
- **With animations turned off in Windows**, nothing slides, what is loading does not pulse, and the spheres of the AIs and the faces of the agents stay still. The drawings that explain what an agent is are shown finished, and with animations each one moves once. What they show is written next to them. The cover fades when Lacrax opens, and the circle that says something is loading keeps turning, slower.

## Known limitations

- **It has not been tested with a screen reader.** Some parts may be announced poorly or not at all, such as what an agent writes while it works.
- **It has not been tested** with its zoom or Windows at 200 %, with larger text or with a contrast theme.
- **No formal evaluation.** Nobody has evaluated Lacrax against WCAG with a stated scope and method, so we make no claim of conformance.

## Reporting a barrier

Open an issue with the [accessibility report](https://github.com/Lacraxx/lacrax/issues/new?template=accessibility.yml) form. Tell us what you were trying to do and what happened. You never need to send screenshots or recordings, and you never need to tell us about a disability.

One person maintains Lacrax. We do not promise a date, but a barrier that keeps someone from deciding what an agent does counts as a serious bug.

## For contributors

A change to the interface works with the keyboard alone, says in words whatever it says with a color, and takes its colors from `src/styles/tokens.css`, which keeps the contrast in both themes.

## This statement

Last reviewed on 2026-12-26, before the first public version. Suggestions are welcome as an issue.
