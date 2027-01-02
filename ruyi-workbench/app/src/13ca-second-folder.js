// 13ca-second-folder.js - the page gives a thread additional folders, makes one read only, takes one away. What such a folder means: 03ab.
//
//   GET  /api/session/second-folder?sessionId=         { folders: [{ path, name, state, chosen, edit, off, held?, within? }], folder: the first or null }
//   POST /api/session/second-folder { sessionId, action, path }
//        add       opens the folder window of Windows and gives the thread what the person picks there, one or several -> { added, refused, cwd,
//                  cancelled? }. As picked they may be changed. Picked again, a folder that was read only may be changed again: more rights always go
//                  through that window. In a new thread with no folder of its own the first of several becomes the one it works in.
//        read_only one press: from now on nothing is changed there
//        remove    the thread has it no longer
//        working   a thread that has not talked yet works in this one, which it may change already
//
// path only says which folder of the list is meant (a page that knows one folder may leave it out while there is one). It never brings a new one: the
// routes need the token of the page, but the token is no proof of a person: any program that this person runs on this computer can ask for it
// (/api/bootstrap), so a command of a model could, too. What it could reach here is a window that asks the person, and what takes rights away.
// A handle refers only to picker results in this process. No thread, disk entry or global
// workspace permission exists while a task is being composed. Old handles fail closed.
const folderDrafts = new Map();
function rememberFolderDraft(head, previous) {
  const key = crypto.randomUUID();
  folderDrafts.delete(previous);
  folderDrafts.set(key, { head, root: dataRoot() });
  if (folderDrafts.size > 64) folderDrafts.delete(folderDrafts.keys().next().value);
  return key;
}
function folderDraft(key) {
  const entry = folderDrafts.get(key);
  return entry?.root === dataRoot() && !entry.busy ? entry : null;
}
ThreadHooks.claimFolders = async function claimFolders(key, open) {
  const entry = folderDraft(key);
  if (!entry) throw apiFailure('second_folder.changed', { expired: true }, 'Choose the folders again', 409);
  entry.busy = true;
  try {
    const result = await open(async session => {
      const config = await readConfig(), head = entry.head;
      if (head.pickedMain && session.cwd === head.cwd && (SecondFolder.objection(head.cwd, session, config, undefined, true) || fs.realpathSync.native(head.cwd) !== head.cwd))
        throw apiFailure('second_folder.changed', { path: head.cwd }, 'Choose the folder again', 409);
      await SecondFolder.acceptDraft(head, session, config);
    });
    folderDrafts.delete(key);
    return result;
  } finally { entry.busy = false; }
};
async function pendingFolderHead(body) {
  const previous = folderDraft(body.draft)?.head;
  if (body.draft && !previous || !body.draft && body.action !== 'add') return null;
  const cwd = typeof body.cwd === 'string' && body.cwd || '';
  return SecondFolder.preview({ cwd: cwd || (await readConfig()).defaultWorkspace || os.homedir(),
    implicitWorkspace: !cwd, messages: [], pickedMain: !!previous?.pickedMain && previous.cwd === cwd }, previous);
}

