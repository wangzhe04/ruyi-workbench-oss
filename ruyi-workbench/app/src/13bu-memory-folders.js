// The project of a folder (3.4 忆3): use another project's notes, put two projects together, separate, rename, delete.
//
//   GET  /api/memory/folder?cwd=&sessionId=            which project this folder has, what the line above the input box says, all projects
//   POST /api/memory/folder { action, cwd, sessionId, ... }
//        join      { project }          use the notes of that project from now on, reading and writing (this folder has none of its own)
//        preview   { project }          before merging: how many notes would move, and the pairs that look alike
//        merge     { project, drop? }   both have notes: ours move there, nothing stays behind twice. drop: [{ side: here|there, id }]
//        separate  { take }             this folder gets a project of its own; take: with the notes that were written down here
//        keep | fresh                   a new folder stands at the old address (or the slip is damaged): go on with the notes | begin with none
//        rename    { name, project? }   delete { project?, expect }   dismiss (do not ask again here)
//
// A crash in the middle of moving: the slip (06da folder.json) is written first and says where everything belongs. As long as a note still
// lies in the old group the next look at the project moves it on (MemoryFolderHooks.sweep). The same brings in what 3.3 wrote there after
// a step back. Nothing here waits for the chain of a single note (memoryItemWriteChains): those wait for us. So a note that is saved or
// deleted in that very moment is noticed by its file, not by a lock.
const MEMORY_PROJECT_NAME_MAX = 80;
const memoryFolderRefusal = (code, error, params = {}) => ({ ok: false, errorCode: code, errorParams: params, error });
const memoryNotesOf = async key => [...(await readMemoryDir(memoryGroupDir(key), 'project')).values()];
const memoryNoteText = (key, id) => { const dir = memoryGroupDir(key); return readForUpdate(path.join(dir, id + '.md'), () => memoryBodyStore(dir, id).read()); };
const memoryNoteBody = text => text.replace(/^\uFEFF/, '').replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n?/, '').trim();
// The folder a note was written down in: its own line, else the project's own folder.
const memoryNotedIn = (text, group) => { const folder = String(parseFrontmatter(text).folder || ''); return MEMORY_KEY_RE.test(folder) ? folder : memoryFolderRows().get(group)?.virtual ? '' : group; };
function memoryTextNotedIn(text, folder) {
  const head = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n)(---[ \t]*(?:\r?\n|$))/.exec(text);
  if (!head) return folder ? `---\nfolder: ${folder}\n---\n\n${text}` : text;
  const lines = head[2].split(/\r?\n/).filter(line => !/^\s*folder\s*:/i.test(line));
  return head[1] + (folder ? [...lines, 'folder: ' + folder] : lines).join(head[3]) + head[3] + head[4] + text.slice(head[0].length);
}
// Is this the same note twice (a move that was cut off, or the same file taken over in two checkouts)?
function sameMemoryNote(a, b) {
  const left = parseFrontmatter(a), right = parseFrontmatter(b);
  return (!!left.createdat && left.createdat === right.createdat) || (left.name === right.name && memoryNoteBody(a) === memoryNoteBody(b));
}
async function writeMemoryNote(key, id, text) {
  memoryLibraryWriteGeneration++;
  try { await fsp.mkdir(memoryGroupDir(key), { recursive: true }); await memoryBodyStore(memoryGroupDir(key), id).write(text); } finally { memoryLibraryWriteGeneration++; }
}
async function unlinkMemoryNote(key, id) {
  memoryLibraryWriteGeneration++;
  try { await fsp.unlink(path.join(memoryGroupDir(key), id + '.md')); return true; }
  catch (error) { return isMissing(error); }
  finally { memoryLibraryWriteGeneration++; MemorySemanticHooks.changed?.(memoryGroup(key), memoryRetrievalKey({ scope: 'project', id })); }
}
// Which ids are taken over there by another note, and what ours are called then. The same answer after a crash.
async function memoryIdsTaken(from, to, ids) {
  const out = {}, over = new Set((await memoryNoteIds(to)).map(id => id.toLowerCase()));
  for (const id of ids) {
    if (!over.has(id.toLowerCase())) continue;
    const [here, there] = await Promise.all([memoryNoteText(from, id), memoryNoteText(to, id)]);
    if (here === undefined || there === undefined || sameMemoryNote(here, there)) continue;
    for (const length of [6, 16]) {
      out[id] = id.slice(0, 63 - length) + '-' + from.slice(0, length);
      const next = await memoryNoteText(to, out[id]);
      if (next === undefined || sameMemoryNote(here, next)) break;
    }
  }
  return out;
}
// One note after the other: whole there, then gone here. What cannot be moved now (a file held by another program) stays for the next time.
async function moveMemoryNotes(from, to, ids, renamed) {
  const moved = [], stamp = async id => (await memoryPathStamp(path.join(memoryGroupDir(from), id + '.md'))).key;
  for (const id of ids) {
    const target = renamed[id] || id;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const before = await stamp(id), text = await memoryNoteText(from, id);
        if (text === undefined) break;
        const folder = memoryNotedIn(text, from), next = memoryTextNotedIn(text, folder === to ? '' : folder), there = await memoryNoteText(to, target);
        // Both sides have it: the later version stays.
        if (there === undefined || String(parseFrontmatter(text).updatedat || '') > String(parseFrontmatter(there).updatedat || '')) await writeMemoryNote(to, target, next);
        const now = await stamp(id);
        if (now === 'missing') { if (there === undefined) await unlinkMemoryNote(to, target); break; }   // deleted by the user meanwhile
        if (now !== before) continue;                                                                      // edited meanwhile: take the new text
        if (await unlinkMemoryNote(from, id)) moved.push(id);
        break;
      } catch (error) { if (memoryBodyIsWorkDataError(error) || attempt === 3) { logEvent({ kind: 'memory_folder_note_held', id, code: String(error?.code || 'unknown') }); break; } }
    }
  }
  return moved;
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
const memoryNoteIds = async key => (await fsp.readdir(memoryGroupDir(key)).catch(() => [])).filter(name => /\.md$/i.test(name)).map(name => name.slice(0, -3)).filter(id => SKILL_ID_RE.test(id));

