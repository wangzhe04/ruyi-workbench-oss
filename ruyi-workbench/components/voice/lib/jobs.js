'use strict';
// Jobs of the voice component: one folder each, below <studio>/jobs/<id>.
//   request.json     what was asked. It is there before the job is accepted, so any later process can do the work again.
//   claim-<n>.json   which process works on it. The next number takes over from a process that is gone.
//   state.json       progress and heartbeat, or how it ended without a result
//   cancel           somebody asked to stop
//   out/             the result. It appears at once, by one rename, with receipt.json inside
// Speaking is quick, local and free, so a job that lost its process is simply done again when somebody asks for it.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { problem } = require('./speech');
const text = require('./text');
const { render } = require('./render');
const mouth = require('./mouth');
const subtitles = require('./subtitles');

const SCHEMA = 'ruyi.hyperlink.v1', PROFILE = 'voice', BEAT_MS = 1500, GONE_MS = 10000, ACTIVE = 3, CUES = 1024, SHOWN = 240;
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
// The id a request key leads to. The workbench works it out as well, so a lost answer can be asked for again.
const keyed = key => sha(SCHEMA + '/' + PROFILE + '/' + key).slice(0, 32);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// Virus scanners and indexers hold new files for a moment.
async function patient(work) {
  for (let wait = 20; ; wait *= 2) {
    try { return await work(); }
    catch (e) { if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || wait > 1500) throw e; await pause(wait); }
  }
}
async function writeJson(file, value) {
  const part = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(part, JSON.stringify(value), { flag: 'wx' });
  try { await patient(() => fsp.rename(part, file)); } catch (e) { await fsp.rm(part, { force: true }).catch(() => {}); throw e; }
}
async function readJson(file) {
  for (let tries = 0; ; tries++) {
    try { return JSON.parse(await fsp.readFile(file, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; if (tries >= 4) return null; await pause(20); }
  }
}
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
async function digest(file) {
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1 << 20 })) { hash.update(chunk); bytes += chunk.length; }
  return { sha256: hash.digest('hex'), bytes };
}

class Jobs {
  constructor({ root, speech, version, beatMs = BEAT_MS }) {
    this.beatMs = beatMs; this.root = path.join(root, 'jobs'); this.speech = speech; this.version = version; this.instance = crypto.randomBytes(8).toString('hex');
    this.local = new Map(); this.active = 0; this.waiting = [];
  }
  folder(id) { return path.join(this.root, id); }

