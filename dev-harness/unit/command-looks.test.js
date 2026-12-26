'use strict';
// "This command only looks" (02g, plan 171 slice 1). Such a command takes no reservation in the folder and waits for nobody, so a
// command that changes something must never be taken for one. The list is short on purpose: when in doubt it queues as before.
// The real server.js, an invented home. Only the last two cases run git, in an invented repository. The whole way: folder-together.e2e.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-looks-'));
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = path.join(root, 'data');
process.env.HOME = process.env.USERPROFILE = path.join(root, 'home');
process.env.APPDATA = path.join(root, 'appdata');
process.env.LOCALAPPDATA = path.join(root, 'localappdata');
for (const dir of ['data', 'home', 'appdata', 'localappdata']) fs.mkdirSync(path.join(root, dir), { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort on Windows */ } });

const I = require('../lib/server-internals').loadServerInternals(['CommandLooks', 'gitDiff', 'inferToolResources', 'acquireResourceLease', 'acquireToolResourceLease', 'releaseResourceLease', 'resourceLeases', 'resourceWaiters'], { withEval: true });
const { CommandLooks } = I, folder = 'C:\\work\\my project';
const looks = (command, startsIn) => CommandLooks.only(command, folder, startsIn);

const LOOKS = {
  git: ['git status', 'git status --short', 'git status -sb', 'git.exe status --porcelain=v1', '  git status  ', 'git --no-pager log -5', 'git status --short -- src docs',
    'git diff', 'git diff --stat', 'git diff --cached --name-only', 'git diff HEAD~3 -- src/a.js', 'git diff main..topic --name-status', 'git diff -U0 --no-ext-diff', 'git diff -- "my file.txt"', "git diff -- '*.js'",
    'git log', 'git log --oneline -10', 'git log -n 5 --graph --all --decorate', 'git log --since="2 weeks ago" --author="A B"', 'git log --format="%h %s"', "git log --pretty=format:'%h|%an'", 'git log -p --follow src/a.js', 'git log ..origin/main',
    'git show', 'git show HEAD:src/a.js', 'git show --stat HEAD^', 'git show "HEAD@{1}"', 'git blame src/a.js', 'git grep -n TODO', 'git grep -n "two words" -- src', 'git ls-files -o --exclude-standard', 'git ls-tree -r --name-only HEAD',
    'git rev-parse --abbrev-ref HEAD', 'git rev-parse HEAD', 'git rev-list --count HEAD', 'git merge-base main topic', 'git describe --tags --always', 'git branch', 'git branch -a', 'git branch --show-current', 'git remote -v', 'git tag', 'git tag -l "v3*"',
    'git stash list', 'git worktree list', 'git -C src status', 'git -C "C:\\work\\my project\\src" log -3', 'git status; git diff --stat; git log -3 --oneline', 'git diff 文档/说明.md'],
  powershell: ['Get-Content a.txt', 'get-content -Path a.txt -TotalCount 20', 'Get-Content -LiteralPath "my file.txt" -Encoding UTF8 -Raw', 'Get-Content src\\a.js -Tail 30', 'gc a.txt', 'cat a.txt', 'type 说明.txt', 'Get-Content a.txt,b.txt',
    'Get-Content "C:\\work\\my project\\a.txt"', "Get-Content 'c:/WORK/my project/src/a.txt'", 'Get-Content src\\..\\a.txt',
    'Get-ChildItem', 'Get-ChildItem -Recurse -File -Filter *.js', 'Get-ChildItem src -Include *.js,*.ts -Recurse -Name', 'gci -Force', 'ls', 'dir src', 'Get-ChildItem -Path . -Directory -Depth 2 -ErrorAction SilentlyContinue',
    'Test-Path a.txt', 'Test-Path -LiteralPath a.txt -PathType Leaf', 'Get-Item a.txt', 'Resolve-Path .', 'Get-FileHash a.txt -Algorithm SHA256', 'Get-Location', 'pwd',
    'Select-String -Path src\\*.js -Pattern "TODO"', 'Select-String TODO a.txt -CaseSensitive', 'sls -Pattern x -Path a.txt -SimpleMatch -Context 2,3', 'Get-Content a.txt; git status'],
};
test('what is on the list', () => {
  for (const [kind, commands] of Object.entries(LOOKS)) for (const command of commands) assert.equal(looks(command), true, kind + ': ' + command);
  assert.equal(looks('git status', 'src'), true);
  assert.equal(looks('Get-Content ..\\a.txt', 'src'), true, 'seen from where it starts');
  assert.equal(looks('Get-Content a.txt', 'C:\\Work\\My Project\\src'), true);
});

