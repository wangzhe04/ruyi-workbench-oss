'use strict';
// The user, 2026-12-31: how many services, connectors, roles, skills and folders somebody has is not the program's business.
// Until then the 21st service, the 11th connector, the 33rd role and the 65th folder were gone after the next save, without a word.
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), os = require('node:os');
const { normalizeConfig } = require(path.join(__dirname, '../../ruyi-workbench/app/server.js'));

const many = (n, row) => Array.from({ length: n }, (_, i) => row(i));

test('what somebody saved is all there after the configuration is read again', () => {
  const root = os.tmpdir(), raw = {
    providers: many(60, i => ({ id: 'service-' + i, label: 'Service ' + i, baseUrl: `https://s${i}.example/v1`, apiKey: 'k' + i, models: [{ id: 'm' + i }] })),
    externalMcpServers: many(40, i => ({ id: 'connector-' + i, label: 'c' + i, command: 'python', args: ['-V'] })),
    agentRoleOverrides: many(50, i => ({ id: 'role-' + i, label: 'r' + i, prompt: 'x' })),
    residentSkills: many(30, i => ({ id: 'skill-' + i, source: 'user' })),
    workspaces: many(150, i => ({ path: path.join(root, 'w' + i) })),
    additionalDirectories: many(45, i => path.join(root, 'd' + i)),
    dismissedMcpIds: many(120, i => 'gone-' + i),
  };
  let config = structuredClone(raw);
  for (let round = 0; round < 2; round++) { const read = normalizeConfig(config); config = structuredClone(read.config || read); }
  for (const [key, rows] of Object.entries(raw)) assert.equal(config[key].length, rows.length, key);
  assert.equal(config.providers[59].apiKey, 'k59', 'the last key, too');
});
