// May this command run beside another one (plan 171, slice 3b)? After five seconds the maintainer lets commands run beside each other, except
// Git, installing and building: two commits at once mix their files, two builds at once broke one in three. Those three still take turns,
// with each other and with every other command.
//
// Asked by 06g (commandMayRunBeside) when a command reserves its folder. Files that change while two commands of different threads run belong to
// neither of them for certain: they are marked, and not offered for undo.
//
// It goes by the names of the programs. A script (.ps1, .psm1, .bat, .cmd, .sh) and a script of package.json are read; what cannot be read, or
// is put together while it runs, takes turns: a name that is given while it runs (an alias, a backtick in it), a module or a program of the
// folder without an ending, a text that is too long, a program that is handed to `python -`. At the end the text is looked through once more for the
// bare words (mentions). A harmless sentence with `git` in it then waits once too often, which only costs time.
// Some are missed on purpose of the rule: a program that starts a compiler by itself.
//
// Pure: `split` (06ga statements), `splitCode` (06ga scriptStatements) and `read(path) -> text | null` are handed in. No outgoing edges.
const CommandKinds = (winPath => {
  const SCRIPT_MAX = 20000, DEPTH_MAX = 4;   // longer texts are cut by `split`, so they count as not read
  const set = text => new Set(text.split(' '));
  const VERSIONED = set('git gh hub svn hg jj tortoisegitproc lint-staged pre-commit husky lefthook');   // the last four are hooks of git: they stage and commit. git-…: see ofWords
  // name -> true: always; otherwise the words behind it that count. '': also without a word behind it.
  const INSTALLS = { pip: true, pip3: true, pipx: true, easy_install: true, virtualenv: true, pipenv: true, conan: true, vcpkg: true, nuget: true, winget: true, choco: true, scoop: true, msiexec: true, corepack: true, nvm: true, rustup: true, brew: true, apt: true, 'apt-get': true,
    poetry: set('install add update remove lock sync build'), uv: set('sync add remove lock pip venv tool run build'), pdm: set('install add update remove lock sync build run'), rye: set('sync add remove build install run'), hatch: set('build env dep run test'), pixi: set('install add remove update run'), conda: set('install create update remove env'), mamba: set('install create update remove env'), micromamba: set('install create update remove env'),
    gem: set('install update uninstall'), bundle: new Set(['', 'install', 'update', 'add', 'remove']), composer: set('install update require remove'), go: set('get install mod'), flutter: set('pub'), dart: set('pub'),
    'install-module': true, 'install-package': true, 'install-script': true, 'update-module': true, 'uninstall-module': true, 'add-appxpackage': true };
  const BUILDS = { msbuild: true, devenv: true, cmake: true, ninja: true, make: true, gmake: true, nmake: true, jom: true, 'mingw32-make': true, meson: true, bazel: true, scons: true, xcodebuild: true, cl: true, gcc: true, 'g++': true, clang: true, 'clang++': true, 'clang-cl': true,
    configure: true, rustc: true, swiftc: true, csc: true, vbc: true, fsc: true, javac: true, kotlinc: true, tsc: true, typescript: true, 'vue-tsc': true, 'node-gyp': true, 'electron-rebuild': true, webpack: true, 'webpack-cli': true, rollup: true, esbuild: true, tsup: true, parcel: true, swc: true, babel: true, gulp: true, grunt: true, 'electron-builder': true, 'electron-forge': true,
    pyinstaller: true, nuitka: true, cython: true, cythonize: true, mvn: true, mvnw: true, gradle: true, gradlew: true, ant: true, sbt: true, runuat: true, unrealbuildtool: true,
    cargo: set('build b run r test t check c clippy bench doc install add update remove rustc clean package publish fix nextest tauri miri hack watch ndk zigbuild xtask tarpaulin llvm-cov'), dotnet: set('build publish test run pack clean msbuild watch restore add remove tool workload format ef vstest'), 'dotnet-ef': true, swift: set('build test run package'),
    go: set('build generate run'), flutter: set('build run test'), vite: set('build'), next: set('build'), nuxt: set('build generate'), ng: set('build test serve'), 'react-scripts': set('build'), astro: set('build'), 'vue-cli-service': set('build') };
  // They run what a file of the project says, or several commands at once: not followed here.
  const RUNNERS = set('npm-run-all npm-run-all2 run-s run-p concurrently turbo nx lerna wireit just task rake invoke inv psake invoke-psake cake doit nox tox invoke-build ib');
  const SHELLS = set('cmd powershell pwsh bash sh zsh wsl');
  const NODE_TOOLS = set('npm pnpm yarn bun');
  const NODE_LOOKS = set('ls list ll la view info show outdated why whoami search root prefix bin help get explain licenses -v --version -h --help');
  const NODE_INSTALLS = set('i install ci add remove rm r un uninstall unlink link update up upgrade dedupe prune rebuild import version publish pack audit init create dlx x set config cache patch deploy install-test it');
  const LIFECYCLE = { t: 'test', tst: 'test', test: 'test', start: 'start', stop: 'stop', restart: 'restart' };
  // Put together while it runs, or handed over in a way that cannot be read.
  const UNREADABLE = /(?:^|[\s;|&({])(?:iex|invoke-expression|icm|invoke-command|set-alias|new-alias|sal|nal)(?=$|[\s;|&(])|(?:^|[\s;|&({=])[&.]\s*(?:\$|\(|"[^"]*\$)|\s-(?:e|en|enc|enco|encod|encode|encoded\w*)\s+[A-Za-z0-9+/=]{8,}|\[scriptblock\]::create|\beval\s|\bnpx\s+(?:-c|--call|-p|--package)\b|start-process\s+(?:-filepath\s+)?\$/i;
  const nameOf = word => winPath.basename(String(word || '').trim()).replace(/\.(?:exe|cmd|bat|ps1|com|sh)$/i, '').toLowerCase();
  const isScript = word => /\.(?:ps1|psm1|bat|cmd|sh)$/i.test(String(word || ''));
  const plain = words => words.find(word => !/^[-/]/.test(word)) || '';
  const bare = name => name.replace(/(.)@[\w.^~*<>=-]+$/, '$1');   // tsc@5
  const answer = (kind, name) => ({ kind, name: String(name || '').slice(0, 60) });
  // The first word that is no switch decides. Behind a switch it can be the value of that one (`go -C x build`), so the next one is asked as well.
  function listed(rule, words) {
    if (rule === true || !rule) return !!rule;
    for (let i = 0, value = false; i < words.length; i++) {
      if (/^[-/+]/.test(words[i])) { value = words[i][0] === '-' && !words[i].includes('='); continue; }
      if (rule.has(words[i].toLowerCase())) return true;
      if (!value) return false;
      value = false;
    }
    return !words.some(word => !/^[-/+]/.test(word)) && rule.has('');
  }

  // { kind: 'free' | 'git' | 'install' | 'build' | 'unread', name }: 'free' may run beside another one, everything else takes turns.
  // command: { text, language } as the tools get them; a script_run without a language is PowerShell.
  function classify(command, tools) {
    const text = String(command?.text ?? ''), language = String(command?.language || '');
    if (!text.trim() || text.length > SCRIPT_MAX) return answer('unread');
    if (/^(?:powershell|ps1|)$/i.test(language)) return ofText(text, { ...tools, seen: new Set(), depth: 0 });
    const found = ofStatements(tools.splitCode(text), { ...tools, seen: new Set(), depth: 0 });   // Python, node: what the code starts by name
    return found.kind === 'free' ? mentions(text.replace(/^\s*(?:#|\/\/).*$/gm, '')) : found;
  }
  function ofText(text, at) {
    const code = text.replace(/<#[\s\S]*?#>/g, ' ').split(/\r?\n/).filter(line => !/^\s*(?:#|::|@?rem\b)/i.test(line)).join('\n');
    if (UNREADABLE.test(code)) return answer('unread', (UNREADABLE.exec(code)[0] || '').trim());
    const found = ofStatements(at.split(text), at);
    return found.kind === 'free' ? mentions(code) : found;
  }
  // The bare words, wherever they stand: a name in a list, in a string that is run later or that holds a command, in a here-document.
  function mentions(text) {
    const word = /(?:^|[^\w.\\/-])(git|msbuild|devenv|cmake|ninja|tsc|pip3?|(?:npm|pnpm|yarn)[\s'",]+(?:ci|i|install|add)|dotnet[\s'",]+(?:build|restore|(?:publish|test|run|pack)(?![^\n;|&]*--no-build))|cargo[\s'",]+(?:build|test|run))(?![\w./\\-])/i.exec(text)?.[1];
    return word ? answer(/^git/i.test(word) ? 'git' : /^(?:pip|npm|pnpm|yarn)/i.test(word) ? 'install' : 'build', word.toLowerCase().replace(/[\s'",]+/g, ' ')) : answer('free');
  }
  function ofStatements(statements, at) {
    let cwd = at.cwd;   // `cd sub; npm test` reads the package.json of sub. null: nobody knows where it is now
    for (const words of statements) {
      const name = nameOf(words[0]);
      if (/^(?:cd|chdir|pushd|set-location|sl|push-location)$/.test(name)) { const to = words.slice(1).find(word => !/^(?:-\w+|\/d)$/i.test(word)); if (to) cwd = cwd && resolve(to, { cwd }) || null; continue; }
      if (/^(?:popd|pop-location)$/.test(name)) { cwd = null; continue; }
      const found = ofWords(words, { ...at, cwd });
      if (found.kind !== 'free') return found;
    }
    return answer('free');
  }
  function ofWords(words, at) {
    while (words.length && /^(?:[.@&]|source|env|nohup|time|nice|cross-env|cross-env-shell|dotenv|env-cmd)$/i.test(nameOf(words[0]) || words[0])) words = words.slice(/^nice$/i.test(words[0]) && words[1] === '-n' ? 3 : 1);
    while (words.length && /^@/.test(words[0])) words = [words[0].slice(1), ...words.slice(1)].filter(Boolean);   // @call build.bat
    while (words.length && /^(?:[A-Za-z_]\w*=|-)/.test(words[0])) words = words.slice(1);   // NODE_ENV=production tsc, npx --yes tsc
    if (!words.length) return answer('free');
    const [first, ...rest] = words, name = bare(nameOf(first)), sub = plain(rest).toLowerCase();
    if (first.includes('`')) return answer('unread', name);
    if (/^%[^%\s]+%/.test(first) || /%\w+%|\$\{?\w/.test(first) && (isScript(first) || /[\\/]/.test(first))) return answer('unread', name);   // %CC%, %TOOLS%\x.bat, $dir\x.ps1
    if (name === 'call') return ofWords(rest, at);
    if (NODE_TOOLS.has(name)) return ofNode(name, rest, at);   // npm.cmd is a file name too, so before the scripts
    if (isScript(first) && !Object.hasOwn(BUILDS, name) && !Object.hasOwn(INSTALLS, name)) return ofScript(first, at);
    if (SHELLS.has(name)) { const file = rest.find(isScript); return file ? ofScript(file, at) : answer('unread', name); }
    if (VERSIONED.has(name) || /^git-\w/.test(name)) return answer('git', [name, sub].join(' ').trim());
    if (/^(?:import-module|ipmo)$/.test(name)) { const file = rest.find(word => /[\\/]|\.ps[md]?1$/i.test(word)); return !file ? answer('free') : isScript(file) ? ofScript(file, at) : answer('unread', name); }
    if (/^start-(?:thread)?job$/.test(name)) { const file = rest[rest.findIndex(word => /^-file/i.test(word)) + 1]; if (isScript(file) && rest.some(word => /^-file/i.test(word))) return ofScript(file, at); }
    const python = /^(?:python|python3|py|pythonw)(?:\d[\d.]*)?$/.test(name);
    if ((python || name === 'node') && (!rest.length || rest.find(word => word === '-' || !/^-/.test(word)) === '-')) return answer('unread', name + ' -');   // the program comes through a pipe
    if (python) return ofPython(rest, at);
    if (name === 'node') return ofNodeFile(rest, at);
    if (/^(?:conda|mamba|micromamba)$/.test(name) && sub === 'run') { let inside = rest.slice(rest.indexOf('run') + 1); while (/^-/.test(inside[0] || '')) inside = inside.slice(/^(?:-n|-p|--name|--prefix|--cwd)$/.test(inside[0]) ? 2 : 1); return ofWords(inside, at); }
    if (RUNNERS.has(name)) return answer('unread', name);
    if (Object.hasOwn(INSTALLS, name) && listed(INSTALLS[name], rest)) return answer('install', [name, sub].join(' ').trim());
    if (Object.hasOwn(BUILDS, name) && listed(BUILDS[name], rest)) {
      if (name === 'dotnet' && rest.includes('--no-build') && /^(?:test|run|publish|pack)$/.test(sub)) return answer('free');
      return answer('build', [name, BUILDS[name] === true ? '' : sub].join(' ').trim());
    }
    // ./configure, ./run-tests: a program of the folder, or a script that does not say so. Not the ones of the system or of a package.
    if (/[\\/]/.test(first) && !/\.\w+$/.test(winPath.basename(first)) && !/^\/(?:usr\/|opt\/)?(?:local\/)?s?bin\/|node_modules[\\/]\.bin[\\/]/.test(first)) return answer('unread', name);
    return answer('free');
  }
  // node -e "…", node --run build, node node_modules/typescript/bin/tsc
  function ofNodeFile(rest, at) {
    const code = rest.findIndex(word => /^(?:-e|-p|-pe|--eval|--print)$/.test(word)), run = rest.findIndex(word => /^--run(?:=|$)/.test(word)), file = plain(rest);
    if (code >= 0 && (!file || code < rest.indexOf(file))) return ofStatements(at.splitCode(rest[code + 1] || ''), at);
    if (run >= 0) return ofPackageScript(rest[run].split('=')[1] || rest[run + 1] || '', at, 'node');
    if (!/(?:^|[\\/])node_modules[\\/]/.test(file)) return answer('free');
    return ofWords([nameOf(file).replace(/\.[cm]?js$/, '').replace(/^(npm|npx|pnpm|yarn)-cli$/, '$1'), ...rest.slice(rest.indexOf(file) + 1)], at);
  }
  function ofPython(rest, tools) {
    // -mpip and -Im pip say the same as -m pip. Behind the name of a script the words belong to that script.
    let at = 0; while (at < rest.length && /^-/.test(rest[at]) && !/^-[A-Za-ln-z]*[mc]/.test(rest[at])) at += /^-[WX]$/.test(rest[at]) ? 2 : 1;
    const [, how = '', joined = ''] = /^-[A-Za-ln-z]*?([mc])(.*)$/.exec(rest[at] || '') || [];
    if (how === 'c') return ofStatements(tools.splitCode(joined || rest[at + 1] || ''), tools);
    if (!how) at = -1;
    const module = String(how ? joined || rest[at + 1] || '' : '').toLowerCase(), file = nameOf(plain(rest)), more = rest.slice(at + 2);
    if (/^(?:pip|venv|ensurepip|virtualenv|pipenv|poetry|uv|conda)$/.test(module)) return answer('install', 'python -m ' + module);
    if (/^(?:build|pyinstaller|nuitka|cython|compileall|setuptools)$/.test(module)) return answer('build', 'python -m ' + module);
    if (at < 0 && file === 'setup.py') return answer(more.length && rest.some(word => /^(?:install|develop)$/i.test(word)) ? 'install' : 'build', 'setup.py');
    return answer('free');
  }
  function resolve(file, at) {
    if (!at.cwd || /[$%*?]|^~|^[\\/]{2}/.test(file)) return '';   // a variable, the home folder, another computer
    return winPath.resolve(at.cwd, file);
  }
  function ofScript(file, at) {
    const full = resolve(file, at), key = full.toLowerCase(), name = winPath.basename(file);
    if (!full || at.depth >= DEPTH_MAX || at.seen.has(key)) return answer('unread', name);
    const text = at.read(full);
    if (typeof text !== 'string' || text.length > SCRIPT_MAX || text.includes('\0')) return answer('unread', name);
    const found = ofText(text, { ...at, seen: new Set([...at.seen, key]), depth: at.depth + 1 });
    return found.kind === 'free' ? found : answer(found.kind, name + ': ' + found.name);
  }
  function ofNode(name, rest, at) {
    // Another folder, or the packages of a workspace: what would run there is not looked up.
    if (rest.some(word => /^(?:--prefix|-C|--cwd|--dir|-w|--workspaces?|-ws|-r|--recursive|--filter|-F)(?:=|$)/.test(word))) return answer('unread', name);
    const first = plain(rest), sub = first.toLowerCase(), after = rest.slice(rest.indexOf(first) + 1);
    if (!first) return rest.some(word => NODE_LOOKS.has(word)) ? answer('free') : name === 'npm' ? answer('free') : answer('install', name);   // `yarn` alone installs
    if (NODE_LOOKS.has(sub)) return answer('free');
    if (sub === 'audit' && !after.includes('fix')) return answer('free');
    if (/^(?:exec|x|dlx)$/.test(sub)) { const words = after.filter((word, i) => word !== '--' && !(i === 0 && /^-/.test(word))); return words.length && !/^-/.test(words[0]) ? ofWords(words, at) : answer('unread', name + ' ' + sub); }
    if (sub === 'run' || sub === 'run-script') return after.length && plain(after) ? ofPackageScript(plain(after), at, name) : answer('free');   // lists the scripts
    if (NODE_INSTALLS.has(sub)) return answer('install', name + ' ' + sub);
    if (name === 'bun' && sub === 'test') return answer('free');
    if (name === 'bun' && sub === 'build') return answer('build', 'bun build');
    if (Object.hasOwn(LIFECYCLE, sub)) return ofPackageScript(LIFECYCLE[sub], at, name);
    if (name === 'npm') return answer('install', 'npm ' + sub);   // not known here
    if (name === 'yarn' && /^(?:workspaces?|plugin|dedupe|node|constraints|patch-commit)$/.test(sub)) return answer('unread', 'yarn ' + sub);
    const found = ofPackageScript(first, at, name, true);   // yarn build, pnpm lint
    return found || ofWords([first, ...after], at);          // otherwise a program of the package: yarn tsc
  }
  function ofPackageScript(script, at, tool, orProgram = false) {
    let dir = at.cwd, data = null;
    for (let up = 0; up < 40 && dir && !data; up++) {
      const text = at.read(winPath.join(dir, 'package.json'));
      if (typeof text === 'string') { try { data = JSON.parse(text.replace(/^\uFEFF/, '')) || {}; } catch { return answer('unread', 'package.json'); } break; }
      if (winPath.dirname(dir) === dir) break;
      dir = winPath.dirname(dir);
    }
    const scripts = data?.scripts, known = scripts && typeof scripts === 'object' && typeof scripts[script] === 'string';
    if (!known && orProgram && dir) return null;
    const label = tool + ' ' + script, key = 'package:' + String(dir).toLowerCase() + ':' + script;
    if (!known || at.depth >= DEPTH_MAX || at.seen.has(key)) return answer('unread', label);
    for (const text of ['pre' + script, script, 'post' + script].map(one => scripts[one]).filter(one => typeof one === 'string')) {
      const found = ofText(text, { ...at, cwd: dir, seen: new Set([...at.seen, key]), depth: at.depth + 1 });
      if (found.kind !== 'free') return answer(found.kind, label + ': ' + found.name);
    }
    return answer('free');
  }
  return Object.freeze({ classify });
})(require('node:path').win32);
