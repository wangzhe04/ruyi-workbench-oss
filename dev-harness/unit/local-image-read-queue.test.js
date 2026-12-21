'use strict';
// Several sessions read attachments at once: two whole files in memory at most, a third reader waits instead of failing.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const home = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'ruyi-image-queue-'));
process.env.RUYI_HOME = path.join(home, 'ruyi');
const { loadServerInternals } = require('../lib/server-internals');
const { MediaImageHooks: hooks } = loadServerInternals(['MediaImageHooks']);
after(() => fs.rmSync(home, { recursive: true, force: true }));

test('a third local image read waits for a free slot and can be cancelled while it waits', async () => {
  const file = path.join(home, 'a.png');
  fs.writeFileSync(file, 'picture');
  let open = 0, most = 0, release;
  const gate = new Promise(done => { release = done; });
  const read = signal => hooks.readLocalMediaFile(file, signal, async bytes => {
    most = Math.max(most, ++open); await gate; open -= 1; return bytes.toString();
  });
  const stop = new AbortController();
  const reads = [read(), read(), read(), read()], cancelled = read(stop.signal);
  const refused = assert.rejects(cancelled, error => /cancelled/.test(error.code));
  await new Promise(done => setTimeout(done, 80)); stop.abort(); await refused;
  assert.equal(open, 2); release();
  assert.deepEqual(await Promise.all(reads), Array(4).fill('picture'));
  assert.equal(most, 2);
});
