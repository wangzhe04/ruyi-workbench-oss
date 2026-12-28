// Save, reuse or hand on one motion take.
import { el } from './util.js';
import { revertedTime } from './hyperlink-timing-model.js';
import { projectCopyText } from './hyperlink-brief-model.js';
import { text, button, note, feedback, projectCopyButton } from './hyperlink-controls.js';
import { runId, refRun, digest } from './hyperlink-core.js';
import { castOf } from './hyperlink-model.js';
import { masterBlob, maxArtifactBytes, saveBlob } from './hyperlink-files.js';
import { workFile } from './work-names.js';

const present=(ctx,host)=>!ctx.signal.aborted && host.isConnected && ctx.current();

export function mountDelivery(host,item,ctx) {
  const tools=el('div','hl-tools');
  const status=el('div','hl-stack hl-download');
  const copied=el('div','hl-stack');
  status.setAttribute('role','status');
  copied.setAttribute('role','status');
  const active=()=>present(ctx,tools);
  const id=runId(item.jobId)?item.jobId:item.run;
  // By the name the work has at that moment. It can be changed while this stands on the page.
  const cast=castOf(item), glb=item.glb || cast?.glb, called=(ext,part)=>workFile(item.work,ext,'Ruyi-'+id.slice(0,8)+'-'+part);
  const download=button(text('downloadMaster'),async()=>{
    if (!active() || download.disabled) return;
    download.disabled=true;
    status.replaceChildren(note(text('verifyMaster')));
    try {
      const read=ctx.downloadOnly?AbortSignal.any([ctx.signal,AbortSignal.timeout(60000)]):ctx.signal;
      const blob=await masterBlob(ctx.sessionId,item,read), filename=called('npz',item.candidate || 'clip');
      if (!active()) return;
      saveBlob(blob,filename);
      ctx.taken?.(filename);
      status.replaceChildren(note(text('masterRequested',{filename})));
    } catch(e) {
      if (!active()) return;
      if (e.detail?.code) feedback(status,e.detail);
      else status.replaceChildren();
      const hint=note(text('downloadFailed'));
      hint.setAttribute('role','alert');
      status.append(hint);
    } finally { download.disabled=false; }
  },'primary');
  download.dataset.download='master';
  if (item.bytes>maxArtifactBytes) {
    download.disabled=true;
    status.append(note(text('masterTooLarge')));
  }
  const copy=projectCopyButton({kind:'ref',item,ref:item.ref,sha256:item.sha256},copied,active,projectCopyText);
  const ask=button(text('draftDelivery'),()=>{
    if (active()) ctx.draft(text('deliveryDraft',{ref:item.ref,sha256:item.sha256}));
  });
  ask.dataset.draft='delivery';
  tools.append(download);
  if (ctx.downloadOnly) { host.append(tools,status); return; }
  // The same take for Blender, Godot, Unreal: with body, props and clean curves in one file.
  if (refRun(glb?.ref) && digest(glb.sha256) && !(glb.bytes>maxArtifactBytes)) {
    const model=button(text(cast?'downloadSceneGlb':'downloadGlb'),async()=>{
      if (!active() || model.disabled) return;
      model.disabled=true;
      status.replaceChildren(note(text('verifyMaster')));
      try {
        const blob=await masterBlob(ctx.sessionId,glb,ctx.signal), name=called('glb',cast?'scene':item.candidate || 'clip');
        if (!active()) return;
        saveBlob(blob,name);
        ctx.taken?.(name);
        status.replaceChildren(note(text('masterRequested',{filename:name})));
      } catch (e) {
        if (!active()) return;
        if (e.detail?.code) feedback(status,e.detail); else { const failed=note(text('downloadFailed')); failed.setAttribute('role','alert'); status.replaceChildren(failed); }
      } finally { model.disabled=false; }
    });
    model.dataset.download='glb';
    tools.append(model);
  }
  if (ctx.preflight) {
    const preflight=button(text('quickBrief'),ctx.preflight);
    preflight.dataset.go='brief';
    tools.append(preflight);
  }
  tools.append(copy);
  if (!revertedTime(item)) tools.append(ask);
  host.append(tools,status,copied);
}
