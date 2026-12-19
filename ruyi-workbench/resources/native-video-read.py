"""Decode bounded stills from a local video snapshot supplied on stdin."""

import base64
import io
import json
import math
import os
import sys


MAX_SOURCE_BYTES = 128 * 1024 * 1024
MAX_PIXELS = 8_294_400
MAX_SIDE = 960
MAX_GRABS = 12_000
MAX_DRIFT_MS = 5_000
MAX_TOTAL_PNG_WIRE = 16 * 1024 * 1024
MOTION_PERMILLE = 4
CUT_PERMILLE = 140


class VideoRefusal(Exception):
    pass


def worker_options(demuxer):
    formats = {'mov': 'mov', 'matroska': 'matroska,webm', 'avi': 'avi'}
    whitelist = formats.get(demuxer)
    if whitelist is None:
        raise VideoRefusal('video_format_unsupported')
    options = (f'protocol_whitelist;ruyi-no-external-io|format_whitelist;{whitelist}'
               f'|input_format;{demuxer}|max_pixels;{MAX_PIXELS}')
    if demuxer == 'mov':
        options += '|enable_drefs;0|use_absolute_path;0'
    return options


def read_targets(raw):
    targets = json.loads(raw)
    if (not isinstance(targets, list) or not 1 <= len(targets) <= 24
            or any(type(value) is not int for value in targets)
            or not 0 <= targets[0] <= 86_400_000
            or any(not 250 <= right - left <= 30_000 for left, right in zip(targets, targets[1:]))):
        raise VideoRefusal('video_options_invalid')
    return targets


def encode_frame(cv2, frame, encoding="png"):
    height, width = frame.shape[:2]
    if not 1 <= width * height <= MAX_PIXELS:
        raise VideoRefusal('video_limits_exceeded')
    if max(width, height) > MAX_SIDE:
        scale = MAX_SIDE / max(width, height)
        frame = cv2.resize(frame, (max(1, round(width * scale)), max(1, round(height * scale))),
                           interpolation=cv2.INTER_AREA)
    if encoding == "jpeg":
        ok, encoded = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
    else:
        ok, encoded = cv2.imencode(".png", frame)
    if not ok or encoded.size > 4 * 1024 * 1024:
        raise VideoRefusal('video_decode_failed')
    return base64.b64encode(encoded).decode('ascii')


def timestamp_ms(cv2, capture):
    value = capture.get(cv2.CAP_PROP_POS_MSEC)
    if not math.isfinite(value) or value < 0:
        raise VideoRefusal('video_timestamp_invalid')
    return round(value)


def indexed_request(request):
    fields = {'firstFrame', 'endFrame', 'overviewCount', 'encoding'}
    if (set(request) != fields or request['encoding'] not in ('png', 'jpeg')
            or any(type(request[key]) is not int for key in fields - {'encoding'})):
        raise VideoRefusal('video_options_invalid')
    start, end, count = request['firstFrame'], request['endFrame'], request['overviewCount']
    if not (0 <= start < end <= MAX_GRABS and 0 <= count <= 24 - (end - start)):
        raise VideoRefusal('video_options_invalid')
    return start, end, count


def frame_timestamp_us(cv2, capture, previous):
    # Keep decoder precision. Do not infer timestamps by dividing a frame
    # number by nominal FPS, which breaks on variable-rate tracks.
    ms = capture.get(cv2.CAP_PROP_POS_MSEC)
    if not math.isfinite(ms) or not 0 <= ms <= 86_400_000:
        raise VideoRefusal('video_timestamp_invalid')
    us = round(ms * 1000)
    if us <= previous:
        raise VideoRefusal('video_timestamp_invalid')
    return us


def adaptive_request(request):
    fields = {'priorityRanges', 'count', 'encoding'}
    if (set(request) != fields or request['encoding'] not in ('png', 'jpeg')
            or type(request['count']) is not int or not 1 <= request['count'] <= 24
            or not isinstance(request['priorityRanges'], list) or len(request['priorityRanges']) > 8):
        raise VideoRefusal('video_options_invalid')
    windows = []
    for pair in request['priorityRanges']:
        if (not isinstance(pair, list) or len(pair) != 2 or any(type(t) is not int for t in pair)
                or not 0 <= pair[0] < pair[1] <= 86_400_000):
            raise VideoRefusal('video_options_invalid')
        windows.append((pair[0] * 1000, pair[1] * 1000))
    return windows


