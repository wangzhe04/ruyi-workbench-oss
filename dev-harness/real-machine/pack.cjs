'use strict';
// Makes RuyiCheck-<version>.zip: the check program, its steps, samples made now, the list of the published Ruyi ZIPs (names,
// checksums, files with sizes; --zip once for each, also the previous version), and a node.exe (the one that runs this script, or --node). Neither the ZIP nor node.exe belongs in git.
//   node dev-harness/real-machine/pack.cjs --zip <Ruyi ZIP> [--zip ...] [--out <folder>] [--node <node.exe>] [--version 3.5.0] [--sound-seconds 300]
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { makeSamples } = require('./make-samples.cjs'), zipRead = require('./zip-read.cjs'), { zipWrite } = require('../lib/zip-write.js');

const HERE = __dirname, ROOT = path.join(HERE, '..', '..'), APP = path.join(ROOT, 'ruyi-workbench');
const OWN = ['check.cjs', 'report.cjs', 'collect.cjs', 'zip-read.cjs', 'practice-model.cjs', 'facts.ps1', 'steps.json', '开始验收.cmd', 'README.md'];
// What the check compares an extracted folder with. Kind and version stand in the published name.
function packageList(file) {
  const name = path.basename(file), kind = /full|slim/i.exec(name)?.[0].toLowerCase(), version = /\d+\.\d+\.\d+(?:-(?:preview|rc)\.\d+)?/.exec(name)?.[0];
  if (!kind || !version) throw Error('the name of a Ruyi ZIP holds its version and "full" or "slim": ' + name);
  return { name, kind, version, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), files: zipRead.listOf(file) };
}

function pack({ out = path.join(os.tmpdir(), 'ruyi-check-pack'), node = process.execPath, version, soundSeconds = 300, zips = [] } = {}) {
  const release = version || JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;
  if (!/^\d+\.\d+\.\d+(-(preview|rc)\.\d+)?$/.test(release)) throw Error('version must look like 3.5.0 or 4.0.0-preview.1');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-check-make-'));
  try {
    const samples = path.join(work, 'samples'), made = makeSamples(samples, zipWrite, { soundSeconds });
    if (soundSeconds > 0 && !made.sound) throw Error('the recording could not be spoken: a Chinese voice of Windows is needed (or --sound-seconds 0)');
    const entries = [], add = (name, data) => entries.push({ name: 'RuyiCheck/' + name, data });
    for (const name of OWN) add(name, fs.readFileSync(path.join(HERE, name)));
    add('lib/fake-openai-provider.js', fs.readFileSync(path.join(HERE, '..', 'lib', 'fake-openai-provider.js')));
    for (const name of fs.readdirSync(samples)) add('samples/' + name, fs.readFileSync(path.join(samples, name)));
    add('meta.json', Buffer.from(JSON.stringify({ version: release, packages: zips.map(packageList) }) + '\n'));
    add('node/node.exe', fs.readFileSync(node));
    const license = [path.join(path.dirname(node), 'LICENSE'), path.join(APP, 'runtime', 'node', 'LICENSE')].find(f => fs.existsSync(f));
    add('node/LICENSE', fs.readFileSync(license));
    fs.mkdirSync(out, { recursive: true });
    const file = path.join(out, `RuyiCheck-${release}.zip`), bytes = zipWrite(entries);
    fs.writeFileSync(file, bytes);
    return { file, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, entries: entries.map(e => e.name) };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { pack, OWN };

if (require.main === module) {
  const args = { zips: [] };
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i].replace(/^--/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase());
    if (key === 'zip') args.zips.push(process.argv[i + 1]); else args[key] = process.argv[i + 1];
  }
  if (!args.zips.length) throw Error('name the published Ruyi ZIPs: --zip <file> for each');
  if (args.soundSeconds !== undefined) args.soundSeconds = Number(args.soundSeconds);
  const made = pack(args);
  console.log(`${made.file}\n${made.bytes} bytes, sha256 ${made.sha256}`);
}
