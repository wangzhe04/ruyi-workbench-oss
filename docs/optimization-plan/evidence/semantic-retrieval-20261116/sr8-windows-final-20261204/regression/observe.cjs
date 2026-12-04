'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const diagnostics = require('node:diagnostics_channel');

const directory = process.env.SR8_CAPTURE;
if (!directory) throw Error('Missing SR8 capture directory');
delete process.env.SR8_CAPTURE;
const plan = JSON.parse(fs.readFileSync(path.join(directory, 'plan.json'), 'utf8'));
const allowed = new Set(plan.selected);
const iterations = new Map();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

diagnostics.subscribe('child_process', ({ process: child }) => {
  child.once('spawn', () => {
    const last = child.spawnargs.at(-1);
    const name = path.basename(last || '');
    if (!allowed.has(name) || path.resolve(last) !== path.resolve('dev-harness', name)) return;
    const attempt = (iterations.get(name) || 0) + 1;
    iterations.set(name, attempt);
    const started = new Date().toISOString();
    const streams = {};
    for (const key of ['stdout', 'stderr']) {
      const state = streams[key] = { blocks: [], ended: false };
      child[key].on('data', bytes => state.blocks.push(bytes));
      child[key].once('end', () => { state.ended = true; });
    }
    child.once('close', (code, signal) => {
      const row = { file: name, attempt, started, finished: new Date().toISOString(), code, signal, streams: {} };
      for (const [key, state] of Object.entries(streams)) {
        const bytes = Buffer.concat(state.blocks);
        const filename = name + '.' + attempt + '.' + key;
        fs.writeFileSync(path.join(directory, filename), bytes, { flag: 'wx' });
        const lines = bytes.toString('utf8').split(/\r?\n/);
        const skips = lines.filter(line => /^\s*(?:\[SKIP\]|SKIP\b)/i.test(line)).length;
        const mentions = lines.filter(line => /\bskip(?:ped)?\b|跳过/i.test(line)).length;
        row.streams[key] = { bytes: bytes.length, sha256: sha(bytes), end: state.ended,
          skipLines: skips, skipMentionLinesForReview: mentions, file: filename };
      }
      fs.appendFileSync(path.join(directory, 'children.ndjson'), JSON.stringify(row) + '\n');
    });
  });
});
