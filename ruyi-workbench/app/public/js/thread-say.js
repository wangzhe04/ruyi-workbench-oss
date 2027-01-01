// What a person says to a thread, sent from either view (155, 3.2). The page does not choose the way: src/13br-thread-say.js
// looks at the thread at that moment and answers what became of the words.
//
//   words     { sessionId, message, attachments?, mode?, typed?, whenIdle, ... }
//   begun     when the person began to write this sentence. Left out: the words of a button, they never answer a question.
//             Typed words answer only a question that stood on this page before that (`questions`): the server gets its number
//             in `asked`. Otherwise it refuses once and says which question it is; then the person knows, and the same words count
//   whenIdle  'stream'  an idle thread answers on this response (the workbench draws the turn as it comes)
//             'run'     the turn runs by itself (the column reads the thread)
//             'tell'    nothing is started, the answer says that the thread is idle
//
// -> { channel:'turn', stream? } | { channel:'steer', queued, injected } | { channel:'answer' }
// Thrown with a `status` when the server answered no: then the words reached nobody. They go back to the draft of their thread,
// and apiErrText has the sentence for the reason. Thrown without one when no answer came: nobody knows.
import { apiRaw } from './net.js';

// The questions of a thread that this page showed before a moment, and "look again". Filled by interaction-prompts.js.
// take, box: the new look (3.5, js/ask-seats.js). take(thread, words, begun): the words belong to what stands open in the talk — one question of several, or a request for permission,
// where they are a no with a reason — and have been given to it; -> what to say of it ('' = nothing), false = not for it. box(): the text that then stands in the empty box, '' = the usual one.
// asks(thread): for live talk (4.0), what stands open there: 'permission', 'hard' (a question about something nobody takes back) or 'question': nobody allows anything by voice.
// no: a spoken no, which was understood as one. It counts the first time.
export const questions = { shown: () => [], visible: () => null, look: () => {}, take: async () => false, box: () => '', asks: () => '' };
const told = new Map();   // question -> its thread: the person was sent to look at it

export async function sayToThread({ begun, no = false, ...words }, { signal } = {}) {
  const said = begun === undefined ? false : await questions.take(words.sessionId, words.message, begun, Boolean(words.attachments?.length), no, words.spoken === true);
  if (said !== false) return { channel: 'answer', said };
  const visible = questions.visible(words.sessionId, begun);
  const asked = begun === undefined ? [] : visible ?? [...questions.shown(words.sessionId, begun), ...[...told].filter(([, thread]) => thread === words.sessionId).map(([question]) => question)];
  const res = await apiRaw('/api/chat/say', { method: 'POST', signal, body: JSON.stringify({ ...words, asked }) });
  if (res.status === 409) {
    questions.look();   // perhaps for something this page has not seen yet
    const refused = await res.clone().json().catch(() => null);
    if (!visible && refused?.error?.params?.question) told.set(refused.error.params.question, words.sessionId);
  }
  if (!res.ok) throw Object.assign(new Error((await res.text()) || `HTTP ${res.status}`), { status: res.status });
  return /ndjson/.test(res.headers.get('content-type') || '') ? { channel: 'turn', stream: res } : res.json();
}
