# Backup, restore, moving home, and converting encrypted data (3.2)

Replaced the cold-process backup of 3.1, which 3.3 deleted. The
converter is the only way out of the experimental encryption of the 3.1 previews and stays in every package.

**Rule for all four jobs: the source is only read. A result gets its final name after every file in it was read
back from the disk and compared. Nothing old is deleted except by the user, from a list.**

## Words

- *Usual place*: `RUYI_HOME` if it is set, else `~/.ruyi-workbench`. *Start root*: the folder the server started
  from (usual place, or the one in `~/.ruyi/boot-root-v1.json`). *Active data*: the start root, or
  `<start root>/.work-data/generations/<id>` when an active manifest names it.
- *Works*: `<start root>-components`, the output of bundled components.
- *Former places*: `data-origin-v1.json` in the data lists where it was before (restore, move and conversion write it). `works`
  lists the former real places of the works folder, which can be a link to another disk. Attachments and works named in
  old chats, records of components, unmerged work copies of helpers and the undo of a skill update look there for the
  present place of a former path. Only reading follows it; the guard judges the present path.
- *Encrypted*: any of four signs: active manifest with mode `encrypted`; `workDataEncryptionV1: true` in
  `config.json` without a manifest; `work-data-key-v1.json`; a sealed marker (`workData` 2/3, row `w` 2/3) in a file.
  The first two mean "written encrypted now"; the last two alone mean "was encrypted, look for leftovers". With a plain
  manifest the two lists `uploads/_catalog-*-v1.json` are no marker: 3.1 left them behind, emptied.
  From 3.3 on the start looks for these signs itself (next section).

## A start on encrypted data (3.3)

`DataSigns.look` (`01v-data-signs.js`) looks at the start root as soon as its lock is held, before anything is made or read
into memory; only an unfinished move is finished before it. It only reads.

| Found | The start |
|---|---|
| a list (`active-v1.json`) with mode `plain` | goes on, whatever other signs there are: they are leftovers |
| a list with mode `encrypted` | stops: encrypted |
| a list that cannot be followed (damaged, folder gone, a link) | stops: damaged. It never falls back to the older data around it |
| no list, the old switch is `true` in the text of `config.json` (else `.prev`), and a key file | stops: encrypted |
| no list, a sealed record in the first or last 4 KB of 16 files in each of 8 places; in any byte of any file if there is a key file or the switch | stops: encrypted |
| only the key file, or only the switch, and no sealed record | goes on. A switch alone was left behind by a restore of 3.2; there is nothing to convert |
| the list or the key file cannot be read for 12 seconds, or the settings beside a key file | stops: a page that names the file; nobody can tell yet what the folder is |
| no list and no key file, and the settings cannot be read | goes on if there is no sealed record: `readConfig` has its own way to start without settings. Whoever never had the encryption is never stopped by a virus scanner |
| the folder cannot be locked because its drive is away, or the disk refuses a file while the list is opened | stops: the same page that names the file. Before 3.3 such a start ended with the bare error of the disk |

A start that stops lets go of the lock and shows one page (`DataStop`, `13bs-data-stop-page.js`), in the window or, with
`--open`, in the browser: the folder, the converter, what to enter there. `install`, `doctor` and `mcp-config` print the same
words and end with 1. Nothing is written: no `runtime.json`, no log, no start error, no folder (`leaveDataRootAlone` makes
`ensureDirs` throw and `logEvent` return). The lock is free because the converter takes it. Without the desktop window the
process ends ten minutes after the page was last asked for. The check at the opening (`WorkDataRootHooks.bind`) is stricter than the look;
its refusal of a list leads to the same page. A restore leaves out the old switch, because the list that made it harmless is not
part of a backup.

A whole copy `.ruyi-work-data-rehearsal-<48 hex>` next to the data was made by 3.1 to try the encryption and stays behind when its
process was killed. It holds the data and the keys in plain form. It is shown under "old copies" and can be removed there. The
start looks for it next to the data, the usual place and every folder in the list of old copies, for 3 seconds at most.

