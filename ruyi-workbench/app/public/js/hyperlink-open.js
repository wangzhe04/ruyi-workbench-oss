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

// Keep the existing project, playback clock and unsaved controls mounted across window changes.
function windowControls(frame) {
  const {backdrop}=frame, box=backdrop.querySelector('.modal'), head=box.querySelector('.modal-head');
  const controls=el('div','hl-window-tools'), divider=el('div','hl-window-divider');
  let mode='normal', previous=mode, explicit=false, owner=null, width=62;
  const floating=()=>mode==='dock' || mode==='min';
  const buttons=['dock','min','max'].map(name=>{
    const b=el('button','hl-window-button');
    b.type='button'; b.dataset.windowAction=name;
    b.onclick=()=>set(mode==='min' && name==='min'?previous:mode===name?'normal':name);
    controls.append(b);
    return b;
  });
  head.append(controls);
  divider.tabIndex=0;
  divider.setAttribute('role','separator');
  divider.setAttribute('aria-orientation','vertical');
  divider.setAttribute('aria-valuemin','40'); divider.setAttribute('aria-valuemax','76');
  box.append(divider);
  const size=n=>{
    width=Math.min(76,Math.max(40,Math.round(n)));
    divider.setAttribute('aria-valuenow',String(width));
    if (mode==='dock') document.body.style.setProperty('--hl-dock-width',width+'vw');
  };
  divider.addEventListener('keydown',e=>{
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    size(e.key==='Home'?40:e.key==='End'?76:width+(e.key==='ArrowLeft'?2:-2));
  });
  divider.addEventListener('pointerdown',e=>{
    if (e.button || owner!==null) return;
    e.preventDefault(); divider.setPointerCapture(e.pointerId); owner=e.pointerId;
  });
  divider.addEventListener('pointermove',e=>{ if (e.pointerId===owner) size(100*(1-e.clientX/window.innerWidth)); });
  for (const type of ['lostpointercapture','pointerup','pointercancel']) divider.addEventListener(type,e=>{ if (e.pointerId===owner) owner=null; });
  function label() {
    divider.setAttribute('aria-label',t('hl.window.width'));
    for (const b of buttons) {
      const name=b.dataset.windowAction, action=name===mode?'restore':name;
      b.textContent=t('hl.window.'+action); b.title=b.textContent;
      b.dataset.icon=action;
      b.setAttribute('aria-label',b.textContent);
    }
  }
  // A media request may finish after the window was tucked away.
  box.addEventListener('play',e=>{
    if (mode==='min' && e.target.matches('audio,video')) e.target.pause();
  },true);
  function set(next,manual=true) {
    if (frame.closed) return;
    if (manual) explicit=true;
    if (next==='min') {
      previous=mode;
      for (const player of box.querySelectorAll('.ms,.hl-player')) player.dispatchEvent(new Event('hl:pause'));
      for (const media of box.querySelectorAll('audio,video')) if (!media.paused) media.pause();
    }
    mode=next; backdrop.dataset.window=mode; document.body.classList?.toggle('has-hl-dock',mode==='dock');
    backdrop.classList.toggle('modal-backdrop',!floating());
    box.setAttribute('aria-modal',String(!floating()));
    if (mode==='dock') size(width); else document.body.style.removeProperty?.('--hl-dock-width');
    label();
    if (manual) buttons.find(b=>b.dataset.windowAction===(mode==='normal'?'max':mode))?.focus({preventScroll:true});
  }
  head.addEventListener('dblclick',e=>{ if (!e.target.closest('button')) set(mode==='min'?previous:mode==='max'?'normal':'max'); });
  backdrop.addEventListener('hl:edit',()=>{ if (!explicit && mode==='normal') set('max',false); });
  frame.restore=()=>{ if (mode==='min') set(previous); else if (mode==='dock') set('max'); else return false; return true; };
  frame.onClose(()=>{ document.body.style.removeProperty?.('--hl-dock-width'); document.body.classList?.remove('has-hl-dock'); });
  label();
  return label;
}

// `run` opens the results of one job. `history` opens its record instead. Without a thread it is the one open in the workbench.
export function openHyperLinkProject({run,history=false,thread=workbenchThread(),piece}={}) {
  if (active && !run && !history && !piece && active.sessionId===thread?.id && active.restore()) return active;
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
  const renameControls=windowControls(frame);
  const page=document.documentElement, view=page.dataset.shellMode, watch=new MutationObserver(()=>{ if (page.dataset.shellMode!==view) frame.close(); });
  watch.observe(page,{attributes:true,attributeFilter:['data-shell-mode']});
  frame.onClose(()=>watch.disconnect());
  // The language can still be on its way when somebody is quick.
  const rename=()=>{ const box=modal.backdrop.querySelector('.modal'); box.setAttribute('aria-label',t('hl.title')); box.querySelector('h3').textContent=t('hl.title'); renameControls(); };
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
