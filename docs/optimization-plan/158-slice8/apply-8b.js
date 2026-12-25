'use strict';
// Commit 2 of slice 8, the part that a program can do: takes the lines of the encryption out of every host (part 6 of 8.md).
//   node apply-8b.js <folder app/src>            looks only, prints what goes from each host
//   node apply-8b.js <folder app/src> --write    writes it (your own worktree, after commit 1)
// It does not touch the functions that only fetch a key; check-8.js --final names what is left of them.
const fs = require('node:fs'), path = require('node:path'), acorn = require('acorn');
const dir = path.resolve(process.argv[2] || '.'), write = process.argv.includes('--write'), FAM = /^(01[n-t]-|01w|01x|01a[a-l]|13ah|13a[i-n]-|13a[q-v]-|13ax-work)/;
const GO = new Set(['purpose', 'schema', 'scopeId', 'recordId', 'keys', 'enabled', 'validateSealedText', 'maxPlaintextBytes', 'maxFileBytes', 'validateSealedLine']);
let hosts = 0, lines = 0;
for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.js') && !FAM.test(name)).sort()) {
  const full = path.join(dir, file), text = fs.readFileSync(full, 'utf8'); if (!/WorkData(Store|Journals)\.create|stewardCursorHost = /.test(text)) continue;
  const bom = text.startsWith('\uFEFF') ? ' ' : '', edits = [];
  const ast = acorn.parse(bom ? bom + text.slice(1) : text.replace(/^#!/, '//'), { ecmaVersion: 'latest', allowReturnOutsideFunction: true });
  const visit = node => {
    if (!node || typeof node.type !== 'string') return;
    const owner = node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.name; let object = null, journal = false;
    if (owner === 'WorkDataStore' && /^create/.test(node.callee.property.name) || owner === 'WorkDataJournals') { object = node.arguments[0]; journal = owner === 'WorkDataJournals'; }
    if (node.type === 'VariableDeclarator' && node.id.name === 'stewardCursorHost') object = node.init;
    if (object?.type === 'ObjectExpression') {
      hosts++; const gone = [], props = object.properties, keep = props.filter(prop => { const key = prop.key && (prop.key.name || prop.key.value), go = GO.has(key) || journal && ['writeJson', 'onRollbackFailure'].includes(key); if (go) gone.push(key); return !go; });
      for (const prop of keep) { const key = prop.key && (prop.key.name || prop.key.value); if (key === 'chunked') edits.push([prop.start, prop.end, 'passReadError: true']);
        if (journal && key === 'context') { const kind = prop.value.properties.find(row => row.key.name === 'kind'); edits.push([prop.value.start, prop.value.end, '{ ' + text.slice(kind.start, kind.end) + ' }']); } }
      // Lines at the end go with the comma before them, all others with the comma and the white space behind them.
      const last = props.findLastIndex(prop => keep.includes(prop));
      props.forEach((prop, i) => { if (keep.includes(prop) || i > last) return; let end = prop.end; const tail = /^\s*,[ \t]*(?:\n[ \t]*)?/.exec(text.slice(end)); if (tail) end += tail[0].length; edits.push([prop.start, end, '']); });
      if (last >= 0 && last < props.length - 1) { const from = props[last].end, end = object.end - 1, between = text.slice(props.at(-1).end, end); edits.push([from, end, between.includes('//') ? ',' + between.replace(/^\s*,/, '') : ' ']); }
      if (gone.length) console.log(file + ':' + text.slice(0, object.start).split('\n').length + '  goes: ' + gone.join(' '));
    }
    for (const key of Object.keys(node)) { const value = node[key]; if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value.type === 'string') visit(value); }
  };
  visit(ast);
  let next = text; for (const [start, end, put] of edits.sort((a, b) => b[0] - a[0])) next = next.slice(0, start) + put + next.slice(end);
  // memoryBodyScope(dir) was the value of scopeId, but it also refuses a folder that is not one of the memory: the question stays.
  if (file.startsWith('06d-')) { const at = "'work_data.memory_target_invalid', statusCode: 503 });\n  return WorkDataStore.createText({"; if (next.split(at).length !== 2) throw Error('06d: memoryBodyStore not found'); next = next.replace(at, () => at.replace('  return', '  memoryBodyScope(dir);\n  return')); }
  acorn.parse(bom ? bom + next.slice(1) : next.replace(/^#!/, '//'), { ecmaVersion: 'latest', allowReturnOutsideFunction: true });
  lines += text.split('\n').length - next.split('\n').length; if (write) fs.writeFileSync(full, next);
}
const own = path.join(dir, '01p-work-data-store.js'), store = fs.readFileSync(own, 'utf8'); if (store.split('host.chunked === true').length !== 2) throw Error('01p: host.chunked is not there once');
if (write) fs.writeFileSync(own, store.replace('host.chunked === true', 'host.passReadError === true'));
console.log(hosts + ' hosts; lines less: ' + lines + (write ? '. Written.' : '. Nothing was written.'));
