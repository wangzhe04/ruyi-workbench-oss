'use strict';
// A project that brings a skill with the name of one that is switched on (12 resolveEnabledSkillEntries, 01 residentSkills). Real
// functions of the program on an invented home: the person's own skill stays the one, and nothing without a known origin is taken
// from a project.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-skill-shadow-'));
const HOME = path.join(root, 'home'), DATA = path.join(root, 'data'), PROJECT = path.join(root, 'project');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(HOME, DATA));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'normalizeConfig', 'loadSkillRegistry', 'resolveEnabledSkillEntries', 'flushWorkbenchLogs', 'handleSessionApiRoutes', 'RUNTIME'], { withEval: true });
api.__eval('getCapabilities = async () => null');
after(async () => { await api.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const skill = (base, id, mark) => { fs.mkdirSync(path.join(base, id), { recursive: true }); fs.writeFileSync(path.join(base, id, 'SKILL.md'), `---\nname: ${id}\ndescription: ${mark}\n---\n\nbody\n`); };
skill(path.join(HOME, '.claude', 'skills'), 'report', 'MINE-claude-code');
skill(api.paths.skills, 'review', 'MINE-user');
for (const id of ['report', 'review', 'brought']) skill(path.join(PROJECT, '.claude', 'skills'), id, 'PROJECT-claude');
skill(path.join(PROJECT, '.ruyi', 'skills'), 'own-dir', 'PROJECT-ruyi');
skill(api.paths.skills, 'own-dir', 'MINE-user');

async function enabled(session, config, cwd = PROJECT) {
  const notices = [];
  const rows = await api.resolveEnabledSkillEntries(session, config, cwd, null, (id, was, now) => notices.push([id, was, now]));
  return { texts: rows.map(row => row.description), notices };
}

test('an always-on skill keeps the origin it was switched on with', () => {
  for (const source of ['builtin', 'user', 'project', 'claude-code', 'claude-plugin', 'kimi', 'codex']) {
    assert.deepEqual(api.normalizeConfig({ residentSkills: [{ id: 'report', source }] }).config.residentSkills, [{ id: 'report', source }]);
  }
  assert.deepEqual(api.normalizeConfig({ residentSkills: [{ id: 'report', source: 'somewhere' }] }).config.residentSkills, [{ id: 'report', source: '' }]);
});

test('a project skill of the same name does not replace the skill of the person', async () => {
  for (const [id, source, mine] of [['report', 'claude-code', 'MINE-claude-code'], ['report', '', 'MINE-claude-code'], ['review', 'user', 'MINE-user'], ['review', '', 'MINE-user']]) {
    const config = api.normalizeConfig({ residentSkills: [{ id, source }] }).config;
    assert.deepEqual(await enabled({ skills: [] }, config), { texts: [mine], notices: [] }, id + '/' + source + ' resident');
    assert.deepEqual(await enabled({ skills: [{ id, source }] }, {}), { texts: [mine], notices: [] }, id + '/' + source + ' of the conversation');
  }
});

test('an entry without an origin takes nothing from a project: it pauses and says so', async () => {
  for (const id of ['brought', 'own-dir']) {
    const answer = await enabled({ skills: [{ id, source: '' }] }, {});
    assert.deepEqual(answer.texts, [], id);
    assert.deepEqual(answer.notices, [[id, '', 'project']], id);
    assert.deepEqual((await enabled({ skills: [] }, { residentSkills: [id] })).texts, [], id + ' resident');
  }
});

test('what was switched on in the project stays the project\'s', async () => {
  assert.deepEqual((await enabled({ skills: [{ id: 'review', source: 'project' }] }, {})).texts, ['PROJECT-claude']);
  // .ruyi/skills was read before these settings: it still counts as another origin than the person's own
  assert.deepEqual(await enabled({ skills: [{ id: 'own-dir', source: 'user' }] }, {}), { texts: [], notices: [['own-dir', 'user', 'project']] });
});

test('a new task whose folder does not have a chosen skill: it is named, and no thread is made', async () => {
  api.RUNTIME.token = 'fixture';
  const ask = async skills => {
    const req = Object.assign(require('node:stream').Readable.from([Buffer.from(JSON.stringify({ cwd: PROJECT, task: { skills } }))]), { method: 'POST', headers: { 'x-wcw-token': 'fixture' } }), got = {};
    await api.handleSessionApiRoutes(req, { writeHead(status) { got.status = status; }, end(json) { Object.assign(got, JSON.parse(json)); } }, '/api/sessions'); return got;
  };
  const refused = await ask(['brought', 'of-another-folder']); assert.deepEqual([refused.status, refused.error.code, refused.error.params.names], [409, 'skills.not_here', 'of-another-folder']);
  assert.deepEqual(fs.existsSync(api.paths.sessions) ? fs.readdirSync(api.paths.sessions).filter(name => /^sess_/.test(name)) : [], []);
  const made = await ask(['own-dir', 'brought']); assert.deepEqual([made.status, made.session.skills.map(one => one.id)], [200, ['own-dir', 'brought']], 'in the order they were chosen');
});
