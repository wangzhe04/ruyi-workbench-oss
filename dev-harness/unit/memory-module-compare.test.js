'use strict';
// dev-harness/search-groups/memory-module.cjs compares automatic memory with 3.2.1 for the release gate. It has to say "the same" today, and it has to
// notice a changed rule: each change below is one number or one word in the part that chooses what goes along with a message.
const { test } = require('node:test'), assert = require('node:assert/strict'), cp = require('node:child_process'), path = require('node:path');
const { compare } = require('../search-groups/memory-module.cjs');
const tagged = cp.spawnSync('git', ['-C', path.resolve(__dirname, '../..'), 'rev-parse', '--verify', '-q', 'v3.2.1^{commit}'], { windowsHide: true }).status === 0;
const swap = (from, to) => (name, text) => { if (name !== '06hc-memory-semantic.js') return text; assert.equal(text.split(from).length, 2, 'not where it was: ' + from); return text.replace(from, () => to); };

test('automatic memory decides as in 3.2.1', { skip: tagged ? false : 'the tag v3.2.1 is not in this clone' }, async () => {
  const value = await compare(400); assert.equal(value.different, 0, JSON.stringify(value.first)); assert.ok(value.decisions >= 200 && value.additions >= 20, JSON.stringify(value));
  assert.equal(value.explicit.whereTheModelJudged, 0, 'the search that somebody asks for differs only where the model did not judge');
});
test('a changed rule of automatic memory is seen', { skip: tagged ? false : 'the tag v3.2.1 is not in this clone' }, async () => {
  for (const change of [swap('ADD_MARGIN = 0.15', 'ADD_MARGIN = 0.3'), swap('ADD_LEAD = 0.03', 'ADD_LEAD = 0.1'), swap('OTHER_LANGUAGE = 0.02', 'OTHER_LANGUAGE = 0.2'), swap('KEEP_MARGIN = 0.08', 'KEEP_MARGIN = 0.16'), swap("['reference','lesson'].includes(entry.type)", "['reference'].includes(entry.type)"),
    swap('maxEncodeDocuments:automaticBaseline?0:128', 'maxEncodeDocuments:128')])
    assert.ok((await compare(400, 1, change)).different > 0, String(change));
});
