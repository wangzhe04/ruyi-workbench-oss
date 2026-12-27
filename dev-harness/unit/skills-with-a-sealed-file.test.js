'use strict';
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { functionBlock } = require('../lib/source-slice');
const base = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(base, 'ruyi-registry-playbook-unit-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const api = require('../lib/server-internals').loadServerInternals([
  'readConfig', 'writeConfig', 'saveUserPlaybook', 'handleApi', 'paths', 'RUNTIME',
], { withEval: true });
// Only the edited registry helper comes from current source. Its actual readers,
// Playbook store, crypto, filesystem and HTTP route retain their runtime wiring.
const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/12-tool-dispatch.js'), 'utf8');
api.__eval('loadSkillRegistry = (' + functionBlock(source, 'loadSkillRegistry') + ');');
api.__eval('getCapabilities = async () => null;'); // unrelated desktop detection is outside this fixture
const registry = api.__eval('loadSkillRegistry');
const maker = require('../lib/sealed-data-maker');
after(() => {
  assert.equal(path.dirname(root), base);
  fs.rmSync(root, { recursive: true, force: true });
});

test('one own template that 3.1 sealed: the list of skills has all the others, also over GET /api/skills, and the file keeps its bytes', async () => {
  const config = await api.readConfig();
  for (const id of ['registry_private', 'registry_open']) await api.saveUserPlaybook({ id, title: 'fixture ' + id, promptTemplate: 'BODY' });
  const file = path.join(api.paths.playbooks, 'registry_private.json'), listed = async () => (await registry('', config, null)).map(row => row.id).filter(id => id.startsWith('pb:registry')).sort();
  assert.deepEqual(await listed(), ['pb:registry_open', 'pb:registry_private']);
  fs.writeFileSync(file, maker.chunked(fs.readFileSync(file, 'utf8'), { purpose: 'workflow', scopeId: 'user', recordId: 'playbook:' + maker.sha('registry_private.json') })); const before = fs.readFileSync(file);
  assert.deepEqual(await listed(), ['pb:registry_open']);
  const request = { method: 'GET', url: '/api/skills', headers: { host: '127.0.0.1:' + api.RUNTIME.port }, socket: { remoteAddress: '127.0.0.1' } };
  const answer = { writableEnded: false, statusCode: 0, body: '', writeHead(status) { this.statusCode = status; }, end(body) { this.body = String(body); this.writableEnded = true; } };
  await api.handleApi(request, answer, '/api/skills'); assert.equal(answer.statusCode, 200);
  assert.deepEqual(JSON.parse(answer.body).skills.map(row => row.id).filter(id => id.startsWith('pb:registry')), ['pb:registry_open']); assert.ok(fs.readFileSync(file).equals(before));
});

test('a sealed note about where a skill was copied from does not take the skill list away', async () => {
  // The converter opens such notes. One that it could not open, or a skill folder from elsewhere, still has it.
  const dir = path.join(api.paths.skills, 'copied_skill'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: Copied skill\ndescription: x\n---\nbody');
  fs.writeFileSync(path.join(dir, '.ruyi-import.json'), maker.chunked('{"schema":1}', { purpose: 'backup', scopeId: 'skills', recordId: 'skill-import:copied_skill' }));
  const rows = await registry('', await api.readConfig(), null), row = rows.find(item => /copied_skill$/.test(item.id));
  assert.ok(row, JSON.stringify(rows.map(item => item.id))); assert.equal(row.copiedFrom ?? null, null);
});
