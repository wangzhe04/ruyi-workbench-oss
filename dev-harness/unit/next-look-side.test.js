'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, tick } = require('../lib/page-dom.js');
const page = openPage();

let sideFiles, sideSteps, pageText, collectSessionArtifacts;
before(async () => {
  ({ sideFiles, pageText } = await page.load('look-results.js'));
  ({ sideSteps } = await page.load('look-side.js'));
  ({ collectSessionArtifacts } = await page.load('artifact-changes.js'));
  await (await page.load('i18n.js')).setLocale('en-US');
});

const entry = { path: 'C:\\Reports\\a.txt', turnSeq: 4, entrySeq: 2, op: 'modify', currentBytes: 12 };
function results(changes, journal, artifacts = []) {
  const turnSummary = { turnSeq: 4, cwd: 'c:/Reports', filesChanged: changes, artifacts };
  const session = { cwd: 'D:\\Elsewhere', messages: [{ role: 'assistant', turnSummary }] };
  return sideFiles(session, collectSessionArtifacts(session), journal);
}

async function showResults(talk, entries, overrides = {}) {
  const { createMoves } = await page.load('look-moves.js');
  const { resultBook } = await page.load('look-results.js');
  const { make } = createMoves();
  const actions = { activeTurns: new Map(), artifactGroupsOf: async () => collectSessionArtifacts(talk),
    api: async () => ({ entries }), isTextishPath: () => true, async openChangeDiff() { return true; },
    async renderFilePreviewInto() {}, sorry: assert.fail, ...overrides };
  const button = (key, run) => Object.assign(make('button', '', {}, key), { onclick: run });
  const book = resultBook({ make, button, acts: () => actions, session: () => talk, count() {} });
  document.body.append(book.host);
  await book.load();
  const find = selector => book.host.querySelector(selector);
  return { find, action: key => find('[data-action="' + key + '"]'), refresh: (again = false) => book.load(again, true),
    close() { book.destroy(); book.host.remove(); } };
}

test('A mention cannot turn a reverted edit of an existing file into a deliverable', async () => {
  const { mentionedDeliverables, resolveArtifactGroups, pathKey } = await page.load('artifact-changes.js');
  const cwd = 'C:/Reports', path = cwd + '/notes.md';
  const talk = { cwd, messages: [{ role: 'assistant', content: 'Edited NOTES.md', turnSummary: {
    turnSeq: 4, cwd, filesChanged: [{ path, op: 'modify', reverted: true }], artifacts: [{ path }],
  } }] };
  const listings = new Map([[pathKey(cwd), new Set([pathKey(path)])]]);
  const groups = () => resolveArtifactGroups(collectSessionArtifacts(talk), mentionedDeliverables(talk), listings, cwd);
  assert.deepEqual(groups(), []);
  talk.messages.push({ role: 'assistant', turnSeq: 5, content: 'Saved notes.md' });
  assert.deepEqual(groups().map(group => group.turnSeq), [5]);
});

test('Rollback applies only to the recorded turn, keeps partial edits and retires removed outputs', async () => {
  const { sessionAfterRollback } = await page.load('artifact-changes.js');
  const cwd = 'C:/Reports', change = { path: 'a.txt', op: 'create', entrySeq: 2 };
  const summary = { turnSeq: 4, cwd, filesChanged: [change, { path: 'b.md', entrySeq: 4 },
    { path: 'c.md', entrySeq: 5, editOnly: true }, { path: 'd.docx', entrySeq: 6 }],
    artifacts: [{ path: 'A.txt' }, { path: 'b.md' }] };
  const original = { messages: [{ turnSummary: { ...summary, turnSeq: 3 } }, { turnSummary: summary }] };
  const next = sessionAfterRollback(original, 4, {
    reverted: [{ path: entry.path, op: 'create' }, { path: cwd + '/b.md', partial: true, remainingEntrySeq: 0 }],
    failed: [{ path: cwd + '/c.md', partial: true }, { path: cwd + '/d.docx' }],
  });
  const { filesChanged, artifacts } = next.messages[1].turnSummary;
  assert.equal(next.messages[0], original.messages[0]);
  assert.equal(change.reverted, undefined);
  assert.equal(summary.filesChanged[1].entrySeq, 4);
  assert.deepEqual(filesChanged, [{ ...change, reverted: true }, { path: 'b.md', entrySeq: 0 },
    { path: 'c.md', editOnly: true, partlyReverted: true }, { path: 'd.docx', entrySeq: 6 }]);
  assert.deepEqual(artifacts, [{ path: 'A.txt', reverted: true }, { path: 'b.md' }]);
});

test('An Artifacts read begun before Undo cannot put the older summary back', async context => {
  const { state } = await page.load('state.js');
  const { createArtifactChangesDomain, sessionAfterRollback } = await page.load('artifact-changes.js');
  const saved = state.currentSession, api = page.api;
  context.after(() => { state.currentSession = saved; page.api = api; });
  const talk = state.currentSession = { id: 'gallery', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [entry] } }] };
  let finish;
  page.api = () => new Promise(resolve => { finish = resolve; });
  const reading = createArtifactChangesDomain().renderArtifactsGallery();
  const changed = state.currentSession = sessionAfterRollback(talk, 4, { reverted: [entry] });
  finish({ ok: true, session: talk });
  await reading;
  assert.equal(state.currentSession, changed);
});

test('Two overlapping Artifacts reads keep the latest request even if the earlier one finishes first', async context => {
  const { state } = await page.load('state.js');
  const { createArtifactChangesDomain } = await page.load('artifact-changes.js');
  const saved = state.currentSession, api = page.api, pending = [];
  context.after(() => { state.currentSession = saved; page.api = api; });
  state.currentSession = { id: 'gallery', messages: [] };
  page.api = () => new Promise(resolve => pending.push(resolve));
  const { renderArtifactsGallery } = createArtifactChangesDomain();
  const first = renderArtifactsGallery(), second = renderArtifactsGallery();
  pending[0]({ ok: true, session: { id: 'gallery', turnSeq: 1 } });
  await first;
  pending[1]({ ok: true, session: { id: 'gallery', turnSeq: 2 } });
  await second;
  assert.equal(state.currentSession.turnSeq, 2);
});

test('Reverting a deletion followed by a replacement brings back the earlier result', async () => {
  const { sessionAfterRollback } = await page.load('artifact-changes.js');
  const original = { messages: [1, 4].map(turnSeq => ({ role: 'assistant', turnSummary: {
    turnSeq, filesChanged: [{ ...entry, turnSeq, op: turnSeq === 1 ? 'create' : 'modify' }], artifacts: [{ path: entry.path }],
  } })) };
  const session = sessionAfterRollback(original, 4, { reverted: [
    { ...entry, op: 'create' }, { ...entry, entrySeq: 1, op: 'delete' },
  ] });
  const artifact = session.messages[1].turnSummary.artifacts[0];
  assert.ok(!artifact.reverted);
  for (const reverted of [false, true]) {
    // A saved replacement can have the removed flag on its artifact even though the original was restored.
    artifact.reverted = reverted;
    const groups = collectSessionArtifacts(session);
    assert.deepEqual(groups.map(group => group.turnSeq), [1]);
    assert.deepEqual(sideFiles(session, groups).map(row => row.turn), [1]);
  }
});

