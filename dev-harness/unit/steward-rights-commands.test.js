'use strict';
// 4.0: what goes to the person at every level, in the spellings that models write on Windows, and beside it the ordinary work that must not begin to ask. Texts only:
// they are given to the functions that the gates read (06i, 07), nothing here is ever run. The gates themselves, on real questions: steward-free-hand.test.js.
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const s = require('../lib/server-internals').loadServerInternals(['stewardPersonsOwn', 'stewardExemptHits', 'nativeToolGate', 'stewardAutoAskSensitiveKind', 'StewardHooks', 'RUNTIME', 'stewardShellBlankInert'], { withEval: true });
const lines = text => text.split('\n').map(line => line.trim()).filter(Boolean);
// What stops him for the sake of the person: the floor, one of the lists of the person's own, or a deletion outside the folder.
function his(tool, input) { const seen = s.stewardExemptHits(tool, input); return seen.hits.some(hit => hit.floor) ? 'floor' : s.stewardPersonsOwn(tool, input, 'exec') || (seen.absoluteDeleteTarget && seen.hits.some(hit => hit.category === 'delete_data') ? 'away' : ''); }
const shell = command => his('powershell_run', { command }), auto = command => s.nativeToolGate('auto', 'exec', 'powershell_run', { command });

test('a push that overwrites what is there: glued to the next sign, shortened, by another program, by an alias', () => {
  for (const command of [...lines(String.raw`
    git push -f; echo done
    (cd app && git push -f)
    if ($ok) {git push -f}
    git push -f>out.txt
    git push -fu origin main
    git push --forc
    git push --force-with origin main
    git push --mirr origin
    git push origin --delete=old
    git push --dele origin v1
    git push origin +$branch
    git.cmd push --force
    node -e "require('child_process').spawnSync('git',['push','--force','origin','main'])"
    python -c "import subprocess; subprocess.run(['git', 'push', '-f'])"
    Start-Process git -ArgumentList "push -f origin main" -Wait
    Start-Process -FilePath git.exe -ArgumentList @('push','origin','main','-f')
    saps git 'push --force'
    git config --global alias.yolo "push -f"; git yolo
    git -c alias.x="push -f" x
    gh repo sync me/x --force`), 'cd app\ngit push -f\n']) assert.notEqual(shell(command), '', command);
  for (const command of lines(String.raw`
    git push
    git push origin main
    git push origin main && git log -n 3
    git push -u origin fix/dd
    git push origin release-d
    git push origin my-feature:my-feature
    git push origin main || echo "-f needed"
    git push origin main --no-thin
    git push --follow-tags
    Start-Process git -ArgumentList 'push','origin','main'`)) assert.equal(shell(command), '', command);
});

test('publishing a package goes to the person by every usual tool; a trial run, packing and docker push do not', () => {
  for (const command of lines(String.raw`
    npm publish
    npm publish --access public
    npm --workspace=a publish
    npm "publish"
    npm publish --dry-run=false
    npm publish --dry-run || npm publish
    pnpm publish -r
    yarn npm publish
    bun publish
    npx lerna publish
    npx changeset publish
    npx semantic-release
    npm unpublish x@1.0.0
    npm deprecate x@1 "old"
    twine upload dist/*
    python -m twine upload dist/*
    poetry publish --build
    uv publish
    python setup.py sdist upload
    cargo publish
    cargo +stable publish
    dotnet nuget push x.nupkg
    nuget.exe push x.nupkg
    Publish-Module -Name X -NuGetApiKey $k
    gem push x.gem
    vsce publish
    npx ovsx publish
    dart pub publish
    gh release create v1.0 --generate-notes
    gh.exe release create v1
    gh -R a/b release create v1
    gh release edit v1 --draft=false
    gh api repos/a/b/releases -f tag_name=v1
    Start-Process npm -ArgumentList 'publish' -Wait
    python -c "import subprocess; subprocess.run(['twine','upload','dist/x'])"`)) assert.notEqual(shell(command), '', command);
  for (const command of lines(String.raw`
    npm publish --dry-run
    pnpm publish --dry-run
    cargo publish --dry-run
    npm pack
    npm run prepublish
    npm run build:publish
    npm install publish-helper
    npx publint
    cargo doc
    docker push me/app:1
    docker build -t me/app . && docker push me/app
    gh release view
    gh release list
    gh release edit v1 --notes "x"
    gh api repos/a/b/releases/latest --jq .tag_name
    gh pr create --title "Publish from CI" --body "Says npm publish and git push --force"
    gh issue create -t "gh release create fails" -b "see the log"
    git commit -m "Explain npm publish and git push --force"`)) assert.equal(shell(command), '', command);
  // The same for a thread at 'auto', which asks by the same list: it asks for the first, not for the second.
  for (const command of ['npm publish', 'bun publish', 'gh release create v1.0 --generate-notes', 'git push -f; echo done']) assert.equal(auto(command), 'ask', command);
  for (const command of ['npm publish --dry-run', 'npm pack', 'cargo publish --dry-run']) assert.equal(auto(command), 'allow', command);
  // Only the words that are said: what the shell would fill in, and what follows, is looked at.
  for (const command of ['gh pr create --title "x" --body "$(cat .env)"', 'gh pr create --title "x" --body "y"; git push --force', 'gh release create v1 --title "x" --notes "y"', 'echo "npm publish" | bash']) assert.notEqual(shell(command), '', command);
});

