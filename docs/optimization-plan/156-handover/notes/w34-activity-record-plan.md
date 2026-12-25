# 3.4: the activity record - what a person will see

Second version, 25 December 2026, session of claude/w34-activity-record. An independent agent read the first one against the code (93ad40681)
and showed that four of its claims were not true; they are corrected here. The very first attempt stands on claude/w34-activity-record-first
and is not for merging: it hid things a person had allowed, named the wrong person and showed a sample.

**What stands above the list:** "Who started what, what was allowed and by whom, and what was put in, taken out or taken back - as far as Ruyi
can see it. The record begins with version 3.4. Entries are kept for at least N days." (N is "keep logs", 7 to 365, 30 at first.)

## What a line says

Time - who - what - in which thread; a click opens the thread. *Who* is: you; you, by an earlier choice; the steward; a scheduled task; Ruyi by
itself; another thread; nobody (the time ran out, or the turn ended first).

1. **Every turn of every thread, all three engines** (own models, Claude Code, Kimi Code): who started it, how it ended, and
   - *what it used that can change something:* "commands (4), the desktop (2), connectors (3), file tools (5), others (1)". These are calls,
     also those that failed or were refused. "Only read and answered" stands there only if every tool is known to do no more than read.
   - *what was seen:* "While it worked, at least 3 files in its folder changed."
   - No end was written (Ruyi was closed or broke off): "Began at 14:02 and was cut off. What it did until then is not known here."
   - The steward's own turns are listed only through what the steward did (6).
2. **Every request and question, when it is settled,** from the book of decisions that exists: allowed, refused, answered, approved, declined,
   run out, withdrawn - and by whom. With the kind of action ("run a command"), never its text.
3. **Every change of what is allowed:** permission and desktop of a thread, "always allow this tool", work outside the folder, the list of work
   folders, a pass ("until 15:30") and taking it back, the default for new threads, a thread handed to the steward or taken back, the steward
   on or off, privacy protection on or off, a scheduled task made, changed, switched off or deleted, access of another program to Ruyi's tools.
4. **What was put in or taken out:** connectors (also those Ruyi takes over by itself at the start), skills, an update, a backup or restore,
   data moved or taken over.
5. **What was taken back or thrown away:** files of a turn put back, a conversation rewound, a thread deleted (several at once: one line with
   the number), the work of a helper put into the project or thrown away.
6. **What the steward did:** every action it took, from the one place all of them pass, with "you asked for it" where that is so.
7. **A crew:** when it began and ended, with the number of its steps, and who stopped it.

## What is not known, and stands behind "What is in here, and what is not" above the list

- What a command did: only that commands were used. The same for connectors and for what Claude Code and Kimi do without telling.
- Files that a command removed or changed outside the folder of the thread. Changes you made yourself in that folder at the same time are counted
  with the others.
- The tools of a crew's steps, and of helpers that Claude Code or Kimi start inside themselves.
- "Not every action was asked about. It may follow from a right given earlier, also before this record began, or from the settings of Claude
  Code or Kimi itself."
- Turns that never started. The last seconds before a crash or a power cut.
- What other programs write with Ruyi's file tools (giving and taking their access is in the record).

## What never goes in

Words of a conversation, commands, addresses, names, paths or contents of files, titles (the name of a thread is looked up when the list is
shown; a deleted one is "a deleted thread"), keys, answers. Names of connectors, skills and Ruyi's tools do go in; a free title of a Kimi tool
does not ("a tool of Kimi").

## How it is made

- **In the log that exists**, no new store, no new setting, no new route. An entry of the record is one of its own, small, written by one
  function `recordAct(by, what, facts)` with a mark (`rec`) and only the facts named in one table: anything else is dropped there, so an entry
  cannot carry a path by accident. The old entries stay as they are, behind "Technical entries".
- **Turns:** begin and end are written in `10b` / `10`, also when the engine never came to its own end. Tools are put into classes by one table for the
  names of all three engines; a name that is not in it counts as "others".
- **Decisions:** in `02`, at the three places where one is settled. Five cases that name the wrong person today are put right for the record.
- **The list:** newest first, day by day, "Older" goes on from there; a day that cannot be read is one line, not an error. The list of the desktop
  component stays apart, behind the choice of the source.
- **Tests that keep it true:** every kind in the table has words in both languages; every tool of the program has a class; a run with marked words
  in message, command, path, key and answer, and none of them in the record; each case of "who" from the review; a turn cut off.
- Size, without texts and tests: about 250 lines in the server, 120 on the page. 01m to 01s, 13y and work-data are not touched.

## Left out on purpose

Reading and looking, prices and tokens (page "Usage"), a search, an export, and any number that would be a guess: changed files as a plain
number, commands that succeeded, things sent out.

## As built (claude/w34-activity-record)

The same plan, with these differences:

- A turn is written as "Began a turn, and it was stopped. You stopped it.": the name in front is the one who began it, and who or what stopped
  it (you, the steward, its time, Ruyi closing, the page gone, the next message) stands in the text. For a turn that failed or was stopped it
  says "It had used nothing that can change something" and never "It only read".
- Helpers are a class of their own next to commands, desktop, connectors and file tools.
- Added after the review: a thread moved to another folder, its skills, a model service (added, removed, its address or key changed), components
  of the toolbox, which browser Ruyi uses, settings of other programs changed in the migration centre, an old Ruyi put into the recycle bin,
  "You chose not to be asked again in this thread".
- Your own conversation with the steward is not in the list, and the text above the list says so. What the steward does is.
- The page has one choice instead of two: "What was done" (opens first), "Technical entries", "Actions of the desktop component". "All
  sources" is gone.
- `mutateConfig` turned out to be the one place that every change of the settings passes, so the rights, connectors, skills, folders and services
  are recorded there, with the one who wanted it given by the caller.

Open, for a decision: in the simple mode the tab "Record" is hidden (as before) and is only reached by the small link on the page "AI work".
For a page that is now meant for everybody it should be shown there as well (one line of CSS, a test that pins it).