for (const input of ['absolute', 'relative', 'relative last']) test('Restoring a replacement keeps the earlier Undo with ' + input + ' input', async () => {
  const { sessionAfterRollback } = await page.load('artifact-changes.js');
  const first = { ...entry, turnSeq: 1, entrySeq: 0, op: 'create' };
  const alias = { path: './A.txt', op: 'create', revertible: false };
  const receipt = { ...entry, entrySeq: 1, lastOp: 'create', revertible: true };
  const filesChanged = input === 'absolute' ? [receipt] : input === 'relative' ? [alias, receipt] : [receipt, alias];
  const talk = { id: 'replacement', messages: [
    { turnSummary: { turnSeq: 1, filesChanged: [first], artifacts: [{ path: first.path }] } },
    { turnSummary: { turnSeq: 4, cwd: 'C:/Reports', filesChanged, artifacts: [{ path: first.path }] } },
  ] };
  const removed = sessionAfterRollback(talk, 4, { reverted: [{ ...receipt, op: 'create', partial: true, remainingEntrySeq: 0 }] });
  const restored = sessionAfterRollback(removed, 4, { reverted: [{ ...entry, op: 'delete', entrySeq: 0 }] });
  for (const session of [restored, structuredClone(restored)]) {
    if (session !== restored) session.messages[1].turnSummary.artifacts[0].reverted = true;
    const book = await showResults(session, [first]);
    try {
      assert.equal(book.find('.look-file')?.title, first.path);
      assert.ok(book.action('changes.revert'));
      assert.deepEqual(collectSessionArtifacts(session).map(group => group.turnSeq), [1]);
    } finally { book.close(); }
  }
});

test('Restoring an earlier edit after removing a replacement brings back Open and the edited result', async context => {
  const { state } = await page.load('state.js');
  const { createSessionExperienceDomain } = await page.load('session-experience.js');
  const saved = state.currentSession, box = page.add('div', 'messages');
  context.after(() => { state.currentSession = saved; box.remove(); });
  const summary = { turnSeq: 4, filesChanged: [{ ...entry, lastOp: 'create', revertible: true }] };
  state.currentSession = { id: 'edits', messages: [{ turnSummary: summary }] };
  const domain = createSessionExperienceDomain();
  const card = domain.turnSummaryCard(summary, 'edits');
  box.append(card);
  const restore = (entrySeq, op) => domain.onRollback('edits', 4, { reverted: [
    { ...entry, entrySeq, op, partial: true, remainingEntrySeq: 1 },
  ] });
  restore(2, 'create');
  assert.equal(card.querySelector('.ts-file-action'), null);
  restore(0, 'modify');
  const remaining = { ...entry, entrySeq: 1, op: 'delete' };
  const [row] = sideFiles(state.currentSession, [], [remaining]);
  assert.deepEqual([row.op, row.missing], ['modify', false]);
  assert.ok(card.querySelector('.ts-file-action'));
  assert.ok(domain.turnSummaryCard(state.currentSession.messages[0].turnSummary, 'edits').querySelector('.ts-file-action'));
});

for (const source of ['Results', 'Compare after remount', 'Undo with Results closed']) {
  test(source + ' updates the mounted turn and the count from the thread', async context => {
    const { state } = await page.load('state.js');
    const { createArtifactChangesDomain } = await page.load('artifact-changes.js');
    const { createSessionExperienceDomain } = await page.load('session-experience.js');
    const undo = source.startsWith('Undo'), file = { ...entry, op: undo ? 'create' : 'modify', revertible: true };
    const summary = { turnSeq: 4, filesChanged: [file], artifacts: [{ path: file.path }] };
    const talk = { id: 'review', messages: [{ role: 'assistant', turnSummary: summary }] };
    const saved = state.currentSession, api = page.api, box = page.add('div', 'messages'), tray = page.add('div', 'toastTray');
    context.after(() => { state.currentSession = saved; page.api = api; box.remove(); tray.remove(); });
    state.currentSession = talk;
    page.api = url => url.includes('/diff?')
      ? { ok: true, path: file.path, reviewToken: 'fixture', isText: true, before: 'old', after: 'new' }
      : { ok: true, reverted: [file] };
    const { openChangeDiff } = createArtifactChangesDomain({ onRollback: (...args) => domain.onRollback(...args) });
    let count = 1;
    const tally = () => sideFiles(state.currentSession, collectSessionArtifacts(state.currentSession)).length;
    const domain = createSessionExperienceDomain({ openChangeDiff, refreshToolPane: () => { count = tally(); } });
    const mount = () => domain.turnSummaryCard(summary, talk.id);
    let card = mount();
    box.append(card);
    if (undo) await domain.rollbackTurn(4, 2, card.querySelector('button.ts-undo'), file.path, talk.id);
    else {
      let host;
      if (source === 'Results') {
        const book = await showResults(talk, [file], { openChangeDiff });
        context.after(book.close);
        host = book.find('#lookPreview');
      } else {
        const popup = page.add('div'), original = window.open, location = window.location;
        context.after(() => { window.open = original; window.location = location; popup.remove(); });
        window.location = { href: 'http://localhost/' };
        window.open = () => ({ document: { documentElement: popup, head: document.createElement('head'), body: popup,
          createElement: tag => document.createElement(tag) }, focus() {} });
        card.querySelector('.ts-diff').click();
        await tick();
        host = popup;
        const previous = card;
        card = mount();
        previous.replaceWith(card);
      }
      await tick();
      host.querySelector('[data-checkpoint-restore="review"]').click();
      await host.querySelector('[data-checkpoint-restore="confirm"]').onclick();
    }
    assert.ok(card.querySelector('.turn-summary-file.reverted'), 'the visible file is marked');
    assert.equal(card.querySelector('button.ts-undo, .ts-diff, button.ts-undo-all'), null);
    assert.equal(count, 0, 'the count is correct at refresh');
    assert.equal(tally(), 0, 'a redraw cannot bring the file back');
  });
}

for (const inFlight of [false, true]) test('Enlarged comparison unlocks after a refresh ' + (inFlight ? 'already in flight' : 'on focus'), async () => {
  const talk = { id: 'large', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [entry] } }] };
  let valid, release, delay = false;
  const book = await showResults(talk, [entry], {
    api: async url => {
      if (delay) await new Promise(resolve => { release = resolve; });
      return url.startsWith('/api/sessions/') ? { session: talk } : { entries: [entry] };
    },
    async openChangeDiff(file, id, node, canRestore) { valid = canRestore; return true; },
  });
  try {
    delay = inFlight;
    const reading = inFlight && book.refresh();
    book.action('look.side.large').click();
    if (inFlight) { assert.equal(valid(), false); release(); await reading; }
    else await book.refresh();
    assert.equal(valid(), true);
    assert.equal(document.querySelector('.look-enlarged #lookPreview').classList.contains('is-running'), false);
  } finally { book.close(); }
});

