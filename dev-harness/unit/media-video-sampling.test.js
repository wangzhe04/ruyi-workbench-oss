'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const visual = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/04-visual-pipeline.js'), 'utf8');
const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/11d-media-inspection.js'), 'utf8');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2j0EAAAAASUVORK5CYII=';
const load = runLocalMediaHelper => new Function('require', 'MediaImageHooks', visual + '\n' + source + '\nreturn MediaInspection;')(
  require, { runLocalMediaHelper });
const media = Buffer.from('synthetic source bytes');

const adaptive = { as: 'image', videoMode: 'adaptive', frameCount: 3, protectedVideo: true,
  priorityRanges: [{ startMs: 99, endMs: 101 }, { startMs: 101, endMs: 200 }] };
const adaptiveOutput = () => ({ ok: true, indexedCount: 6, lastTimestampUs: 250000,
  metadata: { width: 32, height: 32, estimatedFps: 40, title: 'secret' },
  frames: [
    { frameIndex: 0, timestampUs: 0, changePermille: 0, reason: 'context', png, label: 'secret' },
    { frameIndex: 1, timestampUs: 100000, changePermille: 26, reason: 'priority', png },
    { frameIndex: 4, timestampUs: 200000, changePermille: 148, reason: 'change', png },
  ] });

test('adaptive coverage follows delivered VFR timestamps and ignores decoder prose', async () => {
  const api = load(async (_, argv) => {
    assert.deepEqual(JSON.parse(argv[1]), { count: 3, encoding: 'png', priorityRanges: [[99,101],[101,200]] });
    return adaptiveOutput();
  });
  const value = await api.videoFrames('secret.avi', adaptive, undefined, media);
  assert.deepEqual(value.rlink.frameIndices, [0,1,4]);
  assert.deepEqual(value.coverage.sampledSeconds, [0,0.1,0.2]);
  assert.deepEqual(value.rlink.priorityCoverage.map(r => r.sampledFrames), [[1],[]]);
  assert.equal(value.coverage.missedPriorityCount, 1);
  assert.equal(value.coverage.fullVideo, false);
  assert.equal(value.coverage.audioIncluded, false);
  assert.equal(value.rlink.sourceSha256, undefined);
  assert.doesNotMatch(JSON.stringify(value), /secret/);
});

test('adaptive requests must be explicitly visual, disjoint from other modes and inside the budget', async () => {
  const api = load(() => assert.fail('invalid adaptive request reached decoder'));
  for (const patch of [
    { as: undefined }, { as: 'auto' }, { includeImages: false }, { includeTrackInfo: true }, { subtitleStream: 0 },
    { videoMode: 'overview' }, { videoMode: 'frames' }, { videoMode: 'native' }, { startSeconds: 0 }, { intervalSeconds: 1 },
    { frameCount: 5 }, { firstFrame: 0 }, { endFrame: 4 }, { overviewCount: 1 },
    { priorityRanges: null }, { priorityRanges: 'text' }, { priorityRanges: [null] },
    { priorityRanges: Array(9).fill({ startMs: 0, endMs: 2 }) },
    ...[{ startMs: 1, endMs: 1 }, { startMs: -1, endMs: 40 }, { startMs: '1', endMs: 4 },
      { startMs: 0, endMs: 86400001 }, { startMs: 0, endMs: 5, secret: 'private' }].map(item => ({ priorityRanges: [item] })),
  ]) {
    const result = await api.videoFrames('clip.mp4', { ...adaptive, ...patch }, undefined, media);
    assert.equal(result.code, 'video_options_invalid', JSON.stringify(patch));
  }
});

test('adaptive response rejects forged priority, bounds, ordering and content scores', async () => {
  for (const mutate of [
    r => { r.indexedCount = 6001; }, r => { r.lastTimestampUs = 130000; }, r => { r.frames[0].png = media.toString('base64'); },
    r => { r.frames[0].reason = 'secret'; }, r => { r.frames[0].changePermille = 1; }, r => { r.frames[2].changePermille = 1; },
    r => { r.frames[1].timestampUs = 20000; }, r => { r.frames[2].frameIndex = 5; }, r => { r.frames[2].timestampUs = 100000; },
    r => { r.frames.reverse(); }, r => { r.frames.push(r.frames[1]); }, r => { r.frames[1].changePermille = 1001; },
  ]) {
    const api = load(async () => { const r = adaptiveOutput(); mutate(r); return r; });
    const result = await api.videoFrames('test.avi', adaptive, undefined, media);
    assert.equal(result.code, 'video_decode_failed');
    assert.equal(result.images, undefined);
  }
});

