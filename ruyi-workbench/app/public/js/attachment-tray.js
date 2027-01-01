'use strict';

// 输入框上方的附件托盘:渲染、上传(含「上传中…」占位与在飞计数)、缩略图 blob URL 的释放。
// 从 app.js 抽出 —— 组合根有行数护栏(frontend-domains D45 等,≤1280 且「不增行」),这一块带着 F13 的新增已放不下。
//
// 上传期间(F13,前端走查 W1-chat):修前 uploadFiles 全程没有任何进行中状态,发送过快时这一条消息漏掉附件、
// 附件反而挂到下一条消息上。现在:一进来就给每个文件放一个「上传中…」占位(只画在托盘里,不进 state.attachments
// —— 发送的永远是 state.attachments,占位不会被发出去),并把在飞数记到 state.uploading,sendPrompt 据此拦住发送。
// 缩略图预览用 URL.createObjectURL(file):修前从不释放。移除 / 发送出去 / 清场时经 revokeAttachmentPreview 释放。
import { state } from './state.js';
import { $, el, fmtBytes, toast } from './util.js';
import { api } from './net.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { prepareProtectedImages, releaseImagePreviews, discardProtectedImage, isProtectedImage } from './protected-image-state.js';
import { openImageRegionEditor } from './image-region-editor.js';
import { pictureWordsNote } from './picture-words.js';
import { NEW_TASK } from './new-task.js';
export { prepareProtectedImages } from './protected-image-state.js';

const IMAGE_NAME_RE = /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i;
const UPLOAD_MAX_BYTES = 90 * 1048576;
const SLOW_PICTURE_MS = 1500;   // 文件就在本机,传得很快:还没完就是在读图里的字
const needsProtectedPreview = record => isProtectedImage(record) && (state.config?.privacyModeV1 || 'off') !== 'off';

