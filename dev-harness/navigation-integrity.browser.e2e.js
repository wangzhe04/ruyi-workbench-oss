'use strict';
require('./lib/self-isolate-home');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');

async function exerciseNavigation() {
  const $ = id => document.getElementById(id);
  const current = () => window.state.currentSession?.id;
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const wait = async predicate => {
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start > 8000) throw Error('timed out: ' + predicate);
      await frame();
    }
  };
  const names = () => window.state.attachments.map(item => item.name);
  const edit = text => {
    $('promptInput').value = text;
    $('promptInput').dispatchEvent(new Event('input', { bubbles: true }));
  };
  const upload = name => {
    const data = new DataTransfer();
    data.items.add(new File(['draft'], name, {type:'text/plain'}));
    $('fileInput').files = data.files;
    $('fileInput').dispatchEvent(new Event('change', { bubbles: true }));
  };
  const draft = () => [$('promptInput').value, localStorage.getItem('wcw.draft')];
  const original = window.fetch;
  let failCreate = true, releaseCreate, delayUpload = '', releaseUpload, completedCreates = 0;
  // The composer changes hands in a task of its own, after the current thread has changed: look only once that has run.
  let shown = 0;
  document.addEventListener('ruyi:thread-shown', () => { shown++; });
  const settled = async (before, predicate) => { await wait(() => predicate() && shown > before); };
  const requests = [], chats = [];
  window.fetch = async (...args) => {
    const url = new URL(args[0].url || args[0], location.href);
    requests.push(url.pathname + url.search);
    if (url.pathname === '/api/sessions' && args[1]?.method === 'POST') {
      await new Promise(resolve => { releaseCreate = resolve; });
      releaseCreate = null;
      if (failCreate) return Response.json({error:'fixture-create-failed'}, {status:503});
    }
    if (url.pathname === '/api/upload' && JSON.parse(args[1].body).name === delayUpload) {
      await new Promise(resolve => { releaseUpload = resolve; });
      releaseUpload = null;
    }
    if (url.pathname === '/api/chat/say') { chats.push(JSON.parse(args[1].body)); return Response.json({error:'fixture-no-model'}, {status:503}); }
    const response = await original(...args);
    if (url.pathname === '/api/sessions' && args[1]?.method === 'POST') completedCreates++;
    return response;
  };
  // Enter before the new thread exists: the words are for the new one. The old one keeps the draft it had.
  async function sendWhileCreating(initial) {
    edit('draft of the old thread');
    $('newSessionBtn').click();
    await wait(() => releaseCreate);
    edit('for the new thread');
    $('sendBtn').click(); $('sendBtn').click();
    await frame(); await frame();
    const early = chats.length, shownBefore = shown;
    releaseCreate();
    await settled(shownBefore, () => current() !== initial);
    await wait(() => chats.length > 0);
    const made = current();
    // The service refused it (503): the words come back to the thread they were written for.
    await wait(() => $('promptInput').value === 'for the new thread');
    // Pressed twice before the thread is there: the words in the box are for the new one, the old draft stays.
    edit('half a sentence here'); $('newSessionBtn').click(); await wait(() => releaseCreate); const firstRelease = releaseCreate; releaseCreate = null;
    edit('for the newest thread'); $('newSessionBtn').click(); await wait(() => releaseCreate); const twice = shown, secondRelease = releaseCreate; firstRelease(); await frame(); secondRelease();
    await settled(twice, () => current() !== made);
    const newest = current();
    const pressedTwice = [$('promptInput').value, JSON.parse(localStorage.getItem('wcw.drafts') || '{}')[made]];
    // A creation that fails sends nothing and leaves the words where they are.
    await wait(() => !$('sendBtn').disabled);
    const kept = JSON.parse(localStorage.getItem('wcw.drafts') || '{}')[initial];
    failCreate = true; edit('');
    $('newSessionBtn').click();
    await wait(() => releaseCreate);
    edit('not lost'); $('sendBtn').click();
    releaseCreate();
    await frame(); await frame(); await frame();
    return { early, pressedTwice, count: chats.length, toNew: chats[0].sessionId === made, message: chats[0].message, kept, afterFailure: [current() === newest, $('promptInput').value] };
  }
  try {
    const initial = current();
    edit('original'); upload('attached.txt');
    await wait(() => names().includes('attached.txt'));
    delayUpload = 'already-uploading.txt'; upload(delayUpload);
    await wait(() => releaseUpload);
    $('newSessionBtn').click();
    await wait(() => releaseCreate);
    releaseCreate();
    await wait(() => document.body.textContent.includes('fixture-create-failed'));
    const failure = { sameSession: initial === current(), draft: draft(), names: names(), uploading: window.state.uploading };
    failCreate = false;
    $('newSessionBtn').click();
    await wait(() => releaseCreate);
    releaseUpload();
    await wait(() => names().includes('already-uploading.txt') && window.state.uploading === 0);
    edit('continue typing'); delayUpload = 'new-upload.txt'; upload(delayUpload);
    await wait(() => releaseUpload);
    const beforeCreated = shown;
    releaseCreate();
    await settled(beforeCreated, () => current() !== initial);
    const selected = { draft: draft(), names: names(), uploading: window.state.uploading };
    releaseUpload();
    await wait(() => names().includes('new-upload.txt'));
    const selectedNames = names();

    $('newSessionBtn').click();
    await wait(() => releaseCreate);
    requests.length = 0;
    const row = document.querySelector('#railList [data-session-id="' + initial + '"] .steward-board-thread-title');
    if (!row) throw Error('prior thread is missing from rail');
    const beforeSwitch = shown;
    row.click();
    await settled(beforeSwitch, () => current() === initial && requests.some(url => url.includes('view=conversation')));
    const switchReads = requests.filter(url => url.startsWith('/api/status'));
    releaseCreate();
    // The superseded POST completes against the real server. Wait until its response reaches the browser.
    await wait(() => completedCreates === 2);
    await frame();
    const superseded = { sameSession: current() === initial, draft: draft(), names: names() };
    const sent = await sendWhileCreating(initial);
    return { failure, selected, selectedNames, superseded, switchReads, sent };
  } finally { window.fetch = original; }
}

