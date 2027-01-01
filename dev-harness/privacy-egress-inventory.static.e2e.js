#!/usr/bin/env node
'use strict';
// The list of what leaves this computer (docs/architecture/privacy-egress-inventory.{json,md}) is the one of the code as it is:
// every connection is described in lib/egress-places.js, nothing described is gone, and both files are the ones the generator writes.
// Red? Read the call it names, say in lib/egress-places.js who gets what and when, then: node dev-harness/egress-inventory.js
const fs = require('fs');
const { createRunner } = require('./lib/harness.js');
const { places, compute, callsIn, json, markdown, JSON_PATH, MD_PATH } = require('./egress-inventory.js');
const { RECEIVERS } = require('./lib/egress-places.js');

const runner = createRunner('PRIVACY EGRESS INVENTORY'), { ok } = runner;
const found = places(), { list, problems } = compute(found), read = file => { try { return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'); } catch { return ''; } };

ok(found.length > 80, `the source is read: ${found.length} places that open a connection or lead to one`);
for (const problem of problems) ok(false, problem);
ok(!problems.length, 'every place is described, and nothing that is described is gone');
ok(read(JSON_PATH) === json(list), 'privacy-egress-inventory.json is the one of the code (else: node dev-harness/egress-inventory.js)');
ok(read(MD_PATH) === markdown(list), 'privacy-egress-inventory.md is the one of the code (else: node dev-harness/egress-inventory.js)');

// What it must see. The older scanner lost the two that are marked.
const has = (file, place) => found.some(one => one.place === `ruyi-workbench/app/src/${file}#${place}`);
ok(has('04h-provider-http.js', 'providerFetch#fetch') && has('07-autonomy.js', 'openAiStreamOnce#providerModelPostOnce'), 'the turn of a conversation (*)');
ok(has('13b-api-domain-routes.js', 'audioStreamUpstream#sendRecording'), 'a recording on its way to recognition (*)');
ok(has('13cf-talk-line.js', 'openLine#WebSocket'), 'the fast answer service of live talk');
ok(has('04-permission-runtime.js', '_request#request') && has('11-native-tools.js', 'openHttpRequest#request'), 'MCP servers with an address, and websites');

// A new one turns it red, in the ways people write it.
const calls = (source, file = 'x.js') => callsIn(file, source).join(' ');
for (const [what, source, expected, file] of [
  ['fetch', 'async function send() { return fetch(there, { body }); }', 'send#fetch'],
  ['fetch in a choice', 'function send() { return quick ? fetch(a) : other(b); }', 'send#fetch'],
  ['fetch after a template and a pattern', '#!/usr/bin/env node\nconst a = `${b ? `"` : "\'"}`; function f() { return /["\'`]/.test(y); }\nconst go = () => { fetch(z); };', 'go#fetch'],
  ['that a file was not read to its end', 'function f() { if (x) /["\'`]/.test(y); }\nconst go = () => { fetch(z); };', '#cannot be read'],
  ['fetch that is handed on', 'const send = { by: fetch };', '#fetch'],
  ['a socket', 'function line() { return new WebSocket(there); }', 'line#WebSocket'],
  ['a module', "const h = require('node:https'); function ask() { h.request(there); h.get(there); }", 'ask#request ask#get'],
  ['a choice of modules', "function ask() { const lib = safe ? require('https') : require('http'); lib.request(there); }", 'ask#request'],
  ['a part of a module', "import { connect as open } from 'node:net'; import { lookup } from 'dns'; function ask() { lookup(name); }", 'ask#lookup'],
  ['a helper of Ruyi', 'function ask() { return providerFixCompletion(provider, model, messages); }', 'ask#providerFixCompletion'],
  ['a helper of Ruyi that is handed on', 'function make() { return run({ getAsset: httpGetGuarded, url }); }', 'make#httpGetGuarded'],
  ['a helper in a choice', 'function make() { return load(ok ? httpGetGuarded : local); }', 'make#httpGetGuarded'],
  ['a helper inside a function that is exported', 'module.exports = { run() { return load({ getAsset: httpGetGuarded }); } };', 'run#httpGetGuarded'],
  ['a helper in an arrow that is exported', 'module.exports = { run: () => ok ? httpGetGuarded : local };', '#httpGetGuarded'],
  ['Python', 'def ask(url):\n    """urlopen() is not used"""\n    # urlopen(url)\n    return urllib.request.urlopen(url)\n', 'ask#urlopen', 'x.py'],
  ['C#', 'var client = new HttpClient();', '#HttpClient', 'x.cs'],
  ['PowerShell', 'Invoke-WebRequest -Uri $url -OutFile $file', '#Invoke-WebRequest', 'x.ps1'],
]) ok(calls(source, file) === expected, `seen: ${what}${calls(source, file) === expected ? '' : ' -> ' + calls(source, file)}`);
ok(calls("// fetch(a)\nconst s = 'fetch(b)'; function fetch(c) { return map.get(c); } locks.request(d); typeof fetch === 'function'; module.exports = { a, httpGetGuarded, b: { providerFetch } };") === '', 'not seen: a comment, a text, a function of that name, a map, what a file exports');
ok(has('12-tool-dispatch.js', 'media_generate#httpGetGuarded'), 'the finished picture, video or sound, fetched by a function that is handed on');

const more = [...found, { place: 'ruyi-workbench/app/src/13cf-talk-line.js#elsewhere#fetch', calls: 1 }];
ok(compute(more).problems.join() === 'nobody has said who gets this: ruyi-workbench/app/src/13cf-talk-line.js#elsewhere#fetch', 'a place that nobody has described is a problem');
ok(compute(found.filter(one => !one.place.endsWith('#WebSocket'))).problems.some(one => one.startsWith('described, but not in the code any more:')), 'a description without a place is a problem');
ok(json(compute(found.map(one => (one.place.endsWith('#WebSocket') ? { ...one, calls: 2 } : one))).list) !== json(list), 'a second call in the same function makes the list old');
ok(RECEIVERS.filter(one => one.leaves).every(one => one.sends.every(send => send.when)) && /^## It leaves this computer$/m.test(markdown(list)), 'for everything that leaves it says when');
runner.done();
