// 3.5: a picture goes to a model that may not take one (04ib ModelSight). When the service refuses it, in whatever words, the same message
// goes out once more, without the picture and with the words that are in it: what a model gets that is known not to see. Nobody has to
// press anything again, and one line in the answer says it. Fills ModelSightHooks (04ib); nobody calls this file by name.
const modelSightStore = DurableJsonStore.create({
  id: 'model-sight', file: () => path.join(paths.data, 'model-sight.json'), schemaVersion: 1, quarantine: false,   // damaged: found out anew
  defaultValue: () => ({ schema: 1, models: {} }),
  sanitize: value => ({ schema: 1, models: Object.fromEntries(Object.entries(value?.models && typeof value.models === 'object' ? value.models : {}).filter(([id, row]) => /^[a-f0-9]{32}$/.test(id) && row && typeof row === 'object')
    .map(([id, row]) => [id, { ...(typeof row.list === 'boolean' ? { list: row.list } : {}), ...(Number(row.refused) > 0 ? { refused: Number(row.refused) } : {}), ...(row.taken === true ? { taken: true } : {}) }])) }),
  capacity: [{ path: 'models', max: 2000 }],
});
let modelSightSaving = false;   // a list of models can bring hundreds of answers at once: they are written together
Object.assign(ModelSightHooks, {
  rows: () => modelSightStore.readSync().models,   // held by another program: as if nothing were known
  save: () => {
    if (modelSightSaving) return;
    modelSightSaving = true;
    setImmediate(() => { modelSightSaving = false; modelSightStore.write(modelSightStore.readSync()).catch(() => { /* found out again after the next start */ }); });
  },
});

// The words in pictures that a model cannot see, read now where the upload has not done it: it did not know then which model would get
// them, or that this one takes none. Whoever stops the turn does not wait for the end of it.
const pictureWordsUntold = new WeakSet();   // read here, so the page has not shown who read them: the answer says it
async function readPictureWords(files, session, signal, touch = () => {}) {
  const pictures = (Array.isArray(files) ? files : []).filter(file => VisualPipeline.hasImageAttachment([file]));
  for (const file of pictures) {
    if (file.ocrBy || file.ocrError) continue;
    let stop;
    const over = new Promise((_, reject) => {
      stop = () => reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' }));
      if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
    });
    try { await Promise.race([maybeOcrImageAttachment(file, session.id, true), over]); } finally { signal?.removeEventListener('abort', stop); }
    if (session.kind === 'steward') Object.assign(file, pictureWords(file, 4000));   // as many as 13h lets through for him
    pictureWordsUntold.add(file); touch();
  }
  return pictures;
}
VisualMediaHooks.words = readPictureWords;

