// The project of a folder (3.4 忆3): use another project's notes, put two projects together, separate, rename, delete.
//
//   GET  /api/memory/folder?cwd=&sessionId=            which project this folder has, what the line above the input box says, all projects
//   POST /api/memory/folder { action, cwd, sessionId, ... }
//        join      { project }          use the notes of that project from now on, reading and writing (this folder has none of its own)
//        preview   { project }          before merging: how many notes would move, and the pairs that look alike
//        merge     { project, drop? }   both have notes: ours move there, nothing stays behind twice. drop: [{ side: here|there, id }]
//                                       -> moved, left (held by another program), sealed (cannot be read); both follow by themselves
//        separate  { take }             this folder gets a project of its own; take: with the notes that were written down here
//        keep | fresh                   a new folder stands at the old address (or the slip is damaged): go on with the notes | begin with none
//        rename    { name, project? }   delete { project?, expect, keepProject? (its name and folders stay) }   dismiss (do not ask again here)
//
// A crash in the middle of moving: the slip (06da folder.json) is written first and says where everything belongs. As long as a note still
// lies in the old group the next look at the project moves it on (MemoryFolderHooks.sweep). The same brings in what 3.3 wrote there after
// a step back. Nothing here waits for the chain of a single note (memoryItemWriteChains): those wait for us. So a note that is saved or
// deleted in that very moment is noticed by its file, not by a lock.
//
// A note in the form of the withdrawn encryption (3.3, 02 sealedFilesIn) cannot be read and may not be written over or moved. It stops
// only itself: its id is taken, it still counts as there, and it stays where it lies until the converter has opened it; then the next
// start moves it on, under the id that was set aside for it. It was written before a project could have several folders, so it belongs to
// the folder of the group it lies in. Links in that form are not known: a change that would separate linked notes, or would have to
// write into that file, is refused before anything has changed; otherwise the links follow later.
const MEMORY_PROJECT_NAME_MAX = 80;
const memoryFolderRefusal = (code, error, params = {}) => ({ ok: false, errorCode: code, errorParams: params, error });
const memoryNotesOf = async key => [...(await readMemoryDir(memoryGroupDir(key), 'project')).values()];
const memoryNoteText = (key, id) => { const dir = memoryGroupDir(key); return readForUpdate(path.join(dir, id + '.md'), () => memoryBodyStore(dir, id).read()); };
const memorySealedAs = value => async error => { if (await sealedFileOnly(error)) return value; throw error; };
const memoryNoteOrSealed = (key, id) => memoryNoteText(key, id).catch(memorySealedAs(null));   // undefined: not there. null: there, but it cannot be read
const memoryLinksForMove = key => readMemoryRelations('project', memoryGroup(key), { update: true });
const memoryNoteBody = text => text.replace(/^\uFEFF/, '').replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n?/, '').trim();
// The folder a note was written down in: its own line, else the project's own folder.
const memoryNotedIn = (text, group) => { const folder = text === null ? '' : String(parseFrontmatter(text).folder || ''); return MEMORY_KEY_RE.test(folder) ? folder : memoryFolderRows().get(group)?.virtual ? '' : group; };
function memoryTextNotedIn(text, folder) {
  const head = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n)(---[ \t]*(?:\r?\n|$))/.exec(text);
  if (!head) return folder ? `---\nfolder: ${folder}\n---\n\n${text}` : text;
  const lines = head[2].split(/\r?\n/).filter(line => !/^\s*folder\s*:/i.test(line));
  return head[1] + (folder ? [...lines, 'folder: ' + folder] : lines).join(head[3]) + head[3] + head[4] + text.slice(head[0].length);
}
// The one that is left of two that are the same: it was written first at two times and has come from the places of both. For a thread it is each of them (00e).
function memoryTextAlso(text, other) {
  const own = parseFrontmatter(text), from = parseFrontmatter(other), born = memoryAlsoBorn([own.alsoborn, from.alsoborn, from.createdat].filter(Boolean).join(' ')).filter(at => at !== cleanMemoryDate(own.createdat));
  const moved = memoryMovedFrom([own.movedfrom, from.movedfrom].filter(Boolean).join(' ')), was = [memoryAlsoBorn(own.alsoborn), memoryMovedFrom(own.movedfrom)];
  if (JSON.stringify([born, moved]) === JSON.stringify(was)) return text;
  const more = [...(born.length ? ['alsoBorn: ' + born.join(' ')] : []), ...(moved.length ? [memoryMovedFromLine(moved)] : [])], head = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n)(---[ \t]*(?:\r?\n|$))/.exec(text);
  if (!head) return `---\n${more.join('\n')}\n---\n\n${text}`;
  return head[1] + [...head[2].split(/\r?\n/).filter(line => !/^\s*(?:alsoBorn|movedFrom)\s*:/i.test(line)), ...more].join(head[3]) + head[3] + head[4] + text.slice(head[0].length);
}
// Is this the same note twice (a move that was cut off, or the same file taken over in two checkouts)? A day alone, written by hand, does not say so. Nor does the time
// of writing if they say different things and neither is the later one: somebody has written into one of the files.
// byWords: only if they say the same.
function sameMemoryNote(a, b, byWords = false) {
  const left = parseFrontmatter(a), right = parseFrontmatter(b);
  if (left.name === right.name && ['description', 'coresummary'].every(key => (left[key] || '') === (right[key] || '')) && memoryNoteBody(a) === memoryNoteBody(b)) return true;
  return !byWords && !!left.createdat && left.createdat === right.createdat && !threadMemoryDay(threadMemoryBorn(left.createdat)) && (left.updatedat || '') !== (right.updatedat || '');
}
async function writeMemoryNote(key, id, text) {
  memoryLibraryWriteGeneration++;
  try { await fsp.mkdir(memoryGroupDir(key), { recursive: true }); await keepMemoryNoteHere(key, id); await memoryBodyStore(memoryGroupDir(key), id).write(text); } finally { memoryLibraryWriteGeneration++; }
}
async function unlinkMemoryNote(key, id) {
  memoryNoteLost(id, memoryGroupDir(key));
  try { await fsp.unlink(path.join(memoryGroupDir(key), id + '.md')); return true; }
  catch (error) { return isMissing(error); }
  finally { memoryNoteLost(id, memoryGroupDir(key)); MemorySemanticHooks.changed?.(memoryGroup(key), memoryRetrievalKey({ scope: 'project', id })); }
}
// What each of these notes is called over there, where that is not its own id. An id is free there when no other of ours has it or gets
// it, and nothing is there, or the same note. known: what was set aside for them before. The same answer after a crash. Where one of the
// two cannot be read nobody can say that they are the same, so they are two. drop: the person was asked about those that are alike: the later of two versions
// takes the place of the other only where one of them is to go, otherwise both stay.
async function memoryIdsTaken(from, to, ids, known = {}, drop = null) {
  const out = Object.create(null), own = new Set(ids.map(id => id.toLowerCase())), given = new Set(), over = new Set((await memoryNoteIds(to)).map(id => id.toLowerCase()));
  for (const id of ids) {
    const here = await memoryNoteOrSealed(from, id);
    if (here === undefined) continue;
    const free = async name => {
      const low = name.toLowerCase();
      if (given.has(low) || low !== id.toLowerCase() && own.has(low)) return false;
      const there = over.has(low) ? await memoryNoteOrSealed(to, name) : undefined;
      return there === undefined || here !== null && there !== null && sameMemoryNote(here, there, drop !== null && !drop.some(row => row.id === (row.side === 'here' ? id : name)));
    };
    const set = suffix => id.slice(0, 63 - suffix.length) + '-' + suffix, full = from.slice(0, 16), names = [Object.hasOwn(known, id) && known[id], id, set(from.slice(0, 6)), set(full)].filter(Boolean);
    let name, n = 1;
    while (!await free(name = names.shift() || set(full + '-' + ++n)));
    given.add(name.toLowerCase());
    if (name !== id) out[id] = name;
  }
  return out;
}
// What was set aside before for notes that are not among these stays: links and threads still name them by it.
const memoryRenames = (known, ids, taken) => Object.assign(Object.create(null), Object.fromEntries(Object.entries(known || {}).filter(([id]) => !ids.includes(id))), taken);
// One note after the other: whole there, then gone here. What cannot be moved now (a file held by another program) stays for the next time.
// -> the ids that moved, with .sealed: those that cannot be read (said once in the log, not at every look).
async function moveMemoryNotes(from, to, ids, renamed) {
  const moved = [], sealed = sealedFilesIn('memory/project/' + from), stamp = async id => (await memoryPathStamp(path.join(memoryGroupDir(from), id + '.md'))).key;
  for (const id of ids) {
    const target = renamed[id] || id;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const before = await stamp(id), text = await memoryNoteText(from, id);
        if (text === undefined) break;
        const folder = memoryNotedIn(text, from), next = memoryTextNotedIn(text, folder === to ? '' : folder), there = await memoryNoteText(to, target);
        // Both sides have it: the later version stays.
        const ours = there === undefined || String(parseFrontmatter(text).updatedat || '') > String(parseFrontmatter(there).updatedat || ''), left = there === undefined ? next : ours ? memoryTextAlso(next, there) : memoryTextAlso(there, next);
        if (ours || left !== there) await writeMemoryNote(to, target, left);
        const now = await stamp(id);
        if (now === 'missing') { if (there === undefined) await unlinkMemoryNote(to, target); break; }   // deleted by the user meanwhile
        if (now !== before) continue;                                                                      // edited meanwhile: take the new text
        if (await unlinkMemoryNote(from, id)) moved.push(id);
        break;
      } catch (error) { if (await sealed.skip(error, id)) break; if (memoryBodyIsWorkDataError(error) || attempt === 3) { logEvent({ kind: 'memory_folder_note_held', id, code: String(error?.code || 'unknown') }); break; } }
    }
  }
  return sealed.tell(moved);
}
// The counts follow the notes: whatever is there now and no longer here. So it also finishes what a crash cut off. whole: nothing stays behind.
async function moveMemoryUsage(from, to, renamed, whole = false) {
  const here = new Set(await memoryNoteIds(from)), there = new Set(await memoryNoteIds(to)), old = 'project:' + from + ':';
  await mutateMemoryUsageState(entries => {
    let changed = false;
    for (const name of Object.keys(entries)) {
      const id = name.startsWith(old) ? name.slice(old.length) : '', target = renamed[id] || id, next = 'project:' + to + ':' + target;
      if (!id || here.has(id) || !(whole || there.has(target))) continue;
      if (there.has(target) && !entries[next]) entries[next] = entries[name];
      delete entries[name]; changed = true;
    }
    return changed;
  });
}

