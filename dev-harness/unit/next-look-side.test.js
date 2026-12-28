'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, tick } = require('../lib/page-dom.js');
const page = openPage();

let sideFiles, sideSteps, pageText, pathKey, collectSessionArtifacts;
before(async () => {
  ({ sideFiles, pageText } = await page.load('look-results.js'));
  ({ sideSteps } = await page.load('look-side.js'));
  ({ pathKey, collectSessionArtifacts } = await page.load('artifact-changes.js'));
  await (await page.load('i18n.js')).setLocale('en-US');
});

const entry = { path: 'C:\\Reports\\a.txt', turnSeq: 4, entrySeq: 2, op: 'modify', currentBytes: 12 };
function results(changes, journal, artifacts = []) {
  const turnSummary = { turnSeq: 4, cwd: 'c:/Reports', filesChanged: changes, artifacts };
  const session = { cwd: 'D:\\Elsewhere', messages: [{ role: 'assistant', turnSummary }] };
  return sideFiles(pathKey, session, collectSessionArtifacts(session), journal);
}

test('One path, one row. The turn created it and the latest saved write edited it.', () => {
  const rows = results([{ path: '.\\A.txt', op: 'create', lastOp: 'modify' }],
    [entry, { ...entry, entrySeq: 1, op: 'create' }], [{ path: 'C:/Reports/a.txt' }, { path: 'archive/a.txt' }]);
  assert.deepEqual(rows.map(row => row.key), ['c:/reports/a.txt', 'c:/reports/archive/a.txt']);
  assert.equal(rows[0].op, 'create');
  assert.equal(rows[0].entry, entry);
  assert.equal(rows[1].entry, null);
});

test('A missing or uncertain checkpoint never gives the result an undo', () => {
  const file = { path: 'a.txt', op: 'modify', revertible: true };
  for (const change of [{ skipped: true }, { unsure: true }, { unclear: true }, { entrySeq: -1 }, { entrySeq: null },
    { op: 'unknown' }, { turnSeq: 3 }]) {
    assert.equal(results([file], [{ ...entry, ...change }])[0].entry, null);
  }
  assert.equal(results([file], [])[0].entry, null);
  assert.equal(results([{ ...file, revertible: false }], [entry])[0].entry, null);
  const missing = results([{ ...file, op: 'delete' }], [{ ...entry, op: 'delete', currentBytes: null }])[0];
  assert.equal(missing.missing, true);
  assert.equal(missing.entry.op, 'delete');
});

test('Undone and temporary outputs stay out of results. A later write can return the path.', () => {
  assert.deepEqual(results([], [entry]), []);
  const changed = [{ path: 'a.txt', op: 'create', reverted: true }];
  assert.deepEqual(results(changed, [entry], [{ path: 'a.txt' }]), []);
  const newer = { ...entry, turnSeq: 5 };
  assert.equal(results(changed, [newer])[0].entry, newer);
});

test('Ordered segments and calls describe the same work, including cancelled and failed steps', () => {
  const calls = [{ id: 'a', name: 'file_read', input: { path: 'c:\\folder\\one.txt' } },
    { id: 'b', name: 'file_write', input: { file_path: 'folder/two.txt' }, isError: true }];
  const segments = [{ type: 'thinking', text: 'ignore' }, { type: 'tool', toolCallId: 'b' },
    { type: 'tool', toolCallId: 'a', status: 'cancelled' }];
  assert.deepEqual(sideSteps({ toolCalls: calls, segments }), [
    { name: 'file_write', file: 'two.txt', status: 'error' },
    { name: 'file_read', file: 'one.txt', status: 'cancelled' },
  ]);
  assert.equal(sideSteps({ toolCalls: calls }).length, 2);
  assert.equal(sideSteps({ segments: [{ type: 'tool', name: 'file_read', status: 'running' }] })[0].status, 'running');
  assert.deepEqual(sideSteps(null), []);
});

test('Only explicit text breaks make numbered pages. The Office DOM belongs to the file renderer.', () => {
  const make = (tag, cls, attrs, ...children) => ({ tag, cls, children });
  let pages = null;
  const node = { textContent: 'First\nline\fSecond', replaceWith(...items) { pages = items; } };
  pageText({ querySelector: selector => selector === '.fp-body' ? node : null }, make);
  assert.equal(pages.length, 2);
  assert.equal(pages[0].children[0].children[0], 'First\nline');
  assert.equal(pages[1].children[1].children[0], '2 / 2');
  pages = null;
  node.textContent = 'One\nTwo';
  pageText({ querySelector: () => node }, make);
  pageText({ querySelector: () => null }, make);
  assert.equal(pages, null);
});

