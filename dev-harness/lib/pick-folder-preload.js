'use strict';
// Preload for a server under test (NODE_OPTIONS=--require): the person who picks a folder in the window of Windows. Ruyi opens that window with
// powershell.exe and the title in RUYI_PICK_TITLE (04 pickFolder); here nothing opens. RUYI_TEST_PICK_FILE names a JSON file of the test:
//   { "pick": "C:\\..." }  this folder was picked   { "pick": null }  the window was closed   { "pick": ..., "wait": ms }  after a while
// and every window that would have opened is written to <that file>.log, one JSON line { title, initial }. Without the variable nothing is changed.
const cp = require('child_process'), fs = require('fs'), file = process.env.RUYI_TEST_PICK_FILE;
if (file) {
  const real = cp.spawn;
  cp.spawn = function spawn(command, args, options) {
    const env = options?.env || {};
    if (env.RUYI_PICK_TITLE === undefined) return real.apply(this, arguments);
    fs.appendFileSync(file + '.log', JSON.stringify({ title: env.RUYI_PICK_TITLE, initial: env.RUYI_PICK_INITIAL || '' }) + '\n');
    const { pick, wait = 0 } = JSON.parse(fs.readFileSync(file, 'utf8')), says = !pick ? 'CANCEL' : Buffer.from(args.at(-1), 'base64').toString('utf16le').includes('FOS_ALLOWMULTISELECT') ? 'MULTI\t' + JSON.stringify([pick].flat()) : 'OK\t' + pick;
    return real.call(this, process.execPath, ['-e', `setTimeout(() => process.stdout.write(${JSON.stringify(says)} + '\\n'), ${wait})`], { ...options, env: { ...env, NODE_OPTIONS: '' } });
  };
}