// Everything that still lies in this group goes to the project it belongs to now.
async function moveWholeMemoryGroup(from, to) {
  const ids = await memoryNoteIds(from), links = await memoryLinksForMove(from).catch(memorySealedAs([]));   // sealed: the file stays, and its links follow when it can be read
  if (!ids.length && !links.length && !Object.keys((await readMemoryUsageState()).entries).some(name => name.startsWith('project:' + from + ':'))) return [];
  const known = memoryFolderRows().get(from)?.renamed || {}, renamed = memoryRenames(known, ids, await memoryIdsTaken(from, to, ids, known));
  if (JSON.stringify(renamed) !== JSON.stringify(known)) await updateMemoryFolder(from, row => { row.renamed = renamed; });
  // Links first: one whose ends are not there yet means nothing, but a replaced note without its link would look valid. Once they are there
  // they are gone here, also while a note stays behind: brought again at every look, a link that was deleted there would come back.
  await addMemoryRelations(memoryGroup(to), links.map(row => ({ ...row, from: renamed[row.from] || row.from, to: renamed[row.to] || row.to })));
  const moved = await moveMemoryNotes(from, to, ids, renamed);
  await moveMemoryUsage(from, to, renamed, true);
  await dropMemoryRelations(memoryGroup(from), links);
  return moved;
}
// The notes that were written down in this folder come back out of the project. One that replaces, or is replaced by, a note that stays
// stays too: apart from each other the old one would look valid again.
// -> ids: go now; rest: belong to this folder, but cannot be read, or still lie in its old group; stay: how many are tied to one that stays
async function memoryNotesToTake(source, folder, { dest = '', only = null, links: known = null } = {}) {
  const here = new Map(), sealed = new Set();
  for (const id of await memoryNoteIds(source)) { const text = await memoryNoteOrSealed(source, id); if (text === null) sealed.add(id); if (text !== undefined) here.set(id, memoryNotedIn(text, source)); }
  const links = known || await memoryLinksForMove(source), there = new Set(dest ? await memoryNoteIds(dest) : []);
  for (const id of await memoryNotesOnTheWay(source, folder)) if (!here.has(id)) { here.set(id, folder); sealed.add(id); }
  const take = new Set([...here].filter(([id, noted]) => noted === folder && (!only || only.includes(id))).map(([id]) => id)), written = take.size;
  for (let changed = true; changed;) {
    changed = false;
    for (const row of links) if (row.confirmed === true && row.type === 'supersedes') for (const [one, other] of [[row.from, row.to], [row.to, row.from]])
      if (take.has(one) && !take.has(other) && here.has(other)) { take.delete(one); changed = true; }
  }
  // The links of a note that comes later go now: when its other end has left, nobody would know them any more.
  const goes = links.filter(row => [row.from, row.to].every(id => take.has(id) || (there.has(id) && !here.has(id))));
  return { ids: [...take].filter(id => !sealed.has(id)), rest: [...take].filter(id => sealed.has(id)), stay: written - take.size, links: goes };
}
// Some of the notes written down in this folder go from one project to another, with what links them among themselves.
async function carryMemoryNotes(source, dest, folder, only) {
  const { ids, rest, stay, links } = await memoryNotesToTake(source, folder, { dest, only }), renamed = await memoryIdsTaken(source, dest, ids);
  await addMemoryRelations(memoryGroup(dest), links.map(row => ({ ...row, from: renamed[row.from] || row.from, to: renamed[row.to] || row.to })));
  const moved = await moveMemoryNotes(source, dest, ids, renamed);
  await moveMemoryUsage(source, dest, renamed);
  // What pointed from a note that left to one that stayed has lost an end.
  await dropMemoryRelations(memoryGroup(source), links.concat((await readMemoryRelations('project', memoryGroup(source))).filter(row => moved.includes(row.from) || moved.includes(row.to))));
  return { ids, rest, stay, moved };
}
// The folder has turned away from the notes under its own address, which others still use. 3.3 knows only that address, so what it wrote
// there after a step back (not among `stayed`, no `folder:` line) is this folder's and goes where the folder is. -> how many are held
async function carryLateMemoryNotes(folder) {
  const stayed = new Set(memoryFolderRows().get(folder).stayed.map(id => id.toLowerCase())), dest = memoryProjectOfKey(folder), late = [];
  if (dest === memoryProjectOfGroup(folder)) return 0;
  for (const id of await memoryNoteIds(folder)) {
    const text = stayed.has(id.toLowerCase()) ? null : await memoryNoteOrSealed(folder, id);
    if (text && !parseFrontmatter(text).folder) late.push(id);
  }
  if (!late.length) return 0;
  const { ids, moved } = await carryMemoryNotes(folder, dest, folder, late);
  if (moved.length) await updateMemoryFolder(dest, row => { row.late = (Number(row.late) || 0) + moved.length; });
  return ids.length - moved.length;
}
async function takeMemoryNotesBack(folder, source) {
  const dest = memoryProjectOfKey(folder);
  if (dest === source) { await updateMemoryFolder(folder, row => { row.from = ''; row.rest = undefined; }); return { moved: [], stay: 0, left: 0, sealed: 0 }; }   // it has come back meanwhile
  // After the first pass only what could not come then: a note that somebody has put into the project since is meant to be there.
  const { ids, rest, stay, moved } = await carryMemoryNotes(source, dest, folder, memoryFolderRows().get(folder)?.rest);
  const held = ids.filter(id => !moved.includes(id)), later = [...held, ...rest], was = memoryFolderRows().get(folder);
  if (later.length ? String(was?.rest) !== String(later) : was?.from) await updateMemoryFolder(folder, row => { row.from = later.length ? source : ''; row.rest = later.length ? later : undefined; });
  return { moved, stay, left: held.length, sealed: rest.length };
}
// Called by 06da while it holds the chain. late: shown once above the input box ("2 more notes came in"). true: something is still held by
// another program, so look again soon. What cannot be read changes only when the converter has been at it: the next start is soon enough.
MemoryFolderHooks.sweep = async key => {
  const row = memoryFolderRows().get(key);
  let left = row?.from ? (await takeMemoryNotesBack(key, memoryProjectOfGroup(row.from)).catch(memorySealedAs({ left: 0 }))).left : 0;
  if (row?.stayed) left += await carryLateMemoryNotes(key).catch(memorySealedAs(0));
  const project = memoryProjectOfGroup(key);   // not the way of the folder (use): the way of the notes
  if (project === key) return left > 0;
  const moved = await moveWholeMemoryGroup(key, project).catch(memorySealedAs(null));
  if (!moved) return left > 0;
  if (moved.length) await updateMemoryFolder(key, next => { next.late = (Number(next.late) || 0) + moved.length; });
  return left > 0 || (await memoryNoteIds(key)).length > (moved.sealed?.length || 0);
};