// service:   the turn's own copy; the whole turn goes by its `vision`
// history(): the rows that are sent. session: its messages of this turn get the words that were read (a helper has none)
// media:     what tools have prepared (10 ToolPreparedMedia). url(): the address that was asked last. tools(): what the model may call
// Gives back send(request): asks, and asks again without pictures if they may be why it failed.
function createPictureSending({ service, model, session, history, media, url, tools, touch = () => {}, signal, locale }) {
  const en = getPromptPack(locale) === PROMPT_EN;
  // The pictures of the person in this turn: the words in them are read now, and stand in the row where they would have stood.
  const ofThisTurn = () => (session?.messages || []).filter(m => m.role === 'user' && m.turnSeq === session.turnSeq && Array.isArray(m.attachments));
  async function readWords(rows) {
    const files = [];
    for (const message of ofThisTurn()) {
      const before = buildAttachmentPrompt(message.attachments), mine = await readPictureWords(message.attachments, session, signal, touch);
      files.push(...mine);
      const part = mine.length && rows.flatMap(row => row.content).find(one => String(one?.text || '').includes(before));
      if (part) part.text = part.text.replace(before, () => buildAttachmentPrompt(message.attachments));
    }
    return files;
  }
  // Why the model did not get them. Only `blind` says something about the model.
  const WHY = en ? { blind: 'This model cannot look at pictures.', off: 'Pictures are switched off for this service in the settings.', held: 'The service refused pictures a short while ago, so none are sent for now.', now: 'The service did not accept the message with the picture, so it was answered without it.' }
    : { blind: '这个模型看不了图。', off: '设置里关掉了给这家服务发图。', held: '这家服务刚才没有接受图片,所以暂时不发图。', now: '服务没有接受带图的消息,这次是去掉图以后回答的。' };
  // In its own words, short and in one line. The text is cut already (07), so the end of the JSON can be missing.
  function reason(call) {
    const said = String(call.httpError || call.transportError), own = /"(?:message|msg|detail|status_msg)"\s*:\s*"((?:[^"\\]|\\.)+)/.exec(said)?.[1];
    return redact(stripUrlUserinfo(own ? safeJsonParse(`"${own}"`, own) : said)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  }
  function tell(call, files, why, refused) {
    const read = files.filter(file => file.ocrText), by = name => read.some(file => file.ocrBy === name), none = files.length - read.length;
    const who = [by('scan-text') && (en ? 'the component Scan text' : '组件「扫描件识字」'), by('windows') && 'Windows'].filter(Boolean).join(en ? ' and ' : '和');
    const words = read.length ? (en ? ` ${who} read the words in the picture for the model; please check figures and names.${none ? ` In ${none} of the pictures no words were read.` : ''}` : `图里的文字由${who}读出来交给了模型,数字和人名请核对。${none ? `有 ${none} 张没有读到文字。` : ''}`)
      : files.length ? (en ? ' No words were read in the picture, so the model does not know what it shows.' : '图里也没有读到文字,所以模型不知道图上是什么。') : why === 'now' ? '' : en ? ' It did not get them.' : '图没有给它。';
    for (const file of files) pictureWordsUntold.delete(file);
    say(call, WHY[why] + words + (refused ? (en ? ' The service said: ' : '服务的说法:') + reason(refused) : ''));
  }
  const say = (call, value) => { call.dropped = [...(call.dropped || []), { field: 'pictures', value: `[${value}]` }]; };
  // Until 3.4 a service without the tick got only the words in a picture (01, step 15). Nobody can tell whether that was meant, so the
  // first answer after a picture went there says it.
  async function sayNew(call) {
    if (!service.visionWasOff) return call;
    service.visionWasOff = false;
    const name = service.label || service.id;
    say(call, en ? `The picture itself was sent to ${name}. Until 3.4 only the words in it were. If you do not want that, set Vision support of this service to Disabled: Settings → Models & Services → Model providers.` : `图片本身已经发给「${name}」。3.4 及以前只发图里的文字。不想这样,就在 设置 → 模型与服务 → 模型服务商 里把这家服务的「支持视觉」改成「关闭」。`);
    if (session) await mutateConfig(config => { const own = config.providers.find(one => one.id === service.id); if (!own?.visionWasOff) return { abort: true }; delete own.visionWasOff; }).catch(() => { /* it is said once more */ });
    return call;
  }
  const failed = call => Boolean(call.httpError || call.transportError), tooLong = call => call.contextOverflow || isContextOverflowError(call.httpError);
  const putBack = rows => { for (const [row, content] of rows) row.content = content; };
  let broken = 0, long = 0, open = null;   // open: the pictures were taken out, and no answer has come yet
  function taken(call) {
    broken = 0;
    if (!call.text && !call.toolCalls?.length) return call;   // an empty answer says nothing about the picture
    ModelSight.noteTaken(service, url(), model);
    return sayNew(call);
  }
  function settle(call) {
    const { why, said, at, were, files, refused, first } = open;
    if (failed(call)) {
      // Something else is wrong now, and the turn deals with it: it asks once more, as things stand.
      if (call.toolsRejected || why !== 'long' && tooLong(call) || why !== 'broken' && providerCallIsTransient(call)) return call;
      open = null;
      if (why === 'said') return call;
      putBack(were); service.vision = true;   // it was not the pictures
      return first;
    }
    open = null;
    const sure = ModelSight.noteRefused(at, model, said, why === 'long' ? [] : refused.pictures || ModelSight.pictures({ messages: were.map(([, content]) => ({ content })) }));
    // Pictures of earlier turns: for a model that takes none they go out as text (12c textOnlyHistory), and one that sees gets them
    // again. Where that is not sure they stay out, or every message in this conversation would be refused first.
    if (sure) putBack(were.filter(([, , old]) => old));
    service.visionBy = sure ? 'refused' : 'held';
    tell(call, files, sure ? 'blind' : 'now', sure ? null : refused);
    return sayNew(call);
  }
  return async request => {
    const first = await request(); let call = first, at = url();
    if (open) return settle(call);
    if (!service.vision) {
      const untold = failed(call) ? [] : ofThisTurn().flatMap(m => m.attachments).filter(file => pictureWordsUntold.has(file));
      if (untold.length) tell(call, untold, { person: 'off', held: 'held' }[service.visionBy] || 'blind');
      return call;
    }
    const prepared = Boolean(media?.endpoint()), rows = history().filter(VisualPipeline.hasVisual);
    if (!prepared && !rows.length && !call.pictures) return call;   // call.pictures: the failed request had some, also when they stand in no row (stills of a video, 10)
    if (!failed(call)) return taken(call);
    // Too long: the turn makes the conversation shorter first, if there is one. Out of order: it is asked again first (not with
    // prepared pictures: they go out once).
    const why = !tooLong(call) ? ModelSight.refusal(call, service) : service.visionBy === 'person' || call.text || call.reasoning || call.toolCalls?.length || history().length > 1 && !long++ ? '' : 'long';
    if (!why || why === 'broken' && ++broken !== (prepared ? 1 : 2)) return call;
    logEvent({ kind: 'pictures_refused', sessionId: session?.id, provider: service.id, model, why, error: String(call.httpError || call.transportError).slice(0, 200) });
    const from = VisualPipeline.turnStart(history()), were = rows.map(row => [row, row.content, history().indexOf(row) < from]);
    try {
      if (rows.length > 1 && !prepared) {   // a model that sees may take only so many: the last ones alone
        VisualPipeline.compactMedia(rows, rows.length - 1);
        call = await request(); at = url();
        if (!failed(call)) return taken(call);
        putBack(were);
      }
      const mine = rows.filter((row, i) => !were[i][2]), said = ModelSight.refusal(call, service) === 'said';
      VisualPipeline.compactMedia(rows.slice(0, rows.length - mine.length), rows.length - mine.length);
      for (const row of mine) row.content = row.content.map(part => (part?.type === 'text' ? { ...part } : part));
      service.vision = false;
      const files = await readWords(mine);
      for (const row of mine) row.content = row.content.map(part => part?.text).filter(Boolean).join('\n') + (/^\[(?:以下是)?工具 /.test(row.content[0]?.text || '') ? `\n[image omitted: ${said ? 'the model has no vision' : 'the service did not take it'}]` : '');
      if (prepared) { await media.clear(); history().push({ role: 'user', content: `[The pictures of the last tool results were not sent: ${said ? 'the model has no vision' : 'the service did not take them'}.]` }); }
      // The rules for the desktop were those of a model that sees.
      const end = prepared ? history().at(-1) : mine.at(-1);
      if (end && tools?.().some(one => /(?:ocr_find_text|ui_find)$/.test(one?.function?.name))) end.content += '\n' + getPromptPack(locale).desktop.text;
      open = { why, said, at, were, files, refused: call, first };
      call = await request();
    } catch (error) { putBack(were); throw error; }   // stopped: nothing is proven, and the next message tries it again
    return settle(call);
  };
}
ModelSightHooks.sending = createPictureSending;
