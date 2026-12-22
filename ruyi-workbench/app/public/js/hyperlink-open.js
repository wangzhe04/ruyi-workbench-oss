// The only HyperLink script the home page loads. It shows the panel frame at once and fetches the rest when the panel is
// opened for the first time. Pointing at an entry already starts the fetch, so the content is there on the click.
import { state } from './state.js';
import { el, toast } from './util.js';
import { t } from './i18n.js';
import { buildModal } from './modal.js';

let shell=null, active=null;
export function prefetchHyperLink() {
  shell ??= import('./hyperlink-project.js').catch(error=>{ shell=null; throw error; });
  return shell;
}
const early=()=>{ prefetchHyperLink().catch(()=>{}); };
export function warmHyperLink(entry) {
  if (!entry) return;
  entry.addEventListener('pointerenter',early,{once:true});
  entry.addEventListener('focus',early,{once:true});
}

// `run` opens the results of one job. `history` opens its record instead.
export function openHyperLinkProject({run,history=false}={}) {
  active?.close();
  const sessionId=state.currentSession?.id;
  if (!sessionId) { toast(t('hl.needSession'),'warn'); return null; }
  const body=el('div','hl-project'), foot=el('div','hl-tools hl-footer'), wait=el('div','hl-opening');
  body.setAttribute('aria-busy','true');
  for (const cls of ['hl-opening-nav','hl-opening-list','hl-opening-pane']) wait.append(el('span',cls));
  wait.setAttribute('aria-hidden','true');
  body.append(wait);
  const closers=[];
  let done=false;
  const end=()=>{ if (done) return; done=true; if (active===frame) active=null; closers.splice(0).forEach(fn=>fn()); };
  const modal=buildModal({title:t('hl.title'),body,foot,size:'hl-dialog',extraClass:'dynamic hl-backdrop',onCancel:end});
  const frame={sessionId,body,foot,backdrop:modal.backdrop,get closed() { return done; },onClose:fn=>{ if (done) fn(); else closers.push(fn); },
    close() { end(); modal.close(); }};
  active=frame;
  // The language can still be on its way when somebody is quick.
  const rename=()=>{ const box=modal.backdrop.querySelector('.modal'); box.setAttribute('aria-label',t('hl.title')); box.querySelector('h3').textContent=t('hl.title'); };
  window.addEventListener('i18n:change',rename);
  frame.onClose(()=>window.removeEventListener('i18n:change',rename));
  const load=async()=>{
    try {
      const {mountProject}=await prefetchHyperLink();
      if (done) return;
      body.removeAttribute('aria-busy');
      body.replaceChildren();
      mountProject(frame,{run,history});
    } catch {
      if (done) return;
      const note=el('div','hl-empty'), text=el('p','hl-sub',t('hl.openFailed')), again=el('button','primary',t('hl.retry'));
      text.setAttribute('role','alert');
      again.type='button';
      again.onclick=()=>{ body.replaceChildren(wait); load(); };
      note.append(text,again);
      body.replaceChildren(note);
    }
  };
  load();
  return frame;
}