// Everything that still lies in this group goes to the project it belongs to now.
async function moveWholeMemoryGroup(from, to) {
  const ids = await memoryNoteIds(from), links = await readMemoryRelations('project', memoryGroup(from), { update: true });
  if (!ids.length && !links.length && !Object.keys((await readMemoryUsageState()).entries).some(name => name.startsWith('project:' + from + ':'))) return [];
  const taken = await memoryIdsTaken(from, to, ids);
  if (Object.keys(taken).length) await updateMemoryFolder(from, row => { row.renamed = { ...row.renamed, ...taken }; });
  const renamed = memoryFolderRows().get(from)?.renamed || {};
  // Links first: one whose ends are not there yet means nothing, but a replaced note without its link would look valid.
  await addMemoryRelations(memoryGroup(to), links.map(row => ({ ...row, from: renamed[row.from] || row.from, to: renamed[row.to] || row.to })));
  const moved = await moveMemoryNotes(from, to, ids, renamed);
  await moveMemoryUsage(from, to, renamed, true);
  if (!(await memoryNoteIds(from)).length) await dropMemoryRelations(memoryGroup(from), links);
  return moved;
}
// The notes that were written down in this folder come back out of the project. One that replaces, or is replaced by, a note that stays
// stays too: apart from each other the old one would look valid again.
async function memoryNotesToTake(source, folder, dest) {
  const here = new Map();
  for (const id of await memoryNoteIds(source)) { const text = await memoryNoteText(source, id); if (text !== undefined) here.set(id, memoryNotedIn(text, source)); }
  const links = await readMemoryRelations('project', memoryGroup(source), { update: true }), there = new Set(dest ? await memoryNoteIds(dest) : []);
  const take = new Set([...here].filter(([, noted]) => noted === folder).map(([id]) => id)), written = take.size;
  for (let changed = true; changed;) {
    changed = false;
    for (const row of links) if (row.confirmed === true && row.type === 'supersedes') for (const [one, other] of [[row.from, row.to], [row.to, row.from]])
      if (take.has(one) && !take.has(other) && here.has(other)) { take.delete(one); changed = true; }
  }
  return { ids: [...take], stay: written - take.size, links: links.filter(row => [row.from, row.to].every(id => take.has(id) || (there.has(id) && !here.has(id)))) };
}
async function takeMemoryNotesBack(folder, source) {
  const dest = memoryProjectOfKey(folder);
  if (dest === source) return { moved: [], stay: 0 };
  const { ids, stay, links } = await memoryNotesToTake(source, folder, dest), renamed = await memoryIdsTaken(source, dest, ids);
  await addMemoryRelations(memoryGroup(dest), links.map(row => ({ ...row, from: renamed[row.from] || row.from, to: renamed[row.to] || row.to })));
  const moved = await moveMemoryNotes(source, dest, ids, renamed);
  await moveMemoryUsage(source, dest, renamed);
  // What pointed from a note that left to one that stayed has lost an end.
  await dropMemoryRelations(memoryGroup(source), links.concat((await readMemoryRelations('project', memoryGroup(source))).filter(row => moved.includes(row.from) || moved.includes(row.to))));
  if (moved.length === ids.length) await updateMemoryFolder(folder, row => { row.from = ''; });
  return { moved, stay };
}
// Called by 06da while it holds the chain. late: shown once above the input box ("2 more notes came in").
MemoryFolderHooks.sweep = async key => {
  const row = memoryFolderRows().get(key);
  if (row?.from) await takeMemoryNotesBack(key, memoryProjectOfKey(row.from));
  const project = row?.into ? memoryProjectOfKey(row.into) : key;   // not the way of the folder (use): the way of the notes
  if (project === key) return;
  const moved = await moveWholeMemoryGroup(key, project);
  if (moved.length) await updateMemoryFolder(key, next => { next.late = (Number(next.late) || 0) + moved.length; });
};