test('The live pane ignores a late history response, keeps one preview, and returns focus through both layers', async () => {
  const { createMoves } = await page.load('look-moves.js'), { furnishSide } = await page.load('look-side.js');
  const moves = createMoves(), pane = page.add('aside', 'toolPane');
  const process = page.add('button', 'lookProcessBtn'), results = page.add('button', 'lookResultBtn');
  let half = 'process', talk = { id: 'old', messages: [] }, finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const actions = {
    pathKey, results: collectSessionArtifacts, activeTurns: new Map(), state: {}, humanizeToolName: name => name,
    switchTab(tab, overview) {
      half = ['changes', 'artifacts'].includes(tab) ? 'result' : 'process';
      pane.dispatchEvent(new CustomEvent('ruyi:side-tab', { detail: { tab, overview } }));
    },
    api: async url => url.endsWith('=old') ? pending : { entries: [entry] },
    artifactGroupsOf: async () => [], isTextishPath: () => true,
    async renderFilePreviewInto(node) { node.append('new report'); },
    async openChangeDiff(file, id, node) { node.append(id + ' diff'); },
    sorry: assert.fail,
  };
  const paint = () => side.paint(true, half);
  const side = furnishSide(moves, { pane, session: () => talk, open: () => true, half: () => half, acts: () => actions, paint });
  try {
    side.show('result');
    talk = { id: 'new', messages: [{ role: 'assistant', toolCalls: [{ name: 'read' }], turnSummary: {
      turnSeq: 4, filesChanged: [{ path: 'report.txt', op: 'create' }, entry],
    } }] };
    paint(); await tick();
    finish({ entries: [{ ...entry, path: 'stale.txt' }] }); await tick();
    assert.equal(pane.querySelectorAll('.look-file').length, 2);
    assert.equal(pane.querySelector('#lookPreview').textContent, 'new report');
    assert.equal(pane.querySelector('[data-action="changes.revert"]'), null);
    pane.querySelectorAll('.look-file')[1].click(); await tick();
    assert.equal(pane.querySelector('#lookPreview').textContent, 'new diff');
    const undo = pane.querySelector('[data-action="changes.revert"]');
    assert.ok(undo);
    side.running(true);
    assert.equal(undo.hidden, true);
    side.running(false);
    assert.equal(undo.hidden, false);
    const zoom = pane.querySelector('[data-action="look.side.large"]');
    zoom.focus(); zoom.click(); await tick();
    assert.equal(document.querySelectorAll('#lookPreview').length, 1);
    document.querySelector('.look-enlarged').__cancel();
    assert.equal(document.activeElement, zoom);
    side.returnFocus();
    assert.equal(document.activeElement, results);
    side.show('process');
    assert.equal(pane.querySelector('.look-steps li').textContent, 'read');
    pane.querySelector('[data-page="files"]').click();
    assert.equal(pane.dataset.sideView, 'tool');
    pane.querySelector('.look-back').click();
    assert.equal(pane.dataset.sideView, 'process');
    assert.equal(document.activeElement.dataset.page, 'files');
    side.returnFocus();
    assert.equal(document.activeElement, process);
    side.show('result'); await tick();
    assert.equal(pane.querySelector('#lookPreview').textContent, 'new diff');
    talk = null; paint(); await tick();
    assert.equal(pane.querySelector('#lookPreview'), null);
    assert.ok(pane.querySelector('[role="status"]').textContent);
  } finally { moves.back(); }
  assert.equal(pane.children.length, 0);
  assert.equal(pane.getAttribute('aria-labelledby'), null);
});

test('Three pictures share the original selection and press guard. Resizing does not answer.', async () => {
  const { createAskCard } = await page.load('ask-card.js');
  const header = page.add('div', 'lookSides');
  const options = ['A', 'B', 'C'].map(label => ({ label, id: label, image: label + '.png' }));
  const item = { id: 'pick', type: 'question', sessionId: 'one', payload: {
    questions: [{ id: 'images', question: 'Choose', answerMode: 'multiple', allowOther: false, options }],
  } };
  const card = createAskCard({ api: async () => ({ kind: 'image', dataUri: '' }), drafts: new Map() });
  const node = card.draw(null, item, 'talk');
  document.body.append(node);
  const trigger = node.querySelector('[data-focus="larger"]');
  trigger.focus(); trigger.click(); await tick();
  const layer = document.querySelector('.look-three'), zoom = layer.querySelector('[data-focus="expand"]');
  zoom.click();
  assert.ok(layer.classList.contains('is-wide'));
  page.fire(zoom, 'keydown', { key: 'Escape' });
  assert.equal(layer.classList.contains('is-wide'), false);
  assert.equal(document.activeElement, zoom);
  const take = layer.querySelector('[data-focus="take1"]');
  const choose = () => take.onclick({ currentTarget: take, detail: 0 });
  choose();
  assert.equal(card.begun(item.id), false);
  await page.wait(650);
  choose();
  assert.equal(node.querySelector('[data-focus="choice1"]').getAttribute('aria-pressed'), 'true');
  assert.equal(document.activeElement, trigger);
  assert.equal(layer.isConnected, false);
  node.remove(); header.remove();
});
