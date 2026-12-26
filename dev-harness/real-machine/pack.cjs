'use strict';
// Makes RuyiCheck-<version>.zip: the check program, its steps, samples made now, the table of codes read from the source,
// and a node.exe (the one that runs this script, or --node). Neither the ZIP nor node.exe belongs in git.
//   node dev-harness/real-machine/pack.cjs [--out <folder>] [--node <node.exe>] [--version 3.5.0] [--sound-seconds 300]
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { makeSamples } = require('./make-samples.cjs');

const HERE = __dirname, ROOT = path.join(HERE, '..', '..'), APP = path.join(ROOT, 'ruyi-workbench');
const OWN = ['check.cjs', 'report.cjs', 'collect.cjs', 'zip-read.cjs', 'practice-model.cjs', 'facts.ps1', 'steps.json', '开始验收.cmd', 'README.md'];
// Components that the toolbox and the motion engine register under these names; any other name is recorded as "other".
const COMPONENTS = ['asr-shim', 'asr-stream', 'audio-notes', 'scan-text', 'voice', 'ruyi-motion', 'motion-engine', 'kimodo', 'motion-reference'];
// The state words of a component are read from the module that sets them.
const STATE_SOURCE = '04f-toolbox-services.js';

// The table of codes: every error code, health id and state word that stands in the source of the server.
function buildCodes(source = path.join(APP, 'app', 'src')) {
  const codes = new Set(COMPONENTS);
  const add = (text, shape) => { for (const m of text.matchAll(shape)) codes.add(m[1]); };
  for (const file of fs.readdirSync(source).filter(n => n.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(source, file), 'utf8');
    add(text, /\bapiFailure\(\s*'([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)'/g);
    add(text, /\bcode:\s*'([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+|[A-Z][A-Z0-9_]{2,40})'/g);
    add(text, /\bpush\('([a-z]+(?:-[a-z]+)+)',/g);
    if (file === STATE_SOURCE) for (const [line] of text.matchAll(/\bstate(?:\s*=(?!=)|\s*:)[^;\n]*/g)) add(line, /'([a-z]+)'/g);
  }
  return [...codes].sort();
}

function pack({ out = path.join(os.tmpdir(), 'ruyi-check-pack'), node = process.execPath, version, soundSeconds = 300 } = {}) {
  const release = version || JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;
  if (!/^\d+\.\d+\.\d+$/.test(release)) throw Error('version must look like 3.5.0');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-check-make-')), saved = process.env.RUYI_HOME;
  try {
    // The ZIP is written by the writer of the server; loading it must not touch the data of this user.
    process.env.RUYI_HOME = path.join(work, 'home');
    const { zipWrite } = require('../lib/server-internals').loadServerInternals(['zipWrite']);
    const samples = path.join(work, 'samples'), made = makeSamples(samples, zipWrite, { soundSeconds });
    if (soundSeconds > 0 && !made.sound) throw Error('the recording could not be spoken: a Chinese voice of Windows is needed (or --sound-seconds 0)');
    const entries = [], add = (name, data) => entries.push({ name: 'RuyiCheck/' + name, data });
    for (const name of OWN) add(name, fs.readFileSync(path.join(HERE, name)));
    add('lib/fake-openai-provider.js', fs.readFileSync(path.join(HERE, '..', 'lib', 'fake-openai-provider.js')));
    for (const name of fs.readdirSync(samples)) add('samples/' + name, fs.readFileSync(path.join(samples, name)));
    add('meta.json', Buffer.from(JSON.stringify({ version: release }) + '\n'));
    add('codes.json', Buffer.from(JSON.stringify(buildCodes()) + '\n'));
    add('node/node.exe', fs.readFileSync(node));
    const license = [path.join(path.dirname(node), 'LICENSE'), path.join(APP, 'runtime', 'node', 'LICENSE')].find(f => fs.existsSync(f));
    add('node/LICENSE', fs.readFileSync(license));
    fs.mkdirSync(out, { recursive: true });
    const file = path.join(out, `RuyiCheck-${release}.zip`), bytes = zipWrite(entries);
    fs.writeFileSync(file, bytes);
    return { file, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, entries: entries.map(e => e.name) };
  } finally {
    if (saved === undefined) delete process.env.RUYI_HOME; else process.env.RUYI_HOME = saved;
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { pack, buildCodes, OWN };

if (require.main === module) {
  const args = {};
  for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase())] = process.argv[i + 1];
  if (args.soundSeconds !== undefined) args.soundSeconds = Number(args.soundSeconds);
  const made = pack(args);
  console.log(`${made.file}\n${made.bytes} bytes, sha256 ${made.sha256}`);
}
