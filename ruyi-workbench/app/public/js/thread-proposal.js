// The model has prepared changes of several threads (rename, delete), and only the person can say yes: he looks at them in a window.
// The button for it stands at the result of the tool, while the turn runs and in the thread. The result stays there, the proposal does
// not wait for ever: the window is asked for what still waits and shows nothing else, and then the button gives way to words.
const PROPOSES = new Set(['threads_batch_propose', 'steward_threads_batch_propose']);
// open(id, gone): opens the window. gone(): it is decided, or it is void.
export function offerProposal(resultNode, name, result, { el, t, open }) {
  if (!open || !PROPOSES.has(name)) return;
  let proposal = result;
  if (typeof proposal === 'string') { try { proposal = JSON.parse(proposal); } catch { return; } }
  if (proposal?.status !== 'awaiting_user' || typeof proposal.proposalId !== 'string') return;
  const review = el('button', '', t('session.threadBatch.review')); review.type = 'button';
  review.onclick = () => open(proposal.proposalId, () => review.replaceWith(el('p', 'muted', t('session.threadBatch.expired'))));
  resultNode.after(review);
}
