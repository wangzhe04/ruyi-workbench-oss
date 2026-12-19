'use strict';
const fs=require('node:fs');
const path=require('node:path');

function controls(fx,ok) {
  // Hit-test the actual button after layout. HTMLElement.click() would also
  // "succeed" on hidden or clipped controls in a collapsed panel.
  const click = async selector => {
    const sel=JSON.stringify(selector);
    if (!await fx.waitForEval('!!document.querySelector('+sel+')?.getClientRects().length',200)) {
      throw Error('Control not visible '+selector);
    }
    const pos=await fx.evaluate(`(async()=>{
      const el=document.querySelector(${sel});
      el.scrollIntoView({block:'center',inline:'nearest'});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const b=el.getBoundingClientRect();
      const x=b.left+b.width/2,y=b.top+b.height/2;
      return el.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
    })()`);
    if (!pos) throw Error('Control obstructed '+selector);
    await fx.cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',...pos});
    for (const type of ['mousePressed','mouseReleased']) {
      await fx.cdp.send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
    }
  };
  const type = (selector,value) => fx.evaluate(`(() => {
    const i=document.querySelector(${JSON.stringify(selector)});
    i.value=${JSON.stringify(value)};
    i.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  const expect = async (expr,name) => {
    if (!await fx.waitForEval(expr,200)) throw Error('Timeout waiting for '+name);
    ok(true,name);
  };
  const screenshot = async (name,bounds) => {
    const dir=process.env.RUYI_HYPERLINK_UI_EVIDENCE;
    if (!dir || !path.isAbsolute(dir)) return;
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'live-'+name+'.png'),await fx.screenshot(bounds));
  };
  return {click,type,expect,screenshot};
}

module.exports={controls};
