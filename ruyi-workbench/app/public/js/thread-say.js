// What a person says to a thread, sent from either view (155, 3.2). The page does not choose the way: src/13bl-thread-say.js
// looks at the thread at that moment and answers what became of the words.
//
//   words     { sessionId, message, attachments?, mode?, whenIdle, ... }
//   whenIdle  'stream'  an idle thread answers on this response (the workbench draws the turn as it comes)
//             'run'     the turn runs by itself (the column reads the thread)
//             'tell'    nothing is started, the answer says that the thread is idle
//
// -> { channel:'turn', stream? } | { channel:'steer', queued, injected } | { channel:'answer' }
// Thrown when the words reached nobody: the caller keeps them in the box, and apiErrText has the sentence for the reason.
import { apiRaw, apiErrorInfo } from './net.js';

export async function sayToThread(words, { signal } = {}) {
  const res = await apiRaw('/api/chat/say', { method: 'POST', signal, body: JSON.stringify(words) });
  if (!res.ok) throw Object.assign(new Error((await res.text()) || `HTTP ${res.status}`), { status: res.status });
  return /ndjson/.test(res.headers.get('content-type') || '') ? { channel: 'turn', stream: res } : res.json();
}

// The server looked and did not take the words. Anything else that goes wrong is a failure of the turn itself.
// While the program is paused (a backup, a move of the data, closing) it refuses before anything happens. The words go back
// only into an empty box; otherwise they stay in the chat, with the reason below them.
export function saidToNobody(error, boxFree = true) {
  const code = String(apiErrorInfo(error).code || '');
  return /^(?:thread|steer)\./.test(code) || boxFree && ['work_data.maintenance_busy', 'work_data_setup.busy', 'desktop_lifetime.closing'].includes(code);
}
