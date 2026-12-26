'use strict';
// May a command run beside another one (02h, plan 171 slice 3b)? Git, installing and building take turns with everything; what cannot be
// read takes turns as well. A table of cases with invented files; the real server.js, no command is run. How it is used: commands-together.test.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-kinds-'));
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = path.join(root, 'data');
process.env.HOME = process.env.USERPROFILE = path.join(root, 'home');
process.env.APPDATA = path.join(root, 'appdata');
process.env.LOCALAPPDATA = path.join(root, 'localappdata');
for (const dir of ['data', 'home', 'appdata', 'localappdata']) fs.mkdirSync(path.join(root, dir), { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort on Windows */ } });
const { CommandKinds, SharedResources } = require('../lib/server-internals').loadServerInternals(['CommandKinds', 'SharedResources']);

const cwd = 'C:\\work\\proj', at = file => path.win32.resolve(cwd, file).toLowerCase(), pack = scripts => JSON.stringify({ name: 'x', scripts });
const files = {
  [at('package.json')]: pack({ test: 'node --test', lint: 'eslint . && prettier --check .', build: 'tsc -p .', bundle: 'vite build', dev: 'vite', all: 'npm run lint && npm run build', check: 'npm run lint && npm test', pretidy: 'git add -A', tidy: 'prettier --write .', loop: 'npm run loop', env: 'cross-env NODE_ENV=test jest', envbuild: 'cross-env NODE_ENV=production webpack',
    many: 'run-p lint test', hook: 'node tools/run.js', scripted: 'bash scripts/test.sh', postpack2: 'echo done', pack2: 'echo x', release: 'powershell -File scripts/release.ps1', staged: 'lint-staged', direct: 'node node_modules/typescript/bin/tsc -p .' }),
  [at('web/package.json')]: pack({ test: 'webpack && jest' }), [at('broken/package.json')]: '{ "scripts": ',
  [at('scripts/test.sh')]: '#!/bin/bash\n# git is not used here\nnode --test tests/*.js\n', [at('scripts/release.ps1')]: 'param($v)\n$v = "1"\nnpm test\ngit tag $v\n',
  [at('test.bat')]: '@echo off\r\nrem msbuild was here once\r\nnode --test\r\nif errorlevel 1 exit /b 1\r\n', [at('make-all.bat')]: '@echo off\r\ncall "%VSDIR%\\vcvars64.bat"\r\nnode x.js\r\n', [at('nested.cmd')]: 'call test.bat\r\ncall build2.cmd\r\n', [at('build2.cmd')]: '@msbuild x.sln\r\n', [at('quiet.cmd')]: '@call test.bat\r\n',
  [at('list.ps1')]: '$tools = @("node", "cmake")\nforeach ($t in $tools) { & $t --version }\n', [at('names.ps1')]: '$tools = "node", "cmake"\n$tools | Start-Tool\n', [at('self.ps1')]: '.\\self.ps1\n', [at('run.ps1')]: '. .\\lib.ps1\nInvoke-Tests -Path tests\n', [at('lib.ps1')]: 'function Invoke-Tests { param($Path) node --test $Path }\n',
  [at('uses.ps1')]: 'Import-Module .\\d.psm1\nDo-Build\n', [at('d.psm1')]: 'function Do-Build { & git commit -am x }', [at('f.ps1')]: 'git push\n', [at('calls.sh')]: '#!/bin/sh\n. ./env.sh\n./run-tests\n', [at('env.sh')]: 'export A=1\n', [at('h.sh')]: 'source ./env.sh\nnode --test\n',
  [at('var.bat')]: '%CC% main.c\r\n', [at('long.ps1')]: 'node a.js\n'.repeat(3000), [at('binary.ps1')]: 'node a\0b',
};
const kind = (text, more = {}) => CommandKinds.classify({ text, ...more }, { cwd, split: SharedResources.statements, splitCode: SharedResources.scriptStatements, read: file => files[file.toLowerCase()] ?? null });

