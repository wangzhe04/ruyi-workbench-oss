# Backup, restore, moving home, and converting encrypted data (3.2)

Replaces the cold-process backup (`01aa`, `13ah`–`13av`) for everybody whose data is not encrypted. The
converter is the only way out of the experimental encryption of the 3.1 previews and stays in every package.

**Rule for all four jobs: the source is only read. A result gets its final name after every file in it was read
back from the disk and compared. Nothing old is deleted except by the user, from a list.**

## Words

- *Usual place*: `RUYI_HOME` if it is set, else `~/.ruyi-workbench`. *Start root*: the folder the server started
  from (usual place, or the one in `~/.ruyi/boot-root-v1.json`). *Active data*: the start root, or
  `<start root>/.work-data/generations/<id>` when an active manifest names it.
- *Works*: `<start root>-components`, the output of bundled components.
- *Encrypted*: any of four signs: active manifest with mode `encrypted`; `workDataEncryptionV1: true` in
  `config.json` without a manifest; `work-data-key-v1.json`; a sealed marker (`workData` 2/3, row `w` 2/3) in a file.
  The first two mean "written encrypted now"; the last two alone mean "was encrypted, look for leftovers".
  3.3 must check all four before it reads or creates anything, and then only offer the converter (`DataSigns`, 3.2).

## Backup file

A normal `tar` in `gzip`; without a password it is `*.tar.gz` and any archive program opens it. Order inside:

1. `ruyi-backup/manifest.json`: format, app version, time, source, planned counts, what was left out and why.
2. `data/…` (active data), `components/…` (works). `data/hyperlink/…` also gets receipts that stayed in the start
   root when an earlier version switched generations; a receipt of the active data wins.
3. `ruyi-backup/index.ndjson`: path, size, SHA-256, time of every file that counts. A path may occur twice in
   the archive; the later one counts (see "Order", step 5). A readme in the archive says so for unpacking by hand.
4. `ruyi-backup/end.json`: counts and SHA-256 of the index. No end entry means no backup.

With a password (`*.ruyi-backup`): one line of JSON header (scrypt N=2^17 r=8 p=1, 32-byte salt), then frames
`length | AES-256-GCM(1 MiB)`; nonce = frame number, last frame marked, header as additional data. The key is
new for every backup, so nonces never repeat. A key check value tells "wrong password" from "damaged file".
Only then the backup also carries the key of the model-key vault and the robot secrets in portable form. The page says
that anyone who has a backup without password can read it, **including model keys** (they are plain text in `config.json`
unless the user turned the vault on), and that a vault without password works only in this Windows account.

Left out by default, listed with sizes: `webcache`, `agent-worktrees` (both can be included), `desktop/EBWebView`,
`.work-data` (older copies; also the skill versions that an encrypted 3.1 kept there: moving home brings them back),
`*.<pid>.<8 hex>.tmp`, `runtime.json`, `mcp-host-v1.json`, `generated/workbench.mcp*.json`, `gemma2-resident-owners`,
the unused key file of data that left encryption. Links are listed, never followed. Not kept: permissions, alternate
streams, access times. Names are refused only if they could leave the folder; `aux.md` is a legal name here.

## Backup: order of steps, in the running program

1. Refuse: data written encrypted now or with sealed leftovers (→ converter), target inside the data, other job running.
2. List all files. Write everything into `<name>.partial` **while work goes on**, noting size, times and file id
   before and after each read. Files are read in pieces of 8 MB and closed in between: Windows refuses to replace a
   file that somebody has open, so a long read would make the program's own save fail.
3. Wait, without closing anything, until the whole `busy` table of `13ag` is empty (10 min, then fail with the names).
4. `13ag`: begin → idle, at most 60 s; if work still does not end, open again and go back to 3.
5. List again. Append every file that is new, differs, or was changed less than 3 s before it was first read (two
   writes can share one timestamp). Drop deleted paths from the index. → resume. Only 4–5 hold up the interface.
   Components (voice) may still write works: a file that changes while it is read is named and never saved as a mixture.
   Only the program's own log may grow meanwhile; its beginning counts.
6. Index, end, flush, close. Read the whole file back: decrypt, unpack, compare every hash with the index.
7. Give `.partial` its final name, never over a file that another program finished meanwhile.

The result also says: links that are not in the file, files whose name is no valid text, and keys (password backup)
that could not be taken along.

A file that cannot be read fails the job and is named; "skip these" is a separate, explicit choice and marks the
backup as incomplete. Cancel or failure removes our `.partial`. **Kill at 2–7:** data untouched, a `.partial`
stays and can never be taken for a backup; the next backup into that folder removes it.

## Restore

1. Read header and manifest, show them. Target must not exist or be empty, not lie in the current data, and satisfy the
   rules of the start preference (real path, no link); enough space; checked before the long work.
2. Read and check the whole file first; a damaged one is refused before anything is written. Then unpack to
   `<target>.incomplete` and `<target>-components.incomplete`, only the entries that count: an older entry of a file that
   was renamed since (`Readme.md`, `README.md`) would get in the way. Refuse any path that is absolute, has `..`, a drive
   or a stream, differs from another only in case, or is a file and a folder at once.
3. End entry present, index hash right, every file read back from disk with the right size and hash.
4. Portable secrets are locked to this Windows account. Without them, if the vault cannot be opened here, everything
   sealed with it goes to `locked-from-backup/` (`-2`, … if the data already has one) (vault, import journal, privacy scopes, older config copies) and the
   references leave the settings, else the server would refuse to start. The result says what must be entered again.
