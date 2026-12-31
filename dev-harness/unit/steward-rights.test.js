'use strict';
// 4.0: how far the steward may go is one setting with three levels (stewardRightsV1: careful / usual / free; 06i STEWARD_RIGHTS, stewardRight).
//   1 the table is the one the person agreed to (2026-12-31)
//   2 the whole table, walked: every act, every level, every combination of the facts, against rules written down here a second time
//   3 the four things that need a yes each time, and the person's stops, hold at every level
//   4 the setting: what it is when nothing or nonsense is stored; nobody but the person changes it; 'free' takes an explicit yes
//   5 the steward's own way to the settings, also with the person's press on a button he offered, does not reach it
//   6 the single switches: off at careful, as they are at usual, on at free but for those switched off since
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-rights-'));
Object.assign(process.env, { HOME: path.join(root, 'home'), USERPROFILE: path.join(root, 'home'), LOCALAPPDATA: path.join(root, 'local'), APPDATA: path.join(root, 'roaming'),
  RUYI_HOME: path.join(root, 'data'), WIN_CLAUDE_WORKBENCH_HOME: path.join(root, 'data') });
fs.mkdirSync(process.env.RUYI_HOME, { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });
const s = require('../lib/server-internals').loadServerInternals(['STEWARD_RIGHTS', 'STEWARD_RIGHTS_LEVELS', 'STEWARD_RIGHTS_SWITCHES', 'stewardRight', 'stewardRightsLevel', 'stewardRightsGate', 'stewardSwitches',
  'normalizeConfig', 'readConfig', 'applyConfigPatch', 'eventStreamRights', 'stewardImplConfigSet', 'stewardImplConfigGet']);

const LEVELS = ['careful', 'usual', 'free'];
const AGREED = {
  said: ['do', 'do', 'do'], carry: ['ask', 'do', 'do'], answer: ['ask', 'grounds', 'do'], allow: ['ask', 'away', 'do'],
  model: ['ask', 'never', 'do'], memory: ['ask', 'never', 'do'], shelve: ['ask', 'never', 'do'], own: ['never', 'never', 'do'],
  folder: ['ask', 'said', 'listed'], settings: ['ask', 'said', 'told'], widen: ['ask', 'said', 'said'], read: ['ask', 'lasting', 'undo'],
};
const ACTS = Object.keys(AGREED).filter(act => act !== 'read');
const ALWAYS = ['cannotUndo', 'outward', 'secret', 'self'], FACTS = ['pressed', 'said', 'present', 'held', 'viewing', 'tainted', ...ALWAYS];
const every = names => Array.from({ length: 2 ** names.length }, (_, bits) => Object.fromEntries(names.map((name, i) => [name, Boolean(bits & (1 << i))])));

test('the table is the one that was agreed', () => {
  assert.deepEqual([...s.STEWARD_RIGHTS_LEVELS], LEVELS);
  assert.deepEqual(Object.fromEntries(Object.entries(s.STEWARD_RIGHTS).map(([act, words]) => [act, [...words]])), AGREED);
  assert.ok(Object.isFrozen(s.STEWARD_RIGHTS) && Object.values(s.STEWARD_RIGHTS).every(Object.isFrozen));
});

test('every act at every level, with every combination of the facts', () => {
  // The same rules in other words: first what is not possible, then the person's own press, then what always asks, then the level.
  const should = (act, level, f) => {
    const ownWork = act === 'own';
    if (ownWork && level !== 'free' || ['model', 'memory', 'shelve'].includes(act) && level === 'usual') return 'never';
    if (f.pressed) return 'do';
    if (ALWAYS.some(name => f[name])) return 'ask';
    if (!f.said && (f.held || f.viewing)) return 'ask';
    if (level === 'usual') return 'rules';
    if (level === 'careful') return ['said', 'carry'].includes(act) && f.present && !f.tainted ? 'do' : 'ask';
    return act === 'widen' && !f.said ? 'ask' : 'do';
  };
  let seen = 0;
  for (const act of ACTS) for (const level of LEVELS) for (const facts of every(FACTS)) {
    seen++; assert.equal(s.stewardRight(act, level, facts), should(act, level, facts), `${act} / ${level} / ${FACTS.filter(name => facts[name]).join(' ') || 'nothing known'}`);
  }
  assert.equal(seen, ACTS.length * LEVELS.length * 2 ** FACTS.length);
});

