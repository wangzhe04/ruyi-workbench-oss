'use strict';
// Development material built from the three memory question sets that were already used for acceptance.
// They are consumed: results on them guide changes and never count as an independent evaluation.
//   SEMANTIC_DEV_SET=20261202|20261203|attribute|all   SEMANTIC_DEV_CELL=128-sparse
// The memory evaluation needs one set: automatic recall reads at most 128 headers.
// Memory form: library()/queries. Search form: documents/queries, one message per memory.
const fs = require('node:fs');
const path = require('node:path');
const EVIDENCE = path.join(__dirname, '../../../docs/optimization-plan/evidence/semantic-retrieval-20261116');
const SETS = {20261202:'sr5-independent-wire-20261202', 20261203:'sr5-independent-wire-20261203', attribute:'sr5-attribute-wire-20261203'};
const read = (set, file) => JSON.parse(fs.readFileSync(path.join(EVIDENCE, SETS[set], file), 'utf8'));

function load(set, cell = '128-sparse') {
  const inputs = read(set, 'inputs.json');
  const gold = new Map(read(set, 'gold.json').rows.map(row => [row.id, row]));
  const library = inputs.libraries[cell];
  if (!library) throw Error('cells: ' + Object.keys(inputs.libraries));
  const queries = inputs.questions.map(question => {
    const row = gold.get(question.id);
    return {id:set + '-' + question.id, text:question.text, dir:row.direction, group:row.kind,
      relevant:row.relevant.map(id => set + '-' + id), near:row.nearMemoryId && set + '-' + row.nearMemoryId, ambiguous:false};
  });
  return {library:library.map(row => ({...row, id:set + '-' + row.id})), queries};
}

const chosen = process.env.SEMANTIC_DEV_SET || 'all';
const sets = (chosen === 'all' ? Object.keys(SETS) : [chosen]).map(set => load(set, process.env.SEMANTIC_DEV_CELL));
const rows = sets.flatMap(set => set.library);
const queries = sets.flatMap(set => set.queries);
module.exports = {
  split:'consumed-' + chosen + '-' + (process.env.SEMANTIC_DEV_CELL || '128-sparse'), library:() => rows,
  documents:rows.map(row => ({id:row.id, text:row.name + (/[。.!?！？]$/.test(row.name) ? ' ' : /\p{Script=Han}/u.test(row.name) ? '。' : '. ') + row.description})),
  queries:queries.map(query => ({...query, kind:query.relevant.length ? 'positive' : 'no-answer'})),
};
