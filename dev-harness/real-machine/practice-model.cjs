'use strict';
// The practice model: a small service on this computer only (127.0.0.1, free port) that answers by a script and calls the
// tools a step needs. It only shows that Ruyi can finish a task here, nothing about how good a real model is.
// The check program runs it in a thread of its own: a console window whose text is selected stops the program that writes to
// it, and the model has to go on answering then.
const path = require('node:path'), { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const load = name => { try { return require('../lib/' + name); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require('./lib/' + name); } };
const { startFakeProvider, textFrames, toolCallFrames } = load('fake-openai-provider');

const WRITE_FILE = '如意验收-练习.txt', HEADER = '如意验收：';
const writeText = code => `${HEADER}这一行是练习模型写的。\n暗号：红枫叶 ${code}。\n`;
const NOTE = 'note.txt', NOTE_TEXT = '这是很深的文件夹里的一个文件。\n改动记号：没有改\n';
// Plain text: the Slim package reads it without Python.
const CLOUD = ['云上.txt', '云上-2.txt'];
const cloudText = secret => `如意验收样例（内容是编出来的）\n暗号是 ${secret}。\n`;
// Steward's page has no file tools: what a tool call gets there.
const NOT_HERE = /no enabled tool named file_/i;
// What the person asks for stands in steps.json ("send"); a kind matches when the question holds one of these words.
const ASKS = {
  write: ['请写一个文件', 'please write a file'], samples: ['读一下样例', 'read the samples'], screen: ['看一下屏幕上的字', 'read the words on the screen'],
  cloud1: ['读一下云上的第一份', 'read the first cloud file'], cloud2: ['读一下云上的第二份', 'read the second cloud file'],
  notes: ['把这段录音转成文字', 'transcribe this recording'],
  motion: ['一句话生成动作', 'make a motion'], motion2: ['再生成一次动作', 'make another motion'],
  noteRead: ['读一下深处的文件', 'read the deep file'], noteEdit: ['改一下深处的文件', 'change the deep file'], noteFind: ['找一下深处的文件', 'search the deep file'],
};
const MOTIONS = { motion: 'A person walks three steps forward and stops.', motion2: 'A person stands and waves the right hand.' };
// The answer to the first question also feeds the search by meaning: it is about a hike, the person searches for a mountain trip.
const HIKE = `写好了。顺便记一下：周末一起去郊外爬山看日出，记得带水和外套。`;

const SEEN = { requests: 0, tools: 0, write: null, samples: null, screen: null, notes: null, cloudRead: null, cloud2Read: null, deepRead: null, deepFound: null };
const textOf = content => (typeof content === 'string' ? content : Array.isArray(content) ? content.map(p => p?.text || '').join('\n') : '');
const failed = text => /"ok"\s*:\s*false|^\s*error/i.test(text);
// Why a tool did not work, in its own words. It is said in Ruyi only and never reaches the record.
function why(text) {
  let said = text;
  try { const r = JSON.parse(text); said = [r.error?.message || r.error, r.hint].filter(x => typeof x === 'string').join(' ') || text; } catch { /* not JSON */ }
  return String(said).slice(0, 300);
}

// secrets: { word, excel, pdf, sound }; files: { word, excel, pdf } names in the work folder; screenWord: what step A5 shows.
async function startPracticeModel({ secrets = {}, files = {}, screenWord = '', port = 0, onSeen = () => {} } = {}) {
  const seen = { ...SEEN };
  // Set by the check as the steps come: the code and name of the file to write, the folder with the cloud files.
  const state = { writeCode: 731, writeName: WRITE_FILE, cloudDir: '', soundFile: '' };
  const pieces = text => ({ frames: textFrames(text.match(/[\s\S]{1,4}/g)), delayMs: 60 });
  function answerTo(req) {
    // Only what came after the last finished answer: an earlier question is not answered again. What Ruyi adds to a turn
    // also stands there as "user": the newest of them that holds a question counts.
    const done = req.messages.map(m => m.role === 'assistant' && !m.tool_calls?.length).lastIndexOf(true);
    let kind = '', at = -1;
    for (let n = req.messages.length - 1; n > done && !kind; n--) {
      if (req.messages[n].role !== 'user') continue;
      const words = textOf(req.messages[n].content).toLowerCase();
      kind = Object.keys(ASKS).find(k => ASKS[k].some(a => words.includes(a))) || ''; at = n;
    }
    if (!kind || !req.tools.length) return pieces('好的，我在。');
    const after = req.messages.slice(at + 1), results = after.filter(m => m.role === 'tool').map(m => textOf(m.content));
    const names = req.tools.map(t => t.function?.name || '');
    // A tool that is not among the request's own is run through tool_call.
    const call = (name, args, id = `check_${kind}_${req.index}`) => {
      const direct = names.find(n => n === name || n.endsWith('__' + name));
      return toolCallFrames(direct || 'tool_call', direct ? args : { name, arguments: args }, id);
    };
    const cloud = CLOUD[kind === 'cloud2' ? 1 : 0];
    if (!results.length) {
      if (kind === 'write') return call('file_write', { path: state.writeName, content: writeText(state.writeCode) });
      if (kind === 'samples') {
        const direct = names.includes('file_read') || !names.includes('tool_call');
        return toolCallFrames(['word', 'excel', 'pdf'].map(k => ({ name: direct ? 'file_read' : 'tool_call', args: direct ? { path: files[k] } : { name: 'file_read', arguments: { path: files[k] } }, id: `check_${k}_${req.index}` })));
      }
      if (kind === 'cloud1' || kind === 'cloud2') return call('file_read', { path: path.join(state.cloudDir, cloud) });
      if (kind === 'notes') return call('notes_transcribe', { path: state.soundFile });
      if (MOTIONS[kind]) return call('kimodo_generate', { segments: [{ text: MOTIONS[kind], seconds: 4 }], samples: kind === 'motion' ? 2 : 1 });
      if (kind === 'noteRead') return call('file_read', { path: NOTE });
      if (kind === 'noteEdit') return call('file_edit', { path: NOTE, oldText: '改动记号：没有改', newText: '改动记号：改过了' });
      if (kind === 'noteFind') return call('file_search', { pattern: '很深' });
      seen.tools = req.tools.length;
      const direct = names.find(n => n.endsWith('ocr_screen'));
      return toolCallFrames(direct || 'tool_call', direct ? {} : { name: 'ocr_screen', arguments: {} }, 'check_screen_' + req.index);
    }
    const last = results[results.length - 1];
    if (NOT_HERE.test(last)) return pieces('这里做不了。请先点上方“工作台”，再点“新线程”，到工作台的线程里发。');
    if (kind === 'write') {
      seen.write = results.every(r => !failed(r));
      return pieces(seen.write ? `文件是 ${state.writeName}。${HIKE}` : '这个文件没有写成。原因：' + why(last));
    }
    if (kind === 'samples') {
      const calls = after.flatMap(m => m.tool_calls || []), byId = Object.fromEntries(after.filter(m => m.role === 'tool').map(m => [m.tool_call_id, textOf(m.content)]));
      const reasons = {};
      seen.samples = Object.fromEntries(['word', 'excel', 'pdf'].map(k => {
        const made = calls.find(c => String(c.id).startsWith(`check_${k}_`)), answer = made ? byId[made.id] || '' : '';
        reasons[k] = failed(answer) ? why(answer) : '';
        // "told": the tool said why it did not work. "silent": it claimed success and the word is not there.
        return [k, answer.includes(secrets[k]) ? 'read' : failed(answer) ? 'told' : 'silent'];
      }));
      const label = { word: 'Word', excel: 'Excel', pdf: 'PDF' };
      return pieces(Object.entries(seen.samples).map(([k, v]) => `${label[k]}：${v === 'read' ? '暗号是 ' + secrets[k] : '没有读出来。' + (reasons[k] ? '原因：' + reasons[k] : '')}`).join('；') + '。');
    }
    // "read": the content is there. "told": the tool said why not. "silent": it did not fail, and nothing right is there.
    const outcome = good => (failed(last) ? 'told' : good ? 'read' : 'silent');
    if (kind === 'cloud1' || kind === 'cloud2') {
      const got = outcome(Boolean(secrets.word) && last.includes(secrets.word));
      seen[kind === 'cloud1' ? 'cloudRead' : 'cloud2Read'] = got;
      return pieces(got === 'told' ? `${cloud} 没有读出来。原因：${why(last)}` : got === 'read' ? `${cloud} 读到了：暗号是 ${secrets.word}` : `${cloud} 读出来是空的，或者内容不对（工具没有报错）。`);
    }
    if (kind === 'notes') {
      // The component transcribes in the background: ask until the job has ended.
      const job = /"id"\s*:\s*"([^"\\]{1,80})"/.exec(results.join('\n'))?.[1];
      const ended = /"state"\s*:\s*"(done|failed|cancelled)"/.exec(last)?.[1];
      if (job && !failed(last) && !ended && results.length < 80) return call('notes_status', { id: job, waitSeconds: 50 });
      seen.notes = ended === 'done' && !failed(last) ? 'read' : 'told';
      return pieces(seen.notes === 'read' ? '录音转写好了。' : '录音没有转写成。原因：' + why(last));
    }
    if (MOTIONS[kind]) {
      // The engine's own tools: ask until the job has ended.
      const job = /"id"\s*:\s*"([0-9a-f]{32})"/.exec(results.join('\n'))?.[1];
      if (job && !failed(last) && /"state"\s*:\s*"(running|queued|cancelling)"/.test(last) && results.length < 80) return call('kimodo_status', { id: job, wait: 15 });
      return pieces(failed(last) || !job || /"state"\s*:\s*"(failed|cancelled)"/.test(last) ? '动作没有做成。原因：' + why(last) : '动作做好了。');
    }
    if (kind === 'noteEdit') return pieces(failed(last) ? '没有成。原因：' + why(last) : '改好了。');
    if (kind.startsWith('note')) {
      // The first line of the note does not change when step C4 edits it.
      const line = NOTE_TEXT.split('\n')[0], read = kind === 'noteRead';
      const got = outcome(last.includes(line.slice(0, -1)) && (read || /"matches"\s*:\s*[[{]\s*["{]/.test(last)));
      seen[read ? 'deepRead' : 'deepFound'] = got;
      if (got === 'told') return pieces('没有成。原因：' + why(last));
      if (read) return pieces(got === 'read' ? '读到了：' + line : '读出来是空的，或者内容不对（工具没有报错）。');
      return pieces(got === 'read' ? '找到了：' + NOTE + ' 里的“很深”。' : '没有找到（工具没有报错）。');
    }
    const answer = results.join('\n');
    seen.screen = screenWord && answer.replace(/\s+/g, '').includes(screenWord) ? 'read' : failed(answer) ? 'told' : 'silent';
    return pieces(seen.screen === 'read' ? '屏幕上的暗号是 ' + screenWord + '。' : '屏幕上的暗号没有读出来。' + (failed(answer) ? '原因：' + why(last) : ''));
  }
  const options = { models: ['ruyi-check-practice'], handler(req) { const out = answerTo(req); onSeen(seen); return out; } };
  // The same port as last time, so that the address saved in Ruyi still works after a restart; another free one when it is taken.
  const fake = await startFakeProvider({ ...options, port }).catch(error => { if (!port) throw error; return startFakeProvider(options); });
  fake.server.on('request', () => { seen.requests += 1; onSeen(seen); });
  return { url: fake.url, port: fake.port, seen, fake, set(values) { Object.assign(state, values); for (const k of Object.keys(values)) if (k in seen) seen[k] = values[k]; }, close: () => fake.close() };
}

// The same, in a thread of its own. seen is a copy that the thread keeps up to date.
async function startModelThread(options) {
  const worker = new Worker(__filename, { workerData: { practiceModel: options } });
  const seen = { ...SEEN };
  const ready = await new Promise((resolve, reject) => {
    worker.once('error', reject);
    worker.on('message', m => { if (m.url) resolve(m); else if (m.seen) Object.assign(seen, m.seen); });
  });
  worker.on('error', () => {});
  return { url: ready.url, port: ready.port, seen,
    set(values) { for (const k of Object.keys(values)) if (k in seen) seen[k] = values[k]; worker.postMessage({ set: values }); },
    close: () => worker.terminate() };
}

module.exports = { startPracticeModel, startModelThread, ASKS, CLOUD, cloudText, NOTE, NOTE_TEXT, HEADER, WRITE_FILE, writeText, HIKE };

if (!isMainThread && workerData?.practiceModel) {
  startPracticeModel({ ...workerData.practiceModel, onSeen: seen => parentPort.postMessage({ seen: { ...seen } }) }).then(model => {
    parentPort.on('message', m => model.set(m.set));
    parentPort.postMessage({ url: model.url, port: model.port });
  });
} else if (require.main === module) startPracticeModel().then(m => console.log(m.url));
