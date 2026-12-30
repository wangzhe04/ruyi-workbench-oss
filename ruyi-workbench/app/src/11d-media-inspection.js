// Local media diagnostics and parse-only source checks. No desktop or network I/O.
const MediaInspection = (() => {
  const io = require('fs/promises');
  const nodePath = require('path');
  const nodeOs = require('os');
  const childProcess = require('child_process');
  const cache = new Map();
  const finite = value => Number.isFinite(Number(value)) ? Number(value) : null;
  const bounded = (value, fallback, low, high) => value == null || !Number.isFinite(Number(value)) ? fallback : Math.max(low, Math.min(high, Number(value)));
  const VIDEO_FORMATS = new Map([
    ['.mp4', 'mov'], ['.m4v', 'mov'], ['.mov', 'mov'],
    ['.mkv', 'matroska'], ['.webm', 'matroska'], ['.avi', 'avi'],
  ]);
  const MAX_VIDEO_FRAMES = 24;
  const MAX_VIDEO_START_SECONDS = 86400;
  const MAX_VIDEO_INTERVAL_SECONDS = 30;
  const MAX_VIDEO_TARGET_MS = (MAX_VIDEO_START_SECONDS + (MAX_VIDEO_FRAMES - 1) * MAX_VIDEO_INTERVAL_SECONDS) * 1000;
  const VIDEO_FAILURES = Object.freeze({
    video_format_unsupported: 'Use a local MP4, M4V, MOV, MKV, WebM or AVI video file.',
    video_options_invalid: 'Use startSeconds 0–86400, frameCount 1–24, and intervalSeconds 0.25–30. For videoMode:frames use as:image with firstFrame and exclusive endFrame only, plus optional overviewCount (24 total, 4 protected). For adaptive use as:image with optional frameCount and up to 8 priorityRanges in milliseconds.',
    video_source_invalid: 'Use a nonempty local video file of at most 128 MiB.',
    video_decoder_unavailable: 'No video decoder is available on this computer: the slim package has none. Use the Windows Full package of Ruyi, or install FFmpeg and add its bin directory to PATH. Privacy protection is not the reason.',
    video_component_failed: 'The video component of this installation did not start. Repair or reinstall the Windows Full package.',
    video_decode_timeout: 'Decoding took longer than 30 seconds. Ask for fewer frames or a short window.',
    video_mode_unavailable: 'Exact frame ranges and adaptive selection need the video component of the Windows Full package. Without it use videoMode:overview, or a window with startSeconds, frameCount and intervalSeconds.',
    video_decode_failed: 'The local decoder could not read this video track.',
    video_duration_unavailable: 'The video duration could not be estimated. Specify startSeconds and intervalSeconds to read a time window.',
    video_no_frames: 'No video frame was decoded in the requested time window.',
    video_timestamp_invalid: 'The decoder could not establish a usable video timeline.',
    video_limits_exceeded: 'The video exceeds the local frame decoding limits. Adaptive scans at most 6000 frames. Request a window or an overview instead.',
  });
  const videoFailure = code => ({ ok: false, code, error: VIDEO_FAILURES[code] });
  // 先说这一次错在哪、该怎么写,再附完整规则:只念规则时,模型会把几种写法混着连试好几次。
  function videoOptionsFailure(args, maxFrames) {
    const given = keys => keys.filter(key => args[key] !== undefined && args[key] !== false).join(', ');
    const whole = 'For stills over the whole clip use as:image, videoMode:overview and frameCount.';
    let problem = '';
    if (args.videoMode === 'frames') {
      const extra = given(['startSeconds', 'intervalSeconds', 'frameCount', 'subtitleStream', 'priorityRanges', 'includeTrackInfo']);
      const range = [args.endFrame, args.firstFrame, args.overviewCount ?? 0];
      const asked = range.every(Number.isSafeInteger) ? range[0] - range[1] + range[2] : 0;
      if (extra) problem = `videoMode:frames does not take ${extra}. ${whole}`;
      else if (asked > maxFrames) problem = `videoMode:frames returns every frame of the range: ${asked} asked, at most ${maxFrames} here. ${whole}`;
    } else {
      const extra = given(['firstFrame', 'endFrame', 'overviewCount']);
      if (extra) problem = `Only videoMode:frames takes ${extra}. ${whole}`;
      else if (args.frameCount > maxFrames) problem = `frameCount is at most ${maxFrames} here.`;
    }
    const failure = videoFailure('video_options_invalid');
    return problem ? { ...failure, error: `${problem} ${failure.error}` } : failure;
  }

  const isVideoPath = file => VIDEO_FORMATS.has(nodePath.extname(file).toLowerCase());

  function videoTargets({ startSeconds = 0, frameCount = 3, intervalSeconds = 1 }) {
    if (!Number.isFinite(startSeconds) || startSeconds < 0 || startSeconds > MAX_VIDEO_START_SECONDS
      || !Number.isInteger(frameCount) || frameCount < 1 || frameCount > MAX_VIDEO_FRAMES
      || !Number.isFinite(intervalSeconds) || intervalSeconds < 0.25 || intervalSeconds > MAX_VIDEO_INTERVAL_SECONDS) return null;
    const start = Math.round(startSeconds * 1000), step = Math.round(intervalSeconds * 1000);
    return Array.from({ length: frameCount }, (_, index) => start + index * step);
  }

  function isVideoFrame(data, encoding) {
    if (typeof data !== 'string' || data.length > Math.ceil(4 * 1024 * 1024 / 3) * 4
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
    const bytes = Buffer.from(data, 'base64');
    try {
      if (bytes.length > 4 * 1024 * 1024 || bytes.toString('base64') !== data) return false;
      const format = encoding === 'jpeg' ? bytes[0] === 255 && bytes[1] === 216
        : bytes.length >= 33 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          && bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR';
      const size = format && VisualPipeline.imageSizeFromBuffer(bytes);
      return !!size && size.width >= 1 && size.width <= 960 && size.height >= 1 && size.height <= 960;
    } finally { bytes.fill(0); }
  }

  function indexedVideoRequest(args, maxFrames, encoding) {
    const { firstFrame, endFrame, overviewCount = 0 } = args;
    if (args.as !== 'image' || args.includeImages === false || args.includeTrackInfo
      || ['startSeconds', 'intervalSeconds', 'frameCount', 'subtitleStream'].some(key => args[key] !== undefined)
      || !Number.isSafeInteger(firstFrame) || !Number.isSafeInteger(endFrame) || !Number.isSafeInteger(overviewCount)
      || firstFrame < 0 || firstFrame >= endFrame || endFrame > 12000 || overviewCount < 0
      || endFrame - firstFrame + overviewCount > maxFrames) return null;
    return { firstFrame, endFrame, overviewCount, encoding };
  }

  function adaptiveVideoRequest(args, count, encoding) {
    const { priorityRanges = [] } = args;
    if (args.as !== 'image' || args.includeImages === false || args.includeTrackInfo
      || ['startSeconds','intervalSeconds','subtitleStream','subtitleDurationSeconds'].some(k => args[k] !== undefined)
      || !Array.isArray(priorityRanges) || priorityRanges.length > 8) return null;
    const windows = [];
    for (const range of priorityRanges) {
      if (!range || Array.isArray(range) || Object.keys(range).length !== 2
        || !Number.isSafeInteger(range.startMs) || !Number.isSafeInteger(range.endMs)
        || range.startMs < 0 || range.endMs <= range.startMs || range.endMs > MAX_VIDEO_START_SECONDS * 1000) return null;
      windows.push([range.startMs, range.endMs]);
    }
    return { priorityRanges: windows, count, encoding };
  }

  function adaptiveVideoResult(result, request, video) {
    const { count, encoding, priorityRanges } = request;
    const { indexedCount, lastTimestampUs, frames } = result || {};
    if (result?.ok !== true || !video || !Number.isSafeInteger(indexedCount) || indexedCount < 2 || indexedCount > 6000
      || !Number.isSafeInteger(lastTimestampUs) || lastTimestampUs <= 0 || lastTimestampUs > 86400000000
      || !Array.isArray(frames) || !frames.length || frames.length > count || result.budgetReached) return videoFailure('video_decode_failed');
    const sampledFrames = [], timestampUs = [], decisions = [];
    for (const frame of frames) {
      if (!frame) return videoFailure('video_decode_failed');
      const { frameIndex, timestampUs: t, reason, changePermille } = frame;
      if (!Number.isSafeInteger(frameIndex) || frameIndex < 0 || frameIndex >= indexedCount
        || !Number.isSafeInteger(t) || t < 0 || t > lastTimestampUs || (t === lastTimestampUs) !== (frameIndex === indexedCount - 1)
        || (sampledFrames.length && (frameIndex <= sampledFrames.at(-1) || t <= timestampUs.at(-1)))
        || !Number.isSafeInteger(changePermille) || changePermille < 0 || changePermille > 1000
        || (frameIndex === 0 && changePermille !== 0)
        || !['priority','context','motion','change','before_change'].includes(reason)
        || (reason === 'priority' && !priorityRanges.some(([a,b]) => a * 1000 <= t && t < b * 1000))
        || (reason === 'change' && changePermille < 140) || (reason === 'motion' && changePermille < 4)
        || !isVideoFrame(frame[encoding], encoding)) return videoFailure('video_decode_failed');
      sampledFrames.push(frameIndex);
      timestampUs.push(t);
      decisions.push({ frameIndex, reason, changePermille });
    }
    // Derive coverage locally from delivered PTS. The first-pass visual scan
    // never counts as a model observation, even if it inspected every frame.
    const priorityCoverage = priorityRanges.map(([startMs, endMs]) => ({ startMs, endMs,
      sampledFrames: sampledFrames.filter((_,i) => startMs * 1000 <= timestampUs[i] && timestampUs[i] < endMs * 1000) }));
    const missed = priorityCoverage.filter(row => !row.sampledFrames.length).length;
    const sampledSeconds = timestampUs.map(t => t / 1000000);
    const coverage = { indexedCount, lastTimestampUs, frameBudget: count, sampledFrames, sampledSeconds, decisions,
      missedPriorityCount: missed, fullVideo: false, audioIncluded: false, subtitlesIncluded: false, containerMetadataIncluded: false };
    const rlink = { schema: 'ruyi.hyperlink.v1', profile: 'video', type: 'video.stills', strategy: 'adaptive',
      clock: 'decoder', frameIndices: sampledFrames, timestampUs, priorityCoverage,
      checks: [{ name: 'frame_selection', status: 'passed' }] };
    return { ok: true, mode: 'video', video, coverage, rlink,
      content: 'Adaptive stills only at ' + sampledSeconds.join(', ') + ' seconds. '
        + missed + ' priority windows without a still. No evidence between samples, no audio, subtitles or container tags.',
      images: frames.map(frame => ({ name: 'frame-' + frame.frameIndex + (encoding === 'jpeg' ? '.jpg' : '.png'),
        mimeType: 'image/' + encoding, data: frame[encoding] })) };
  }

  // Only release the requested indices, never a partial window or an
  // approximate neighbour. Reconstruct the expected union independently.
  function indexedVideoResult(result, request, video) {
    const { firstFrame, endFrame, overviewCount, encoding } = request;
    const indexedCount = result?.indexedCount;
    if (result?.ok !== true || !video || !Array.isArray(result.frames) || result.budgetReached
      || (overviewCount ? !Number.isSafeInteger(indexedCount) || indexedCount < Math.max(2, endFrame) || indexedCount > 6000
        : indexedCount !== null)) return videoFailure('video_decode_failed');
    const indices = new Set(Array.from({ length: endFrame - firstFrame }, (_, i) => firstFrame + i));
    for (let i = 0; i < overviewCount; i++) indices.add(Math.floor(i * indexedCount / overviewCount));
    const sampledFrames = [...indices].sort((a, b) => a - b);
    if (result.frames.length !== sampledFrames.length || !result.frames.every((frame, i) =>
      frame?.frameIndex === sampledFrames[i] && Number.isSafeInteger(frame.timestampUs)
      && frame.timestampUs >= 0 && frame.timestampUs <= 86400000000
      && (!i || frame.timestampUs > result.frames[i - 1].timestampUs)
      && isVideoFrame(frame[encoding], encoding))) return videoFailure('video_decode_failed');
    const timestampUs = result.frames.map(frame => frame.timestampUs);
    const coverage = { firstFrame, endFrame, overviewCount, indexedCount, sampledFrames,
      sampledSeconds: timestampUs.map(value => value / 1000000), fullVideo: false, audioIncluded: false,
      subtitlesIncluded: false, containerMetadataIncluded: false };
    const rlink = { schema: 'ruyi.hyperlink.v1', profile: 'video', type: 'video.stills',
      range: [firstFrame, endFrame], frameIndices: sampledFrames, timestampUs, clock: 'decoder',
      checks: [{ name: 'frame_selection', status: 'passed' }] };
    return { ok: true, mode: 'video', video, coverage, rlink,
      content: 'Stills in decoded frame order (zero-based): ' + sampledFrames.join(', ')
        + '. Selection verified locally. Audio, subtitles and container tags excluded.',
      images: result.frames.map(frame => ({ name: 'frame-' + frame.frameIndex + (encoding === 'jpeg' ? '.jpg' : '.png'),
        mimeType: 'image/' + encoding, data: frame[encoding] })) };
  }

  function videoMetadata(metadata) {
    return metadata && Number.isSafeInteger(metadata.width) && metadata.width > 0
      && Number.isSafeInteger(metadata.height) && metadata.height > 0 && metadata.width * metadata.height <= 8294400
      ? { width: metadata.width, height: metadata.height,
        estimatedFps: Number.isFinite(metadata.estimatedFps) && metadata.estimatedFps > 0 && metadata.estimatedFps <= 240 ? metadata.estimatedFps : null,
        estimatedDurationMs: Number.isSafeInteger(metadata.estimatedDurationMs) && metadata.estimatedDurationMs > 0 &&
          metadata.estimatedDurationMs <= 86400000 ? metadata.estimatedDurationMs : null } : null;
  }

  // What FFmpeg prints about its input. The duration is indented by two spaces and tags of the container by four, before it. Streams
  // follow the duration, by two spaces or, up to 4.3, by four: a tag that looks like one stands too early to count. Covers of music files are streams, too, and are left out.
  function ffmpegVideoTrack(text) {
    const all = text.split(/\r?\n/), lines = all.slice(all.findIndex(line => line.startsWith('  Duration: ')) + 1), stream = /^ {2}(?: {2})?Stream #0:(\d+)(?:\[[^\]]*\])?(?:\([^)]*\))?: /;
    let track = null;
    for (let i = 0; i < lines.length && !track; i++) {
      const line = lines[i], size = /, (\d{1,5})x(\d{1,5})(?=[ ,]|$)/.exec(line), fps = /, ([\d.]+) fps\b/.exec(line);
      if (!stream.test(line) || !line.replace(stream, '').startsWith('Video: ') || line.includes('(attached pic)') || !size) continue;
      track = { index: stream.exec(line)[1], width: Number(size[1]), height: Number(size[2]), fps: fps ? Number(fps[1]) : null };
      // A phone held upright: FFmpeg turns the stills, so the size is turned as well.
      for (let j = i + 1; j < lines.length && /^ {4}/.test(lines[j]) && !stream.test(lines[j]); j++) {
        const turned = /^ +(?:displaymatrix: rotation of|rotate +:) *(-?[\d.]+)/.exec(lines[j]);
        if (turned && Math.abs(Math.round(Number(turned[1]))) % 180 === 90) { [track.width, track.height] = [track.height, track.width]; break; }
      }
    }
    const clock = /^ {2}Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?),/m.exec(text);
    return { track, durationMs: clock ? Math.round((clock[1] * 3600 + clock[2] * 60 + Number(clock[3])) * 1000) : null };
  }
  // The time of the first frame that showinfo saw. Only its own line counts, not a title with the same words. Up to FFmpeg 6 small numbers come as 6.5e-05.
  function ffmpegFrameSeconds(text) {
    const seen = /^\[Parsed_showinfo_0 @ [^\]\r\n]*\] n: *0 .*?\bpts_time:(-?[\d.]+(?:e[+-]?\d+)?)/m.exec(text);
    return seen && Number.isFinite(Number(seen[1])) ? Number(seen[1]) : null;
  }

  // Stills by FFmpeg where the verified worker is not installed. The answer has the shape of native-video-read.py and
  // goes through the same checks. FFmpeg opens the file itself, because an MP4 with its index at the end cannot be read
  // from a pipe; the caller compares the file before and after. request: { count } for an overview, or a list of times in ms.
  async function ffmpegStills(file, format, request, encoding, signal) {
    const refuse = code => ({ ok: false, code });
    const ffmpeg = await locate('ffmpeg');
    if (!ffmpeg.available) return refuse('video_decoder_unavailable');
    const until = Date.now() + 30000;
    const input = ['-protocol_whitelist', 'file', '-format_whitelist', format === 'matroska' ? 'matroska,webm' : format,
      ...(format === 'mov' ? ['-enable_drefs', '0', '-use_absolute_path', '0'] : [])];
    // Without an output FFmpeg prints what is in the file and ends with an error code, so only the text counts. run() keeps the
    // end of a long text, and the duration stands before the chapters: keep the beginning here.
    let facts = '';
    await run(ffmpeg.path, ['-nostdin', '-hide_banner', ...input, '-i', file],
      { signal, timeoutMs: 10000, onStderr: text => { if (facts.length < 1048576) facts += text; } });
    signal?.throwIfAborted();
    const { track, durationMs: duration } = ffmpegVideoTrack(facts);
    if (!track) return refuse('video_decode_failed');
    const { width, height } = track;
    if (width * height < 1 || width * height > 8294400) return refuse('video_limits_exceeded');
    const metadata = { width, height, estimatedFps: track.fps, estimatedDurationMs: duration };
    if (!Array.isArray(request) && request.count && !(duration >= 2)) return refuse('video_duration_unavailable');
    const targets = Array.isArray(request) ? request
      : [...new Set(Array.from({ length: request.count }, (_, i) => Math.round(duration * (i + 0.5) / request.count)))];
    const frames = [];
    let wire = 0, budgetReached = false, stoppedAtMs = null;
    for (const target of targets) {
      const left = until - Date.now();
      if (left < 500) { stoppedAtMs = target; break; }
      // showinfo sees the first frame at or after the target and gives its distance from there.
      const shot = await run(ffmpeg.path, ['-nostdin', '-hide_banner', '-nostats', ...input, '-ss', (target / 1000).toFixed(3), '-i', file,
        '-map', '0:' + track.index, '-an', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-frames:v', '1',
        '-vf', "showinfo,scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease" + ',format=' + (encoding === 'jpeg' ? 'yuvj420p' : 'rgb24'),   // 8 bits, also for 10-bit video
        ...(encoding === 'jpeg' ? ['-c:v', 'mjpeg', '-q:v', '3'] : ['-c:v', 'png']), '-f', 'image2pipe', 'pipe:1'],
      { signal, timeoutMs: left, maxStdout: 4 * 1024 * 1024, encoding: 'latin1' });
      signal?.throwIfAborted();
      if (shot.timedOut) { stoppedAtMs = target; break; }
      const after = ffmpegFrameSeconds(shot.stderr);
      if (!shot.ok || !shot.stdout || after === null) continue;   // past the end of the track, or not decodable: reported as missed
      const timestampMs = target + Math.max(0, Math.round(after * 1000));
      if (timestampMs > target + 5000 || frames.length && timestampMs <= frames.at(-1).timestampMs) continue;
      const data = Buffer.from(shot.stdout, 'latin1').toString('base64');
      if (wire + data.length > 16 * 1024 * 1024) { budgetReached = true; break; }
      wire += data.length;
      frames.push({ requestedMs: target, timestampMs, [encoding]: data });
    }
    if (targets.length && !frames.length) return refuse(stoppedAtMs === null ? 'video_no_frames' : 'video_decode_timeout');
    return { ok: true, metadata, frames, targets, budgetReached, stoppedAtMs };
  }

  // The caller supplies an authorized, bounded snapshot. Only its bytes and the
  // selected demuxer reach the verified worker, never the source path.
  async function videoFrames(file, args = {}, signal, bytes) {
    const format = VIDEO_FORMATS.get(nodePath.extname(file).toLowerCase());
    if (!format) return videoFailure('video_format_unsupported');
    const maxFrames = args.protectedVideo ? 4 : MAX_VIDEO_FRAMES;
    const indexed = args.videoMode === 'frames', adaptive = args.videoMode === 'adaptive';
    if (args.videoMode === 'native' || (!adaptive && args.priorityRanges !== undefined)) return videoOptionsFailure(args, maxFrames);
    if (!indexed && ['firstFrame', 'endFrame', 'overviewCount'].some(k => args[k] !== undefined)) return videoOptionsFailure(args, maxFrames);
    const visual = args.as === 'image' || args.as === undefined;
    const useOverview = !visual || args.videoMode === 'overview' || (args.as === 'image' && !args.videoMode &&
      args.startSeconds === undefined && args.intervalSeconds === undefined && args.frameCount === undefined);
    const count = args.frameCount ?? (args.protectedVideo ? 4 : 12);
    const encoding = (useOverview || indexed || adaptive) && visual && !args.protectedVideo ? 'jpeg' : 'png';
    if (visual && (!Number.isInteger(count) || count < 1 || count > maxFrames)) return videoOptionsFailure(args, maxFrames);
    const request = indexed ? indexedVideoRequest(args, maxFrames, encoding)
      : adaptive ? adaptiveVideoRequest(args, count, encoding)
      : useOverview ? { count: visual ? count : 0, ...(encoding === 'jpeg' ? { encoding } : {}) } : videoTargets(args);
    if (!request) return videoOptionsFailure(args, maxFrames);
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 128 * 1024 * 1024) return videoFailure('video_source_invalid');
    signal?.throwIfAborted();
    if (args.subtitleStream !== undefined) return videoSubtitles(format, args, bytes, signal);
    if (typeof MediaImageHooks === 'undefined' || typeof MediaImageHooks.runLocalMediaHelper !== 'function') {
      return videoFailure('video_decoder_unavailable');
    }
    const whitelist = format === 'matroska' ? 'matroska,webm' : format;
    const captureOptions = `protocol_whitelist;ruyi-no-external-io|format_whitelist;${whitelist}|input_format;${format}|max_pixels;8294400`
      + (format === 'mov' ? '|enable_drefs;0|use_absolute_path;0' : '');
    let result, byWorker = true;
    try {
      result = await MediaImageHooks.runLocalMediaHelper('native-video-read.py', [format, JSON.stringify(request)], bytes, {
        signal, timeoutMs: 30000, maxBytes: 18 * 1024 * 1024,
        env: { OPENCV_FFMPEG_CAPTURE_OPTIONS: captureOptions, OPENCV_LOG_LEVEL: 'SILENT' },
      });
    } catch (error) {
      // Only the Full package has the verified runtime. A protected read needs it and stays refused without it.
      // With protection off, the FFmpeg of this computer is as good here as it is for audio_inspect and subtitles.
      if (args.protectedVideo || error?.code !== 'privacy.image_runtime_unavailable') throw error;
      byWorker = false;
      result = indexed || adaptive ? { ok: false, code: (await locate('ffmpeg')).available ? 'video_mode_unavailable' : 'video_decoder_unavailable' }
        : await ffmpegStills(file, format, request, encoding, signal);
    }
    signal?.throwIfAborted();
    // The worker of the Full package says video_decoder_unavailable when its own parts cannot be loaded. That is not a missing package.
    if (result?.ok === false && Object.hasOwn(VIDEO_FAILURES, result.code)) return videoFailure(byWorker && result.code === 'video_decoder_unavailable' ? 'video_component_failed' : result.code);
    const video = videoMetadata(result?.metadata);
    if (indexed || adaptive) {
      const view = indexed ? indexedVideoResult(result, request, video) : adaptiveVideoResult(result, request, video);
      if (view.ok && !args.protectedVideo) view.rlink.sourceSha256 = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
      return view;
    }
    const targets = useOverview ? result?.targets : request;
    const pendingVisual = visual && (!Array.isArray(result?.frames) || !result.frames.length);
    if (result?.ok !== true || !Array.isArray(targets) || targets.length > maxFrames || pendingVisual
      || !Array.isArray(result.frames) || result.frames.length > targets.length
      || !targets.every((value, i) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_VIDEO_TARGET_MS && (!i || value > targets[i - 1]))
      || !result.frames.every((frame, index) => targets.includes(frame?.requestedMs)
        && (!index || frame.requestedMs > result.frames[index - 1].requestedMs)
        && Number.isSafeInteger(frame.timestampMs) && frame.timestampMs >= frame.requestedMs
        && frame.timestampMs <= frame.requestedMs + 5000 && (!index || frame.timestampMs > result.frames[index - 1].timestampMs)
        && isVideoFrame(frame[encoding], encoding))) return videoFailure('video_decode_failed');
    const requestedSeconds = targets.map(value => value / 1000);
    const sampledSeconds = result.frames.map(frame => frame.timestampMs / 1000);
    const observed = new Set(result.frames.map(frame => frame.requestedMs));
    const missedSeconds = targets.filter(value => !observed.has(value)).map(value => value / 1000);
    const coverage = { requestedSeconds, sampledSeconds, missedSeconds, fullVideo: false,
      audioIncluded: false, subtitlesIncluded: false, containerMetadataIncluded: false };
    const content = (sampledSeconds.length
      ? 'Video stills at decoded timestamps ' + sampledSeconds.join(', ') + ' seconds. Only the returned frames were sampled.'
      : 'Video track metadata. Use as:image and videoMode:overview for representative stills.')
      + (result.stoppedAtMs != null ? ' Decoding stopped after 30 seconds. Times from ' + result.stoppedAtMs / 1000 + ' seconds on were not tried.' : '')
      + (missedSeconds.length ? ' No frame was returned for requested times ' + missedSeconds.join(', ') + ' seconds.' : '')
      + ' Audio, subtitle tracks and container tags were excluded.';
    if (useOverview && (!video || (visual ? targets.length > count : targets.length !== 0))) return videoFailure('video_decode_failed');
    const trackIndex = args.includeTrackInfo === true
      ? args.protectedVideo ? { status: 'privacy_restricted' } : await videoTrackIndex(format, bytes, signal)
      : null;
    // Seek-based stills carry the same source hash as adaptive and exact reads
    // outside privacy mode, so a HyperLink timeline window read can still be
    // checked against the layer's registered sha256.
    const rlink = visual && !args.protectedVideo ? { schema: 'ruyi.hyperlink.v1', profile: 'video', type: 'video.stills',
      strategy: useOverview ? 'overview' : 'window', sourceSha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex') } : null;
    return { ok: true, mode: 'video', content, coverage, ...(video ? { video } : {}),
      ...(trackIndex ? { trackIndex } : {}), ...(rlink ? { rlink } : {}),
      ...(result.budgetReached ? { imageBudgetReached: true, nextStartSeconds: missedSeconds[0] } : {}),
      ...(result.stoppedAtMs != null ? { timeBudgetReached: true, nextStartSeconds: result.stoppedAtMs / 1000 } : {}),
      images: result.frames.map((frame, index) => ({ name: 'frame-' + (index + 1) + '.png', mimeType: 'image/' + encoding, data: frame[encoding] })) };
  }

  async function videoTrackIndex(format, bytes, signal) {
    const probe = await locate('ffprobe');
    if (!probe.available) return { status: 'dependency_missing', hint: probe.hint };
    signal?.throwIfAborted();
    const mov = format === 'mov' ? ['-enable_drefs', '0', '-use_absolute_path', '0'] : [];
    const result = await run(probe.path, ['-v', 'error', '-protocol_whitelist', 'pipe', '-f', format, ...mov,
      '-show_entries', 'stream=index,codec_type,codec_name,width,height,channels:chapter=start_time,end_time',
      '-of', 'json', 'pipe:0'], { input: bytes, signal, timeoutMs: 10000, maxStdout: 128 * 1024 });
    signal?.throwIfAborted();
    if (!result.ok) return { status: 'unavailable' };
    try {
      const index = JSON.parse(result.stdout);
      const supported = new Set(['video', 'audio', 'subtitle']);
      const tracks = (Array.isArray(index.streams) ? index.streams : []).filter(row => row && supported.has(row.codec_type)
        && Number.isSafeInteger(row.index) && row.index >= 0);
      const chapters = (Array.isArray(index.chapters) ? index.chapters : []).map(row => ({
        startSeconds: finite(row?.start_time), endSeconds: finite(row?.end_time),
      })).filter(row => row.startSeconds !== null && row.startSeconds >= 0 && row.endSeconds > row.startSeconds);
      let subtitleOrdinal = 0;
      return { status: 'ready', truncated: tracks.length > 128 || chapters.length > 128,
        tracks: tracks.slice(0, 128).map(row => ({ index: row.index, kind: row.codec_type,
          ...(row.codec_type === 'subtitle' ? { subtitleOrdinal: subtitleOrdinal++ } : {}),
          ...(/^[a-z0-9_]{1,40}$/i.test(row.codec_name) ? { codec: row.codec_name } : {}),
          ...(Number.isSafeInteger(row.channels) && row.channels > 0 ? { channels: row.channels } : {}) })),
        chapters: chapters.slice(0, 128) };
    } catch { return { status: 'unavailable' }; }
  }

  async function videoSubtitles(format, args, bytes, signal) {
    const stream = args.subtitleStream;
    const start = args.startSeconds ?? 0;
    const duration = args.subtitleDurationSeconds ?? 120;
    if (args.protectedVideo) return { ok: false, code: 'privacy.media_not_supported',
      hint: 'Use a separate text subtitle file for protected reads.' };
    if (args.as === 'image' || !Number.isInteger(stream) || stream < 0 || stream > 63
      || !Number.isFinite(start) || start < 0 || start > 86400
      || !Number.isFinite(duration) || duration < 1 || duration > 600) {
      return { ok: false, code: 'video_options_invalid', hint: 'Use as:text with subtitleStream 0–63 and subtitleDurationSeconds 1–600.' };
    }
    const ffmpeg = await locate('ffmpeg');
    if (!ffmpeg.available) return { ok: false, code: 'dependency_missing', hint: ffmpeg.hint };
    const mov = format === 'mov' ? ['-enable_drefs', '0', '-use_absolute_path', '0'] : [];
    const result = await run(ffmpeg.path, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'pipe', '-f', format,
      ...mov, '-i', 'pipe:0', '-ss', String(start), '-t', String(duration), '-map', '0:s:' + stream,
      '-map_metadata', '-1', '-map_chapters', '-1', '-f', 'webvtt', 'pipe:1'],
      { input: bytes, signal, timeoutMs: 20000, maxStdout: 48000 });
    signal?.throwIfAborted();
    if (!result.ok || !result.stdout.startsWith('WEBVTT')) return { ok: false, code: 'video_subtitles_unavailable',
      hint: 'Check the stream ordinal, choose a text subtitle track, or request a shorter window.' };
    return { ok: true, mode: 'video-subtitles', format: 'webvtt', subtitleStream: stream,
      startSeconds: start, windowSeconds: duration, timestampsRelativeToStart: true,
      content: result.stdout.replace(/\\r\\n/g, '\\n').trimEnd() + '\\n' };
  }

  function encodeFbxPreview(hex) {
    const side = 256;
    if (typeof hex !== 'string' || hex.length !== side * side * 2 || !/^[a-f0-9]+$/.test(hex)) throw Error('invalid preview');
    const pixels = Buffer.from(hex, 'hex'), scanlines = Buffer.alloc(side * (side + 1));
    for (let row = 0; row < side; row++) pixels.copy(scanlines, row * (side + 1) + 1, row * side, (row + 1) * side);
    function chunk(type, data) {
      const buffer = Buffer.alloc(12 + data.length);
      buffer.writeUInt32BE(data.length);
      buffer.write(type, 4, 'ascii');
      data.copy(buffer, 8);
      buffer.writeUInt32BE(crc32(buffer.subarray(4, 8 + data.length)), 8 + data.length);
      return buffer;
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(side);
    header.writeUInt32BE(side, 4);
    header[8] = 8;
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
      chunk('IDAT', require('zlib').deflateSync(scanlines)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
  }

  async function inspectFbx(args, bytes, signal) {
    const section = args.fbxSection ?? 'nodes';
    const offset = args.offset ?? 0, limit = args.limit ?? 24;
    const node = args.fbxNodeId ?? 0, animation = args.fbxAnimationId ?? 0, time = args.fbxTimeSeconds ?? 0;
    if (!['nodes', 'animations', 'materials', 'textures'].includes(section)
      || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000
      || !Number.isSafeInteger(limit) || limit < 1
      || ![node, animation].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff)
      || !Number.isFinite(time) || Math.abs(time) > 86400) return { ok: false, code: 'fbx_options_invalid' };
    const exe = nodePath.join(externalRoot(), 'resources', 'native-fbx', 'ruyi-fbx-inspect.exe');
    const available = process.platform === 'win32' && await io.lstat(exe).then(stat => stat.isFile(), () => false);
    if (!available) return { ok: false, code: 'fbx_reader_unavailable', hint: 'Use a Windows package with the offline FBX reader, or build it with tools/build-fbx.ps1.' };
    const visual = args.as === 'image';
    const result = await run(exe, [section, offset, Math.min(limit, 64), visual ? 'preview' : 'summary', node, animation, time].map(String),
      { input: bytes, signal, timeoutMs: 25000, maxStdout: 1024 * 1024 });
    signal?.throwIfAborted();
    if (!result.ok) return { ok: false, code: result.timedOut ? 'fbx_read_timeout' : 'fbx_read_failed' };
    try {
      const { previews, ...scene } = JSON.parse(result.stdout);
      if (scene.ok !== true) return { ok: false, code: ['fbx_parse_failed', 'fbx_source_invalid', 'fbx_budget_exceeded',
        'fbx_animation_range'].includes(scene.code) ? scene.code : 'fbx_read_failed' };
      const views = ['x-y', 'x-z', 'z-y'];
      if (visual && (!Array.isArray(previews) || previews.length !== views.length)) {
        return { ok: false, code: 'fbx_preview_unavailable', hint: 'The selected scene or node has no previewable mesh vertices. Read the scene as text.' };
      }
      const images = visual ? previews.map((view, i) => ({ name: views[i] + '.png', mimeType: 'image/png', data: encodeFbxPreview(view) })) : [];
      return { ...scene, mode: 'fbx', section, offset, ...(node ? { boundsNodeId: node } : {}),
        ...(animation ? { localPose: { animationId: animation, timeSeconds: time } } : {}),
        ...(visual ? { views, images } : {}),
        content: visual ? 'Orthographic wireframe previews in the source axes, at rest, with up to 150000 edges per view. No materials, skin deformation, or external files were rendered.'
          : 'FBX scene inspection. Texture entries describe references; external files were not opened. Use fbxSection and nextOffset to continue.' };
    } catch { return { ok: false, code: 'fbx_read_failed' }; }
  }

  function run(command, argv, options = {}) {
    return new Promise(resolve => {
      let stdout = '', stderr = '', finished = false, timedOut = false, outputExceeded = false;
      let child;
      const done = (code, error) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', abort);
        resolve({ ok: code === 0 && !timedOut && !outputExceeded, code, timedOut, stdout, stderr, ...(error ? { error: String(error.message || error) } : {}) });
      };
      const abort = () => child?.kill();
      const timer = setTimeout(() => { timedOut = true; abort(); }, options.timeoutMs || 5000);
      try {
        child = childProcess.spawn(command, argv, { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
        child.stdout.setEncoding(options.encoding || 'utf8');
        child.stdout.on('data', text => {
          if (options.maxStdout) {
            if (stdout.length + text.length > options.maxStdout) {
              outputExceeded = true;
              abort();
              return;
            }
            stdout += text;
          } else stdout = (stdout + text).slice(-262144);
        });
        options.signal?.addEventListener('abort', abort, { once: true });
        if (options.signal?.aborted) abort();
        child.stderr.on('data', b => {
          const fragment = b.toString();
          stderr = (stderr + fragment).slice(-32768);
          if (options.onStderr) options.onStderr(fragment);
        });
        child.once('error', error => done(null, error));
        child.once('close', code => done(code));
        child.stdin.on('error', () => {});
        child.stdin.end(options.input || '');
      } catch (error) { done(null, error); }
    });
  }

  async function candidates(names) {
    const found = [];
    for (const name of names.filter(Boolean)) {
      if (nodePath.isAbsolute(name)) { if ((await io.stat(name).catch(() => null))?.isFile()) found.push(name); continue; }
      for (const dir of programFolders()) {
        for (const suffix of process.platform === 'win32' ? ['.exe', ''] : ['']) {
          const candidate = nodePath.join(dir, name + suffix);
          if ((await io.stat(candidate).catch(() => null))?.isFile()) found.push(candidate);
        }
      }
    }
    return [...new Set(found)];
  }

  async function locate(kind, refresh = false) {
    const key = [kind, ...workFolders(), process.env.PATH, process.env.RUYI_BUNDLED_PYTHON, process.env.VIRTUAL_ENV, process.env.IMAGEIO_FFMPEG_EXE, process.env.FFMPEG_BINARY].join('|');
    const previous = cache.get(key);
    if (!refresh && previous && Date.now() - previous.at < 30000 && (!previous.value.path || await io.stat(previous.value.path).catch(() => null))) return previous.value;
    let names = [];
    if (kind === 'python') names = [process.env.RUYI_BUNDLED_PYTHON, process.env.VIRTUAL_ENV && !ofWorkFolder(process.env.VIRTUAL_ENV) && nodePath.join(process.env.VIRTUAL_ENV, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'), 'python3', 'python'];
    if (kind === 'node') names = [!process.pkg && process.execPath, 'node'];
    if (kind === 'ffmpeg') names = [process.env.IMAGEIO_FFMPEG_EXE, process.env.FFMPEG_BINARY, 'ffmpeg'];
    if (kind === 'ffprobe') names = ['ffprobe'];
    if (kind === 'chrome') names = ['chrome', 'chromium', 'chromium-browser', 'msedge',
      ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap(dir => [nodePath.join(dir, 'Google/Chrome/Application/chrome.exe'), nodePath.join(dir, 'Microsoft/Edge/Application/msedge.exe')]),
      ...(process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] : [])];
    let executablePaths = await candidates(names);
    if (kind === 'ffmpeg' && !executablePaths.length) {
      const python = await locate('python', refresh);
      if (python.available) {
        // Locate the wheel's bundled binary without asking imageio to download anything.
        const result = await run(python.path, ['-I', '-B', '-c', 'import importlib.util,pathlib,json; s=importlib.util.find_spec("imageio_ffmpeg"); print(json.dumps([str(p) for p in (pathlib.Path(s.origin).parent/"binaries").glob("ffmpeg-*") if p.is_file()] if s else []))']);
        try { executablePaths = await candidates(JSON.parse(result.stdout.trim())); } catch { /* absent wheel */ }
      }
    }
    if (kind === 'ffprobe' && !executablePaths.length) {
      const ffmpeg = await locate('ffmpeg', refresh);
      if (ffmpeg.available) executablePaths = await candidates([nodePath.join(nodePath.dirname(ffmpeg.path), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')]);
    }
    let value = { available: false, path: null, version: null };
    for (const candidate of executablePaths.slice(0, 8)) {
      // Chrome --version can launch a visible browser on Windows; existence is reported honestly.
      if (kind === 'chrome' && process.platform === 'win32') { value = { available: true, path: candidate, version: null, verification: 'file_exists' }; break; }
      const r = await run(candidate, [kind === 'ffmpeg' || kind === 'ffprobe' ? '-version' : '--version']);
      if (r.ok) { value = { available: true, path: candidate, version: (r.stdout || r.stderr).split(/\r?\n/)[0].slice(0, 180), verification: 'version_command' }; break; }
    }
    if (!value.available) value.hint = kind === 'ffprobe'
      ? 'Install the full FFmpeg distribution and add its bin directory to PATH; imageio-ffmpeg commonly bundles ffmpeg only. audio_inspect can still analyze audio using ffmpeg.'
      : kind === 'ffmpeg' ? 'Install FFmpeg and add its bin directory to PATH, or set IMAGEIO_FFMPEG_EXE to its executable. An installed imageio-ffmpeg wheel is also detected.'
        : `Install ${kind === 'chrome' ? 'Chrome/Chromium/Edge' : kind} and make its executable available on PATH.`;
    cache.set(key, { at: Date.now(), value });
    return value;
  }

  async function dependencies(refresh) {
    const result = {}, capabilities = {};
    for (const kind of ['ffmpeg', 'ffprobe', 'chrome', 'python', 'node']) result[kind] = await locate(kind, refresh);
    // 图像遮盖/派生管线(13bc 的原生处理器)能不能真的起来 —— 这决定 file_read 的视觉分支与
    // 渲染件能不能经保护交付。这里不自己猜:问 13 层注册的 hook;没有 hook(或它抛非预期错)就
    // 老实说 not_loaded,绝不写 available:true。
    try {
      const probe = MediaImageHooks && typeof MediaImageHooks.availability === 'function' ? await MediaImageHooks.availability() : null;
      // 渲染/遮盖管线的处理器不是「可执行依赖」(没有 hint/path 那套形状),所以放在 capabilities 下,
      // 不混进 dependencies —— 那个表有既有的逐项形状契约(media-harness.test.js 会逐项断言)。
      capabilities.imageProcessor = probe && typeof probe.available === 'boolean' ? probe : { available: false, path: null, reason: 'not_loaded' };
    } catch { capabilities.imageProcessor = { available: false, path: null, reason: 'not_loaded' }; }
    return { ok: true, dependencies: result, capabilities, installsPerformed: false };
  }

  // 检查器看的是临时副本:报错换回用户自己的文件名,去掉 Node / Python 自己的栈,另给行号。
  function syntaxProblem(raw, candidate, file) {
    let text = String(raw || '').replace(/\r\n/g, '\n');
    if (candidate) for (const name of [require('node:url').pathToFileURL(candidate).href, candidate]) text = text.split(name).join(file);
    let lines = text.split('\n').filter(line => !/^\s+at .*(?::\d+|<anonymous>)\)?$|^Node\.js v\d/.test(line));
    const first = lines.findIndex(line => line.startsWith(file + ':') || line.includes('File "' + file + '", line '));
    if (first > 0) lines = lines.slice(first);
    text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const at = first < 0 ? null : /^(?::|", line )(\d+)/.exec(text.slice(text.indexOf(file) + file.length));
    return { error: text.slice(0, 6000), ...(at ? { line: Number(at[1]) } : {}) };
  }

  async function checkSyntax(file, content) {
    const extension = nodePath.extname(file).toLowerCase(), kind = extension === '.py' ? 'python' : /\.(?:js|mjs|cjs)$/.test(extension) ? 'node' : '';
    if (!kind && extension !== '.json') return { ok: false, code: 'unsupported_syntax', error: 'Parse-only checks support .py, .js, .mjs, .cjs and .json.', executed: false };
    if (Buffer.byteLength(content, "utf8") > 1024 * 1024) return { ok: false, code: "source_too_large", error: "Syntax checks accept at most 1MB of source.", executed: false };
    if (extension === '.json') {
      try { JSON.parse(content.replace(/^\uFEFF/, '')); return { ok: true, valid: true, language: 'json', executed: false }; }
      catch (error) { return { ok: false, valid: false, code: 'syntax_error', language: 'json', error: error.message, executed: false }; }
    }
    const executable = await locate(kind);
    if (!executable.available) return { ok: false, code: 'dependency_missing', dependency: kind, hint: executable.hint, executed: false };
    let result, candidate = '';
    if (kind === 'python') result = await run(executable.path, ['-I', '-c', 'import ast,sys; ast.parse(sys.stdin.buffer.read().decode("utf-8-sig"), filename=sys.argv[1])', file], { input: content, timeoutMs: 10000 });
    else {
      const directory = await io.mkdtemp(nodePath.join(nodeOs.tmpdir(), 'ruyi-syntax-'));
      try {
        // Node determines .js semantics from the nearest package.json, not the temp directory.
        let candidateExtension = extension;
        if (extension === '.js') {
          // Dependency .js files default to CommonJS even when their package omits type.
          if (nodePath.resolve(file).split(nodePath.sep).includes('node_modules')) candidateExtension = '.cjs';
          let current = nodePath.dirname(nodePath.resolve(file));
          while (nodePath.basename(current) !== 'node_modules') {
            let packageText;
            try { packageText = await io.readFile(nodePath.join(current, 'package.json'), 'utf8'); }
            catch (error) { if (error.code !== 'ENOENT') throw error; }
            if (packageText !== undefined) {
              const packageType = JSON.parse(packageText.replace(/^\uFEFF/, '')).type;
              if (packageType === 'module') candidateExtension = '.mjs';
              else if (packageType === 'commonjs') candidateExtension = '.cjs';
              break;
            }
            const parent = nodePath.dirname(current);
            if (parent === current) break;
            current = parent;
          }
        }
        candidate = nodePath.join(directory, 'candidate' + candidateExtension);
        await io.writeFile(candidate, content, 'utf8');
        result = await run(executable.path, ['--check', candidate], { timeoutMs: 10000 });
      } finally { await io.rm(directory, { recursive: true, force: true }); }
    }
    return { ok: result.ok, valid: result.ok, language: kind === 'node' ? 'javascript' : 'python', executed: false,
      ...(result.ok ? {} : { code: result.timedOut ? 'syntax_check_timeout' : 'syntax_error', ...syntaxProblem(result.stderr || result.error || result.stdout, candidate, file) }) };
  }

  function audioCollector(start, interval, limit) {
    let pending = '', frame = null;
    const windows = new Map();
    const channels = new Map();
    let integratedLufs = null, loudnessRangeLu = null, measuredEnd = 0;
    const commit = () => {
      if (!frame) return;
      const time = start + frame.time;
      measuredEnd = Math.max(measuredEnd, frame.time + 0.1);
      const index = Math.floor(frame.time / interval);
      if (!windows.has(index) && windows.size < limit) windows.set(index, { startSeconds: start + index * interval, endSeconds: time + 0.1, peakDbfs: null, rmsDbfs: null, momentaryLufs: null, shortTermLufs: null });
      const window = windows.get(index);
      const maximum = (a, b) => a == null ? b : b == null ? a : Math.max(a, b);
      for (const [key, raw] of Object.entries(frame.values)) {
        const value = finite(raw);
        if (key === 'r128.I') integratedLufs = value;
        if (key === 'r128.LRA') loudnessRangeLu = value;
        if (window) {
          window.endSeconds = time + 0.1;
          if (key === 'astats.Overall.Peak_level') window.peakDbfs = maximum(window.peakDbfs, value);
          if (key === 'astats.Overall.RMS_level') window.rmsDbfs = maximum(window.rmsDbfs, value);
          if (key === 'r128.M') window.momentaryLufs = value;
          if (key === 'r128.S') window.shortTermLufs = value;
        }
        const match = /^astats\.(\d+)\.(Peak_level|RMS_level)$/.exec(key);
        if (match) {
          const channel = Number(match[1]);
          if (!channels.has(channel)) channels.set(channel, { channel, peakDbfs: null, maxWindowRmsDbfs: null });
          const row = channels.get(channel);
          const field = match[2] === 'Peak_level' ? 'peakDbfs' : 'maxWindowRmsDbfs';
          row[field] = maximum(row[field], value);
        }
      }
    };
    const line = fragment => {
      const timestamp = /\bpts_time:([\d.e+-]+)/.exec(fragment);
      if (timestamp) { commit(); frame = { time: Number(timestamp[1]), values: {} }; }
      const match = /lavfi\.((?:r128|astats)\.[\w.]+)=([^\s]+)/.exec(fragment);
      if (match && frame) frame.values[match[1]] = match[2];
    };
    return {
      feed(fragment) { pending += fragment; const lines = pending.split(/\r?\n/); pending = lines.pop().slice(-8192); for (const entry of lines) line(entry); },
      finish() {
        line(pending); commit();
        const curve = [...windows.values()];
        return { measuredSeconds: measuredEnd, integratedLufs, loudnessRangeLu, channels: [...channels.values()], curve,
          nearClipWindows: curve.filter(w => w.peakDbfs != null && w.peakDbfs >= -0.1).map(w => ({ startSeconds: w.startSeconds, endSeconds: w.endSeconds, peakDbfs: w.peakDbfs })) };
      },
    };
  }

  async function inspectAudio(file, args) {
    if (!/\.(wav|mp3|m4a|mp4|aac|flac|ogg|opus|webm|mkv|aif|aiff|wma)$/i.test(file)) return { ok: false, code: 'unsupported_media', error: 'Use a local audio/video container; playlists and external media references are not accepted.' };
    const ffmpeg = await locate('ffmpeg');
    if (!ffmpeg.available) return { ok: false, code: 'dependency_missing', dependency: 'ffmpeg', hint: ffmpeg.hint };
    const start = bounded(args.startSeconds, 0, 0, 86400);
    const duration = bounded(args.durationSeconds, 120, 0.1, 1800);
    const interval = Math.max(bounded(args.windowSeconds, 1, 0.1, 60), duration / 600);
    const stream = Math.floor(bounded(args.stream, 0, 0, 63));
    const collector = audioCollector(start, interval, 601);
    const result = await run(ffmpeg.path, ['-nostdin', '-hide_banner', '-nostats', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'wav,mp3,mov,matroska,webm,ogg,flac,aac,aiff,asf', '-ss', String(start), '-i', file,
      '-t', String(duration), '-map', `0:a:${stream}`, '-vn', '-sn', '-dn', '-af', 'ebur128=metadata=1:peak=true,astats=metadata=1:reset=1:measure_perchannel=Peak_level+RMS_level:measure_overall=Peak_level+RMS_level,ametadata=mode=print', '-f', 'null', '-'],
    { timeoutMs: 60000, onStderr: fragment => collector.feed(fragment) });
    if (!result.ok) return { ok: false, code: result.timedOut ? 'media_timeout' : 'audio_decode_failed', error: (result.error || result.stderr).slice(-4000), hint: 'Check the audio stream index and media format; try a shorter durationSeconds window.' };
    const analysis = collector.finish();
    if (!analysis.curve.length) return { ok: false, code: 'audio_measurement_missing', error: 'FFmpeg returned no audio measurement frames.' };
    return { ok: true, path: file, stream, startSeconds: start, requestedSeconds: duration, windowSeconds: interval, ...analysis,
      nextStartSeconds: analysis.measuredSeconds >= duration - 0.1 ? start + duration : null,
      measurement: 'EBU R128 loudness; sample peak dBFS; per-window maximum RMS dBFS',
      nearClipThresholdDbfs: -0.1, listeningPerformed: false,
      note: 'Objective signal analysis, not listening. Near-clip windows flag sample peaks at or above -0.1 dBFS; they do not prove audible distortion. Use file_read on visual evidence and user playback for subjective review.' };
  }
  return { dependencies, locate, checkSyntax, inspectAudio, audioCollector, isVideoPath, videoFrames, ffmpegVideoTrack, ffmpegFrameSeconds, inspectFbx };
})();
