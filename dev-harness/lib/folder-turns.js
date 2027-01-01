'use strict';
// Two or more turns in one folder inside this process: the real toolCall with its reservations, receipts, list of changed files and undo. For
// unit/folder-store-past-command.test.js, folder-beside-command.test.js, folder-undo.test.js, second-folder-undo.test.js and commands-together.test.js. The real server.js, an invented home, scripts of node as
// commands, no service and no model. Call it once at the top of the file: it sets the environment before the program is loaded.
//   lab.turn(id, cwd, async ({ call, command, end, sum, session }) => …, { runId, settings, unseen })   call('file_write', { path: 'a.txt', content: 'x' })
//   end() ends the turn and answers its list of changed files, sum() the whole summary; unseen: 'program' for a turn of Claude Code
//   second: a further folder that the thread may change (03ab)
//   command(name, then)   runs until raise(name + '-go'), then does `then`; until(…) waits until something is true
const fs = require('fs'), os = require('os'), path = require('path');

function openFolderTurns({ waits = 2500, opens = 400, more = [] } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turns-'))), data = path.join(root, 'data'), work = path.join(root, 'work'), flags = path.join(root, 'flags');
  for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = data;
  process.env.HOME = process.env.USERPROFILE = path.join(root, 'home');
  process.env.APPDATA = path.join(root, 'appdata'); process.env.LOCALAPPDATA = path.join(root, 'localappdata');
  process.env.WCW_BRIEF_LEASE_WAIT_MS = String(waits); process.env.WCW_COMMAND_OPENS_MS = String(opens);
  process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS ||= '15000';   // the 2 seconds of the program are not enough on a busy computer: then a file is missing from the list, and the page says so
  delete process.env.WCW_SESSION_ID;
  for (const dir of [data, work, flags, process.env.HOME]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'bypass', defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true, execute: true }], recentWorkspaces: [] }));
  const I = require('./server-internals').loadServerInternals(['ensureDirs', 'ensureDataRootReal', 'readConfig', 'toolCall', 'nativeToolTier', 'inferToolResources', 'acquireToolResourceLease', 'releaseResourceLease', 'resourceLeases', 'joinAgentWorkspace', 'parentWorkspaceReceipts',
    'realpathForContainment', 'registerWorkspaceAttribution', 'captureWorkspaceTurnBaseline', 'reconcileWorkspaceTurnBaseline', 'turnJournalEntries', 'journalRollback', 'buildTurnSummary', 'normalizeSession', 'saveSession', 'loadSession', ...more], { withEval: true });

  let count = 0;
  const folder = name => { const dir = path.join(work, name + ++count); fs.mkdirSync(dir, { recursive: true }); return dir; };
  const flag = name => path.join(flags, name), raise = name => fs.writeFileSync(flag(name), '1');
  // Windows refuses to open a file while a program still writes it: not there yet, look again.
  const seen = look => { try { return look(); } catch (error) { if (error.code !== 'EBUSY') throw error; return false; } };
  const until = async (what, look) => { for (const end = Date.now() + 8000; Date.now() < end; await new Promise(go => setTimeout(go, 15))) if (seen(look)) return; throw new Error('never: ' + what); };
  async function turn(id, cwd, body, { settings = {}, runId = '', unseen = '', second = '' } = {}) {
    await I.ensureDirs(); await I.ensureDataRootReal();
    const config = { ...await I.readConfig(), ...settings }, { session } = I.normalizeSession({ id, title: id, cwd, turnSeq: 1, createdAt: new Date().toISOString(), messages: [] });
    await I.saveSession(session);
    if (second) await I.__eval('SecondFolder').add(id, second);
    const leave = I.__eval('worksInFolders')(session, cwd, config, unseen), joined = I.joinAgentWorkspace({ id, createdAt: 'x' }, await I.realpathForContainment(cwd), runId || undefined);
    const files = runId ? joined.files('n1') : I.parentWorkspaceReceipts(joined.files('parent'), null, id), group = runId ? runId + ':n1' : `turn:${id}:1`, calls = [], baseline = await I.__eval('typeof captureTurnFolders === "function" ? captureTurnFolders : (session, cwd) => captureWorkspaceTurnBaseline(cwd)')(session, cwd, config), at = file => path.resolve(cwd, file);
    const call = async (name, asked, { signal, onEvent } = {}) => {
      const args = { ...asked, ...Object.fromEntries(['path', 'from', 'to'].filter(key => asked[key]).map(key => [key, at(asked[key])])), ...(asked.paths ? { paths: asked.paths.map(at) } : {}) };
      const lease = await I.acquireToolResourceLease(group, I.inferToolResources(name, args, null, cwd, I.nativeToolTier(name), config, '', session), null, onEvent, {}, undefined, true);
      let result; try { result = await I.toolCall(name, args, { sessionId: id, turnSeq: 1, session, config, workingDir: cwd, resourceLease: lease, workspaceFiles: files, mainTurn: !runId, signal, ...(runId ? { fileReader: runId } : {}) }); } finally { I.releaseResourceLease(lease); }
      calls.push({ name, input: args, result }); return result;
    };
    const started = [], command = (name, then, options) => { started.push(name); const code = `const fs=require('node:fs');fs.writeFileSync(${JSON.stringify(flag(name))},'1');const t=setInterval(()=>{if(!fs.existsSync(${JSON.stringify(flag(name + '-go'))}))return;clearInterval(t);${then}},15);`; return call('script_run', { language: 'node', code, timeoutMs: 60000 }, options); };
    const sum = async () => { const others = await I.reconcileWorkspaceTurnBaseline(baseline, id, 1), summary = I.buildTurnSummary(1, calls, 'openai', await I.turnJournalEntries(id, 1), cwd); return I.__eval('typeof noteOthersInFolder') === 'function' ? I.__eval('noteOthersInFolder')(summary, others, cwd) : summary; };
    const rows = summary => summary.filesChanged.map(row => [path.basename(row.path), row.op, row.revertible, ...(row.unsure ? ['unsure'] : [])]).sort(), end = async () => rows(await sum());
    try { return await body({ call, command, end, sum, session, config }); } finally { for (const name of started) raise(name + '-go'); leave(); joined.release(); }   // a check that failed leaves no command running
  }
  // What the conversation says about files that two worked on, as the page gets it.
  const notes = async id => ((await I.loadSession(id))?.messages || []).filter(message => message.folderNote).map(message => ({ ...message.folderNote, text: message.content }));
  const close = () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } };
  return { I, root, work, folder, flag, raise, until, turn, notes, close, read: (cwd, name) => fs.readFileSync(path.join(cwd, name), 'utf8'), write: (cwd, name, text) => fs.writeFileSync(path.join(cwd, name), text), there: name => fs.existsSync(flag(name)) };
}
// Keep simulated writes inside the CLI call even when file times and Date.now() tick separately.
async function duringCliCall(write) {
  const delay = require('node:timers/promises').setTimeout;
  await delay(25);
  write();
  await delay(25);
}

module.exports = { openFolderTurns, duringCliCall };
