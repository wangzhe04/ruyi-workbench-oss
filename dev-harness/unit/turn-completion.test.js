'use strict';
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom');

const page = installPage(), box = page.add('div', 'messages');
let state, render, deps, mermaid, locale, primitives;
before(async () => {
  ({ state } = await page.load('state.js'));
  const { el } = await page.load('util.js'), { getLocale, setLocale, t, tCount } = await page.load('i18n.js');
  await setLocale('en-US');
  const { createChatRenderPrimitives } = await page.load('chat-render-primitives.js');
  const { createChatStaticRenderer } = await page.load('chat-static-renderer.js');
  mermaid = await page.load('mermaid-runtime.js');
  locale = getLocale();
  deps = { state, el, t, tCount, icon: () => el('i'), humanizeToolName: String, engineVisual: () => ({}), currentEngineMeta: () => ({}), isProviderMode: () => true };
  primitives = createChatRenderPrimitives(deps);
  render = createChatStaticRenderer({ ...deps, ...primitives, renderMarkdown: String, highlightIn() {},
    msgActions: () => el('div', 'msg-actions'), bindMermaidDocument: mermaid.bindMermaidDocument });
});
beforeEach(() => {
  box.replaceChildren();
  Object.assign(state, { currentSession: { id: 'test', messages: [] }, config: {}, msgWindowStart: null, searchMessageWindow: null });
});

for (const count of [60, 120]) test('completion keeps mounted history above the bottom across the ' + (count === 60 ? 'weight' : 'count') + ' limit', async () => {
  const { createSessionExperienceDomain } = await page.load('session-experience.js');
  let follows = true;
  const domain = createSessionExperienceDomain({ renderStaticMessage: render.renderStaticMessage, followsEnd: () => follows });
  const session = state.currentSession;
  session.messages = Array.from({ length: count }, (_, i) => ({ role: 'user', content: String(i), turnSeq: i + 1 }));
  domain.renderCurrentSession();
  const earlier = box.querySelectorAll('.message');
  assert.equal(earlier.length, count);
  follows = false;
  const turnSeq = count + 1, result = count === 60 ? 'x'.repeat(230000) : 'ok';
  session.messages.push({ role: 'user', content: 'more', turnSeq }, { role: 'assistant', turnSeq, content: 'done', toolCalls: [{ id: 'a', name: 'file_read', result }] });
  domain.turnCut(session.id, { ended: true, initialTurnSeq: count });
  assert.equal(earlier.filter(row => row.isConnected).length, count);
  assert.equal(box.querySelectorAll('.message').length, count + 2);
  domain.renderCurrentSession();
  assert.ok(earlier[0].isConnected);
  follows = true;
  domain.renderCurrentSession();
  assert.ok(!earlier[0].isConnected && box.querySelector('.load-earlier'));
});

for (const team of [false, true]) test('nested results stay with their answer after multiple rounds ' + (team ? 'in a workflow' : 'with a single helper'), async () => {
  const { createLiveCrew } = await page.load('turn-crew.js'), { createTurnSegmentBuilder } = await page.load('turn-segments.js');
  const { createTranscriptRows } = await page.load('thread-transcript.js');
  const { toolCard, wrapPreWithCopy } = primitives;
  const crew = createLiveCrew({ ...deps, wrapPreWithCopy }), row = page.add('article', '', 'message assistant', box);
  row.dataset.turnOf = 'test'; row.answers = new Set(['first', 'second']); row.drawn = { whole: true, locale };
  const live = { narrative: page.add('div', '', 'turn-narrative', row), helpers: new Map(), crews: new Map() };
  const tools = [];
  function round(traceId, turnSeq) {
    const builder = createTurnSegmentBuilder();
    function hear(event) {
      event.traceId = traceId; builder.consume(event);
      if (event.type === 'agent_workflow') crew.handleAgentWorkflowEvent(event, live);
      if (event.type === 'subagent') crew.handleSubagentEvent(event, live);
    }
    if (team) hear({ type: 'agent_workflow', state: 'start', id: 'w', nodeCount: 1 });
    hear({ type: 'subagent', state: 'start', id: 'h', task: 'read', runId: 'w', agentKey: 'a' });
    const call = { id: 'file', name: 'file_read', input: { path: 'a.txt' }, subagentId: 'h' }, result = 'nested ' + traceId;
    hear({ type: 'tool_use', ...call }); hear({ type: 'tool_result', ...call, content: result });
    const tool = toolCard({ ...call, result }).d;
    live.helpers.get('h').body.append(tool); tools.push(tool);
    hear({ type: 'subagent', state: 'end', id: 'h', ok: true, result: 'conclusion' });
    if (team) hear({ type: 'agent_workflow', state: 'end', id: 'w', status: 'completed', succeeded: 1 });
    crew.endCrew(live);
    assert.ok(row.textContent.includes(result));
    return { role: 'assistant', traceId, turnSeq, segments: builder.snapshot() };
  }
  const messages = [round('first', 1), round('second', 2)];
  const rows = createTranscriptRows(box, { id: 'test', messages }, render.renderStaticMessage);
  rows.put(messages.map(rows.draw));
  const [first, second] = box.querySelectorAll('.assistant');
  assert.match(first.textContent, /conclusion/);
  assert.ok(first.querySelector('.subagent-body').contains(tools[0]));
  assert.ok(second.querySelector('.subagent-body').contains(tools[1]));
});