def choose_adaptive(timestamps, changes, windows, limit):
    # Scores are composite pixel change in thousandths. They indicate likely cuts
    # and movement, not an assessment of semantic significance or quality.
    n = len(timestamps)
    if n < 2:
        raise VideoRefusal('video_no_frames')
    hits = [[i for i, t in enumerate(timestamps) if start <= t < end] for start, end in windows]
    cuts = sorted((i for i, value in enumerate(changes) if value >= CUT_PERMILLE),
                  key=lambda i: -changes[i])
    moving = sum(1 for value in changes if value >= MOTION_PERMILLE)
    # Low motion clips need few images. Places of interest get the first
    # share of the budget and add capacity even in a static recording.
    seconds = (timestamps[-1] - timestamps[0]) / 1_000_000
    demand = 2 + min(6, int(seconds / 10)) + min(6, math.ceil(6 * moving / n))
    demand += 2 * len(cuts) + sum(min(3, len(group)) for group in hits)
    budget = min(n, limit, demand)
    selected = {}

    def add(i, reason):
        if len(selected) < budget:
            selected.setdefault(i, reason)

    # First cover as many priority windows as budget allows, including any
    # requested intersection. An empty interval must never claim a nearby hit.
    for group, (start, end) in zip(hits, windows):
        if group and not any(i in selected for i in group):
            add(max(group, key=lambda i: (changes[i], -abs(2 * timestamps[i] - start - end))), 'priority')
    if cuts:
        add(cuts[0], 'change')
    elif budget == 1:
        add(max(range(n), key=lambda i: (changes[i], -abs(n - 1 - 2 * i))), 'context')
    add(0, 'context')
    add(n - 1, 'context')
    for group in hits:
        if group:
            add(group[0], 'priority')
            add(group[-1], 'priority')
    # Keep both sides of high-contrast cuts. Suppress adjacent peaks from
    # the same transition to avoid spending all slots on a single flash.
    peaks = []
    for i in cuts:
        if len(selected) >= budget:
            break
        if all(abs(timestamps[j] - timestamps[i]) >= 150000 for j in peaks):
            peaks.append(i)
            add(i, 'change')
            add(i - 1, 'before_change')
    # Fill remaining slots by time distance weighted by local motion.
    # Maintain a nearest-neighbour distance for O(limit * n) work.
    distance = [timestamps[-1] + 1] * n
    newly_added = list(selected)
    while len(selected) < budget:
        for i in newly_added:
            t = timestamps[i]
            distance = [min(d, abs(t - ts)) for d, ts in zip(distance, timestamps)]
        best = max(range(n), key=lambda i: distance[i] * (30 + min(100, changes[i])))
        add(best, 'motion' if changes[best] >= MOTION_PERMILLE else 'context')
        newly_added = [best]
    return selected


def index_timeline(cv2, video, params, changes=None):
    # Overview frames require a decoded count, not the container's estimate.
    # Reserve half the grab budget for the second pass over the same bytes.
    timestamps = []
    thumb = None
    with cv2.VideoCapture(io.BytesIO(video), cv2.CAP_FFMPEG, params) as capture:
        if not capture.isOpened() or capture.getBackendName() != 'FFMPEG':
            raise VideoRefusal('video_decode_failed')
        if not 1 <= capture.get(cv2.CAP_PROP_FRAME_WIDTH) * capture.get(cv2.CAP_PROP_FRAME_HEIGHT) <= MAX_PIXELS:
            raise VideoRefusal('video_limits_exceeded')
        while capture.grab():
            if len(timestamps) >= MAX_GRABS // 2:
                raise VideoRefusal('video_limits_exceeded')
            timestamps.append(frame_timestamp_us(cv2, capture, timestamps[-1] if timestamps else -1))
            if changes is not None:
                ok, frame = capture.retrieve()
                if not ok or frame is None:
                    raise VideoRefusal('video_decode_failed')
                if not 1 <= frame.shape[0] * frame.shape[1] <= MAX_PIXELS:
                    raise VideoRefusal('video_limits_exceeded')
                previous = thumb
                thumb = cv2.resize(frame, (48, 27), interpolation=cv2.INTER_AREA)
                score = 0
                if previous is not None:
                    # Preserve small actors moving on a static stage. A global
                    # mean alone can miss a whole gesture in a motion preview.
                    delta = cv2.absdiff(thumb, previous)
                    global_change = sum(cv2.mean(delta)[:3]) / 765
                    tiles = cv2.resize(delta, (8, 3), interpolation=cv2.INTER_AREA)
                    peak = cv2.minMaxLoc(cv2.cvtColor(tiles, cv2.COLOR_BGR2GRAY))[1] / 255
                    score = (global_change + peak) / 2
                changes.append(round(score * 1000))
    return timestamps


