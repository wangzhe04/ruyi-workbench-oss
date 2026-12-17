import { el } from './util.js';
import { t } from './i18n.js';
import { apiRaw } from './net.js';
import { sharedRange, videoSeconds, aligned } from './hyperlink-model.js';
import { numberField } from './hyperlink-controls.js';

export const maxArtifactBytes = 128 * 1024 * 1024;
async function artifactBlob(sessionId, entry, signal, master) {
  // Do not resolve the path of a component receipt against the session folder.
  if (entry.bytes>maxArtifactBytes) throw Error('artifact size');
  const response = await apiRaw(master ? '/api/hyperlink/master' : '/api/hyperlink/preview', {
    method:'POST', cache:'no-store', signal,
    body:JSON.stringify({ sessionId, ref:entry.ref, sha256:entry.sha256 })
  });
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const mimeOK = master ? type==='application/octet-stream' : ['video/mp4','video/webm'].includes(type);
  if (!response.ok || !mimeOK || Number(response.headers.get('content-length'))>maxArtifactBytes) {
    const error=new Error('artifact unavailable');
    if (!response.ok && type==='application/json') error.detail=await response.json().catch(()=>null);
    else await response.body?.cancel();
    throw error;
  }
  const reader=response.body.getReader();
  const chunks=[];
  let received=0;
  while (true) {
    const {value,done}=await reader.read();
    if (done) break;
    received+=value.byteLength;
    if (signal.aborted || received>maxArtifactBytes || (entry.bytes && received>entry.bytes)) {
      await reader.cancel();
      throw Error('artifact size');
    }
    chunks.push(value);
  }
  if (!received || (entry.bytes && received!==entry.bytes)) throw Error('artifact size');
  const file=new Blob(chunks,{type});
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  if (Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') !== entry.sha256) {
    throw Error('artifact changed');
  }
  return file;
}

export const masterBlob=(sessionId,item,signal)=>artifactBlob(sessionId,item,signal,true);