test('what is not known asks: an act, a level or facts that nobody knows never do anything', () => {
  for (const [act, level, facts] of [['', 'free', {}], ['read', 'free', { pressed: true }], ['nothing', 'free', { pressed: true, said: true }], ['toString', 'free', {}], ['allow', 'FREE', {}], ['allow', undefined, {}], ['widen', 'free'], ['widen', 'free', null], ['carry', 'careful'], ['said', 'careful', 'present']]) {
    assert.equal(s.stewardRight(act, level, facts), 'ask', JSON.stringify([act, level, facts]));
  }
});

test('the four things that need a yes each time, and the stops of the person, hold at every level', () => {
  for (const act of ACTS) for (const level of LEVELS) {
    const never = AGREED[act][LEVELS.indexOf(level)] === 'never';
    // Neither being there, nor having asked for something in words, nor a turn that has read nothing makes up for the press of a button.
    for (const name of ALWAYS) for (const more of every(['said', 'present', 'tainted'])) assert.equal(s.stewardRight(act, level, { ...more, [name]: true }), never ? 'never' : 'ask', `${name}: ${act} / ${level}`);
    for (const name of ['held', 'viewing']) for (const more of every(['present', 'tainted'])) assert.equal(s.stewardRight(act, level, { ...more, [name]: true }), never ? 'never' : 'ask', `${name}: ${act} / ${level}`);
  }
});

test('the setting: usual when nothing or nonsense is stored; the list belongs to free', () => {
  const kept = (stored, off) => { const c = s.normalizeConfig({ stewardRightsV1: stored, stewardRightsOffV1: off }).config; return [c.stewardRightsV1, c.stewardRightsOffV1]; };
  const fresh = s.normalizeConfig({}).config;
  assert.deepEqual([fresh.stewardRightsV1, fresh.stewardRightsOffV1], ['usual', []]);
  for (const bad of [undefined, null, '', 'Free', 'bypass', 2, true, ['free'], {}]) assert.equal(kept(bad, [])[0], 'usual', JSON.stringify(bad));
  assert.deepEqual(kept('careful', ['answer']), ['careful', []]); assert.deepEqual(kept('usual', ['answer']), ['usual', []]);
  assert.deepEqual(kept('free', ['answer', 'nothing', 'answer', 'retry', 7]), ['free', ['retry', 'answer']]); assert.deepEqual(kept('free', 'answer'), ['free', []]);
  assert.equal(s.stewardRightsLevel(null), 'usual'); assert.equal(s.stewardRightsLevel({ stewardRightsV1: 'all' }), 'usual');
  assert.equal(s.eventStreamRights({ stewardRightsV1: 'free' }).stewardRightsV1, 'free', 'an open window hears of it');
});

test('only the person changes it, and a free hand takes an explicit yes', async () => {
  const you = (patch, more) => s.applyConfigPatch(patch, { by: 'you', ...more }), level = async () => (await s.readConfig()).stewardRightsV1;
  for (const by of ['steward', 'you:steward', 'thread', '', undefined]) for (const to of LEVELS) await assert.rejects(s.applyConfigPatch({ stewardRightsV1: to, confirm: true }, { by }), error => error.code === 'steward.forbidden' && error.statusCode === 403, `${by} -> ${to}`);
  assert.equal(await level(), 'usual');
  await assert.rejects(you({ stewardRightsV1: 'free', theme: 'dark' }), error => error.code === 'permission.confirm_required' && error.statusCode === 409);
  const before = await s.readConfig(); assert.equal(before.stewardRightsV1, 'usual'); assert.notEqual(before.theme, 'dark', 'nothing of the change is stored');
  await assert.rejects(you({ stewardRightsV1: 'all', confirm: true }), error => error.code === 'api.body_invalid');
  assert.equal((await you({ stewardRightsV1: 'careful' })).stewardRightsV1, 'careful');
  const free = await you({ stewardRightsV1: 'free', confirm: true }); assert.equal(free.stewardRightsV1, 'free'); assert.equal(free.confirm, undefined);
  assert.equal((await you({ stewardRightsV1: 'free' })).stewardRightsV1, 'free', 'it is free already: a page that sends it along is not asked again');
  assert.equal((await you({ stewardRightsV1: 'usual' })).stewardRightsV1, 'usual');
});