// ── what the page shows ─────────────────────────────────────────────────────────────────────────────────────────
async function listMemoryProjects() {
  const usage = (await readMemoryUsageState()).entries, used = new Map();
  for (const [name, entry] of Object.entries(usage)) { const key = /^project:([a-f0-9]{16}):/.exec(name)?.[1]; if (key && String(entry?.lastUsedAt || '') > (used.get(key) || '')) used.set(key, String(entry.lastUsedAt)); }
  const keys = (await fsp.readdir(path.join(paths.memory, 'project')).catch(() => [])).filter(key => MEMORY_KEY_RE.test(key) && !memoryFolderRows().get(key)?.into);
  const out = (await Promise.all(keys.map(async key => {
    const notes = await memoryNotesOf(key).catch(() => []), row = memoryFolderRows().get(key) || {};
    const folders = await Promise.all(memoryProjectFolders(key).map(async own => { const place = await memoryGroupPath(own); return place && { key: own, path: place, missing: !!(await lookAtFolder(place)).gone }; }));
    if (!notes.length && (!row.name || row.virtual)) return null;
    const place = await memoryGroupPath(key) || folders.find(Boolean)?.path || '';
    return { key, name: row.name || path.basename(place) || place || key.slice(0, 8), parent: path.basename(path.dirname(place || '.')), count: notes.length, folders: folders.filter(Boolean),
      lastUsedAt: notes.reduce((last, note) => (note.updatedAt > last ? note.updatedAt : last), used.get(key) || '') };
  }))).filter(Boolean);
  // Two projects of the same name are told apart by the folder above, everywhere.
  const names = out.map(row => row.name.toLowerCase());
  for (const row of out) { row.label = names.filter(name => name === row.name.toLowerCase()).length > 1 && row.parent ? row.parent + path.sep + row.name : row.name; delete row.parent; }
  return out.sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt) || a.label.localeCompare(b.label));
}
async function describeMemoryFolder(cwd) {
  const { hint, candidate } = await settleMemoryFolder(cwd, { again: true }), folder = projectKeyForCwd(cwd), key = memoryProjectOfKey(folder);
  const projects = await listMemoryProjects(), project = projects.find(row => row.key === key), others = projects.filter(row => row.key !== key);
  const folders = project ? project.folders : [{ key: folder, path: path.resolve(cwd), missing: false }];
  const late = [...memoryFolderRows()].filter(([own]) => memoryProjectOfKey(own) === key).reduce((sum, [, row]) => sum + (Number(row.late) || 0), 0);
  const noted = folders.length > 1 && project ? (await memoryNotesToTake(key, folder).catch(() => ({ ids: [], stay: 0 }))) : { ids: [], stay: 0 };
  return { ok: true, cwd, folder, project: project || { key, name: path.basename(path.resolve(cwd)) || cwd, label: path.basename(path.resolve(cwd)) || cwd, count: 0, folders, lastUsedAt: '' },
    hint: hint === 'new' && !others.some(row => row.count) ? '' : hint || (late ? 'late' : ''), late, noted: noted.ids.length, tied: noted.stay,
    candidate: hint === 'merge' ? others.find(row => row.key === candidate) || null : null, projects: others };
}

