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


def index_timeline(cv2, video, params):
    # Overview frames require a decoded count, not the container's estimate.
    # Reserve half the grab budget for the second pass over the same bytes.
    timestamps = []
    with cv2.VideoCapture(io.BytesIO(video), cv2.CAP_FFMPEG, params) as capture:
        if not capture.isOpened() or capture.getBackendName() != 'FFMPEG':
            raise VideoRefusal('video_decode_failed')
        if not 1 <= capture.get(cv2.CAP_PROP_FRAME_WIDTH) * capture.get(cv2.CAP_PROP_FRAME_HEIGHT) <= MAX_PIXELS:
            raise VideoRefusal('video_limits_exceeded')
        while capture.grab():
            if len(timestamps) >= MAX_GRABS // 2:
                raise VideoRefusal('video_limits_exceeded')
            timestamps.append(frame_timestamp_us(cv2, capture, timestamps[-1] if timestamps else -1))
    return timestamps


def sample_indexed(cv2, capture, metadata, spec, encoding, timeline):
    start, end, count = spec
    targets = set(range(start, end))
    if count:
        if len(timeline) < end:
            raise VideoRefusal('video_no_frames')
        targets.update(i * len(timeline) // count for i in range(count))
    frames, image_bytes, previous = [], 0, -1
    # A seek can land on a neighbouring keyframe. Sequential decoding keeps
    # indices exact, including when PTS spacing changes. Check for a second
    # frame even when selecting just frame zero to reject attached cover art.
    for index in range(max(2, max(targets) + 1)):
        if not capture.grab():
            raise VideoRefusal('video_no_frames')
        timestamp = frame_timestamp_us(cv2, capture, previous)
        if count and (index >= len(timeline) or timestamp != timeline[index]):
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
    return {'metadata': metadata, 'frames': frames, 'indexedCount': len(timeline) if count else None}


def sample_frames(cv2, video, request):
    indexed = indexed_request(request) if isinstance(request, dict) and 'firstFrame' in request else None
    overview = isinstance(request, dict) and not indexed
    if overview and (set(request) not in ({'count'}, {'count', 'encoding'}) or type(request['count']) is not int
                     or not 0 <= request['count'] <= 24 or request.get('encoding', 'png') not in ('png', 'jpeg')):
        raise VideoRefusal('video_options_invalid')
    targets = None if overview or indexed else read_targets(json.dumps(request))
    params = [cv2.CAP_PROP_N_THREADS, 1,
              cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 5000,
              cv2.CAP_PROP_READ_TIMEOUT_MSEC, 5000]
    # Custom seekable AVIO supplies the sole input. The allowlisted demuxer has
    # no filename and all secondary protocols are denied at open.
    timeline = index_timeline(cv2, video, params) if indexed and indexed[2] else None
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
        if indexed:
            return sample_indexed(cv2, capture, metadata, indexed, request['encoding'], timeline)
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
