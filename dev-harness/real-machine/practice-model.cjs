'use strict';
// The practice model: a small service on this computer only (127.0.0.1, free port) that answers by a script and calls the
// tools a step needs. It only shows that Ruyi can finish a task here, nothing about how good a real model is.
const load = name => { try { return require('../lib/' + name); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return require('./lib/' + name); } };
const { startFakeProvider, textFrames, toolCallFrames } = load('fake-openai-provider');

const WRITE_FILE = '验收.txt';
const WRITE_TEXT = '如意验收：这一行是练习模型写的。\n暗号：红枫叶 731。\n';
// What the person asks for stands in steps.json; a step matches when the question holds one of these words.
const ASKS = { write: ['请写一个文件', 'please write a file'], samples: ['读一下样例', 'read the samples'], screen: ['看一下屏幕上的字', 'read the words on the screen'] };
// The answer to the first question also feeds the search by meaning: it is about a hike, the person searches for a mountain trip.
const HIKE = '写好了：验收.txt。顺便记一下：周末一起去郊外爬山看日出，记得带水和外套。';

const textOf = content => (typeof content === 'string' ? content : Array.isArray(content) ? content.map(p => p?.text || '').join('\n') : '');

// secrets: { word, excel, pdf, sound }; files: { word, excel, pdf } names in the work folder; screenWord: what step A5 shows.
async function startPracticeModel({ secrets = {}, files = {}, screenWord = '', port = 0 } = {}) {
  const seen = { requests: 0, tools: 0, write: null, samples: null, screen: null };
  const pieces = text => ({ frames: textFrames(text.match(/[\s\S]{1,4}/g)), delayMs: 60 });
  const options = {
    models: ['ruyi-check-practice'],
    handler(req) {
      const users = req.messages.map((m, i) => ({ m, i })).filter(x => x.m.role === 'user');
      // What Ruyi adds to a turn also stands there as "user": the newest of them that holds a question counts.
      let kind = '', at = -1;
      for (let n = users.length - 1; n >= 0 && !kind; n--) {
        const words = textOf(users[n].m.content).toLowerCase();
        kind = Object.keys(ASKS).find(k => ASKS[k].some(a => words.includes(a))) || ''; at = users[n].i;
        if (users.length - 1 - n >= 3) break;
      }
      if (!kind || !req.tools.length) return pieces('好的，我在。');
      const after = req.messages.slice(at + 1), results = after.filter(m => m.role === 'tool').map(m => textOf(m.content));
      if (!results.length) {
        if (kind === 'write') return toolCallFrames('file_write', { path: WRITE_FILE, content: WRITE_TEXT }, 'check_write_' + req.index);
        if (kind === 'samples') return toolCallFrames(['word', 'excel', 'pdf'].map(k => ({ name: 'file_read', args: { path: files[k] }, id: `check_${k}_${req.index}` })));
        seen.tools = req.tools.length;
        const direct = req.tools.map(t => t.function?.name || '').find(n => n.endsWith('ocr_screen'));
        return toolCallFrames(direct || 'tool_call', direct ? {} : { name: 'ocr_screen', arguments: {} }, 'check_screen_' + req.index);
      }
      const failed = text => /"ok"\s*:\s*false|^\s*error/i.test(text);
      if (kind === 'write') {
        seen.write = results.every(r => !failed(r));
        return pieces(seen.write ? HIKE : '这个文件没有写成。');
      }
      if (kind === 'samples') {
        const calls = after.flatMap(m => m.tool_calls || []), byId = Object.fromEntries(after.filter(m => m.role === 'tool').map(m => [m.tool_call_id, textOf(m.content)]));
        seen.samples = Object.fromEntries(['word', 'excel', 'pdf'].map(k => {
          const call = calls.find(c => String(c.id).startsWith(`check_${k}_`)), answer = call ? byId[call.id] || '' : '';
          // "told": the tool said why it did not work. "silent": it claimed success and the word is not there.
          return [k, answer.includes(secrets[k]) ? 'read' : failed(answer) ? 'told' : 'silent'];
        }));
        const label = { word: 'Word', excel: 'Excel', pdf: 'PDF' };
        return pieces(Object.entries(seen.samples).map(([k, v]) => `${label[k]}：${v === 'read' ? '暗号是 ' + secrets[k] : '没有读出来'}`).join('；') + '。');
      }
      const answer = results.join('\n');
      seen.screen = screenWord && answer.replace(/\s+/g, '').includes(screenWord) ? 'read' : failed(answer) ? 'told' : 'silent';
      return pieces(seen.screen === 'read' ? '屏幕上的暗号是 ' + screenWord + '。' : '屏幕上的暗号没有读出来。');
    },
  };
  // The same port as last time, so that the address saved in Ruyi still works after a restart; another free one when it is taken.
  const fake = await startFakeProvider({ ...options, port }).catch(error => { if (!port) throw error; return startFakeProvider(options); });
  fake.server.on('request', () => { seen.requests += 1; });
  return { url: fake.url, port: fake.port, seen, fake, close: () => fake.close() };
}

module.exports = { startPracticeModel, ASKS, WRITE_FILE, WRITE_TEXT, HIKE };

if (require.main === module) startPracticeModel().then(m => console.log(m.url));
