'use strict';
// Which files answer a search of the conversations, and which of them are other ones than in 3.3.0? node same-search350.cjs <repo> <commit P> [new file for the proof]
// Compares the bytes in git (blob and SHA-256) of 3.3.0 (6a4d649e7, the measured product) and P. Three files differ in 3.5.0, so that the answers have to be shown to be the same: "repeat" (search350.ps1) does that. This only names the files.
const cp = require('child_process'), crypto = require('crypto'), fs = require('fs'), path = require('path'), [repo, given, out] = process.argv.slice(2), THEN = '6a4d649e7d831f7eb9bad3aa120ea6edd193e434';
const git = (...a) => cp.execFileSync('git', ['-C', repo, ...a], { maxBuffer: 1 << 28, windowsHide: true }), P = String(git('rev-parse', given + '^{commit}')).trim(), sha = b => crypto.createHash('sha256').update(b).digest('hex');
const show = (c, f) => { try { return git('show', c + ':' + f); } catch { return null; } }, A = 'ruyi-workbench/app/';
const SEARCH = { 'words of a question': 'src/06h1-search-words.js', 'terms and codes': 'src/06h-retrieval-index.js', 'policy of the model scores': 'src/06h9-semantic-policy.js', 'scores by meaning': 'src/06ha-semantic-retrieval.js', 'the local model, its process': 'src/06hb-semantic-runtime.js',
  'the index, both groups': 'src/13ap-session-fulltext-index.js', 'who asks, limits, several at once': 'src/13as-session-fulltext-consumers.js', 'the page: order of the rows': 'public/js/session-search-state.js', 'the page: asking': 'public/js/session-search.js', 'the page: the left column': 'public/js/rail-search.js' };
const rows = Object.entries(SEARCH).map(([what, f]) => ({ what, path: A + f }));
for (const f of String(git('ls-tree', '-r', '--name-only', P, 'ruyi-workbench/semantic-runtime')).split('\n').filter(Boolean)) rows.push({ what: 'the model program', path: f });
rows.push({ what: 'what the model is made of', path: 'ruyi-workbench/tools/bundle-gemma2.cjs' });
for (const row of rows) { const x = show(THEN, row.path), y = show(P, row.path); Object.assign(row, { sha256: y && sha(y), same: !!x && !!y && x.equals(y) }); }
// The route: the part of 13d that answers GET /api/sessions/search.
const route = c => { const t = String(show(c, A + 'src/13d-core-domain-routes.js')), at = t.indexOf("if (req.method === 'GET' && pathname === '/api/sessions/search') {"), end = t.indexOf("if (req.method === 'POST' && pathname === '/api/sessions') {"); if (at < 0 || end < at) throw Error('the route is not where it was'); return t.slice(at, end); };
rows.push({ what: 'the route GET /api/sessions/search', path: A + 'src/13d-core-domain-routes.js#search', sha256: sha(route(P)), same: route(THEN) === route(P) });
// Not part of the search, but used by it, and changed: named, so that nobody has to guess. "repeat" on the package covers them.
const near = ['00-boot.js: answers are sent without indentation', '01-config.js: new settings', '06da-memory-folders.js: the key of a folder has moved here from another file', '04f, 11: how attachments are read into the memory of the file search', '06hc-memory-semantic.js: automatic memory, compared as a whole module'];
const other = rows.filter(r => !r.same), value = { schema: 1, kind: 'search-files-compared', then: { version: '3.3.0', commit: THEN }, now: { commit: P }, same: other.length === 0, files: rows, usedAndChanged: near };
for (const r of rows) console.log(r.same ? 'same   ' : 'CHANGED', (r.sha256 || '-').slice(0, 12), r.path, '-', r.what);
const mem = [THEN, P].map(c => sha(show(c, A + 'src/06hc-memory-semantic.js'))); console.log(mem[0] === mem[1] ? 'same   ' : 'CHANGED', mem[1].slice(0, 12), A + 'src/06hc-memory-semantic.js - automatic memory (not the search, but the gate asks for it)');
if (out) fs.writeFileSync(out, JSON.stringify(value, null, 1) + '\n', { flag: 'wx' });
console.log(rows.length, 'places,', other.length, 'changed'); process.exit(0);
