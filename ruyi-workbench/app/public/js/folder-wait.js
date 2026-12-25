// What a thread can do while another one holds its folder (3.4): look at the holder, answer it, or work beside it.
// The sentence is made in turn-activity.js; this puts the buttons next to it, in the line above the input box.
export function createFolderWait({ api, apiErrText, el, t, toast, openSession, waitingId }) {
  const button = (cls, label, act) => {
    const node = el('button', cls, label); node.type = 'button';
    node.onclick = async () => { node.disabled = true; try { await act(); } catch (error) { toast(apiErrText(error), 'err'); } finally { node.disabled = false; } };
    return node;
  };
  async function together(sessionId) {
    const done = await api('/api/steward/arbiter/together', { method: 'POST', body: JSON.stringify({ sessionId }) });
    if (!done.together) toast(t('folderWait.goesOn'));
  }
  function choices(sessionId, holder) {
    const more = el('details', 'ta-more'), summary = el('summary', 'mini', '…'), list = el('div', 'ta-menu');
    summary.title = t('folderWait.more'); summary.setAttribute('aria-label', t('folderWait.more'));
    more.onkeydown = event => { if (event.key === 'Escape' && more.open) { event.stopPropagation(); more.open = false; summary.focus(); } };
    list.append(button('mini', t('folderWait.together'), () => together(sessionId)), el('p', 'ta-cost', t('folderWait.togetherCost')));
    more.append(summary, list);
    return [...(holder.asks ? [button('mini', t('folderWait.answer'), () => openSession(holder.sessionId))] : []), more];
  }
  // Called with every drawing of the line, once a second: what stands there already stays, an open menu too.
  return function paint(bar, holder) {
    const text = bar.querySelector('.ta-text'), sessionId = waitingId(), old = bar.querySelector('.ta-acts');
    const signature = holder ? JSON.stringify([sessionId, holder.sessionId, holder.name, holder.asks]) : '';
    if (holder?.sessionId && text && !text.querySelector('button')) {
      const sentence = text.textContent, at = sentence.indexOf(holder.name);
      const link = button('ta-holder', holder.name, () => openSession(holder.sessionId)); link.title = t('folderWait.look');
      if (at >= 0) text.replaceChildren(sentence.slice(0, at), link, sentence.slice(at + holder.name.length));
    }
    if ((old?.dataset.signature || '') === signature) return;
    old?.remove();
    if (!holder) return;
    const acts = el('span', 'ta-acts'); acts.dataset.signature = signature;
    acts.append(...choices(sessionId, holder));
    bar.append(acts);
  };
}