let secondFolderWindow = false;
ThreadHooks.secondFolder = async function secondFolder(req, res) {
  if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
  const body = req.method === 'GET' ? { sessionId: new URL(req.url, 'http://x').searchParams.get('sessionId') || '' } : await readJsonBody(req), id = safeSessionId(body?.sessionId);
  const draft = !id && req.method === 'POST' && typeof body?.draft === 'string';
  if (!id && !draft) return send(res, apiSessionIdInvalid());
  const pending = draft && await pendingFolderHead(body);
  if (draft && !pending) return send(res, apiFailure('second_folder.changed', { expired: true }, 'Choose the folders again', 409));
  const thread = async () => { if (draft) return pending; const head = await readSessionHeadResilient(id); return head && head.id === id && head.kind !== 'steward' && id !== STEWARD_SESSION_ID && !sessionSaveIsTombstoned(head) ? head : null; };
  let head = await thread();
  if (!head) return send(res, apiSessionNotFound());
  const empty = thread => !Number(thread.turnSeq) && !(thread.messages?.length ?? thread.messageCount) && !activeChildren.has(id) && !turnSettlers.has(id);
  const reply = async more => {
    const folders = SecondFolder.views(head, await readConfig()).map(({ real, ...folder }) => folder);
    return send(res, json({ ok: true, folder: folders[0] || null, folders, ...more }));
  };
  // This switch is local to the thread. Never add a picker result to the globally writable workspace list.
  async function move(name, automatic, config) {
    const changed = new Error('thread changed');
    const location = () => { try { return fs.realpathSync.native(name); } catch { return ''; } };
    const at = location();
    if (!at) return '';
    if (draft) {
      if (SecondFolder.objection(name, head, config, at, true)) return '';
      Object.assign(head, { cwd: at, implicitWorkspace: false, pickedMain: true });
      await SecondFolder.remove(head, name);
      return at;
    }
    const saved = await updateSessionMeta(id, { cwd: at }, { assertCurrent(current) {
      if (!empty(current) || current.cwd !== head.cwd || automatic && !current.implicitWorkspace
          || SecondFolder.objection(name, current, config, at, true) || location() !== at
          || !automatic && !SecondFolder.views(current, config).some(item => item.path === name && item.real === at && item.edit)) throw changed;
    } }).catch(error => { if (error !== changed) throw error; });
    if (!saved) return '';
    head = saved;
    if (SecondFolderHooks.has(head)) await SecondFolder.remove(id, name);
    return saved.cwd;
  }
  const did = async (what, more) => {
    if (draft) return reply({ draft: rememberFolderDraft(head, body.draft), ...more });
    ActivityHooks.record('you', 'second_folder', { sessionId: id, did: what });
    logEvent({ kind: 'second_folder', sessionId: id, did: what });
    RUYI_EVENTS.emit('thread.state', { sessionId: id });
    return reply(more);
  };
  if (req.method === 'GET') return reply();
  if (['read_only', 'remove', 'working'].includes(body.action)) {
    const config = await readConfig(), all = SecondFolder.views(head, config);
    const item = body.action !== 'working' && body.path === undefined && all.length === 1 ? all[0] : all.find(row => row.path === body.path);
    if (!item) return send(res, apiFailure('second_folder.missing', {}, 'folder is not listed for this thread', 409));
    if (body.action === 'working') {
      const cwd = item.edit && await move(item.path, false, config);
      if (!cwd) return send(res, apiFailure('second_folder.changed', {}, 'folder or thread changed', 409));
      return did('working', { cwd });
    }
    if (body.action === 'read_only') { await SecondFolder.readOnly(pending || id, item.path); return did('read_only'); }
    await SecondFolder.remove(pending || id, item.path);
    return did('removed');
  }
  if (body.action !== 'add') return send(res, apiFailure('request.action_unknown', {}, 'unknown action', 400));
  if (secondFolderWindow) return send(res, apiFailure('second_folder.window_open', {}, 'a folder window is open already', 409));
  secondFolderWindow = true;
  try {
    const config = await readConfig(), now = SecondFolder.view(head, config), title = draft ? (stewardSpeaksEnglish(config) ? 'New task' : '新任务') : sessionDisplayTitle(head).slice(0, 40);
    const automatic = head.implicitWorkspace && empty(head), english = stewardSpeaksEnglish(config);
    const picked = await DesktopShell.pickFolder({ multiple: true, initialDir: now?.state === 'ok' ? now.path : path.dirname(String(head.cwd || '')),
      title: english ? `Folders for “${title}”. Files may be changed.${automatic ? ' With multiple folders, the first becomes the working folder.' : ''}`
        : `给「${title}」加文件夹，可以改里面的文件${automatic ? '。多选时，第一个用作工作文件夹' : ''}` });
    if (picked?.ok !== true) return send(res, apiFailure('second_folder.window_failed', {}, String(picked?.error || 'no folder window'), 409));
    if (picked.cancelled || !picked.paths?.length) return reply({ cancelled: true });
    const local = [], refused = [];
    await privacyInspectionSegment(async () => {
      for (const dir of picked.paths) {
        try {
          if (/^[\\/]{2}/.test(dir)) throw Error('UNC');
          await privacyInspectLocalPath(dir);
          local.push(dir);
        } catch { refused.push({ path: dir, code: 'network' }); }
      }
    });
    head = await thread();   // the window may have been open for two minutes
    if (!head) return send(res, apiSessionNotFound());
    const latest = await readConfig();
    let cwd = '';
    if (automatic && head.implicitWorkspace && empty(head) && picked.paths.length > 1 && local[0] === picked.paths[0]) {
      const first = local[0];
      if (!SecondFolder.objection(first, head, latest, undefined, true)) {
        cwd = await move(first, true, latest);
        if (cwd) local.shift();
      }
    }
    const result = local.length ? await SecondFolder.add(pending || id, local, head, latest) : { added: [], refused: [] };
    refused.push(...result.refused);
    if (picked.paths.length === 1 && refused.length) {
      const no = refused[0];
      return send(res, apiFailure('second_folder.' + no.code, { folder: no.folder || no.path, path: no.path }, 'folder refused: ' + no.code, 409));
    }
    const response = { added: result.added, refused, cwd };
    return cwd || result.added.length ? await did('added', response) : reply(response);
  } finally { secondFolderWindow = false; }
};