test('a protected diagram gains copy when its snapshot becomes a stored message', async () => {
  const bubble = page.add('div', '', 'bubble', box), pre = page.add('pre', '', '', bubble);
  const code = page.add('code', '', 'language-mermaid', pre);
  code.textContent = 'graph LR\nA-->B';
  const opts = { privacyMode: () => 'enhanced', ensure: async () => null };
  await mermaid.renderMermaidBlocks(bubble, opts);
  const hint = bubble.querySelector('.mermaid-hint'), copy = () => bubble.querySelector('.mermaid-tools button');
  assert.ok(copy().disabled);
  mermaid.bindMermaidDocument(bubble, { slot: 'segment-text', segmentIndex: 0 }, code.textContent);
  await mermaid.renderMermaidBlocks(bubble, opts);
  assert.ok(!copy().disabled);
  assert.ok(hint.isConnected);
});

test('a reused SVG exports from the updated message and rejects an in-flight copy from the old record', async () => {
  const doc = require('../lib/drawing-dom').createDrawingPage(), host = doc.createElement('div');
  const source = 'flowchart LR; A-->B', message = { role: 'assistant', content: source };
  const renderMarkdownInto = (node, text) => { node.innerHTML = '<pre><code class="language-mermaid">' + text + '</code></pre>'; };
  renderMarkdownInto(host, source); doc.body.append(host);
  state.config = { privacyModeV1: 'enhanced' }; state.currentSession.messages = [message];
  const bind = () => mermaid.bindMermaidDocument(host, { sessionId: 'test', messageIndex: 0, slot: 'content',
    messageSnapshot: JSON.stringify(message), messageIdentity: { id: '', role: 'assistant', createdAt: '', turnSeq: null } }, source);
  const opts = { document: doc, renderMarkdownInto, privacyMode: () => 'enhanced',
    exportSnapshot: () => ({ sessionId: 'test', privacy: { mode: 'enhanced', technical: false, rules: [] } }),
    ensure: async () => ({ initialize() {}, render: async id => ({ svg: '<svg id="' + id + '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80"><g></g></svg>' }) }) };
  assert.equal(await mermaid.renderMermaidBlocks(host, opts), 1);
  const svg = host.querySelector('svg'), copy = () => host.querySelector('.mermaid-tools').children[1];
  assert.ok(copy().disabled && !host.querySelector('.mermaid-plain-menu'));
  bind();
  assert.ok(!copy().disabled && host.querySelector('.mermaid-plain-menu'));
  let writing;
  const api = page.api;
  page.add('div', 'toastTray');
  page.api = (_, { body }) => JSON.parse(body).op === 'validate' ? {} : { content: 'protected', proof: 'p', hash: 'h' };
  globalThis.ClipboardItem = class { constructor(data) { this.data = data; } };
  navigator.clipboard = { write: async ([item]) => { writing = item.data['text/plain']; } };
  try {
    copy().onclick();
    message.meta = { updated: true }; bind();
    await assert.rejects(writing, /privacy.export_source_changed/);
    assert.equal(await mermaid.renderMermaidBlocks(host, opts), 0);
    assert.ok(svg.isConnected);
    copy().onclick();
    assert.equal(await (await writing).text(), 'protected');
  } finally { page.api = api; delete navigator.clipboard; delete globalThis.ClipboardItem; }
});