def sample_indexed(cv2, capture, metadata, spec, encoding, timeline, selection=None, changes=None):
    if selection is None:
        start, end, count = spec
        targets = set(range(start, end))
        if count:
            if len(timeline) < end:
                raise VideoRefusal('video_no_frames')
            targets.update(i * len(timeline) // count for i in range(count))
    else:
        targets = selection
    frames, image_bytes, previous = [], 0, -1
    # A seek can land on a neighbouring keyframe. Sequential decoding keeps
    # indices exact, including when PTS spacing changes. Check for a second
    # frame even when selecting just frame zero to reject attached cover art.
    for index in range(max(2, max(targets) + 1)):
        if not capture.grab():
            raise VideoRefusal('video_no_frames')
        timestamp = frame_timestamp_us(cv2, capture, previous)
        if timeline is not None and (index >= len(timeline) or timestamp != timeline[index]):
            raise VideoRefusal('video_timestamp_invalid')
        previous = timestamp
        if index not in targets:
            continue
        ok, frame = capture.retrieve()
        if not ok or frame is None:
            raise VideoRefusal('video_decode_failed')
        encoded = encode_frame(cv2, frame, encoding)
        image_bytes += len(encoded)
        if image_bytes > MAX_TOTAL_PNG_WIRE:
            raise VideoRefusal('video_limits_exceeded')
        frames.append({'frameIndex': index, 'timestampUs': timestamp, encoding: encoded})
        if selection is not None:
            frames[-1].update(reason=selection[index], changePermille=changes[index])
    result = {'metadata': metadata, 'frames': frames, 'indexedCount': len(timeline) if timeline is not None else None}
    if selection is not None:
        result['lastTimestampUs'] = timeline[-1]
    return result


def sample_frames(cv2, video, request):
    indexed = indexed_request(request) if isinstance(request, dict) and 'firstFrame' in request else None
    adaptive = isinstance(request, dict) and 'priorityRanges' in request
    windows = adaptive_request(request) if adaptive else None
    overview = isinstance(request, dict) and not indexed and not adaptive
    if overview and (set(request) not in ({'count'}, {'count', 'encoding'}) or type(request['count']) is not int
                     or not 0 <= request['count'] <= 24 or request.get('encoding', 'png') not in ('png', 'jpeg')):
        raise VideoRefusal('video_options_invalid')
    targets = None if isinstance(request, dict) else read_targets(json.dumps(request))
    params = [cv2.CAP_PROP_N_THREADS, 1,
              cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 5000,
              cv2.CAP_PROP_READ_TIMEOUT_MSEC, 5000]
    # Custom seekable AVIO supplies the sole input. The allowlisted demuxer has
    # no filename and all secondary protocols are denied at open.
    changes = [] if adaptive else None
    timeline = index_timeline(cv2, video, params, changes) if adaptive or (indexed and indexed[2]) else None
    with cv2.VideoCapture(io.BytesIO(video), cv2.CAP_FFMPEG, params) as capture:
        if not capture.isOpened() or capture.getBackendName() != 'FFMPEG':
            raise VideoRefusal('video_decode_failed')
        width = capture.get(cv2.CAP_PROP_FRAME_WIDTH)
        height = capture.get(cv2.CAP_PROP_FRAME_HEIGHT)
        if not 1 <= width * height <= MAX_PIXELS:
            raise VideoRefusal('video_limits_exceeded')
        fps = capture.get(cv2.CAP_PROP_FPS)
        total = capture.get(cv2.CAP_PROP_FRAME_COUNT)
        has_fps = math.isfinite(fps) and 0 < fps <= 240
        duration = round(1000 * total / fps) if has_fps and math.isfinite(total) and 0 < total <= 100_000_000 else None
        metadata = {'width': round(width), 'height': round(height), 'estimatedFps': fps if has_fps else None,
                    'estimatedDurationMs': duration if duration is None or duration <= 86_400_000 else None}
        if indexed or adaptive:
            selected = choose_adaptive(timeline, changes, windows, request['count']) if adaptive else None
            return sample_indexed(cv2, capture, metadata, indexed, request['encoding'], timeline, selected, changes)
        if overview:
            return sample_overview(cv2, capture, metadata, request['count'], request.get('encoding', 'png'))
        frames = []
        image_bytes = 0
        budget_reached = False
        previous = None
        distinct = 0
        if targets[0]:
            if not capture.grab():
                raise VideoRefusal('video_no_frames')
            previous = timestamp_ms(cv2, capture)
            distinct = 1
            if not capture.set(cv2.CAP_PROP_POS_MSEC, targets[0]):
                raise VideoRefusal('video_timestamp_invalid')

        for _ in range(MAX_GRABS):
            if not capture.grab():
                break
            timestamp = timestamp_ms(cv2, capture)
            if previous is not None and timestamp < previous:
                raise VideoRefusal('video_timestamp_invalid')
            if timestamp == previous:
                continue
            previous = timestamp
            distinct += 1
            # Require a timeline, even if only one still was requested. An
            # attached cover image can produce one decoded frame at time zero.
            if len(frames) == len(targets):
                if distinct >= 2:
                    break
                continue
            requested = targets[len(frames)]
            if timestamp < requested:
                continue
            if timestamp > requested + MAX_DRIFT_MS:
                break
            ok, frame = capture.retrieve()
            if not ok or frame is None:
                raise VideoRefusal('video_decode_failed')
            encoded = encode_frame(cv2, frame)
            if image_bytes + len(encoded) > MAX_TOTAL_PNG_WIRE:
                budget_reached = True
                break
            image_bytes += len(encoded)
            frames.append({'requestedMs': requested, 'timestampMs': timestamp, 'png': encoded})
            if len(frames) == len(targets) and distinct >= 2:
                break
        else:
            raise VideoRefusal('video_limits_exceeded')

        if not frames or distinct < 2:
            raise VideoRefusal('video_no_frames')
        return {'metadata': metadata, 'frames': frames, 'targets': targets, 'budgetReached': budget_reached}


def sample_overview(cv2, capture, metadata, count, encoding):
    if not count:
        if not capture.grab():
            raise VideoRefusal('video_no_frames')
        return {'metadata': metadata, 'frames': [], 'targets': [], 'budgetReached': False}
    duration = metadata['estimatedDurationMs']
    if duration is None or duration < 2:
        raise VideoRefusal('video_duration_unavailable')
    if not capture.grab():
        raise VideoRefusal('video_no_frames')
    first = timestamp_ms(cv2, capture)
    if not capture.grab() or timestamp_ms(cv2, capture) <= first:
        raise VideoRefusal('video_no_frames')
    # Sample the centers of fixed time bins. Skip unattainable timestamps
    # rather than substituting frames from a different part of the clip.
    targets = sorted({round(duration * (i + 0.5) / count) for i in range(count)})
    frames = []
    image_bytes = 0
    budget_reached = False
    for target in targets:
        if not capture.set(cv2.CAP_PROP_POS_MSEC, target):
            continue
        for _ in range(360):
            if not capture.grab():
                break
            timestamp = timestamp_ms(cv2, capture)
            if timestamp < target:
                continue
            if timestamp <= target + MAX_DRIFT_MS and (not frames or timestamp > frames[-1]['timestampMs']):
                ok, frame = capture.retrieve()
                if ok and frame is not None:
                    encoded = encode_frame(cv2, frame, encoding)
                    if image_bytes + len(encoded) > MAX_TOTAL_PNG_WIRE:
                        budget_reached = True
                        break
                    image_bytes += len(encoded)
                    frames.append({'requestedMs': target, 'timestampMs': timestamp, encoding: encoded})
            break
        if budget_reached:
            break
    if not frames:
        raise VideoRefusal('video_no_frames')
    return {'metadata': metadata, 'frames': frames, 'targets': targets, 'budgetReached': budget_reached}


def main():
    try:
        demuxer, raw_targets = sys.argv[1:]
        if os.environ.get('OPENCV_FFMPEG_CAPTURE_OPTIONS') != worker_options(demuxer):
            raise VideoRefusal('video_decoder_unavailable')
        request = json.loads(raw_targets)
        source = sys.stdin.buffer.read(MAX_SOURCE_BYTES + 1)
        if not 1 <= len(source) <= MAX_SOURCE_BYTES:
            raise VideoRefusal('video_source_invalid')
        import cv2
        result = {'ok': True, **sample_frames(cv2, source, request)}
    except VideoRefusal as error:
        result = {'ok': False, 'code': str(error)}
    except (ImportError, OSError):
        result = {'ok': False, 'code': 'video_decoder_unavailable'}
    except Exception:
        result = {'ok': False, 'code': 'video_decode_failed'}
    print(json.dumps(result, separators=(',', ':')))


if __name__ == '__main__':
    main()
