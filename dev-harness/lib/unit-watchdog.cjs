'use strict';
// A unit file that never ends kept the whole run waiting until GitHub cut it off after 40 minutes, and nothing said which
// file it was. Loaded with `node --test --require` into every file's own process: after the limit it names the file and
// what is still open, and ends that process, so the run goes on and the file is reported as failed.
// node's own --test-timeout ends the test but not a process that still has a server open.
const fs = require('node:fs'), path = require('node:path');
const LIMIT_MS = Number(process.env.RUYI_UNIT_LIMIT_MS) || 12 * 60 * 1000;   // the slowest file needs about 4 minutes on GitHub
if (process.env.NODE_TEST_CONTEXT && /\.test\.[cm]?js$/.test(process.argv[1] || '')) setTimeout(() => {
  const open = {};
  for (const kind of process.getActiveResourcesInfo()) open[kind] = (open[kind] || 0) + 1;
  fs.writeSync(2, `UNIT FILE DOES NOT END: ${path.basename(process.argv[1])} after ${Math.round(LIMIT_MS / 1000)} s; still open: ${JSON.stringify(open)}\n`);
  process.exit(1);
}, LIMIT_MS).unref();