export function createAttachmentTray({ apiErrText = error => String((error && error.message) || error || ''), onChange = () => {} } = {}) {
  // 每条线程自己的托盘（只在这一页里记着）：没发出去的附件、还在传的那几个，都跟着线程走，不跟着人走。
  const kept = new Map();      // 线程 id -> { attachments, uploads }
  // A retry needs a distinct object for receipts, but shares the original upload's removal decision.
  const origins = new WeakMap(), removedByHand = new WeakSet();
  const original = file => origins.get(file) || file;
  function retryFile(file) {
    const copy = { ...file };
    origins.set(copy, original(file));
    return copy;
  }
  let owner = null;            // 屏上这一份是谁的；null = 手上没有线程
  let pendingUploads = [];     // 「上传中…」占位 { name, size, controller, cancelled },与 state.uploading 同步
  function revokeAttachmentPreview(record) {
    releaseImagePreviews(record);
  }

  // 同一条线程的托盘可以摆在两处（工作台输入框上方、管家右栏输入框上方）：附件只有一份，两处一起画。
  const places = [];
  const NONE = { attachments: [], uploads: [] };
  // 这条线程还摆在人面前没有：工作台开着它，或另一处托盘（管家右栏）正显示它。受保护的图片只在这时处理。
  const inFront = id => () => !!id && (state.currentSession?.id === id || places.some(place => place.id() === id));
  const trayAtHand = id => (id === NEW_TASK && owner !== '' ? kept.get('') || NONE : id && id !== owner && id !== NEW_TASK ? kept.get(id) || NONE : { attachments: state.attachments, uploads: pendingUploads });
  function renderAttachments() {
    drawTray($('attachmentTray'), state.currentSession?.id, { attachments: state.attachments, uploads: pendingUploads });
    for (const place of places) drawTray(place.host(), place.id(), place.id() ? trayAtHand(place.id()) : NONE);
    onChange();
  }
  function drawTray(tray, sessionId, { attachments, uploads }) {
    if (!tray) return;
    tray.innerHTML = '';
    attachments.forEach((f, i) => {
      const pill = el('span', 'attachment-pill');
      const protectedPreview = needsProtectedPreview(f);
      if (f.previewUrl && (!protectedPreview || (f.protectedImage && !f.imageReviewRequired))) {
        const thumb = document.createElement('img');
        thumb.className = 'attach-pill-thumb';
        thumb.src = f.previewUrl;
        thumb.alt = f.name || '';
        pill.appendChild(thumb);
      }
      pill.append(el('span', '', `${f.name} · ${fmtBytes(f.size)}`));
      const words = pictureWordsNote(f);
      if (words) pill.append(words);
      if (protectedPreview) {
        const preview = el('button', 'attach-protected-preview', t(f.imageBasePreview ? 'mediaImage.editRegions' : 'mediaImage.reviewCurrent'));
        preview.type = 'button';
        preview.dataset.imageAttachmentId = String(f.id);
        preview.disabled = !!f.imagePreparationController;
        preview.onclick = async () => {
          if (f.imageBasePreview) { openImageRegionEditor(f,{onChange:renderAttachments,sessionId,isCurrent:inFront(sessionId)}); return; }
          try { await prepareProtectedImages([f],sessionId,{force:true,review:true,regions:null,isCurrent:inFront(sessionId)}); }
          catch(e) { toast(apiErrText(e),'err'); }
          renderAttachments();
        };
        pill.appendChild(preview);
      }
      const x = el('button', 'attach-x'); x.appendChild(icon('close', 12)); x.setAttribute('aria-label', t('chat.attachRemoveAria')); x.title = t('common.remove');
      x.onclick = () => { const [removed] = attachments.splice(i, 1); removed?.imagePreparationController?.abort(); revokeAttachmentPreview(removed);
        if (removed) { removedByHand.add(original(removed)); void discardProtectedImage(removed).catch(() => {}); }
        renderAttachments(); };
      pill.appendChild(x);
      tray.appendChild(pill);
    });
    for (const slot of uploads) {
      const pill = el('span', 'attachment-pill uploading');
      pill.setAttribute('aria-busy', 'true');
      pill.append(el('span', '', `${slot.name} · ${t(slot.slow ? 'chat.attachmentPicture' : 'chat.attachmentUploading')}`));
      // W2-F10：占位也有 ×（与已传好的附件同一枚按钮、同一个样式）。上传卡住时发送一直被「附件还在上传」拦着，
      // 修前只能刷新页面；现在点 × 就中止这一发（AbortController）并撤掉占位。
      const x = el('button', 'attach-x'); x.type = 'button'; x.appendChild(icon('close', 12));
      x.setAttribute('aria-label', t('chat.attachCancelAria', { name: slot.name })); x.title = t('common.cancel');
      x.onclick = () => cancelSlot(slot);
      pill.appendChild(x);
      tray.appendChild(pill);
    }
  }

  // 换到另一条线程：手上的留给原来那条，那条自己的摆出来。还没开线程时加的，归第一条打开的线程。
  function showThreadTray(event) {
    const id = String(state.currentSession?.id || '');
    if (id === owner) return;
    if (event?.detail?.created && owner === '') owner = null;   // the new task gets its thread: what was added for it goes along (new-task.js)
    if (ahead?.to === id) moveAhead(); else ahead = null;
    if (id && since.length && !event?.detail?.created) {   // added for a thread that went, and another one comes: for the next task
      const held = keptFor(''), is = one => since.includes(one.record || one) || since.some(slot => slot.record === one);
      held.attachments.push(...state.attachments.filter(is)); held.uploads.push(...pendingUploads.filter(is)); state.attachments = state.attachments.filter(one => !is(one)); pendingUploads = pendingUploads.filter(one => !is(one));
    }
    since = [];
    const mine = kept.get(id) || { attachments: [], uploads: [] };
    kept.delete(id);
    if (owner === null) {   // 右栏可能已经替它带上了附件
      owner = id;
      letGo({ attachments: state.attachments, uploads: pendingUploads }, left); left = [];
      state.attachments.push(...mine.attachments); pendingUploads.push(...mine.uploads);
      state.uploading = pendingUploads.length;
      renderAttachments();
      return;
    }
    if (state.attachments.length || pendingUploads.length) kept.set(owner, { attachments: state.attachments, uploads: pendingUploads });
    owner = id;
    state.attachments = mine.attachments;
    pendingUploads = mine.uploads;
    state.uploading = pendingUploads.length;
    renderAttachments();
  }
  // 手上没有线程时按了回车：摆着的（连同已删线程留下的）就是要跟这句话走的，归刚为它开的那条。不等 thread-shown：受保护的图要先处理，
  // 那个事件会先到，把留下的当成不带走的丢掉，字发了、图没有。
  function trayGoesTo(id) {
    if (owner || !id) return;
    owner = null; left = since = [];
    showThreadTray();
  }
  globalThis.document?.addEventListener('ruyi:thread-shown', showThreadTray);
  // 一条线程被删了：它的附件跟着走，与 composer-drafts.js 对它的字同一条规矩。它若正在眼前，托盘里的（left）先留着，只是不带进下一条线程；
  // 之后新加的才归接下来打开的那一条（修前它们记在已删的线程名下，再也打不开）。
  let left = [], since = [];   // since: added after "delete" was pressed
  function letGo(tray, gone) {
    for (const slot of tray.uploads.filter(slot => gone.includes(slot))) { slot.cancelled = true; slot.controller.abort(); tray.uploads.splice(tray.uploads.indexOf(slot), 1); }
    const records = gone.map(item => item.record || item);
    for (const record of tray.attachments.filter(record => records.includes(record))) { revokeAttachmentPreview(record); tray.attachments.splice(tray.attachments.indexOf(record), 1); }
  }
  // "Delete" was pressed on these (thread-removal.js, new look): what is added after that is for what comes next, like the words.
  const before = new Map();
  globalThis.document?.addEventListener('ruyi:thread-leaves', event => { for (const id of event.detail.ids) before.set(id, [...trayAtHand(id).attachments, ...trayAtHand(id).uploads]); });
  globalThis.document?.addEventListener('ruyi:thread-gone', event => {
    const id = String(event.detail?.id || ''), tray = kept.get(id), had = before.get(id)?.flatMap(one => [one, one.record]); before.delete(id);
    const gone = ({ attachments, uploads }) => [...attachments, ...uploads].filter(one => !had || had.includes(one));
    if (id && id === owner) { moveAhead(); owner = null; left = gone({ attachments: state.attachments, uploads: pendingUploads }); since = [...state.attachments, ...pendingUploads].filter(one => !left.includes(one)); }
    else if (tray) {
      kept.delete(id); letGo(tray, gone(tray)); if (!tray.attachments.length && !tray.uploads.length) return;
      const next = owner === '' ? { attachments: state.attachments, uploads: pendingUploads } : keptFor('');
      next.attachments.push(...tray.attachments); next.uploads.push(...tray.uploads); state.uploading = pendingUploads.length; renderAttachments();
    }
  });
  // 传完的那一刻人可能已经在别的线程：落进它出发时那条线程的托盘。
  const trayOf = slot => [{ attachments: state.attachments, uploads: pendingUploads }, ...kept.values()].find(tray => tray.uploads.includes(slot));

  // 放行一个占位(成功 / 失败 / 过大 / 取消)就撤一个;幂等。
  function settleSlot(slot) {
    const uploads = trayOf(slot)?.uploads || [];
    const at = uploads.indexOf(slot);
    if (at >= 0) uploads.splice(at, 1);
    state.uploading = pendingUploads.length;
    renderAttachments();
  }
  function cancelSlot(slot) {
    slot.cancelled = true;
    try { slot.controller.abort(); } catch { /* 没有 AbortController 的宿主：靠 cancelled 标记丢结果 */ }
    settleSlot(slot);
  }
  // 「＋ 新线程」可能失败或被后一次取代：先记下此刻手上的是哪几个，等那条线程真的成了当前线程，这几个留给原来那条，
  // 这中间新加的归新线程。
  const captures = new Set();
  globalThis.document?.addEventListener('ruyi:thread-not-created', () => { captures.clear(); ahead = null; });
  // 点了另一条线程、它还没打开时加的，归刚点的那条，与那会儿打的字同一条规矩（composer-drafts.js wordsAhead／leaveAhead）：
  // 它打开了、人又去点了别的，就移到它名下；没打开，留在手上这条。
  let ahead = null;
  function moveAhead() {
    if (!ahead) return;
    const { to, records, uploads } = ahead; ahead = null;
    for (const slot of uploads) if (slot.record) records.add(slot.record);
    const files = state.attachments.filter(record => !records.has(record)), slots = pendingUploads.filter(slot => !uploads.has(slot));
    if (!files.length && !slots.length) return;
    state.attachments = state.attachments.filter(record => records.has(record));
    pendingUploads = pendingUploads.filter(slot => uploads.has(slot));
    for (const slot of slots) slot.owner = to;
    keptFor(to).attachments.push(...files); keptFor(to).uploads.push(...slots);
    state.uploading = pendingUploads.length;
    renderAttachments();
  }
  globalThis.document?.addEventListener('ruyi:thread-opening', event => {
    moveAhead();
    const to = String(event.detail?.id || '');
    if (to && to !== owner && !captures.size) ahead = { to, id: owner, records: new Set(state.attachments), uploads: new Set(pendingUploads) };
  });
  globalThis.document?.addEventListener('ruyi:thread-creating', moveAhead);
  function captureAttachmentCleanup() {
    moveAhead();
    const first = [...captures].find(capture => capture.id === owner);   // 没等建好又按了一次：这中间加的仍归新线程
    const uploads = new Set(first ? first.uploads : pendingUploads), records = new Set(first ? first.records : state.attachments), mine = { id: owner, records, uploads };
    captures.add(mine);
    return () => {
      for (const capture of [...captures]) if (capture.id === mine.id) captures.delete(capture);   // 连同被取代的那几次
      for (const slot of uploads) if (slot.record) records.add(slot.record);
      const newer = { attachments: state.attachments.filter(record => !records.has(record)), uploads: pendingUploads.filter(slot => !uploads.has(slot)) };
      state.attachments = state.attachments.filter(record => records.has(record));
      pendingUploads = pendingUploads.filter(slot => uploads.has(slot));
      showThreadTray();
      state.attachments.push(...newer.attachments);
      pendingUploads.push(...newer.uploads);
      state.uploading = pendingUploads.length;
      renderAttachments();
    };
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
  }

  // id：这几个文件是给哪条线程的；缺省是工作台开着的那条。
  async function uploadFiles(files, id = '') {
    const to = String(id || state.currentSession?.id || '');
    // 谁的模型来读它：它将归哪条线程。点了另一条、还没打开时是刚点的那条；正在新建时那条还没有，不指名，按新线程的默认来。
    const reader = String(id || (captures.size ? '' : ahead?.to || to));
    const list = [...files].filter(Boolean);
    const slots = list.map(file => ({ name: file.name, size: file.size, cancelled: false, owner: to, controller: typeof AbortController === 'function' ? new AbortController() : { abort() {} } }));
    if (to && to !== owner && id) {
      keptFor(to).uploads.push(...slots);
    } else pendingUploads.push(...slots);
    if (id) for (const held of [...captures, ahead]) if (held?.id === to) for (const slot of slots) held.uploads.add(slot);   // 指名给手上这条的，不跟着去新的那条
    state.uploading = pendingUploads.length;
    renderAttachments();
    for (let i = 0; i < list.length; i++) {
      const slot = slots[i], file = typeof list[i].then === 'function' ? await list[i] : list[i];   // 浏览器当场给不出的那种（page-drop.js）：占位先放下，它是给谁的就定了
      if (!file) { if (!slot.cancelled) toast(t('toast.uploadFail', { p1: slot.name }), 'err'); settleSlot(slot); continue; }
      const slow = IMAGE_NAME_RE.test(String(file.name || '')) ? setTimeout(() => { slot.slow = true; if (trayOf(slot)) renderAttachments(); }, SLOW_PICTURE_MS) : null;
      try {
        if (slot.cancelled) continue;
        if (file.size > UPLOAD_MAX_BYTES) { toast(t('toast.fileTooLarge', { p1: file.name }), 'err'); continue; }
        const data = await fileToBase64(file);
        if (slot.cancelled) continue;
        const res = await api('/api/upload', { method: 'POST', body: JSON.stringify({ name: file.name, data, sessionId: reader }), signal: slot.controller.signal });
        // 取消／清场之后才回来的结果不进托盘（服务端已落盘的那份文件不会被引用，无害）。
        if (slot.cancelled) continue;
        const record = res.file;
        if (record && IMAGE_NAME_RE.test(String(record.name || '')) && !needsProtectedPreview(record)) {
          record.previewUrl = URL.createObjectURL(file);
        }
        if (record) { slot.record = record; (trayOf(slot)?.attachments || state.attachments).push(record); }
        const thread = reader || slot.owner || state.currentSession?.id;
        if (record && thread) await prepareProtectedImages([record], thread, { signal:slot.controller.signal, isCurrent:() => inFront(thread)() || ahead?.to === thread });
      } catch (e) {
        if (slot.cancelled || (e && e.name === 'AbortError')) continue;   // 用户点了 ×：不是失败，不弹错
        toast(t('toast.uploadFail', { p1: apiErrText(e) }), 'err');
      } finally { clearTimeout(slow); settleSlot(slot); }
    }
  }

  const keptFor = id => { if (!kept.has(id)) kept.set(id, { attachments: [], uploads: [] }); return kept.get(id); };
  // 附件跟着它们那句话走，与 composer-drafts.js 的 gone / back 同一条规矩：按线程记，不看屏幕上此刻是谁。
  function filesGone(id, files) {
    const { attachments } = trayAtHand(id);
    for (const file of files) { const at = attachments.indexOf(file); if (at >= 0) attachments.splice(at, 1); revokeAttachmentPreview(file); }
    renderAttachments();
  }
  function filesBack(id, files, { refused = false } = {}) {
    if (refused) files = files.filter(file => !removedByHand.has(original(file))).map(retryFile);
    if (!id || !files.length) return;
    const attachments = id === owner ? state.attachments : keptFor(id).attachments;
    const mark = file => String(file.id || file.path || file.name || ''), here = new Set(attachments.map(mark));   // 从消息里取回的是另一份记录，同一个文件不放两遍
    attachments.unshift(...files.filter(file => !here.has(mark(file))));
    for (const capture of [...captures, ahead]) if (capture?.id === id) for (const file of files) capture.records.add(file);   // 正在新建、正在打开别的线程：它们不是写给那条的
    renderAttachments();
  }
  // 第二处托盘：{ host(), id() }。
  function trayAt(place) {
    places.push(place);
    return Object.freeze({
      render: renderAttachments, add: uploadFiles, list: id => trayAtHand(id).attachments.slice(), uploading: id => trayAtHand(id).uploads.length,
    });
  }

  return Object.freeze({ trayAt, trayGoesTo, filesOf: id => trayAtHand(id).attachments, filesWaiting: id => trayAtHand(id).attachments.length + trayAtHand(id).uploads.length, filesGone, filesBack, renderAttachments, revokeAttachmentPreview, uploadFiles, captureAttachmentCleanup, captureUploads: () => pendingUploads.slice() });
}

// 发过的图片取回来的地址（blob:）。它占着整张图，浏览器自己不会放：网页开几天，看过的每一张都还在。多于 keep 张时，页面上没有一处摆着的从最早的放起，
// 再看到时重取一次（就在本机）。
export function createPictureUrls(keep = 32) {
  const urls = new Map();   // key -> { url, pending }
  function letGo() {
    const shown = new Set(Array.from(document.images, img => img.src));
    for (const [key, { url }] of urls) {
      if (urls.size <= keep) return;
      if (url && !shown.has(url)) { urls.delete(key); URL.revokeObjectURL(url); }
    }
  }
  return (key, load) => {
    if (urls.has(key)) return urls.get(key).pending;
    const entry = { url: '', pending: load().then(blob => { entry.url = URL.createObjectURL(blob); setTimeout(letGo, 0); return entry.url; }) };   // 等要它的那一处摆上去再看
    urls.set(key, entry);
    entry.pending.catch(() => urls.delete(key));
    return entry.pending;
  };
}
