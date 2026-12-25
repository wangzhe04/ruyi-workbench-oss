'use strict';
// Test only (node --require): the end of a turn takes as long as the test wants. While the file named by RUYI_TEST_HOLD_TURN_END
// exists, whoever asks what the turn did to the files waits (10b-turn-end.js does that before it writes the answer down). On a
// slow disk or in a large folder this takes that long by itself.
const fs = require('fs'), held = process.env.RUYI_TEST_HOLD_TURN_END;
if (held) for (const name of ['readFile', 'open', 'readdir', 'stat', 'lstat']) {
  const real = fs.promises[name];
  fs.promises[name] = async function (file, ...rest) {
    if (/journal|checkpoints/i.test(String(file))) while (fs.existsSync(held)) await new Promise(go => setTimeout(go, 20));
    return real.call(this, file, ...rest);
  };
}
