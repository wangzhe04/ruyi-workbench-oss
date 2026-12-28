## Ruyi 3.5.0

Release notes: `docs/release-notes/v3.5.0.md`.

**New**
- A new look to try in Settings, General, Appearance. It is off by default, and the old one stays. The conversation is in the middle, steps and results are a click away on the right.
- Works: what a conversation makes has names and versions, up to three versions side by side, and words that go to the version that is open.
- Connecting the first service: one box takes the instructions of a service or a company, and a real question tests the connection.
- Approvals say what will happen and whether it can be undone; a file that changed while the person decided stops the action. Undo leaves uncertain changes of commands for a person to look at.
- Memory by project, with rename, merge, separate and delete.
- The desktop component is now called Ruyi Computer Control (1.10.0).

**Gone**
- The old storage layer. Data of 3.4.0 is read as before.
- Claude Code is offered only to those who use it already or turn it on.

**Checks**
- Product commit `@@P@@`: full regression on GitHub (@@REG@@).
- Slim and Full were built from it, compared with the source file by file, and passed the package acceptance (@@QA@@ checks) and both smokes; the acceptance was repeated with data made by the published 3.4.0.
- The conversation search changed in three files. The 700 sealed questions of the 3.3.0 test were asked once more on this package: the same result for every one.

**Known limit:** the first measure of the conversation search (SR2) is still missed; SR2-groups stands in its place, as since 3.3.0.

**Not tested:** two real screens, a freshly installed Windows, NVIDIA cards, paid services. Whether a person has pressed the stop key in a real program: see the release page.

Please merge with a merge commit: the evidence names the product commit.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
