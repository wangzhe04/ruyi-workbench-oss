import { el } from './util.js';
import { text, button, note, badge, label, group, progress, feedback } from './hyperlink-controls.js';
import { refRun, runId, rows, count, trackName, copyTrackName, manifestBytes, checkedManifest, bindSelection } from './hyperlink-model.js';
import { trackInput } from './hyperlink-actions.js';
import { masterBlob, maxArtifactBytes } from './hyperlink-playback.js';

const present=(ctx,host)=>!ctx.signal.aborted && host.isConnected && ctx.current();
const sourceName=(track,revision)=>'HyperLink-'+track+'-r'+revision+'.json';

function saveBlob(blob,filename) {
  const url=URL.createObjectURL(blob);
  try {
    const link=el('a');
    link.download=filename;
    link.href=url;
    link.click();
  } finally { setTimeout(()=>URL.revokeObjectURL(url),1000); }
}

export function mountDelivery(host,item,ctx) {
  const tools=el('div','hl-tools');
  const status=el('div','hl-stack hl-download');
  const copied=el('div','hl-stack');
  status.setAttribute('role','status');
  copied.setAttribute('role','status');
  const active=()=>present(ctx,tools);
  const id=runId(item.jobId)?item.jobId:item.run;
  const filename='Ruyi-'+id.slice(0,8)+'-'+(item.candidate || 'clip')+'.npz';
  const download=button(text('downloadMaster'),async()=>{
    if (!active() || download.disabled) return;
    download.disabled=true;
    status.replaceChildren(note(text('verifyMaster')));
    try {
      const blob=await masterBlob(ctx.sessionId,item,ctx.signal);
      if (!active()) return;
      saveBlob(blob,filename);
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
  download.title=filename;
  if (item.bytes>maxArtifactBytes) {
    download.disabled=true;
    status.append(note(text('masterTooLarge')));
  }
  const copy=button(text('copyRef'),async()=>{
    if (!active() || copy.disabled) return;
    copy.disabled=true;
    try {
      await navigator.clipboard.writeText(item.ref);
      if (active()) copied.replaceChildren(note(text('refCopied')));
    } catch {
      if (!active()) return;
      const input=el('input');
      input.type='text';
      input.readOnly=true;
      input.value=item.ref;
      input.setAttribute('aria-label',text('copyRef'));
      copied.replaceChildren(note(text('manualCopy')),input);
      input.select();
    } finally { copy.disabled=false; }
  });
  copy.dataset.copy='ref';
  const ask=button(text('draftDelivery'),()=>{
    if (active()) ctx.draft(text('deliveryDraft',{ref:item.ref,sha256:item.sha256}));
  });
  ask.dataset.draft='delivery';
  tools.append(download);
  if (ctx.preflight) {
    const preflight=button(text('quickBrief'),ctx.preflight);
    preflight.dataset.go='brief';
    tools.append(preflight);
  }
  tools.append(copy,ask);
  host.append(tools,status,copied);
}

export function exportButton(track,revision,controls,ctx) {
  const status=el('div','hl-transfer-status');
  status.setAttribute('role','status');
  const download=button(text('exportTrack'),async()=>{
    if (!present(ctx,controls) || download.disabled) return;
    download.disabled=true;
    status.replaceChildren(note(text('loading')));
    try {
      const {manifest}=await ctx.query('export',{track,revision},ctx.signal);
      if (manifest?.track!==track || manifest.revision!==revision || !await checkedManifest(manifest)) {
        feedback(status,{code:'rlink.manifest'}); return;
      }
      if (!present(ctx,controls)) return;
      saveBlob(new Blob([JSON.stringify(manifest)],{type:'application/json'}),sourceName(track,revision));
      status.replaceChildren(note(text('exported',{n:manifest.assets.length})));
    } catch (e) {
      if (present(ctx,controls)) feedback(status,e.detail || e);
    } finally { download.disabled=false; }
  });
  download.title=text('transferHint');
  download.dataset.download='track';
  controls.append(download,status);
}

function saveTarget(host,args,ctx) {
  const {query,signal,editAllowed,openTrack,draft}=ctx;
  const name=trackInput(copyTrackName(args.manifest.track,ctx.tracks));
  const form=el('form','hl-tools hl-restore');
  const inspect=button(text('checkVersion'));
  inspect.type='submit';
  form.append(label('restoreTarget',name),inspect);
  const result=el('div','hl-stack');
  let ticket=0;
  name.oninput=()=>{ ticket++; result.replaceChildren(); };
  form.onsubmit=async e=>{
    e.preventDefault();
    const token=++ticket;
    const track=name.value.trim();
    if (!trackName(track)) { result.replaceChildren(progress(text('trackHint')));return; }
    const active=()=>token===ticket && present(ctx,result);
    result.replaceChildren(progress());
    try {
      const head=await query('selected',{track},signal);
      if (!active()) return;
      if (!count(head.revision) || head.revision!==head.latestRevision) {
        feedback(result,{code:'rlink.conflict'});return;
      }
      const expectedRevision=head.revision;
      result.replaceChildren(note(text(expectedRevision?'restoreExisting':'restoreNew',{track,n:expectedRevision})));
      if (!editAllowed || head.editAllowed!==true) {
        result.append(note(text('editNeeded')),button(text('restoreDraftBtn'),()=>draft(text('restoreDraft',{track,n:expectedRevision}))));
        return;
      }
      const save=button(text('restoreSave'),async()=>{
        if (!active()) return;
        save.disabled=inspect.disabled=name.disabled=true;
        try {
          const reply=await query('select',{...args,track,expectedRevision},signal);
          if (!active()) return;
          if (reply.revision!==expectedRevision+1 || reply.ref!==args.ref) throw Error('revision');
          result.replaceChildren(progress(text('saved',{track,n:reply.revision})),button(text('openTrack'),()=>openTrack(track)));
        } catch(e) {
          if (active()) { feedback(result,e.detail||e);result.append(note(text('checkBeforeRetry'))); }
        } finally { inspect.disabled=name.disabled=false; }
      },'primary');
      result.append(save);
    } catch(e) { if (active()) feedback(result,e.detail||e); }
  };
  host.append(form,result);
}

// A binding is a project-local receipt reference. Never use studioPath or
// any text from the JSON file as a file-system instruction or agent prompt.
export function mountTransfer(host,ctx) {
  const {wrap,panel}=group('restoreTrack');
  const input=el('input');
  input.type='file';
  input.accept='.json,application/json';
  const details=el('div','hl-stack');
  const state=el('div','hl-stack');
  const {query,signal,draft}=ctx;
  let request=0;
  async function rebind(manifest,bindings,token) {
    const active=()=>token===request && present(ctx,panel);
    details.replaceChildren(progress());
    try {
      const data=await query('rebind',{manifest,bindings},signal);
      if (!active()) return;
      const list=el('ul','hl-jobs');
      const unresolved=new Map();
      let missing=false;
      if (!Array.isArray(data.items) || data.items.length!==manifest.assets.length) throw Error('binding');
      for (const [i,row] of data.items.entries()) {
        const asset=manifest.assets[i];
        if (!row || row.key!==asset.key || row.sha256!==asset.sha256 || row.type!==asset.type ||
            !['bound','missing','ambiguous'].includes(row.state)) throw Error('asset mismatch');
        const line=el('li','hl-line');
        const code=row.key+' · '+asset.type+' · '+asset.sha256.slice(0,12);
        line.append(el('span','hl-id',code),badge(text('binding.'+row.state),row.state==='bound'?'':'warn'));
        if (row.state==='bound' && refRun(row.ref)) {
          line.append(el('span','hl-id',row.ref));
          bindings[row.key]=row.ref;
        } else if (row.state==='missing') missing=true;
        else if (row.state==='ambiguous') {
          const field=el('select');
          field.setAttribute('aria-label',text('selectSource',{key:row.key}));
          field.add(new Option(text('selectSource',{key:row.key}),''));
          for (const c of rows(row.choices,16)) {
            if (refRun(c?.ref) && refRun(c.ref)===c.run) field.add(new Option(c.ref,c.ref));
          }
          line.append(field);
          if (row.choiceCount>16) {
            const exact=el('input');
            exact.type='text';
            exact.maxLength=42;
            exact.autocomplete='off';
            exact.oninput=()=>{ if(exact.value) field.value=''; };
            field.onchange=()=>{ if(field.value) exact.value=''; };
            line.append(label('exactBinding',exact),note(text('limitedBindings')));
            unresolved.set(row.key,()=>exact.value?exact:field);
          } else unresolved.set(row.key,()=>field);
        }
        list.append(line);
      }
      details.replaceChildren(list);
      if (data.ready) {
        const args=bindSelection(manifest,data);
        if (!args) { feedback(details,{code:'rlink.binding'});return; }
        saveTarget(details,args,{...ctx,editAllowed:ctx.editAllowed && data.editAllowed===true});
        return;
      }
      const review=progress('');
      const retry=button(text('retryBinding'),()=>{
        const next={...bindings};
        for (const [key,resolve] of unresolved) {
          const field=resolve();
          if (!refRun(field.value)) { review.textContent=text('selectSource',{key});field.focus();return; }
          next[key]=field.value;
        }
        rebind(manifest,next,++request);
      });
      if (missing) details.append(note(text('missingBindings')),button(text('locateBindings'),()=>draft(text('locateDraft'))));
      details.append(retry,review);
    } catch(e) {
      if (active()) {
        feedback(details,e.detail||e);
        details.append(button(text('retryBinding'),()=>rebind(manifest,{},++request)));
      }
    }
  }
  input.onchange=async()=>{
    const token=++request;
    const file=input.files?.[0];
    details.replaceChildren();
    state.replaceChildren();
    if (!file) return;
    if (!file.size || file.size>manifestBytes) {
      input.value='';
      feedback(state,{code:file.size>manifestBytes?'rlink.limit':'rlink.manifest'});
      return;
    }
    state.replaceChildren(progress());
    try {
      const manifest=JSON.parse(await file.text());
      if (!await checkedManifest(manifest)) throw Error('invalid manifest');
      if (!present(ctx,panel) || token!==request) return;
      state.replaceChildren(note(text('restoreSource',{track:manifest.track,n:manifest.revision,
        assets:manifest.assets.length,layers:manifest.layers.length})));
      await rebind(manifest,{},token);
    } catch {
      if (present(ctx,panel) && token===request) {
        input.value='';
        feedback(state,{code:'rlink.manifest'});
      }
    }
  };
  panel.append(note(text('transferHint')),label('chooseManifest',input),state,details);
  host.append(wrap);
}
