import { apiRaw } from './net.js';
import { $, el, fileBasename, autoGrow, toast } from './util.js';
import { t } from './i18n.js';

export function canPlayReference(path) {
  return /\.(mp4|webm|mp3|wav|m4a|ogg|flac)$/i.test(path);
}

// A second decoder lets the user keep the selected pose while sampling the full clip.
async function referenceStill(player, sheet, fps, signal) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const scale = Math.min(1, (sheet ? 480 : 1920) / Math.max(player.videoWidth, player.videoHeight));
  const width = Math.max(1, Math.round(player.videoWidth * scale));
  const height = Math.max(1, Math.round(player.videoHeight * scale));
  const timestamp = Math.round(player.currentTime * 1000);
  if (!sheet) {
    canvas.width = width;
    canvas.height = height;
    ctx.drawImage(player, 0, 0, width, height);
  } else {
    const cell = Math.max(width, 168);
    canvas.width = cell * 3;
    canvas.height = (height + 28) * 3;
    ctx.fillStyle = '#151618';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = '15px monospace';
    const probe = document.createElement('video');
    probe.muted = true;
    probe.preload = 'auto';
    const wait = event => new Promise((resolve, reject) => {
      const finish = callback => {
        clearTimeout(timer);
        probe.onerror = probe['on' + event] = null;
        signal.removeEventListener('abort', cancel);
        callback();
      };
      const cancel = () => finish(reject);
      const timer = setTimeout(cancel, 5000);
      signal.addEventListener('abort', cancel, { once: true });
      probe.onerror = cancel;
      probe['on' + event] = () => finish(resolve);
    });
    try {
      probe.src = player.src;
      await wait('loadeddata');
      for (let i = 0; i < 9; i++) {
        const seconds = probe.duration * (i + 0.5) / 9;
        probe.currentTime = seconds;
        await wait('seeked');
        const x = i % 3 * cell, y = Math.floor(i / 3) * (height + 28);
        ctx.drawImage(probe, x + (cell - width) / 2, y, width, height);
        ctx.fillText(seconds.toFixed(3) + 's  F' + (1 + Math.round(seconds * fps)), x + 8, y + height + 19);
      }
    } finally {
      probe.removeAttribute('src');
      probe.load();
    }
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.93));
  if (!blob) throw new Error('capture');
  return new File([blob], (sheet ? 'poses-' + fps + 'fps' : 'pose-' + timestamp + 'ms') + '.jpg', { type: blob.type });
}

// A film or sound that is written anew while somebody has it open: the player goes on with what it has, says that there is a newer
// one, and loads it when it is asked to. Whoever knows that files may have changed (the end of a turn) calls this.
export function checkOpenReferences(root = document) {
  for (const box of root.querySelectorAll('ruyi-reference')) void box.askVersion?.();
}

// A hidden player still sounds, and nobody can stop what nobody can see: when another thread is shown, or the other view comes, the
// films and sounds of the workbench that are not on the screen stop. One that can be seen goes on. The steward's column does its own.
function stopUnseen() {
  for (const media of document.querySelectorAll('.app-shell video, .app-shell audio')) if (!media.paused && !media.getClientRects().length) media.pause();
}
if (globalThis.document && globalThis.MutationObserver) {
  document.addEventListener('ruyi:thread-shown', stopUnseen);
  new MutationObserver(stopUnseen).observe(document.documentElement, { attributes: true, attributeFilter: ['data-shell-mode'] });
}

