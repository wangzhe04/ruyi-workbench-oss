// 13ca-second-folder.js - 3.4 (plan 171, 多1): the page gives a thread a second folder, makes it read only, takes it away. What such a folder means: 03ab.
//
//   GET  /api/session/second-folder?sessionId=         { folder: null | { path, name, state, chosen, edit, off } }
//   POST /api/session/second-folder { sessionId, action }
//        add       opens the folder window of Windows and gives the thread what the person picks there -> { folder, cancelled? }. As picked it may be
//                  changed. Picked again, a folder that was read only may be changed again: more rights always go through that window.
//        read_only one press: from now on nothing is changed there
//        remove    the thread has only its own folder again
//
// The path is never taken from the request. The routes need the token of the page, like all that change something; but the token is no proof of a
// person: any program that this person runs on this computer can ask for it (/api/bootstrap), so a command of a model could, too. What it could reach
// here is a window that asks the person, and the two actions that take rights away.
let secondFolderWindow = false;
ThreadHooks.secondFolder = async function secondFolder(req, res) {
  if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
  const body = req.method === 'GET' ? { sessionId: new URL(req.url, 'http://x').searchParams.get('sessionId') || '' } : await readJsonBody(req), id = safeSessionId(body?.sessionId);
  if (!id) return send(res, apiSessionIdInvalid());
  const thread = async () => { const head = await readSessionHeadResilient(id); return head && head.id === id && head.kind !== 'steward' && id !== STEWARD_SESSION_ID && !sessionSaveIsTombstoned(head) ? head : null; };
  let head = await thread();
  if (!head) return send(res, apiSessionNotFound());
  const reply = async more => { const now = SecondFolder.view(head, await readConfig()); if (now) delete now.real; return send(res, json({ ok: true, folder: now, ...more })); };
  const did = async (what, work) => {
    await work;
    ActivityHooks.record('you', 'second_folder', { sessionId: id, did: what });
    logEvent({ kind: 'second_folder', sessionId: id, did: what });
    RUYI_EVENTS.emit('thread.state', { sessionId: id });   // the line on other pages that show this thread
    return reply();
  };
  if (req.method === 'GET') return reply();
  if (['read_only', 'remove'].includes(body.action) && !SecondFolderHooks.has(head)) return reply();   // taken away already, on another page
  if (body.action === 'read_only') return did('read_only', SecondFolder.readOnly(id));
  if (body.action === 'remove') return did('removed', SecondFolder.remove(id));
  if (body.action !== 'add') return send(res, apiFailure('request.action_unknown', {}, 'unknown action', 400));
  if (secondFolderWindow) return send(res, apiFailure('second_folder.window_open', {}, 'a folder window is open already', 409));
  secondFolderWindow = true;
  try {
    const config = await readConfig(), now = SecondFolder.view(head, config), title = sessionDisplayTitle(head).slice(0, 40);
    const picked = await DesktopShell.pickFolder({ initialDir: now?.state === 'ok' ? now.path : path.dirname(String(head.cwd || '')),
      title: stewardSpeaksEnglish(config) ? `One more folder for “${title}”. The thread may change files in it.` : `给线程「${title}」再加一个文件夹，它可以改里面的文件` });
    if (picked?.ok !== true) return send(res, apiFailure('second_folder.window_failed', {}, String(picked?.error || 'no folder window'), 409));
    if (picked.cancelled || !picked.path) return reply({ cancelled: true });
    head = await thread();   // it was open for up to two minutes
    if (!head) return send(res, apiSessionNotFound());
    const no = SecondFolder.objection(picked.path, head, await readConfig());
    if (no) return send(res, apiFailure('second_folder.' + no.code, { folder: no.folder }, 'this folder cannot be the second folder: ' + no.code, 409));
    return await did('added', SecondFolder.add(id, picked.path));
  } finally { secondFolderWindow = false; }
};