const NOT = {
  'nothing at all': ['', '   ', ';', '; git status', undefined, null],
  'a file is written': ['git status > a.txt', 'git status >> a.txt', 'git status 2>err.txt', 'git diff --output=a.patch', 'git diff --output a.patch', 'git diff --outp=a.patch', 'git log --output=a.txt -1', 'git show --output=a.txt', "git diff '--output=a.patch'", 'git diff "--output=a.patch"',
    'Get-Content a.txt *> b.txt', 'git diff -- --output=a.patch'],
  'a pipe': ['git status | Out-File a.txt', 'git log | Select-Object -First 3', 'Get-ChildItem | Remove-Item', 'Get-Content a.txt|Set-Content b.txt', 'git status |', 'git status || git add .'],
  'more behind it': ['git status && git add .', 'git status & del a.txt', 'git status; git add .', 'git status; npm test', 'Get-Content a.txt; Remove-Item a.txt', 'git status;; git add .', 'git status;'.repeat(9)],
  'a line break': ['git status\ngit add .', 'git status\r\nRemove-Item a.txt', 'git status\rRemove-Item a.txt', 'git status\ngit diff', 'git status `\n--short', 'git status\u2028del a.txt', 'git status\u0085del a.txt', 'git log "a\nb"'],
  'a variable or a command inside it': ['git log $(Remove-Item a.txt)', 'git diff $file', 'git status $env:X', 'Get-Content $path', 'Get-Content "$path"', 'Get-Content "$(Remove-Item a.txt)"', 'git log "--format=$(npm test)"', 'Get-Content (Remove-Item a.txt)', 'Get-Content @args', 'git status @x',
    'git show @{u}', 'Get-ChildItem { Remove-Item a.txt }', 'Get-Content ${a}', 'git log `$x', 'git lo`g', 'Get-Content "a`tb"', '$x = git status', '[IO.File]::Delete("a.txt")'],
  'started in another way': ['& git status', '. git status', '& "git" status', '"git" status', "'git' status", '.\\git status', '.\\git.ps1 status', 'C:\\tools\\git.exe status', 'cmd /c git status', 'powershell -Command git status', 'Start-Process git status', 'sudo git status', 'Invoke-Expression "git status"', 'git.cmd status', 'git.bat status', 'iex git', 'if (1) { git status }', '!git status', '% git'],
  'git itself is told something': ['git -c core.pager=x status', 'git -c alias.status=!del status', 'git -p status', 'git --paginate log', 'git --git-dir=x status', 'git --git-dir x status', 'git --work-tree=.. diff', 'git --exec-path=x status', 'git --config-env=a=B status', 'git -C', 'git -C .. status', 'git -C D:\\other status', 'git -C src -C ..\\.. status', 'git'],
  'an outside program of git': ['git diff --ext-diff', 'git diff --textconv', 'git log --textconv -p', 'git grep -O TODO', 'git grep --open-files-in-pager TODO', 'git difftool', 'git log --show-signature', 'git log --format=%G?', 'git log "--format=%h %GS"', "git show --pretty='%GK'"],
  'it would also name files that only have a new time': ['git diff --name-only', 'git diff HEAD --name-status', 'git diff --raw', 'git diff --name-only -- src/../a.txt', 'git -C src diff --name-only'],
  'git changes something': ['git add .', 'git commit -m x', 'git checkout .', 'git restore a.txt', 'git reset', 'git stash', 'git stash pop', 'git stash drop', 'git clean -fd', 'git branch topic', 'git branch -d topic', 'git branch -D topic', 'git branch --list topic', 'git branch -m a b', 'git remote add a b', 'git remote update', 'git remote prune origin',
    'git tag v1', 'git tag -d v1', 'git tag -l -d v1', 'git worktree add x', 'git worktree prune', 'git fetch', 'git pull', 'git push', 'git gc', 'git config user.name x', 'git config --list', 'git rm a.txt', 'git mv a b', 'git update-index --refresh', 'git merge topic', 'git rebase main', 'git bisect start', 'git notes add', 'git apply a.patch', 'git describe --dirty', 'git diff --no-index a b'],
  'a git alias, or a word git does not know': ['git st', 'git s', 'git lg', 'git Status', 'git "status now"', 'git ""', 'git help', 'git log --unknown', 'git status --sho', 'git diff --stat=x', 'git status -X', 'git log --max-count=x'],
  'words that PowerShell takes apart': ['git log a,--output=x', 'git diff a.txt,b.txt', "git log 'a'b", 'git log "a""b"', "git log '--grep=x\" --output=y \"z'", 'git diff "my dir\\" "--x --output=y"', "git diff 'my dir\\'", 'git log --% --output=x', 'git diff a.txt# x', 'git log # comment', '<# x #> git status', 'git status "unclosed', "git status 'unclosed"],
  'signs that only look like quotes, dashes or spaces': ['Get-Content a.txt \u2013Wait', 'Get-Content a.txt \u2014Wait', 'git log \u2018a\u2019', 'git log \u201ca\u201d', "git log 'a\u2019; Remove-Item a.txt; \u2018b'", 'git\u00a0status', 'git status\u3000--short', 'git status\u0000', 'git status \u202e'],
  'it does not end, or asks': ['Get-Content a.txt -Wait', 'Get-Content -Wait a.txt', 'Get-Content a.txt -Wa', 'Get-Content a.txt -Tail 5 -Wait', 'gc a.txt -wait', 'Get-ChildItem -Confirm', 'Get-Content a.txt -OutVariable x', 'Get-Content a.txt -ov x', 'Get-Content a.txt -PipelineVariable x'],
  'another command of PowerShell': ['Set-Content a.txt x', 'Out-File a.txt', 'Add-Content a.txt x', 'Remove-Item a.txt', 'New-Item a', 'Copy-Item a b', 'Clear-Content a.txt', 'cd src; git status', 'Set-Location src', 'npm test', 'node --test', 'echo x', 'Write-Output (npm test)', 'findstr x a.txt', 'more a.txt', 'tree', 'Get-Process', 'Get-Command git', 'Sort-Object', 'Start-Sleep 5', 'Get-ContentX a.txt', 'Get-Conten a.txt', 'constructor', '__proto__', 'toString a'],
  'a place that is not a file of this folder': ['Get-Content ..\\other.txt', 'Get-Content C:\\Windows\\win.ini', 'Get-Content D:a.txt', 'Get-Content C:a.txt', 'Get-Content \\\\server\\share\\a.txt', 'Get-Content \\a.txt', 'Get-Content /a.txt', 'Get-Content ~\\a.txt', 'Get-Content src\\..\\..\\a.txt', 'Get-Content "C:\\work\\my project 2\\a.txt"', 'Get-Content a.txt,..\\b.txt', 'Get-Content a.txt, b.txt', 'Get-ChildItem C:\\ -Recurse', 'Get-ChildItem ..',
    'Get-Content env:PATH', 'Get-ChildItem env:', 'Get-ChildItem HKLM:\\Software', 'Get-Content function:x', 'Get-Content variable:x', 'Get-Content a.txt:hidden', 'Get-Content FileSystem::C:\\a.txt', 'Get-Content CON', 'Get-Content nul.txt', 'Get-Content src\\com1', 'Get-Content \\\\.\\pipe\\x', 'Get-Content \\\\?\\C:\\a.txt',
    'git diff ..\\other', 'git diff -- C:\\Windows\\win.ini', 'git log -- ../x', 'git blame ~/a.js', 'git diff ..'],
  'switches put together wrongly': ['Get-Content', 'Get-Content a.txt b.txt c.txt', 'Get-Content -Path', 'Get-Content -Path -Raw', 'Get-Content -Path a.txt -Path b.txt', 'Get-Content -Pa"th" a.txt', 'Get-Content -Path:a.txt', 'Select-String TODO', 'Select-String -Pattern TODO', 'Select-String -Path a.txt', 'Get-Location a', 'ls -la'].filter(command => command !== 'Get-Content'),
};
test('what is not on it', () => {
  for (const [kind, commands] of Object.entries(NOT)) for (const command of commands) assert.equal(looks(command), false, kind + ': ' + JSON.stringify(command));
  for (const startsIn of ['..', 'D:\\other', '\\\\server\\share', '~', 'C:\\work\\my project 2']) assert.equal(looks('git status', startsIn), false, startsIn);
  assert.equal(looks('git log "' + 'x'.repeat(3000) + '"'), false);
  assert.equal(CommandLooks.only('git status', ''), false, 'no folder is known');
});

