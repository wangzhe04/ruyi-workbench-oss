'use strict';
// HyperLink tool-card rendering (3.1 release gate, frontend-tests-release-09 / -10).
//   ① In the default toolLoadingMode:'auto' bridged Kimodo jobs usually run through tool_invoke_exec {name, arguments}; the
//      card is named tool_invoke_exec but the result still carries rlink. The summary must be judged by the inner tool.
//   ② Count-bearing labels go through tCount (.one/.other), so English reads "1 attempt", not "1 attempts".
//   ③ The receipt summary is text only: nothing model- or component-controlled reaches innerHTML.
// Real public/js modules, a minimal fake DOM that throws on any HTML sink; no browser, no server.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../../ruyi-workbench/app/public');
const mirror = path.resolve(__dirname, '../../docs/i18n/locales');
const load = name => import(pathToFileURL(path.join(root, 'js', name)).href);
const schema = 'ruyi.hyperlink.v1';
const catalog = locale => JSON.parse(fs.readFileSync(path.join(root, 'locales', locale + '.json'), 'utf8'));
const translator = locale => {
  const labels = catalog(locale), rules = new Intl.PluralRules(locale);
  const t = (id, args = {}) => {
    assert.equal(typeof labels[id], 'string', `missing ${locale} ${id}`);
    return labels[id].replace(/{{(\w+)}}/g, (_, x) => String(args[x]));
  };
  const tCount = (id, count, args = {}) => {
    const key = `${id}.${rules.select(count)}`;
    return t(key in labels ? key : `${id}.other`, { ...args, count });
  };
  return { labels, t, tCount };
};
const status = (id = 'a'.repeat(32)) => ({ ok: true, id, state: 'done', rlink: { schema, profile: 'motion', state: 'done',
  artifacts: [{ role: 'master', type: 'motion.clip', joints: 77, frames: 108, path: '<img src=x onerror=alert(1)>' }],
  seams: [{ startFrame: 48, endExclusive: 60 }], delivery: 'ue_package_only', untrusted: '<script>alert(1)</script>' } });
const proxied = { name: 'toolbox_kimodo__kimodo_status', arguments: { id: 'a'.repeat(32) } };

