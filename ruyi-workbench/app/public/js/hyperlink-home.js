// Where the window looks, and whether it may only look. A thread keeps the works it made in a folder it has left, and a thread
// that may only use other MCP servers still shows what is there. In both cases the server shows and nothing here is offered:
// no brief, no choice, no wish put into the message box (src/13bq).
import { el } from './util.js';
import { t, tCount } from './i18n.js';
import { button } from './hyperlink-controls.js';

// In an earlier folder only the works and their records are left.
const elsewhere=['brief','plans','studio','timeline'], calls=['brief','plans'];

//   module()  the component on the screen: one may be out of reach for this thread while the next one is not
//   moved()   the window looks into another folder now, so what was counted no longer holds
export function createHome({module,refresh,moved}) {
  const bar=el('div','hl-home'), limited=new Map(), looking=()=>!at && limited.size>0 && limited.get(module())===true;
  let homes=[], at=null, gone=false;
  function go(next) { at=next; moved(); paint(); refresh(); }
  function paint() {
    const parts=[];
    if (at) {
      const back=button(t('hl.home.back'),()=>go(null),'mini');
      back.dataset.home='back';
      parts.push(el('span','',t('hl.home.here',{name:at.name})),back);
    } else {
      if (gone && module()==='motion') parts.push(el('span','',t('hl.away.bar')));
      else if (looking()) parts.push(el('span','',t('hl.looking')));
      for (const home of homes) {
        const open=button(tCount('hl.home.other',home.works,{name:home.name}),()=>go(home),'mini');
        open.title=home.path;
        open.dataset.home=home.id;
        parts.push(open);
      }
    }
    if (at) bar.title=at.path; else bar.removeAttribute('title');
    bar.replaceChildren(...parts);
    bar.hidden=!parts.length;
  }
  paint();
  return Object.freeze({
    bar, paint,
    params:()=>at?{home:at.id}:{},
    // A row in the conversation names its work and not the folder. The answer says where it was found, and the window stays there.
    heard(data,{action,profile='motion'}) {
      if (Array.isArray(data.homes)) homes=data.homes.filter(home=>/^[a-f0-9]{16}$/.test(home?.id) && home.works>0).slice(0,8);
      if (/^[a-f0-9]{16}$/.test(data.home?.id) && data.home.id!==at?.id) { at=data.home; moved(); }
      if (action==='library' && !data.home) { limited.set(profile,data.looking===true); if (profile==='motion') gone=data.away===true; }
      if (action==='inspect' && !data.home && data.receipt?.profile) limited.set(data.receipt.profile,data.looking===true);
      if (action==='modules' && Array.isArray(data.modules)) for (const m of data.modules) limited.set(m?.id,m?.limited===true);
    },
    // Why no wish can be written from here, or nothing.
    refusal:()=>at?t('hl.home.draft'):gone && module()==='motion'?t('hl.away.draft'):looking()?t('hl.lookingDraft'):'',
    // The component was removed (the server shows records, names and pictures), and: this is an earlier folder.
    away:()=>gone && module()==='motion',
    elsewhere:()=>!!at,
    hides:key=>at?elsewhere.includes(key):limited.get('motion')===true && calls.includes(key),
    only:()=>!!at || looking(),
  });
}
