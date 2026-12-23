'use strict';
// The client of the speech helper (speech.ps1): one PowerShell process that answers one request after the other.
// It starts with the first request and ends after three quiet minutes, so an unused component costs nothing.
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');

const SCRIPT = path.join(__dirname, '..', 'speech.ps1');
const problem = (code, message) => Object.assign(new Error(message), { code });

// The helper may be replaced by a Node script in tests: machines without Windows voices run the same code.
function command() {
  const fake = process.env.RUYI_VOICE_HELPER;
  if (fake) return { file: process.execPath, args: [fake] };
  if (process.platform !== 'win32') throw problem('platform', 'Speech needs Windows 10 or 11.');
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  // The script is run as a command, so it does not depend on the execution policy for script files. A computer that
  // restricts PowerShell (AppLocker, WDAC) refuses it with an error in its own code page, so that is asked first.
  return { file: path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      "if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { exit 3 }; & ([ScriptBlock]::Create([IO.File]::ReadAllText($env:RUYI_VOICE_SCRIPT)))"] };
}
// JSON on this pipe is plain ASCII, whatever code page the other side assumes.
const ascii = value => JSON.stringify(value).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

// A helper that never answers after five minutes is not slow but stuck.
const STUCK = 300000;
class Speech {
  // workDir: where PowerShell stands and keeps its own cache. Never the program folder, that one is shipped.
  constructor({ idleMs = 180000, startMs = 90000, lineMs = 30000, workDir = '' } = {}) {
    this.workDir = workDir;
    this.idleMs = idleMs; this.startMs = startMs; this.lineMs = lineMs; this.awake = false; this.launchedAt = 0;
    this.child = null; this.busy = null; this.queue = []; this.count = 0; this.list = null; this.listedAt = 0;
  }
  _launch() {
    const { file, args } = command();
    let cwd = this.workDir;
    try { fs.mkdirSync(cwd, { recursive: true }); } catch { cwd = os.tmpdir(); }
    const child = spawn(file, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd,
      env: { ...process.env, RUYI_VOICE_SCRIPT: SCRIPT, PSModuleAnalysisCachePath: path.join(cwd, 'powershell', 'ModuleAnalysisCache') } });
    const text = new StringDecoder('utf8');
    let buffer = '', tail = '';
    child.stdout.on('data', chunk => {
      buffer += text.write(chunk);
      for (let at; (at = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, at).replace(/^\ufeff/, '').trim();
        buffer = buffer.slice(at + 1);
        if (!line || this.child !== child) continue;
        let value;
        try { value = JSON.parse(line); } catch { continue; }
        this.awake = true;
        if (this.busy && value.n === this.busy.request.n) this._settle(value);
        // The list came after the caller had stopped waiting. The next caller has it at once.
        else if (Array.isArray(value.voices)) this._keep(value);
      }
    });
    // Windows writes errors in the code page of the console. Only plain ASCII can be passed on.
    child.stderr.on('data', chunk => { tail = (tail + chunk.toString('latin1')).slice(-1000); });
    child.stdin.on('error', () => {});
    const gone = why => {
      if (this.child !== child) return;
      this.child = null;
      const lost = this.busy;
      this.busy = null;
      clearTimeout(lost?.timer);
      const told = /^[\x20-\x7e]+$/.test(why) ? ' (' + why + ')' : '';
      if (lost) lost.reject(this.awake ? problem('speech_stopped', 'The speech helper of Windows ended in the middle of its work' + told + '. Try again.') :
        problem('speech_blocked', 'Windows PowerShell is restricted or blocked on this computer' + told + ', so the voices of Windows cannot be used. Nothing was generated. An administrator has to allow PowerShell in full language mode.'));
      this._next();
    };
    child.on('error', e => gone(e.code === 'ENOENT' ? 'powershell.exe was not found' : String(e.code || 'start failed')));
    child.on('close', code => gone('exit code ' + code + (tail.trim() && /^[\x09\x0a\x0d\x20-\x7e]*$/.test(tail) ? ': ' + tail.replace(/\s+/g, ' ').trim().slice(0, 200) : '')));
    this.child = child; this.awake = false; this.launchedAt = Date.now();
  }
  _settle(value) {
    const job = this.busy;
    this.busy = null;
    clearTimeout(job.timer);
    if (value.ok) job.resolve(value);
    else job.reject(problem(value.code || 'speech_failed', value.error || 'Windows could not speak this text.'));
    this._next();
  }
  _next() {
    clearTimeout(this.idle);
    if (this.busy) return;
    const job = this.queue.shift();
    if (!job) {
      if (this.child) { this.idle = setTimeout(() => this.close(), this.idleMs); this.idle.unref(); }
      return;
    }
    if (job.signal?.aborted) { job.reject(problem('cancelled', 'Cancelled.')); this._next(); return; }
    try { if (!this.child) this._launch(); }
    catch (e) { job.reject(e); this._next(); return; }
    this.busy = job;
    const starting = !this.awake, limit = starting ? this.startMs + job.limit - this.lineMs : job.limit;
    job.timer = setTimeout(() => {
      if (this.busy !== job) return;
      this.busy = null;
      // A helper that is still starting goes on: ending it would make the next try begin from nothing.
      if (!starting || Date.now() - this.launchedAt > STUCK) this.close();
      job.reject(starting ? problem('speech_starting', 'Windows speech is still starting, this computer is busy. Nothing was generated. Try again in a minute.') :
        problem('speech_timeout', 'Windows needed more than ' + Math.round(limit / 1000) + ' s for one line.'));
      this._next();
    }, limit);
    this.child.stdin.write(ascii(job.request) + '\n');
  }
  _ask(request, { signal, limit }) {
    return new Promise((resolve, reject) => {
      const job = { request: { n: ++this.count, ...request }, resolve, reject, signal, limit, timer: null };
      // A request that already runs is over in a moment. A cancelled job only skips the ones that wait.
      signal?.addEventListener('abort', () => {
        const at = this.queue.indexOf(job);
        if (at >= 0) { this.queue.splice(at, 1); reject(problem('cancelled', 'Cancelled.')); }
      }, { once: true });
      this.queue.push(job);
      this._next();
    });
  }
  _keep(answer) {
    this.list = answer.voices.filter(v => v && typeof v.id === 'string' && v.id && typeof v.name === 'string')
      .map(v => ({ id: v.id, name: v.name, language: String(v.language || ''), gender: String(v.gender || ''), vendor: String(v.vendor || ''), route: v.route === 'winrt' ? 'winrt' : 'sapi' }));
    this.trouble = String(answer.trouble || '');
    this.listedAt = Date.now();
  }
  // The installed voices. New ones appear after half a minute, or at once with fresh.
  async voices(fresh = false) {
    if (!this.list || fresh || Date.now() - this.listedAt > 30000) {
      const answer = await this._ask({ do: 'voices' }, { limit: this.lineMs });
      this._keep({ ...answer, voices: Array.isArray(answer.voices) ? answer.voices : [] });
    }
    return this.list;
  }
  speak(request, { signal } = {}) {
    return this._ask({ do: 'speak', ...request }, { signal, limit: this.lineMs + request.text.length * 60 });
  }
  close() {
    clearTimeout(this.idle);
    const child = this.child;
    this.child = null;
    if (!child) return;
    try { child.stdin.end(); } catch { /* already closed */ }
    // It ends by itself when its input closes. This exact process is stopped if it hangs in a speech engine.
    const timer = setTimeout(() => { if (child.exitCode === null && !child.signalCode) child.kill(); }, 1500);
    timer.unref();
  }
}