test('video sampling sends one bounded byte snapshot and fixed local decoder options', async () => {
  const api = load(async (helper, argv, input, limits) => {
    assert.equal(helper, 'native-video-read.py');
    assert.deepEqual(argv, ['mov', '[500,1250,2000]']);
    assert.equal(input, media);
    assert.equal(limits.timeoutMs, 30000);
    assert.equal(limits.maxBytes, 18 * 1024 * 1024);
    assert.equal(limits.env.OPENCV_FFMPEG_CAPTURE_OPTIONS,
      'protocol_whitelist;ruyi-no-external-io|format_whitelist;mov|input_format;mov|max_pixels;8294400|enable_drefs;0|use_absolute_path;0');
    return { ok: true, frames: [{ requestedMs: 500, timestampMs: 625, png, title: 'raw metadata' },
      { requestedMs: 1250, timestampMs: 1250, png }], audio: 'raw audio' };
  });
  const result = await api.videoFrames('C:\\temp\\private-video.MP4', { startSeconds: 0.5, intervalSeconds: 0.75 }, undefined, media);
  assert.deepEqual(result.coverage, { requestedSeconds: [0.5, 1.25, 2], sampledSeconds: [0.625, 1.25], missedSeconds: [2],
    fullVideo: false, audioIncluded: false, subtitlesIncluded: false, containerMetadataIncluded: false });
  assert.deepEqual(result.images, [{ name: 'frame-1.png', mimeType: 'image/png', data: png },
    { name: 'frame-2.png', mimeType: 'image/png', data: png }]);
  assert.doesNotMatch(JSON.stringify(result), /private-video|raw metadata|raw audio|synthetic source bytes/);
  // Outside privacy mode a seek-based read carries the source hash, like adaptive and exact reads,
  // so a HyperLink timeline window can be checked against the layer's registered sha256.
  assert.deepEqual(result.rlink, { schema: 'ruyi.hyperlink.v1', profile: 'video', type: 'video.stills', strategy: 'window',
    sourceSha256: require('node:crypto').createHash('sha256').update(media).digest('hex') });
});

test('seek-based overview stills carry the source hash only outside privacy mode and only with stills', async () => {
  // Overview stills outside privacy mode are JPEG: a minimal 1x1 baseline frame header.
  const jpeg = '/9j/wAARCAABAAEDAREAAhEBAxEBAP/Z';
  const output = () => ({ ok: true, targets: [0, 800], frames: [{ requestedMs: 0, timestampMs: 0, png, jpeg }, { requestedMs: 800, timestampMs: 800, png, jpeg }],
    metadata: { width: 32, height: 32, estimatedFps: 30, estimatedDurationMs: 1600 } });
  const api = load(async () => output());
  const open = await api.videoFrames('clip.avi', { as: 'image', videoMode: 'overview', frameCount: 2 }, undefined, media);
  assert.equal(open.rlink.strategy, 'overview');
  assert.equal(open.rlink.sourceSha256, require('node:crypto').createHash('sha256').update(media).digest('hex'));
  const guarded = await api.videoFrames('clip.avi', { as: 'image', videoMode: 'overview', frameCount: 2, protectedVideo: true }, undefined, media);
  assert.equal(guarded.ok, true);
  assert.equal(guarded.rlink, undefined);
  const metadata = await load(async () => ({ ok: true, targets: [], frames: [], metadata: { width: 32, height: 32 } }))
    .videoFrames('clip.avi', { as: 'text' }, undefined, media);
  assert.equal(metadata.ok, true, JSON.stringify(metadata));
  assert.equal(metadata.rlink, undefined);
});