for (const stale of ['summary', 'journal']) test('An enlarged review retires a checkpoint gone from the ' + stale, async context => {
  const { createArtifactChangesDomain } = await page.load('artifact-changes.js');
  const { t } = await page.load('i18n.js');
  const talk = { id: 'review', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [entry] } }] };
  const api = page.api;
  context.after(() => { page.api = api; });
  page.api = () => ({ ok: true, path: entry.path, reviewToken: 'fixture', isText: true, before: 'old', after: 'new' });
  let entries = [entry];
  const book = await showResults(talk, entries, {
    api: async url => url.startsWith('/api/sessions/') ? { session: talk } : { entries },
    openChangeDiff: createArtifactChangesDomain().openChangeDiff,
  });
  try {
    await tick();
    book.action('look.side.large').click();
    const preview = document.querySelector('.look-enlarged #lookPreview');
    preview.querySelector('[data-checkpoint-restore="review"]').click();
    assert.ok(preview.querySelector('[data-checkpoint-restore="confirm"]'));
    if (stale === 'summary') talk.messages[0].turnSummary.filesChanged = [{ ...entry, reverted: true }];
    else entries = [];
    await book.refresh(true);
    assert.equal(document.querySelector('.look-enlarged #lookPreview'), preview);
    assert.ok(preview.querySelector('.cdiff-review-text'));
    assert.ok(!preview.querySelector('[data-checkpoint-restore]'));
    assert.ok(preview.textContent.includes(t('changes.reviewRestore.reload')));
  } finally { book.close(); }
});

test('Closing an enlarged comparison during a checkpoint read keeps the other results', async () => {
  const talk = { id: 'closing', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [entry] } }] };
  let hold = false, release;
  const book = await showResults(talk, [entry], {
    artifactGroupsOf: async () => [{ turnSeq: 4, items: [{ path: 'C:/Reports/other.txt' }] }],
    async openChangeDiff(file, id, node) { page.add('div', '', 'cdiff-head', node); return true; },
    api: async url => {
      if (url.startsWith('/api/sessions/')) return { session: talk };
      if (hold && url.startsWith('/api/checkpoints')) await new Promise(resolve => { release = resolve; });   // the works beside it ask, too
      return { entries: [entry] };
    },
  });
  try {
    book.action('look.side.large').click();
    hold = true;
    const reading = book.refresh(true);
    await tick();
    hold = false;
    document.querySelector('.look-enlarged').__cancel();
    release();
    await reading;
    await tick();
    assert.ok(book.find('.look-file[title$="other.txt"]'));
  } finally { book.close(); }
});

test('An enlarged comparison follows a turn starting and ending in another window', async () => {
  const talk = { id: 'other', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [entry] } }] };
  let live = false, valid;
  const book = await showResults(talk, [entry], {
    api: async url => url.startsWith('/api/sessions/') ? { session: talk, resumable: { live } } : { entries: [entry] },
    async openChangeDiff(file, id, node, canRestore) { valid = canRestore; page.add('div', '', 'cdiff-head', node); return true; },
  });
  try {
    book.action('look.side.large').click();
    const preview = document.querySelector('.look-enlarged #lookPreview');
    assert.equal(valid(), true);
    live = true;
    await book.refresh(true);
    assert.equal(valid(), false);
    live = false;
    await book.refresh(true);
    assert.equal(valid(), true);
    assert.equal(document.querySelector('.look-enlarged #lookPreview'), preview);
  } finally { book.close(); }
});

test('Undo describes the start of the turn for edit then delete, and the previous contents for delete alone', async () => {
  const gone = { ...entry, op: 'delete', currentBytes: null };
  const talk = { id: 'delete', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [gone] } }] };
  const entries = [{ ...entry, entrySeq: 1, currentBytes: null }, gone];
  const book = await showResults(talk, entries);
  async function question() {
    book.action('changes.revert').click();
    const body = document.querySelector('.confirm-body').textContent;
    document.querySelector('[data-confirm="cancel"]').click();
    await tick();
    return body;
  }
  try {
    assert.match(await question(), /start of turn 4/);
    entries.shift();
    await book.refresh();
    assert.match(await question(), /before the deletion/);
  } finally { book.close(); }
});

test('A reverted absolute deletion cancels its relative alias and leaves the earlier output available', () => {
  const gone = { ...entry, op: 'delete', reverted: true };
  const alias = { path: './A.txt', op: 'delete', revertible: false };
  for (const changes of [[alias, gone], [gone, alias]]) {
    assert.deepEqual(results(changes, []), []);
    const session = { messages: [
      { turnSummary: { turnSeq: 1, filesChanged: [{ path: entry.path, op: 'create' }] } },
      { turnSummary: { turnSeq: 4, cwd: 'C:/Reports', filesChanged: changes } },
    ] };
    assert.deepEqual(sideFiles(session, [], []).map(row => [row.turn, row.op, row.missing]), [[1, 'create', false]]);
  }
});

test('The artifact of a reverted edit and deletion cannot displace an earlier output-only PDF', () => {
  const path = 'C:/Reports/a.pdf';
  const session = { messages: [
    { turnSummary: { turnSeq: 1, cwd: 'C:/Reports', artifacts: [{ path: 'a.pdf' }] } },
    { turnSummary: { turnSeq: 4, filesChanged: [{ path, op: 'delete', reverted: true }], artifacts: [{ path }] } },
  ] };
  const rows = sideFiles(session, collectSessionArtifacts(session));
  assert.deepEqual(rows.map(row => [row.turn, row.path, row.missing]), [[1, path, false]]);
});

test('A file brought back stays among the results although the answer that deleted it names it', async () => {
  const { mentionedDeliverables, resolveArtifactGroups, pathKey } = await page.load('artifact-changes.js'), path = 'C:/Reports/a.pdf';
  const shown = reverted => {
    const session = { cwd: 'C:/Reports', messages: [
      { role: 'assistant', content: 'Made it.', turnSummary: { turnSeq: 1, cwd: 'C:/Reports', artifacts: [{ path: 'a.pdf' }] } },
      { role: 'assistant', content: 'Deleted C:/Reports/a.pdf', turnSummary: { turnSeq: 4, cwd: 'C:/Reports', filesChanged: [{ path, op: 'delete', reverted }] } },
    ] };
    const there = new Map([[pathKey('C:/Reports'), new Set([pathKey(path)])]]);
    return sideFiles(session, resolveArtifactGroups(collectSessionArtifacts(session), mentionedDeliverables(session), there, session.cwd)).map(row => [row.turn, row.path]);
  };
  assert.deepEqual(shown(true), [[1, path]]);
});