// ── what the page shows ─────────────────────────────────────────────────────────────────────────────────────────
// Which notes those are, each in its version: whoever confirms that all of them go has seen these.
const memoryProjectMark = (notes, ids) => crypto.createHash('sha256').update(JSON.stringify([notes.map(note => note.id + ' ' + note.memoryVersion).sort(), ids.slice().sort()])).digest('hex').slice(0, 16);
async function listMemoryProjects() {
  const usage = (await readMemoryUsageState()).entries, used = new Map();
  for (const [name, entry] of Object.entries(usage)) { const key = /^project:([a-f0-9]{16}):/.exec(name)?.[1]; if (key && String(entry?.lastUsedAt || '') > (used.get(key) || '')) used.set(key, String(entry.lastUsedAt)); }
  const keys = (await memoryGroups()).filter(key => !memoryFolderRows().get(key)?.into);
  const out = (await Promise.all(keys.map(async key => {
    const notes = await memoryNotesOf(key).catch(() => []), row = memoryFolderRows().get(key) || {}, all = (await memoryNoteIds(key)).concat(await memoryNotesOnTheWay(key));
    const unread = all.length - notes.length;   // there, but in no list
    const folders = (await Promise.all(memoryProjectFolders(key).map(async own => { const place = await memoryGroupPath(own); return place && { key: own, path: place }; }))).filter(Boolean);   // no disk is asked here: this runs at every change of thread
    if (!notes.length && !(unread > 0) && ((!row.name && folders.length < 2) || (row.virtual && !folders.length))) return null;
    // Named after its own folder; if that one has left, after one that is still there.
    const own = memoryProjectOfKey(key) === key && await memoryGroupPath(key), place = own || folders[0]?.path || await memoryGroupPath(key) || '';
    return { key, name: row.name || path.basename(place) || place || key.slice(0, 8), parent: path.basename(path.dirname(place || '.')), count: notes.length, mark: memoryProjectMark(notes, all), ...(unread > 0 ? { unread } : {}), folders,
      lastUsedAt: notes.reduce((last, note) => (note.updatedAt > last ? note.updatedAt : last), used.get(key) || '') };
  }))).filter(Boolean);
  // Two projects of the same name are told apart by the folder above, everywhere.
  const names = out.map(row => row.name.toLowerCase());
  for (const row of out) { row.label = names.filter(name => name === row.name.toLowerCase()).length > 1 && row.parent ? row.parent + path.sep + row.name : row.name; delete row.parent; }
  // Still the same (someone began anew at the old address): the one that no folder leads to gets a number.
  const labels = new Map();
  for (const row of [...out].sort((a, b) => b.folders.length - a.folders.length || a.key.localeCompare(b.key))) {
    const known = row.label.toLowerCase(), count = (labels.get(known) || 0) + 1;
    labels.set(known, count);
    if (count > 1) row.label += ` (${count})`;
  }
  return out.sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt) || a.label.localeCompare(b.label));
}
async function describeMemoryFolder(cwd) {
  // The page asks at every change of thread: only another folder at this address is a reason to find out everything anew.
  let settled = await settleMemoryFolder(cwd);
  const now = await lookAtFolder(cwd);
  if (now.id && !sameFolderId(now.id, settled.id)) settled = await settleMemoryFolder(cwd, { again: true });
  const { hint, candidate } = settled, folder = projectKeyForCwd(cwd), key = memoryProjectOfKey(folder), config = await readConfig();
  // Threads without a folder of their own work in the default one: that is no new folder, and joining it would join them all.
  const fresh = hint === 'new' && folder !== projectKeyForCwd(normalizeCwd(config.defaultWorkspace, config.defaultWorkspace));
  const projects = await listMemoryProjects(), project = projects.find(row => row.key === key), others = projects.filter(row => row.key !== key);
  const folders = project ? project.folders : [{ key: folder, path: path.resolve(cwd) }];
  const late = [...memoryFolderRows()].filter(([own]) => memoryProjectOfGroup(own) === key).reduce((sum, [, row]) => sum + (Number(row.late) || 0), 0);
  const none = { ids: [], rest: [], stay: 0 }, noted = folders.length > 1 && project ? await memoryLinksForMove(key).catch(memorySealedAs([])).then(links => memoryNotesToTake(key, folder, { links })).catch(() => none) : none;
  return { ok: true, cwd, folder, project: project || { key, name: path.basename(path.resolve(cwd)) || cwd, label: path.basename(path.resolve(cwd)) || cwd, count: 0, folders, lastUsedAt: '' },
    hint: hint === 'new' && !(fresh && others.some(row => row.count)) ? '' : hint || (late ? 'late' : ''), late, noted: noted.ids.length, tied: noted.stay, sealed: noted.rest.length,
    candidate: hint === 'merge' ? others.find(row => row.key === candidate) || null : null, projects: others };
}

