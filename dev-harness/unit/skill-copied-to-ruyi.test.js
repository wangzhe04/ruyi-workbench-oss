'use strict';
// 165 point 108: a skill of Claude Code is on in a thread. "Copy to Ruyi" in the migration center switched it off there: the library went on to show
// "on", and the model no longer got it, because its origin was another one now.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-skill-copied-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, desktopMcp: { enabled: false, autodetect: false } }));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['paths', 'readConfig', 'resolveEnabledSkillEntries', 'readEnabledSkill', 'SKILL_IMPORT_RECORD', 'skillImportRecordStore']);
const write = (dir, words) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: tables\ndescription: makes tables\n---\n${words}`); };

test('108: the copy in Ruyi stands for the skill it was made of, and for no other', async () => {
  const session = { id: 'sess_x', cwd: root, skills: [{ id: 'tables', source: 'claude-code' }] }, config = await app.readConfig(), theirs = path.join(os.homedir(), '.claude', 'skills', 'tables'), ours = path.join(app.paths.skills, 'tables');
  const given = async () => { const refused = [], rows = await app.resolveEnabledSkillEntries(session, config, root, {}, (...why) => refused.push(why)); const read = await app.readEnabledSkill({ id: 'tables' }, { session, config, workingDir: root }); return [rows.map(row => row.source).join(), refused.length, read.ok, String(read.content || read.body || '').includes('three columns')]; };
  write(theirs, 'three columns'); assert.deepEqual((await given()).slice(0, 3), ['claude-code', 0, true]);
  write(ours, 'three columns'); await app.skillImportRecordStore(ours).write(JSON.stringify({ schema: 1, source: 'claude-code', plugin: '', importedAt: '2026-12-27T00:00:00.000Z' }));
  assert.deepEqual((await given()).slice(0, 3), ['user', 0, true], 'copied: still on');
  await app.skillImportRecordStore(ours).write(JSON.stringify({ schema: 1, source: 'codex', plugin: '', importedAt: '2026-12-27T00:00:00.000Z' }));
  assert.deepEqual((await given()).slice(0, 3), ['', 1, false], 'a skill of the same name from somewhere else does not take its place');
});