test('it takes no reservation, waits for nobody and keeps nobody waiting; every other command reserves the folder as before', async () => {
  const proj = path.join(root, 'proj'); fs.mkdirSync(proj, { recursive: true });
  const infer = (name, input) => I.inferToolResources(name, input, null, proj, 'exec');
  assert.deepEqual(infer('powershell_run', { command: 'git status' }), []);
  assert.deepEqual(infer('tool_invoke_exec', { name: 'powershell_run', arguments: { command: 'git status --short' } }), [], 'called through the proxy as well');
  assert.deepEqual(infer('tool_invoke_exec', { name: 'powershell_run', arguments: '{"command":"git diff --stat"}' }), []);
  for (const [name, input] of [['powershell_run', { command: 'git status', cwd: '..' }], ['powershell_run', { command: 'npm test' }], ['powershell_run', {}], ['script_run', { code: 'git status' }], ['shell_start', { command: 'git status' }], ['shell_send', { input: 'git status' }],
    ['tool_invoke_exec', { name: 'powershell_run', arguments: { command: 'git status > a.txt' } }]]) {
    const specs = infer(name, input);
    assert.ok(specs.some(spec => spec.type === 'workspace' && spec.mode === 'write' && spec.target === proj && spec.guess === 'watched'), name + JSON.stringify(input));
  }
  const connector = I.inferToolResources('third__run_command', { command: 'git status' }, { serverId: 'third', toolName: 'run_command' }, proj, 'exec');
  assert.equal(connector[0].guess, true, 'the command of a connector is not looked at');

  const running = await I.acquireToolResourceLease('turn:one:1', infer('powershell_run', { command: 'npm test' }), null, null, {}, undefined, true);
  const reserved = await I.acquireToolResourceLease('turn:three:1', infer('powershell_run', { command: 'git status' }), null, () => assert.fail('it waits'), {}, undefined, true);
  assert.equal(reserved, '', 'nothing is reserved'); assert.equal(I.resourceLeases.size, 1); assert.equal(I.resourceWaiters.length, 0);
  const refused = command => I.acquireResourceLease('turn:three:1', infer('powershell_run', { command }), null, null, null, null, { yieldOnBusy: true }).then(() => assert.fail(command), error => error.resourceBusy.hint);
  assert.match(await refused('git diff --name-only'), /git diff --stat/); assert.doesNotMatch(await refused('git add .'), /--stat/);
  I.releaseResourceLease(reserved); assert.equal(I.resourceLeases.size, 1, 'giving back nothing takes nothing from the other');
  I.releaseResourceLease(running); assert.equal(I.resourceLeases.size, 0);
});

