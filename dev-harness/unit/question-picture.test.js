'use strict';
// 3.5: a choice of a question may carry a picture. The server keeps the path of a picture file and nothing else (04 questionPicture); the page fetches it through /api/file/preview,
// which serves only what lies in the folders of the thread (file-preview suites hold that).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const program = require('../lib/server-internals').loadServerInternals(['normalizeUserQuestions', 'nativeToolSchema']);

test('the tool offers the field, and nobody has to use it', () => {
  const option = program.nativeToolSchema('request_user_input').properties.questions.items.properties.options.items;
  assert.equal(option.properties.image.type, 'string'); assert.deepEqual(option.required, ['label']);
});
test('the path of a picture file is kept, anything else is left out', () => {
  const kept = value => program.normalizeUserQuestions([{ question: 'q', options: [{ label: 'a', image: value }] }])[0].options[0];
  assert.deepEqual(kept(' out/one.PNG '), { id: 'option_1', label: 'a', description: '', image: 'out/one.PNG' });
  for (const no of [undefined, 'a.exe', 'javascript:x', '', 7, { path: 'a.png' }, 'x'.repeat(1001) + '.png']) assert.deepEqual(kept(no), { id: 'option_1', label: 'a', description: '' }, JSON.stringify(no)?.slice(0, 40));
});