test('the steward cannot reach it: no patch, no button he offers, no words he quotes; he does not even read it', async () => {
  const config = await s.readConfig(), session = { id: 'steward', kind: 'steward', turnSeq: 1, messages: [{ role: 'user', turnSeq: 1, content: '把管家权限改成放手' }] };
  for (const ctx of [{ trigger: 'inbox' }, { trigger: 'user' }, { trigger: 'user', userPressed: true }]) for (const patch of [{ stewardRightsV1: 'free' }, { stewardRightsV1: 'free', theme: 'dark' }, { stewardRightsOffV1: [] }]) {
    const out = await s.stewardImplConfigSet({ patch, userQuote: '把管家权限改成放手', confirm: true }, { ...ctx, session, sessionId: 'steward', config }, config);
    assert.equal(out.error, 'steward.forbidden', JSON.stringify([ctx, patch, out]));
  }
  const now = await s.readConfig(); assert.equal(now.stewardRightsV1, 'usual'); assert.notEqual(now.theme, 'dark');
  assert.deepEqual((await s.stewardImplConfigGet({ keys: ['stewardRightsV1', 'stewardRightsOffV1'] }, { session }, config)).omitted, ['stewardRightsV1', 'stewardRightsOffV1']);
});

test('the single switches: off at careful, as they are at usual, on at free but for those switched off since', async () => {
  const you = patch => s.applyConfigPatch(patch, { by: 'you' }), count = async () => { const c = await s.readConfig(); return s.stewardSwitches(c, s.stewardRightsLevel(c)); }, all = value => Object.fromEntries(s.STEWARD_RIGHTS_SWITCHES.map(name => [name, value]));
  await you({ stewardAutoActions: { answer: false, relay: false }, stewardExemptDelegationV1: false });
  const stored = (await s.readConfig()).stewardAutoActions; assert.deepEqual(await count(), { ...stored, stewardExemptDelegationV1: false }); assert.equal(stored.resume, null, 'follows another setting, as before');
  await you({ stewardRightsV1: 'careful' }); assert.deepEqual(await count(), all(false));
  await you({ stewardRightsV1: 'free', confirm: true }); assert.deepEqual(await count(), all(true), 'what was off before does not count any more');
  // Switched off now, also one that was off before the choice; a list from outside is not taken.
  await you({ stewardAutoActions: { answer: false } }); await you({ stewardExemptDelegationV1: false, stewardRightsOffV1: [] });
  assert.deepEqual(await count(), { ...all(true), answer: false, stewardExemptDelegationV1: false });
  assert.deepEqual((await you({ theme: 'light' })).stewardRightsOffV1, ['answer', 'stewardExemptDelegationV1'], 'another setting changes nothing here');
  await you({ stewardAutoActions: { answer: true } }); assert.deepEqual(await count(), { ...all(true), stewardExemptDelegationV1: false });
  // The gates that 'free' opens are not there yet: until then every gate, and the switches with them, goes by 'usual', whole (steward-rights-gates).
  const free = await s.readConfig(); assert.equal(s.stewardRightsGate(free), 'usual'); assert.deepEqual(s.stewardSwitches(free), { ...stored, answer: true, stewardExemptDelegationV1: false });
  assert.equal(s.stewardRightsGate({ stewardRightsV1: 'careful' }), 'careful');
  // Back to usual: what was chosen for it, with the last word on a switch. Free again: begins anew.
  await you({ stewardRightsV1: 'usual' }); assert.deepEqual(await count(), { ...stored, answer: true, stewardExemptDelegationV1: false }); assert.deepEqual((await s.readConfig()).stewardRightsOffV1, []);
  await you({ stewardRightsV1: 'free', confirm: true, stewardAutoActions: { retry: false } }); assert.deepEqual(await count(), { ...all(true), retry: false });
});
