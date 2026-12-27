// "This command only looks" (plan 171, slice 1): a short, fixed list. A command on it changes nothing in the folder, so it takes
// no reservation there and waits for nobody (06g inferToolResources), however long a command of somebody else runs.
//
// Whatever is not certain is not on the list, and then everything is as it was before: the command queues. So this is no
// parser of PowerShell. It knows words, plain quotes and `;`, and gives up at every character that could mean more: a pipe, a
// redirection, a variable, $( ), a script block, a backtick, a comment, a splat, a line break, `&` and `.` in front of a program.
// PowerShell also takes curly quotes for quotes and long dashes for dashes; those and every other sign end the examination too.
//
// Only the names below count, with the switches written out below. Git accepts shortened switches (--outp=file) and so do the
// commands of PowerShell (-Wa), so a switch that is not listed letter by letter is not known.
//
// The settings of a repository can make git start a program for a look (a converter or viewer for `git diff`, a filter), or fetch what a
// partial clone left out. There the command queues as well (gitStartsNothing). What the installation of git itself brings along (git-lfs,
// the converter for Word files) and what a file that the user's own settings include says is not asked about.
//
// No outgoing edges: the path functions, the reading of files and the environment are handed in.
const CommandLooks = (winPath => {
  const TEXT_MAX = 2000, STATEMENTS_MAX = 8;
  const BARE = /[\p{L}\p{N}\p{M}_.\-/\\:=~^+%*?![\],]/u;
  const INSIDE = { "'": /^[\p{L}\p{N}\p{M}\x20!#-~]*$/u, '"': /^[\p{L}\p{N}\p{M}\x20!#%-_a-~]*$/u };   // never a double quote: PowerShell 5.1 hands it on unprotected

  // [[{ text, quoted, whole }]]: words of the statements. quoted: ends with a quoted part; whole: all of it is quoted. null: not understood.
  function read(command) {
    const source = String(command == null ? '' : command).trim(), statements = [];
    if (!source || source.length > TEXT_MAX) return null;
    let words = [], at = 0;
    while (at < source.length) {
      const sign = source[at];
      if (sign === ' ' || sign === '\t') { at++; continue; }
      if (sign === ';') { if (!words.length) return null; statements.push(words); words = []; at++; continue; }
      let text = '', quoted = false;
      for (let next; at < source.length && BARE.test(next = String.fromCodePoint(source.codePointAt(at)));) { text += next; at += next.length; }
      const quote = source[at], whole = !text;
      if (quote === "'" || quote === '"') {
        const end = source.indexOf(quote, at + 1), inner = end < 0 ? '' : source.slice(at + 1, end);
        if (end < 0 || !INSIDE[quote].test(inner) || inner.endsWith('\\')) return null;   // "C:\my folder\" runs into the next word
        if (!whole && text.includes(',')) return null;
        text += inner; quoted = true; at = end + 1;
      }
      if (!text || at < source.length && !/[ \t;]/.test(source[at])) return null;   // 'a'b would be two words
      words.push({ text, quoted, whole: whole && quoted });
    }
    if (words.length) statements.push(words);
    return statements.length && statements.length <= STATEMENTS_MAX ? statements : null;
  }

  // A place on the disk within `folder`, seen from `base`. Everything else is not known: other drives of PowerShell (env:, HKLM:),
  // streams, devices, the home folder.
  const ANYWHERE = Symbol('anywhere');
  function within(text, base, folder) {
    if (folder === ANYWHERE) return !!text;
    if (!text || text.startsWith('~') || text.replace(/^[A-Za-z]:(?=[\\/])/, '').includes(':')) return false;
    if (text.split(/[\\/]/).some(part => /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i.test(part.trim()))) return false;
    const rel = winPath.relative(winPath.resolve(folder), winPath.resolve(base, text));
    return !rel || !/^\.\.(?:[\\/]|$)/.test(rel) && !winPath.isAbsolute(rel);
  }

  // ── Commands of PowerShell: which switches take a value, which stand alone, what the words without a switch are ──
  const names = text => new Set(text.split(' ').filter(Boolean)), PLACES = names('-path -literalpath');
  const READS = {
    'get-content': { values: names('-totalcount -head -first -tail -last -encoding -readcount -erroraction'), alone: names('-raw -force'), order: ['place'] },
    'get-childitem': { values: names('-filter -include -exclude -depth -erroraction'), alone: names('-recurse -name -file -directory -force -hidden'), order: ['place', 'word'] },
    'get-item': { values: names('-erroraction'), alone: names('-force'), order: ['place'] },
    'test-path': { values: names('-pathtype -erroraction'), alone: names(''), order: ['place'] },
    'resolve-path': { values: names('-erroraction'), alone: names('-relative'), order: ['place'] },
    'get-filehash': { values: names('-algorithm -erroraction'), alone: names(''), order: ['place'] },
    'select-string': { values: names('-include -exclude -encoding -context -erroraction'), alone: names('-simplematch -casesensitive -allmatches -notmatch -list -quiet'), order: ['word', 'place'], needs: 'place' },
    'get-location': { values: names(''), alone: names(''), order: [] },
  };
  const ALIASES = { gc: 'get-content', cat: 'get-content', type: 'get-content', gci: 'get-childitem', ls: 'get-childitem', dir: 'get-childitem', gi: 'get-item', rvpa: 'resolve-path', sls: 'select-string', gl: 'get-location', pwd: 'get-location' };
  function readsOnly(words, place) {
    const said = words[0].text.toLowerCase(), rule = READS[Object.hasOwn(ALIASES, said) ? ALIASES[said] : said], order = rule.order.slice();
    let places = 0, pattern = false;
    const parts = word => word.quoted ? [word.text] : word.text.split(',');   // a.txt,b.txt is a list; `a, b` leaves an empty part
    const isPlace = word => { places++; return parts(word).every(place); };
    for (let i = 1; i < words.length; i++) {
      const word = words[i], name = word.text.toLowerCase();
      if (!word.whole && /^-\D/.test(name)) {
        if (word.quoted) return false;
        if (rule.alone.has(name)) continue;
        const value = words[++i];
        if (!value || !value.whole && /^-\D/.test(value.text) || !parts(value).every(Boolean)) return false;
        const role = PLACES.has(name) ? 'place' : name === '-pattern' ? 'word' : '';
        if (role ? !order.includes(role) : !rule.values.has(name)) return false;
        if (role) order.splice(order.indexOf(role), 1);
        if (role === 'place' && !isPlace(value)) return false;
        if (role === 'word') pattern = true;
        continue;
      }
      const role = order.shift();
      if (!role || !parts(word).every(Boolean) || role === 'place' && !isPlace(word)) return false;
      if (role === 'word') pattern = true;
    }
    return !rule.needs || places > 0 && pattern;   // without a place it reads from a pipe
  }

  // ── Git: which subcommands, and the switches of each ──
  const SHOWS = ['--stat(?:=\\d+)?', '--shortstat', '--numstat', '--name-only', '--name-status', '--summary', '--compact-summary', '--raw', '-p', '-u', '--patch', '-s', '--no-patch', '-U\\d+', '--unified=\\d+',
    '-w', '-b', '--ignore-all-space', '--ignore-space-change', '--ignore-blank-lines', '--word-diff(?:=(?:color|plain|porcelain|none))?', '--diff-filter=[A-Za-z]+', '-M', '-C', '--no-renames', '--find-renames',
    '--no-ext-diff', '--no-textconv', '--no-color', '--color(?:=(?:always|never|auto))?', '-z', '--abbrev(?:=\\d+)?', '--minimal', '--patience', '--histogram', '--relative'];
  const PICKS = ['-\\d+', '-n', '-n\\d+', '--max-count=\\d+', '--skip=\\d+', '--all', '--branches', '--tags', '--remotes', '--first-parent', '--merges', '--no-merges', '--reverse', '--since=.+', '--until=.+', '--after=.+', '--before=.+', '--author=.+', '--grep=.+', '-i'];
  const WORDS = ['--oneline', '--graph', '--decorate(?:=(?:short|full|auto|no))?', '--no-decorate', '--abbrev-commit', '--date=[\\w:-]+', '--(?:format|pretty)=(?!.*%G).+', '--follow', '-S.+', '-G.+'];   // %G asks another program about signatures
  const GIT = {
    status: ['-s', '--short', '-b', '--branch', '-sb', '--long', '--porcelain(?:=v?[12])?', '-u(?:no|normal|all)?', '--untracked-files(?:=(?:no|normal|all))?', '--ignored(?:=\\w+)?', '--no-renames', '--ahead-behind', '--no-ahead-behind', '-z'],
    diff: [...SHOWS, '--cached', '--staged', '--check', '--quiet', '--exit-code', '--merge-base'],
    log: [...SHOWS, ...PICKS, ...WORDS],
    show: [...SHOWS, ...WORDS],
    blame: ['-w', '-s', '-e', '--date=[\\w:-]+'],
    grep: ['-n', '-i', '-l', '-w', '-E', '-F', '-c', '--line-number', '--ignore-case', '--name-only', '--files-with-matches', '--word-regexp', '--count', '--cached'],
    'ls-files': ['-o', '-c', '-m', '-d', '-s', '-z', '--others', '--cached', '--modified', '--deleted', '--stage', '--exclude-standard', '--error-unmatch', '--full-name'],
    'ls-tree': ['-r', '-t', '-l', '-z', '--name-only', '--long', '--full-tree'],
    'rev-parse': ['--abbrev-ref', '--short(?:=\\d+)?', '--verify', '--quiet', '-q', '--show-toplevel', '--show-prefix', '--show-cdup', '--git-dir', '--git-common-dir', '--absolute-git-dir', '--is-inside-work-tree'],
    'rev-list': [...PICKS, '--count', '--left-right'],
    'merge-base': ['--all', '--is-ancestor'],
    describe: ['--tags', '--always', '--all', '--long', '--abbrev=\\d+', '--exact-match'],
    branch: ['-a', '-r', '-v', '-vv', '-av', '-avv', '-rv', '--all', '--remotes', '--list', '--show-current', '--verbose', '--no-color'],
    remote: ['-v', '--verbose'],
    tag: ['-l', '--list', '-n\\d*', '--sort=[\\w:-]+'],
    'stash list': [...PICKS, '--oneline', '--stat'],
    'worktree list': ['--porcelain', '-v'],
  };
  const NO_WORDS = names('branch remote stash_list worktree_list');   // a word without a switch would make, change or remove something
  const ALLOWED = Object.fromEntries(Object.entries(GIT).map(([name, list]) => [name, new RegExp('^(?:' + ['--', ...list].join('|') + ')$', 'u')]));
  const RANGE = /[^.\\/]\.{2,3}(?![.\\/])|^\.{2,3}[^.\\/]/;   // main..topic, no path like a/../b
  function gitOnlyLooks(words, base, folder, startsNothing) {
    let i = 1;
    for (; i < words.length && words[i].text.startsWith('-'); i++) {
      if (words[i].text === '--no-pager') continue;
      const dir = words[i].text === '-C' && words[++i]?.text;
      if (!dir || dir.includes(',') || !within(dir, base, folder)) return false;   // -c, -p, --git-dir, --work-tree, --exec-path …
      if (folder !== ANYWHERE) base = winPath.resolve(base, dir);
    }
    let name = words[i]?.text || '';
    if (name === 'stash' || name === 'worktree') name += ' ' + (words[++i]?.text || '');
    if (!Object.hasOwn(ALLOWED, name)) return false;
    const rest = words.slice(i + 1), switches = rest.filter(word => word.text.startsWith('-')), plain = rest.filter(word => !word.text.startsWith('-'));
    // PowerShell makes two words of a,b: the second one could be a switch.
    if (rest.some(word => !word.whole && word.text.includes(',')) || !switches.every(word => ALLOWED[name].test(word.text))) return false;
    if (plain.length && (NO_WORDS.has(name.replace(' ', '_')) || name === 'tag' && !switches.some(word => /^(?:-l|--list)$/.test(word.text)))) return false;
    // Compared with the files on the disk these three also name a file that has only a new time, as long as git may not write that down
    // (environment). Without the reservation the answer would be wrong, so they queue.
    if (name === 'diff' && switches.some(word => /^--(?:name-only|name-status|raw)$/.test(word.text)) && !switches.some(word => /^--(?:cached|staged)$/.test(word.text)) && !plain.some(word => RANGE.test(word.text))) return false;
    if (name === 'grep') plain.shift();   // what is searched for
    // HEAD:src/a.js and main..topic are no places on the disk; a place outside the folder is not asked about.
    return plain.every(({ text }) => /^[A-Za-z]:|^[\\/~]|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(text) ? within(text, base, folder) : true) && (!startsNothing || startsNothing(base));
  }
  // Read from the settings files, without starting git. dir: where git runs, its real path; read(file): its text or null; paths: of this computer;
  // home: where the settings of the user are, one folder or several.
  // A folder that belongs to no repository starts nothing: git says so and ends.
  const OUTSIDE = /(?:^|\])[ \t]*(?:external|textconv|command)[ \t]*(?:=|$)/im;
  const STARTS = /(?:^|\])[ \t]*(?:external|textconv|command|clean|smudge|process|promisor|partialclone\w*)[ \t]*(?:=|$)|(?:^\uFEFF?|\])[ \t]*\[[ \t]*(?:include|submodule)/im;
  function gitStartsNothing(dir, read, paths, env = {}, home = '') {
    if (env.GIT_DIR || env.GIT_EXTERNAL_DIFF || env.GIT_CONFIG_PARAMETERS) return false;
    const own = env.GIT_CONFIG_GLOBAL ? [env.GIT_CONFIG_GLOBAL] : [home].flat().filter(Boolean).flatMap(at => [paths.join(at, '.gitconfig'), paths.join(env.XDG_CONFIG_HOME || paths.join(at, '.config'), 'git', 'config')]);
    if (own.some(file => OUTSIDE.test(read(file) || ''))) return false;
    const quiet = (file, needed) => { const text = read(file); return text === null ? !needed : !STARTS.test(text); };
    const quietIn = (data, common = data) => quiet(paths.join(common, 'config'), true) && quiet(paths.join(data, 'config.worktree'));
    for (let at = paths.resolve(dir), up = 0; up < 100; up++) {
      const data = paths.join(at, '.git');
      if (read(paths.join(data, 'HEAD')) !== null) return quietIn(data);
      const link = read(data);   // a file: a linked copy or a submodule, its data are elsewhere
      if (link !== null) {
        const to = /^gitdir: ([^\r\n]+)/.exec(link)?.[1];
        if (!to || /^[\\/]{2}/.test(to)) return false;   // no other computer is asked because a file says so
        const real = paths.resolve(at, to), common = read(paths.join(real, 'commondir'));
        return !/^[\\/]{2}/.test(common || '') && quietIn(real, common === null ? real : paths.resolve(real, common.trim()));
      }
      if (read(paths.join(at, 'HEAD')) !== null && read(paths.join(at, 'config')) !== null) return quietIn(at);   // the data folder itself
      const above = paths.dirname(at);
      if (above === at) return true;
      at = above;
    }
    return false;
  }

  // folder: of the conversation. startsIn: where the command runs, if that was said. startsNothing(dir): see gitStartsNothing; without it nobody asks.
  function only(command, folder, startsIn = '', startsNothing = null) {
    const statements = read(command);
    if (!statements || !folder) return false;
    const from = String(startsIn || '').trim();
    if (from && !within(from, folder, folder)) return false;
    const base = folder === ANYWHERE ? '' : winPath.resolve(folder, from || '.');
    return statements.every(words => {
      const name = words[0].text.toLowerCase();
      if (words[0].quoted) return false;   // a quoted name is only a text to PowerShell
      if (name === 'git' || name === 'git.exe') return gitOnlyLooks(words, base, folder, startsNothing);
      return (Object.hasOwn(READS, name) || Object.hasOwn(ALIASES, name)) && readsOnly(words, text => within(text, base, folder));
    });
  }

  // For a command that only looks and so may run beside one that commits: `git status`, and by a setting of its own `git diff`, otherwise write
  // the index back when files have a new time, and take its lock for that, which makes the other command fail. The file monitor and the check of
  // signatures are programs of their own, and nobody answers a question for a password.
  function environment(env) {
    const at = Math.max(0, Number.parseInt(env.GIT_CONFIG_COUNT, 10) || 0), off = ['core.fsmonitor', 'diff.autoRefreshIndex', 'log.showSignature'];
    return { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: String(at + off.length), ...Object.fromEntries(off.flatMap((name, i) => [['GIT_CONFIG_KEY_' + (at + i), name], ['GIT_CONFIG_VALUE_' + (at + i), 'false']])) };
  }
  // The same without asking where its paths lead: how it is started does not depend on that.
  const looks = command => only(command, ANYWHERE);
  return Object.freeze({ only, looks, environment, gitStartsNothing });
})(require('node:path').win32);
