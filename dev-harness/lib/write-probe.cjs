'use strict';
// Preloaded into a program under test (node --require). Records every call that would write below the folders of RUYI_PROBE_ROOTS,
// also one whose error is swallowed, as a line in RUYI_PROBE_LOG. A look at the folders before and after cannot show such a try.
// Two more things a test needs: `cmd /c start` opens no browser but is recorded, and a wait of ten minutes takes RUYI_PROBE_IDLE ms.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const LOG = process.env.RUYI_PROBE_LOG, roots = JSON.parse(process.env.RUYI_PROBE_ROOTS || '[]').map(dir => path.resolve(dir).toLowerCase()), append = fs.appendFileSync;
const note = (kind, target) => append(LOG, JSON.stringify([kind, String(target), String(Error().stack).split('\n').slice(3, 7).map(line => line.trim()).join(' < ')]) + '\n');
const inside = target => { let file; try { file = target instanceof URL ? require('node:url').fileURLToPath(target) : Buffer.isBuffer(target) ? target.toString() : target; } catch { return false; } if (typeof file !== 'string') return false; const full = path.resolve(file.replace(/^\\\\\?\\/, '')).toLowerCase(); return roots.some(dir => full === dir || full.startsWith(dir + path.sep)); };
const writes = flags => typeof flags === 'number' ? (flags & 3) !== 0 || (flags & fs.constants.O_CREAT) !== 0 : /[wa+]/.test(String(flags ?? 'r'));
// name -> which arguments are paths that the call changes; 'open' asks for the flags.
const CALLS = { writeFile: [0], appendFile: [0], mkdir: [0], mkdtemp: [0], rename: [0, 1], unlink: [0], rm: [0], rmdir: [0], copyFile: [1], cp: [1], symlink: [1], link: [0, 1], truncate: [0], utimes: [0], lutimes: [0], chmod: [0], chown: [0] };
for (const api of [fs, fs.promises]) {
  for (const [name, places] of Object.entries(CALLS)) for (const full of api === fs ? [name, name + 'Sync'] : [name]) {
    const real = api[full]; if (typeof real !== 'function') continue;
    api[full] = Object.assign(function (...args) { for (const n of places) if (inside(args[n])) note(full, args[n]); return real.apply(this, args); }, real);
  }
  for (const full of api === fs ? ['open', 'openSync'] : ['open']) { const real = api[full]; api[full] = Object.assign(function (...args) { if (inside(args[0]) && writes(typeof args[1] === 'function' ? 'r' : args[1])) note(full + ' ' + args[1], args[0]); return real.apply(this, args); }, real); }
}
const stream = fs.createWriteStream; fs.createWriteStream = function (file, ...rest) { if (inside(file)) note('createWriteStream', file); return stream.call(this, file, ...rest); };
const spawn = cp.spawn; cp.spawn = function (command, args, ...rest) { if (/(?:^|[\\/])cmd(?:\.exe)?$/i.test(String(command)) && Array.isArray(args) && args.includes('start')) { note('opens', args.at(-1)); return spawn.call(this, process.execPath, ['-e', '0'], ...rest); } return spawn.call(this, command, args, ...rest); };
const later = global.setTimeout; if (process.env.RUYI_PROBE_IDLE) global.setTimeout = Object.assign((work, ms, ...rest) => later(work, ms === 600000 ? Number(process.env.RUYI_PROBE_IDLE) : ms, ...rest), later);
require('node:module').syncBuiltinESMExports();
