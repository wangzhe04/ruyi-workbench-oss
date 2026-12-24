'use strict';
// The HyperLink window as somebody uses it: a wish that was written is not lost by a slip beside the window, and a file
// that is asked for is the one that opens, also when it is not among the newest. The real page modules run in a small
// page (lib/page-dom.js); the answers have the form the server gives them (04jf-hyperlink-timeline.js).
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const hex = (n, length) => String(n).padStart(4, '0').repeat(16).slice(0, length);
// 45 works of the voice component, the newest first, as the server lists them.
const voices = Array.from({ length: 45 }, (_, i) => {
  const run = hex(i + 1, 32);
  return { ref: `rlink:${run}:0`, run, jobId: 'job' + (i + 1), digest: hex(i + 100, 64), sha256: hex(i + 200, 64), operation: 'voice_generate', profile: 'voice', state: 'done',
    role: 'master', kind: 'data', type: 'audio.speech', name: `Line ${i + 1}.`, bytes: 1000, durationMs: 1500, updated: 1766500000000 + i * 60000, checks: [] };
}).reverse();
// One job of the same component with 45 files.
const batch = hex(900, 32);
const lines = Array.from({ length: 45 }, (_, i) => ({ ...voices[0], ref: `rlink:${batch}:${i}`, run: batch, sha256: hex(i + 300, 64), name: `Sentence ${i + 1}.`, updated: 1766400000000 }));
const asked = [], answers = {
  modules: () => ({ homes: [], modules: [{ id: 'voice', name: 'Voice', bundled: true, source: 'declared', available: true, halves: ['files', 'tasks'], files: 45, errors: [] },
    { id: 'motion', available: true, halves: ['files', 'tasks'], errors: [] }] }),
  library({ profile, query, run, offset = 0, limit = 20 }) {
    const found = profile === 'voice' ? [...voices, ...(run === batch ? lines : [])].filter(row => (!query || row.name.includes(query)) && (!run || row.run === run)) : [];
    return { items: found.slice(offset, offset + limit), total: found.length, editAllowed: true };
  },
  list: ({ offset = 0 }) => ({ items: voices.slice(offset, offset + 20), total: 45 }),
  inspect({ run }) { const row = [...voices, ...lines].find(voice => voice.run === run); return { receipt: { ...row, artifacts: [row] } }; },
  compare: ({ ref, otherRef }) => ({ candidates: [ref, otherRef].map(one => [...voices, ...lines].find(voice => voice.ref === one)) }),
  tracks: () => ({ tracks: [], total: 0 }),
};
const page = openPage({ api: (url, { body }) => {
  if (url !== '/api/hyperlink/project') return { ok: true };
  asked.push(body);
  return answers[body.action] ? { ok: true, ...answers[body.action](body) } : Response.json({ ok: false, code: 'rlink.action' }, { status: 400 });
} });
const { document } = page;
let openWindow, t;
before(async () => {
  page.add('div', 'toastTray');
  const { state } = await page.load('state.js');
  Object.assign(state, { config: {}, currentSession: { id: 's1', cwd: 'C:/p', messages: [] } });
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  openWindow = (await page.load('hyperlink-open.js')).openHyperLinkProject;
});
let frame;
beforeEach(() => { frame?.close(); page.questions.length = 0; page.answer = true; asked.length = 0; });

const until = async (what, limit = 200) => { for (let i = 0; i < limit; i += 1) { const found = what(); if (found) return found; await page.wait(10); } throw new Error('not reached: ' + what); };
const backdrop = () => document.querySelector('.modal-backdrop'), slip = () => page.fire(backdrop(), 'mousedown');
async function planning() {
  frame = openWindow({});
  (await until(() => document.querySelector('[data-section=brief]'))).click();
  return until(() => document.querySelector('textarea[name=what]'));
}