test('Restoring only a deletion leaves the matching edit available to open, reveal and compare', async () => {
  const talk = { id: 'partial', messages: [{ turnSummary: { turnSeq: 4, cwd: 'C:/Reports', filesChanged: [
    { path: 'a.txt', op: 'delete', revertible: false }, { ...entry, op: 'delete', revertible: true },
  ] } }] };
  const compared = [];
  const book = await showResults(talk, [entry], { async openChangeDiff(file) { compared.push(file); return true; } });
  try {
    assert.doesNotMatch(book.find('.look-file').textContent, /Deleted/);
    assert.ok(book.action('file.open') && book.action('look.side.reveal'));
    assert.deepEqual(compared, [entry]);
    assert.ok(book.action('changes.revert'));
  } finally { book.close(); }
});

test('After undoing a replacement the matching deletion can still be restored', async () => {
  const gone = { ...entry, op: 'delete', currentBytes: null };
  const talk = { id: 'partial', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [entry] } }] };
  const book = await showResults(talk, [gone]);
  try {
    assert.match(book.find('.look-file').textContent, /Deleted/);
    assert.ok(!book.action('file.open') && !book.action('look.side.reveal'));
    assert.ok(book.action('changes.revert'));
  } finally { book.close(); }
});

test('A command baseline comes before both edits even with the highest checkpoint number', async () => {
  const baseline = { ...entry, beforeNative: true, tool: 'turn_baseline' };
  const last = { ...entry, entrySeq: 1 };
  const talk = { id: 'command', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [last] } }] };
  const compared = [], reverted = [];
  const book = await showResults(talk, [baseline, { ...entry, entrySeq: 0 }, last], {
    async openChangeDiff(file, id, node, valid, options) { compared.push([file.entrySeq, options.review]); return true; },
    async rollbackTurn(turn, index) { reverted.push([turn, index]); },
  });
  try {
    assert.deepEqual(compared, [[2, false]]);
    book.action('changes.revert').click();
    document.querySelector('[data-confirm="ok"]').click(); await tick();
    assert.deepEqual(reverted, [[4, 1]]);
    talk.messages[0].turnSummary.filesChanged = [baseline];
    await book.refresh();
    assert.ok(!book.action('changes.revert'), 'a stale reference to the baseline cannot authorize undo');
  } finally { book.close(); }
});

test('Files mentioned in a reply are separate from creations and edits', async () => {
  const { mentionedDeliverables, resolveArtifactGroups, pathKey } = await page.load('artifact-changes.js');
  const talk = { id: 'mentions', cwd: 'C:/Reports', messages: [{ role: 'assistant', content: 'Read source.pdf and edited a.txt.',
    turnSummary: { turnSeq: 4, filesChanged: [entry, { path: 'C:/Reports/new.txt', op: 'create' }] } }] };
  const listings = new Map([[pathKey(talk.cwd), new Set([pathKey(talk.cwd + '/source.pdf')])]]);
  const book = await showResults(talk, [entry], {
    artifactGroupsOf: async () => resolveArtifactGroups([], mentionedDeliverables(talk), listings, talk.cwd),
  });
  try {
    assert.deepEqual([...book.find('.look-index').children].map(node => node.textContent),
      ['Created', 'new.txt', 'Changed', 'a.txt', 'Other files', 'source.pdf']);
  } finally { book.close(); }
});

test('Output-only names are resolved in their recorded folders before deduplication', () => {
  const session = { messages: ['C:/Old', 'C:/Work', 'c:/WORK'].map((cwd, turnSeq) => ({
    turnSummary: { turnSeq, cwd, artifacts: [{ path: 'x.pdf' }] },
  })) };
  const rows = sideFiles(session, collectSessionArtifacts(session));
  assert.deepEqual(rows.map(row => [row.turn, row.key]), [[2, 'c:/work/x.pdf'], [0, 'c:/old/x.pdf']]);
});

for (const tag of ['audio', 'video']) test('Quiet refresh keeps the selected ' + tag + ' and its position', async () => {
  const { createFileBrowserDomain } = await page.load('file-browser.js');
  const { renderFilePreviewInto, renewFilePreview } = createFileBrowserDomain();
  const file = { ...entry, path: tag === 'audio' ? 'C:/Reports/song.mp3' : 'C:/Reports/clip.mp4', op: 'create' };
  const talk = { id: tag, messages: [{ turnSummary: { turnSeq: 4, filesChanged: [file] } }] };
  const { api } = page, create = document.createElement, registry = globalThis.customElements;
  globalThis.customElements = { get: () => HTMLElement };
  document.createElement = function (name) {
    const node = create.call(this, name);
    if (name === tag) node.currentTime = 0;
    return node;
  };
  let newer = false, book, refused = 0;
  page.api = url => {
    if (url.includes('version=1')) return { version: newer ? 'two' : 'one' };
    if (newer) { refused++; return new Response(null, { status: 413 }); }
    return new Response('clip', { headers: { 'content-type': tag + '/mpeg', 'x-file-version': 'one' } });
  };
  try {
    book = await showResults(talk, [file], { renderFilePreviewInto, renewFilePreview, isTextishPath: () => false });
    await tick();
    const player = book.find(tag);
    assert.ok(player);
    player.currentTime = 37;
    player.focus();
    newer = tag === 'video';
    talk.messages.push({ turnSummary: { turnSeq: 5, filesChanged: [
      { path: 'C:/Reports/other.txt', op: 'create' }, ...(newer ? [{ path: file.path, op: 'modify' }] : []),
    ] } });
    await book.refresh(); await tick();
    assert.ok(book.find(tag) === player && player.isConnected);
    assert.equal(document.activeElement, player);
    assert.ok(book.find('.look-file[title$="other.txt"]'));
    if (newer) {
      assert.ok(!book.action('changes.revert'));
      book.find('.reference-newer button').click(); await tick();
      assert.equal(refused, 1);
      assert.ok(book.find(tag) === player);
    }
    assert.equal(player.currentTime, 37);
  } finally {
    book?.find('ruyi-reference')?.dispose?.();
    book?.close();
    page.api = api;
    document.createElement = create;
    if (registry === undefined) delete globalThis.customElements;
    else globalThis.customElements = registry;
  }
});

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
  for (const entrySeq of [1, 3]) assert.equal(results([{ ...file, entrySeq }], [entry])[0].entry, null);
  const missing = results([{ ...file, op: 'delete' }], [{ ...entry, op: 'delete', currentBytes: null }])[0];
  assert.equal(missing.missing, true);
  assert.equal(missing.entry.op, 'delete');
});

test('A later mention does not turn an edit into a creation. Undoing that edit leaves the earlier output.', () => {
  const session = { messages: [
    { turnSummary: { turnSeq: 1, filesChanged: [{ path: entry.path, op: 'create' }] } },
    { turnSummary: { turnSeq: 4, filesChanged: [{ ...entry, entrySeq: '2' }] } },
  ] };
  const [edited] = sideFiles(session, [{ turnSeq: 5, items: [{ path: entry.path }] }], [entry]);
  assert.equal(edited.op, 'modify');
  assert.equal(edited.entry, entry);
  session.messages[1].turnSummary.filesChanged[0].reverted = true;
  const [earlier] = sideFiles(session, [], []);
  assert.equal(earlier.turn, 1);
  assert.equal(earlier.op, 'create');
});

