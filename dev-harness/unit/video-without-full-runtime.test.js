'use strict';
// The slim package has no verified media runtime. Reading a video there answered privacy.image_runtime_unavailable even with
// privacy protection off. Now: protection off → FFmpeg of this computer, or a plain word that no decoder is there;
// protection on → refused as before, and FFmpeg is never asked.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { test, after } = require('node:test');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-video-slim-'));
const data = path.join(root, 'data'); fs.mkdirSync(data);
// By full path: the cases below empty PATH.
const onPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean).flatMap(dir => ['ffmpeg.exe', 'ffmpeg'].map(name => path.join(dir, name)));
const works = file => { try { return childProcess.spawnSync(file, ['-version'], { windowsHide: true }).status === 0; } catch { return false; } };
const real = [process.env.IMAGEIO_FFMPEG_EXE, process.env.FFMPEG_BINARY, ...onPath].filter(file => file && fs.existsSync(file)).find(works) || '';
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
process.env.RUYI_MEDIA_RUNTIME_ROOT = path.join(root, 'absent');
process.env.RUYI_BUNDLED_PYTHON = path.join(root, 'absent-python.exe');
const emptyBin = path.join(root, 'empty'); fs.mkdirSync(emptyBin);
const app = require('../lib/server-internals').loadServerInternals(['readNativeMedia', 'MediaInspection']);
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });

// locate() keeps an answer per PATH and per named program, so every case gets values of its own.
async function withProgram(ffmpeg, work) {
  const keys = ['PATH', 'IMAGEIO_FFMPEG_EXE', 'FFMPEG_BINARY', 'VIRTUAL_ENV'], before = keys.map(key => process.env[key]);
  process.env.PATH = emptyBin; delete process.env.VIRTUAL_ENV;
  process.env.IMAGEIO_FFMPEG_EXE = process.env.FFMPEG_BINARY = ffmpeg || path.join(root, 'absent-ffmpeg.exe');
  try { return await work(); }
  finally { keys.forEach((key, i) => { if (before[i] === undefined) delete process.env[key]; else process.env[key] = before[i]; }); }
}
const read = (file, args, protectedRead = false) => app.readNativeMedia(file, 'video', args, { provider: { vision: true } }, protectedRead);
const junk = path.join(root, 'junk.mp4'); fs.writeFileSync(junk, 'not a video');

test('protection off and no decoder: says so, and does not name privacy as the reason', async () => {
  await withProgram('', async () => {
    for (const args of [{ as: 'image' }, { as: 'text' }, {}, { as: 'image', videoMode: 'adaptive', frameCount: 3 }]) {
      const value = await read(junk, args);
      assert.equal(value.ok, false);
      assert.equal(value.code, 'video_decoder_unavailable', JSON.stringify(args));
      assert.match(value.error, /Full package/); assert.match(value.error, /FFmpeg/);
    }
  });
});

test('no failure of an ordinary video read carries a privacy code', async () => {
  const hard = path.join(root, 'linked.mp4'); fs.linkSync(junk, hard);
  try {
    const value = await read(junk, { as: 'image' });
    assert.equal(value.ok, false); assert.equal(value.code, 'file_read_failed');
  } finally { fs.unlinkSync(hard); }
  const large = path.join(root, 'large.mp4'); fs.closeSync(fs.openSync(large, 'w')); fs.truncateSync(large, 128 * 1024 * 1024 + 1);
  const value = await read(large, { as: 'image' });
  assert.equal(value.code, 'file_too_large'); assert.match(value.hint, /128 MiB/);
  const empty = path.join(root, 'empty.mp4'); fs.writeFileSync(empty, '');
  const nothing = await read(empty, { as: 'image' });
  assert.equal(nothing.code, 'file_empty'); assert.doesNotMatch(nothing.hint, /128 MiB/);
});