  // ---- starting ----
  // accepted() is called when there is a job. An error before that means that nothing was done.
  async submit(args, accepted = () => {}, waitMs = 3000) {
    const { idempotencyKey: key, ...rest } = args;
    if (key !== undefined && (typeof key !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(key))) throw problem('arguments', 'idempotencyKey must have 8 to 64 letters, digits, - or _.');
    const asked = text.request(rest), stamp = sha(JSON.stringify(asked));
    const id = key === undefined ? crypto.randomBytes(16).toString('hex') : keyed(key), folder = this.folder(id);
    // A repeated key is the same job. This also answers when a voice was removed since.
    let known = await readJson(path.join(folder, 'request.json'));
    if (!known) {
      // Missing voices and unknown names are told now, before there is a job.
      const installed = await this.speech.voices();
      try { text.plan(asked, installed); }
      catch (e) { if (!installed.length && this.speech.trouble) e.message += ' Windows answered: ' + this.speech.trouble; throw e; }
      await fsp.mkdir(this.root, { recursive: true });
      const fresh = path.join(this.root, '.new-' + crypto.randomBytes(6).toString('hex'));
      await fsp.mkdir(fresh);
      await fsp.writeFile(path.join(fresh, 'request.json'), JSON.stringify({ schema: 1, id, sha256: stamp, createdAt: new Date().toISOString(), request: asked }));
      try { await patient(() => fs.existsSync(folder) ? Promise.reject(Object.assign(new Error(), { code: 'EEXIST' })) : fsp.rename(fresh, folder)); }
      catch (e) { await fsp.rm(fresh, { recursive: true, force: true }).catch(() => {}); known = await readJson(path.join(folder, 'request.json')); if (!known) throw e; }
    }
    accepted();
    if (known && known.sha256 !== stamp) throw Object.assign(problem('key_used', 'This idempotencyKey belongs to another request. Leave it out to start a new job.'), { refused: true });
    // Most scripts are done within this time. The caller then has the result in one answer.
    for (const until = Date.now() + waitMs; ;) {
      const view = await this.status(id), left = until - Date.now(), job = this.local.get(id);
      if (view.state !== 'running' || left <= 0) return view;
      await (job?.promise ? Promise.race([job.promise, pause(left)]) : pause(Math.min(left, 100)));
    }
  }
  // Works on a job in this process. Nobody else does: the claim with the next number can be created only once.
  async start(id) {
    const folder = this.folder(id);
    if (this.local.has(id)) return true;
    const job = { id, stage: 'queued', progress: 0, control: new AbortController() };
    this.local.set(id, job);
    try {
      const last = await this.claims(folder);
      job.number = last.number + 1;
      await fsp.writeFile(path.join(folder, 'claim-' + job.number + '.json'), JSON.stringify({ instance: this.instance, pid: process.pid, at: Date.now() }), { flag: 'wx' });
      // The job may have been finished while this claim was written.
      if (fs.existsSync(path.join(folder, 'out'))) { this.local.delete(id); return false; }
    } catch (e) {
      this.local.delete(id);
      if (e.code === 'EEXIST') return false;
      throw e;
    }
    job.promise = this.work(job).finally(() => { clearInterval(job.timer); this.local.delete(id); });
    return true;
  }
  async claims(folder) {
    const numbers = (await fsp.readdir(folder)).map(name => Number(/^claim-(\d{1,6})\.json$/.exec(name)?.[1])).filter(Boolean), number = Math.max(0, ...numbers);
    return { number, owner: number ? await readJson(path.join(folder, 'claim-' + number + '.json')) : null };
  }
  async slot(job) {
    const { signal } = job.control;
    if (this.active < ACTIVE) { this.active++; return; }
    await new Promise((resolve, reject) => {
      const row = { job, resolve };
      this.waiting.push(row);
      signal.addEventListener('abort', () => { const at = this.waiting.indexOf(row); if (at >= 0) { this.waiting.splice(at, 1); reject(problem('cancelled', 'Cancelled.')); } }, { once: true });
    });
  }
  leave() { const next = this.waiting.shift(); if (next) next.resolve(); else this.active--; }
  async work(job) {
    const folder = this.folder(job.id), stateFile = path.join(folder, 'state.json'), stopFile = path.join(folder, 'cancel');
    const staging = path.join(folder, 'work-' + job.number + '-' + crypto.randomBytes(3).toString('hex'));
    const tell = extra => writeJson(stateFile, { state: 'running', stage: job.stage, progress: job.progress, claim: job.number, at: Date.now(), ...extra });
    let slot = false, busy = false, spoken = '';
    try {
      await tell();
      job.timer = setInterval(async () => {
        if (busy) return;
        busy = true;
        try { if (fs.existsSync(stopFile)) job.control.abort(); await tell(); } catch { /* the next beat tries again */ } finally { busy = false; }
      }, this.beatMs);
      if (fs.existsSync(stopFile)) throw problem('cancelled', 'Cancelled.');
      await this.slot(job);
      slot = true;
      job.stage = 'speaking';
      // What an earlier process left behind.
      for (const name of await fsp.readdir(folder)) if (/^work-/.test(name)) await fsp.rm(path.join(folder, name), { recursive: true, force: true }).catch(() => {});
      await fsp.mkdir(staging);
      const { request } = await readJson(path.join(folder, 'request.json')), plan = text.plan(request, await this.speech.voices());
      // SAPI opens files with the short path limit of Windows.
      spoken = staging.length > 215 ? await fsp.mkdtemp(path.join(os.tmpdir(), 'ruyi-voice-')) : '';
      const made = await render({ speech: this.speech, plan, folder: staging, speakFolder: spoken || staging, signal: job.control.signal,
        progress: share => { job.progress = Math.round(share * 100) / 100; if (share >= 0.8) job.stage = 'writing'; }, breathe: () => new Promise(resolve => setImmediate(resolve)) });
      await this.finish(job, staging, plan, made);
      if (job.control.signal.aborted) throw problem('cancelled', 'Cancelled.');
      if ((await this.claims(folder)).number !== job.number) return;
      await patient(() => fs.existsSync(path.join(folder, 'out')) ? null : fsp.rename(staging, path.join(folder, 'out')));
    } catch (e) {
      clearInterval(job.timer);
      // A heartbeat that is still being written says "running". It must not land after the end of the job.
      while (busy) await pause(5);
      const stopped = e.code === 'cancelled' || job.control.signal.aborted;
      job.failure = stopped ? { state: 'cancelled' } : { state: 'failed', code: 'voice.' + (/^[a-z_]{1,40}$/.test(e.code || '') ? e.code : 'internal'), error: String(e.message || e).slice(0, 500) };
      if ((await this.claims(folder).catch(() => ({ number: job.number }))).number === job.number) await tell(job.failure).catch(() => {});
    } finally {
      clearInterval(job.timer);
      while (busy) await pause(5);
      if (slot) this.leave();
      await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
      if (spoken) await fsp.rm(spoken, { recursive: true, force: true }).catch(() => {});
    }
  }
  // The files beside the sound, and the receipt that names them all.
  async finish(job, staging, plan, made) {
    const words = made.lines.flatMap(line => line.words), exact = words.length <= CUES && !made.untimed, master = made.files[0];
    let index = 0;
    const lines = made.lines.map(line => ({ ...line, words: line.words.map(word => ({ index: index++, ...word })) })), audio = { file: master.name, sha256: master.sha256 };
    const cues = subtitles.captions(lines);
    const extra = [
      ['mouth.json', 'voice.mouth', 'mouth', JSON.stringify({ schema: mouth.SCHEMA, unit: 'ms', durationMs: made.durationMs, audio, source: made.guessed ? 'loudness' : 'windows', fields: ['startMs', 'endMs', 'shape', 'strength'], shapes: mouth.SHAPES, keys: made.keys })],
      ['subtitles.srt', 'subtitle', 'subtitle', '\ufeff' + subtitles.srt(cues)],
      ['subtitles.vtt', 'subtitle', 'subtitle', subtitles.vtt(cues)],
      ['timings.json', 'voice.timings', 'report', JSON.stringify({ schema: 'ruyi.voice.timings.v1', unit: 'ms', durationMs: made.durationMs, audio, lines })]
    ];
    for (const [name, type, role, body] of extra) {
      const data = Buffer.from(body, 'utf8');
      await fsp.writeFile(path.join(staging, name), data, { flag: 'wx' });
      made.files.splice(made.files.findIndex(f => f.role === 'line') < 0 ? made.files.length : made.files.findIndex(f => f.role === 'line'), 0, { name, type, role, sha256: sha(data), bytes: data.length });
    }
    const missed = made.warnings.filter(w => /left out "/.test(w)), fit = made.wordFit, steady = !made.untimed && fit.checked && fit.medianMs <= 40 && fit.worstMs <= 120;
    const cast = [];
    for (const line of plan.lines) for (const run of line.runs) if (!cast.some(c => c.speaker === line.speaker && c.voice === run.voice.call && c.language === run.voice.language)) cast.push({ speaker: line.speaker, voice: run.voice.call, language: run.voice.language, gender: run.voice.gender });
    // What a list shows for a file: who speaks, never what is said.
    const who = cast.map(c => c.speaker ? c.speaker + ' (' + c.voice + ')' : c.voice), cut = text => text.length > 80 ? text.slice(0, 79) + '…' : text;
    master.title = cut([...new Set(who)].join(', '));
    for (const line of made.lines) made.files.find(f => f.name === line.file.name).title = cut((line.speaker || line.voices.join(' + ')) + ' · ' + line.line);
    const value = { schema: 1, id: job.id, version: this.version, madeAt: new Date().toISOString(), files: made.files, durationMs: made.durationMs, cast: cast.map(({ speaker, ...rest }) => ({ ...(speaker ? { speaker } : {}), ...rest })),
      loudness: made.loudness, wordFit: { checked: fit.checked, medianMs: fit.medianMs, worstMs: fit.worstMs }, words: words.length, lines: lines.length, warnings: made.warnings,
      checks: [
        { name: 'peak_level', status: made.clipped ? 'failed' : 'passed', ...(made.clipped ? { reason: made.clipped + ' samples were cut off.' } : {}) },
        { name: 'text_spoken', status: missed.length ? 'failed' : 'passed', ...(missed.length ? { reason: 'The voice left out characters in ' + missed.map(w => w.split(':')[0].toLowerCase()).slice(0, 10).join(', ') + '. The warnings name them.' } : {}) },
        { name: 'word_times', status: steady ? 'passed' : 'inconclusive', ...(steady ? {} : { reason: made.untimed ? 'A voice reports no word times. Its lines have a start and an end only.' : fit.checked ? 'After pauses the sound starts up to ' + fit.worstMs + ' ms away from the time the voice reports.' : 'There was no pause to compare the word times with.' }) },
        { name: 'mouth_shapes', status: made.guessed ? 'not_verified' : 'passed', ...(made.guessed ? { reason: 'This voice reports no mouth shapes. They were estimated from the loudness.' } : {}) }
      ],
      timeline: { unit: 'ms', durationMs: made.durationMs, precision: exact ? 'word' : 'segment', segments: (exact ? words : made.lines).map(w => ({ startMs: w.startMs, endMs: w.endMs })) } };
    await fsp.writeFile(path.join(staging, 'receipt.json'), JSON.stringify(value), { flag: 'wx' });
  }

  // The receipt of a finished job, null while there is no result, false when a result has lost its receipt.
  // The result can appear between two looks, so its receipt is read once more after the folder was seen.
  async receipt(folder) {
    const file = path.join(folder, 'out', 'receipt.json');
    return await readJson(file) || (fs.existsSync(path.join(folder, 'out')) ? await readJson(file) || false : null);
  }

  // ---- asking ----
  async status(id, { lines: wanted } = {}) {
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw problem('arguments', 'id must be the 32 characters returned by voice_generate. The jobs of this project: hyperlink {"action":"list","profile":"voice"}.');
    const folder = this.folder(id);
    for (let tries = 0; ; tries++) {
      const receipt = await this.receipt(folder);
      if (receipt === false) return this.changed(id, 'receipt.json');
      if (receipt) return this.delivered(id, receipt, wanted);
      const job = this.local.get(id);
      if (job) return this.running(id, job.stage, job.progress, job.stage === 'queued' ? this.waiting.findIndex(row => row.job === job) + 1 : 0, job.control.signal.aborted);
      if (!await readJson(path.join(folder, 'request.json'))) throw problem('not_found', 'There is no voice job with this id.');
      const state = await readJson(path.join(folder, 'state.json'));
      if (state && ['failed', 'cancelled'].includes(state.state)) return { ok: true, id, state: state.state, ...(state.code ? { code: state.code, error: state.error } : {}) };
      const { owner, number } = await this.claims(folder), seen = Math.max(owner?.at || 0, state?.claim === number ? state.at || 0 : 0);
      if (owner && owner.instance !== this.instance && alive(owner.pid) && Date.now() - seen < GONE_MS) return this.running(id, state?.stage || 'queued', state?.progress || 0, 0, fs.existsSync(path.join(folder, 'cancel')));
      if (tries > 5) return this.running(id, 'queued', 0, 0, false);
      if (number >= 5) {
        await writeJson(path.join(folder, 'state.json'), { state: 'failed', code: 'voice.gave_up', error: 'Five processes stopped in the middle of this job. Try a shorter script.', claim: number, at: Date.now() });
        continue;
      }
      if (fs.existsSync(path.join(folder, 'out'))) continue;
      await this.start(id);
    }
  }
  running(id, stage, progress, ahead, stopping) {
    return { ok: true, id, state: stopping ? 'cancelling' : 'running', stage, progress, ...(stage === 'queued' && ahead ? { queue: { lane: 'cpu', ahead } } : {}) };
  }
  changed(id, name) { return { ok: true, id, state: 'failed', code: 'voice.artifact_changed', error: name + ' is missing or was changed after it was made. Generate the lines again, or put the original back.' }; }
  // A finished job. Its files are compared with the receipt every time, so nobody works with a file that was changed.
  async delivered(id, receipt, wanted) {
    const out = path.join(this.folder(id), 'out');
    for (const file of receipt.files) {
      const now = await digest(path.join(out, file.name)).catch(() => null);
      if (!now || now.bytes !== file.bytes || now.sha256 !== file.sha256) return this.changed(id, file.name);
    }
    const timings = JSON.parse(await fsp.readFile(path.join(out, 'timings.json'), 'utf8')), exact = receipt.timeline.precision === 'word';
    const some = Array.isArray(wanted) && wanted.length ? new Set(wanted) : null, all = !some && receipt.words <= SHOWN;
    const rows = timings.lines.filter(line => !some || some.has(line.line)).slice(0, some ? 20 : 100).map(line => ({ line: line.line, ...(line.speaker ? { speaker: line.speaker } : {}), voice: line.voices.join(' + '), startMs: line.startMs, endMs: line.endMs,
      ...(some || all ? { words: line.words.map(w => (exact ? w.index + ':' : '') + w.text + '@' + w.startMs + '-' + w.endMs).join(' ') } : { text: line.text.slice(0, 40) }) }));
    return { ok: true, id, state: 'done', durationMs: receipt.durationMs, folder: out, cast: receipt.cast, lines: rows,
      ...(some || all ? {} : { more: 'Too many words to list. Ask voice_status with lines, for example [3,4], or read timings.json.' }),
      loudness: receipt.loudness, wordFit: receipt.wordFit, ...(receipt.warnings.length ? { warnings: receipt.warnings.slice(0, 20) } : {}),
      files: receipt.files.filter(f => f.role !== 'line').map(f => f.name).concat(receipt.files.some(f => f.role === 'line') ? ['line-*.wav'] : []),
      rlink: { schema: SCHEMA, profile: PROFILE, operation: 'voice_generate', jobId: id, state: 'done',
        artifacts: receipt.files.map(({ name, title, ...file }) => ({ path: 'jobs/' + id + '/out/' + name, ...(title ? { name: title } : {}), ...file })),
        checks: [{ name: 'artifact_integrity', status: 'passed' }, ...receipt.checks], timeline: receipt.timeline } };
  }
  async cancel(id) {
    const before = await this.known(id);
    if (['done', 'failed', 'cancelled'].includes(before.state)) return before;
    const folder = this.folder(id);
    await fsp.writeFile(path.join(folder, 'cancel'), '', { flag: 'a' });
    const job = this.local.get(id);
    if (job) { job.control.abort(); await Promise.race([job.promise, pause(1500)]); return this.status(id); }
    const { owner, number } = await this.claims(folder), state = await readJson(path.join(folder, 'state.json'));
    if (owner && owner.instance !== this.instance && alive(owner.pid) && Date.now() - Math.max(owner.at, state?.claim === number ? state.at : 0) < GONE_MS) return this.running(id, state?.stage || 'queued', state?.progress || 0, 0, true);
    await writeJson(path.join(folder, 'state.json'), { state: 'cancelled', claim: number, at: Date.now() });
    return this.status(id);
  }
  // Like status, but it never starts work: for stopping a job that nobody works on.
  async known(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw problem('arguments', 'id must be the 32 characters returned by voice_generate.');
    const folder = this.folder(id);
    if (await this.receipt(folder) !== null) return this.status(id);
    if (!await readJson(path.join(folder, 'request.json'))) throw problem('not_found', 'There is no voice job with this id.');
    const state = await readJson(path.join(folder, 'state.json'));
    return state && ['failed', 'cancelled'].includes(state.state) ? { ok: true, id, state: state.state } : { ok: true, id, state: 'running' };
  }
}
module.exports = { Jobs, keyed, SCHEMA, PROFILE };