test('Use the recorded folder and native receipts. An unresolved old name cannot open a file in a new folder.', () => {
  const file = { path: 'a.txt', op: 'modify' };
  const turnSummary = { turnSeq: 4, filesChanged: [file] };
  const message = { turnSummary };
  const session = { cwd: 'D:/new', messages: [message] };
  const [unknown] = sideFiles(session, [], []);
  assert.equal(unknown.path, 'a.txt');
  assert.ok(unknown.unlocated);
  turnSummary.filesChanged.push(entry);
  message.toolCalls = [{ name: 'file_edit', input: { path: file.path }, result: JSON.stringify({ ok: true, path: entry.path }) }];
  assert.deepEqual(sideFiles(session, [], [entry]).map(row => row.key), ['c:/reports/a.txt']);
  turnSummary.cwd = 'C:/Reports';
  file.path = './extra/../a.txt';
  assert.deepEqual(sideFiles(session, [], [entry]).map(row => row.key), ['c:/reports/a.txt']);
  assert.equal(results([{ path: '/one/A.txt' }, { path: '/one/a.txt' }], []).length, 2);
});

test('One hundred names keep their endings at a narrow width and return to full length when widened', async () => {
  const { cut } = await page.load('look-moves.js');
  const names = Array.from({ length: 100 }, (_, i) => ({
    dataset: { name: 'Quarterly ' + '销售📊'.repeat(70) + '-' + i + '.xlsx' }, clientWidth: 20,
    get scrollWidth() { return [...this.textContent].length; },
  }));
  const host = { querySelectorAll: () => names };
  cut(host);
  names.forEach((one, i) => {
    assert.equal(one.scrollWidth, one.clientWidth);
    assert.ok(one.textContent.includes('…') && one.textContent.endsWith('-' + i + '.xlsx'));
    assert.ok(one.textContent.isWellFormed());
    one.clientWidth = 500;
  });
  cut(host);
  for (const one of names) assert.equal(one.textContent, one.dataset.name);
});