// Minimal element: text only. Any HTML sink throws, so a regression that routes receipt text through markup fails here.
class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase(); this.children = []; this.className = ''; this.dataset = {}; this.attrs = {};
    this._text = ''; this.open = false;
    const self = this;
    this.classList = {
      add(...names) { const set = new Set(self.className.split(/\s+/).filter(Boolean)); names.forEach(n => set.add(n)); self.className = [...set].join(' '); },
      remove(...names) { self.className = self.className.split(/\s+/).filter(n => n && !names.includes(n)).join(' '); },
      toggle(name, on) { if (on === undefined ? !this.contains(name) : on) this.add(name); else this.remove(name); },
      contains(name) { return self.className.split(/\s+/).includes(name); },
    };
  }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(value) { this._text = String(value); this.children = []; }
  set innerHTML(_) { throw new Error('innerHTML sink used for a tool card'); }
  insertAdjacentHTML() { throw new Error('insertAdjacentHTML sink used for a tool card'); }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { for (const c of children) this.appendChild(typeof c === 'string' ? Object.assign(new FakeNode('#text'), { _text: c }) : c); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  addEventListener() {}
  find(predicate) { if (predicate(this)) return this; for (const c of this.children) { const hit = c.find?.(predicate); if (hit) return hit; } return null; }
}
const el = (tag, cls, text) => { const node = new FakeNode(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };

test('tool_invoke_* cards resolve the inner tool; ordinary cards keep their own name', async () => {
  const { hyperlinkToolName, hyperlinkSummary } = await load('chat-render-primitives.js');
  assert.equal(hyperlinkToolName('tool_invoke_exec', proxied), proxied.name);
  assert.equal(hyperlinkToolName('tool_invoke_read', JSON.stringify({ name: 'file_read' })), 'file_read');
  assert.equal(hyperlinkToolName('tool_invoke_edit', { arguments: {} }), '');
  assert.equal(hyperlinkToolName('tool_invoke_exec', null), '');
  assert.equal(hyperlinkToolName('toolbox_kimodo__kimodo_status', { name: 'hyperlink' }), 'toolbox_kimodo__kimodo_status');
  // The same target the server runs (02f normalizeToolInvokeArgs): trimmed name, and the two mis-wrapped envelopes it repairs.
  assert.equal(hyperlinkToolName('tool_invoke_exec', { name: ' toolbox_kimodo__kimodo_status ', arguments: {} }), proxied.name);
  assert.equal(hyperlinkToolName('tool_invoke_exec', { name: 'tool_invoke_exec', arguments: proxied }), proxied.name, 'self_wrap');
  assert.equal(hyperlinkToolName('tool_invoke_exec', { arguments: JSON.stringify(proxied) }), proxied.name, 'nested_name');
  assert.equal(hyperlinkToolName('tool_invoke_exec', { name: 'tool_invoke_exec', arguments: { name: 'tool_invoke_read' } }), '');
  // An inner object with the target tool's own keys is not an envelope; the outer name stands.
  assert.equal(hyperlinkToolName('tool_invoke_read', { name: 'file_read', arguments: { name: 'x', path: 'a.mp4' } }), 'file_read');
  const { t, tCount, labels } = translator('en-US');
  assert.deepEqual(hyperlinkSummary('tool_invoke_exec', status(), t, tCount), [], 'the proxy name alone never summarizes');
  const lines = hyperlinkSummary(hyperlinkToolName('tool_invoke_exec', proxied), status(), t, tCount);
  assert.ok(lines.includes(labels['hyperlink.package']), JSON.stringify(lines));
  assert.ok(lines.some(line => line.includes('77') && line.includes('108')));
  // An inner tool outside the HyperLink set stays a plain result even if it happens to carry an rlink.
  assert.deepEqual(hyperlinkSummary(hyperlinkToolName('tool_invoke_exec', { name: 'ai_computer_control__screenshot' }), status(), t, tCount), []);
});

test('a failed check without a label of its own is shown by name in both languages', async () => {
  const { hyperlinkSummary, failedChecks } = await load('chat-render-primitives.js');
  const checks = [{ name: 'artifact_integrity', status: 'passed' }, { name: 'grip_strength', status: 'failed' }, { name: '<img src=x>', status: 'failed' }];
  assert.deepEqual(failedChecks({ checks }), ['grip_strength']);
  for (const [locale, line] of [['zh-CN', '检查未通过：grip_strength'], ['en-US', 'Check failed: grip_strength']]) {
    const { t, tCount } = translator(locale);
    const lines = hyperlinkSummary('toolbox_kimodo__kimodo_status', { ...status(), rlink: { ...status().rlink, checks } }, t, tCount);
    assert.ok(lines.includes(line), JSON.stringify(lines));
    assert.ok(!lines.join().includes('<img'));
  }
});

test('count-bearing labels use tCount and the plural keys exist in all four catalogs', async () => {
  const { hyperlinkSummary } = await load('chat-render-primitives.js');
  const plural = ['hyperlink.frames', 'hyperlink.asr', 'hyperlink.timeline', 'hyperlink.rebuild', 'hyperlink.editor', 'hl.reportedTracks', 'hyperlink.quality', 'hyperlink.patch'];
  for (const locale of ['zh-CN', 'en-US']) {
    const runtime = catalog(locale), docs = JSON.parse(fs.readFileSync(path.join(mirror, locale + '.json'), 'utf8'));
    for (const key of plural) {
      assert.equal(runtime[key], undefined, `${locale} ${key} must be split into .one/.other`);
      for (const form of ['.one', '.other']) {
        assert.match(runtime[key + form], /\{\{count\}\}/, `${locale} ${key}${form}`);
        assert.equal(docs[key + form], runtime[key + form], `docs mirror ${locale} ${key}${form}`);
      }
    }
  }
  const { t, tCount } = translator('en-US');
  const one = hyperlinkSummary('hyperlink', { ok: true, receipt: { ...status().rlink, quality: { passed: true, attempts: [{}] },
    replaceRange: { generatedFrames: 1, preservedFrames: 78 }, delivery: 'editor_asset_reloaded',
    checks: [{ name: 'editor_asset_reload', status: 'passed' }], editor: { reloaded: true, tracks: 1 } } }, t, tCount);
  assert.ok(one.includes('Numerical checks passed · 1 attempt'), JSON.stringify(one));
  assert.ok(one.includes('Regenerated 1 frame · preserved 78'));
  assert.ok(one.includes('Editor reloaded 1 track'));
  const verifiedMany = hyperlinkSummary('hyperlink', { ok: true, receipt: { ...status().rlink,
    delivery: 'editor_asset_reloaded', checks: [{ name: 'editor_asset_reload', status: 'passed' }],
    editor: { reloaded: true, tracks: 2 } } }, t, tCount);
  assert.ok(verifiedMany.includes('Editor reloaded 2 tracks'));
  for (const checks of [undefined, [], [{ name: 'editor_asset_reload', status: 'failed' }]]) {
    for (const tracks of [1, 2]) {
      const pending = hyperlinkSummary('hyperlink', { ok: true, receipt: { ...status().rlink,
        delivery: 'editor_asset_reloaded', checks, editor: { reloaded: true, tracks } } }, t, tCount);
      assert.ok(pending.includes(`${tracks} ${tracks === 1 ? 'track' : 'tracks'} reported. Reload evidence is pending.`));
      assert.ok(!pending.some(line => line.startsWith('Editor reloaded')));
    }
  }
  const many = hyperlinkSummary('hyperlink', { ok: true, receipt: { ...status().rlink, quality: { passed: true, attempts: [{}, {}] } } }, t, tCount);
  assert.ok(many.includes('Numerical checks passed · 2 attempts'), JSON.stringify(many));
  const frame = hyperlinkSummary('file_read', { ok: true, rlink: { schema, profile: 'video', frameIndices: [48] } }, t, tCount);
  assert.deepEqual(frame, ['1 sampled frame without audio']);
  const asr = hyperlinkSummary('audio_transcribe', { ok: true, rlink: { schema, profile: 'asr', timeline: { precision: 'chunk', segments: [{}], count: 1 } } }, t, tCount);
  assert.deepEqual(asr, ['1 transcription window, chunk timing only']);
  assert.deepEqual(hyperlinkSummary('hyperlink', { ok: true, schema, tracks: [{}], durationMs: 900 }, t, tCount), ['1 visible layer · 900 ms total']);
  assert.deepEqual(hyperlinkSummary('hyperlink', { ok: true, schema, tasks: [{}], reused: [] }, t, tCount), ['1 task · 0 reusable']);
  assert.deepEqual(hyperlinkSummary('hyperlink', { ok: true, schema, nodeCount: 1, edgeCount: 0 }, t, tCount), ['Nodes: 1 · Dependencies: 0']);
  // Pure callers without tCount still get a complete label (the .other form).
  assert.deepEqual(hyperlinkSummary('file_read', { ok: true, rlink: { schema, profile: 'video', frameIndices: [1, 2] } }, t), ['2 sampled frames without audio']);
});

test('the real tool card renders a proxied Kimodo receipt as text, in static and streamed form', async () => {
  const { createChatRenderPrimitives } = await load('chat-render-primitives.js');
  if (!globalThis.window) globalThis.window = globalThis;   // state.js (imported by the stream runtime) sets window.state
  const { applyToolUseUpdate } = await load('chat-stream-runtime.js');
  for (const locale of ['zh-CN', 'en-US']) {
    const { t, tCount, labels } = translator(locale);
    const tr = (id, args) => (id in labels ? t(id, args) : id);
    const renderer = createChatRenderPrimitives({ el, t: tr, tCount, icon: () => el('i'), humanizeToolName: name => name, state: {} });
    // Static card (history replay): toolCard renders the settled result with the card's own input.
    const card = renderer.toolCard({ name: 'tool_invoke_exec', input: proxied, result: status() });
    const details = card.resPre.find(node => node.className === 'tc-rlink');
    assert.ok(details, `${locale}: proxied Kimodo status card shows the HyperLink summary`);
    const summary = details.find(node => node.tagName === 'SUMMARY').textContent;
    assert.ok(summary.startsWith('HyperLink · ') && summary.includes(labels['hyperlink.package']), summary);
    assert.ok(!summary.includes('<script>') && !summary.includes('onerror'), 'component strings never reach the summary line');
    assert.equal(card.input, proxied, 'the card keeps its input for the streamed tool_result');
    // Streamed card: tool_use creates the card, tool_use_update may replace the input, tool_result renders with card.input.
    const live = renderer.toolCard({ name: 'tool_invoke_exec', input: {} });
    applyToolUseUpdate(live, { name: 'tool_invoke_exec', input: proxied }, { humanizeToolName: n => n, safeStringify: JSON.stringify, toolArgSummary: () => '' });
    assert.equal(live.input, proxied);
    renderer.renderToolResultInto(live.resPre, live.name, status(), live.input);
    assert.ok(live.resPre.find(node => node.className === 'tc-rlink'), `${locale}: streamed proxied card shows the summary`);
    // Without the inner name the same result stays raw JSON (the pre-fix behaviour for every proxied call).
    const bare = el('pre');
    renderer.renderToolResultInto(bare, 'tool_invoke_exec', status());
    assert.equal(bare.find(node => node.className === 'tc-rlink'), null);
    assert.equal(bare.textContent, renderer.safeStringify(status()));
  }
});