async function exerciseDoctor() {
  const $ = id => document.getElementById(id);
  const urls = [];
  const original = window.fetch;
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const start = performance.now();
  window.fetch = async (...args) => {
    const url = new URL(args[0].url || args[0], location.href);
    urls.push(url);
    return original(...args);
  };
  try {
    window.state._settingsTab = 'doctor';
    $('openSettingsBtn').click();
    while (!urls.some(url => url.searchParams.get('view') === 'conversation')) {
      if (performance.now() - start > 8000) throw Error('doctor status/model refresh did not finish');
      await frame();
    }
    return {
      full: urls.filter(url => url.pathname === '/api/status' && !url.searchParams.has('view')).length,
      models: urls.filter(url => url.pathname === '/api/models').length,
    };
  } finally { window.fetch = original; }
}

(async () => {
  const fx = await startBrowserFixture({
    prefix:'ruyi-navigation-integrity-', workbenchRoot:process.argv[2] || process.env.RUYI_TEST_WORKBENCH_ROOT,
    config:{ newLook: false, uiMode:'pro', desktopMcp:{enabled:false,autodetect:false} },
    prepare:async fx => { await fx.request('POST','/api/sessions',{title:'Existing thread',cwd:fx.work}); },
  });
  try {
    await fx.setLens('classic');
    assert.ok(await fx.waitForEval("window.state.currentSession?.id && document.querySelector('#sessionTitle')?.textContent.includes('Existing thread')", 300));
    const result = await fx.evaluate('(' + exerciseNavigation + ')()');
    assert.deepEqual(result.failure, { sameSession:true, draft:['original','original'], names:['attached.txt'], uploading:1 });
    assert.deepEqual(result.selected, { draft:['continue typing','continue typing'], names:[], uploading:1 });
    assert.deepEqual(result.selectedNames, ['new-upload.txt']);
    // Words and attachments stay with their own thread: back in the first one are the draft it had when "new" was pressed and its own two files.
    assert.deepEqual(result.superseded, { sameSession:true, draft:['original','original'], names:['attached.txt','already-uploading.txt'] });
    assert.deepEqual(result.sent, { early:0, pressedTwice:['for the newest thread', 'half a sentence here'], count:1, toNew:true, message:'for the new thread', kept:'draft of the old thread', afterFailure:[true, 'not lost'] });
    assert.equal(result.switchReads.length, 1);
    const lite = await fx.request('GET', result.switchReads[0]);
    assert.deepEqual(Object.keys(lite.json).sort(), ['contextWindowResolved','models','ok']);
    const full = await fx.request('GET', result.switchReads[0].replace('&view=conversation',''));
    assert.deepEqual(lite.json.contextWindowResolved, full.json.contextWindowResolved);
    assert.deepEqual(lite.json.models, full.json.models);
    const file = path.join(fx.home,'generated','workbench.mcp.json');
    assert.equal(fs.realpathSync(full.json.mcpConfigPath), fs.realpathSync(file));
    fs.utimesSync(file, new Date(2000,0,1), new Date(2000,0,1));
    const before = fs.statSync(file).mtimeMs;
    assert.deepEqual(await fx.evaluate('(' + exerciseDoctor + ')()'), {full:1, models:1});
    await fx.request('GET','/api/status');
    assert.equal(fs.statSync(file).mtimeMs, before);
    assert.deepEqual(fx.exceptions, []);
    console.log('NAVIGATION INTEGRITY BROWSER: ALL PASS');
  } finally { await fx.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
