// Only a user gesture on a rendered conversation link can hand a file to the OS.
export function bindConversationFileLinks({ revealArtifact, currentSessionId, t }) {
  const menu = document.createElement('div');
  menu.className = 'conversation-link-menu';
  menu.setAttribute('popover', 'auto');
  let trigger;
  const findFile = target => target.closest?.('button.chat-file-link[data-file-path]');
  function sourceId(link) {
    return link.closest('[data-session-id]')?.dataset.sessionId
      || (link.closest('#stewardFeed') ? 'steward' : currentSessionId());
  }
  document.addEventListener('click', event => {
    const file = findFile(event.target);
    if (file) revealArtifact(file.dataset.filePath, 'open', sourceId(file), true);
  });
  document.addEventListener('contextmenu', event => {
    const file = findFile(event.target);
    const web = event.target.closest?.('#messages .md a[target="_blank"], #stewardFeed .md a[target="_blank"]');
    if (!file && !web) return;
    event.preventDefault();
    if (menu.matches(':popover-open')) menu.hidePopover();
    trigger = file || web;
    menu.replaceChildren();
    if (file) {
      const sessionId = sourceId(file);
      for (const [mode, label] of [['open', 'file.open'], ['select', 'file.reveal']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = t(label);
        button.onclick = () => {
          menu.hidePopover();
          revealArtifact(file.dataset.filePath, mode, sessionId, true);
        };
        menu.appendChild(button);
      }
    } else {
      const open = document.createElement('a');
      open.href = web.href;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.textContent = t('file.open');
      open.onclick = () => menu.hidePopover();
      menu.appendChild(open);
    }
    if (!menu.isConnected) document.body.appendChild(menu);
    const box = trigger.getBoundingClientRect();
    const pointer = event.clientX || event.clientY;
    menu.showPopover();
    menu.style.left = Math.max(0, Math.min(pointer ? event.clientX : box.left, innerWidth - menu.offsetWidth)) + 'px';
    menu.style.top = Math.max(0, Math.min(pointer ? event.clientY : box.bottom, innerHeight - menu.offsetHeight)) + 'px';
    menu.firstElementChild.focus({ preventScroll: true });
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();   // this Esc closes the menu; the window's own handler would stop the running turn with it
      menu.hidePopover();
      trigger?.focus({ preventScroll: true });
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? document.activeElement.nextElementSibling : document.activeElement.previousElementSibling;
      (next || (event.key === 'ArrowDown' ? menu.firstElementChild : menu.lastElementChild)).focus();
    }
  });
}