test('Undone and temporary outputs stay out of results. A later write can return the path.', () => {
  assert.deepEqual(results([], [entry]), []);
  const previous = { turnSeq: 3, filesChanged: [{ path: entry.path, op: 'create' }] };
  const temporary = { turnSeq: 4, filesChanged: [] };
  const session = { messages: [previous, temporary].map(turnSummary => ({ turnSummary })) };
  const [kept] = sideFiles(session, [], [entry]);
  assert.equal(kept.turn, 3);
  assert.equal(kept.entry, null);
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
  assert.equal(sideSteps({ toolCalls: [{ id: 'x', isError: true }], segments: [
    { type: 'tool', toolCallId: 'x', status: 'cancelled' },
  ] })[0].status, 'cancelled');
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

test('Switching layouts keeps each desktop choice. A narrow drawer never changes it.', async () => {
  const { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  const nav = createNavigationControlsDomain(), shell = page.add('div', '', 'app-shell');
  const root = document.documentElement, closed = () => shell.classList.contains('tools-collapsed');
  const media = window.matchMedia;
  try {
    localStorage.setItem('wcw.toolsCollapsed', '0');
    localStorage.setItem('wcw.rightWidth', 'full');
    root.dataset.look = 'next';
    document.dispatchEvent(new CustomEvent('ruyi:look'));
    assert.ok(closed() && !shell.classList.contains('tools-fullscreen'));
    nav.toggleToolPane(); assert.ok(!closed());
    nav.closeToolDrawer(); assert.ok(closed());
    assert.equal(localStorage.getItem('wcw.toolsCollapsed'), '0');
    nav.toggleToolPane();
    window.matchMedia = () => ({ matches: true });
    nav.toggleToolPane(); assert.ok(shell.classList.contains('tools-open'));
    nav.closeToolDrawer(); assert.ok(!shell.classList.contains('tools-open'));
    window.matchMedia = media;
    nav.restoreToolsCollapsed(); assert.ok(!closed());
    delete root.dataset.look;
    document.dispatchEvent(new CustomEvent('ruyi:look'));
    assert.ok(!closed() && shell.classList.contains('tools-fullscreen'));
  } finally {
    window.matchMedia = media;
    delete root.dataset.look;
    for (const name of ['wcw.toolsCollapsed', 'wcw.rightWidth', 'wcw.next.toolsCollapsed']) localStorage.removeItem(name);
    shell.remove();
  }
});

test('One result reverts the file for that turn. A running turn or a pending refresh invalidates confirmation.', async () => {
  const { createMoves } = await page.load('look-moves.js');
  const { resultBook } = await page.load('look-results.js');
  const { createSessionExperienceDomain } = await page.load('session-experience.js');
  const { rollbackTurn } = createSessionExperienceDomain();
  const { make } = createMoves(), sent = [], compared = [];
  const talk = { id: 'one', messages: [{ turnSummary: { turnSeq: 4, filesChanged: [
    { ...entry, op: 'create', lastOp: 'modify', revertible: true },
  ] } }] };
  const journal = [{ ...entry, entrySeq: 1, op: 'create' }, { ...entry }];
  let finish, remote = false;
  const actions = { activeTurns: new Map(), artifactGroupsOf: async () => [], isTextishPath: () => true,
    api: async url => url.startsWith('/api/sessions/') ? new Promise(resolve => {
      finish = () => resolve({ session: talk, resumable: { live: remote } });
    }) : { entries: journal },
    async renderFilePreviewInto() {}, async renewFilePreview() {}, rollbackTurn, sorry: assert.fail,
    async openChangeDiff(file, id, node, valid, options) { compared.push([file.entrySeq, options.review]); return true; },
  };
  const button = (key, run) => Object.assign(make('button', '', {}, key), { onclick: run });
  const book = resultBook({ make, button, acts: () => actions, session: () => talk, count() {} });
  const tray = page.add('div', 'toastTray'), api = page.api;
  page.api = (url, { body }) => {
    if (url === '/api/checkpoints/rollback') sent.push(body);
    return { ok: true, reverted: [{ path: entry.path }] };
  };
  document.body.append(book.host);
  const undo = () => book.host.querySelector('[data-action="changes.revert"]');
  const confirm = async () => { document.querySelector('[data-confirm="ok"]').click(); await tick(); };
  try {
    await book.load();
    undo().click();
    assert.match(document.querySelector('.confirm-body').textContent, /delete.*a\.txt/i);
    book.running(true); await confirm();
    assert.equal(sent.length, 0);
    book.running(false);
    undo().click();
    book.running(true); book.running(false);
    await confirm();
    assert.equal(sent.length, 0, 'a turn ran while the question was open');
    undo().click();
    const reading = book.load(true, true);
    await confirm();
    assert.equal(sent.length, 0);
    remote = true; finish(); await reading;
    assert.ok(undo().hidden);
    remote = false;
    const idle = book.load(true, true); finish(); await idle;
    undo().click(); await confirm();
    assert.deepEqual(sent, [{ sessionId: talk.id, turnSeq: 4, entrySeq: 2, wholePath: true }]);
    for (const flag of ['undoPending', 'kept']) {
      journal[1] = { ...entry, [flag]: true };
      await book.load();
      assert.ok(!undo(), 'the current copy needs review');
    }
    journal[1] = entry;
    journal[0].skipped = true;
    await book.load();
    assert.ok(!undo(), 'a missing earlier copy blocks file-level undo');
    journal[0].skipped = false;
    talk.messages[0].turnSummary.filesChanged[0].op = 'modify';
    await book.load();
    assert.ok(!undo(), 'a stale modification label cannot authorize deleting a file');
    journal[0].op = 'modify';
    await book.load();
    assert.equal(undo().disabled, false);
    assert.deepEqual(compared.at(-1), [1, false], 'the comparison starts before both edits and cannot restore just one');
    actions.openChangeDiff = () => new Promise(resolve => { finish = resolve; });
    await book.load();
    assert.ok(undo().disabled, 'verify the comparison before allowing an undo');
    finish(false); await tick();
    assert.ok(undo().disabled, 'the comparison no longer belongs to this file');
    actions.openChangeDiff = async () => {};
    journal[1] = { ...entry, currentBytes: null };
    await book.load();
    assert.ok(!undo(), 'a missing edited file needs review');
  } finally { book.destroy(); book.host.remove(); tray.remove(); page.api = api; }
});

test('The live pane ignores a late history response, keeps one preview, and returns focus through both layers', async () => {
  const { createMoves } = await page.load('look-moves.js'), { furnishSide } = await page.load('look-side.js');
  const moves = createMoves(), pane = page.add('aside', 'toolPane');
  const process = page.add('button', 'lookProcessBtn'), results = page.add('button', 'lookResultBtn');
  let half = 'process', talk = { id: 'old', messages: [] }, finish, snapshot, canConfirm;
  const pending = new Promise(resolve => { finish = resolve; });
  const actions = {
    results: collectSessionArtifacts, activeTurns: new Map(), state: {}, humanizeToolName: name => name,
    switchTab(tab, overview) {
      half = ['changes', 'artifacts'].includes(tab) ? 'result' : 'process';
      pane.dispatchEvent(new CustomEvent('ruyi:side-tab', { detail: { tab, overview } }));
    },
    api: async url => url.endsWith('=old') ? pending : url.startsWith('/api/sessions/') ? { session: talk } : { entries: [entry] },
    sideSnapshot: () => snapshot,
    artifactGroupsOf: async () => [], isTextishPath: () => true,
    async renderFilePreviewInto(node) { node.append('new report'); },
    async openChangeDiff(file, id, node, valid) { canConfirm = valid; node.append(id + ' diff'); return true; },
    sorry: assert.fail,
  };
  const paint = () => side.paint(true, half);
  const side = furnishSide(moves, { pane, session: () => talk, open: () => true, half: () => half, acts: () => actions, paint });
  try {
    side.show('result');
    talk = { id: 'new', messages: [{ role: 'assistant', toolCalls: [{ name: 'read' }], turnSummary: {
      turnSeq: 4, cwd: 'C:/Reports', filesChanged: [{ path: 'report.txt', op: 'create' }, entry],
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
    assert.equal(canConfirm(), true);
    side.running(true);
    assert.equal(undo.hidden, true);
    assert.equal(canConfirm(), false);
    side.running(false);
    assert.equal(undo.hidden, false);
    snapshot = { segments: [{ type: 'tool', name: 'writing', status: 'running' }] };
    side.running(false);
    assert.ok(undo.hidden && pane.querySelector('#lookPreview.is-running'));
    assert.equal(canConfirm(), false);
    snapshot = null; side.running(false);
    const zoom = pane.querySelector('[data-action="look.side.large"]');
    zoom.focus(); zoom.click(); await tick();
    assert.equal(document.querySelectorAll('#lookPreview').length, 1);
    document.querySelector('.look-enlarged').__cancel();
    assert.equal(document.activeElement, zoom);
    side.returnFocus();
    assert.equal(document.activeElement, results);
    side.show('process');
    assert.equal(pane.querySelector('.look-steps li').textContent, 'read');
    assert.equal(canConfirm(), false);
    talk.messages.push({ role: 'user', turnSeq: 5 });
    paint();
    assert.equal(pane.querySelectorAll('.look-steps').length, 0, 'a turn stopped before the answer cannot borrow steps');
    talk.messages.pop();
    paint();
    actions.activeTurns.set(talk.id, { startedAt: Date.now() - 130000, live: {
      steps: { all: Array.from({ length: 100 }, (_, i) => ({ status: i === 99 ? 'running' : 'done',
        tc: { name: 'writing', input: { path: 'folder/output-' + i + '.txt' } } })) },
      helpers: new Map([['a', { facts: { status: 'done' } }], ['b', { facts: { status: 'running' } }]]),
    } });
    const refresh = () => document.dispatchEvent(new CustomEvent('ruyi:side-refresh'));
    refresh();
    assert.equal(pane.querySelectorAll('.look-steps li').length, 100);
    assert.match(pane.querySelector('.look-steps .is-running').textContent, /output-99\.txt/);
    assert.match(pane.querySelector('.look-sum').textContent, /step 100.*2 min/);
    assert.match(pane.querySelector('[data-page="agent-runs"]').textContent, /Helpers.*1 done.*1 Running/);
    actions.activeTurns.clear();
    snapshot = { segments: [{ type: 'tool', toolCallId: 'w', name: 'other window', status: 'running' }], truncated: true };
    refresh();
    assert.equal(pane.querySelectorAll('.look-steps li').length, 1);
    assert.match(pane.querySelector('.look-steps').textContent, /other window/);
    assert.doesNotMatch(pane.querySelector('.look-sum').textContent, /step 1/);
    assert.ok(pane.querySelector('.look-course .muted'));
    snapshot = null; refresh();
    assert.equal(pane.querySelector('.look-steps li').textContent, 'read');
    pane.querySelector('[data-page="agent-runs"]').click();
    assert.equal(pane.dataset.sideView, 'tool');
    pane.querySelector('.look-back').click();
    assert.equal(pane.dataset.sideView, 'process');
    assert.equal(document.activeElement.dataset.page, 'agent-runs');
    side.returnFocus();
    assert.equal(document.activeElement, process);
    side.show('result'); await tick();
    assert.equal(pane.querySelector('#lookPreview').textContent, 'new diff');
    talk = { id: 'new', messages: [{ role: 'assistant', turnSummary: { turnSeq: 4, filesChanged: [entry] } }] };
    paint(); await tick();
    assert.equal(pane.querySelectorAll('.look-file').length, 1);
    assert.equal(pane.querySelector('.look-index h3'), null);
    assert.equal(pane.querySelector('#lookPreview').textContent, 'new diff');
    const other = { id: 'new', messages: [{ role: 'assistant', turnSummary: { turnSeq: 5,
      filesChanged: [{ path: 'other.txt', op: 'create' }] } }] };
    actions.api = async url => url.startsWith('/api/sessions/') ? { session: structuredClone(other) } : { entries: [] };
    globalThis.dispatchEvent(new Event('focus')); await tick();
    assert.equal(pane.querySelector('.look-file[aria-current]').title, 'other.txt');
    assert.equal(pane.querySelector('[data-action="changes.revert"]'), null);
    side.show('process');
    other.messages[0].turnSummary.filesChanged[0].path = 'across-windows.txt';
    globalThis.dispatchEvent(new Event('focus'));
    side.show('result'); await tick();
    assert.equal(pane.querySelector('.look-file[aria-current]').title, 'across-windows.txt');
    side.show('process');
    other.messages[0].turnSummary.filesChanged[0].reverted = true;
    document.dispatchEvent(new CustomEvent('ruyi:side-refresh'));
    side.show('result'); await tick();
    assert.equal(pane.querySelector('.look-file'), null);
    talk.messages.push({ role: 'assistant', turnSummary: { turnSeq: 6, cwd: 'C:/Reports', filesChanged: [{ path: 'final.txt', op: 'create' }] } });
    paint(); await tick();
    assert.ok(pane.querySelector('.look-file[title="C:/Reports/final.txt"]'));
    let reads = 0;
    actions.api = async url => {
      if (!url.startsWith('/api/sessions/')) return { entries: [] };
      reads++;
      return { session: talk };
    };
    const { sessionAfterRollback } = await page.load('artifact-changes.js');
    talk = sessionAfterRollback(talk, 6, { reverted: [{ path: 'C:/Reports/final.txt', op: 'create' }] });
    refresh(); await tick();
    assert.equal(reads, 1, 'one refresh for a new copy of the thread');
    assert.equal(pane.querySelector('.look-file[title="C:/Reports/final.txt"]'), null);
    pane.querySelector('[data-action="look.side.large"]').click();
    talk = { id: 'empty', messages: [] }; actions.api = async () => ({ entries: [] });
    paint(); await tick();
    assert.equal(document.querySelector('.look-enlarged'), null);
    assert.equal(pane.querySelector('.look-file'), null);
    assert.match(pane.querySelector('.look-index').textContent, /No files/);
    actions.api = async () => { throw Error('offline'); };
    talk = { id: 'history', messages: [] }; paint(); await tick();
    assert.match(pane.querySelector('.look-index').textContent, /Could not load/);
    assert.doesNotMatch(pane.querySelector('.look-index').textContent, /No files/);
    side.show('process');
    assert.match(pane.querySelector('.look-sum').textContent, /No steps/);
    side.show('result');
    talk = null; paint(); await tick();
    assert.equal(pane.querySelector('#lookPreview'), null);
    assert.ok(pane.querySelector('[role="status"]').textContent);
  } finally { moves.back(); }
  assert.equal(pane.children.length, 0);
  assert.equal(pane.getAttribute('aria-labelledby'), null);
});

test('Three enlarged pictures share the original selection and press guard', async () => {
  const { createAskCard } = await page.load('ask-card.js');
  const options = ['A', 'B', 'C'].map(label => ({ label, id: label, image: label + '.png' }));
  const item = { id: 'pick', type: 'question', sessionId: 'one', payload: {
    questions: [{ id: 'images', question: 'Choose', answerMode: 'multiple', allowOther: false, options }],
  } };
  const card = createAskCard({ api: async () => ({ kind: 'image', dataUri: '' }), drafts: new Map() });
  const node = card.draw(null, item, 'talk');
  document.body.append(node);
  const trigger = node.querySelector('[data-focus="larger"]');
  trigger.focus(); trigger.click(); await tick();
  const layer = document.querySelector('.look-larger');
  assert.equal(layer.querySelectorAll('figure').length, 3);
  const take = layer.querySelector('[data-focus="take1"]');
  const choose = () => take.onclick({ currentTarget: take, detail: 0 });
  choose();
  assert.equal(card.begun(item.id), false);
  await page.wait(650);
  choose();
  assert.equal(node.querySelector('[data-focus="choice1"]').getAttribute('aria-pressed'), 'true');
  assert.equal(document.activeElement, trigger);
  assert.equal(layer.isConnected, false);
  node.remove();
});

test('the number of the results is asked for once, when a thread has come to rest, and holds the works as the list does', async () => {
  const { createMoves } = await page.load('look-moves.js'), { furnishSide } = await page.load('look-side.js');
  const moves = createMoves(), pane = page.add('aside', 'countPane'), asked = [];
  const wrote = (turnSeq, name, more = {}) => ({ role: 'assistant', toolCalls: [{ name: 'file_write' }], turnSummary: { turnSeq, filesChanged: [{ path: 'C:/R/' + name, op: 'create' }] }, ...more });
  const ask = { role: 'user', content: 'go on' }, plain = { role: 'assistant', content: 'yes' };
  const talks = { a: { id: 'a', updatedAt: '1', cwd: 'C:/R', messages: [ask, wrote(1, 'a.txt')] }, b: { id: 'b', updatedAt: '1', cwd: 'C:/R', messages: [ask, wrote(1, 'b.txt')] }, c: { id: 'c', updatedAt: '1', messages: [ask, plain] } };
  let talk = talks.a, now, entries = [{ path: 'C:/R/hidden.txt', op: 'create', turnSeq: 7, entrySeq: 0, currentBytes: 3 }], lost = false;
  const actions = { results: () => [], activeTurns: new Map(), state: {}, humanizeToolName: name => name, switchTab() {}, sideSnapshot: () => null, artifactGroupsOf: async () => [], isTextishPath: () => true, sorry: assert.fail,
    api: async url => { asked.push(url.split('?')[0]); if (lost) throw new Error('not there'); return url.startsWith('/api/hyperlink/project')
      ? { ok: true, series: ['a', 'b', 'c'].map((run, i) => ({ ref: 'rlink:' + run.repeat(32) + ':0', here: run !== 'c', at: i + 1 })) } : { entries }; } };
  const paint = () => { now = side.paint(false, 'process'); };
  const side = furnishSide(moves, { pane, session: () => talk, open: () => false, half: () => 'process', acts: () => actions, paint });
  const rest = (ms = 900) => new Promise(resolve => { setTimeout(resolve, ms); }), count = () => asked.splice(0).filter(url => url === '/api/checkpoints').length;
  try {
    paint(); assert.equal(now, 1, 'until then what the talk itself holds');
    for (const id of ['b', 'c', 'b', 'a']) { talk = talks[id]; paint(); await rest(50); }
    await rest();
    assert.deepEqual([count(), now], [1, 2], 'paging through threads asks only for the one that stays');
    talk = talks.b; paint(); await rest(); assert.deepEqual([count(), now], [1, 2]);
    talk = talks.a; paint(); assert.equal(now, 2); await rest(); assert.equal(count(), 0, 'known already');
    talk = talks.c; paint(); await rest(); assert.deepEqual([count(), now], [0, 0], 'a talk without a tool has no history to read');
    // A turn: the question, the answer, the end. While it runs nothing is asked, and the number does not fall back.
    talk = talks.a; paint(); actions.activeTurns.set('a', { startedAt: Date.now() }); talk.messages.push(ask); paint(); await rest();
    assert.deepEqual([count(), now], [0, 2]);
    entries = [...entries, { path: 'C:/R/c.txt', op: 'create', turnSeq: 2, entrySeq: 1, currentBytes: 3 }];
    talk.messages.push(wrote(2, 'c.txt')); talk.updatedAt = '2'; paint(); actions.activeTurns.clear(); await rest(100);
    talk.messages[3] = structuredClone(talk.messages[3]); document.dispatchEvent(new CustomEvent('ruyi:side-refresh', { detail: { quiet: true } })); assert.equal(now, 2);
    await rest(); assert.deepEqual([count(), now], [1, 3], 'one turn, one question');
    // Works of HyperLink and Motion stand in the list, too: they count. What cannot be read is no number to keep.
    talk.messages.push(ask, wrote(3, 'd.txt', { toolCalls: [{ name: 'mcp__ruyi__motion_build' }] })); paint(); await rest();
    assert.deepEqual([asked.splice(0).sort(), now], [['/api/checkpoints', '/api/hyperlink/project'], 6]);
    lost = true; talk.messages.push(ask, wrote(4, 'e.txt')); paint(); await rest(); assert.equal(count(), 1); lost = false; paint(); await rest(); assert.equal(now, 6); assert.equal(count(), 0, 'nor is it asked for again and again');
    document.dispatchEvent(new CustomEvent('ruyi:side-refresh', { detail: {} })); await rest(); assert.deepEqual([count(), now], [1, 7]);
    const { api } = actions; actions.api = async url => { if (url.startsWith('/api/hyperlink')) throw Object.assign(new Error(JSON.stringify({ ok: false, error: { code: 'rlink.disabled' } })), { status: 409 }); return api(url); };
    document.dispatchEvent(new CustomEvent('ruyi:side-refresh', { detail: {} })); await rest(); assert.equal(now, 5, 'HyperLink switched off: the files');
  } finally { moves.back(); pane.remove(); }
});

test('a file taken back in the open list or in another window leaves no trace in the talk: the number known before is not shown again', async () => {
  const { createMoves } = await page.load('look-moves.js'), { furnishSide } = await page.load('look-side.js');
  for (const id of ['lookProcessBtn', 'lookResultBtn']) if (!document.getElementById(id)) page.add('button', id);
  const moves = createMoves(), pane = page.add('aside', 'takenPane'), file = (name, turnSeq) => ({ path: 'C:/R/' + name, op: 'create', turnSeq, entrySeq: 0, currentBytes: 3 });
  const talkOf = id => ({ id, updatedAt: '1', cwd: 'C:/R', messages: [{ role: 'user', content: 'x' }, { role: 'assistant', toolCalls: [{ name: 'file_write' }], content: '' }] }), talks = { a: talkOf('a'), b: talkOf('b') };
  let talk = talks.a, now, shows = '', asked = 0, entries = [file('a.txt', 1), file('b.txt', 2), file('c.txt', 3)];
  const actions = { results: () => [], activeTurns: new Map(), state: {}, humanizeToolName: name => name, switchTab() {}, sideSnapshot: () => null, artifactGroupsOf: async () => [], isTextishPath: () => true, sorry: assert.fail,
    async renderFilePreviewInto() {}, async openChangeDiff() { return true; }, api: async url => { if (url.startsWith('/api/checkpoints')) asked += 1; return { entries }; } };
  const paint = () => { now = side.paint(Boolean(shows), shows || 'process'); };
  const side = furnishSide(moves, { pane, session: () => talk, open: () => Boolean(shows), half: () => shows || 'process', acts: () => actions, paint });
  const rest = (ms = 900) => new Promise(resolve => { setTimeout(resolve, ms); });
  const lookAway = async () => { talk = talks.b; paint(); await rest(50); talk = talks.a; paint(); await rest(); return now; };
  try {
    paint(); await rest(); assert.equal(now, 3);
    shows = 'result'; paint(); await rest(200);
    entries = entries.slice(0, 2); talk.messages[1] = structuredClone(talk.messages[1]); paint(); await rest(200); assert.equal(now, 2, 'taken back here');
    shows = ''; paint(); assert.equal(await lookAway(), 2);
    asked = 0; assert.equal(await lookAway(), 2); assert.equal(asked, 0, 'known already');
    entries = entries.slice(0, 1); globalThis.dispatchEvent(new Event('focus')); assert.equal(await lookAway(), 1, 'taken back in another window');
  } finally { moves.back(); pane.remove(); }
});

test('the files of one answer stand in the order in which its words name them; the newest answer comes first', async () => {
  const { byMention } = await page.load('look-results.js'), names = (words, files) => byMention(words, files.map(name => ({ path: 'C:/R/' + name }))).map(file => file.path.slice(5));
  assert.deepEqual(names('The report is in `report.md`, the numbers in `all.csv`.', ['merged.csv', 'all.csv', 'report.md']), ['report.md', 'all.csv', 'merged.csv']);
  assert.deepEqual(names('See new-all.csv.', ['all.csv', 'new-all.csv']), ['new-all.csv', 'all.csv'], 'a name inside a longer one is not meant');
  assert.deepEqual(names('', ['b.txt', 'a.txt']), ['b.txt', 'a.txt'], 'nothing named: as they were written');
  const session = { id: 's', cwd: 'C:/R', messages: [{ role: 'assistant', turnSeq: 1, content: 'Done: a.txt' }, { role: 'assistant', turnSeq: 2, content: 'The report is report.md.' }] };
  const wrote = (name, turnSeq, entrySeq) => ({ path: 'C:/R/' + name, op: 'create', turnSeq, entrySeq, currentBytes: 3 });
  const written = [wrote('a.txt', 1, 0), wrote('merged.csv', 2, 0), wrote('report.md', 2, 1)], order = ['report.md', 'merged.csv', 'a.txt'];
  assert.deepEqual(sideFiles(session, [], written).map(row => row.path.slice(5)), order);
  for (const msg of session.messages) { msg.turnSummary = { turnSeq: msg.turnSeq }; delete msg.turnSeq; }
  assert.deepEqual(sideFiles(session, [], written).map(row => row.path.slice(5)), order, 'also where only the summary says which turn it was');
});

test('the old look has no Process to hold a finished task list: its strip stays over the talk', async () => {
  const { createSessionExperienceDomain } = await page.load('session-experience.js');
  const bar = page.add('div', 'stepBar'), sum = page.add('div', 'stepBarSummary', '', bar); page.add('ul', 'stepBarList', '', bar);
  try {
    assert.notEqual(document.documentElement.getAttribute('data-look'), 'next');
    const { renderStepBar } = createSessionExperienceDomain({ activeTurns: new Map() });
    renderStepBar([{ id: '1', text: '完成数字', status: 'done' }, { id: '2', text: '核对数字', status: 'done' }]);
    assert.equal(bar.classList.contains('hidden'), false);
    assert.match(sum.textContent, /2\/2.*核对数字/);
    renderStepBar([]);
    assert.equal(bar.classList.contains('hidden'), true, 'no list, no strip');
  } finally { bar.remove(); }
});