// An authenticated blob keeps the token out of URLs. Release it when the preview or thread changes.
//   thread   { draft(text), attach?(file) }: the message box this preview belongs to. Without it the one of the workbench,
//            where `attach` takes the still pictures. A place for reading (`data-reading`) offers none of these buttons.
export function mountReference(host, path, sessionId, { lazy = false, attach = null, motion = null, thread = null } = {}) {
  if (!host || !canPlayReference(path)) return;
  if (!customElements.get('ruyi-reference')) {
    customElements.define('ruyi-reference', class extends HTMLElement {
      disconnectedCallback() {
        queueMicrotask(() => { if (!this.isConnected) this.dispose?.(); });
      }
    });
  }
  const box = el('ruyi-reference', 'reference-player');
  host.appendChild(box);
  const button = (label, action) => {
    const node = el('button', 'mini', label);
    node.type = 'button';
    node.onclick = action;
    return node;
  };
  // The button that is pressed goes away, or is switched off, while the file is read. If the focus was on it, it goes to what comes in its
  // place, unless somebody has taken it meanwhile.
  let held = false;
  const pressed = work => () => { held = box.contains(document.activeElement); return work(); };
  const settle = node => { if (held && (!document.activeElement || document.activeElement === document.body)) node.focus({ preventScroll: true }); held = false; };
  const isVideo = /\.(mp4|webm)$/i.test(path);
  const attachHere = thread ? thread.attach : attach;
  const workbenchDraft = text => {
    const input = $('promptInput');
    if (input) input.value += (input.value ? '\n' : '') + text;
    return input;
  };
  const address = more => '/api/file/preview?' + new URLSearchParams({ path, playback: '1', ...more, sessionId: sessionId || '' });
  // `old`: the player that is open. It stays until the new one can be played, and it stays for good if there is no new one to be had:
  // the file on the disk is already written over, so what is open may be the last copy.
  // One that can be opened may still break off later (a film that is being written): so the one before is kept, to go back to.
  let earlier = null;
  const load = async (old = null, kept = null) => {
    const controller = new AbortController();
    const player = document.createElement(isVideo ? 'video' : 'audio');
    player.controls = true;
    player.playsInline = true;
    player.setAttribute('aria-label', fileBasename(path));
    let url;
    const release = () => {
      controller.abort();
      player.onerror = null;
      player.pause();
      player.removeAttribute('src');
      player.load();
      if (url) URL.revokeObjectURL(url);
    };
    const mine = () => { release(); box.dispose = box.askVersion = null; };
    box.dispose = old ? () => { release(); old.dispose(); } : mine;
    const fail = message => {
      if (!old) {
        const back = earlier && button(t('media.earlier'), pressed(() => { const last = earlier; earlier = null; return load(null, last); })), again = button(t('media.retry'), pressed(() => load()));
        mine(); box.replaceChildren(el('span', 'muted', message), again, ...(back ? [back] : [])); return settle(again);
      }
      release(); box.dispose = old.dispose; old.say(message);
    };
    if (!old) box.replaceChildren(el('span', 'muted', t('file.preview.loading')));
    try {
      const res = kept || await apiRaw(address(), { signal: controller.signal });
      if (!kept && (!res.ok || !/^(audio|video)\//.test(res.headers.get('content-type') || ''))) return fail(res.status === 413 ? t('media.size') : t('media.unavailable'));
      const blob = kept ? kept.blob : await res.blob(), version = kept ? kept.version : res.headers.get('x-file-version');
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      const playable = old && new Promise((resolve, reject) => { player.onloadedmetadata = resolve; player.onerror = reject; });
      if (old) player.preload = 'metadata'; else player.onerror = () => fail(t('media.decode'));
      player.src = url;
      if (old) {
        if (!await playable.then(() => true, () => false)) return controller.signal.aborted ? undefined : fail(t('media.decode'));
        if (controller.signal.aborted) return;
        player.onerror = () => fail(t('media.decode')); old.dispose(); earlier = old.held; old = null; box.dispose = mine;
      }
      const toolbar = el('div', 'reference-tools');
      const rate = el('select');
      rate.setAttribute('aria-label', t('media.speed'));
      for (const n of [0.25, 0.5, 0.75, 1, 1.5, 2]) rate.add(new Option(n + '×', String(n), false, n === 1));
      rate.onchange = () => { player.playbackRate = Number(rate.value); };
      player.onratechange = () => { rate.value = String(player.playbackRate); };
      const loop = button(t('media.loop'), () => {
        player.loop = !player.loop;
        loop.setAttribute('aria-pressed', String(player.loop));
      });
      loop.setAttribute('aria-pressed', 'false');
      const time = el('output');
      const fps = el('select');
      fps.setAttribute('aria-label', t('media.fps'));
      for (const n of [24, 25, 30, 60]) fps.add(new Option(n + ' fps', String(n), false, n === (motion?.fps || 30)));
      const frame = () => Math.round(player.currentTime * Number(fps.value)) + 1;
      const update = () => {
        time.textContent = player.currentTime.toFixed(3) + ' s' + (isVideo ? ' · F' + frame() : '');
      };
      fps.onchange = player.ontimeupdate = player.onseeked = update;
      update();
      const step = delta => {
        player.pause();
        player.currentTime = Math.max(0, Math.min(player.duration || 0, (frame() - 1 + delta) / Number(fps.value)));
      };
      toolbar.append(rate, loop);
      if (isVideo) toolbar.append(fps, button(t('media.prev'), () => step(-1)), button(t('media.next'), () => step(1)));
      toolbar.append(time);
      const draft = key => {
        player.pause();
        const text = t(key, { path: JSON.stringify(path), seconds: player.currentTime.toFixed(3), fps: fps.value, frame: frame() });
        const input = thread ? thread.draft(text) : workbenchDraft(text);
        if (!input) return;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
        autoGrow(input);
      };
      const actions = el('div', 'reference-tools');
      if (isVideo) {
        if (attachHere) {
          const capture = async (sheet, control) => {
            player.pause();
            control.disabled = true;
            control.dataset.capturing = '1';
            try {
              const file = await referenceStill(player, sheet, Number(fps.value), controller.signal);
              if (box.isConnected && !controller.signal.aborted) await attachHere(file, sessionId);
            } catch {
              if (!controller.signal.aborted) toast(t('media.captureError'), 'err');
            } finally { delete control.dataset.capturing; enableCapture(); }
          };
          const still = button(t('media.still'), () => capture(false, still));
          const sheet = button(t('media.sheet'), () => capture(true, sheet));
          still.disabled = sheet.disabled = true;
          const enableCapture = () => {
            const busy = player.seeking || player.readyState < 2 || !player.videoWidth;
            still.disabled = busy || !!still.dataset.capturing;
            sheet.disabled = busy || !!sheet.dataset.capturing;
          };
          for (const event of ['loadeddata', 'seeking', 'seeked', 'canplay']) player.addEventListener(event, enableCapture);
          enableCapture();
          actions.append(still, sheet);
        }
        actions.append(button(t('media.modeling'), () => draft('media.modelDraft')),
          button(t('media.keyframes'), () => draft('media.motionDraft')));
        if (motion?.frameCount && [24, 25, 30, 60].includes(motion.fps)) {
          fps.disabled = true;
          for (const row of (Array.isArray(motion.worstFrames) ? motion.worstFrames : []).slice(0, 3)) {
            if (!Number.isInteger(row.frame) || row.frame < 1 || row.frame > motion.frameCount) continue;
            const jump = button(t('media.inspectFrame', { frame: row.frame, error: row.poseErrorPx }), () => {
              player.pause();
              player.currentTime = (row.frame - 1) / motion.fps;
            });
            jump.title = String(row.worstJoint || '');
            actions.append(jump);
          }
        } else actions.append(button(t('media.build'), () => draft('media.buildDraft')));
      } else actions.append(button(t('media.cue'), () => draft('media.cueDraft')));
      box.replaceChildren(player, toolbar, ...(host.closest('[data-reading]') ? [] : [actions]));
      settle(player);
      box.askVersion = version && (async () => {
        const now = await apiRaw(address({ version: '1' }), { signal: controller.signal }).then(answer => (answer.ok ? answer.json() : null)).catch(() => null);
        if (!now?.version || now.version === version || controller.signal.aborted || box.querySelector('.reference-newer')) return;
        const note = el('div', 'reference-tools reference-newer');
        note.setAttribute('role', 'status');
        const words = el('span', 'muted', t('media.newer')), get = button(t('media.loadNewer'), pressed(() => { get.disabled = true; return load({ dispose: mine, say, held: { blob, version } }); }));
        const say = message => { get.disabled = false; words.textContent = t('media.newerFailed', { reason: message }); settle(get); };
        note.append(words, get);
        player.after(note);
      });
    } catch { if (!controller.signal.aborted) fail(t('media.unavailable')); }
  };
  if (!lazy) return void load();
  const start = button(t('media.preview', { file: fileBasename(path) }), pressed(() => load()));
  start.classList.add('reference-start');
  box.appendChild(start);
}
