// node tools/check.js <scratch> <out> : clicks through sample2.html once; narrow window; every state in both themes for errors and cut words; contrast of every text of 青墨
const { use } = require('../../final/tools/edge.js'), path = require('path'), D = path.resolve(__dirname, '../../sample2.html').replace(/\\/g, '/'), OUT = process.argv[3];
use(async k => {
  const W = "document.querySelector('#win').contentWindow", F = "document.querySelector('#win').contentDocument", say = (a, b) => console.log(a, JSON.stringify(b));
  const click = async s => { await k.ev(`${F}.querySelector(${JSON.stringify(s)}).click()`); await k.sleep(150); };
  await k.size(1440, 949); await k.go(`file:///${D}`, `${F}?.querySelector('.lead')||${F}?.querySelector('#first .mark')`);
  say('first look', await k.ev("[document.querySelector('#looks [aria-pressed=true]').textContent,[...document.querySelectorAll('#looks button')].map(b=>b.textContent)]"));
  const fs = () => k.ev(`(()=>{const l=${F}.querySelector('.lead');return l?${W}.getComputedStyle(l).fontSize+' '+${W}.getComputedStyle(${F}.documentElement).getPropertyValue('--lane'):'-'})()`);
  await k.ev("document.querySelector('#state').value=2;document.querySelector('#state').onchange({target:{value:2}})"); await k.sleep(900);
  for (const l of ['L1', 'L2', 'L3', 'L4']) { await k.ev(`document.querySelector('#looks [data-look=${l}]').click()`); await k.sleep(250); say(l, await fs()); }
  await click('.file .btn.main'); say('result open', await k.ev(`[${F}.querySelector('#side .paper h1')?.textContent,${F}.body.className]`)); await click('#doors .word'); say('process', await k.ev(`${F}.querySelector('#side h3')?.textContent`));
  await click('.knock .word.act'); say('card', await k.ev(`${F}.querySelector('.card h2')?.textContent`)); await click('.card .choice'); say('answered', await k.ev(`${F}.querySelector('.knock')?.innerText`));
  await k.ev("document.querySelector('#themes [data-theme=dark]').click()"); await k.sleep(200); say('dark', await k.ev(`${F}.documentElement.dataset.theme`));
  const C = `(()=>{const w=window,d=document,lum=c=>{const v=c.map(x=>x/255).map(x=>x<=.03928?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2]},rgb=s=>(s.match(/[\\d.]+/g)||[]).map(Number);let low=[];const t=d.createTreeWalker(d.body,4);let n,c=0;while(n=t.nextNode()){if(!n.nodeValue.trim())continue;const e=n.parentElement;if(['SCRIPT','STYLE'].includes(e.tagName)||!e.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;const r=e.getBoundingClientRect();if(!r.width||w.getComputedStyle(e).fontSize==='0px')continue;let b=[255,255,255],p=e;for(;p;p=p.parentElement){const x=rgb(w.getComputedStyle(p).backgroundColor);if(x.length&&(x[3]??1)>0.9){b=x;break}}const A=lum(rgb(w.getComputedStyle(e).color)),B=lum(b),q=(Math.max(A,B)+.05)/(Math.min(A,B)+.05);c++;if(q<4.5)low.push(e.className+'|'+n.nodeValue.trim().slice(0,10)+'|'+q.toFixed(2))}return [c,low]})()`;
  let total = 0; const low = {}, over = {};
  for (const t of ['light', 'dark']) for (let s = 0; s < 17; s++) { await k.go(`file:///${D}#look=L4&theme=${t}&state=${s}&still`, `${F}?.querySelector('#layer')`); const r = await k.ev(`${W}.eval(${JSON.stringify(C)})`); total += r[0]; for (const x of r[1]) low[x] = 1;
    for (const x of await k.ev(`[...${F}.querySelectorAll('.ell,button,.words,.knock,.links,.does,#layer,h1,h2')].filter(e=>e.offsetWidth&&e.scrollWidth>e.clientWidth+1&&!e.matches('.hit')).map(e=>e.className+' '+e.innerText.slice(0,14))`)) over[x] = 1; }
  say('texts measured', total); say('contrast under 4.5', Object.keys(low)); say('cut', Object.keys(over));
  await k.size(900, 809); for (const [n, s] of [['answer', 2], ['steward', 13], ['first', 0], ['result', 11]]) { await k.go(`file:///${D}#look=L4&theme=light&state=${s}&still`, `${F}?.querySelector('#layer')`); await k.pic(path.join(OUT, 'narrow-' + n + '.png')); }
  console.log('errors', k.errors);
}, process.argv[2]).catch(e => { console.error(e); process.exit(1); });
