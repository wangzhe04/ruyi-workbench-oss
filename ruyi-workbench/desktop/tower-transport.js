async function towerTransport(encoded, nonce, origin) {
  'use strict';
  // Only this page can run a fixed Tower procedure. No session data is read from storage.
  const reply = value => window.chrome.webview.postMessage(nonce + ':' + JSON.stringify(value));
  try {
    if (!['https://tower-ai.yottastudios.com','https://tower-ai-private.yottastudios.com','http://tower-ai-private.yottastudios.com'].includes(origin) ||
        location.origin !== origin || location.pathname !== '/image' || window.top !== window) return;
    const packet = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0))));
    const {op, input} = packet;
    if (op === 'web.inspect' || op === 'web.submit') {
      const models = {
        'gemini-nano-banana-2.1:image':'Nano Banana 2.1', 'gemini-2.5-flash-image:image':'Nano Banana',
        'gemini-3-pro-image:image':'Nano Banana Pro', 'gemini-3.1-flash-image:image':'Nano Banana 2',
        'veo-3.1-fast-generate:video':'Veo 3.1 Fast', 'veo-3.1-generate:video':'Veo 3.1',
      };
      const wanted = models[input.model];
      if (!wanted || input.provider !== 'zetta_ai' || input.imageNum !== 1 || location.search.includes('topic=')) return reply({status:409});
      const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
      const until = async (check,count=40) => {
        for(let i=0;i<count;i++) { const value=check(); if(value) return value; await wait(150); }
      };
      const vis = node => node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
      const all = selector => Array.from(document.querySelectorAll(selector)).filter(vis);
      const text = node => (node?.innerText || '').trim().replace(/\s+/g,' ');
      const combo = () => document.querySelector('[role=combobox]');
      const select = () => combo()?.closest('.ant-select') || combo()?.parentElement?.parentElement?.parentElement;
      const current = () => text(select()).includes(wanted) && !Object.values(models).some(other=>other!==wanted && other.startsWith(wanted) && text(select()).includes(other));
      const diagnostic = step => reply({status:422,step});
      if (!await until(combo)) return diagnostic('form');
      await wait(750);
      if (!current()) {
        const trigger = select()?.querySelector('.ant-select-selector') || combo();
        trigger.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0}));
        const option = await until(()=>{
          const hit = all('.ant-select-item-option-content').find(n=>text(n)===wanted);
          const scroller = all('.rc-virtual-list-holder')[0];
          if (!hit && scroller) {
            const deltaY = scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-1 ? -scroller.scrollHeight : 220;
            scroller.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY}));
          }
          return hit;
        });
        if (!option) return diagnostic('option');
        option.click();
        if (!await until(current)) return diagnostic('model');
      }
      await wait(700);
      const panel = select()?.closest('aside') || select()?.parentElement?.parentElement?.parentElement;
      const prompt = () => all('textarea').find(n=>n.placeholder?.includes('描述你想要生成的内容'));
      const generate = () => all('button').find(n=>/^生\s*成$/.test(text(n)) || n.title==='生成' || n.getAttribute('aria-label')==='生成');
      const video = input.model.endsWith(':video');
      const params = input.params;
      if (!panel || !params || !prompt() || !generate()) return diagnostic('controls');
      const option = value => Array.from(panel.querySelectorAll('button,div,span'))
        .find(n=>vis(n) && text(n)===value && (!n.children.length || n.tagName==='BUTTON'));
      const values = video ? [params.durationSeconds,params.resolution,params.aspectRatio] : [params.resolution,'1'];
      for (const name of values) {
        const target = option(name);
        if (!target) return diagnostic('setting');
        target.click();
        await wait(180);
      }
      if (video) {
        for (const label of panel.querySelectorAll('label')) {
          const box = label.querySelector('input[type=checkbox]');
          if (box?.checked && /生成音频|增强提示词/.test(text(label))) box.click();
        }
      }
      const field = prompt(), value = params.prompt || '';
      if (field.value.trim() || panel.querySelector('input[type=file]')?.files?.length) return diagnostic('draft');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,value);
      field.dispatchEvent(new Event('input',{bubbles:true}));
      const ready = await until(()=>current() && prompt()?.value===value && generate() && !generate().disabled);
      if (!ready || !value.trim() || !current() || location.search.includes('topic=') || location.origin!==origin) return diagnostic('verify');
      if (op==='web.inspect') return reply({status:200,ready:true});
      // Exactly one submission through the site's form. It supplies its own authentication.
      generate().click();
      const topic = await until(()=>new URL(location.href).searchParams.get('topic'),100);
      if (!topic || !/^gt_[\w-]{1,100}$/.test(topic)) return diagnostic('submitted');
      return reply({status:200,data:topic});
    }
    // Only the isolated intranet page may stream assets. URLs must come from the selected Tower result.
    const privatePage = origin !== 'https://tower-ai.yottastudios.com';
    const session = '__ruyiTower_' + nonce.split('.')[0];
    const cache = privatePage ? (window[session] ||= {assets:new Map()}) : null;
    if (op === 'asset.read' && cache) {
      const asset = cache.assets.get(input.id);
      if (!asset || !['image','video'].includes(asset.type)) return reply({status:404});
      const link = new URL(asset.url, origin);
      if (link.origin !== origin || link.username || link.password) return reply({status:403});
      if (!cache.reader) {
        const response = await fetch(link.href,{method:'GET',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(120000)});
        if (!response.ok || !response.body) return reply({status:response.status || 502});
        cache.reader = response.body.getReader();
        cache.max = (asset.type === 'video' ? 100 : 24)*1024*1024;
        cache.id = input.id;
        cache.offset = 0;
      }
      if (cache.id !== input.id || cache.offset !== input.offset) return reply({status:409});
      const block = new Uint8Array(96*1024);
      let used=0;
      while (used < block.length) {
        if (!cache.tail?.length) {
          const part = await cache.reader.read();
          if (part.done) break;
          cache.tail = part.value;
        }
        const length = Math.min(block.length-used,cache.tail.length);
        block.set(cache.tail.subarray(0,length),used);
        cache.tail = cache.tail.subarray(length);
        used += length;
      }
      cache.offset += used;
      if (cache.offset > cache.max) { await cache.reader.cancel(); return reply({status:413}); }
      let binary = '';
      for (let i=0;i<used;i+=8192) binary+=String.fromCharCode(...block.subarray(i,Math.min(used,i+8192)));
      const done = used < block.length;
      if (done) delete window[session];
      return reply({status:200,data:{done,chunk:btoa(binary)}});
    }
    const post = ['generationTopic.createTopic','image.createImage'].includes(op);
    if (!post && !['generation.getGenerationStatus','generationBatch.getGenerationBatches'].includes(op)) return;
    const body = JSON.stringify({0:{json:input}});
    const path = '/zi/trpc/lambda/' + op + '?batch=1' + (post ? '' : '&input=' + encodeURIComponent(body));
    const result = await fetch(path, { method: post ? 'POST' : 'GET', credentials:'same-origin', redirect:'error',
      signal:AbortSignal.timeout(35000), headers:{'Content-Type':'application/json'}, ...(post ? {body} : {}) });
    if (!result.ok) return reply({status:result.status});
    const payload = await result.json();
    const row = payload?.[0]?.result?.data?.json;
    if (row == null) return reply({status:payload?.[0]?.error?.json?.data?.httpStatus || 502});
    const generation = g => {
      if (cache && g?.id && g.asset?.url) cache.assets.set(g.id,{url:g.asset.url,type:g.asset.type});
      return {id:g?.id,asyncTaskId:g?.asyncTaskId,task:{status:g?.task?.status},
      asset:g?.asset ? {url:g.asset.url,type:g.asset.type} : null};
    };
    let data;
    if (op === 'generationTopic.createTopic') data = row;
    else if (op === 'image.createImage') data = {success:row.success,data:{generations:row.data?.generations?.slice(0,1).map(generation)}};
    else if (op === 'generation.getGenerationStatus') data = {status:row.status,generation:generation(row.generation)};
    else data = (Array.isArray(row) ? row : row?.data || []).filter(x=>x.model===packet.model).slice(0,12)
      .map(x=>({model:x.model, generations:x.generations?.map(generation)}));
    reply({status:200,data});
  } catch {reply({status:502});}
}