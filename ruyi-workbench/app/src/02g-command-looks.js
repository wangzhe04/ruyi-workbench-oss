// "This command only looks" (plan 171, slice 1): a short, fixed list. A command on it changes nothing in the folder, so it takes
// no reservation there and waits for nobody (06g inferToolResources), however long a command of somebody else runs.
//
// Whatever is not certain is not on the list, and then everything is as it was before: the command queues. So this is no
// parser of PowerShell. It knows words, plain quotes and `;`, and gives up at every character that could mean more: a pipe, a
// redirection, a variable, $( ), a script block, a backtick, a comment, a splat, a line break, `&` and `.` in front of a program.
// PowerShell also takes curly quotes for quotes and long dashes for dashes; those and every other sign end the examination too.
//
// Only the names below count, with the switches written out below. Git accepts shortened switches (--outp=file) and so do the
// commands of PowerShell (-Wa), so a switch that is not listed letter by letter is not known. What the settings of a repository
// add to git (an outside viewer for `git diff`, a filter) is not seen here: it would run in the same way without this list.
//
// No outgoing edges: the path functions are handed in.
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
  function gitOnlyLooks(words, base, folder) {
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
    if (name === 'grep') plain.shift();   // what is searched for
    // HEAD:src/a.js and main..topic are no places on the disk; a place outside the folder is not asked about.
    return plain.every(({ text }) => /^[A-Za-z]:|^[\\/~]|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(text) ? within(text, base, folder) : true);
  }

  // folder: of the conversation. startsIn: where the command runs, if that was said.
  function only(command, folder, startsIn = '') {
    const statements = read(command);
    if (!statements || !folder) return false;
    const from = String(startsIn || '').trim();
    if (from && !within(from, folder, folder)) return false;
    const base = folder === ANYWHERE ? '' : winPath.resolve(folder, from || '.');
    return statements.every(words => {
      const name = words[0].text.toLowerCase();
      if (words[0].quoted) return false;   // a quoted name is only a text to PowerShell
      if (name === 'git' || name === 'git.exe') return gitOnlyLooks(words, base, folder);
      return (Object.hasOwn(READS, name) || Object.hasOwn(ALIASES, name)) && readsOnly(words, text => within(text, base, folder));
    });
  }

  // For a command that only looks and so may run beside one that commits: `git status` otherwise writes the index back and takes its lock
  // for that, which makes the other command fail. The file monitor of a repository is a program of its own; a look does not start it.
  function environment(env) {
    const at = Math.max(0, Number.parseInt(env.GIT_CONFIG_COUNT, 10) || 0);
    return { GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_COUNT: String(at + 1), ['GIT_CONFIG_KEY_' + at]: 'core.fsmonitor', ['GIT_CONFIG_VALUE_' + at]: 'false' };
  }
  // The same without asking where its paths lead: how it is started does not depend on that.
  const looks = command => only(command, ANYWHERE);
  return Object.freeze({ only, looks, environment });
})(require('node:path').win32);
