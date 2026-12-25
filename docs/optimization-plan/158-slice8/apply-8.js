'use strict';
// node apply-8.js <folder app/src>             tries every row of rows-8.js; changes nothing
// node apply-8.js <folder app/src> --modules   the same, and looks whether the three old modules are the ones that new/ was written against
// ... --write                                  does it (steps 2 to 4 of 8.md together with --modules, step 3 alone without it)
const fs = require('node:fs'), path = require('node:path'), { rows } = require('./rows-8.js');
const src = path.resolve(process.argv[2] || '.'), write = process.argv.includes('--write'), texts = new Map(); let bad = 0, minus = 0, left = 0;
const functionAt = (text, name) => { const start = text.search(new RegExp('^(?:async )?function\\*? ?' + name.replace('$', '\\$') + '\\(', 'm')); if (start < 0) return null;
  const firstEnd = text.indexOf('\n', start), one = text.slice(start, firstEnd); if (/\}\s*(?:\/\/.*)?$/.test(one) && (one.match(/\{/g) || []).length === (one.match(/\}/g) || []).length) return [start, firstEnd];
  return [start, text.indexOf('\n}', start) + 2]; };
for (const row of rows) {
  const file = path.join(src, row.file); if (!texts.has(file)) texts.set(file, fs.readFileSync(file, 'utf8'));
  let text = texts.get(file), start = 0, end = text.length, problem = '';
  if (row.fn) { const at = functionAt(text, row.fn); if (!at) problem = 'function ' + row.fn + ' not found'; else [start, end] = at; }
  let part = text.slice(start, end), next = part;
  if (!problem) {
    if (row.body !== undefined) next = row.body;
    else if (row.old !== undefined) { const scope = text, hits = scope.split(row.old).length - 1; if (hits !== 1) problem = hits + ' times: ' + row.old.slice(0, 60); else { start = 0; end = text.length; next = text.replace(row.old, () => row.put); } }
    else { const lines = part.split('\n'), a = lines.findIndex(line => line.startsWith(row.from)), b = a < 0 ? -1 : lines.findIndex((line, i) => i >= a && line.startsWith(row.to) && (row.to.trim() !== '}' || line === row.to)), again = lines.filter(line => line.startsWith(row.from)).length;
      if (a < 0 || b < 0 || again !== 1) problem = 'from/to not found once (' + again + '): ' + row.from.slice(0, 60); else { lines.splice(a, b - a + 1, ...(row.put === '' ? [] : row.put.split('\n'))); next = lines.join('\n'); } }
  }
  if (problem && row.done) { console.log('--', row.id, row.file, 'not there: ' + row.done + ' has taken it out'); left++; continue; }
  if (problem) { bad++; console.log('XX', row.id, row.file, problem); continue; }
  let result = text.slice(0, start) + next + text.slice(end); if (row.body === '' && result[start] === '\n') result = result.slice(0, start) + result.slice(start + 1);
  minus += text.split('\n').length - result.split('\n').length; texts.set(file, result);
}
console.log(rows.length - bad - left, 'of', rows.length, 'rows fit; lines less outside the modules:', minus);
// Steps 2 and 4: new/ over the three old modules, the two fixtures, 01n, 01o and 01r away, their three objects out of manifest.json.
if (process.argv.includes('--modules')) {
  const crypto = require('node:crypto'), blob = file => { const body = Buffer.from(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')); return crypto.createHash('sha1').update('blob ' + body.length + '\0').update(body).digest('hex').slice(0, 9); };
  const base = { '01p-work-data-store.js': '5c75070b0', '01q-work-data-records.js': '40c6bfe6b', '01s-work-data-journals.js': '97aa2f8e7' }, fresh = path.join(__dirname, 'new'), harness = path.resolve(src, '../../../dev-harness/lib');
  for (const [name, wanted] of Object.entries(base)) { const now = blob(path.join(src, name)); if (now === blob(path.join(fresh, name))) console.log('--', name, 'is the new one already'); else if (now !== wanted) { bad++; console.log('XX', name, 'is ' + now + ', new/ was written against ' + wanted + '. Either the storage repair is not merged yet, or it was changed since: look at git diff ' + wanted + ' ' + now + ', take what is new over into new/ by hand, then put ' + now + ' into this line of the program'); } else console.log('ok', name, now); }
  if (write && !bad) {
    for (const name of Object.keys(base)) fs.copyFileSync(path.join(fresh, name), path.join(src, name));
    for (const name of fs.readdirSync(path.join(fresh, 'dev-harness-lib'))) fs.copyFileSync(path.join(fresh, 'dev-harness-lib', name), path.join(harness, name));
    const gone = ['01n-work-data-crypto.js', '01o-work-data-keys.js', '01r-work-data-chunks.js'], file = path.join(src, 'manifest.json'), manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const name of gone) fs.rmSync(path.join(src, name), { force: true });
    manifest.modules = manifest.modules.filter(row => !gone.includes(row.file)); fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
  }
}
if (write && !bad) for (const [file, text] of texts) fs.writeFileSync(file, text);
console.log(bad ? 'Nothing was written.' : write ? 'Written.' : 'Nothing was written (look only).');
process.exitCode = bad ? 1 : 0;