const wish = 'A tired knight walks to the gate, kneels, then stands up slowly';
test('a written wish is not thrown away by a slip beside the window, Esc or the cross without a question', async () => {
  page.type(await planning(), wish);
  page.answer = false;
  for (const leave of [slip, () => backdrop().__cancel(), () => page.button('', document.querySelector('.modal-head')).click()]) leave();
  assert.deepEqual(page.questions, Array(3).fill(t('modal.discardConfirm')));
  assert.equal(document.querySelector('textarea[name=what]')?.value, wish);
  // Another page of the window changes nothing about it.
  document.querySelector('[data-section=library]').click();
  await page.wait(30);
  slip();
  assert.equal(page.questions.length, 4);
  page.answer = true;
  slip();
  assert.equal(backdrop(), null);
});
test('a field of the detailed plan counts as well', async () => {
  await planning();
  document.querySelector('[data-mode=single]').click();
  page.type(await until(() => document.querySelector('[name=query]')), 'walk to the door');
  page.answer = false;
  slip();
  assert.deepEqual([page.questions.length, !!backdrop()], [1, true]);
});
test('nothing written, nothing asked: looking around and searching close as before', async () => {
  await planning();
  document.querySelector('[data-mode=single]').click();
  await until(() => document.querySelector('[name=query]'));
  document.querySelector('[data-section=library]').click();
  page.type(await until(() => document.querySelector('input[type=search]')), 'knight');
  slip();
  assert.deepEqual([page.questions.length, backdrop()], [0, null]);
});

const open = () => document.querySelector('.hl-entry[aria-pressed=true] .hl-words')?.textContent || '';
const isOpen = number => open().includes(`Line ${number}.`);
test('"Open in the library" opens the file of the record, also behind 40 newer ones, and leads back to all', async () => {
  frame = openWindow({ run: voices.find(row => row.name === 'Line 5.').run, history: true });
  (await until(() => page.button(t('hl.file.openShelf')))).click();
  await until(open);
  assert.ok(isOpen(5), open());
  const form = document.querySelector('.hl-search');
  assert.equal(page.button(t('hl.allClips'), form), null, 'a voice is not a motion');
  page.button(t('hl.clear'), form).click();
  await until(() => document.querySelectorAll('.hl-entry').length === 20);
});
test('"Use A" opens A in a job that holds more files than one page', async () => {
  frame = openWindow({ run: batch, history: true });
  (await until(() => page.button(t('hl.file.openShelf')))).click();
  await until(open);
  const said = text => open().includes(text), turn = async (to, text) => { page.button(t(to)).click(); await until(() => said(text)); };
  assert.ok(said('Sentence 1.'), open());
  await turn('hl.nextPage', 'Sentence 21.');
  document.querySelectorAll('.hl-entry')[4].click(); await until(() => said('Sentence 25.'));
  page.button(t('hl.pin')).click();
  await turn('hl.nextPage', 'Sentence 41.');
  page.button(t('hl.compare')).click();
  (await until(() => document.querySelector('[data-choice=A]'))).click();
  await until(() => said('Sentence 25.'));
  assert.equal(document.querySelectorAll('.hl-entry').length, 20, 'on its own page');
  await turn('hl.prevPage', 'Sentence 1.');
});
test('"Use A" opens A, also when A is on another page than the file that is open', async () => {
  frame = openWindow({ run: voices[0].run, history: true });
  (await until(() => page.button(t('hl.file.openShelf')))).click();
  await until(open);
  page.button(t('hl.clear'), document.querySelector('.hl-search'))?.click();
  await until(() => document.querySelectorAll('.hl-entry').length === 20);
  assert.ok(isOpen(45), open());
  page.button(t('hl.pin')).click();
  page.button(t('hl.nextPage')).click();
  await until(() => isOpen(25));
  page.button(t('hl.compare')).click();
  (await until(() => document.querySelector('[data-choice=A]'))).click();
  await until(() => isOpen(45));
});