// ── what the page changes; all of it inside withMemoryFolders ───────────────────────────────────────────────────
const memoryGroupServesOthers = key => [...memoryFolderRows()].some(([own, row]) => own !== key && (row.use === key || row.into === key));
async function aboutMemoryFolder(cwd) { const { real, id } = await lookAtFolder(cwd); return { path: path.resolve(cwd), ...(real ? { real, id } : {}) }; }
const decided = { quiet: true, auto: false, late: 0 };
// The folder leaves its project for `target`, or for a project of its own. The group under its address may still serve other folders, or
// keep notes: then only the folder turns away and a new group is made for it.
async function turnMemoryFolder(folder, cwd, target, more = {}) {
  const about = await aboutMemoryFolder(cwd), stays = memoryGroupServesOthers(folder) || (!memoryFolderRows().get(folder)?.into && await memoryGroupHasNotes(folder));
  let use = target;
  if (!target && stays) {
    use = crypto.randomBytes(8).toString('hex');
    await updateMemoryFolder(use, row => { Object.assign(row, { virtual: true, name: path.basename(path.resolve(cwd)) || cwd }); });
  }
  await updateMemoryFolder(folder, row => {
    Object.assign(row, about, decided, { apart: false }, more);
    if (stays) row.use = use; else { row.use = ''; row.into = target; }
  }, { reset: true });
}
async function bothMemoryRelationFiles(from, to, work) {   // nobody is writing links of either project while it changes hands
  return runKeyedChain(memoryRelationChains, memoryRelationsFile('project', memoryGroup(from)), () => runKeyedChain(memoryRelationChains, memoryRelationsFile('project', memoryGroup(to)), work));
}
async function similarMemoryNotes(from, to) {
  const there = await memoryNotesOf(to), show = note => ({ id: note.id, name: note.name, description: note.description, updatedAt: note.updatedAt });
  return (await memoryNotesOf(from)).flatMap(here => { const like = findMemoryProposalDuplicate(here, there, null)?.existing; return like ? [{ here: show(here), there: show(like) }] : []; });
}
const memoryFolderActions = {
  async dismiss({ cwd, folder, key }) {
    for (const own of memoryProjectFolders(key)) if (memoryFolderRows().get(own)?.late) await updateMemoryFolder(own, row => { row.late = 0; });
    if (memoryFolderRows().get(folder)?.damaged) return { ok: true };
    await updateMemoryFolder(folder, row => { row.quiet = true; if (!row.path) row.path = path.resolve(cwd); });
    return { ok: true };
  },
  async keep({ cwd, folder }) {
    const about = await aboutMemoryFolder(cwd);
    for (const station of memoryProjectStations(folder)) if (memoryFolderRows().get(station)?.damaged) await updateMemoryFolder(station, () => {}, { reset: true });
    await updateMemoryFolder(folder, row => { Object.assign(row, about, decided); }, { reset: true });
    return { ok: true };
  },
  async fresh({ cwd, folder }) {
    await turnMemoryFolder(folder, cwd, '', { apart: true });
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
    const taken = await memoryIdsTaken(key, target, await memoryNoteIds(key));
    // The one step that decides. Before it nothing has changed, after it everything belongs to the target, wherever it still lies.
    await bothMemoryRelationFiles(key, target, () => updateMemoryFolder(key, row => { Object.assign(row, decided, { apart: false, into: target, renamed: { ...row.renamed, ...taken } }); }, { reset: true }));
    const moved = await moveWholeMemoryGroup(key, target);
    await updateMemoryFolder(folder, row => { Object.assign(row, about, decided, { apart: false }); });
    const dropped = [];
    for (const { side, id } of drop) { const own = side === 'here' ? taken[id] || id : id; if (await unlinkMemoryNote(target, own)) dropped.push(own); }
    await mutateMemoryUsageState(entries => { let changed = false; for (const id of dropped) changed = delete entries['project:' + target + ':' + id] || changed; return changed; });
    return { ok: true, moved: moved.length, left: (await memoryNoteIds(key)).length };
  },
  async separate({ cwd, folder, key, body }) {
    if (memoryProjectFolders(key).every(own => own === folder)) return memoryFolderRefusal('memory.folder_alone', 'this folder already has a project of its own');
    await turnMemoryFolder(folder, cwd, '', { apart: true, from: body.take === true ? key : '' });
    const { moved, stay } = body.take === true ? await takeMemoryNotesBack(folder, key) : { moved: [], stay: 0 };
    return { ok: true, moved: moved.length, stay };
  },
  async rename({ key, target, body }) {
    const name = fmVal(body.name).slice(0, MEMORY_PROJECT_NAME_MAX), project = body.project ? target : key;
    if (!project) return memoryFolderRefusal('memory.project_gone', 'this project no longer exists');
    if (!name) return memoryFolderRefusal('request.field_required', 'name is required', { field: 'name' });
    await updateMemoryFolder(project, row => { row.name = name; });
    return { ok: true };
  },
  async delete({ key, target, body }) {
    const project = body.project ? target : key;
    if (!project) return memoryFolderRefusal('memory.project_gone', 'this project no longer exists');
    const count = (await memoryNoteIds(project)).length;
    if (body.expect !== count) return { ...memoryFolderRefusal('memory.project_changed', 'the number of notes has changed; look again before deleting', { count }), conflict: true };
    const groups = [...new Set([project, ...[...memoryFolderRows()].filter(([own, row]) => row.into && memoryProjectStations(row.into).at(-1) === project).map(([own]) => own)])];
    await MemoryFolderHooks.forgetStewardProject?.(own => memoryProjectOfKey(own) === project);
    let left = 0;
    for (const group of groups) {
      for (const id of await memoryNoteIds(group)) if (!await unlinkMemoryNote(group, id)) left++;
      if (!left) await updateMemoryRelations('project', memoryGroup(group), all => (all.length ? writeMemoryRelations('project', memoryGroup(group), []) : null));
    }
    if (left) return { ...memoryFolderRefusal('memory.project_partly_deleted', 'some notes are held by another program', { left }), unlinkFailed: true };
    await mutateMemoryUsageState(entries => { let changed = false; for (const name of Object.keys(entries)) if (groups.some(group => name.startsWith('project:' + group + ':'))) changed = delete entries[name]; return changed; });
    // The folders begin anew, each for itself. One that only turned away from its old group (use) keeps its own empty one.
    for (const group of groups) if (memoryFolderRows().has(group)) await updateMemoryFolder(group, row => { Object.assign(row, { into: '', name: row.virtual ? row.name : '', renamed: undefined, late: 0, auto: false, from: '' }); });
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
      const target = MEMORY_KEY_RE.test(wanted) && await fsp.stat(memoryGroupDir(wanted)).then(() => true, () => false) ? memoryProjectOfKey(wanted) : '';
      const result = await memoryFolderActions[action]({ cwd, folder, key, target, body });
      logEvent({ kind: 'memory_folder', action, ok: result.ok, code: result.errorCode, moved: result.moved, deleted: result.deleted });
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
      const key = memoryProjectKey(cwd), target = MEMORY_KEY_RE.test(String(body.project || '')) ? memoryProjectOfKey(body.project) : '';
      if (!target || target === key) return send(res, apiFailure('memory.project_gone', {}, 'this project no longer exists', 404));
      return send(res, json({ ok: true, count: (await memoryNoteIds(key)).length, similar: await similarMemoryNotes(key, target) }));
    }
    const result = await changeMemoryFolder(cwd, body);
    return send(res, memoryFailureResponse(result, result.ok ? 200 : result.conflict ? 409 : result.unlinkFailed ? 500 : result.errorCode === 'memory.project_gone' ? 404 : 400));
  }
};