// A WAV file with 16-bit mono samples and, from SAPI, its events. `at` is in milliseconds of the samples.
//   type 5 = word (at, position and length in the text), type 8 = mouth (at, duration, shape 0 to 21)
function parseWav(buffer) {
  if (buffer.length < 44 || buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WAVE') throw problem('speech_failed', 'The voice returned no sound.');
  let format, data, events;
  for (let at = 12; at + 8 <= buffer.length;) {
    const id = buffer.toString('latin1', at, at + 4), size = Math.min(buffer.readUInt32LE(at + 4), buffer.length - at - 8), body = buffer.subarray(at + 8, at + 8 + size);
    if (id === 'fmt ') format = body; else if (id === 'data') data = body; else if (id === 'EVNT') events = body;
    at += 8 + size + (size & 1);
  }
  if (!format || format.readUInt16LE(0) !== 1 && format.readUInt16LE(0) !== 0xfffe || format.readUInt16LE(2) !== 1 || format.readUInt16LE(14) !== 16)
    throw problem('speech_failed', 'The voice returned sound in an unknown format.');
  const rate = format.readUInt32LE(4), samples = new Int16Array((data ? data.length : 0) >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(i * 2);
  return { rate, samples, ...readEvents(events, rate) };
}
function readEvents(raw, rate) {
  const words = [], mouth = [];
  // SPSERIALIZEDEVENT64: id, type of lParam, stream, byte offset in the sound, wParam, lParam, then the text of a string or token.
  for (let at = 0; raw && at + 24 <= raw.length;) {
    const id = raw.readUInt16LE(at), kind = raw.readUInt16LE(at + 2), ms = Number(raw.readBigUInt64LE(at + 8)) / 2 / rate * 1000;
    const w = raw.readUInt32LE(at + 16), l = raw.readUInt32LE(at + 20);
    if (id === 5) words.push({ at: ms, from: l, length: w });
    else if (id === 8) mouth.push({ at: ms, ms: w >>> 16, shape: l & 0xffff });
    at += 24 + (kind ? (w + 3) & ~3 : 0);
  }
  return { words, mouth };
}
module.exports = { Speech, parseWav, problem };
