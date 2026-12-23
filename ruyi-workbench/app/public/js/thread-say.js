// What a person says to a thread, sent from either view (155, 3.2). The page does not choose the way: src/13bl-thread-say.js
// looks at the thread at that moment and answers what became of the words.
//
//   words     { sessionId, message, attachments?, mode?, typed?, whenIdle, ... }
//   typed     false: the words of a button, not of the person. They never answer a question
//   whenIdle  'stream'  an idle thread answers on this response (the workbench draws the turn as it comes)
//             'run'     the turn runs by itself (the column reads the thread)
//             'tell'    nothing is started, the answer says that the thread is idle
//
// -> { channel:'turn', stream? } | { channel:'steer', queued, injected } | { channel:'answer' }
// Thrown with a `status` when the server answered no: then the words reached nobody. They go back to the draft of their thread,
// and apiErrText has the sentence for the reason. Thrown without one when no answer came: nobody knows.
import { apiRaw } from './net.js';

export async function sayToThread(words, { signal } = {}) {
  const res = await apiRaw('/api/chat/say', { method: 'POST', signal, body: JSON.stringify(words) });
  if (!res.ok) throw Object.assign(new Error((await res.text()) || `HTTP ${res.status}`), { status: res.status });
  return /ndjson/.test(res.headers.get('content-type') || '') ? { channel: 'turn', stream: res } : res.json();
}