test('a refused video request says what was wrong with it before it lists the rules', async () => {
  const api = load(() => assert.fail('decoder must not run'));
  const said = async args => (await api.videoFrames('clip.mp4', { as: 'image', ...args }, undefined, media)).error;
  const range = { videoMode: 'frames', firstFrame: 0, endFrame: 60 };
  assert.match(await said(range), /^videoMode:frames returns every frame of the range: 60 asked, at most 24 here\. .*videoMode:overview and frameCount/);
  assert.match(await said({ ...range, endFrame: 4, overviewCount: 1, protectedVideo: true }), /: 5 asked, at most 4 here\./);
  assert.match(await said({ ...range, frameCount: 8, includeTrackInfo: false }), /^videoMode:frames does not take frameCount\./);
  assert.match(await said({ videoMode: 'frames', startSeconds: 0, frameCount: 6, intervalSeconds: 0.5 }), /^videoMode:frames does not take startSeconds, intervalSeconds, frameCount\./);
  assert.match(await said({ videoMode: 'overview', overviewCount: 8 }), /^Only videoMode:frames takes overviewCount\./);
  assert.match(await said({ videoMode: 'overview', frameCount: 25 }), /^frameCount is at most 24 here\./);
  for (const odd of [{ endFrame: 3, firstFrame: 9 }, { endFrame: 4, overviewCount: '0' }, { endFrame: '60' }, { endFrame: undefined }])
    assert.match(await said({ ...range, ...odd }), /^Use startSeconds/, JSON.stringify(odd));
});

test('video argument, source, and cancellation failures happen before starting the decoder', async () => {
  const api = load(() => assert.fail('decoder must not run'));
  assert.equal(api.isVideoPath('clip.WEBM'), true);
  assert.equal(api.isVideoPath('clip.m3u8'), false);
  assert.equal((await api.videoFrames('clip.m3u8', {}, undefined, media)).code, 'video_format_unsupported');
  assert.equal((await api.videoFrames('clip.mp4', {}, undefined, Buffer.alloc(0))).code, 'video_source_invalid');
  for (const args of [{ startSeconds: -1 }, { frameCount: 25 }, { intervalSeconds: 0.01 }, { frameCount: '2' }]) {
    assert.equal((await api.videoFrames('clip.mp4', args, undefined, media)).code, 'video_options_invalid');
  }
  await assert.rejects(api.videoFrames('clip.mp4', {}, AbortSignal.abort(), media), { name: 'AbortError' });
});

test('video decoder output cannot supply invalid images or fabricated coverage', async () => {
  const good = { requestedMs: 0, timestampMs: 0, png };
  for (const frames of [[], [{ ...good, requestedMs: 7 }], [{ ...good, timestampMs: -1 }],
    [{ ...good, timestampMs: 6000 }], [{ ...good, png: media.toString('base64') }],
    [{ ...good, timestampMs: 1100 }, { ...good, requestedMs: 1000, timestampMs: 1100 }]]) {
    const api = load(async () => ({ ok: true, frames }));
    const result = await api.videoFrames('clip.avi', {}, undefined, media);
    assert.equal(result.code, 'video_decode_failed');
    assert.equal(Object.hasOwn(result, 'images'), false);
  }
  const api = load(async () => ({ ok: false, code: 'video_no_frames', error: 'local secret' }));
  const refusal = await api.videoFrames('clip.mp4', {}, undefined, media);
  assert.equal(refusal.code, 'video_no_frames');
  assert.doesNotMatch(refusal.error, /local secret/);
});

test('cancellation while the decoder runs suppresses its late stills', async () => {
  const controller = new AbortController();
  const api = load(async () => {
    controller.abort();
    return { ok: true, frames: [{ requestedMs: 0, timestampMs: 0, png }] };
  });
  await assert.rejects(api.videoFrames('clip.mp4', {}, controller.signal, media), { name: 'AbortError' });
});

test('video overview accepts nonconsecutive samples and reports unobserved times', async () => {
  const api = load(async (_helper, argv) => {
    assert.deepEqual(argv, ['avi', '{"count":4}']);
    return { ok: true, targets: [250, 750, 1250], frames: [
      { requestedMs: 250, timestampMs: 250, png }, { requestedMs: 1250, timestampMs: 1500, png },
    ], metadata: { width: 640, height: 360, estimatedFps: 24, estimatedDurationMs: 1600, title: 'not allowed' } };
  });
  const r = await api.videoFrames('fixture.avi', { as: 'image', protectedVideo: true }, undefined, media);
  assert.deepEqual(r.coverage.sampledSeconds, [0.25, 1.5]);
  assert.deepEqual(r.coverage.missedSeconds, [0.75]);
  assert.equal(r.video.estimatedDurationMs, 1600);
  assert.equal(r.video.title, undefined);
});