// ── what the page changes; all of it inside withMemoryFolders ───────────────────────────────────────────────────
const memoryGroupServesOthers = key => [...memoryFolderRows()].some(([own, row]) => own !== key && (row.use === key || row.into === key));
async function aboutMemoryFolder(cwd) { const { real, id } = await lookAtFolder(cwd); return { path: path.resolve(cwd), ...(real ? { real, id } : {}), past: false }; }   // what stands at this address now is not past
const decided = { quiet: true, auto: false, late: 0 };
// The folder leaves its project for `target`, or for a project of its own. The group under its address may still serve other folders, or
// keep notes: then only the folder turns away and a new group is made for it.
async function turnMemoryFolder(folder, cwd, target, more = {}) {
  // It takes its notes along, and those that could not go into the project before (held, or unreadable) still lie under its own address:
  // then it goes back there, and they are its own again under the ids they have.
  const back = more.from && !memoryFolderRows().get(folder)?.use ? await memoryNoteIds(folder) : [];
  // Notes or unreadable links that still lie there belong to the project it leaves, and stay on their way to it.
  const lies = await memoryGroupHasNotes(folder) || await memoryLinksForMove(folder).then(() => false, memorySealedAs(true));
  const about = await aboutMemoryFolder(cwd), stays = memoryGroupServesOthers(folder) || lies && !(more.from && back.length);
  const stayed = stays ? await memoryNoteIds(folder) : undefined;
  let use = target;
  if (!target && stays) {
    use = crypto.randomBytes(8).toString('hex');
    await updateMemoryFolder(use, row => { Object.assign(row, { virtual: true, name: path.basename(path.resolve(cwd)) || cwd }); });
  }
  await updateMemoryFolder(folder, row => {
    Object.assign(row, about, decided, { apart: false }, more);
    if (more.from !== undefined) row.rest = undefined;
    if (!stays) for (const id of back) if (row.renamed) delete row.renamed[id];
    if (target === folder) row.use = '';   // back to the notes under its own address
    else if (stays) row.use = use;
    else { row.use = ''; row.into = target; }
    row.stayed = row.use ? stayed : undefined;
  }, { reset: true });
  await passMemoryAddresses(folder);
}
async function bothMemoryRelationFiles(from, to, work) {   // nobody is writing links of either project while it changes hands
  return runKeyedChain(memoryRelationChains, memoryRelationsFile('project', memoryGroup(from)), () => runKeyedChain(memoryRelationChains, memoryRelationsFile('project', memoryGroup(to)), work));
}
// The whole file, so that links nobody can read do not outlive their notes.
async function removeMemoryRelationFile(key) {
  const file = memoryRelationsFile('project', memoryGroup(key));
  await runKeyedChain(memoryRelationChains, file, async () => {
    memoryLibraryWriteGeneration++;
    try { await fsp.unlink(file); } catch (error) { if (!isMissing(error)) throw error; } finally { memoryLibraryWriteGeneration++; }
  });
}
// What the person sees of two that are alike, and sends back with what is to go: if one of the two is another one by then, or gone, nothing is put together.
const MEMORY_PAIR_SHOWS = Object.freeze(['id', 'name', 'description', 'createdAt', 'updatedAt', 'memoryVersion']);   // memoryVersion: its file, for who writes into it by hand
async function similarMemoryNotes(from, to) {
  const there = await memoryNotesOf(to), show = note => Object.fromEntries(MEMORY_PAIR_SHOWS.map(key => [key, note[key]]));
  return (await memoryNotesOf(from)).flatMap(here => { const like = findMemoryProposalDuplicate(here, there, null)?.existing; return like ? [{ here: show(here), there: show(like) }] : []; });
}
// The person has chosen for this folder. An earlier name of it (same file number) where it is no longer found is past: after the next
// renaming only what was chosen since counts, so a separated folder does not find its way back by an old name. An address that still
// leads to it (a junction, another spelling) stays.
async function passMemoryAddresses(folder) {
  const id = memoryFolderRows().get(folder)?.id;
  for (const [own, row] of [...memoryFolderRows()]) {
    if (own === folder || row.past || !sameFolderId(row.id, id) || row.path && sameFolderId((await lookAtFolder(row.path)).id, id)) continue;
    await updateMemoryFolder(own, next => { next.past = true; });
  }
}
const memoryFolderActions = {
  async dismiss({ cwd, folder, key }) {
    for (const [own, { late }] of [...memoryFolderRows()]) if (late && memoryProjectOfGroup(own) === key) await updateMemoryFolder(own, row => { row.late = 0; });
    if (memoryFolderRows().get(folder)?.damaged) return { ok: true };
    await updateMemoryFolder(folder, row => { row.quiet = true; if (!row.path) row.path = path.resolve(cwd); });
    return { ok: true };
  },
  async keep({ cwd, folder }) {
    const about = await aboutMemoryFolder(cwd);
    for (const station of memoryProjectStations(folder)) if (memoryFolderRows().get(station)?.damaged) await updateMemoryFolder(station, () => {}, { reset: true });
    await updateMemoryFolder(folder, row => { Object.assign(row, about, decided); }, { reset: true });
    await passMemoryAddresses(folder);
    return { ok: true };
  },
  async fresh({ cwd, folder }) {
    await turnMemoryFolder(folder, cwd, '', { apart: true, from: '' });
    return { ok: true };
  },
  async join({ cwd, folder, key, target }) {
    if (!target) return memoryFolderRefusal('memory.project_gone', 'this project no longer exists');
    if (memoryFolderRows().get(target)?.damaged) await updateMemoryFolder(target, () => {}, { reset: true });
    if (target === key && !memoryFolderRows().get(folder)?.damaged) return { ok: true, unchanged: true };
    const alone = memoryProjectFolders(key).every(own => own === folder), count = alone ? (await memoryNoteIds(key)).length : 0;
    if (count) return memoryFolderRefusal('memory.folder_has_notes', 'this folder has notes of its own; put both together instead', { count });
    await turnMemoryFolder(folder, cwd, target);
    return { ok: true };
  },
  async merge({ cwd, folder, key, target, body }) {
    if (!target || target === key) return memoryFolderRefusal('memory.project_gone', 'this project no longer exists');
    const drop = (Array.isArray(body.drop) ? body.drop : []).filter(row => row && SKILL_ID_RE.test(String(row.id || '')) && ['here', 'there'].includes(row.side)), about = await aboutMemoryFolder(cwd);
    const has = { here: await memoryNotesOf(key), there: await memoryNotesOf(target) }, still = pair => ['here', 'there'].every(side => has[side].some(note => MEMORY_PAIR_SHOWS.every(name => String(note[name] || '') === String(pair[side]?.[name] || ''))));
    if (!drop.every(row => !row.pair || still(row.pair))) return { ...MEMORY_NOTE_CHANGED };
    const ids = await memoryNoteIds(key), taken = await memoryIdsTaken(key, target, ids, {}, drop);
    if ((await memoryLinksForMove(key).catch(memorySealedAs([]))).length) await memoryLinksForMove(target);   // refused here, or not at all
    // The one step that decides. Before it nothing has changed, after it everything belongs to the target, wherever it still lies.
    await bothMemoryRelationFiles(key, target, () => updateMemoryFolder(key, row => { Object.assign(row, decided, { apart: false, into: target, renamed: memoryRenames(row.renamed, ids, taken) }); }, { reset: true }));
    // What the person does not want goes first, there where it lies: once both sides are one, the same id is one file, the kept one.
    const dropped = [];
    for (const { side, id } of drop) { const group = side === 'here' ? key : target; if (await unlinkMemoryNote(group, id)) dropped.push('project:' + group + ':' + id); }
    if (dropped.length) await mutateMemoryUsageState(entries => { let changed = false; for (const name of dropped) if (entries[name]) changed = delete entries[name]; return changed; });
    const moved = await moveWholeMemoryGroup(key, target);
    await updateMemoryFolder(folder, row => { Object.assign(row, about, decided, { apart: false }); });
    await passMemoryAddresses(folder);
    const sealed = moved.sealed?.length || 0;
    return { ok: true, moved: moved.length, left: (await memoryNoteIds(key)).length - sealed, ...(sealed ? { sealed } : {}) };
  },
  async separate({ cwd, folder, key, body }) {
    if (memoryProjectFolders(key).every(own => own === folder)) return memoryFolderRefusal('memory.folder_alone', 'this folder already has a project of its own');
    // Sealed links, here or (when the notes go back there) under our own address: refused before anything has changed. Leaving them still works.
    if (body.take === true) for (const group of memoryFolderRows().get(folder)?.use ? [key] : [key, folder]) await memoryLinksForMove(group);
    await turnMemoryFolder(folder, cwd, '', { apart: true, from: body.take === true ? key : '' });
    const { moved, stay, left, sealed } = body.take === true ? await takeMemoryNotesBack(folder, key) : { moved: [], stay: 0, left: 0 };
    return { ok: true, moved: moved.length, stay, left, ...(sealed ? { sealed } : {}) };
  },
  async rename({ cwd, folder, key, target, body }) {
    const name = fmVal(body.name).slice(0, MEMORY_PROJECT_NAME_MAX), project = body.project ? target : key;
    if (!project) return memoryFolderRefusal('memory.project_gone', 'this project no longer exists');
    if (!name) return memoryFolderRefusal('request.field_required', 'name is required', { field: 'name' });
    await updateMemoryFolder(project, row => {
      row.name = name;
      if (project === folder && !row.path) row.path = path.resolve(cwd);
    });
    return { ok: true };
  },
  async delete({ key, target, body }) {
    const project = body.project ? target : key;
    if (!project) return memoryFolderRefusal('memory.project_gone', 'this project no longer exists');
    const groups = [...new Set([project, ...[...memoryFolderRows().keys()].filter(own => memoryProjectOfGroup(own) === project)])];
    const notes = await Promise.all(groups.map(memoryNoteIds)), count = notes.flat().length;   // includes unread notes
    const same = !body.mark || body.mark === memoryProjectMark(await memoryNotesOf(project).catch(() => []), (await memoryNoteIds(project)).concat(await memoryNotesOnTheWay(project)));   // as many can be others by now
    if (body.expect !== count || !same) return { ...memoryFolderRefusal('memory.project_changed', 'the number of notes has changed; look again before deleting', { count }), conflict: true };
    await MemoryFolderHooks.forgetStewardProject?.(own => memoryProjectOfKey(own) === project);
    let left = 0;
    for (const [index, group] of groups.entries()) {
      for (const id of notes[index]) if (!await unlinkMemoryNote(group, id)) left++;
      if (!left) await removeMemoryRelationFile(group);
    }
    if (left) return { ...memoryFolderRefusal('memory.project_partly_deleted', 'some notes are held by another program', { left }), unlinkFailed: true };
    await mutateMemoryUsageState(entries => { let changed = false; for (const name of Object.keys(entries)) if (groups.some(group => name.startsWith('project:' + group + ':'))) changed = delete entries[name]; return changed; });
    if (body.keepProject === true) {
      for (const group of groups) if (memoryFolderRows().get(group)?.late) await updateMemoryFolder(group, row => { row.late = 0; });
      // Emptied is not new: the line above the input box does not say so, and the folder does not go over to the notes of another checkout by itself.
      for (const own of memoryProjectFolders(project)) if (!memoryFolderRows().get(own)?.damaged) await updateMemoryFolder(own, row => { row.apart = true; });
      return { ok: true, deleted: count };
    }
    // The folders begin anew, each for itself. One that only turned away from its old group (use) keeps its own empty one.
    for (const group of groups) if (memoryFolderRows().has(group)) await updateMemoryFolder(group, row => { Object.assign(row, { into: '', name: row.virtual ? row.name : '', renamed: undefined, late: 0, auto: false, from: '', rest: undefined }); });
    return { ok: true, deleted: count };
  },
};
async function changeMemoryFolder(cwd, body) {
  const action = String(body.action || '');
  if (!Object.hasOwn(memoryFolderActions, action)) return memoryFolderRefusal('request.field_required', 'unknown action', { field: 'action' });
  await settleMemoryFolder(cwd);
  memoryFolderSettled.clear();   // from here on everybody who asks for a project waits until this is done
  try {
    return await withMemoryFolders(async () => {
      const folder = projectKeyForCwd(cwd), key = memoryProjectOfKey(folder), wanted = String(body.project || '');
      if (body.projectKey && body.projectKey !== key) return { ...memoryFolderRefusal('memory.folder_moved', 'this folder now uses another project'), conflict: true };
      const target = MEMORY_KEY_RE.test(wanted) && await fsp.stat(memoryGroupDir(wanted)).then(() => true, () => false) ? memoryProjectOfGroup(wanted) : '';
      const result = await memoryFolderActions[action]({ cwd, folder, key, target, body });
      logEvent({ kind: 'memory_folder', action, ok: result.ok, code: result.errorCode, moved: result.moved, deleted: result.deleted });
      if (result.ok && action !== 'preview') memoryLibraryChanged();   // a thread in this folder may have others now (06d)
      return result;
    });
  } finally { memoryFolderSettled.clear(); }
}
MemoryFolderHooks.handleApiRoutes = async function handleMemoryFolderApiRoutes(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/memory/folder') {
    const query = new URL(req.url, 'http://x').searchParams, { cwd, allowed } = await memoryRequestFolder({ cwd: query.get('cwd'), sessionId: query.get('sessionId') });
    if (!allowed) return send(res, apiFailure('memory.folder_not_open', {}, 'no thread works in this folder', 400));
    return send(res, json(await describeMemoryFolder(cwd)));
  }
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/folder') {
    const body = await readJsonBody(req) || {}, { cwd, allowed } = await memoryRequestFolder(body);
    if (!allowed) return send(res, apiFailure('memory.folder_not_open', {}, 'no thread works in this folder', 400));
    if (body.action === 'preview') {
      await settleMemoryFolder(cwd);
      const key = memoryProjectKey(cwd), target = MEMORY_KEY_RE.test(String(body.project || '')) ? memoryProjectOfGroup(body.project) : '';
      if (!target || target === key) return send(res, apiFailure('memory.project_gone', {}, 'this project no longer exists', 404));
      const sealed = (await readMemoryDir(memoryGroupDir(key), 'project')).sealed?.length || 0;   // these stay for now, and the page says so
      return send(res, json({ ok: true, count: (await memoryNoteIds(key)).length - sealed, ...(sealed ? { sealed } : {}), similar: await similarMemoryNotes(key, target) }));
    }
    const result = await changeMemoryFolder(cwd, body);
    return send(res, memoryFailureResponse(result, result.ok ? 200 : result.conflict ? 409 : result.unlinkFailed ? 500 : result.errorCode === 'memory.project_gone' ? 404 : 400));
  }
};
