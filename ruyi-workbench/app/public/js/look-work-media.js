import { t } from './i18n.js';
import { el } from './util.js';
import { panelOf } from './hyperlink-project.js';
import { fillPictures } from './hyperlink-pictures.js';
import { editionRow, fileEdition } from './hyperlink-collection.js';
import { audioPeaks, fileActions, shortSound } from './hyperlink-cards.js';
import { artifactBlob } from './hyperlink-files.js';
import { rows } from './hyperlink-core.js';

// One shelf page. Read receipts in batches as pictures enter the viewport. Only one stage can be alive.
export function workMedia({ sessionId, query, current, signal, refresh, title, edit, autoplay, currentVersion }) {
  const cache = new Map(), targets = new Map(), pending = new Set();
  let scheduled = false, playing, hover;
  const alive = () => !signal.aborted && current();
  const limited = v => v.limited || cache.get(v)?.looking;
  function stop() {
    clearTimeout(hover);
    playing?.abort();
    playing = null;
  }
  async function load(list) {
    const profile = list[0].profile;
    const panel = await panelOf(profile);
    if (!alive()) return;
    const missing = list.filter(v => !cache.has(v));
    if (missing.length) {
      const data = await query('library', { ...(profile === 'motion' ? {} : { profile }), pieces: missing.map(v => v.ref), limit: 40 }, signal);
      if (!alive()) return;
      for (const row of rows(data.items)) {
        const v = missing.find(item => item.ref === row?.ref && item.sha256 === row.sha256);
        if (!v || !panel.valid(row)) continue;
        cache.set(v, { row, away: data.away === true, looking: data.looking === true });
        for (const node of targets.get(v) || []) {
          if (panel.kindOf) node.dataset.kind = panel.kindOf(row);
          const label = node.closest('button')?.querySelector('.look-work-title');
          if (label) label.textContent = title(v, row);
        }
      }
    }
    return panel;
  }
  const byRow = new WeakMap();
  async function wave(row) {
    const read = AbortSignal.any([signal,AbortSignal.timeout(10000)]);
    const peaks = await audioPeaks(await artifactBlob(sessionId,row,read,'audio'),read,21);
    if (!peaks || !alive()) return;
    for (const node of targets.get(byRow.get(row)) || []) {
      const bars = el('span','look-work-wave');
      for (const value of peaks) {
        const bar = el('i');
        bar.style.height = Math.max(2,Math.round(value * 28)) + 'px';
        bars.append(bar);
      }
      node.replaceChildren(bars);
      node.classList.add('hl-drawn');
    }
  }
  async function draw() {
    scheduled = false;
    const visible = [...pending];
    pending.clear();
    for (const profile of new Set(visible.map(v => v.profile))) {
      const list = visible.filter(v => v.profile === profile);
      while (list.length && alive()) {
        const batch = list.splice(0,24);
        try {
          const panel = await load(batch);
          if (!alive()) return;
          const ready = batch.flatMap(v => {
            const row = cache.get(v)?.row;
            if (!row) return [];
            byRow.set(row,v);
            return [row];
          });
          for (const row of ready.filter(shortSound)) {
            if (!alive()) return;
            await wave(row).catch(() => {});
          }
          const rest = ready.filter(row => !shortSound(row));
          if (rest.length && alive()) await fillPictures(rest, { thumbOf: row => targets.get(byRow.get(row)), panel, sessionId, query, signal, current, end: signal });
        } catch { /* A work can still be opened without its cover. */ }
      }
    }
  }
  const seen = new WeakMap();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const v = seen.get(entry.target);
      if (!entry.isIntersecting || !v) continue;
      observer.unobserve(entry.target);
      targets.set(v,(targets.get(v) || []).filter(node => node.isConnected));
      targets.get(v).push(entry.target);
      pending.add(v);
    }
    if (!scheduled && pending.size) { scheduled = true; queueMicrotask(draw); }
  });
  const theme = new MutationObserver(() => {
    for (const [v,nodes] of targets) if (v.profile === 'motion') {
      for (const node of nodes) if (node.isConnected) observer.observe(node);
      targets.delete(v);
    }
  });
  theme.observe(document.documentElement,{ attributes: true, attributeFilter: ['data-theme'] });
  signal.addEventListener('abort', () => { stop(); observer.disconnect(); theme.disconnect(); }, { once: true });

  async function motion(host,v,row,s,detail = false) {
    const [{ sceneOf },{ mountStage }] = await Promise.all([import('./hyperlink-look.js'),import('./motion-stage.js')]);
    if (s.aborted || !alive()) return;
    const scene = await sceneOf(row,sessionId,AbortSignal.any([s,AbortSignal.timeout(30000)]));
    if (s.aborted || !alive() || !host.isConnected) return;
    const handles = detail && !limited(v) && (await import('./look-work-pose.js')).poseHandles(edit,s);
    if (s.aborted || !alive()) return;
    const stage = mountStage(host,{ takes: [{ scene, label: title(v,row) }], signal: s, label: title(v,row), autoplay: !detail || autoplay, onPose: handles?.draw });
    if (!stage) throw Error();
    if (handles) stage.root.append(handles.hint);
    return stage;
  }
  function picture(v,button) {
    const thumb = el('span','hl-thumb');
    thumb.setAttribute('aria-hidden','true');
    thumb.dataset.kind = v.profile === 'motion' ? 'motion' : v.type?.split('.')[0] || 'file';
    seen.set(thumb,v);
    observer.observe(thumb);
    if (!button || v.profile !== 'motion') return thumb;
    const begin = () => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || !alive()) return;
      stop();
      const child = playing = new AbortController(), s = child.signal;
      hover = setTimeout(async () => {
        try {
          await load([v]);
          const item = cache.get(v);
          if (!item || item.away || s.aborted || !alive()) return;
          const host = el('span','look-work-motion');
          host.inert = true;
          thumb.after(host);
          s.addEventListener('abort', () => host.remove(), { once: true });
          await motion(host,v,item.row,s);
        } catch { child.abort(); }
      },180);
    };
    button.onpointerenter = begin;
    button.onfocus = begin;
    button.onpointerleave = button.onblur = stop;
    return thumb;
  }
  async function show(v,player,delivery,describe,onStage,retry) {
    const host = retry ? player.firstChild : el('div');
    if (!retry) player.replaceChildren(host);
    function ready() {
      if (retry && document.activeElement === retry) {
        player.tabIndex = -1;
        player.focus({ preventScroll:true });
      }
      retry?.remove();
    }
    stop();
    const s = (playing = new AbortController()).signal;
    const active = () => !s.aborted && alive();
    host.replaceChildren(el('span','muted',t('common.loading')));
    try {
      const panel = await load([v]);
      if (!active()) return;
      const item = cache.get(v);
      if (!item) throw Error();
      const row = editionRow(currentVersion?.() || v,item.row);
      describe(row);
      const ctx = { sessionId, query, signal: s, current: active, downloadOnly: true,
        taken: async file => {
          if (!row.digest || !row.catalog || row.catalog.unavailable) return;
          try { await fileEdition(query,currentVersion?.() || v,row,{ action: 'take', file }); if (alive()) refresh(); }
          catch { if (active()) delivery.append(el('span','',t('hl.versions.failed'))); }
        } };
      host.replaceChildren();
      if (item.away) { host.append(picture(v),el('span','muted',t('hl.away.bar'))); return ready(); }
      if (v.profile === 'motion') {
        const { mountDelivery } = await import('./hyperlink-delivery.js');
        if (!active()) return;
        mountDelivery(delivery,row,ctx);
      } else delivery.append(fileActions(row,ctx));
      const take = delivery.querySelector('[data-download]');
      take.textContent = t('look.work.take');
      take.className = 'look-word look-primary';
      if (v.profile === 'motion') {
        const stage = await motion(host,v,row,s,true);
        if (active() && !limited(v) && stage) onStage?.(stage);
      }
      else {
        const media = await panel.viewer(host,row,ctx);
        if (autoplay && media && active() && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          if (media.tagName === 'VIDEO') media.muted = true;
          media.play().catch(() => {});
        }
      }
      if (active() && limited(v)) host.append(el('p','muted',t('hl.looking')));
      if (active()) ready();
    } catch {
      if (!active()) return;
      host.replaceChildren(picture(v),el('span','muted',t(v.profile === 'motion' ? 'hl.look.failedAlone' : 'hl.file.failed')));
      if (!retry) {
        retry = el('button','look-word',t('hl.retry'));
        retry.type = 'button';
        player.append(retry);
      }
      retry.removeAttribute('aria-disabled');
      retry.onclick = () => {
        if (!active() || retry.getAttribute('aria-disabled') === 'true') return;
        retry.setAttribute('aria-disabled','true');
        cache.delete(v);
        delivery.replaceChildren();
        void show(v,player,delivery,describe,onStage,retry);
      };
    }
  }
  return { picture, show, limited, row: v => cache.get(v)?.row };
}