test('maximum frame window accepts the full requested timeline at the largest allowed start', async () => {
  const api = load(async (_helper, argv) => {
    const targets = JSON.parse(argv[1]);
    assert.equal(targets.length, 24);
    assert.equal(targets.at(-1), 87090000);
    return { ok: true, frames: [{ requestedMs: targets[0], timestampMs: targets[0], png }] };
  });
  const r = await api.videoFrames('fixture.avi', { startSeconds: 86400, intervalSeconds: 30, frameCount: 24 }, undefined, media);
  assert.equal(r.ok, true);
  assert.equal(r.coverage.missedSeconds.at(-1), 87090);
});

const selection = { as: 'image', videoMode: 'frames', firstFrame: 1, endFrame: 3, overviewCount: 2, protectedVideo: true };
const indexed = () => ({
  ok: true, indexedCount: 6, metadata: { width: 32, height: 32, estimatedFps: 30, title: 'private label' },
  frames: [0, 33333, 100000, 133333].map((timestampUs, frameIndex) => ({ frameIndex, timestampUs, png })),
});

test('HyperLink video exposes ordered decoder timestamps, never a nominal FPS reconstruction', async () => {
  const api = load(async (_, argv) => {
    assert.deepEqual(JSON.parse(argv[1]), { firstFrame: 1, endFrame: 3, overviewCount: 2, encoding: 'png' });
    return indexed();
  });
  const r = await api.videoFrames('secret.avi', selection, undefined, media);
  assert.equal(r.ok, true);
  assert.deepEqual(r.coverage.sampledFrames, [0, 1, 2, 3]);
  assert.deepEqual(r.coverage.sampledSeconds, [0, 0.033333, 0.1, 0.133333]);
  assert.deepEqual(r.rlink.range, [1, 3]);
  assert.equal(r.rlink.schema, 'ruyi.hyperlink.v1');
  assert.deepEqual(r.rlink.timestampUs, [0, 33333, 100000, 133333]);
  assert.equal(r.images.length, 4);
  assert.doesNotMatch(JSON.stringify(r), /secret|private label/);
});

test('HyperLink frame ranges must be explicit, bounded and unambiguous', async () => {
  const api = load(() => assert.fail('invalid ranges must not start the decoder'));
  for (const patch of [
    { as: 'auto' }, { as: undefined }, { includeImages: false }, { videoMode: 'window' }, { videoMode: undefined },
    { firstFrame: -1 }, { firstFrame: 0.5 }, { firstFrame: 3 }, { endFrame: '3' }, { endFrame: 0 },
    { firstFrame: 11999, endFrame: 12001 }, { overviewCount: -1 }, { overviewCount: 3 }, { overviewCount: null },
    { startSeconds: 0 }, { intervalSeconds: 0.5 }, { frameCount: 4 }, { subtitleStream: 0 }, { includeTrackInfo: true },
    { protectedVideo: false, firstFrame: 48, endFrame: 72 },
  ]) {
    assert.equal((await api.videoFrames('test.avi', { ...selection, ...patch }, undefined, media)).code,
      'video_options_invalid', JSON.stringify(patch));
  }
});

test('HyperLink rejects missing, additional, out-of-order or invalid frames without partial release', async () => {
  for (const mutate of [
    r => r.frames.pop(), r => r.frames.push(r.frames[0]), r => r.frames.reverse(),
    r => { r.frames[0].png = 'invalid'; }, r => { r.frames[2].timestampUs = r.frames[1].timestampUs; },
    r => { r.frames[2].timestampUs = -1; }, r => { r.frames[3].frameIndex++; },
    r => { r.indexedCount = 6001; }, r => { r.budgetReached = true; },
  ]) {
    const api = load(async () => { const r = indexed(); mutate(r); return r; });
    const result = await api.videoFrames('test.avi', selection, undefined, media);
    assert.equal(result.code, 'video_decode_failed');
    assert.equal(result.images, undefined);
  }
});
