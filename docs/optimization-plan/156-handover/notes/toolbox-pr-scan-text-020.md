# Pull request for claude/scan-heic (toolbox)

**Title:** scan-text 0.2.0: searchable PDF, HEIC photos, temporary results

**Text:**

**What changes for people**
- On request, every file also gets a searchable PDF that looks like the original. Pictures become a PDF. A file read before is not read again.
- HEIC photos are read. Windows opens them itself; no decoder is shipped.
- Programs that only need the words can ask for a result that is deleted once fetched, otherwise after an hour or at the component's next start.

**Measured with the real reader**
- First version: 0 of 1,329 lines missing (office pages; turned, tilted, upside down).
- Final version: none missing on seven very different originals, among them a 600 dpi scan and a HEIC photo. A4 stays A4.
- Making and checking the copy of 300 dense pages takes about 27 s on top of reading them.

**Review and tests:** independent readers found 16 faults in the first version and eight more in the corrections. All are corrected, each with a test. All 200 tests passed on 20a9e48. For the last commit, a69d0d8, the tests of what changed passed; there was no further full run, and nobody else has read this commit.

**Not tested**
- Adobe Reader, WPS, real scans.
- A photo from a real iPhone.
- A Windows without the two add-ins for HEIC. The message naming them was only tried with broken files.

Please squash when merging.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
