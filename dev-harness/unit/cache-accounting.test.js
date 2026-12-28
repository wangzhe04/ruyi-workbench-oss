'use strict';
// What the provider read from its cache is booked at the cache price, whatever shape its report has. Three relays' shapes used to be booked at the
// full price: the hits in an earlier frame only, a placeholder zero beside the real number, a summary whose output was not counted.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-cache-accounting-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['flushWorkbenchLogs', 'PROVIDER_WIRE_PROTOCOLS'], { withEval: true });
after(async () => { await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const hits = app.__eval('cachedInputTokensFromUsage'), cost = app.__eval('computeProviderCost');

test('without a cache price the hits cost what this model takes for input, not what another one takes', () => {
  const provider = { model: 'big', pricing: { inputPerM: 10, outputPerM: 0, currency: 'USD', models: [{ model: 'small', inputPerM: 2 }, { model: 'exact', inputPerM: 2, cachedInputPerM: 0 }] } };
  const paid = (model, cached, more) => cost({ ...provider, pricing: { ...provider.pricing, ...more } }, 1e6, 0, cached, model).cost;
  assert.deepEqual([paid('small', 0), paid('small', 1e6)], [2, 2], 'a cached request used to look five times as dear as one that was not');
  assert.deepEqual([paid('big', 1e6), paid('exact', 1e6)], [10, 0], 'a price of zero is a price');
  assert.deepEqual([paid('small', 1e6, { cachedInputPerM: 1 }), paid('exact', 1e6, { cachedInputPerM: 1 })], [1, 0]);
});

test('a placeholder zero does not hide the hits that stand beside it', () => {
  assert.equal(hits({ prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 0 }, prompt_cache_hit_tokens: 90 }), 90);
  assert.equal(hits({ prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 0 } }, null), 0, 'a zero alone is a zero');
  assert.equal(hits({ prompt_tokens: 100, prompt_tokens_details: { cached_tokens: null } }, null), null);
  assert.equal(hits({ prompt_tokens: 100 }, null), null);
});

const run = (style, frames) => { const booked = []; const stream = app.PROVIDER_WIRE_PROTOCOLS[style].createStreamDecoder({ onEvent() {}, markUsage: u => booked.push(u) });
  for (const frame of frames) stream.feed(frame); stream.finish(); return booked; };
const feeds = {
  chat: usages => usages.map((usage, i) => ({ id: 'c', choices: i ? [] : [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }], usage })),
  responses: usages => usages.map((usage, i) => (i === usages.length - 1 ? { type: 'response.completed', response: { id: 'r', status: 'completed', output: [], usage } } : { type: 'response.in_progress', usage })),
};
for (const style of ['chat', 'responses']) test(`${style}: hits reported on the way are kept when the last frame has only the totals`, () => {
  const names = style === 'chat' ? ['prompt_tokens', 'completion_tokens', 'prompt_tokens_details'] : ['input_tokens', 'output_tokens', 'input_tokens_details'];
  const usage = (input, output, cached) => ({ [names[0]]: input, [names[1]]: output, ...(cached == null ? {} : { [names[2]]: { cached_tokens: cached } }) });
  const last = (...usages) => { const booked = run(style, feeds[style](usages)); assert.equal(booked.length, 1, 'one request is booked once'); return [booked[0][names[0]], booked[0][names[1]], hits(booked[0], null)]; };
  assert.deepEqual(last(usage(100, 1, 90), usage(100, 20)), [100, 20, 90]);
  assert.deepEqual(last(usage(100, 1, 90), usage(100, 20, 0)), [100, 20, 0], 'the last word counts, also a zero');
  assert.deepEqual(last(usage(100, 1), usage(100, 20)), [100, 20, null], 'nothing is made up');
});

test('a summary whose output had to be estimated keeps its real hits', async () => {
  const provider = { id: 'p', model: 'm', pricing: { inputPerM: 2, cachedInputPerM: 0.2, outputPerM: 0, currency: 'USD' } };
  const book = async usage => { app.__eval('recordCompactUsage')({ id: 's1', turnSeq: 1 }, provider, { ok: true, summary: 'short', model: 'm', usage, promptTokensEst: 50 }); await app.__eval('usageLedgerChain');
    const dir = app.__eval('paths.usage'), rows = fs.readdirSync(dir).flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n')).map(l => JSON.parse(l)); fs.rmSync(dir, { recursive: true }); return rows[0]; };
  const row = await book({ prompt_tokens: 100000, prompt_tokens_details: { cached_tokens: 90000 } });
  assert.deepEqual([row.inTok, row.cachedInTok, row.estimated, Number(row.cost.toFixed(4))], [100000, 90000, true, 0.038]);
  assert.equal((await book({ completion_tokens: 5, prompt_tokens_details: { cached_tokens: 90000 } })).cachedInTok, 0, 'without a real input there are no hits to set off');
});
