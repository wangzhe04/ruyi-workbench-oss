'use strict';
// Every text key has a user. 222 of them had lost theirs over the years, in both languages and in the copy under docs, and every
// wording change was made four times for words that nobody could see (3.3, slice S3).
//
// A key counts as used if one of these names it, in the page, the service, the desktop program or the tools:
//   · the whole key as a string, or in a data-i18n attribute (a plural ending may be missing: `x.count` for `x.count.one`)
//   · a piece that a string is built from: `a.b.${id}.c`, 'a.b.' + id, 'a.b.' + id + '.c'
//   · a short name behind a wrapper such as hl('step'), if the files of that part of the page hold the short name (WRAPPERS)
//   · an error code that has its own words: 'thread.not_started' -> error.code.threadNotStarted
//   · BUILT below, for the few that are put together in another way. An entry must point at the place that does it.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.resolve(__dirname, '../..'), at = file => path.join(ROOT, 'ruyi-workbench', file);
const walk = (dir, kind) => fs.readdirSync(at(dir), { withFileTypes: true }).flatMap(entry => entry.isDirectory()
  ? (/^(?:node_modules|vendor|locales)$/.test(entry.name) ? [] : walk(dir + '/' + entry.name, kind)) : kind.test(entry.name) ? [dir + '/' + entry.name] : []);
const files = [...walk('app/public', /\.(?:js|html)$/), ...walk('app/src', /\.js$/), ...walk('desktop', /\.(?:cs|js|html)$/), ...walk('tools', /\.(?:js|ps1)$/)];
const texts = files.map(file => fs.readFileSync(at(file), 'utf8')), all = texts.join('\n');

const BUILT = [
  ['hl.seqPreset.', 'app/public/js/hyperlink-sequence.js', "'seqPreset'"], ['hl.run.ask', 'app/public/js/hyperlink-cards.js', "'run.askContinue'"],
  ['externalBots.discover', 'app/public/js/external-bots.js', "'externalBots.discover' + "], ['claudeEndpoint.preset.', 'app/public/js/util.js', 'claudeEndpoint.preset.'],
];
// The files in which a short name behind the wrapper is written.
const WRAPPERS = { hl: /hyperlink|motion-stage|chat-render|reference-player|turn-works/, privacy: /privacy/, workData: /work-data|data-backup/, dataBackup: /data-backup|work-data/, externalBots: /external-bot/,
  decisions: /decision|steward|prompt/, botSetup: /external-bot-setup/, migration: /migration/, relay: /relay/, mediaImage: /image|protected/, mission: /./, maintenance: /work-data/, onboarding: /onboard/ };

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), single = key => key.replace(/\.(?:zero|one|two|few|many|other)$/, '');
function users() {
  const whole = new Set([...all.matchAll(/(['"`])([A-Za-z][\w-]*(?:\.[\w-]+)*)\1/g)].map(m => m[2]));
  for (const m of all.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) for (const piece of m[1].split(/[;,:\s]+/)) whole.add(piece);
  const codes = new Set([...all.matchAll(/'([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)'/g)].map(m => 'error.code.' + m[1].replace(/[._]([a-z0-9])/g, (_, letter) => letter.toUpperCase())));
  const built = new Map();
  for (const m of all.matchAll(/`([A-Za-z][\w-]*\.[\w.-]*(?:\$\{[^`]*?\}[\w.-]*)+)`/g)) { const pieces = m[1].split(/\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/); built.set(pieces.join('*'), pieces); }
  for (const m of all.matchAll(/(['"])([A-Za-z][\w-]*(?:\.[\w-]+)*\.[\w-]*)\1\s*\+/g)) {
    const tail = /^[^;,\n]*?\+\s*(['"])(\.[\w.-]+)\1/.exec(all.slice(m.index + m[0].length, m.index + m[0].length + 160)), pieces = [m[2], tail ? tail[2] : ''];
    built.set(pieces.join('*'), pieces);
  }
  built.delete('error.code.*');   // built from the codes above: any other one must not pass
  const patterns = [...built.values()].map(pieces => ({ first: pieces[0], fits: new RegExp('^' + pieces.map(escape).join('(.+)') + '$'), wrapper: !/\..*\./.test(pieces[0]) && pieces.slice(1).every(piece => !piece) }));
  for (const one of patterns.filter(row => row.wrapper)) {
    const own = WRAPPERS[one.first.split('.')[0]];
    one.near = texts.filter((text, i) => files[i].startsWith('app/public/') && (own ? own.test(files[i]) : ["'", '"', '`'].some(q => text.includes(q + one.first)))).join('\n');
  }
  const named = (text, key) => ["'", '"', '`'].some(q => text.includes(q + key + q) || text.includes(q + single(key) + q)) || new RegExp('[{,\\s]' + escape(key) + '\\s*:').test(text);
  return key => whole.has(key) || whole.has(single(key)) || codes.has(key) || BUILT.some(([prefix]) => key.startsWith(prefix)) || patterns.some(one => {
    const rest = one.fits.exec(key)?.[1];
    if (rest === undefined) return false;
    if (!one.wrapper || named(one.near, rest)) return true;
    for (let i = rest.indexOf('.'); i >= 0; i = rest.indexOf('.', i + 1)) if ([`'${rest.slice(0, i + 1)}'`, '`' + rest.slice(0, i + 1) + '$'].some(piece => one.near.includes(piece))) return true;
    return false;
  });
}

test('every text key has a user', () => {
  const used = users(), keys = Object.keys(JSON.parse(fs.readFileSync(at('app/public/locales/zh-CN.json'), 'utf8')));
  assert.ok(keys.length > 5000, 'the real catalog'); assert.deepEqual(['steward.nobody.says.this', 'hl.nobodySaysThis', 'chat.codeCopied', 'hl.disabled', 'privacy.covered', 'error.code.zzNobody'].map(used), Array(6).fill(false), 'the control: an unused key is seen');
  assert.deepEqual(keys.filter(key => !used(key)), [], 'nobody seems to show these texts. If that is so, delete them in both languages. If a key is put together in a way this check cannot see, name the place in BUILT, or the file in WRAPPERS');
});

test('what is put together in another way still is', () => {
  for (const [prefix, file, piece] of BUILT) assert.ok(fs.readFileSync(at(file), 'utf8').includes(piece), prefix + ' is no longer built in ' + file);
});
