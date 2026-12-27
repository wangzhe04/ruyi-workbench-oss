// Aligned facts for the selected versions. Missing measurements stay out of the table.
import { el, fmtBytes } from './util.js';
import { text, button, note } from './hyperlink-controls.js';
import { coverOf, readCovers } from './work-covers.js';

async function compareMotion(stage,items,ctx) {
  const {sessionId,signal,current,query}=ctx;
  try {
    const [{sceneOf,onlyPerformer},{mountStage},{differences}]=await Promise.all([
      import('./hyperlink-look.js'),import('./motion-stage.js'),import('./motion-stage-difference.js')
    ]);
    const takes=await Promise.all(items.map(async({row,short})=>({scene:onlyPerformer(await sceneOf(row,sessionId,signal),row),label:short})));
    if (signal.aborted || !current()) return;
    const difference=differences(takes.map(t=>t.scene));
    if (mountStage(stage,{takes,signal,difference,autoplay:false,label:items.map(i=>i.label).join(' / ')})) return difference.readings;
  } catch { /* A stored picture can still be shown. */ }
  if (signal.aborted || !current()) return;
  stage.replaceChildren(note(text('look.noDrawing')));
  await readCovers(items.map(i=>i.row),query,signal);
}

export async function showVersions(stage,facts,items,ctx) {
  const {panel,motion,signal,current}=ctx, files=!!panel.viewer, players=[];
  stage.append(note(text('loading')));
  if (!motion) stage.replaceChildren();
  if (!files && !motion) await readCovers(items.map(i=>i.row),ctx.query,signal);
  if (signal.aborted || !current()) return;
  const columns=items.map(({row,label,use},i)=>{
    const col=el('section','hl-column'), media=el('div','hl-media'), title=button(label,()=>ctx.open(i),'hl-word');
    col.append(title,note(items[i].note));
    facts.append(col);
    if (files) {
      col.prepend(media);
      panel.viewer(media,row,ctx).then(player=>{
        if (!player || signal.aborted) return;
        players.push(player);
        player.addEventListener('play',()=>{
          for (const other of players) if (other!==player && !other.paused) {
            other.pause();
            if (other.currentTime<player.duration) player.currentTime=other.currentTime;
          }
        },{signal});
      });
    }
    return {col,media,use};
  });
  const values=motion && await compareMotion(stage,items,ctx);
  if (signal.aborted || !current()) return;
  if (values) stage.append(note(text('versions.marked',{n:items[0].version})));
  const durations=items.map(({row})=>row.frames/row.fps || row.durationMs/1000);
  function fact(key,values,format,bars) {
    if (!values.every(Number.isFinite)) return;
    const shown=values.map(format);
    if (new Set(shown).size<2) return;
    columns.forEach(({col},i)=>{
      const line=el('div','hl-version-fact');
      line.append(el('span','hl-sub',text('versions.'+key)),el(shown[i]===shown[0]?'span':'strong','',shown[i]));
      if (bars?.[i]) line.append(bars[i]);
      col.append(line);
    });
  }
  const meters=durations.map(n=>{
    if (!(n>0)) return null;
    const bar=el('meter');
    bar.max=Math.max(...durations);
    bar.value=n;
    bar.setAttribute('aria-label',text('versions.length'));
    return bar;
  });
  fact('length',durations,n=>n.toFixed(2)+' s',meters);
  if (values) {
    fact('hand',values.map(m=>m.hand),n=>Math.round(n*100)+' cm');
    fact('head',values.map(m=>m.head),n=>Math.round(n*100)+' cm');
    fact('speed',items.map(({row})=>row.profile?.averageSpeedMetresPerSecond),n=>n.toFixed(2)+' m/s');
  } else fact('size',items.map(({row})=>row.bytes),fmtBytes);
  columns.forEach(({col,media,use},i)=>{
    if (!files && !values) {
      const src=coverOf(items[i].row)?.image;
      if (src) { media.append(Object.assign(el('img'),{src,alt:items[i].label})); col.prepend(media); }
    }
    if (use) col.append(use);
  });
}