// Link at most two players on the source frame clock. Never display unrelated
// video outside the intersection, and release the decoded media with the modal.
export function mountPlayback(host, entries, {sessionId, signal, current, onFrame, onReady}) {
  const previews = entries.map(e => e.preview);
  const span = sharedRange(previews);
  if (entries.length > 2 || !span) return null;
  const alive = () => !signal.aborted && host.isConnected && current();
  const button = (key, action, label) => {
    const b = el('button', 'mini', label || t('hl.' + key));
    b.type = 'button';
    b.setAttribute('aria-label', t('hl.' + key));
    b.onclick = action;
    return b;
  };
  let cleanup = () => {}, seek = null, freeze = null, loadingNow = false;
  let frame = span.start;
  const renderLoad = failed => {
    const restore=host.contains(document.activeElement);
    cleanup();
    loadingNow = false;
    onReady?.(false);
    if (!alive()) return;
    const hint = el('span', 'hl-sub', t('hl.' + (failed ? 'previewFailed' : 'previewPrivate')));
    if (failed) hint.setAttribute('role', 'alert');
    const trigger=button(failed ? 'retry' : entries.length > 1 ? 'loadPair' : 'load', load);
    host.replaceChildren(trigger, hint);
    if (restore) trigger.focus({preventScroll:true});
  };
  async function load() {
    if (!alive() || loadingNow) return;
    loadingNow = true;
    const cancel = new AbortController();
    const grid = el('div','hl-players');
    const videos = entries.map(({label}) => {
      const wrap = el('figure'), video = el('video');
      video.muted = true;
      video.playsInline = true;
      video.disablePictureInPicture = true;
      video.disableRemotePlayback = true;
      video.preload = 'auto';
      video.setAttribute('aria-label',label);
      wrap.append(video,el('figcaption','',label));
      grid.appendChild(wrap);
      return video;
    });
    const lead = videos[0], urls = [];
    const controls = el('div','hl-tools hl-player-controls');
    const range = el('input','hl-scrub');
    range.type = 'range';
    range.min = String(span.start);
    range.max = String(span.end-1);
    range.step = '1';
    range.setAttribute('aria-label',t('hl.playhead'));
    const output = el('span','hl-position');
    const jump=numberField('sourceFrame',span.start,span.start,span.end-1);
    const sourceNow=()=>previews[0].sourceStart+Math.floor(lead.currentTime*span.fps+1e-5);
    let raf = 0, playing = false, generation = 0;
    const play = button('play', () => playing ? position(sourceNow()) : start());
    function pause() {
      playing = false;
      generation++;
      cancelAnimationFrame(raf);
      for (const video of videos) video.pause();
      play.textContent = t('hl.play');
      play.setAttribute('aria-label',play.textContent);
    }
    function update(value) {
      frame = Math.min(span.end-1, Math.max(span.start, value));
      range.value = String(frame);
      if (document.activeElement!==jump) jump.value=String(frame);
      output.textContent = t('hl.frame', {frame}) + ' · ' + (frame/span.fps).toFixed(3) + ' s';
      range.setAttribute('aria-valuetext',output.textContent);
      onFrame?.(frame);
    }
    function position(value) {
      pause();
      update(value);
      // Fractional frame boundaries can truncate to the preceding timestamp
      // in a media timescale. Seek just inside the requested frame, never past
      // the measured duration or the shared interval.
      videos.forEach((video,i) => {
        const time=videoSeconds(previews[i],frame);
        const bias=time>0 && aligned(previews[i]) ? Math.min(.0005,.1/span.fps,(video.duration-time)/2) : 0;
        video.currentTime=time+bias;
      });
    }
    function tick() {
      if (!playing || !alive()) return pause();
      const raw = sourceNow();
      if (raw >= span.end || videos.some(v => v.ended)) return position(span.end-1);
      if (raw !== frame) update(raw);
      if (videos.length === 2) {
        const other = videos[1];
        const target = lead.currentTime + (previews[0].sourceStart-previews[1].sourceStart)/span.fps;
        if (!other.seeking && !lead.seeking && Math.abs(other.currentTime-target) > .5/span.fps) {
          other.currentTime=Math.max(0,target);
        }
      }
      raf = requestAnimationFrame(tick);
    }
    async function start() {
      if (frame >= span.end-1) position(span.start);
      playing = true;
      const attempt = ++generation;
      play.textContent = t('hl.pause');
      play.setAttribute('aria-label',play.textContent);
      try {
        await Promise.all(videos.map(video => video.play()));
        if (generation === attempt && alive()) tick();
      } catch {
        if (generation === attempt && alive()) renderLoad(true);
      }
    }
    range.oninput = () => position(Number(range.value));
    controls.append(button('previous', () => position(frame-1),'−1'),play,button('next', () => position(frame+1),'+1'),range,output);
    if (videos.length===2) {
      const form=el('form','hl-tools hl-jump');
      const go=button('jumpFrame');
      go.type='submit';
      jump.required=true;
      jump.onfocus=()=>{ if (playing) position(sourceNow()); };
      form.onsubmit=e=>{
        e.preventDefault();
        const value=jump.valueAsNumber;
        if (Number.isSafeInteger(value) && value>=span.start && value<span.end) position(value);
      };
      form.append(jump,go);
      controls.append(form);
    }
    const loading = el('span','hl-sub',t('file.preview.loading'));
    loading.setAttribute('role','status');
    loading.tabIndex=-1;
    const requested=host.contains(document.activeElement);
    host.replaceChildren(loading);
    if (requested) loading.focus({preventScroll:true});
    const timeout = setTimeout(() => { if (alive() && !cancel.signal.aborted) renderLoad(true); }, 30000);
    cleanup = () => {
      clearTimeout(timeout);
      cancel.abort();
      pause();
      seek = null;
      freeze = null;
      for (const video of videos) {
        video.onerror = null;
        video.removeAttribute('src');
        video.load();
      }
      for (const url of urls) URL.revokeObjectURL(url);
      cleanup = () => {};
    };
    try {
      await Promise.all(videos.map(async (video,i) => {
        const blob = await artifactBlob(sessionId,previews[i],cancel.signal,false);
        if (cancel.signal.aborted || !alive()) return;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        await new Promise((resolve,reject) => {
          const abort = () => reject(Error('disposed'));
          cancel.signal.addEventListener('abort',abort,{once:true});
          video.onloadeddata = () => {
            cancel.signal.removeEventListener('abort',abort);
            video.onloadeddata = null;
            if (!Number.isFinite(video.duration) || video.duration <= videoSeconds(previews[i],span.end-1)) return reject(Error('incomplete'));
            resolve();
          };
          video.onerror = reject;
          video.src = url;
        });
      }));
      if (cancel.signal.aborted || !alive()) return;
      clearTimeout(timeout);
      videos.forEach(video => { video.onerror = () => renderLoad(true); });
      seek = position;
      freeze = () => { if (playing) position(sourceNow()); };
      // Never steal focus after a background seek or if the user moved on.
      const restore=document.activeElement===loading;
      host.replaceChildren(grid,controls);
      position(frame);
      onReady?.(true);
      if (restore) {
        play.focus({preventScroll:true});
        host.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    } catch {
      if (!cancel.signal.aborted && alive()) renderLoad(true);
    }
  }
  signal.addEventListener('abort', () => cleanup(), {once:true});
  renderLoad(false);
  return {
    span,
    freeze:()=>freeze?.(),
    seek(value) {
      if (!Number.isSafeInteger(value) || value < span.start || value >= span.end) return false;
      frame = value;
      if (seek) seek(frame);
      else if (!loadingNow) load();
      return true;
    }
  };
}