test('a Full package whose own video part does not load is not called a slim one', async () => {
  const visual = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/04-visual-pipeline.js'), 'utf8');
  const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/11d-media-inspection.js'), 'utf8');
  const api = new Function('require', 'MediaImageHooks', visual + '\n' + source + '\nreturn MediaInspection;')(require,
    { runLocalMediaHelper: async () => ({ ok: false, code: 'video_decoder_unavailable' }) });
  assert.equal((await api.videoFrames(junk, { as: 'image' }, undefined, Buffer.from('x'))).code, 'video_component_failed');
});

// These run everywhere, also where no FFmpeg is installed.
test('what FFmpeg prints is read the same way for its versions', () => {
  const { ffmpegVideoTrack: facts, ffmpegFrameSeconds: seconds } = app.MediaInspection;
  const seven = ["Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'x.mp4':", '  Metadata:', '    title           : a',
    '    Stream #0:7: Video: x, 99x77, 5 fps', '                    :   Duration: 09:00:00.00, x', '                    :   Stream #0:0: Video: h264, 1x1, 5 fps',
    '  Duration: 00:01:04.25, start: 0.000000, bitrate: 21 kb/s', '  Chapters:', '    Chapter #0:0: start 0.000000, end 1.000000',
    '  Stream #0:0[0x1](und): Audio: aac (LC), 48000 Hz, stereo, fltp, 96 kb/s (default)',
    '  Stream #0:1[0x2](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 900 kb/s, 29.97 fps, 30 tbr, 600 tbn (default)'];
  const track = { index: '1', width: 1920, height: 1080, fps: 29.97 };
  assert.deepEqual(facts(seven.join('\r\n')), { track, durationMs: 64250 });
  // 4.3 and older: four spaces, no [0x..]. Written after its known form, not recorded from such a version.
  assert.deepEqual(facts(seven.map(line => line.replace(/^  (Stream #0:\d)\[0x\d\]/, '    $1')).join('\n')), { track, durationMs: 64250 });
  for (const turned of ['      displaymatrix: rotation of -90.00 degrees', '      rotate          : 270']) {
    const upright = facts([...seven, '    Side data:', turned].join('\n')).track;
    assert.deepEqual([upright.width, upright.height], [1080, 1920], turned);
  }
  assert.equal(facts([...seven, '    Side data:', '      displaymatrix: rotation of 180.00 degrees'].join('\n')).track.width, 1920);
  // The turn of the next stream is not the turn of this one.
  assert.equal(facts([...seven, '  Stream #0:2: Video: h264, yuv420p, 640x480, 25 fps', '      displaymatrix: rotation of 90.00 degrees'].join('\n')).track.width, 1920);
  const cover = '  Stream #0:0: Video: mjpeg (Baseline), yuvj420p(pc), 600x600, 90k tbr, 90k tbn (attached pic)';
  assert.deepEqual(facts(['  Duration: N/A, start: 0.000000, bitrate: N/A', cover].join('\n')), { track: null, durationMs: null });

  const shown = time => `[Parsed_showinfo_0 @ 000001f] config in time_base: 1/600\n[Parsed_showinfo_0 @ 000001f] n:   0 pts:      4 pts_time:${time} duration: 20 fmt:yuv420p`;
  assert.equal(seconds(shown('0.05')), 0.05); assert.equal(seconds(shown('6.51042e-05')), 6.51042e-05); assert.equal(seconds(shown('-0.01')), -0.01);
  assert.equal(seconds('    title           : n: 0 pts_time:3.3 x'), null);
  assert.equal(seconds('    title           : n: 0 pts_time:3.3 x\n' + shown('0.05')), 0.05);
});

test('a protected read is never handed to FFmpeg', async () => {
  const visual = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/04-visual-pipeline.js'), 'utf8');
  const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/11d-media-inspection.js'), 'utf8');
  const started = [];
  const need = name => name === 'child_process' ? { ...childProcess, spawn: (...args) => { started.push(args[0]); return childProcess.spawn(...args); } } : require(name);
  const missing = Object.assign(Error('x'), { code: 'privacy.image_runtime_unavailable' });
  const api = new Function('require', 'MediaImageHooks', visual + '\n' + source + '\nreturn MediaInspection;')(need, { runLocalMediaHelper: async () => { throw missing; } });
  await assert.rejects(api.videoFrames(junk, { as: 'image', protectedVideo: true }, undefined, Buffer.from('x')), missing);
  assert.deepEqual(started, []);
  // Any other failure of the worker is no reason to try something else either.
  const other = Object.assign(Error('x'), { code: 'privacy.image_worker_timeout' });
  const slow = new Function('require', 'MediaImageHooks', visual + '\n' + source + '\nreturn MediaInspection;')(need, { runLocalMediaHelper: async () => { throw other; } });
  await assert.rejects(slow.videoFrames(junk, { as: 'image' }, undefined, Buffer.from('x')), other);
  assert.deepEqual(started, []);
});

test('real FFmpeg: overview, window, end of the clip, metadata and refusals', { skip: !real && 'no FFmpeg on this computer' }, async () => {
  const make = (name, argv) => {
    const file = path.join(root, name);
    const made = childProcess.spawnSync(real, ['-v', 'error', '-y', ...argv, file], { windowsHide: true, encoding: 'utf8' });
    assert.equal(made.status, 0, made.stderr); return file;
  };
  // Four seconds: red, then blue from second two. A title that looks like FFmpeg's own lines must not be believed.
  const two = ['-f', 'lavfi', '-i', 'color=red:s=1280x720:r=10:d=2', '-f', 'lavfi', '-i', 'color=blue:s=1280x720:r=10:d=2',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1', '-metadata', 'title=n: 0 pts_time:3.3 x\n  Duration: 09:00:00.00, x'];
  const mp4 = make('片段 one.mp4', two), avi = make('b.avi', [...two, '-c:v', 'mjpeg']);
  const colour = image => {   // decode the still again and look at one pixel
    const raw = childProcess.spawnSync(real, ['-v', 'error', '-i', 'pipe:0', '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
      { input: Buffer.from(image.data, 'base64'), windowsHide: true }).stdout;
    return raw[0] > 200 && raw[2] < 60 ? 'red' : raw[2] > 200 && raw[0] < 60 ? 'blue' : [...raw].join();
  };
  await withProgram(real, async () => {
    for (const file of [mp4, avi]) {
      const all = await read(file, { as: 'image', videoMode: 'overview', frameCount: 4 });
      assert.equal(all.ok, true, JSON.stringify({ ...all, images: 0 }));
      assert.deepEqual(all.coverage.sampledSeconds, [0.5, 1.5, 2.5, 3.5]);
      assert.deepEqual(all.images.map(colour), ['red', 'red', 'blue', 'blue']);
      assert.equal(all.images[0].mimeType, 'image/jpeg');
      assert.deepEqual([all.video.width, all.video.height, all.video.estimatedDurationMs, all.video.estimatedFps], [1280, 720, 4000, 10]);
      assert.match(all.rlink.sourceSha256, /^[0-9a-f]{64}$/); assert.match(all.mediaRevision, /^[0-9a-f]{64}$/);
    }
    const near = await read(mp4, { as: 'image', startSeconds: 1.95, frameCount: 3, intervalSeconds: 1.5 });
    assert.deepEqual(near.coverage.sampledSeconds, [2, 3.5]);   // the next frame, with its own time; 4.95 is past the end
    assert.deepEqual(near.coverage.missedSeconds, [4.95]);
    assert.deepEqual(near.images.map(colour), ['blue', 'blue']); assert.equal(near.images[0].mimeType, 'image/png');
    const facts = await read(mp4, { as: 'text' });
    assert.equal(facts.ok, true); assert.equal(facts.images, undefined); assert.equal(facts.video.estimatedDurationMs, 4000);
    assert.equal((await read(mp4, { as: 'image', startSeconds: 60, frameCount: 1 })).code, 'video_no_frames');
    assert.equal((await read(mp4, { as: 'image', videoMode: 'frames', firstFrame: 0, endFrame: 2 })).code, 'video_mode_unavailable');
    assert.equal((await read(junk, { as: 'image' })).code, 'video_decode_failed');
    // Hundreds of chapters stand between the duration and the end of what FFmpeg prints.
    const list = path.join(root, 'chapters.txt');
    fs.writeFileSync(list, ';FFMETADATA1\n' + Array.from({ length: 1900 }, (_, i) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${i * 2}\nEND=${i * 2 + 2}\ntitle=a chapter with a name of some length ${i}\n`).join(''));
    const many = make('chapters.mp4', ['-i', mp4, '-i', list, '-map', '0:v', '-map_metadata', '1', '-map_chapters', '1', '-c', 'copy']);
    assert.equal((await read(many, { as: 'text' })).video.estimatedDurationMs, 4000);
    assert.deepEqual((await read(many, { as: 'image', startSeconds: 0, frameCount: 1 })).coverage.sampledSeconds, [0]);
    // FFmpeg before 6 has no -display_rotation.
    const upright = path.join(root, 'upright.mp4');
    if (childProcess.spawnSync(real, ['-v', 'error', '-y', '-display_rotation', '90', '-i', mp4, '-c', 'copy', upright], { windowsHide: true }).status === 0) {
      const stills = await read(upright, { as: 'image', videoMode: 'overview', frameCount: 1 });
      assert.deepEqual([stills.video.width, stills.video.height], [720, 1280]);
    }
    const deep = make('deep.mkv', ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=10:d=1', '-pix_fmt', 'yuv444p10le', '-c:v', 'ffv1']);
    const window = await read(deep, { as: 'image', startSeconds: 0, frameCount: 1 });
    assert.equal(window.ok, true); assert.equal(Buffer.from(window.images[0].data, 'base64')[24], 8);   // bits per channel in the PNG header
    const stop = new AbortController(); setTimeout(() => stop.abort(), 60);
    const stopped = await app.readNativeMedia(mp4, 'video', { as: 'image', videoMode: 'overview', frameCount: 24 }, { provider: { vision: true }, signal: stop.signal }, false);
    assert.equal(stopped.code, 'aborted');
    await assert.rejects(app.MediaInspection.videoFrames(mp4, { as: 'image' }, AbortSignal.abort(), Buffer.from('x')), { name: 'AbortError' });
  });
});

test('a clip that takes too long says where it stopped', { skip: !real && 'no FFmpeg on this computer' }, async t => {
  const clip = path.join(root, 'long.mp4');
  assert.equal(childProcess.spawnSync(real, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=10:d=4', clip], { windowsHide: true }).status, 0);
  await withProgram(real, async () => {
    // The clock jumps ahead when it is asked for the given time: 1 = the start, then once before every still.
    const now = Date.now.bind(Date);
    const jumpAt = nth => { let asked = 0; t.mock.method(Date, 'now', () => now() + (/ffmpegStills/.test(Error().stack) && !/locate/.test(Error().stack) && ++asked >= nth ? 60000 : 0)); };
    await app.MediaInspection.locate('ffmpeg');
    jumpAt(4);
    const part = await read(clip, { as: 'image', videoMode: 'overview', frameCount: 4 });
    t.mock.restoreAll();
    assert.equal(part.ok, true); assert.deepEqual(part.coverage.sampledSeconds, [0.5, 1.5]);
    assert.equal(part.timeBudgetReached, true); assert.equal(part.nextStartSeconds, 2.5); assert.match(part.content, /not tried/);
    jumpAt(2);
    const none = await read(clip, { as: 'image', videoMode: 'overview', frameCount: 4 });
    t.mock.restoreAll();
    assert.equal(none.code, 'video_decode_timeout');
  });
});
