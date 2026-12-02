'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

if (process.argv.length !== 5) throw Error('Usage: node run.cjs <repository> <extracted-Slim> <new-output-directory>');
const repo = fs.realpathSync(process.argv[2]);
const pkg = fs.realpathSync(process.argv[3]);
const out = path.resolve(process.argv[4]);
const scenario = path.resolve(__dirname, '../budget-diagnostic/package-probe.cjs');
const fixtures = path.resolve(__dirname, '../budget-diagnostic/meaning-fixtures.json');
const source = fs.readFileSync(scenario, 'utf8');
const digest = value => createHash('sha256').update(value).digest('hex');
assert.equal(digest(source), 'e7589c4076136d0cc2a4bb0bf52e6c365e5cf7af244abc2fee9b5e327bf691d2');
const first = JSON.parse(fs.readFileSync(path.join(__dirname, 'package-observations.json'), 'utf8'));
assert.equal(digest(fs.readFileSync(fixtures)), first.fixedFixtureSha256);
assert.equal(digest(fs.readFileSync(path.join(pkg, 'app/server.js'))), first.serverSha256);
assert.equal(digest(fs.readFileSync(path.join(pkg, 'resources/gemma2/portable-lock.json'))), first.portableLockSha256);
const bundledNode = path.join(pkg, 'runtime/node/node.exe');
if (process.execPath.toLowerCase() !== bundledNode.toLowerCase()) {
  const replay = spawnSync(bundledNode, process.argv.slice(1), {stdio:'inherit', windowsHide:true});
  if (replay.error) throw replay.error;
  process.exit(replay.status ?? 1);
}
// The scenario keeps its executable path and receipts, but dispatches this run through Node to allow counters.
const previous = "cp.spawn(path.join(WB,'Ruyi.exe'), ['serve', '--port', String(WP)]";
assert.equal(source.split(previous).length, 2);
const instrumented = source.replace(previous,
  "cp.spawn(path.join(WB,'runtime/node/node.exe'), [" + JSON.stringify(path.join(__dirname,'launch.cjs')) +
  ",path.join(WB,'app/server.js'),'serve','--port',String(WP)]");
fs.mkdirSync(out);
process.env.SR4_PROFILE_OUTPUT = out;
process.argv = [process.execPath, scenario, repo, pkg, path.join(out, 'package-observations.json'), fixtures];
const mod = new Module(scenario, module);
mod.filename = scenario;
mod.paths = Module._nodeModulePaths(path.dirname(scenario));
mod._compile(instrumented, scenario);
