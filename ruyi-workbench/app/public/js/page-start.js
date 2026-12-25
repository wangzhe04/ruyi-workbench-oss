'use strict';
// What was clicked, typed and sent while the page was still starting. early.js notes it until the page listens; this file decides
// what becomes of it. app.js calls takeOver() as soon as everything is wired up, and fetches settings and threads inside run().
//
// A sentence that was sent in that time goes out by itself only when nothing can surprise: the start went well, no thread was opened
// or chosen meanwhile (the sentence begins a new one, as always), and the box still holds exactly what was in it at that moment.
// "New thread" pressed before it: it goes into that one. In every other case it stays in the box, and the page says that it was not
// sent. The thread of last time counts as opened: nobody has seen yet that the sentence would go there.

export function createPageStart({ box, sendButton, hasFiles, sendPrompt, openThread, selection, threadOnItsWay, threadBeingCreated, keepers, takeBox = () => {}, notSent, resize, storage = globalThis.localStorage }) {
  const early = globalThis.ruyiEarly;
  let starting = false, held = null;
  // chosen: a thread was on its way already. Every later choice changes selection().
  const hold = (words, making = null) => { held = { words, at: selection(), making, chosen: Boolean(threadOnItsWay() || threadBeingCreated()) }; early?.mark(sendButton(), true); };
  function forget() { held = null; early?.mark(sendButton(), false); }

  // The send button and Enter end here.
  function sendTyped() {
    if (!starting || openThread() || threadBeingCreated()) { forget(); return sendPrompt(); }
    hold(box().value);
  }

  function takeOver() {
    const area = box(), sent = early ? early.sent() : null, busy = Boolean(early?.composing(area));
    // Still the draft of last time: composer-drafts.js writes the box there only after takeBox().
    let draft = ''; try { draft = storage.getItem('wcw.draft') || ''; } catch { /* ignore */ }
    const owners = draft ? keepers(draft) : [];
    const join = () => { if (draft) { area.value = early ? early.withDraft(area, draft) : draft; resize(area); } };
    if (!busy) { join(); takeBox(); }
    early?.release();
    if (busy) {
      // Somebody is in the middle of a syllable: the box must not be changed under the input method. Those who listen from now on have
      // not seen that it began.
      area.dispatchEvent(new Event('compositionstart', { bubbles: true }));
      // By then a new thread may be open: the draft of another one does not belong there.
      area.addEventListener('compositionend', () => setTimeout(() => {
        const here = openThread();
        if (!here || !owners.length || owners.includes(here)) { join(); area.dispatchEvent(new Event('input', { bubbles: true })); }
        takeBox();
      }, 0), { once: true });
    }
    if (sent) hold(sent.words, sent.forNew ? threadBeingCreated() : null);
  }

  async function decide(wentWell) {
    const mine = held; if (!mine) return;
    const made = mine.making ? await mine.making : null;
    if (held !== mine) return;   // sent again meanwhile
    forget();
    const nothingElse = !mine.chosen && !openThread() && selection() === mine.at;
    const clear = mine.making ? Boolean(made) && openThread() === made.id : wentWell && nothingElse;
    if (clear && box().value === mine.words) await sendPrompt();
    else if (mine.words.trim() && box().value.trim() || hasFiles()) notSent();
  }

  // work: fetching settings and threads. Also for "try again" after a start that failed.
  async function run(work) {
    starting = true; let wentWell = false;
    try { const result = await work(); wentWell = true; return result; }
    finally { starting = false; void decide(wentWell); }
  }

  return { sendTyped, takeOver, run };
}
