// What a person says to a thread, sent from either view (155, 3.2). The page does not choose the way: src/13br-thread-say.js
// looks at the thread at that moment and answers what became of the words.
//
//   words     { sessionId, message, attachments?, mode?, typed?, whenIdle, ... }
//   typed     false: the words of a button, not of the person. They never answer a question. Words that were typed answer only
//             a question that this page shows (`questions`): the server gets its number in `asked`
//   whenIdle  'stream'  an idle thread answers on this response (the workbench draws the turn as it comes)
//             'run'     the turn runs by itself (the column reads the thread)
//             'tell'    nothing is started, the answer says that the thread is idle
//
// -> { channel:'turn', stream? } | { channel:'steer', queued, injected } | { channel:'answer' }
// Thrown with a `status` when the server answered no: then the words reached nobody. They go back to the draft of their thread,
// and apiErrText has the sentence for the reason. Thrown without one when no answer came: nobody knows.
import { apiRaw } from './net.js';

// Which questions of a thread this page shows, and "look again". Filled by interaction-prompts.js.
export const questions = { shown: () => [], look: () => {} };

export async function sayToThread({ typed = true, ...words }, { signal } = {}) {
  const asked = typed ? questions.shown(words.sessionId) : [];
  const res = await apiRaw('/api/chat/say', { method: 'POST', signal, body: JSON.stringify({ ...words, asked }) });
  if (res.status === 409) questions.look();   // refused, perhaps for something this page has not seen yet
  if (!res.ok) throw Object.assign(new Error((await res.text()) || `HTTP ${res.status}`), { status: res.status });
  return /ndjson/.test(res.headers.get('content-type') || '') ? { channel: 'turn', stream: res } : res.json();
}
