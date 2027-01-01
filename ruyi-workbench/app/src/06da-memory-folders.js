// ============================================================================
// 3.4 忆2: a project owns the notes, a folder only leads to it.
//
// Every group memory/project/<16 hex>/ is a project. A folder leads to the group whose name is the hash of its address, as always.
// folder.json beside the notes says where that is not enough:
//   path, real, id   the folder of this group: its address, its real address, and (NTFS) its number and birth, to know it again
//   into             the notes of this group belong to that project now (joined, or both put together)
//   use              only the FOLDER of this group goes elsewhere; the group itself still serves other folders
//   stayed           with use: the notes that were there when the folder turned away; a later one without `folder:` is 3.3's and follows it
//   from             a move back out of that project is not finished yet;  rest: only these notes are still to come (06d: held, or unreadable)
//   renamed          ids that were taken there when the notes moved: { old: new }
//   name             what the user calls the project;  virtual: a project without a folder address of its own
//   late             notes that came in later (written by 3.3 after a step back, or left behind by a crash) and were not shown yet
//   auto / apart / quiet   recognised by Ruyi / separated by the user, never joined again by itself / the user has been asked
//   past     an address the folder had left when the person last chose for it: not used to recognise it again, until the folder is back
// Without the file everything is as it was before 3.4.
//
// Rule for the 16 hex: what is STORED (threads, cards, notes of the steward) stays the key of the folder, as in 3.3. What is
// COMPARED or used as a place goes through memoryProjectKey / sameMemoryProject.
// No outgoing edge into the dependency ring: 06d gives the helpers of the program (MemoryFolderHooks.host), 13bu the moving itself.
// ============================================================================
const MemoryFolderHooks = { host: {} };   // sweep(groupKey) 13bu; forgetStewardProject(belongs) 13j; handleApiRoutes 13bu
const MemoryFolders = ((fs, fsp, path, crypto, host) => {
const MEMORY_KEY_RE = /^[a-f0-9]{16}$/;
const MEMORY_FOLDER_LOOK_MS = 1500, MEMORY_FOLDER_RECOGNISE_MS = 4000;   // a drive that does not answer must not hold up a message (host.lookMs: tests)

// The key of a folder: sha256 of its address (win32: lower case), 16 hex. Kept from 3.3 to the letter.
function projectKeyForCwd(cwd) {
  let p = path.resolve(String(cwd || ''));
  if (process.platform === 'win32') p = p.toLowerCase();
  return crypto.createHash('sha256').update(p, 'utf8').digest('hex').slice(0, 16);
}
function memoryGroupDir(key) { return path.join(host.paths.memory, 'project', key); }
// Stands for a project where a function of 06d wants a folder: { memoryGroup: key }.
const memoryGroup = key => ({ memoryGroup: key });

function cleanMemoryFolderRow(raw) {
  const key = value => (MEMORY_KEY_RE.test(String(value || '')) ? String(value) : ''), out = { ...raw };
  for (const field of ['into', 'use', 'from']) { out[field] = key(raw[field]); if (!out[field]) delete out[field]; }
  for (const field of ['name', 'path', 'real']) if (typeof raw[field] !== 'string' || !raw[field].trim()) delete out[field];
  const id = raw.id && typeof raw.id === 'object' ? raw.id : null;
  if (id && [id.volume, id.file, id.born].every(part => /^\d+$/.test(String(part)))) out.id = { volume: String(id.volume), file: String(id.file), born: String(id.born) }; else delete out.id;
  const renamed = Object.entries(raw.renamed && typeof raw.renamed === 'object' ? raw.renamed : {}).filter(pair => pair.every(id => host.SKILL_ID_RE.test(String(id))));
  if (renamed.length) out.renamed = Object.assign(Object.create(null), Object.fromEntries(renamed)); else delete out.renamed;   // an id can be called like something that each object has
  if (out.use && Array.isArray(raw.stayed)) out.stayed = raw.stayed.filter(note => host.SKILL_ID_RE.test(String(note))); else delete out.stayed;
  if (out.from && Array.isArray(raw.rest)) out.rest = raw.rest.filter(note => host.SKILL_ID_RE.test(String(note))); else delete out.rest;
  return out;
}
// strictRead: a slip that cannot be read or understood is never taken for "no slip"; the notes of this one folder wait (damaged).
function memoryFolderStore(key) {
  return host.DurableJsonStore.create({ id: 'memory-folder', file: () => path.join(memoryGroupDir(key), 'folder.json'), schemaVersion: 1, strictRead: true, cache: false, quarantine: false,
    defaultValue: () => ({ schema: 1 }), sanitize: cleanMemoryFolderRow });
}

// key -> row, in memory because projectKeyForCwd is synchronous and asked everywhere. Read once, then kept by updateMemoryFolder.
let memoryFolderTable = null;
function memoryFolderRows() {
  if (memoryFolderTable) return memoryFolderTable;
  const rows = new Map(), base = path.join(host.paths.memory, 'project');
  let names = [];
  try { names = fs.readdirSync(base); } catch { /* no project has notes yet */ }
  for (const key of names) {
    if (!MEMORY_KEY_RE.test(key) || !fs.existsSync(path.join(base, key, 'folder.json'))) continue;
    try { rows.set(key, memoryFolderStore(key).readSync()); } catch { rows.set(key, { damaged: true }); }
  }
  return (memoryFolderTable = rows);
}
// The same 16 hex can mean a folder or a group of notes, and after the first folder of a project has left (use) the two go different ways:
//   a FOLDER goes by use, then into (memoryProjectOfKey: threads, cards, notes of the steward);
//   a GROUP goes by into alone (memoryProjectOfGroup: into, from, and the project somebody chose in the list).
// The stations on the way; the last one is the project. A ring (never written by us) ends where it began.
function memoryGroupStations(key) {
  const rows = memoryFolderRows(), out = [key];
  for (let next = rows.get(key)?.into; next && !out.includes(next); next = rows.get(next)?.into) out.push(next);
  return out;
}
const memoryProjectStations = key => memoryGroupStations(memoryFolderRows().get(key)?.use || key);
const memoryProjectOfKey = key => memoryProjectStations(key).at(-1);
const memoryProjectOfGroup = key => memoryGroupStations(key).at(-1);
function memoryProjectKey(cwd) {
  if (cwd && typeof cwd === 'object') return String(cwd.memoryGroup);
  return memoryProjectOfKey(projectKeyForCwd(cwd));
}
const sameMemoryProject = (left, right) => left === right || (!!left && !!right && memoryProjectOfKey(left) === memoryProjectOfKey(right));
// What a thread or a card stored as its project: the folder, as in 3.3, or the project itself (memorySelectionKey). The latter still
// means this folder's project after the first folder of that project has left, although its key as a folder then leads elsewhere.
const memoryStoredFor = (stored, folderKey) => sameMemoryProject(stored, folderKey) || stored === memoryProjectOfKey(folderKey);
// Folders that lead to this project (their keys).
function memoryProjectFolders(key) {
  const out = [...memoryFolderRows()].filter(([own, row]) => !row.virtual && memoryProjectOfKey(own) === key).map(([own]) => own);
  if (!out.includes(key) && !memoryFolderRows().get(key)?.virtual && memoryProjectOfKey(key) === key) out.push(key);
  return out;
}
// A thread keeps "this note is off" under the id and the folder of that day. If the note got another id when it moved, both count.
function memoryIdsAlong(id, stations) {
  const out = [id];
  for (const station of stations) {
    const next = memoryFolderRows().get(station)?.renamed?.[out.at(-1)];
    if (next && !out.includes(next)) out.push(next);
  }
  return out;
}
const memoryIdsSince = (id, folderKey) => memoryIdsAlong(id, folderKey && memoryFolderRows().size ? memoryProjectStations(folderKey) : []);
// Did the note that a thread stored under this id and this folder stand at that place { projectKey, id }? Where two projects were put together the other one's
// notes have stood in the same project by now, under the same id.
function memoryStoodAt(id, folderKey, place) {
  const at = { id }, is = key => key === place.projectKey && at.id === place.id;
  return is(folderKey) || memoryProjectStations(folderKey).some(key => { if (is(key)) return true; at.id = memoryFolderRows().get(key)?.renamed?.[at.id] || at.id; return false; });
}
// What a thread stores for a note it has just chosen: the folder, as in 3.3. Only where the id means another note when it comes from
// this folder's old notes (renamed) the project itself is stored.
const memorySelectionKey = (id, folderKey) => (memoryIdsSince(id, folderKey).length > 1 ? memoryProjectOfKey(folderKey) : folderKey);
// A new note takes an id that one of this group gave up when the notes moved: from now on the id means the new one.
async function forgetMemoryRename(key, id) {
  if (memoryFolderRows().get(key)?.renamed?.[id]) await withMemoryFolders(() => updateMemoryFolder(key, row => { if (row.renamed) delete row.renamed[id]; }));
}
// Notes are not written while a slip on the way is damaged, or while a new folder does not answer: they could land in the wrong project.
function memoryFolderDamaged(cwd) {
  if (!cwd || typeof cwd === 'object') return null;
  const rows = memoryFolderRows(), key = projectKeyForCwd(cwd);
  if (memoryFolderUnknown.has(key)) return { ok: false, conflict: true, errorCode: 'memory.folder_slow', errorParams: { name: path.basename(path.resolve(cwd)) }, error: 'This folder does not answer, so it is not known yet which project it belongs to. Nothing was saved; try again in a moment.' };
  return rows.size && [key, ...memoryProjectStations(key)].some(station => rows.get(station)?.damaged)
    ? { ok: false, conflict: true, errorCode: 'memory.folder_damaged', errorParams: { name: path.basename(path.resolve(cwd)) }, error: 'The record of which project this folder belongs to cannot be read. Choose the project again; until then no new note is saved here.' } : null;
}

// What Ruyi itself puts into a group that a folder has turned away from belongs there: only what 3.3 writes follows that folder.
// Inside withMemoryFolders.
async function keepMemoryNoteHere(key, id) {
  const stayed = memoryFolderRows().get(key)?.stayed;
  if (stayed && !stayed.includes(id)) await updateMemoryFolder(key, row => { row.stayed = [...(row.stayed || []), id]; });
}

// Everything that changes or looks at the slips happens one after another, moves included: whoever asks for the project of a folder waits.
const memoryFolderChain = new Map(), memoryFolderSettled = new Map(), memoryFolderUnknown = new Set();   // the last: new folders that did not answer
const withMemoryFolders = work => host.runKeyedChain(memoryFolderChain, 'folders', work);
// Only inside withMemoryFolders. change(row) alters it in place. reset: put a damaged slip aside and begin anew.
async function updateMemoryFolder(key, change, { reset = false } = {}) {
  const store = memoryFolderStore(key);
  let row;
  try { row = await store.read(); }
  catch (error) {
    if (!reset) throw error;
    await host.keepDamagedCopy(store.filePath());
    row = { schema: 1 };
  }
  const leads = one => JSON.stringify([one?.into || '', one?.use || '', one?.renamed || {}]), led = leads(row);
  change(row);
  for (const field of Object.keys(row)) if (row[field] === '' || row[field] === false || row[field] === undefined) delete row[field];
  memoryFolderRows().set(key, await store.write(row));
  if (leads(row) !== led) MemoryFolderHooks.projectsMoved?.();   // who works in this folder has the notes of another project now
  return row;
}

const memoryFolderKey = file => projectKeyForCwd(file);
const isMissing = error => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
// Disks are asked with a limit. What does not come back in time stays asked: until it does nobody waits for it again, and it is not
// started a second time (a few hanging requests would block every other file of the program).
const memoryFolderAsked = new Map();
async function inTime(name, limit, work, slow) {
  let asked = memoryFolderAsked.get(name);
  if (!asked) memoryFolderAsked.set(name, asked = { late: false, answer: work().finally(() => memoryFolderAsked.delete(name)) });
  if (asked.late) return slow;
  let timer;
  try { return await Promise.race([asked.answer, new Promise(resolve => { timer = setTimeout(() => { asked.late = true; resolve(slow); }, host.lookMs || limit); })]); }
  finally { clearTimeout(timer); }
}
// What this folder is: { real, id }. The number counts only on NTFS (a file number there carries its use count in the upper 16 bits,
// so it is never small; FAT and exFAT make theirs up) and never over the network. gone: nothing is at this address any more.
// slow: no answer yet, so nothing is known.
function lookAtFolder(folder) {
  if (host.folderHangs?.(path.resolve(folder))) return Promise.resolve({ gone: false, slow: true });   // a turn has asked it and has no answer yet
  return inTime('look ' + path.resolve(folder), MEMORY_FOLDER_LOOK_MS, async () => {
    try {
      const [stat, real] = await Promise.all([fsp.stat(folder, { bigint: true }), fsp.realpath(folder)]);
      if (!stat.isDirectory()) return { gone: false };
      const counts = !real.startsWith('\\\\') && stat.ino > 0n && stat.birthtimeNs > 0n && (process.platform !== 'win32' || stat.ino >= 0x1000000000000n);
      return { real, ...(counts ? { id: { volume: String(stat.dev), file: String(stat.ino), born: String(stat.birthtimeNs) } } : {}) };
    } catch (error) { return { gone: isMissing(error) }; }
  }, { gone: false, slow: true });
}
const sameFolderId = (a, b) => !!a && !!b && a.volume === b.volume && a.file === b.file && a.born === b.born;
async function samePlace(a, b) {
  if (memoryFolderKey(a) === memoryFolderKey(b)) return true;
  const [left, right] = await Promise.all([lookAtFolder(path.dirname(a)), lookAtFolder(path.dirname(b))]);
  return !!left.real && !!right.real && path.basename(a).toLowerCase() === path.basename(b).toLowerCase() && memoryFolderKey(left.real) === memoryFolderKey(right.real);
}
// The other checkouts of this repository, main one first. Both sides must name each other; one side alone can be forged. Runs no Git.
// The paths come out of files that anybody may have written: one that leads to another computer is never opened.
async function registeredCheckouts(folder) {
  const text = async file => String(await fsp.readFile(file, 'utf8')).slice(0, 4096), own = path.join(folder, '.git');
  const named = async file => {
    const target = path.resolve(path.dirname(file), (await text(file)).replace(/^gitdir:\s*/, '').trim());
    if (/^[\\/]{2}/.test(target) && path.parse(target).root.toLowerCase() !== path.parse(folder).root.toLowerCase()) throw Error('another computer');
    return target;
  };
  try {
    let common = own;
    const what = await fsp.lstat(own);
    if (!what.isDirectory()) {
      if (!what.isFile()) return [];
      const record = await named(own);
      if (path.basename(path.dirname(record)) !== 'worktrees' || !await samePlace(await named(path.join(record, 'gitdir')), own)) return [];
      common = path.dirname(path.dirname(record));
    }
    const out = path.basename(common) === '.git' && common !== own ? [path.dirname(common)] : [];
    for (const name of (await fsp.readdir(path.join(common, 'worktrees')).catch(() => [])).slice(0, 200)) {
      const record = path.join(common, 'worktrees', name);
      const link = await named(path.join(record, 'gitdir')).catch(() => '');
      if (link && path.basename(link) === '.git' && !await samePlace(link, own) && await samePlace(await named(link).catch(() => ''), record).catch(() => false)) out.push(path.dirname(link));
    }
    return out;
  } catch { return []; }
}
const memoryGroups = async () => (await fsp.readdir(path.join(host.paths.memory, 'project')).catch(() => [])).filter(name => MEMORY_KEY_RE.test(name));
// By the names of the files, so a note that cannot be read counts as well.
const memoryNoteIds = async key => (await fsp.readdir(memoryGroupDir(key)).catch(() => [])).filter(name => /\.md$/i.test(name)).map(name => name.slice(0, -3)).filter(id => host.SKILL_ID_RE.test(id));
const memoryGroupHasNotes = async key => (await memoryNoteIds(key)).length > 0;
// Notes of this project that still lie in the group of a folder that came to it: another program holds them, or they are in the form of
// the withdrawn encryption (3.3) and nobody can read them. They are not in the list, but they are there, under the ids they will have.
async function memoryNotesOnTheWay(project, only = '') {   // only: those in this one group
  const groups = [...memoryFolderRows().keys()].filter(key => key !== project && (!only || key === only) && memoryProjectOfGroup(key) === project);
  return (await Promise.all(groups.map(async key => (await memoryNoteIds(key)).map(id => memoryIdsAlong(id, memoryGroupStations(key)).at(-1))))).flat();
}
// All that will still come to this project: those, and what a folder that left another project could not take along yet (rest).
async function memoryNotesExpected(project) {
  const rest = [...memoryFolderRows()].filter(([key, row]) => row.rest && memoryProjectOfKey(key) === project).flatMap(([, row]) => row.rest);
  return (await memoryNotesOnTheWay(project)).concat(rest);
}
// Where a group's folder was: its slip, else the meta.json that every version writes.
async function memoryGroupPath(key) {
  const row = memoryFolderRows().get(key);
  if (row?.virtual) return '';
  if (row?.path) return row.path;
  const meta = host.safeJsonParse(await fsp.readFile(path.join(memoryGroupDir(key), 'meta.json'), 'utf8').catch(() => ''), null);
  return meta && typeof meta.path === 'string' ? meta.path : '';
}
// The project this folder can be PROVEN to belong to, or ''. Two different answers are no proof.
async function recogniseMemoryProject(key, folder, now) {
  const keys = (await memoryGroups()).filter(name => name !== key);
  const withNotes = async projects => { const out = []; for (const project of new Set(projects)) if (project !== memoryProjectOfKey(key) && await memoryGroupHasNotes(project)) out.push(project); return out; };
  const same = (await Promise.all(keys.map(async other => {
    const was = await memoryGroupPath(other), row = memoryFolderRows().get(other);
    if (!was || was.startsWith('\\\\')) return '';
    const there = await lookAtFolder(was);
    if (there.real) return sameFolderId(there.id, now.id) || (now.real && memoryFolderKey(there.real) === memoryFolderKey(now.real)) ? other : '';   // another spelling
    return there.gone && sameFolderId(row?.id, now.id) ? other : '';   // renamed or moved, and nothing is left at the old address
  }))).filter(Boolean);
  // past: an earlier name of this folder, from before the person last chosen where its notes are. It proves nothing any more.
  const here = await withNotes(same.filter(other => !memoryFolderRows().get(other)?.past).map(memoryProjectOfKey));
  if (here.length) return here.length === 1 ? here[0] : '';
  // Separated on purpose: its repository does not lead back either.
  if (same.some(other => memoryFolderRows().get(other)?.apart)) return '';
  const checkouts = await withNotes((await registeredCheckouts(folder)).map(other => memoryProjectKey(other)));
  return checkouts.length === 1 ? checkouts[0] : '';
}

// Find out once per start (again after a change, or when the page asks) where the notes of this folder are, finish an interrupted move,
// and take over by itself only what is proven. Never throws, never changes the answer for a folder that has notes of its own.
// hint: 'damaged' | 'replaced' | 'auto' | 'merge' (candidate) | 'new' | ''. id: what stood at this address when we looked.
// open: not finished (no answer yet, or a note is held by another program), so it is not kept and the next one who asks looks again.
function settleMemoryFolder(cwd, { again = false } = {}) {
  if (!cwd || typeof cwd !== 'string') return Promise.resolve({ hint: '' });
  const key = projectKeyForCwd(cwd);
  if (again || !memoryFolderSettled.has(key)) {
    const pending = withMemoryFolders(() => settleMemoryFolderNow(key, path.resolve(cwd))).then(settled => {
      if (settled.open && memoryFolderSettled.get(key) === pending) memoryFolderSettled.delete(key);
      return settled;
    }).catch(error => {
      if (memoryFolderSettled.get(key) === pending) memoryFolderSettled.delete(key);   // a slip that was held for a moment: look again next time
      try { host.logEvent({ kind: 'memory_folder_failed', code: String(error?.code || error?.message || 'unknown') }); } catch { /* only a note for us */ }
      return { hint: '' };
    });
    memoryFolderSettled.set(key, pending);
  }
  return memoryFolderSettled.get(key);
}
async function settleMemoryFolderNow(key, folder) {
  const rows = memoryFolderRows();
  for (const station of [key, ...memoryProjectStations(key)]) if (rows.get(station)?.damaged) {
    try { rows.set(station, await memoryFolderStore(station).read()); } catch { return { hint: 'damaged' }; }   // perhaps it was only held at that moment
  }
  const project = memoryProjectOfKey(key);
  let open = false;
  for (const [other, row] of [...rows])
    if ([row.into && memoryProjectOfGroup(row.into), row.from && memoryProjectOfGroup(row.from), row.from && memoryProjectOfKey(other), row.stayed && memoryProjectOfKey(other), row.stayed && memoryProjectOfGroup(other)].includes(project)) open = !!await MemoryFolderHooks.sweep?.(other) || open;
  const now = await lookAtFolder(folder), hasNotes = await memoryGroupHasNotes(project);
  const unknown = !rows.has(key) && !hasNotes && (await memoryGroups()).some(other => other !== key);
  memoryFolderUnknown.delete(key);
  if (now.slow && unknown) memoryFolderUnknown.add(key);
  if (!now.real) return { hint: '', open: open || !!now.slow };
  const settled = await settleKnownFolder(key, folder, now, hasNotes);
  if (settled.slow && unknown) memoryFolderUnknown.add(key);
  return { ...settled, id: now.id, open: open || !!settled.slow };
}
async function settleKnownFolder(key, folder, now, hasNotes) {
  const row = memoryFolderRows().get(key) || {};
  if (row.id && now.id && row.id.volume === now.id.volume && !sameFolderId(row.id, now.id) && hasNotes) return { hint: 'replaced' };
  const about = { path: folder, real: now.real, id: now.id };
  // The folder stands at this address again: it is not a past one any more, whether or not there is anything to read here.
  if (row.past) await updateMemoryFolder(key, next => { Object.assign(next, about, { past: false }); });
  if (hasNotes || row.into || row.use) {
    if (!row.path || now.id && !sameFolderId(row.id, now.id)) await updateMemoryFolder(key, next => { Object.assign(next, about); });
    if (row.into || row.use || row.apart) return { hint: row.auto && !row.quiet ? 'auto' : '' };
  }
  if (row.apart) return { hint: '' };
  const candidate = await inTime('recognise ' + key, MEMORY_FOLDER_RECOGNISE_MS, () => recogniseMemoryProject(key, folder, now), null);
  if (candidate === null) return { hint: '', slow: true };
  if (candidate && !hasNotes && memoryProjectFolders(key).every(other => other === key)) {
    await updateMemoryFolder(key, next => { Object.assign(next, about, { into: candidate, auto: true }); });
    memoryFolderSettled.clear();
    return { hint: 'auto' };
  }
  if (row.quiet) return { hint: '' };
  return candidate ? { hint: 'merge', candidate } : { hint: hasNotes ? '' : 'new' };
}

  // Read the slips anew, as a start does.
  function forgetMemoryFolders() { memoryFolderTable = null; memoryFolderSettled.clear(); memoryFolderUnknown.clear(); }
  return { forgetMemoryFolders, MEMORY_KEY_RE, projectKeyForCwd, memoryGroupDir, memoryGroup, memoryFolderRows, memoryProjectStations, memoryProjectOfKey, memoryProjectOfGroup, memoryProjectKey, sameMemoryProject, memoryStoredFor, memoryStoodAt, forgetMemoryRename, keepMemoryNoteHere, memoryProjectFolders, memoryGroups, memoryIdsSince, memorySelectionKey, memoryFolderDamaged, memoryFolderSettled, withMemoryFolders, updateMemoryFolder, isMissing, lookAtFolder, sameFolderId, memoryNoteIds, memoryNotesOnTheWay, memoryNotesExpected, memoryGroupHasNotes, memoryGroupPath, settleMemoryFolder };
})(require('node:fs'), require('node:fs/promises'), require('node:path'), require('node:crypto'), MemoryFolderHooks.host);
const { MEMORY_KEY_RE, projectKeyForCwd, memoryGroupDir, memoryGroup, memoryFolderRows, memoryProjectStations, memoryProjectOfKey, memoryProjectOfGroup, memoryProjectKey, sameMemoryProject, memoryStoredFor, memoryStoodAt, forgetMemoryRename, keepMemoryNoteHere, memoryProjectFolders, memoryGroups, memoryIdsSince, memorySelectionKey, memoryFolderDamaged, memoryFolderSettled, withMemoryFolders, updateMemoryFolder, isMissing, lookAtFolder, sameFolderId, memoryNoteIds, memoryNotesOnTheWay, memoryNotesExpected, memoryGroupHasNotes, memoryGroupPath, settleMemoryFolder } = MemoryFolders;
