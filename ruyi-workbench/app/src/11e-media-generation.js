// Generation transports. The caller owns policy, credential resolution, guarded downloads and file I/O.
const MediaGeneration = (() => {
  const { setTimeout: delay } = require('node:timers/promises');
  const MiB = 1024 * 1024;
  const taskPattern = /^[a-z0-9_-]{1,128}$/i;
  const presets = {
    turntable: '建模参考。主体居中完整入画，匀速转台旋转一周，固定机位与焦距，柔和均匀光照，纯色背景，保持比例和材质一致，无剪切。',
    motion: '动作参考。固定侧视全景，全身与接触面始终入画，动作包含预备、发力、跟随与停稳，轮廓清晰，无运镜、剪切或慢放。',
    custom: '',
  };
  function failure(code, extra = {}) {
    return { ok: false, code, error: code, ...extra };
  }
  async function bytes(response, limit, allowError = false) {
    if ((!response.ok && !allowError) || Number(response.headers.get('content-length')) > limit || !response.body) {
      await response.body?.cancel();
      throw new Error('response');
    }
    const parts = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > limit) throw new Error('limit');
      parts.push(chunk);
    }
    return Buffer.concat(parts, length);
  }
  function valid(bytes, video) {
    if (!Buffer.isBuffer(bytes) || bytes.length < 16) return false;
    if (video) return bytes.toString('latin1', 4, 8) === 'ftyp' && bytes.includes('mdat') && bytes.includes('moov');
    return bytes.toString('latin1', 0, 3) === 'ID3' || (bytes[0] === 255 && (bytes[1] & 0xe6) === 0xe2);
  }

  const jpegEnd = Buffer.from([0xff, 0xd9]);
  // Offset of the primary image's first scan (SOS), or -1. Walking the header segments by their lengths skips an
  // EXIF thumbnail inside APP1, whose own SOS and EOI must not stand in for the main image's.
  function jpegFirstScan(data) {
    for (let at = 2; at + 4 <= data.length;) {
      if (data[at] !== 0xff) return -1;
      const marker = data[at + 1];
      if (marker === 0xda) return at;
      if (marker === 0xff) { at += 1; continue; }
      if (marker === 0xd8 || marker === 0xd9) return -1;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
      const length = data.readUInt16BE(at + 2);
      if (length < 2) return -1;
      at += 2 + length;
    }
    return -1;
  }
  function imageExtension(data) {
    if (!Buffer.isBuffer(data) || data.length < 24) return '';
    if (data.toString('hex', 0, 8) === '89504e470d0a1a0a' && data.includes('IHDR') && data.includes('IEND')) return '.png';
    // Encoders and gateways may append padding, metadata or a second picture after EOI, so EOI need not be the
    // last two bytes. It must follow the first scan: a truncated image is still rejected.
    const scan = data.readUInt16BE(0) === 0xffd8 ? jpegFirstScan(data) : -1;
    if (scan > 0 && data.lastIndexOf(jpegEnd) > scan) return '.jpg';
    if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return '.webp';
    return '';
  }

  function mediaProtocolFor(kind, provider, model, protocol) {
    if (kind === 'speech' || kind === 'sound') return kind;
    if (kind === 'video' && /(?:^|-)(?:i2v|r2v|v2v|edit|motion-control|humanactor|omni|o1|vision-video)(?:-|$)|^minimax-video-v2\.3-fast$/i.test(model)) return 'needsInput';
    if (protocol) return protocol;
    const url = provider?.baseUrl || '';
    if (/^https:\/\/generativelanguage\.googleapis\.com(?:\/|$)/i.test(url)) return 'gemini';
    if (kind === 'video') {
      if (/^https:\/\/tokenhub\.tencentmaas\.com(?:\/|$)/i.test(url)) return 'tokenhub';
      if (/^https:\/\/ark\.[a-z0-9-]+\.volces\.com(?:\/|$)/i.test(url)) return 'ark';
      if (/^wan\d/i.test(model) || (/^https:\/\/[\w.-]+\.(?:aliyuncs|aliyun)\.com(?:\/|$)/i.test(url) && /^(wan|happyhorse)/i.test(model))) return 'wan';
    }
    if (kind === 'image' && /^(gpt-image|dall-e)/i.test(model)) return 'images';
    // A catalog entry alone is insufficient evidence that a gateway can return media over chat.
    if (/veo[-.]|nano[-_ ]?banana|gemini.*image|seedance|happyhorse|kling|wan-v|vidu-video|pixverse-video|minimax-video|hy-video/i.test(model)) return 'choose';
    return provider?.apiStyle && ['chat','responses'].includes(provider.apiStyle) ? provider.apiStyle : 'chat';
  }

  // TokenHub uses different payloads and job envelopes for each model family.
  function tokenHubPlan(model, prompt, duration, ratio) {
    const common = { model, prompt, duration, aspect_ratio: ratio };
    const text = (family, body) => ({ family, action: 'text-to-video', body });
    const generation = (family, body) => ({ family, action: 'generation', body });
    if (/^kling-video-v[34]/i.test(model) || /^kling-video-v2\.[56]$/i.test(model)) {
      if (/^kling-video-v2/i.test(model) ? ![5,10].includes(duration) : duration < 3) return { error: 'media.invalid_duration' };
      return text('kling', { model, prompt, settings: { duration, aspect_ratio: ratio, resolution: '720p' } });
    }
    if (/^vidu-video-(?:q2|q3-(?:turbo|pro))$/i.test(model)) return text('vidu', common);
    if (/^pixverse-video-/i.test(model)) {
      if (/v5\.6$/i.test(model) && ![5,8,10].includes(duration)) return { error: 'media.invalid_duration' };
      return text('pixverse', { ...common, quality: '720p' });
    }
    if (/^hy-video-1\.5$/i.test(model)) {
      if (duration !== 5) return { error: 'media.invalid_duration' };
      return generation('hunyuan-video', common);
    }
    if (/^minimax-video-h3(?:-|$)/i.test(model)) {
      if (duration < (/-max$/i.test(model) ? 5 : 4)) return { error: 'media.invalid_duration' };
      return generation('minimax-video-v2', { model, content: [{ type: 'text', text: prompt }], resolution: '768P', duration, ratio });
    }
    if (/^minimax-video-v2\.3$/i.test(model)) {
      if (![6,10].includes(duration)) return { error: 'media.invalid_duration' };
      if (ratio !== '16:9') return { error: 'media.invalid_options' };
      return generation('minimax-video', { model, prompt, duration, resolution: '768P' });
    }
    return { error: 'media.unsupported_model' };
  }

  function videoTask(reply, mode, family) {
    if (mode === 'wan') return reply.output;
    if (mode === 'gemini') return reply;
    if (mode === 'tokenhub' && (reply.ErrCode || reply.code || reply.base_resp?.status_code)) return { status: 'failed' };
    if (family === 'pixverse') {
      const r = reply.Resp;
      return { id: r?.id, status: ({ 1:'succeeded', 5:'processing' })[r?.status] || 'failed', video_url: r?.url };
    }
    const row = family === 'kling' ? reply.data?.[0] : family === 'minimax-video-v2' ? reply.task : reply;
    return { ...row, status: row?.status || row?.state, video_url: row?.video_url || row?.content?.video_url || row?.content?.url ||
      row?.videos?.[0]?.url || row?.creations?.[0]?.url || row?.outputs?.[0]?.url };
  }


  // Accept only explicit media fields, a bare URL, or embedded media markup.
  // Text and signed asset URLs are never passed back to the tool caller.
  function mediaSource(json, video) {
    const msg = json?.choices?.[0]?.message;
    const parts = [json?.data?.[0], json, ...(msg?.images || []), ...(msg?.videos || []), msg,
      ...[msg?.content].flat(), ...(json?.candidates?.[0]?.content?.parts || []),
      ...(Array.isArray(json?.output) ? json.output.flatMap(x => [x, ...[x?.content].flat()]) : [])];
    for (const part of parts) {
      if (!part) continue;
      const inline = part.inlineData || part.inline_data;
      const b64 = part.b64_json || inline?.data || (!video && part.type === 'image_generation_call' && part.result);
      if (typeof b64 === 'string' && b64) return { b64 };
      const entry = video ? part.video_url ?? part.video : part.image_url ?? part.image;
      const url = entry?.url || entry || part.url || part.output_url;
      if (typeof url === 'string' && url) return { url };
      const text = (typeof part === 'string' ? part : part.text)?.trim();
      if (!text) continue;
      const link = text.match(/!?\[[^\]\n]*\]\(([^)\s]+)\)/)?.[1] ||
        text.match(/<(?:video|source|img)\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1] ||
        (/^(?:https?:\/\/|data:)\S+$/i.test(text) ? text : '');
      if (link) return { url: link };
    }
    return null;
  }

  const privateTower = 'https://tower-ai-private.yottastudios.com';
  const privateTowerHttp = 'http://tower-ai-private.yottastudios.com';
  const publicTower = 'https://tower-ai.yottastudios.com';
  const towerModels = { image: /^gemini-(?:nano-banana-2\.1|2\.5-flash-image|3-pro-image|3\.1-flash-image)$/, video: /^veo-3\.1-(?:fast-)?generate$/ };
  const towerTicket = /^(gt_[\w-]{1,100})(?:~([\w-]{1,128}))?$/;
  // The helper that currently owns the single Tower window. Each child releases only its own claim.
  let webOwner = null;
  const automaticTurns = new WeakMap();
  const jobKey = prompt => require('node:crypto').createHash('sha256').update(prompt).digest('hex');
  function reserveJob(turn, kind, model, providerId, limit, initial, prompt) {
    if (!turn || !turn.id || !Number.isInteger(turn.turnSeq) || ![1,2,3,5].includes(limit) ||
        initial?.protocol !== 'tower-web' || initial.autoLimit !== limit || initial.model !== model ||
        initial.providerId !== providerId) return 'media.auto_unavailable';
    let state = automaticTurns.get(turn);
    if (state?.seq !== turn.turnSeq) {
      state = { seq: turn.turnSeq, image:new Set(), video:new Set() };
      automaticTurns.set(turn,state);
    }
    const jobs = state[kind];
    const key = jobKey(prompt);
    if (jobs.has(key)) return 'media.auto_duplicate';
    if (jobs.size >= limit) return 'media.auto_limit';
    // Count the attempt before any asynchronous work. An ambiguous timeout must not refund a slot;
    // only releaseJob may return it, and only when the submission never reached the helper.
    jobs.add(key);
  }
  function releaseJob(turn, kind, prompt) {
    const state = automaticTurns.get(turn);
    if (state?.seq === turn.turnSeq) state[kind].delete(jobKey(prompt));
  }
  // Every throw from here happens before the helper receives a packet, so no job has been sent.
  function towerBrowser(readOnly, signal, siteFlag, automatic) {
    if (process.platform !== 'win32') throw new Error('web_unavailable');
    if (webOwner) throw new Error('web_busy');
    const directory = externalRoot();
    const exe = require('node:path').join(directory, 'RuyiTower.exe');
    const env = {};
    for (const k of ['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)','ProgramData','SystemDrive']) {
      if (process.env[k]) env[k] = process.env[k];
    }
    const child = require('node:child_process').spawn(exe, [readOnly ? '--read' : automatic ? '--auto' : '--job', ...(siteFlag ? [siteFlag] : [])], {
      cwd: directory, stdio: ['pipe','pipe','ignore'], env, windowsHide: readOnly || automatic, shell: false,
    });
    if (child.pid === undefined) {
      // Missing or blocked RuyiTower.exe. Node reports the failure later as an 'error' event; nothing started.
      child.once('error', () => {});
      throw new Error('web_unavailable');
    }
    webOwner = child;
    // A WebView2 grandchild can inherit stdout and postpone 'close' indefinitely. Process exit frees the window slot.
    let release;
    const exited = new Promise(resolve => { release = () => { if (webOwner === child) webOwner = null; resolve(); }; });
    child.once('exit', release);
    child.once('close', release);
    let current, done = false, buffer = '';
    function close() {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort',close);
      if (current) { clearTimeout(current.timer); current.reject(new Error('web_closed')); current = null; }
      child.stdin.end();
      const grace = setTimeout(() => { if (child.exitCode == null) child.kill(); }, 1500);
      grace.unref();
    }
    signal?.addEventListener('abort', close, {once:true});
    child.once('error',close);
    child.once('close',close);
    child.stdin.on('error',close);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', part => {
      buffer += part;
      if (buffer.length > 262144 || !current) return close();
      if (!buffer.includes('\n')) return;
      try {
        const result = JSON.parse(buffer.trim());
        buffer = '';
        clearTimeout(current.timer);
        current.resolve(result);
        current = null;
      } catch { close(); }
    });
    return {close, exited, send(packet) {
      return new Promise((resolve,reject)=>{
        if (current || done) return reject(new Error('web_closed'));
        current = { resolve,reject,timer:setTimeout(close, packet.op==='web.submit'?215000:48000) };
        child.stdin.write(JSON.stringify(packet)+'\n');
      });
    }};
  }

  function towerPayload(kind, model, text, ratio, duration) {
    const video = kind === 'video';
    const params = video ? {
      aspectRatio: ratio, cameraControl: 'fixed', durationSeconds: String(duration), firstFrameUrl: '', lastFrameUrl: '',
      negativePrompt: '', prompt: text, referenceImageUrls: [], referenceType: 'ASSET',
      resolution: '720p', seed: -1, generateAudio: false, enhancePrompt: false,
    } : {
      aspectRatio: 'auto', ...(model.includes('banana') ? {thinkLevel:'minimal'} : {}),
      imageUrls: [], negativePrompt:'', prompt:text, resolution:'1K',
    };
    return { provider:'zetta_ai', model:model+':'+kind, imageNum:1, params };
  }

  // 做好了、也付过钱了:下载断了就再取,一共三次。
  const paidFor = (load, signal, left = 2) => load().then(got => (got.ok || !left ? got : Promise.reject(new Error('download'))))
    .catch(async error => { if (!left || signal?.aborted) throw error; await new Promise(done => setTimeout(done, 1000)); return paidFor(load, signal, left - 1); });
  async function generate(args, { provider, model, protocol, base, signal, assertAllowed, getAsset, save, autoLimit, turn, initialRoute }) {
    const { kind, preset = 'custom', voice = 'alloy' } = args;
    const video = kind === 'video', sound = kind === 'sound', image = kind === 'image';
    const mode = mediaProtocolFor(kind, provider, model, protocol);
    if (mode === 'choose') return failure('media.protocol_required', { model, hint: 'Select a generation protocol for this provider and model in Settings before submitting.' });
    if (mode === 'needsInput') return failure('media.reference_required', { model, hint: 'Choose a text-to-video model. This model requires media input or a different task.' });
    const tower = mode === 'tower' || mode === 'tower-web';
    let towerOrigin;
    if (tower && /^(?:https:\/\/tower-ai(?:-private)?\.yottastudios\.com(?::443)?|http:\/\/tower-ai-private\.yottastudios\.com(?::80)?)(?:\/|$)/i.test(provider.baseUrl)) {
      towerOrigin = new URL(provider.baseUrl).origin;
    }
    const siteFlag = towerOrigin === privateTowerHttp ? '--private' : towerOrigin === privateTower ? '--private-https' : '';
    const intranet = !!siteFlag;
    if (tower && (!towerModels[kind]?.test(model) || (!intranet && towerOrigin !== publicTower))) {
      return failure('media.tower_provider', {hint:'Choose the Tower AI provider and a supported model ID without a media suffix.'});
    }
    const veo = video && (/veo/i.test(model) || mode === 'gemini');
    // The /videos protocol is the OpenAI Videos (Sora) shape: seconds "4", "8" or "12" and a WxH size.
    const duration = args.duration ?? (veo || mode === 'videos' ? 4 : mode === 'tokenhub' && /^minimax-video-v2/i.test(model) ? 6 : 5);
    const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
    let taskId = args.taskId;
    if (taskId !== undefined && (typeof taskId !== 'string' || prompt || (tower ? !towerTicket.test(taskId) :
        (!video || !['videos','wan','gemini','ark','tokenhub'].includes(mode) || !taskPattern.test(taskId))))) {
      return failure('media.invalid_task', { hint: 'Resume with taskId and no prompt on its original provider.' });
    }
    if (!taskId && (!prompt || prompt.length > (video ? 1300 : sound ? 450 : 4096))) return failure('media.invalid_prompt');
    if (!Object.hasOwn(presets, preset) || !Number.isInteger(duration) || duration < 2 || duration > 15 ||
        typeof voice !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(voice)) return failure('media.invalid_options');
    if (veo && ![4,6,8].includes(duration)) return failure('media.invalid_duration', { hint: 'Use 4, 6 or 8 seconds for Veo.' });
    if (mode === 'gemini' && !/^[a-z0-9][a-z0-9_.-]{0,159}$/i.test(model)) return failure('media.invalid_model');

    const exact = provider.connection?.exact === true, endpoint = String(!exact && provider.baseUrl || base).trim().replace(/\/+$/, '');   // as it is: only for the conversation
    const native = base.replace(/\/(?:compatible-mode\/|api\/)?v\d+$/i, '') + '/api/v1';
    const google = endpoint.replace(/\/(?:openai|v\d+)$/i, '').replace(/\/v1beta$/i, '') + '/v1beta';
    const isGoogle = mode === 'gemini' && new URL(google).origin === 'https://generativelanguage.googleapis.com';
    const ratio = args.portrait ? '9:16' : '16:9';
    const text = video ? presets[preset] + prompt : prompt;
    const plan = mode === 'tokenhub' ? tokenHubPlan(model, text, duration, ratio) : null;
    if (plan?.error) return failure(plan.error, { model, protocol: mode });
    const ark = mode === 'ark';
    if (ark && duration < 4) return failure('media.invalid_duration');
    const modernWan = /^(?:wan-?v?2\.7|happyhorse)/i.test(model);
    if (mode === 'wan' && modernWan && duration < 3) return failure('media.invalid_duration');
    let status, stage = 'submit', dispatched = false;
    const chatStyle = ['chat','responses'].includes(mode);
    // redirect: only for a download hop whose redirect target is fetched separately, without these headers.
    async function request(target, body, binary = false, redirect = false) {
      stage = body ? 'submit' : binary ? 'download' : 'poll';
      status = undefined;
      // Chat-style generation authenticates exactly like the provider's own wire protocol (an Anthropic gateway
      // may need x-api-key, bearer or both). The dedicated media APIs keep their own documented header.
      const headers = new Headers(chatStyle ? providerWireProtocol(provider).requestHeaders(provider)
        : ProviderConnection.headersKeyLast(provider, key => [sound ? ['xi-api-key', key] : isGoogle ? ['x-goog-api-key', key] : ['authorization', 'Bearer ' + key]]));
      if (body) headers.set('content-type', 'application/json');
      if (mode === 'wan' && body) headers.set('X-DashScope-Async', 'enable');
      const timeout = AbortSignal.timeout(video && !binary && !chatStyle ? 30000 : video ? 300000 : 120000);
      assertAllowed();
      const response = await fetch(ProviderConnection.joinQuery(provider, target), {
        method: body ? 'POST' : 'GET', headers, redirect: redirect ? 'manual' : 'error',
        body: body && JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      status = response.status;
      if (redirect && status >= 300 && status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw new Error('response');
        return { location: new URL(location, target).href };
      }
      if (status === 400 || status === 404) {
        const detail = await bytes(response, 8192, true);
        if (/unsupported proxy path/i.test(detail.toString('utf8'))) throw new Error('endpoint');
        throw new Error('response');
      }
      const limit = video ? (binary ? 100 : chatStyle ? 136 : 2) : (binary ? 24 : 34);
      const data = await bytes(response, limit * MiB);
      if (binary) return data;
      stage = 'parse';
      return JSON.parse(data.toString('utf8'));
    }

    async function readAsset(source) {
      stage = 'extract';
      if (!source || (!source.b64 && !source.url)) throw new Error('no_media');
      const maxBytes = (video ? 100 : 24) * MiB;
      const b64 = source?.b64 || source?.url?.match(/^data:(?:video\/mp4|image\/(?:png|jpeg|webp));base64,([\s\S]+)$/i)?.[1];
      if (b64) {
        if (b64.length > Math.ceil(maxBytes / 3) * 4) throw new Error('limit');
        const decoded = Buffer.from(b64, 'base64');
        if (decoded.length > maxBytes) throw new Error('limit');
        return decoded;
      }
      let url = new URL(source?.url);
      if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) throw new Error('url');
      // Only the official API's generated file endpoint may require the Google key. It answers with a redirect
      // to storage; that hop goes through the guarded downloader below and never receives the key.
      if (isGoogle && url.origin === new URL(google).origin && /^\/v1beta\/files\/[a-z0-9_-]+:download$/i.test(url.pathname)) {
        const reply = await request(google + url.pathname.slice('/v1beta'.length) + '?alt=media', undefined, true, true);
        if (Buffer.isBuffer(reply)) return reply;
        url = new URL(reply.location);
        status = undefined; // The redirect itself succeeded; a storage failure must not be reported as 302.
        if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) throw new Error('url');
      }
      assertAllowed();
      stage = 'download';
      const got = await paidFor(() => getAsset(url.href, { maxBytes, rejectOverMaxBytes: true, timeoutMs: 30000, totalTimeoutMs: 120000, signal }), signal);
      if (!got.ok || got.truncated || !got.body) throw new Error('download');
      return got.body;
    }

    async function towerJob() {
      const payload = towerPayload(kind, model, text, ratio, duration);
      let web;
      const resume = !!taskId;
      const automatic = !resume && mode === 'tower-web' && !!autoLimit;
      if (automatic) {
        const refusal = reserveJob(turn,kind,model,provider.id,autoLimit,initialRoute,text);
        if (refusal) return failure(refusal,{hint:'No new job was sent. Check existing tasks. Do not resubmit.'});
      }
      async function rpc(op, input) {
        assertAllowed();
        stage = op === 'image.createImage' || op === 'web.submit' ? 'submit' : op === 'generationTopic.createTopic' ? 'topic' : 'poll';
        if (mode === 'tower-web') {
          web ||= towerBrowser(resume,signal,siteFlag,automatic);
          const packet = {op,input,model:payload.model,label:model+'  '+(resume ? '' : text)};
          // From here the helper may press Generate. Any later failure is ambiguous and keeps the automatic slot.
          if (op === 'web.submit') dispatched = true;
          const result = await web.send(packet);
          status = result.status;
          if (status !== 200 || result.data == null) {
            if (result.step && /^(form|option|model|controls|setting|draft|verify|submitted)$/.test(result.step)) stage = result.step;
            throw new Error('web_response');
          }
          return result.data;
        }
        const body = {0:{json:input}};
        const post = ['generationTopic.createTopic','image.createImage'].includes(op);
        const url = towerOrigin + '/zi/trpc/lambda/' + op + '?batch=1';
        const list = post ? await request(url,body) : await request(url+'&input='+encodeURIComponent(JSON.stringify(body)));
        if (list?.[0]?.error) { status = list[0].error?.json?.data?.httpStatus || 502; throw new Error('rpc'); }
        return list?.[0]?.result?.data?.json;
      }
      try {
        const parts = taskId && taskId.match(towerTicket);
        const fromForm = !resume && mode === 'tower-web';
        const topic = parts ? parts[1] : fromForm ? await rpc('web.submit',payload) : await rpc('generationTopic.createTopic',{type:'image'});
        if (typeof topic !== 'string' || !/^gt_[\w-]{1,100}$/.test(topic)) throw new Error('topic');
        if (!resume) taskId = topic;
        let generation;
        if (resume || fromForm) {
          // The web app assigns a topic before the generation row is visible. Never click a second time.
          for (let attempt=0;attempt<(fromForm ? 12 : 1);attempt++) {
            if (fromForm) await delay(2000,undefined,{signal:signal || undefined});
            const list = await rpc('generationBatch.getGenerationBatches',{topicId:topic});
            const batches = Array.isArray(list) ? list : list?.data;
            const options = (batches || []).filter(b=>b.model===payload.model).flatMap(b=>b.generations || [])
              .filter(g=>!parts?.[2] || g.id===parts[2]);
            if (!options.length && fromForm) continue;
            if (options.length !== 1) return failure('media.tower_not_unique',{taskId, hint:'No unique matching result. Use the original model and taskId.'});
            generation = options[0];
            break;
          }
          if (!generation) return failure('media.tower_missing',{taskId,hint:'Check this topic in Tower before retrying. Do not resubmit.'});
        } else {
          const created = await rpc('image.createImage',{generationTopicId:topic,...payload});
          if (!created?.success) throw new Error('submit');
          generation = created.data?.generations?.[0];
        }
        if (!taskPattern.test(generation?.id || '')) throw new Error('task');
        const id = generation.id;
        taskId = topic+'~'+id;
        let state = generation.task?.status;
        const deadline = Date.now()+(mode === 'tower-web' ? 145000 : 60000);
        for (;;) {
          if (generation?.id && generation.id !== id) throw new Error('mismatch');
          if (state === 'success') {
            if (generation?.asset?.type !== kind || !generation.asset.url) throw new Error('no_media');
            const link = new URL(generation.asset.url,towerOrigin);
            if (link.username || link.password || (intranet ? link.origin !== towerOrigin :
                link.protocol !== 'https:' || link.origin === privateTower)) {
              return failure('media.tower_asset_origin',{taskId, hint:'Use a same-origin asset matching the configured scheme and Tower host. No external download attempted. Do not resubmit.'});
            }
            if (intranet) {
              // A signed media path may resolve to a private IP. Keep the general URL guard unchanged.
              assertAllowed();
              stage = 'download';
              if (web) {
                const chunks = [];
                let offset = 0;
                for (;;) {
                  assertAllowed();
                  const result = await web.send({op:'asset.read',input:{id,offset}});
                  status = result.status;
                  if (status !== 200 || typeof result.data?.chunk !== 'string') {
                    return failure('media.tower_asset_unavailable',{status,taskId,hint:'Check the intranet asset and login. Do not resubmit.'});
                  }
                  const part = Buffer.from(result.data.chunk,'base64');
                  offset += part.length;
                  if (offset > (video ? 100 : 24)*MiB || (!part.length && !result.data.done)) throw new Error('limit');
                  chunks.push(part);
                  if (result.data.done) return Buffer.concat(chunks,offset);
                }
              }
              const timeout = AbortSignal.timeout(120000);
              const response = await fetch(link.href, {method:'GET',redirect:'error',credentials:'omit',
                signal:signal ? AbortSignal.any([signal,timeout]) : timeout});
              status = response.status;
              if (!response.ok) {
                await response.body?.cancel();
                return failure('media.tower_asset_unavailable',{status,taskId, hint:'Use a signed same-origin media URL on the intranet. Do not resubmit.'});
              }
              return await bytes(response,(video ? 100 : 24)*MiB);
            }
            web?.close();
            return await readAsset({url:link.href});
          }
          if (state && !['pending','processing','queued','running','created','waiting'].includes(String(state).toLowerCase())) {
            return failure('media.task_failed',{taskId, hint:'Check the drawing topic. Do not automatically resubmit.'});
          }
          if (Date.now()+4000>deadline) return {ok:true,pending:true,kind,taskId,dest:args.dest,model,protocol:mode,
            hint:'Resume using kind, dest and taskId only. Never resubmit the prompt.'};
          await delay(4000,undefined,{signal:signal || undefined});
          if (mode === 'tower-web' || !generation.asyncTaskId) {
            const rows = await rpc('generationBatch.getGenerationBatches',{topicId:topic});
            const fresh = (Array.isArray(rows) ? rows : rows?.data || []).filter(b=>b.model===payload.model)
              .flatMap(b=>b.generations || []).find(g=>g.id===id);
            if (fresh) { generation = fresh; state = fresh.task?.status; }
            if (mode === 'tower-web' || !generation.asyncTaskId || state === 'success') continue;
          }
          const reply = await rpc('generation.getGenerationStatus',{asyncTaskId:generation?.asyncTaskId || '',generationId:id});
          if (!reply) throw new Error('poll');
          if (reply.generation?.id) generation = reply.generation;
          state = reply.status || generation.task?.status;
        }
      } finally {
        // Not Windows, another Tower window, a missing helper or a stop before submission: nothing was sent.
        if (automatic && !dispatched) releaseJob(turn, kind, text);
        if (web) {
          web.close();
          await Promise.race([web.exited, delay(2000, undefined, {ref:false})]);
        }
      }
    }

    async function videoJob() {
      const wan = mode === 'wan', gemini = mode === 'gemini';
      const tasks = ark ? endpoint.replace(/\/(?:api\/)?v\d+$/i, '') + '/api/v3/contents/generations/tasks'
        : plan ? base + '/wand/' + plan.family : base + '/videos';
      const prefix = 'models/' + model + '/operations/';
      if (!taskId) {
        if (wan) {
          const created = await request(native + '/services/aigc/video-generation/video-synthesis', {
            model, input: { prompt: text },
            parameters: modernWan ? { resolution: '720P', ratio, duration } : { size: args.portrait ? '720*1280' : '1280*720', duration, prompt_extend: false },
          });
          taskId = created.output?.task_id;
        } else if (plan) {
          const created = await request(tasks + '/' + plan.action, plan.body);
          if (!created.ErrCode && !created.code && !created.base_resp?.status_code) {
            taskId = created.task_id || created.data?.id || created.Resp?.video_id;
          }
        } else if (ark) {
          const created = await request(tasks, { model, content: [{ type: 'text', text }], duration, ratio, resolution: '720p' });
          taskId = created.id;
        } else if (gemini) {
          const created = await request(google + '/models/' + model + ':predictLongRunning', {
            instances: [{ prompt: text }], parameters: { aspectRatio: ratio, durationSeconds: duration, sampleCount: 1 },
          });
          if (created.name?.startsWith(prefix)) taskId = created.name.slice(prefix.length);
        } else {
          const created = await request(base + '/videos', {
            model, prompt: text, seconds: String(duration), size: args.portrait ? '720x1280' : '1280x720',
          });
          taskId = created.id || created.task_id;
        }
        if (typeof taskId !== 'string' || !taskPattern.test(taskId)) { taskId = undefined; throw new Error('task'); }
      }
      const poll = wan ? native + '/tasks/' + taskId : gemini ? google + '/' + prefix + taskId : tasks + (plan ? '/tasks/' : '/') + taskId;
      const deadline = Date.now() + 60000;
      for (;;) {
        const reply = await request(poll);
        const result = videoTask(reply, mode, plan?.family);
        if ((result?.task_id && result.task_id !== taskId) || (gemini && result.name && result.name !== prefix + taskId) ||
            (!wan && !gemini && result?.id && result.id !== taskId)) throw new Error('mismatch');
        const state = gemini ? result.error ? 'FAILED' : result.done ? 'SUCCEEDED' : 'RUNNING'
          : String(result?.task_status || result?.status).toUpperCase();
        if (['SUCCEEDED', 'COMPLETED', 'SUCCESS'].includes(state)) {
          if (gemini) {
            const clip = result.response?.generateVideoResponse?.generatedSamples?.[0]?.video;
            return readAsset({ url: clip?.uri, b64: clip?.bytesBase64Encoded });
          }
          const source = mediaSource(result, true);
          if (!source && mode === 'videos') return request(poll + '/content', undefined, true);
          return readAsset(source);
        }
        if (!['CREATED', 'SUBMITTED', 'QUEUEING', 'QUEUED', 'IN_PROGRESS', 'PENDING', 'RUNNING', 'SUSPENDED', 'PROCESSING'].includes(state)) {
          return failure('media.task_failed', { taskId, hint: 'Do not resubmit automatically.' });
        }
        if (Date.now() + 5000 > deadline) return { ok: true, pending: true, taskId, kind, dest: args.dest,
          hint: 'Still processing. Call media_generate again with kind, dest and taskId only. Do not create a new job.' };
        await delay(5000, undefined, { signal: signal || undefined });
      }
    }

    try {
      let data;
      if (tower) {
        data = await towerJob();
        if (!Buffer.isBuffer(data)) return data;
      } else if (['chat','responses'].includes(mode)) {
        const input = video ? text + '\nVideo: ' + duration + 's, ' + ratio + '.' : text;
        const json = mode === 'chat'
          ? await request(exact ? providerWireProtocol(mode).completionUrl(provider) : base + '/chat/completions', { model, messages: [{ role: 'user', content: input }], stream: false })
          : await request(exact ? providerWireProtocol(mode).completionUrl(provider) : endpoint + '/responses', { model, input, stream: false });
        data = await readAsset(mediaSource(json, video));
      } else if (video) {
        data = await videoJob();
        if (!Buffer.isBuffer(data)) return data;
      } else if (image) {
        const json = mode === 'gemini'
          ? await request(google + '/models/' + model + ':generateContent', {
            contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
          })
          : await request(base + '/images/generations', { model, prompt, n: 1 });
        data = await readAsset(mediaSource(json, false));
      } else if (sound) {
        data = await request(base + '/sound-generation', { model_id: model, text: prompt, duration_seconds: duration }, true);
      } else {
        data = await request(base + '/audio/speech', { model, input: prompt, voice, response_format: 'mp3' }, true);
      }
      stage = 'validate';
      const ext = image ? imageExtension(data) : '';
      if (image ? !ext : !valid(data, video)) throw new Error('format');
      assertAllowed();
      stage = 'save';
      const result = await save(data, ext);
      return { ...result, kind, model, protocol: mode, ...(taskId ? { taskId } : {}),
        ...(result.ok && image ? { inspect: { path: result.output_path, as: 'image' } } : {}),
        ...(result.ok && video ? { inspect: { path: result.output_path, as: 'image', videoMode: 'overview', frameCount: 12 },
          hint: 'Use file_read with inspect before modeling or keyframing. Verify silhouette and contact times. Generated proportions are estimates.' } : {}) };
    } catch (error) {
      if (String(error?.code || '').startsWith('privacy.')) throw error;
      if (error?.message === 'endpoint') return failure('media.unsupported_endpoint', {
        model, protocol: mode, status, stage, ...(taskId ? {taskId} : {}),
        hint: 'This gateway rejects the configured generation path. Check gateway documentation. Do not retry automatically.',
      });
      if (error?.message === 'no_media') return failure('media.empty_output', {
        model, protocol: mode, status, stage, ...(taskId ? {taskId} : {}),
        hint: 'The provider returned no usable media. Check generation protocol and billing. Do not resubmit automatically.',
      });
      if (tower && (status === 401 || status === 403 || /^web_/.test(error?.message || ''))) {
        // A new web job that never reached the helper can say so; the model must not hunt for a phantom task.
        const unsent = mode === 'tower-web' && !args.taskId && !dispatched;
        return failure(status === 401 || status === 403 ? 'media.auth_failed' : 'media.web_unavailable', {
          model, protocol: mode, stage, ...(status ? {status} : {}), ...(taskId ? {taskId} : {}),
          hint: mode === 'tower' ? 'Tower drawing API access denied. Select Tower AI Web and sign in. Never retry a paid prompt automatically.'
            : error?.message === 'web_busy' ? 'Another Tower window is running. Wait for it to finish.' + (unsent ? ' No job was sent.' : '')
            : unsent && error?.message === 'web_unavailable' ? 'RuyiTower.exe did not start. It needs the Windows desktop helper. No job was sent.'
            : intranet ? 'Sign in using RuyiTower.exe '+siteFlag+'. Check the intranet topic before any retry.'
            : 'Check RuyiTower.exe and sign in through its window. Check the drawing topic before any retry.',
        });
      }
      const auth = status === 401 || status === 403;
      return failure(signal?.aborted ? 'media.cancelled' : auth ? 'media.auth_failed' : 'media.generation_failed', {
        model, protocol: mode, stage, ...(status ? { status } : {}), ...(taskId ? { taskId } : {}),
        hint: auth ? 'Check provider credentials and model access in Settings. Do not retry automatically.'
          : (status === 400 || status === 404) ? 'Check the configured generation API and model. Do not retry automatically.'
          : taskId ? 'Resume with the same taskId and dest, without prompt.' : 'Check provider protocol and billing before retrying.',
      });
    }
  }
  return { generate };
})();
