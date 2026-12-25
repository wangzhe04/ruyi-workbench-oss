# Pull request for claude/w34-scan-copy (workbench, onto int/3.3 d4424c3fc)

**Title:** A component's delivered file may be copied into the user's folder

**Text:**

**What changes for people**
- "Make this scan a searchable PDF and put it into D:\Contracts" works in one go. Before, the result stayed in the component's own folder, because Ruyi's file tools may not touch that place.

**The rule**
- `file_copy` may take a result of an installed component as its source. The thread has to belong to the project whose HyperLink record names this very file, from a delivered job that was submitted from this project. Size and SHA-256 have to be the recorded ones, and no link may stand on the way.
- The copy is checked against the recorded digest before it is put into place.
- The target is judged and asked about as before.
- Everything else there stays forbidden: reading, listing, searching, moving, deleting, writing, other files of the job, files of other projects, batches and whole folders.

**Tests:** `component-result-copy.test.js`, with another project's file (also after merely asking for the status of its job), a file changed after the delivery or during the copy, links that lead elsewhere, a record without a digest or a size, and jobs that were not delivered.

**Reviewed** by one independent reader. The hole found there is closed: asking for the status of a job writes a record as well, and that record would have opened the file.

**Good to know**
- Records written by Ruyi 3.3 do not say from where a job was submitted, so results from before the update stay where they are. Doing the job again gives a new one; Scan text does not read a file twice for it.
- A large result is read several times, for the digest and for the checkpoint. Files of several GB were not tried.

Please squash when merging.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
