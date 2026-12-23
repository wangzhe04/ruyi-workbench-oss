// Where the window looks, and whether it may only look. A thread keeps the works it made in a folder it has left, and a thread
// that may only use other MCP servers still shows what is there. In both cases the server shows and nothing here is offered:
// no brief, no choice, no wish put into the message box (src/13bk).
import { el } from './util.js';
import { t, tCount } from './i18n.js';
import { button } from './hyperlink-controls.js';

// In an earlier folder only the works and their records are left.
const elsewhere=['brief','plans','studio','timeline'], calls=['brief','plans'];

export function createHome({refresh}) {
  const bar=el('div','hl-home');
  let homes=[], at=null, looking=false;
  function go(next) { at=next; looking=false; paint(); refresh(); }
  function paint() {
    const parts=[];
    if (at) {
      const back=button(t('hl.home.back'),()=>go(null),'mini');
      back.dataset.home='back';
      parts.push(el('span','',t('hl.home.here',{name:at.name})),back);
    } else {
      if (looking) parts.push(el('span','',t('hl.looking')));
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
    bar,
    params:()=>at?{home:at.id}:{},
    // A row in the conversation names its work and not the folder. The answer says where it was found, and the window stays there.
    heard(data,action) {
      if (Array.isArray(data.homes)) homes=data.homes.filter(home=>/^[a-f0-9]{16}$/.test(home?.id) && home.works>0).slice(0,8);
      if (/^[a-f0-9]{16}$/.test(data.home?.id)) at=data.home;
      if (action==='library') looking=data.looking===true && !data.home;
      if (data.homes || data.home || action==='library') paint();
    },
    // Why no wish can be written from here, or nothing.
    refusal:()=>at?t('hl.home.draft'):looking?t('hl.lookingDraft'):'',
    hides:(key,limited)=>at?elsewhere.includes(key):!!limited && calls.includes(key),
    only:()=>!!at || looking,
  });
}