const TABLE = {
  free: ['node --test', 'node server.js', 'npm test', 'npm t', 'npm run lint', 'npm run check', 'npm run dev', 'npm run env', 'npm run hook', 'npm run scripted', 'npm run pack2', 'npm.cmd test', 'npm run', 'npm ls', 'npm view x version', 'npm audit', 'npm --version', 'yarn lint', 'pnpm test', 'yarn eslint .', 'pnpm exec eslint .', 'npx eslint src', 'npx --yes cowsay', 'npm exec -- eslint .', 'bun test',
    'python run.py', 'python -m pytest -q', 'py -3 -m unittest', 'pytest', 'go test ./...', 'go vet ./...', 'dotnet --version', 'dotnet test --no-build', 'dotnet bin/x.dll', 'cargo --version', 'docker compose up -d', 'curl https://x', 'ssh host git pull', 'vite', 'conda list', 'conda run -n x python run.py', 'uv --version', 'cargo +nightly --version', 'npx eslint@9 src', 'node -e "console.log(1)"', 'python -c "print(1)"', 'python -u run.py -m pip', 'node node_modules/eslint/bin/eslint.js .', 'node_modules/.bin/eslint .', '/usr/bin/true', 'nice node x.js', 'Import-Module Pester', 'bash h.sh',
    'Start-Sleep 5', 'Get-ChildItem | Select-Object -First 3', '$x = Get-Content a.txt; $x.Count', 'Write-Output "git commit, then npm install"', 'echo "msbuild"', '# git push\nnode --test', '<# npm install #> node --test', 'Remove-Item git.txt', 'node tools/git.js', 'cd web; node --test', 'Set-Location web; node x.js',
    '.\\test.bat', 'cmd /c test.bat', 'cmd /c "node --test"', 'quiet.cmd', 'bash scripts/test.sh', 'sh ./scripts/test.sh', '.\\run.ps1', '. .\\lib.ps1; Invoke-Tests', 'powershell -File run.ps1', 'powershell -NoProfile -Command "node --test"', 'if (Test-Path x) { node --test }', 'foreach ($f in 1..3) { node x.js $f }', 'Start-Process node -ArgumentList "x.js"', 'timeout 5 node x.js', 'NODE_ENV=test node x.js', '$env:CI="1"; npm test'],
  git: ['git status', 'git commit -am x', 'git add -A; npm test', 'npm test && git push', 'npm test; if ($?) { git add . }', '& "C:\\Program Files\\Git\\cmd\\git.exe" pull', 'cmd /c "git pull"', 'bash -lc "git pull"', 'Start-Process git -ArgumentList "gc"', '$out = git log -1', 'gh pr checkout 5', 'svn up', 'npm run tidy', 'npm run release', 'sudo git pull', 'git status | Out-String', 'Start-Job { git gc }', 'lint-staged', 'npx lint-staged', 'npm run staged', 'pre-commit run -a', 'husky install', 'git-commit', 'git-lfs pull', 'node -e "require(\'child_process\').execSync(\'git commit\')"', 'python -c "import os;os.system(\'git commit\')"', 'Import-Module .\\d.psm1; Do-Build', '.\\uses.ps1', 'Start-Job -FilePath .\\f.ps1'],
  install: ['npm install', 'npm i left-pad', 'npm ci', 'npm.cmd install', 'pnpm add x', 'yarn', 'yarn add x', 'pnpm i', 'bun install', 'npm version patch', 'npm audit fix', 'npm whatever', 'pip install x', 'pip3 install -r r.txt', 'python -m pip install x', 'py -3 -m venv .venv', 'poetry install', 'uv sync', 'conda install x', 'composer install', 'bundle install', 'go get x', 'winget install x', 'choco install x', 'Install-Module Pester', 'python setup.py develop', 'cd web; npm install', 'node --test; npm install', 'uv run pytest', 'uv build', 'uv --directory x sync', 'pdm install', 'hatch build', 'pipx install x', 'bundle', 'python -mpip install x', 'python -Im pip install x', 'python -W ignore -m pip install x', 'conda run -n x pip install y', 'conda -n x install y'],
  build: ['dotnet build', 'dotnet test', 'dotnet run --project x', 'dotnet publish -c Release', '& "C:\\Program Files\\dotnet\\dotnet.exe" build', 'msbuild x.sln', '& "C:\\VS\\MSBuild.exe" x.sln /m', 'cmake --build build', 'ninja', 'make', 'make test', 'nmake /f x', 'tsc', 'npx tsc --noEmit', 'npx --yes tsc', 'yarn tsc', 'cargo test', 'cargo build --release', 'go build ./...', 'gradle test', '.\\gradlew.bat build', './gradlew build', 'mvn package', 'webpack', 'vite build', 'next build', 'gcc a.c', 'cl /c a.c', 'python setup.py build', 'python -m build', 'pyinstaller x.py',
    'npm run build', 'npm run bundle', 'npm run all', 'npm run envbuild', 'yarn build', 'pnpm run build', 'cd web; npm test', 'cmd /c "cd web && npm test"', 'nested.cmd', '.\\build2.cmd', 'cmd /c build2.cmd', 'names.ps1', 'bun build x.ts', 'npx tsc@5', 'npx webpack@5', 'pnpm dlx tsc@5', 'npx typescript', 'node node_modules/typescript/bin/tsc', 'node ./node_modules/.bin/tsc', 'node node_modules\\webpack\\bin\\webpack.js', 'npm run direct', 'node --run build', 'node --run=build', 'cargo +nightly build', 'cargo nextest run', 'cargo tauri build', 'cargo --locked test', 'go run .', 'go -C x build', 'dotnet format', '.\\configure', './configure', 'nice make', 'nice -n 5 make', 'nohup make', 'env A=1 make'],
  unread: ['', '   ', '& $tool build', '& (Get-Tool) x', '. $script', 'iex "git pull"', 'Invoke-Expression $x', 'Invoke-Command -ScriptBlock $x', 'powershell -EncodedCommand SQBFAFgAIAAxADIAMwA=', '[scriptblock]::Create($x).Invoke()', 'Start-Process $exe', 'bash -c "eval $X"', 'missing.ps1', '.\\missing.bat x', 'cmd /c missing.cmd', 'bash missing.sh', 'bash', '$dir\\x.ps1', '%TOOLS%\\x.bat', '\\\\server\\share\\x.ps1', '~\\x.ps1', 'make-all.bat', 'list.ps1', 'self.ps1', 'var.bat', 'long.ps1', 'binary.ps1',
    'npm run missing', 'npm start', 'npm run loop', 'npm run many', 'npm --prefix web test', 'npm test -w a', 'pnpm -r test', 'yarn workspaces foreach run test', 'turbo run test', 'nx test', 'just test', 'cd broken; npm test', 'cd $x; npm test', 'pushd web; popd; npm test', 'npx -p typescript tsc', 'npx -c "tsc"', 'Set-Alias g git; g commit', 'sal g git; g commit', 'git`commit', 'g`it commit', 'invoke-build', 'Import-Module .\\gone.psd1', 'Import-Module .\\gone.psm1', 'bash calls.sh', './run-tests', 'Start-Job -FilePath .\\gone.ps1'],
};
test('names of programs, scripts that are read, what cannot be read', () => {
  const wrong = [];
  for (const [expected, commands] of Object.entries(TABLE)) for (const command of commands) { const got = kind(command); if (got.kind !== expected) wrong.push(`${JSON.stringify(command)}: ${got.kind} (${got.name}), not ${expected}`); }
  assert.deepEqual(wrong, []);
});
test('the answer names what it goes by; a script in Python or node counts for what it starts by name', () => {
  assert.deepEqual(kind('npm run all'), { kind: 'build', name: 'npm all: npm build: tsc' }); assert.deepEqual(kind('nested.cmd'), { kind: 'build', name: 'nested.cmd: build2.cmd: msbuild' }); assert.deepEqual(kind('git commit -m "secret words"'), { kind: 'git', name: 'git commit' });
  const code = (text, language) => kind(text, { language }).kind;
  assert.equal(code("import subprocess\nsubprocess.run(['git', 'pull'])", 'python'), 'git'); assert.equal(code("require('child_process').execSync('npm install')", 'node'), 'install');
  assert.equal(code("print('git pull')", 'python'), 'free'); assert.equal(code("const git = 1; console.log(git)", 'node'), 'free'); assert.equal(code('git pull', 'powershell'), 'git'); assert.equal(code('', 'python'), 'unread');
});
test('reading: from where the command stands, no other computer, no file twice', () => {
  const asked = []; const look = text => { asked.length = 0; CommandKinds.classify({ text }, { cwd: cwd + '\\deep\\er', split: SharedResources.statements, splitCode: SharedResources.scriptStatements, read: file => { asked.push(file); return files[file.toLowerCase()] ?? null; } }); return asked.slice(); };
  assert.deepEqual(look('npm test'), ['C:\\work\\proj\\deep\\er\\package.json', 'C:\\work\\proj\\deep\\package.json', 'C:\\work\\proj\\package.json']);
  assert.deepEqual(look('\\\\server\\x.ps1'), []); assert.deepEqual(look('node --test'), []); assert.deepEqual(look('..\\..\\test.bat'), ['C:\\work\\proj\\test.bat']);
});