// What the folder's own settings make git start would run beside somebody else's command; such a look queues.
test('a repository whose settings start a program for a look, or fetch what is missing', () => {
  const at = (files, dir = '/r/src', env = {}) => CommandLooks.gitStartsNothing(dir, file => files[file] ?? null, path.posix, env, '/home/u'), plain = '[core]\n\tbare = false\n[remote "origin"]\n\turl = https://x/y\n[branch "main"]\n\tremote = origin\n';
  const repo = (config, more = {}) => ({ '/r/.git/HEAD': 'ref: refs/heads/main', ...(config === null ? {} : { '/r/.git/config': config }), ...more });
  assert.equal(at(repo(plain)), true); assert.equal(at({}), true, 'no repository: git says so and ends'); assert.equal(at(repo(null)), false, 'settings that cannot be read');
  for (const row of ['[diff "docx"]\n\ttextconv = docx2txt', '[diff]\n\texternal = C:/view.exe', '[diff] external=x', '[diff "bin"]\n  command = x', '[filter "x"]\n\tclean = x', '[filter "x"]\n\tPROCESS=x', '[include]\n\tpath = ../more', '[includeIf "gitdir:x"]\n\tpath = y', '[submodule "lib"]\n\tactive = true', '[remote "o"]\n\tpromisor = true', '[remote "o"]\n\tpromisor', '[remote "o"]\n\tpartialclonefilter = blob:none'])
    assert.equal(at(repo(plain + row + '\n')), false, row);
  for (const row of ['[diff]\n\talgorithm = histogram\n\trenames = true', '# external = x', '[lfs]\n\trepositoryformatversion = 0', '[user]\n\tname = external = x']) assert.equal(at(repo(plain + row + '\n')), true, row);
  assert.equal(at(repo(plain, { '/r/.git/config.worktree': '[filter "x"]\nclean = y' })), false);
  // A linked copy and the data folder itself.
  const linked = config => ({ '/c/.git': 'gitdir: /r/.git/worktrees/c\n', '/r/.git/worktrees/c/HEAD': 'x', '/r/.git/worktrees/c/commondir': '../..\n', '/r/.git/config': config }), bare = { '/b/HEAD': 'x', '/b/config': '[filter "x"]\nsmudge = y' };
  assert.equal(at(linked(plain), '/c'), true); assert.equal(at(linked('[diff "x"]\ntextconv = y'), '/c'), false); assert.equal(at({ '/c/.git': 'gitdir: //server/share' }, '/c'), false); assert.equal(at({ '/c/.git': 'broken' }, '/c'), false); assert.equal(at(bare, '/b/refs'), false);
  // The settings of the user: a viewer of their own. The filter that git-lfs writes there is on nearly every computer and only reads.
  assert.equal(at(repo(plain, { '/home/u/.gitconfig': '[filter "lfs"]\n\tclean = git-lfs clean -- %f\n[include]\n\tpath = x' })), true); assert.equal(at(repo(plain, { '/home/u/.gitconfig': '[diff]\n\texternal = difft' })), false); assert.equal(at(repo(plain, { '/home/u/.config/git/config': '[diff "x"]\n\ttextconv = y' })), false);
  for (const name of ['GIT_DIR', 'GIT_EXTERNAL_DIFF']) assert.equal(at(repo(plain), '/r', { [name]: 'x' }), false, name);
  // Two rare ways of writing that git understands as well: a mark of the byte order in front, and the section behind another one.
  for (const text of ['\uFEFF[include]\n\tpath = ../more', '[core][include]path = ../more', '[core] [submodule "lib"]\n\tactive = true']) assert.equal(at(repo(text)), false, text); assert.equal(at(repo('\uFEFF' + plain)), true);
  const homes = list => CommandLooks.gitStartsNothing('/r', file => ({ '/r/.git/HEAD': 'x', '/r/.git/config': plain, '/share/me/.gitconfig': '[diff]\n\texternal = difft' })[file] ?? null, path.posix, {}, list);
  assert.equal(homes(['/home/u', '/share/me']), false, 'each folder where the settings can be'); assert.equal(homes(['/home/u', '']), true);
});
test('git goes by the real path of a folder, by HOME, and nothing is read on another computer', () => {
  const quiet = path.join(root, 'quiet'), loud = path.join(root, 'loud'), looks = (command, cwd = quiet) => I.inferToolResources('powershell_run', { command }, null, cwd, 'exec').length === 0;
  for (const [dir, config] of [[quiet, '[core]\n\tbare = false\n'], [loud, '[diff]\n\texternal = viewer\n']]) { fs.mkdirSync(path.join(dir, '.git'), { recursive: true }); fs.writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n'); fs.writeFileSync(path.join(dir, '.git', 'config'), config); }
  fs.mkdirSync(path.join(loud, 'sub')); fs.symlinkSync(path.join(loud, 'sub'), path.join(quiet, 'link'), 'junction');
  assert.equal(looks('git diff'), true); assert.equal(looks('git diff', loud), false); assert.equal(looks('git -C link diff'), false, 'the other repository'); assert.equal(looks('git diff', path.join(quiet, 'link')), false, 'a thread that works in the junction'); assert.equal(looks('git -C gone diff'), false, 'no real path');
  if (process.platform === 'win32') { const from = performance.now(); assert.equal(looks('git status', '\\\\server.invalid\\share'), false); assert.ok(performance.now() - from < 200, 'it was not asked'); assert.equal(looks('Get-Content a.txt', '\\\\server.invalid\\share'), true); }
  const homes = I.__eval('typeof gitHomes === "undefined" ? () => [] : gitHomes'), other = path.join(root, 'other-home'), old = process.env.HOME; assert.deepEqual(homes({ HOME: 'h', HOMEDRIVE: 'H:', HOMEPATH: '\\me', USERPROFILE: 'p' }), ['h']); assert.deepEqual(homes({ HOMEDRIVE: 'H:', HOMEPATH: '\\me', USERPROFILE: 'p' }).slice(0, 2), ['H:\\me', 'p']);
  fs.mkdirSync(other); fs.writeFileSync(path.join(other, '.gitconfig'), '[diff]\n\texternal = some-viewer\n');
  try { process.env.HOME = other; assert.equal(looks('git diff'), false, 'git reads its settings there'); } finally { process.env.HOME = old; }
});
test('in such a folder a look reserves the folder like any other command', () => {
  const proj = path.join(root, 'viewer'), config = text => fs.writeFileSync(path.join(proj, '.git', 'config'), text), infer = (command, cwd) => I.inferToolResources('powershell_run', { command, ...(cwd ? { cwd } : {}) }, null, proj, 'exec').length;
  fs.mkdirSync(path.join(proj, '.git'), { recursive: true }); fs.mkdirSync(path.join(proj, 'sub')); fs.writeFileSync(path.join(proj, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  config('[core]\n\tbare = false\n'); for (const command of ['git diff', 'git status', 'git -C sub log -p', 'Get-Content a.txt; git diff']) assert.equal(infer(command), 0, command); assert.equal(infer('git diff', 'sub'), 0);
  config('[diff "docx"]\n\ttextconv = docx2txt\n'); for (const command of ['git diff', 'git status', 'git -C sub log -p', 'Get-Content a.txt; git diff']) assert.equal(infer(command), 1, command); assert.ok(infer('git diff', 'sub') > 0); assert.equal(infer('Get-Content a.txt'), 0, 'reading a file asks nothing of git');
  config('x'.repeat(300000)); assert.equal(infer('git diff'), 1, 'settings too long to look at');
});

test('how it is started: git takes no lock, starts no file monitor and asks for no password; settings that were handed in stay', () => {
  assert.equal(CommandLooks.looks('git diff -- ..\\other.txt'), true, 'where its paths lead does not matter for this');
  for (const command of ['npm test', 'git add .', 'git status > a.txt', '']) assert.equal(CommandLooks.looks(command), false, command);
  assert.deepEqual(CommandLooks.environment({}), { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '3', GIT_CONFIG_KEY_0: 'core.fsmonitor', GIT_CONFIG_VALUE_0: 'false', GIT_CONFIG_KEY_1: 'diff.autoRefreshIndex', GIT_CONFIG_VALUE_1: 'false', GIT_CONFIG_KEY_2: 'log.showSignature', GIT_CONFIG_VALUE_2: 'false' });
  const more = CommandLooks.environment({ GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'a.b' }); assert.equal(more.GIT_CONFIG_COUNT, '5'); assert.equal(more.GIT_CONFIG_KEY_2, 'core.fsmonitor'); assert.equal(more.GIT_CONFIG_KEY_4, 'log.showSignature'); assert.equal(more.GIT_CONFIG_KEY_0, undefined);
});

// Files with a new time and the same text: git would write the index again, and a commit beside it would fail on the lock.
const repository = () => {
  const dir = path.join(root, 'times'), git = (args, env = {}) => cp.spawnSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } });
  if (!fs.existsSync(dir)) { fs.mkdirSync(dir); git(['init', '-q', '-b', 'main']); for (const row of [['user.name', 'U'], ['user.email', 'u@x'], ['core.autocrlf', 'false']]) git(['config', ...row]); for (const name of ['a', 'b', 'c']) fs.writeFileSync(path.join(dir, name + '.txt'), 'one\n'); git(['add', '-A']); git(['commit', '-qm', 'start']); fs.appendFileSync(path.join(dir, 'c.txt'), 'two\n'); }
  let hour = 0; const touch = () => { const then = new Date(Date.now() - ++hour * 3600000); for (const name of ['a.txt', 'b.txt']) fs.utimesSync(path.join(dir, name), then, then); };
  return { dir, git, touch, index: () => fs.readFileSync(path.join(dir, '.git', 'index')) };
};
test('no listed command of git writes the index, and the answers name only what really changed', () => {
  const { git, touch, index } = repository(); touch(); let before = index(); git(['diff', '--stat']); assert.equal(before.equals(index()), false, 'without the settings it does: this case would notice');
  for (const command of ['git status --short', 'git diff', 'git diff --stat', 'git diff --numstat', 'git diff --exit-code', 'git diff --word-diff', 'git diff HEAD --shortstat', 'git diff --cached --name-only', 'git log -1 -p', 'git show --stat', 'git blame a.txt', 'git grep -n one', 'git ls-files -m', 'git describe --always']) {
    assert.equal(looks(command), true, command); touch(); before = index();
    const { stdout, stderr } = git(command.split(' ').slice(1), CommandLooks.environment(process.env)); assert.doesNotMatch(stderr, /fatal|usage/i, command);
    assert.equal(before.equals(index()), true, command); if (/status|diff/.test(command)) assert.doesNotMatch(stdout, /[ab]\.txt/, command);
  }
});
test('the built-in git_diff runs beside commands as well and leaves the index alone', async () => {
  const { dir, touch, index } = repository(); touch(); const before = index(), said = await I.gitDiff({ cwd: dir });
  assert.equal(said.ok, true, JSON.stringify(said).slice(0, 300)); assert.match(said.diff, /\+two/); assert.doesNotMatch(said.diff, /[ab]\.txt/); assert.equal(before.equals(index()), true);
});
