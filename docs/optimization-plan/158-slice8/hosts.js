'use strict';
// Lists every call of the storage layer outside the modules of slice 7: which host lines go, what the new call is.
const fs = require('node:fs'), path = require('node:path'), acorn = require('acorn');
const dir = process.argv[2], FAM = /^(01[n-t]-|01w|01x|01a[a-l]|13ah|13a[i-n]-|13a[q-v]-|13ax-work)/, GO = new Set(['purpose', 'schema', 'scopeId', 'recordId', 'keys', 'enabled', 'validateSealedText', 'maxPlaintextBytes', 'maxFileBytes', 'validateSealedLine']);
const out = [];
for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.js') && !FAM.test(name)).sort()) {
  const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\uFEFF/, ' ').replace(/^#!/, '//'); if (!/WorkData(Store|Journals)\.create|stewardCursorHost = /.test(text)) continue;
  const ast = acorn.parse(text, { ecmaVersion: 'latest', allowReturnOutsideFunction: true });
  const nameOf = stmt => stmt.id?.name || stmt.declarations?.map(d => d.id.name || '{}').join(',') || text.slice(stmt.start, stmt.start + 40).split('\n')[0];
  const visit = (node, top, inner) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'FunctionDeclaration' && node.id) inner = node.id.name; if (node.type === 'VariableDeclarator' && node.init && /Function/.test(node.init.type)) inner = node.id.name;
    const callee = node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.name;
    let object = null, kind = '';
    if (callee === 'WorkDataStore' && /^create/.test(node.callee.property.name) || callee === 'WorkDataJournals') { object = node.arguments[0]; kind = callee + '.' + node.callee.property.name; }
    if (node.type === 'VariableDeclarator' && node.id.name === 'stewardCursorHost') { object = node.init; kind = 'host'; }
    if (object?.type === 'ObjectExpression') {
      const gone = [], stay = [];
      for (const prop of object.properties) { const key = prop.type === 'SpreadElement' ? '...' + text.slice(prop.argument.start, prop.argument.end).slice(0, 40) : prop.key.name || prop.key.value;
        const journal = kind === 'WorkDataJournals.create';
        if (GO.has(key) || journal && ['writeJson', 'onRollbackFailure'].includes(key) || prop.type === 'SpreadElement' && /capturedFile/.test(text.slice(prop.start, prop.end))) gone.push(key);
        else if (key === 'chunked') stay.push('passReadError: true'); else if (journal && key === 'context') stay.push("context: { kind: '" + /kind: '([^']+)'/.exec(text.slice(prop.start, prop.end))[1] + "' }");
        else { const body = text.slice(prop.start, prop.end).replace(/\s+/g, ' '); stay.push(body.length > 90 ? key + ': (as it is)' : body); } }
      out.push({ file, top, inner, kind, gone, stay });
    }
    for (const key of Object.keys(node)) { const value = node[key]; if (Array.isArray(value)) value.forEach(item => visit(item, top, inner)); else if (value && typeof value.type === 'string') visit(value, top, inner); }
  };
  for (const stmt of ast.body) visit(stmt, nameOf(stmt), '');
}
if (require.main === module) for (const row of out) console.log(row.file, '|', row.inner || row.top, '|', row.kind, '| goes:', row.gone.join(' '), '| new: { ' + row.stay.join(', ') + ' }');
module.exports = out;
