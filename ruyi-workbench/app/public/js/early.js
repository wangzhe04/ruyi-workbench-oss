// What somebody does while the page is still starting. The buttons and the box stand in index.html, but nobody listens until all
// modules have run (half a second on a quick computer, many seconds on a slow one). A click was lost then, Enter only added an
// empty line, and an old draft was put over words that had just been typed.
// This file is no module and stands in <head>, so it is there first. It notes what is clicked and typed and shows on the button that
// it waits. js/page-start.js takes over when everything is wired up: release() presses each button once, in the order of the last
// clicks, and tells the boxes that they were typed into. Sending is not among them: page-start.js decides about that.
// Two switches turn something round whose state is not known yet (Agent team, stop the steward). index.html has them disabled, so that
// nothing is held for them.
(function () {
  'use strict';
  var BUTTONS = 'button, [role="button"], [role="menuitem"]', FIELDS = 'input, textarea';
  var held = [], typed = new Set(), before = new Map(), sent = null, composing = null, own = null;
  // Only what index.html brought along. A button that a script has made has its own listener already and would be pressed twice.
  // "interactive" comes when the page is read and before the first module runs.
  function count() { if (!own && document.readyState !== 'loading') own = new Set(document.querySelectorAll(BUTTONS)); }
  function mark(button, on) {
    if (!button) return;
    button.classList.toggle('early-held', on);
    if (on) button.setAttribute('aria-busy', 'true'); else button.removeAttribute('aria-busy');
  }
  function drop(button) { held = held.filter(function (other) { return other !== button; }); mark(button, false); }
  function send() {
    var box = document.getElementById('promptInput');
    sent = { words: box ? box.value : '', forNew: held.some(function (button) { return button.id === 'newSessionBtn'; }) };
    mark(document.getElementById('sendBtn'), true);
  }
  function onClick(event) {
    var button = event.target && event.target.closest ? event.target.closest(BUTTONS) : null;
    if (!button || own && !own.has(button)) return;
    if (button.id === 'sendBtn') { send(); return; }
    // Pressed again because nothing happened: once is meant. Of the two views the last one counts.
    var seg = button.closest('#lensSeg');
    held.slice().forEach(function (other) { if (other === button || seg && seg.contains(other)) drop(other); });
    held.push(button); mark(button, true);
  }
  function onKey(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229 || !event.target || event.target.id !== 'promptInput') return;
    event.preventDefault(); send();
  }
  function isField(node) { return Boolean(node && node.matches && node.matches(FIELDS)); }
  function onBefore(event) { if (isField(event.target) && !before.has(event.target)) before.set(event.target, event.target.value); }
  function onInput(event) { if (isField(event.target)) typed.add(event.target); }
  function onCompose(event) { composing = event.type === 'compositionstart' ? event.target : null; }
  var listeners = [['click', onClick], ['keydown', onKey], ['beforeinput', onBefore], ['input', onInput], ['compositionstart', onCompose], ['compositionend', onCompose]];
  listeners.forEach(function (one) { document.addEventListener(one[0], one[1], true); });
  document.addEventListener('readystatechange', count);
  // css/looks/next.css (4b) hides what is not in its place yet, until js/look.js says that it is. A module that never comes does not leave the page empty for ever.
  setTimeout(function () { document.documentElement.setAttribute('data-stands', ''); }, 20000);

  window.ruyiEarly = {
    // What was in the box when it was sent, and whether "new thread" had been pressed before that. null: nothing was sent.
    sent: function () { return sent; },
    composing: function (box) { return composing === box; },
    // The draft of last time and what was typed since: both, the draft first. Nothing typed: the draft alone. The browser had put
    // something back into the box itself, and it was changed: what stands there now is the draft.
    withDraft: function (box, draft) {
      var words = box.value;
      if (!typed.has(box)) return draft;
      if (before.get(box)) return words;
      return !words || words === draft ? draft : words.indexOf(draft) >= 0 ? words : draft + '\n' + words;
    },
    release: function (press) {
      listeners.forEach(function (one) { document.removeEventListener(one[0], one[1], true); });
      var buttons = held; held = [];
      if (press === false) mark(document.getElementById('sendBtn'), false);
      if (press !== false) typed.forEach(function (box) {
        box.dispatchEvent(new Event('input', { bubbles: true }));
        if (box.type === 'file') box.dispatchEvent(new Event('change', { bubbles: true }));
      });
      buttons.forEach(function (button) { mark(button, false); if (press !== false && button.isConnected && !button.disabled) button.click(); });
    },
    mark: mark,
  };
})();
