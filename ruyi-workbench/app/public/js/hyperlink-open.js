// The only HyperLink script the home page loads. It shows the panel frame at once and fetches the rest when the panel is
// opened for the first time. Pointing at an entry already starts the fetch, so the content is there on the click.
import { state } from './state.js';
import { $, autoGrow, el, toast } from './util.js';
import { t } from './i18n.js';
import { buildModal } from './modal.js';
import { draftsOf } from './composer-drafts.js';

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

function hasWorkDraft(drafts, id) {
  const { text, attachments, work } = drafts.snapshot(id);
  if (!text.trim() && !attachments.length) return false;
  return Boolean(drafts.capture(id, text, attachments).work || work);
}

// The window belongs to one thread: {id, cwd, draft, stamp?}. It asks the server with this id and never looks which thread
// the workbench has open, so it also works from the steward's view.
//   draft(text)  puts a wish into the message box of that thread and returns the box, or nothing when it cannot be used.
//                Nothing is sent. The window closes and leaves the focus there.
//   stamp()      what must not change while the window is open. Another value closes it.
// It belongs to the view it was opened from as well: Ctrl+` changes the view behind it, and the box is then out of sight.
export function workbenchThread() {
  const session=state.currentSession;
  if (!session?.id) return null;
  const now=()=>state.currentSession, folder=()=>now()?.cwd || state.config?.defaultWorkspace || '';
  return {id:session.id,cwd:folder(),
    stamp:()=>JSON.stringify([now()?.id,folder(),now()?.mcpServers,now()?.permissionMode,state.config?.permissionMode]),
    draft(value,{job=false,workRef}={}) {
      const input=$('promptInput');
      if (!input || input.disabled || input.readOnly || now()?.id!==session.id) return null;
      const text=input.value+(input.value?'\n':'')+value, drafts=draftsOf(input);
      if (job && drafts && hasWorkDraft(drafts, session.id)) {
        toast(t('look.work.finishEdit'),'warn');
        return input;
      }
      if (drafts && (job || workRef)) drafts.write(session.id,{ text, work:job ? null : workRef, attachments:[] });
      else { input.value=text; input.dispatchEvent(new Event('input',{bubbles:true})); }
      autoGrow(input);
      return input;
    }};
}

// `run` opens the results of one job. `history` opens its record instead. Without a thread it is the one open in the workbench.
export function openHyperLinkProject({run,history=false,thread=workbenchThread(),piece}={}) {
  active?.close();
  const sessionId=thread?.id;
  if (!sessionId) { toast(t('hl.needSession'),'warn'); return null; }
  const body=el('div','hl-project'), foot=el('div','hl-tools hl-footer'), wait=el('div','hl-opening');
  body.setAttribute('aria-busy','true');
  for (const cls of ['hl-opening-nav','hl-opening-list','hl-opening-pane']) wait.append(el('span',cls));
  wait.setAttribute('aria-hidden','true');
  body.append(wait);
  const closers=[];
  let done=false;
  const end=()=>{ if (done) return; done=true; if (active===frame) active=null; closers.splice(0).forEach(fn=>fn()); };
  const modal=buildModal({title:t('hl.title'),body,foot,size:'hl-dialog',extraClass:'dynamic hl-backdrop',onCancel:()=>{ frame.unsaved=false; end(); },dirty:()=>frame.unsaved});
  const frame={unsaved:false,sessionId,thread,body,foot,backdrop:modal.backdrop,get closed() { return done; },onClose:fn=>{ if (done) fn(); else closers.push(fn); },
    close() { end(); modal.close(); }};
  active=frame;
  const page=document.documentElement, view=page.dataset.shellMode, watch=new MutationObserver(()=>{ if (page.dataset.shellMode!==view) frame.close(); });
  watch.observe(page,{attributes:true,attributeFilter:['data-shell-mode']});
  frame.onClose(()=>watch.disconnect());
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
      mountProject(frame,{run,history,piece});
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