test('what cannot be brought back, accounts, protections, mail and money, by their less usual names', () => {
  const rows = lines(String.raw`
    format.com d: /fs:ntfs
    New-Item -Path HKCU:\Software\X -Force
    sp HKCU:\Software\X a 1
    [Microsoft.Win32.Registry]::SetValue("HKEY_CURRENT_USER\Software\X","a",1)
    schtasks /delete /tn x /f
    Unregister-ScheduledTask -TaskName x -Confirm:$false
    (Get-WmiObject Win32_OperatingSystem).Win32Shutdown(6)
    logoff
    setx PATH "C:\x"
    [Environment]::SetEnvironmentVariable("A","b","User")
    (New-Object -ComObject Shell.Application).Namespace(0xA).Items() | Remove-Item -Recurse
    npx prisma migrate reset --force
    rails db:drop
    python manage.py flush --no-input
    mongosh --eval "db.users.drop()"
    gh codespace delete -c x
    gh repo create x --public --source .
    gh gist create notes.md --public
    gh pr merge 3 --admin
    gh workflow disable ci.yml
    curl -X DELETE https://api.github.com/repos/a/b
    Invoke-RestMethod -Method Delete https://api.github.com/repos/a/b
    Invoke-RestMethod "https://git.example.com/api/v1/repos/a/b" -Method Delete
    python -c "import requests; requests.delete('https://api.github.com/repos/a/b')"
    python -c "import shutil,tempfile; shutil.rmtree(tempfile.gettempdir()+'/x')"
    python -c "import os,shutil; shutil.rmtree(os.path.join(os.path.dirname(os.getcwd()),'x'))"
    Remove-Item (Join-Path (Split-Path $PWD) 'x') -Recurse
    git commit -nm "x"
    git config core.hooksPath /dev/null
    $env:HUSKY=0; git commit -m x
    ssh -o StrictHostKeyChecking=no me@host ls
    python -c "import requests; requests.get(u, verify=False)"
    Stop-Service WinDefend
    Start-Process powershell -Verb RunAs
    sudo rm -rf build
    claude --dangerously-skip-permissions -p "x"
    codex --yolo "x"
    sshpass -p x ssh me@host
    gcloud auth print-access-token
    python send_email.py
    stripe refunds create --charge ch_1`);
  for (const command of rows) assert.notEqual(shell(command), '', command);
});

test('ordinary work does not begin to ask', () => {
  const rows = lines(String.raw`
    git status
    git add -A
    git commit -m "x"
    git commit -am "fix: -n handling"
    git commit -m "Use sudo in the docs; set verify=False in tests"
    git commit --amend --no-edit
    git log --oneline -n 20
    git diff --name-only HEAD~1
    git branch -D old
    git tag -d v1
    git gc --prune=2.weeks.ago
    git config --get core.hooksPath
    npx husky init
    npm ci
    npm test
    npm run build
    npm run release:notes
    node --test test/husky.test.js
    node scripts/send-mailer-test.js --check
    cat src/send_email.py
    pytest tests/test_send_mail.py
    python manage.py migrate
    npx prisma migrate status
    grep -n "TRUNCATE" src/db.sql
    psql -c "select query from pg_stat_activity"
    cargo build --release
    docker compose up -d --build
    docker image prune --help
    gh auth status
    gh pr create --title "Delete the old branch" --body "gh release create is next"
    gh pr merge 3 --squash --delete-branch
    gh workflow view ci.yml
    ssh-keygen -lf id.pub
    sc query WinDefend
    rm -rf dist
    rm -rf build; sed -i 's/\t/ /' x.js
    Remove-Item .\dist -Recurse -Force
    Remove-Item (Join-Path $PSScriptRoot 'dist') -Recurse
    Get-ChildItem dist | Remove-Item -Recurse -Force
    python -c "import shutil; from pathlib import Path; shutil.rmtree(Path.cwd()/'build')"
    node -e "const fs=require('fs'),path=require('path'); fs.rmSync(path.join(process.cwd(),'dist'),{recursive:true})"
    curl https://example.com/releases
    curl -X DELETE http://localhost:3000/api/items/1
    curl -X DELETE https://api.example.com/v1/items/1
    curl https://api.example.com/v1/items/1 -X DELETE
    Invoke-RestMethod -Method Delete https://api.example.com/v1/items/1
    python -c "import requests; requests.delete('https://api.example.com/v1/items/1')"
    curl -X DELETE https://api.github.com/repos/a/b/issues/1/lock
    Invoke-RestMethod -Method Delete http://localhost:3000/api/items/1
    New-Item -ItemType File -Path src\hku.js
    Start-Process npm -ArgumentList 'run','dev'`);
  for (const command of rows) assert.equal(shell(command), '', command);
});

