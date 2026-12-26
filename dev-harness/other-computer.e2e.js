'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E: what is different on somebody else's computer, as far as it can be had here (plans 162 机3 and 163). A real service, a scripted model.
//   P  A copy of the program as a package holds it, in a folder with a space and Chinese letters, started with its own node.exe, for an
//      account whose name is written the same way: everything it keeps lies below such paths.
//   D  This account has no "Documents": the work folder is made in the home folder.
//   W  A turn there writes, runs PowerShell and Node, and finds words; names and contents arrive as they were written.
//   L  A work folder of 300 characters: writing, reading, editing, searching, listing and taking back work. Windows starts no program in such a
//      folder and says ENOENT. Before 3.5 the thread was told that PowerShell or Git is missing, and the search, which starts ripgrep there,
//      ended the whole service. Now it is said what is wrong, also when Claude Code is to work there, and the service stays.
// The real thing (tar, Explorer, a real account) is for the real computers: plan 163, chapter 3. Broken Visual C++ files: broken-vc-runtime.e2e.js.
// RUYI_TEST_SERVER_JS: a server.js from before the change, to see the checks fail there.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness'), { openLab } = require('./lib/one-folder-lab');
const t = createRunner('OTHER COMPUTER'), { ok } = t, WORKBENCH = path.resolve(__dirname, '../ruyi-workbench');
const LENGTH = /3\d\d characters/;   // not the exact number and not whole paths below: TEMP can have a short name (RUNNER~1), and the service uses the long one
const short = value => JSON.stringify(value ?? null).slice(0, 400);

function program(root) {
  const dir = path.join(root, '如意 工作台'), command = path.join(dir, 'runtime', 'node', 'node.exe'), server = path.join(dir, 'app', 'server.js');
  for (const name of ['app', 'components', 'config', 'converter', 'resources', 'package.json', 'Start-Workbench.cmd', ...['gemma2-provider', 'gemma2-profile-validation', 'gemma2-resident-homes'].map(file => 'semantic-runtime/' + file + '.cjs')]) fs.cpSync(path.join(WORKBENCH, name), path.join(dir, name), { recursive: true, filter: () => true });   // without a filter Node 24 dies on Chinese letters
  fs.mkdirSync(path.dirname(command), { recursive: true }); fs.copyFileSync(process.execPath, command);
  if (process.env.RUYI_TEST_SERVER_JS) fs.copyFileSync(process.env.RUYI_TEST_SERVER_JS, server);
  return { command, server };
}

async function main() {
  if (process.platform !== 'win32') { console.log('SKIP limits and programs of Windows'); return; }
  const lab = await openLab({ prefix: 'ruyi 验 收-', account: '张 三', program, env: { WCW_FAKE_CLAUDE: path.join(WORKBENCH, 'tools', 'fake-claude.js') } });
  try {
    const status = await lab.api('/api/status'), page = await (await fetch(lab.address + '/')).text();
    ok(path.resolve(status.homeDir) === path.resolve(lab.home) && path.resolve(status.dataRoot) === path.resolve(lab.data) && page.includes('如意'), 'P the copy runs and keeps its data below ' + path.basename(lab.root));

    const made = await lab.api('/api/workspace/dedicated', {}), work = path.join(lab.home, '如意工作区');
    ok(made.ok === true && made.path === work && fs.statSync(work).isDirectory(), 'D without "Documents" the work folder is in the home folder: ' + short(made));

    lab.plan.work = [{ call: ['file_write', { path: '季度 表格.txt', content: '第一行\n针在这里\n' }] }, { call: ['powershell_run', { command: "Set-Content -Encoding UTF8 -LiteralPath '结 果.txt' -Value '做好了'; (Get-Location).Path" }] },
      { call: ['script_run', { language: 'node', code: "require('fs').writeFileSync('节 点.txt', process.cwd())" }] }, { call: ['file_search', { pattern: '针在这里' }] }];
    await lab.turn(work, 'work').done; const [, shell, node, found] = lab.steps.work.map(step => step.result);
    ok(shell.ok === true && shell.stdout.trim().endsWith(path.join('张 三', '如意工作区')) && /做好了/.test(lab.read(work, '结 果.txt')), 'W PowerShell runs in the folder: ' + short(shell));
    ok(node.ok === true && lab.read(work, '节 点.txt').endsWith(path.join('张 三', '如意工作区')), 'W a script of Node, too: ' + short(node)); ok(JSON.stringify(found).includes('季度 表格.txt'), 'W words are found: ' + short(found));

    let deep = path.join(lab.root, '很深'); while (deep.length < 300) deep = path.join(deep, '一层 又一层的文件夹');
    fs.mkdirSync(deep, { recursive: true }); fs.writeFileSync(path.join(deep, '原来.txt'), '旧的\n');
    const files = [['file_write', { path: '新的.txt', content: '针在深处\n' }, ''], ['file_read', { path: '原来.txt' }, '旧的'], ['file_edit', { path: '原来.txt', oldText: '旧的', newText: '改过' }, ''], ['file_list', {}, '新的.txt'], ['file_search', { pattern: '针在深处' }, '新的.txt']];
    const programs = [['powershell_run', { command: 'echo 1' }], ['script_run', { language: 'node', code: '1' }], ['git_status', {}]];
    lab.plan.deep = [...files, ...programs].map(([tool, args]) => ({ call: [tool, args] }));
    const turn = lab.turn(deep, 'deep'); await turn.done.catch(error => ok(false, 'L the service answers to the end: ' + error.message));
    const results = Object.fromEntries((lab.steps.deep || []).map(step => [step.tool, step.result]));
    for (const [tool, , says] of files) ok(results[tool] && results[tool].ok !== false && JSON.stringify(results[tool]).includes(says), `L ${tool} in a folder of ${deep.length} characters: ` + short(results[tool]));
    for (const [tool] of programs) ok(results[tool]?.code === 'cwd_too_long' && LENGTH.test(results[tool].error), `L ${tool} says why it does not run there: ` + short(results[tool]));
    ok(lab.read(deep, '原来.txt') === '改过\n' && fs.existsSync(path.join(deep, '新的.txt')), 'L the files are written');
    const seq = turn.events.find(event => event.type === 'turn_summary')?.turnSeq, undone = await lab.api('/api/checkpoints/rollback', { sessionId: turn.id, turnSeq: seq }).catch(error => ({ error: error.message }));
    ok(undone.ok === true && lab.read(deep, '原来.txt') === '旧的\n' && !fs.existsSync(path.join(deep, '新的.txt')), 'L and taken back: ' + short(undone));

    const cli = (await lab.api('/api/sessions', { title: 'cli', cwd: deep, engineRoute: { engine: 'claude', agentCliType: 'claude', model: 'm' } })).session;
    await lab.api('/api/chat/stream', { sessionId: cli.id, cwd: deep, message: 'hello' }); const answer = JSON.stringify((await lab.api('/api/sessions/' + cli.id)).session.messages.at(-1));
    ok(LENGTH.test(answer) && !answer.includes('ENOENT'), 'L Claude Code cannot work there, and the thread says why: ' + answer.slice(0, 400));
    ok(lab.child.exitCode === null && (await lab.api('/api/status')).ok !== false && !lab.errors.length, 'L the service is still the same one: ' + short(lab.errors));
  } finally { await lab.close(); }
}
main().then(() => t.done(), error => { t.fail(error.stack || String(error)); t.done(); });
