'use strict';
// For the browser tests of live talk (4.0): a speech component that hears what the test wrote down, a microphone that is silent or loud as the test wants,
// and a voice that writes down what it was to read. Nothing here opens a real microphone or makes a sound.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { getFreePort } = require('../free-port.js');
const { sleep } = require('./browser-fixture');

const PAGE = `(() => {
  const voice = (voiceURI, lang) => ({ voiceURI, name: voiceURI, lang, localService: true, default: true });
  const fake = window.__voice = { said: [], cancels: 0, now: null, list: [voice('Huihui', 'zh-CN'), voice('Zira', 'en-US')], finish() { const u = this.now; this.now = null; u?.onend?.(); },
    speak(u) { this.said.push(u.text); this.now = u; setTimeout(() => u.onstart?.(), 5); }, cancel() { if (this.now) this.cancels += 1; const u = this.now; this.now = null; if (u) setTimeout(() => u.onerror?.({ error: 'interrupted' }), 5); },
    getVoices() { return this.list; }, addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: fake }); window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  const mic = window.__mic = { asked: 0, open: 0, refuse: '', gain: null, loud(on) { if (this.gain) this.gain.gain.value = on ? 0.3 : 0.002; } };
  navigator.mediaDevices.getUserMedia = async () => {
    mic.asked += 1; if (mic.refuse) throw new DOMException('refused', mic.refuse);
    const context = new AudioContext(), tone = context.createOscillator(), gain = context.createGain(), out = context.createMediaStreamDestination();
    gain.gain.value = 0.002; tone.connect(gain).connect(out); tone.start(); mic.gain = gain; mic.open += 1;
    for (const track of out.stream.getTracks()) { const stop = track.stop.bind(track); track.stop = () => { stop(); mic.open -= 1; void context.close(); }; }
    return out.stream;
  };
  const ask = navigator.permissions.query.bind(navigator.permissions); navigator.permissions.query = what => (what.name === 'microphone' ? Promise.resolve({ state: 'granted' }) : ask(what));
})()`;

// component: false = nothing on this computer can hear. id, sendsOut: what the component says of itself.
async function talkFixture({ component = true, id = 'asr-stream', sendsOut = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-talk-rec-')), registry = path.join(root, 'toolbox', 'components'), ledger = path.join(root, 'ledger.ndjson'), words = path.join(root, 'words.txt'), name = 'fake-talk-' + process.pid, port = await getFreePort('127.0.0.1');
  fs.mkdirSync(registry, { recursive: true }); fs.writeFileSync(words, ''); fs.writeFileSync(ledger, '');
  if (component) fs.writeFileSync(path.join(registry, id + '.json'), JSON.stringify({ schema: 1, id, kind: 'service', name: id, version: '1.0.0', storesText: false, sendsOut, licences: [{ part: 'code', name: 'fixture', licence: 'Apache-2.0' }],
    run: { command: process.execPath, args: [path.join(__dirname, 'fake-local-recognizer.js')], cwd: root, env: { FAKE_REC_NAME: name, FAKE_REC_LEDGER: ledger, FAKE_REC_TEXT_FILE: words } },
    service: { port, portEnv: 'FAKE_REC_PORT', health: '/health', component: name }, provides: [{ type: 'asr', basePath: '/v1', model: 'clip' }] }));
  let fx = null;
  return {
    serverEnv: { RUYI_TOOLBOX_HOME: path.join(root, 'toolbox') }, browserArgs: ['--autoplay-policy=no-user-gesture-required'],
    clips: () => fs.readFileSync(ledger, 'utf8').split('\n').filter(line => line.includes('/v1/audio/transcriptions')).length,
    async attach(page) { fx = page; await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE }); await fx.reload(); },
    // Somebody speaks for ms, and the component hears these words in it. quiet: how long nobody speaks after that (a sentence ends after a second).
    async say(text, { ms = 700, quiet = 1300 } = {}) { fs.writeFileSync(words, text); await fx.evaluate('__mic.loud(true), true'); await sleep(ms); await fx.evaluate('__mic.loud(false), true'); await sleep(quiet); },
    hears(text) { fs.writeFileSync(words, text); },
    lives: () => fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) }).then(got => got.ok, () => false), dies: () => fetch(`http://127.0.0.1:${port}/die`).then(() => {}, () => {}), hangs: () => fetch(`http://127.0.0.1:${port}/hang`, { signal: AbortSignal.timeout(300) }).then(() => {}, () => {}),
    loud: on => fx.evaluate(`__mic.loud(${on === true}), true`),
    close() { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* a handle is still open */ } },
  };
}
module.exports = { talkFixture };