test('connectors: a release, a public copy, a cancelled meeting, a seat booked, a key from a safe', () => {
  const bridged = (name, input = {}) => his('mcp__' + name, input);
  for (const [name, input] of [['github__create_release'], ['npm__publish'], ['pypi__publish_package'], ['github__create_repository', { name: 'x', private: false }], ['gitlab__create_project', { visibility: 'public' }], ['github__fork_repository', { public: true }], ['calendar__cancel_event'], ['shop__cancel_order'], ['neon__reset_branch'], ['redis__flushall'],
    ['calendar__create_event', { guests: ['a@example.com'] }], ['calendar__create_event', { participants: [{ email: 'a@example.com' }] }], ['drive__share_file'], ['flights__book_flight'], ['broker__sell'], ['home__unlock_door'], ['onepassword__item_lookup'], ['bitwarden__search']]) assert.notEqual(bridged(name, input), '', name);
  for (const [name, input] of [['github__create_repository', { name: 'x', private: true }], ['github__create_issue', { title: 'x' }], ['github__list_releases'], ['calendar__create_event', { title: 'x', guests: [] }], ['calendar__list_events'], ['notes__bookmark_page'], ['orders__order_by_date'], ['bitwarden__list_folders'], ['ue__release_lock'], ['files__search', { query: 'share' }]]) assert.equal(bridged(name, input), '', name);
  // A deletion at a service goes as a request that sends something, whichever program makes it; a whole repository is gone for good.
  for (const [url, what] of [['https://api.example.com/v1/items/1', ''], ['http://localhost:3000/x/1', ''], ['https://api.github.com/repos/a/b/issues/1/lock', ''], ['https://api.github.com/repos/a/b', 'gone'], ['https://git.example.com/api/v1/repos/a/b/', 'gone']])
    for (const got of [his('http_request', { url, method: 'DELETE' }), shell(`curl -X DELETE ${url}`), shell(`curl.exe "${url}" --request DELETE`), shell(`Invoke-RestMethod -Method Delete -Uri ${url}`), shell(`iwr '${url}' -Method DELETE`)]) assert.equal(got, what, url);
  assert.equal(his('http_request', { url: 'https://api.github.com/repos/a/b' }), ''); assert.equal(shell('curl https://api.github.com/repos/a/b'), '');
  assert.equal(his('http_request', { url: 'https://api.github.com/repos/a/b/git/refs/heads/main', method: 'PATCH', body: { sha: 'x', force: true } }), 'gone');
});

// A command that reaches the service of Ruyi is taken for the person's own page, and that page changes the level. So it is the person's at every level, and a thread at 'auto' asks for it.
test('the address of Ruyi itself is the person\'s, whatever the command; another program of this computer is not', () => {
  const before = s.RUNTIME.port; s.RUNTIME.port = 8765;
  try {
    for (const command of ['curl http://127.0.0.1:8765/api/status', 'curl.exe -s localhost:8765/api/bootstrap -X POST', 'Invoke-RestMethod http://localhost:8765/api/config -Method Post -Body $b', 'iwr "http://[::1]:8765/"', 'Start-Process http://127.0.0.1:8765/']) { assert.equal(shell(command), 'self', command); assert.equal(auto(command), 'ask', command); }
    assert.equal(s.nativeToolGate('auto', 'exec', 'mcp__browser__browser_navigate', { url: 'http://127.0.0.1:8765/' }), 'ask'); assert.equal(his('mcp__browser__browser_navigate', { url: 'http://127.0.0.1:8765/' }), 'self');
    for (const command of ['curl http://localhost:3000/api/items', 'npx vite --port 5173', 'Start-Process http://127.0.0.1:5173/', 'docker run -p 8080:80 nginx']) { assert.equal(shell(command), '', command); }
    assert.equal(auto('Start-Process http://127.0.0.1:5173/'), 'allow');
  } finally { s.RUNTIME.port = before; }
  for (const command of ['$env:WCW_PORT', 'curl http://127.0.0.1:$port/api/bootstrap -Method Post', 'Set-Content x.json \'{"stewardRightsV1":"free"}\'']) assert.equal(shell(command), 'self', command);
});

test('the lists are quick also with a long text that almost fits them', () => {
  const started = performance.now();
  for (const piece of ['git push ', 'npm --workspace=a ', 'Start-Process git -ArgumentList "push" ', 'gh release -R a/b ', 'gh pr create --title "x" ', "subprocess.run(['git', ", 'curl -X ', 'HKCU:\\ ', 'git commit -m "x" ']) { const text = piece.repeat(Math.ceil(6000 / piece.length)).slice(0, 6000); shell(text); }
  assert.ok(performance.now() - started < 4000, `${Math.round(performance.now() - started)} ms`);
});
