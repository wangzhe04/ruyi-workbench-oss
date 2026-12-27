// 3.5: a picture goes to a model that may not take one (04ib ModelSight). When the service refuses it, the same message goes out once
// more, without the picture and with the words that are in it: what a model gets that is known not to see. Nobody has to press
// anything again, and one line in the answer says it. Fills ModelSightHooks (04ib); nobody calls this file by name.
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
// media:     what tools have prepared (10 ToolPreparedMedia). url(): the address that was asked last
// Gives back send(request): asks, and asks again without pictures if that was it.
function createPictureSending({ service, model, session, history, media, url, touch = () => {}, signal, locale }) {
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
  function line(files) {
    const en = getPromptPack(locale) === PROMPT_EN, read = files.filter(file => file.ocrText), by = name => read.some(file => file.ocrBy === name);
    const who = [by('scan-text') && (en ? 'the component Scan text' : '组件「扫描件识字」'), by('windows') && 'Windows'].filter(Boolean).join(en ? ' and ' : '和'), none = files.length - read.length;
    if (read.length) return en ? `[This model cannot look at pictures. ${who} read the words in the picture for it; please check figures and names.${none ? ` In ${none} of the pictures no words were read.` : ''}]`
      : `[这个模型看不了图。图里的文字由${who}读出来交给了它,数字和人名请核对。${none ? `有 ${none} 张没有读到文字。` : ''}]`;
    if (files.length) return en ? '[This model cannot look at pictures, and no words were read in the picture. It does not know what the picture shows.]' : '[这个模型看不了图,图里也没有读到文字,所以它不知道图上是什么。]';
    return en ? '[This model cannot look at pictures. It did not get them.]' : '[这个模型看不了图,图没有给它。]';
  }
  const tell = (call, files) => { for (const file of files) pictureWordsUntold.delete(file); call.dropped = [...(call.dropped || []), { field: 'pictures', value: line(files) }]; };
  const tooLong = call => call.contextOverflow || isContextOverflowError(call.httpError);
  let open = null;   // the pictures were taken out, and no answer has come yet: { why, mine, were, files }
  function settle(call) {
    const failed = Boolean(call.httpError || call.transportError), { why, mine, were, files } = open;
    if (failed && (providerCallIsTransient(call) || tooLong(call) || call.toolsRejected)) return call;   // the turn asks once more, as things stand now
    open = null;
    // Only an answer without the picture proves that the picture was it.
    if (!failed) { ModelSight.noteRefused(url(), model, why === 'maybe'); tell(call, files); }
    else if (why === 'maybe') { mine.forEach((row, i) => { row.content = were[i]; }); service.vision = true; }
    return call;
  }
  return async request => {
    const call = await request();
    if (open) return settle(call);
    const prepared = Boolean(media?.endpoint()), rows = service.vision ? history().filter(VisualPipeline.hasVisual) : [];
    if (!service.vision) {
      const untold = call.httpError || call.transportError ? [] : ofThisTurn().flatMap(m => m.attachments).filter(file => pictureWordsUntold.has(file));
      if (untold.length) tell(call, untold);
      return call;
    }
    if (!prepared && !rows.length && !call.pictures) return call;   // call.pictures: the refused request had some, also when they stand in no row (stills of a video, 10)
    const why = tooLong(call) ? '' : ModelSight.refusal(call, service);
    if (!why) { if (!call.httpError && !call.transportError) ModelSight.noteTaken(service, url(), model); return call; }
    // Rows of earlier turns stay as they are: they go out as text while `vision` is no (12c textOnlyHistory), and a model that sees gets them again.
    const from = VisualPipeline.turnStart(history()), mine = rows.filter(row => history().indexOf(row) >= from), were = mine.map(row => row.content);
    for (const row of mine) row.content = row.content.map(part => (part?.type === 'text' ? { ...part } : part));
    service.vision = false;
    logEvent({ kind: 'pictures_refused', sessionId: session?.id, provider: service.id, model, sure: why === 'said', error: String(call.httpError).slice(0, 200) });
    const files = await readWords(mine);
    for (const row of mine) row.content = row.content.map(part => part?.text).filter(Boolean).join('\n') + (/^\[(?:以下是)?工具 /.test(row.content[0]?.text || '') ? '\n[image omitted: the model has no vision]' : '');
    if (prepared) { await media.clear(); history().push({ role: 'user', content: '[The pictures of the last tool results were not sent: the model has no vision.]' }); }
    open = { why, mine, were, files };
    return settle(await request());
  };
}
ModelSightHooks.sending = createPictureSending;