The settings page asks the same `look` before it offers to switch to a folder (`13bo` `holdsPlainData`): a folder on which the
next start would stop is not offered.

## Backup file

A normal `tar` in `gzip`; without a password it is `*.tar.gz` and any archive program opens it (the `tar` that
comes with Windows leaves out names that the computer's code page cannot show; the readme inside says so). Order inside:

1. `ruyi-backup/manifest.json`: format, app version, time, source, planned counts, what was left out and why.
2. `data/…` (active data), `components/…` (works). `data/hyperlink/…` also gets receipts that stayed in the start
   root when an earlier version switched generations; a receipt of the active data wins.
3. `ruyi-backup/index.ndjson`: path, size, SHA-256, time of every file that counts. A path may occur twice in
   the archive; the later one counts (see "Order", step 5). A readme in the archive says so for unpacking by hand.
4. `ruyi-backup/end.json`: counts and SHA-256 of the index. No end entry means no backup.

With a password (`*.ruyi-backup`): one line of JSON header (scrypt N=2^17 r=8 p=1, 32-byte salt), then frames
`length | AES-256-GCM(1 MiB)`; nonce = frame number, last frame marked, header as additional data. The key is
new for every backup, so nonces never repeat. A key check value tells "wrong password" from "damaged file".
Only then the backup also carries the key of the model-key vault in portable form. The page says
that anyone who has a backup without password can read it, **including model keys** (they are plain text in `config.json`
unless the user turned the vault on). The result of a backup without password says when keys are locked to this Windows account
and have to be entered again elsewhere.

Left out by default, listed with sizes: `webcache`, `agent-worktrees` (both can be included), `desktop/EBWebView`,
`.work-data` (older copies; also the skill versions that an encrypted 3.1 kept there: moving home brings them back),
`quarantine-v1` (what a crash had left behind and a check of 3.1 or 3.2 put aside; some of it can be sealed),
`*.<pid>.<8 hex>.tmp`, `runtime.json`, `mcp-host-v1.json`, `generated/workbench.mcp*.json`, `gemma2-resident-owners`,
the unused key file of data that left encryption. Links are listed, never followed. Not kept: permissions, alternate
streams, access times. Names are refused only if they could leave the folder; `aux.md` is a legal name here.

## Backup: order of steps, in the running program

1. Refuse: data written encrypted now or with sealed leftovers (→ converter), target inside the data, other job running.
2. List all files; more than 500,000 are refused by name (their list is held in memory: about 1.2 GB). Write everything into `<name>.partial` **while work goes on**, noting size, times and file id
   before and after each read. Files are read in pieces of 8 MB and closed in between: Windows refuses to replace a
   file that somebody has open, so a long read would make the program's own save fail.
3. Wait, without closing anything, until the whole `busy` table of `13ag` is empty and the requests that were open at the
   start are done (10 min, then fail with the names). A request can be open for long because its question waits for the
   user; with intake closed nobody could answer. Not work: events of the steward while its last attempt failed (model
   away, budget used up) or while it is stopped, a component service whose process has ended, the projection index when
   it cannot be written.
4. `13ag`: begin → idle, at most 60 s; if work still does not end, open again and go back to 3 (what held it
   up is waited for with intake open; if it has no name, intake stays open for 30 s between the
   attempts, which then take 20 s at most; the 10 min count).
5. List again. Append every file that is new, differs, or was changed less than 3 s before it was first read (two
   writes can share one timestamp). Drop deleted paths from the index. → resume. Only 4–5 hold up the interface.
   Components (voice) may still write works: a file that changes while it is read is named and never saved as a mixture.
   Only the program's own log may grow meanwhile; its beginning counts.
6. Index, end, flush, close. Read the whole file back: decrypt, unpack, compare every hash with the index.
   A work copy of a helper (`agent-worktrees/<id>`) with a lost file is dropped as a whole: its merge would take what is
   missing for deleted. Restore and conversion mark such a copy with `<id>.incomplete`, and it is never merged.
7. Give `.partial` its final name, never over a file that another program finished meanwhile.

The result names links that are not in the file, files that could not be read (also a works folder on a disk that is away),
and keys (password backup) that could not be taken along. With any of them it is "finished with gaps", in the backup's end
entry too, and a restore of that file says so again.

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
5. Scheduled tasks are switched off in the restored settings (default, can be declined): else
   the first start would run missed tasks again, or run them on two computers. The next time and a waiting run
   are also taken out of every task (`DataFolders.dropDueTimes`), else switching them on would make up a run that the former
   data already made. The scheduler then counts from the present moment and saves the new time once. "Switch" (7) does the
   same with its target, but only for tasks that the data that is left has too, and only if they were switched on there:
   any other task was made by nobody and is still made up. "Do not switch" puts the tasks file back with its time.
6. Rename works, then data. Nothing is switched yet; the program keeps running all the time.
7. Separate button "switch": begin → idle; write the start preference (`13aw`, now with its own flush: `open(dir,'r+')`
   + `fsync`; its own stale stage files are removed, not a reason to refuse); refuse new work until restart. "Do not
   switch" puts the old record back. With `RUYI_HOME` or its old name set, no switch is possible; the page names the folder.

**Kill at 2–5:** only `*.incomplete` exists. **At 6:** works without data; the next restore to that name says so.
**At 7:** old or new start root, both complete. A start root that is missing later (drive not connected) is announced at
every start; the usual place opens then, as before.

## Back to the usual place

Offered when active data is not directly in the usual place, and only in the **plain case**. It is refused, before anything
is changed, with the reason and with the way that always works (plain data: backup, restore, switch; encrypted data: convert
into a new folder), when

- the current data, its works, the usual place or its works is a link, or any of them is on another disk (`where().obstacle`:
  the page says it before anybody tries);
- a link lies inside the data, its works, or what the usual place adds (receipts, agent work trees, works). Whether it leads
  to another disk, to one that is away or back into the data: moving it right would be guesswork;
- the folder locks of the usual place and of the copy cannot be taken together, because another Ruyi works there;
- the data is still in the folder of the former product name, or the desktop runs with `RUYI_HOME` (the window's browser
  profile lies in the folder).

The former data is the current data until the exchange is complete, and nobody ever works in the copy:

1. Take the locks of the usual place and of `<usual>.incoming-<id>`. They are kept until this process ends or until
   everything is taken back. begin → idle; look for links once more.
2. Copy to `incoming` and `incoming-components` with the converter (sealed leftovers are opened on the way) and compare all.
   Works and receipts that an earlier restore left in the usual place are taken along; the current one wins on equal names.
   The fingerprint of the former data is taken before the copy begins and looked at again after it: whatever another program
   wrote meanwhile stops the move, and what it writes even later keeps the former folder from being offered for removal.
3. From here on the job cannot be cancelled: a cancel opens intake. Write the plan into the journal
   `~/.ruyi/data-move-<hash of the usual place>.json`: for works and data the usual folder, the copy and the name it is put
   aside under, each with its folder id; and a fingerprint (names, sizes, times) of the former data and of the copies, so that a later
   start sees whether somebody wrote in them, whatever the clock said. Nothing in the start record is changed yet. Close the log file.
4. Works, then data: `usual` → `usual-old-<time>`, `incoming` → `usual`. If Windows refuses one, take all back, remove the
   journal, open again, and say that a program has a file open.
5. The process uses the new place, removes the start record that names the former folder, records the old copies, removes the
   journal, and refuses work until restart.

**Kill at 1–3:** the former data is in use; the copy is shown as unfinished. **Kill in 4–5:** the next start reads the journal
before it reads data, takes the locks and does the remaining steps; each is skipped when the folder with the right id is
already there. It takes everything back instead when an older version, which does not know the journal, has saved something
in the former data meanwhile, or when somebody deleted the copy. But once the moved data is in its place and no start record leads
to the former folder, only the tidying is left: the journal can stay for days (a full disk is enough), and what is deleted or
written in the former folder, or a works folder that is gone, takes nothing back then. A folder that is in the way and is neither the copy nor the
one of the plan is put aside and shown, never removed. If a rename is refused in both directions, the start goes on with the
former data where that is whole, and otherwise stops with the folder's name and what to do. It also stops when the journal
cannot be opened, or is damaged while the data folder is missing (then it names the folders and which one to rename). It never
opens an empty folder. While the usual place is missing for a moment, a folder of the former product name does not take its place.

**Two starts at the same moment** after such a kill: every start holds its data folder for a few milliseconds at its very
beginning, so each can find a lock of the other. That alone is no reason to pass over the move. The start looks again for three
seconds, and with the locks in hand once more whether the move is still open. If another one has ended it, the start looks at its
start record again (`confirmDataRoot`) before it touches the list of old copies: its folder can be a former copy by now, and
struck off the list it would lie there unknown, with chats and keys. If the locks stay taken, the ids of the folders decide, not
their names and not the start record, which can be left over:

- the moved data is in its place: the start goes there too, and is refused as ever if somebody works in it;
- the same, but only the lock of the former data is taken, also when asked again a moment later: an older version works there. The
  start stays with its folder. Where the start record leads to the former data it is refused there. Where the record is gone
  already, its folder is the moved data, and both work: what the older one saves is not in use, but kept and shown;
- not moved yet, and the folder of this start is the former data: it uses that; what is saved there makes the next start take the move back;
- anything else (missing between two renames, made in between, a folder of the former product name): it stops and makes nothing.
  The message says whether a program has files open or the drive is not connected.

**A start never makes a folder that a start record names.** The record is read before the lock is taken; by then another
process can have moved the data. So the start looks again when it has the lock (`confirmDataRoot`), and before it would
create the folder, and stops with "please open Ruyi again".

Works can still change after the comparison: a component that is busy writes into the former folder until the restart. The
next start of the program that has these works takes such files along before anything else; until then the former folder
cannot be removed.

**Closing the window during a job:** a job that has not switched is cancelled; after a switch or move the held pause is
handed to the normal shutdown instead of asking for a second one.

**What gets in while intake is closed:** every request passes `WorkDataIntake.runHttp` (`13ag`) before anything is done for it.
A new one is refused before its body is read, a GET as well. The answer to an open question, a stop button and a proposal of a
running team get through if the work they belong to still runs; so do signed calls of a running CLI, the event stream and the
token of a page. `/api/data-backup/*` is answered before the gate.

**The message box:** `GET /api/data-backup/status?brief=1` says whether new work is taken in, which job runs and whether Ruyi has to
be opened again, without reading the disk. The settings page passes a needed restart on at once; otherwise the page asks when a
message was refused, and then every few seconds until the box is free (`work-data-maintenance-gate.js`).
Moving back and converting copy inside the pause, so that nothing changes meanwhile. With a lot of data that takes minutes: until the
exchange the box therefore names the step (`job.phase`) instead of speaking of the last one.

## Old copies

`~/.ruyi/data-old-copies-v1.json` lists folders that a switch or move left behind, with their folder ids. The page shows
path and size of all of them. **Only a folder that the program itself recorded as replaced can be removed, and only if the
data in use has everything that it holds.** This is compared by content: a file is there if the present one is equal, or begins
with it (rows were added). The same name and a newer time prove nothing, because after an older backup was restored both folders
can have gone on in the same chat. What programs write by themselves and settings do not count. What went into the present data
completely is known from the moment when it was replaced: the converter compared it (move, conversion), or the restored folder
had everything when it was switched to. Then a file that is missing now was deleted by the user. This is only believed as long as
the copy still has the fingerprint of that moment.

Everything else is only shown, with the reason: something that only it has, or that cannot be read now (both with a name);
restored and not in use; unfinished; written into while a move was open; another folder by now;
needed until the restart; its disk answers with an error; or left by a conversion with gaps (it has what is missing, and the
only key; this reason stays with the folder).

**The way back.** Every folder of plain data that is not in use has a button to switch to it, and so has the usual place while
the data is elsewhere (then the start record is just removed; this place may be a link). Works are put aside next to their
data and under its name, so they come back with it. Whether data is plain is asked of the folder itself, because the converter
on the command line writes no list: data that is still sealed is never offered, a start could fail on it. A switch notes the former folder before it changes the start
record, so a kill in between cannot make it unknown.

Removing asks once and checks all of this again, also for links that lead into the copy, and takes the folder's lock. The
list is shared by all programs of the user, so it also refuses what the start record or any journal names; a folder that some
program starts from leaves the list. It renames to `*.removing` first and never follows links; an interrupted
removal is offered again under that name, and it works on a full disk too. File tools of the model may
not read these copies, nor a restored one: they hold the same chats and keys as the data in use.

## Converter (`ruyi-workbench/converter/`, bundled Node, no server, nothing from `app/`)

1. Take the same folder lock as the server (`\\.\pipe\ruyi-serve-…`); from the interface the server keeps it, has
   paused, and passes that on. Find the signs. The active manifest decides which generation counts: it is written
   atomically, before it the old generation counts, after it the new one, in every phase of an unfinished maintenance job.
   The job is named in the report. Only the skill store is shared by generations and can be half way; its versions are
   collected from all its places, equal ones once, different ones side by side.
2. Key: from the key file, or from an old recovery package plus password; it must open samples of the data.
3. **Where** sealed data may be is decided by the path (`converter/lib/places.cjs`), **what** it is by its content, opened
   with the identity written in it (authenticated) and compared with the place. Everything else is copied byte for byte:
   a user's file that looks sealed stays as it is. Whole records, chunked records, rows, archives of agent runs,
   attachments (back to `uploads/<id>/<name>`), skill capsules (back to folders).
4. Search indexes and caches are left out always and rebuilt. So is `checkpoints/<chat>/observation-owners-v1.json`: its
   proof is made with the data's key, so plain data could never use it (the program ignores the file there). `config.json` and its
   backups get the switch off; no key file and no manifest in the target. A copy, update or undo of a skill that was interrupted
   (`skills/.ruyi-retired-…`, `.ruyi-copy-…`) is finished here by the rules of the program, because the sealed list it would need
   stays behind: a skill that has no place gets it back, what was only being removed is dropped. Without a name it is a gap. Two
   different versions of one skill and time lie under `<time>` and `<time>~2`; the program passes over the second folder.
5. Model keys are locked to the Windows account apart from the data's key. If they do not open here, they are locked
   again with what the recovery package holds, or set aside as in restore; the program would not start otherwise. The keys of
   the former bots are locked again, too, or stay as they are: since 3.3 nothing reads them.
6. Read all targets back and compare; the source's sizes and times must be unchanged (except the program's own log).
   Report, then rename as in restore.

**"Complete" means that everything was read.** Each of these is named in the page, on the command line (exit code 2) and in
`conversion-report.txt`, and the result is then "finished with gaps": a record that was not opened (only with "go on without
these"), a file that is still sealed anywhere in the managed places, a missing, cut or unordered row, a last row without line
end, a record that names another place, an attachment without its catalog, a link that leads nowhere or could not be made
again, keys that do not open here. With gaps the former folder stays in the list and is never offered for removal. A works
folder behind a dead link stops the job; no works folder at all is a note. Not noticeable are whole rows cut off at the end of
a log-like file, and an older state of the same record in its place; every result says so.

Memory is bounded by the largest single record (256 MB by format), not by the total. Normal remains of a crash (last row
without line end, attachments that were never finished, `.corrupt`, stage files) go to `<target>/not-converted` and into
the report. Any other record that cannot be opened stops the job and is named; "go on without these" puts the sealed
originals there too. An old recovery package can be opened directly, without a data folder.
