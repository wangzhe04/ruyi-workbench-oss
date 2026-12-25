# Pull request for claude/w34-chat-pictures (workbench, onto int/3.3 d18541db5)

**Title:** Pictures in the chat: the Scan text component reads them, and Ruyi says who read the words

**Text:**

**What changes for people**
- If the thread's model cannot see, Scan text reads a pasted picture and deletes the words once Ruyi has them.
- The attachment says who read the words, that there are none, or that nobody could read them. The model is told too.
- Windows reads instead if the component is missing or busy with another scan.
- It works without scan-text 0.2.0: then Windows reads as before.

**Measured**
- On drawn office pages the component got 868 of 875 figures right, Windows 60 %.
- Real page, real component: usually 5 to 9 s a picture with the processor at 100 %, once 25 s. The text was complete each time. Eight fresh starts in a row were right.

**Tests:** unit tests, gates, vision-loop and steward-attachments-search passed. `privacy-channels.e2e` stops at its own 5 s limit on the fully loaded computer, also without these changes; it was green earlier the same day.

**Not tested or not changed**
- Nobody else has read the last corrections (e30d68029 and 8fd80327b, a comment); they have tests.
- Other components can still be missing from the model's tools right after a start.

Merging into int/3.3 conflicts only in generated counts (`facts.json` and the number of unit suites in `README.md` and `README_EN.md`): run `node dev-harness/facts-generate.js` and correct the two numbers.

Please squash when merging.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
