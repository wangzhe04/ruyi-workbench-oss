'use strict';
// Works that were asked for with the buttons of the page (3.5, src/04jbm). The page writes a sentence into the message box and
// the person adds his part. A name comes out of his part only. The sentences are built here from the language files, so a text
// that is changed there turns this red.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { PageSentences: Asked, HyperLinkNames: Names } = require('../lib/server-internals').loadServerInternals(['PageSentences', 'HyperLinkNames']);
const page = path.join(__dirname, '../../ruyi-workbench/app/public'), ref = 'rlink:' + 'a'.repeat(32) + ':0', job = 'b'.repeat(32);
const words = Object.fromEntries(['zh-CN', 'en-US'].map(l => [l, JSON.parse(fs.readFileSync(path.join(page, 'locales', l + '.json'), 'utf8'))]));
const fill = (locale, key, values = {}) => { const text = words[locale][key]; assert.equal(typeof text, 'string', key); return text.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? ''); };
const mine = { 'zh-CN': { what: '拉开车门，坐进驾驶座，再关上门', name: '拉开车门', change: '手再高一点', fault: '接起来的地方，脚在滑', at: '左脚 · 第 1.1 到 1.4 秒', failed: '倒立', said: '来个倒立', short: '倒立', use: '给它配一段走路', used: '给它配一段走路' },
  'en-US': { what: 'Open the car door, sit down, close it', name: 'Open the car door', change: 'raise the hand higher', fault: 'The foot slides where two parts meet', at: 'left foot · 1.1–1.4 s', failed: 'Handstand', said: 'do a handstand', short: 'handstand', use: 'a walk that fits it', used: 'walk that fits it' } };

for (const locale of ['zh-CN', 'en-US']) {
  const own = mine[locale], say = (key, values) => fill(locale, key, values);
  test(locale + ': a new motion goes by what the person wrote, without the length and the example', () => {
    const text = [say('hl.ask.draft', { what: own.what }), say('hl.ask.draftLength', { n: 5 }), say('hl.ask.draftLike', { ref })];
    for (const joined of [text.join('\n'), text.join(' '), text[0]]) {
      const heard = Asked.meant(joined);
      assert.equal(heard.own, own.what); assert.equal(heard.from, '', 'an example is not what it was made from'); assert.equal(heard.foreign, false);
      assert.equal(Names.fromWords(heard.own), own.name);
    }
    assert.equal(Asked.meant('先把上次的收好\n' + text[0]).own, '先把上次的收好\n' + own.what, 'what already stood in the box stays');
  });
  test(locale + ': a change knows its work and what was to change', () => {
    const edit = Asked.meant(say('hl.look.editDraft', { ref, startFrame: 36, endFrame: 61 }) + own.change);
    assert.deepEqual([edit.own, edit.from, edit.changes, edit.wish], [own.change, ref, true, true]);
    const untouched = Asked.meant(say('hl.look.editDraft', { ref, startFrame: 36, endFrame: 61 }).trim());
    assert.deepEqual([untouched.own, untouched.from], ['', ref]);
    for (const place of ['', say('hl.findings.at', { place: own.at })]) {
      const fix = Asked.meant(say('hl.findings.fixDraft', { ref, place, what: own.fault, fix: '' }) + '\n' + own.change);
      assert.equal(fix.own.replace(/\s+/g, ' '), own.fault + ' ' + own.change); assert.deepEqual([fix.from, fix.wish], [ref, false], 'a fault of the old work is not what is different about the new one');
    }
    const two = [ref, ref.replace(/a/g, 'c')].map(r => say('hl.findings.fixDraft', { ref: r, what: own.fault })).join('\n');
    assert.deepEqual([Asked.meant(two).from, Asked.meant(two).changes], ['', true], 'two works at once: nobody knows which one');
  });
  test(locale + ': another try goes by the one that did not work', () => {
    for (const said of ['', say('hl.making.againSaid', { said: own.said })]) {
      const heard = Asked.meant(say('hl.making.againDraft', { name: own.failed, said, job }).replace(/ {2,}/g, ' '));
      assert.deepEqual([heard.redo, heard.own, heard.foreign], [{ name: own.failed, job }, said ? own.said : '', false]);
    }
  });
  test(locale + ': a file that is to be used is no name', () => {
    const heard = Asked.meant(say('hl.file.useDraft', { ref }) + own.use);
    assert.deepEqual([heard.own, heard.foreign], [own.use, false]); assert.equal(Names.fromWords(heard.own), own.used.slice(0, 28));
  });
  test(locale + ': every other sentence that the page writes gives no name', () => {
    // Labels of buttons, reasons why nothing can be written, and pieces of the sentences above and below.
    const others = /^hl\.(?:ask\.|briefReason|says\.|away\.draft|home\.draft|versionDraft|draftUnchecked|draftBusy|lookingDraft|patchDraft|selectDraft|loopDraft(?:Mode|Trim|Foot)|\w+DraftBtn|draft[A-Z])|^hl\.(?:look\.editDraft|findings\.fixDraft|file\.useDraft|making\.againDraft)$/;
    const keys = Object.keys(words[locale]).filter(key => (/^(?:hl|media)\.[\w.]*(?:draft|Draft|DraftExtra)/.test(key) || key === 'hl.inspectProject') && !others.test(key));
    assert.ok(keys.length > 30, keys.length + ' sentences');
    for (const key of keys) {
      const text = say(key, { ref, a: ref, b: ref, job, ids: job, id: job, tool: 'status', name: own.failed, track: 'walk', n: 3, sha256: 'c'.repeat(64), path: 'C:\\film\\a.mp4', seconds: 3, fps: 30, params: '{}', project: 'game', startFrame: 0, endFrame: 60, extra: '' });
      assert.equal(Asked.meant(text).foreign, true, key + ': ' + text.slice(0, 80));
    }
  });
}

test('what a person writes himself stays as it is', () => {
  for (const text of ['帮我做一个挥手', '照着 C:\\film\\walk_01.mp4 做一个跑步', 'a slow walk, about 5 seconds long', '时长约 5 秒。', '', undefined, 7, {}]) {
    const heard = Asked.meant(text);
    assert.deepEqual([heard.own, heard.from, heard.redo, heard.foreign], [typeof text === 'string' ? text : '', '', null, false]);
  }
  assert.equal(Asked.meant('把 ' + ref + ' 改慢一点').foreign, true, 'a reference that was pasted is no name');
});
