'use strict';
require('./lib/self-isolate-home.js');
const fs = require('fs'), path = require('path'), http = require('http');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { video, audio } = require('./lib/reference-media-fixtures');
const t = createRunner('MEDIA GENERATION BROWSER'), { ok } = t;
(async () => {
  let fx, origin, toolIndex = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/v1/chat/completions') return res.end(JSON.stringify({choices:[{message:{content:'[video](' + origin + '/clip.mp4)'}}]}));
    if (req.url === '/responses') return res.end(JSON.stringify({output:[{type:'image_generation_call',result:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]}));
    if (req.url === '/clip.mp4') return res.end(video);
    res.end(JSON.stringify({ output: req.method === 'POST' ? { task_id: 'clip' } : { task_status: 'SUCCEEDED', video_url: origin + '/clip.mp4' } }));
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = 'http://127.0.0.1:' + server.address().port;
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-reference-', serverEnv: { WCW_TEST_ALLOW_LOOPBACK: '1' },
      config: { newLook: false, permissionMode: 'bypass', toolLoadingMode: 'full', stewardEnabledV1: false },
      beforeServe({ home, work }) {
        const name = path.join(home, 'config.json');
        const cfg = JSON.parse(fs.readFileSync(name));
        cfg.providers.push({ id: 'studio', type: 'openai-compat', label: 'Studio', baseUrl: origin, model: 'chat-model', models: ['veo-3.1-fast-generate','gemini-nano-banana-2.1','wan2.6-t2v','doubao-seedance-2-0'].map(id=>({id,label:id})), apiKey: 'fake' });
        for (const suffix of ['', '-private','-http']) cfg.providers.push({
          id: 'tower'+suffix, type:'openai-compat', label:'Tower'+suffix, model:'fake',
          baseUrl:suffix==='-http'?'http://tower-ai-private.yottastudios.com:80/zi/proxy/v1':'https://tower-ai'+suffix+'.yottastudios.com/zi/proxy/v1',
          models:[{id:'veo-3.1-fast-generate',label:'Veo'}]
        });
        fs.writeFileSync(name, JSON.stringify(cfg));
        fs.writeFileSync(path.join(work, 'sound.mp3'), audio);
      },
      provider(c) {
        if (c.body.stream && toolIndex < 2 && c.body.tools?.some(tool => tool.function.name === 'media_generate')) {
          if (++toolIndex === 1) return c.toolCall('media_generate', { kind: 'image', dest: 'demo.png', prompt: 'teal cube' });
          c.toolCall('media_generate', { kind: 'video', dest: 'demo.mp4', preset: 'turntable', prompt: 'teal cube' });
        } else { c.text('Done'); c.stop(); }
      },
    });
    const run = fx.evaluate;
    await run(`document.querySelector('#openSettingsBtn').click(); document.querySelector('[data-stab="models"]').click()`);
    ok(await fx.waitForEval(`document.querySelectorAll('#mediaGenerationRows [data-media-kind]').length === 4`, 80), 'four separate media routes');
    await run(`(() => {
      const sel = document.querySelector('#mediaGenerationRows select');
      for (const id of ['tower','tower-private','tower-http','studio']) {
        sel.value = id; sel.dispatchEvent(new Event('change'));
        const mode = document.querySelectorAll('[data-media-kind="video"] select')[2];
        for (const protocol of ['tower-web','tower']) {
          const opt = Array.from(mode.options).find(o => o.value === protocol);
          if (!opt || opt.disabled !== (id === 'studio') || opt.hidden !== (id === 'studio')) throw Error('Tower provider visibility');
        }
      }
      const manual = document.querySelector('[data-media-kind="video"] input');
      const mode = document.querySelectorAll('[data-media-kind="video"] select')[2];
      mode.value = 'responses'; mode.dispatchEvent(new Event('change'));
      manual.value = 'new-video-id'; manual.dispatchEvent(new Event('input'));
      if (mode.value !== 'responses') throw Error('Lost protocol while typing a manual model');
      sel.value = 'tower'; sel.dispatchEvent(new Event('change'));
      if (manual.value || mode.value) throw Error('Cross-provider draft leak');
      sel.value = 'studio'; sel.dispatchEvent(new Event('change'));
      if (manual.value !== 'new-video-id' || mode.value !== 'responses') throw Error('Manual route lost after comparing providers');
      const video = document.querySelectorAll('[data-media-kind="video"] select');
      const image = document.querySelectorAll('[data-media-kind="image"] select');
      image[0].value='studio'; image[0].dispatchEvent(new Event('change'));
      if (image[1].options[1].value !== 'gemini-nano-banana-2.1' || video[1].options[1].value !== 'veo-3.1-fast-generate') throw Error('catalog');
      image[1].value='gemini-nano-banana-2.1'; image[1].dispatchEvent(new Event('change'));
      image[2].value='responses';
      video[1].value='doubao-seedance-2-0'; video[1].dispatchEvent(new Event('change'));
      video[2].value='ark'; video[2].dispatchEvent(new Event('change'));
      video[1].value='veo-3.1-fast-generate'; video[1].dispatchEvent(new Event('change'));
      if (video[2].value) throw Error('stale protocol');
      video[2].value='chat'; video[2].dispatchEvent(new Event('change'));
      document.querySelector('#saveMediaGeneration').click();
    })()`);
    ok(await fx.waitForEval(`window.state.config.mediaGeneration?.video?.providerId === 'studio' && window.state.config.mediaGeneration.image?.protocol === 'responses' && window.state.config.mediaGeneration.image?.model === 'gemini-nano-banana-2.1'`, 100), 'save route from settings');
    ok(await run(`(() => {
      const v = document.querySelectorAll('[data-media-kind="video"] select');
      v[1].value='doubao-seedance-2-0'; v[1].dispatchEvent(new Event('change'));
      const saved = v[2].value;
      v[1].value='veo-3.1-fast-generate'; v[1].dispatchEvent(new Event('change'));
      return saved === 'ark' && v[2].value === 'chat' && window.state.config.mediaProtocolProfiles.length === 3;
    })()`), 'restore separate protocols per provider and model');
    await run(`document.querySelector('#settingsModal [data-close-modal]').click();
      const promptNode = document.querySelector('#promptInput');
      promptNode.value = 'Generate a reference image and a turntable video'; promptNode.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#sendBtn').click();`);
    const card = await fx.waitForEval(`!window.state.streaming && !!document.querySelector('.tc-image-host ruyi-reference button')`, 260);
    ok(card, 'agent turn renders an inline video action');
    ok(await fx.waitForEval(`!!document.querySelector('.tc-image-host img[alt="demo.png"]')`,80),'generated image has an inline preview');
    if (!card) throw Error(await run(`document.body.innerText.slice(-600) + JSON.stringify([...document.querySelectorAll('.tool-card')].map(n=>n.innerText.slice(0,180)))`));
    await run(`document.querySelector('.tc-image-host ruyi-reference button').click()`);
    const loaded = await fx.waitForEval(`document.querySelector('ruyi-reference video')?.readyState >= 2`, 150);
    ok(loaded, 'browser decodes authenticated H.264 via blob');
    if (!loaded) throw Error(await run(`document.querySelector('ruyi-reference')?.innerText`));
    await run(`(() => {
      const toolbar = document.querySelector('.reference-tools');
      toolbar.querySelector('button').click();
      toolbar.querySelectorAll('button')[2].click();
    })()`);
    ok(await fx.waitForEval(`document.querySelector('ruyi-reference video').loop && document.querySelector('ruyi-reference video').currentTime > 0 && !document.querySelector('ruyi-reference video').seeking && !document.querySelectorAll('.reference-tools')[1].querySelector('button').disabled`, 50), 'loop and animation frame step');
    await run(`document.querySelectorAll('.reference-tools')[1].querySelectorAll('button')[0].click()`);
    ok(await fx.waitForEval(`window.state.attachments.some(a => a.name.startsWith('pose-'))`, 160), 'selected frame attached to the draft');
    await run(`document.querySelectorAll('.reference-tools')[1].querySelectorAll('button')[1].click()`);
    ok(await fx.waitForEval(`window.state.attachments.some(a => a.name.startsWith('poses-30fps'))`, 160), 'nine timed poses attached to the draft');
    await run(`document.querySelectorAll('.reference-tools')[1].querySelectorAll('button')[3].click()`);
    const draft = await run(`document.querySelector('#promptInput').value`);
    ok(draft.includes('demo.mp4') && draft.includes('F2') && draft.includes('30 fps'), 'motion draft includes file, time and frame');
    await run(`document.querySelectorAll('.reference-tools')[1].querySelectorAll('button')[4].click()`);
    const motion = await run(`document.querySelector('#promptInput').value`);
    ok(motion.includes('motion_build') && motion.includes('focusSeconds=0.033'), 'Blender draft preserves selected timestamp');
    await run(`(async () => {
      const { mountReference } = await import('./js/reference-player.js');
      const review = document.createElement('div'); review.id = 'review-test'; document.body.appendChild(review);
      mountReference(review, ${JSON.stringify(path.join(fx.work, 'demo.mp4'))}, window.state.currentSession.id,
        {motion: {frameCount: 12, fps:24, worstFrames:[{frame:3,poseErrorPx:5,worstJoint:'wrist.L'}]}});
      const { createFileBrowserDomain } = await import('./js/file-browser.js');
      const box = document.createElement('div'); box.id = 'audio-test'; document.body.appendChild(box);
      await createFileBrowserDomain().renderFilePreviewInto(box, ${JSON.stringify(path.join(fx.work, 'sound.mp3'))});
    })()`);
    ok(await fx.waitForEval(`document.querySelector('#audio-test audio')?.readyState >= 2`, 100), 'file browser decodes MP3');
    ok(await fx.waitForEval(`document.querySelector('#review-test video')?.readyState >= 2`, 100), 'review loads on its project timeline');
    await run(`document.querySelector('#review-test button[title="wrist.L"]').click()`);
    ok(await fx.waitForEval(`Math.abs(document.querySelector('#review-test video').currentTime - 2/24) < .002 && document.querySelector('#review-test output').textContent.includes('F3')`, 60), 'click worst frame using Blender FPS');
    const denied = await fx.request('GET', '/api/file/preview?playback=1&path=' + encodeURIComponent(path.join(fx.root, 'outside.mp4')));
    ok(denied.status === 403, 'media preview requires a workspace path');
    const askedOutside = await fx.request('GET', '/api/file/preview?playback=1&version=1&path=' + encodeURIComponent(path.join(fx.root, 'outside.mp4')));
    ok(askedOutside.status === 403, 'and so does the question for its version');
    // 3.3: a sound that is written anew while it is open is not swapped, the player says so and loads it when asked to.
    const sound = path.join(fx.work, 'sound.mp3'), ask = `import('./js/reference-player.js').then(player => { player.checkOpenReferences(); return true; })`;
    const quiet = await run(`(async () => { window.__audio = document.querySelector('#audio-test audio'); window.__src = window.__audio.src; await ${ask}; await new Promise(done => setTimeout(done, 400)); return !document.querySelector('.reference-newer'); })()`);
    ok(quiet, 'nothing is said while the file is the same');
    fs.writeFileSync(sound, Buffer.concat([fs.readFileSync(sound), Buffer.alloc(16)]));
    await run(`(async () => ${ask})()`);
    ok(await fx.waitForEval(`document.querySelectorAll('#audio-test .reference-newer').length === 1 && document.querySelector('#audio-test audio') === window.__audio && window.__audio.src === window.__src`, 60), 'written anew: said once, the open one goes on');
    await run(`document.querySelector('#audio-test .reference-newer button').focus()`); await fx.enter();
    ok(await fx.waitForEval(`!document.querySelector('.reference-newer') && document.querySelector('#audio-test audio') !== window.__audio && document.querySelector('#audio-test audio')?.readyState >= 2`, 100), 'the new one is loaded when it is asked for');
    ok(await run(`document.activeElement === document.querySelector('#audio-test audio')`), 'asked for with a key: the focus is on the new one, not at the start of the page');
    // A film that is only partly written can be opened and breaks off while it plays: the one before is still there to go back to.
    const film = path.join(fx.work, 'demo.mp4'), whole = fs.readFileSync(film), broken = `[...document.querySelectorAll('#review-test button')].find(one => one.textContent === '放回之前那一份')`;
    fs.writeFileSync(film, whole.subarray(0, Math.floor(whole.length * 0.9)));
    await run(`(async () => { window.__film = document.querySelector('#review-test video'); return ${ask}; })()`);
    await fx.waitForEval(`!!document.querySelector('#review-test .reference-newer button')`, 60);
    await run(`document.querySelector('#review-test .reference-newer button').click()`);
    await fx.waitForEval(`document.querySelector('#review-test video') !== window.__film`, 60);
    await run(`(() => { const film = document.querySelector('#review-test video'); if (film) { film.muted = true; film.play().catch(() => {}); } return true; })()`);
    ok(await fx.waitForEval(`!!${broken}`, 100), 'a film that breaks off offers the one before');
    await run(`${broken}?.click()`);
    ok(await fx.waitForEval(`document.querySelector('#review-test video')?.readyState >= 2`, 100), 'and that one can be played again');
    fs.writeFileSync(film, whole);
    await run(`document.querySelector('#openSettingsBtn').click(); document.querySelector('[data-stab="models"]').click()`);
    await run(`(() => {
      const c=document.querySelectorAll('[data-media-kind="video"] select');
      const choose=(el,val)=>{el.value=val;el.dispatchEvent(new Event('change'));};
      choose(c[0],'tower-http');choose(c[1],'veo-3.1-fast-generate');choose(c[2],'tower-web');
      if(c[3].hidden || c[3].value!=='0')throw Error('automatic billing must be opt-in');
      choose(c[3],'1');document.querySelector('#saveMediaGeneration').click();
    })()`);
    ok(await fx.waitForEval(`window.state.config.mediaGeneration.video.autoLimit===1 &&
       !window.state.config.mediaProtocolProfiles.some(row=>row.autoLimit)`,100),'Tower automatic limit saved only for the active route');
    ok(await run(`(() => {
      const c=document.querySelectorAll('[data-media-kind="video"] select');
      if(c[3].value!=='1')return false;
      c[0].value='studio';c[0].dispatchEvent(new Event('change'));
      return c[3].hidden && c[3].value==='0';
    })()`),'switching providers clears automatic billing');
    ok(!fx.exceptions.length && !fx.consoleErrors.length, 'no browser errors ' + JSON.stringify([...fx.exceptions, ...fx.consoleErrors]));
  } catch (error) { t.fail(error.stack + JSON.stringify(fx?.exceptions)); }
  finally { if (fx) await fx.close(); server.close(); server.closeAllConnections(); }
  t.done({ exit: true });
})();