5. Scheduled tasks and robots are switched off in the restored settings (default, can be declined): else
   the first start would run missed tasks again, or run them on two computers.
6. Rename works, then data. Nothing is switched yet; the program keeps running all the time.
7. Separate button "switch": begin → idle; write the start preference (`13aw`, now with its own flush: `open(dir,'r+')`
   + `fsync`; its own stale stage files are removed, not a reason to refuse); refuse new work until restart. "Do not
   switch" puts the old record back. With `RUYI_HOME` or its old name set, no switch is possible; the page names the folder.

**Kill at 2–5:** only `*.incomplete` exists. **At 6:** works without data; the next restore to that name says so.
**At 7:** old or new start root, both complete. A start root that is missing later (drive not connected) is announced at
every start; the usual place opens then, as before.

## Back to the usual place

Offered when active data is not directly in the usual place. Works, receipts, skill versions and works that an earlier
restore left behind go back too (the current one wins on equal names). All in the running process, all next to the real
folder (a usual place that is a link is resolved first):

1. begin → idle. Copy to `<usual>.incoming-<id>` and `<usual>.incoming-<id>-components` with the converter: sealed
   leftovers are opened on the way, so the key file is not needed any more. Compare all; the source is unchanged. The
   works are named like this because a program that runs from the copy looks for them there (works on another disk get a
   link). Links to other folders are made again; those that cannot be are named. A link into
   a folder that is renamed now or can be removed later (the old usual place), or in whose place older files are taken
   along, is replaced by its content.
2. From here on the job cannot be cancelled: a cancel opens intake. Point the start preference to `incoming`, which is
   complete: whatever starts from now on, also an older version, finds the full data. Then write the journal
   `~/.ruyi/data-move-<hash of the usual place>.json`. If one of the two fails, both are taken back.
3. Close the log file. Rename works aside, new works in, `<usual>` to `<usual>-old-<time>`, `incoming` to `<usual>`.
   If Windows refuses one, undo the earlier ones, preference and journal, open again, and say that a program has a file open.
4. The process now uses the new place (`paths` and `dataRoot` together), removes the preference, records the old copies,
   removes the journal, and refuses work until restart.

**Kill in 3:** the next start sees the journal and does the remaining renames before it reads data; a folder that is in
the way by then is moved aside, never removed. If a rename is still refused, all of this start are undone and the works go
back next to the copy: the program runs from the complete copy, says so, tries again at the next start, and until then
refuses another switch or move. With `RUYI_HOME` there is no start preference, so an unfinished move is undone completely.

The data cannot change between compare and rename. Works can: a component that is still busy writes into the former folder
until the restart. The next start of the program that has these works takes such files along before anything else; until then the former folder
cannot be removed. The same goes for works that were made while a move waited, and for a works folder that something made
again in the middle of the exchange. If somebody deleted the unfinished copy, the former folder becomes the current data
again and the page says so; the old data of the usual place is never opened instead. Not offered on the desktop with `RUYI_HOME`: the window's browser profile lies in the folder.

**Closing the window during a job:** a job that has not switched is cancelled; after a switch or move the held pause is
handed to the normal shutdown instead of asking for a second one.

## Old copies

`~/.ruyi/data-old-copies-v1.json` lists folders that a switch or move left behind, with their folder ids. The page
shows path and size. Removing asks once, refuses anything whose id changed, the start root, the usual place, and
folders that contain or lie in them. The list is shared by all programs of the user, so it also refuses what the start
preference or any journal names, and what another running program has locked (`RUYI_HOME`); a folder that some program
starts from leaves the list. It renames to `*.removing` first and never follows links. File tools of the model may not
read these copies, nor a restored one: they hold the same chats and keys as the data in use.

## Converter (`ruyi-workbench/converter/`, bundled Node, no server, nothing from `app/`)

1. Take the same folder lock as the server (`\\.\pipe\ruyi-serve-…`); from the interface the server keeps it, has
   paused, and passes that on. Find the signs. The active manifest decides which generation counts: it is written
   atomically, before it the old generation counts, after it the new one, in every phase of an unfinished maintenance job.
   The job is named in the report. Only the skill store is shared by generations and can be half way; its versions are
   collected from all its places, equal ones once, different ones side by side.
2. Key: from the key file, or from an old recovery package plus password; it must open samples of the data.
3. **Where** sealed data may be is decided by the path (the same families as `01x`), **what** it is by its content, opened
   with the identity written in it (authenticated) and compared with the place. Everything else is copied byte for byte:
   a user's file that looks sealed stays as it is. Whole records, chunked records, rows, archives of agent runs,
   attachments (back to `uploads/<id>/<name>`), skill capsules (back to folders).
4. Search indexes and caches are left out always and rebuilt. `config.json` and its backups get the switch off; no key file and
   no manifest in the target.
5. Model keys and robot keys are locked to the Windows account apart from the data's key. If they do not open here, they
   are locked again with what the recovery package holds, or set aside as in restore; the program would not start otherwise.
6. Read all targets back and compare; the source's sizes and times must be unchanged (except the program's own log).
   Report, then rename as in restore.

An attachment catalog that cannot be read makes its attachments a loss that is named, not a harmless rest. Not noticed are
rows cut off at the end of a log-like file, and an older state of the same record in its place (README says so).

Memory is bounded by the largest single record (256 MB by format), not by the total. Normal remains of a crash (last row
without line end, attachments that were never finished, `.corrupt`, stage files) go to `<target>/not-converted` and into
the report. Any other record that cannot be opened stops the job and is named; "go on without these" puts the sealed
originals there too. An old recovery package can be opened directly, without a data folder.
