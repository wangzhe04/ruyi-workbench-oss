// The card "worth remembering?" of a thread, in the steward's column (155, 3.2). The workbench hangs it on the last answer of the
// conversation; here it stands below what the thread said last, and at the end of "process". It is the same card with the same
// buttons (skills-memory.js renderMemoryProposalResult), and nothing is remembered before somebody presses one.
//
// The server is asked when the thread is opened, when a turn has ended, and when it says that there is something new: only
// whether a card waits (`replay`), never to look for one. While a turn runs the card stays as it is.
// A memory for a project goes into the folder of this thread, not into the one the workbench has open.
import { api } from './net.js';

export function createThreadMemory({ byId, thread }) {
  let draw = null, asked = '', touched = false;
  const host = () => byId('stewardDrawerMemory');
  async function look() {
    const session = thread.session(), box = host(), id = thread.id();
    if (!draw || !box || !session || thread.live()) return;
    const mine = asked = JSON.stringify([id, session.turnSeq, session.messages?.length]);
    let result = null;
    try { result = await api('/api/memory/proposal', { method: 'POST', body: JSON.stringify({ sessionId: id, replay: true }) }); }
    catch { if (asked === mine) asked = ''; return; }   // asked again with the next look at the thread
    if (thread.id() !== id || asked !== mine) return;
    const waits = result?.ok && result.proposal && result.proposalId ? String(result.proposalId) : '';
    if (waits && box.querySelector('.memory-proposal-card')?.dataset.proposalId === waits) return;
    box.replaceChildren(); touched = false;
    if (waits) draw(id, box, result, { cwd: String(session.cwd || ''), again: () => { box.replaceChildren(); return look(); } });
  }
  function sync() {
    const session = thread.session();
    if (session && asked !== JSON.stringify([thread.id(), session.turnSeq, session.messages?.length])) void look();
  }
  // Another thread: the card of the one before goes at once, its buttons would write for that one.
  function clear() { asked = ''; touched = false; host()?.replaceChildren(); }
  // In "process" it is read after the last words; on the pages of files it is not shown.
  function place(page) {
    const box = host(), after = byId(page === 'process' ? 'stewardProcessList' : 'stewardDrawerLastSay');
    if (!box) return;
    box.hidden = !['overview', 'process'].includes(page);
    if (after && after.nextElementSibling !== box) after.after(box);
  }
  // Somebody ticks and chooses on the card: the column stays, or the next thread's card would stand under the same finger.
  const busy = () => touched && Boolean(host()?.querySelector('.memory-proposal-card:not(.settled)'));
  const listen = stream => stream.on('memory.proposal', data => { if (data?.sessionId === thread.id()) void look(); });
  return Object.freeze({ sync, clear, place, listen, busy, connect: handler => { for (const name of ['input', 'click']) host()?.addEventListener(name, () => { touched = true; }); draw = typeof handler === 'function' ? handler : null; void look(); } });
}
