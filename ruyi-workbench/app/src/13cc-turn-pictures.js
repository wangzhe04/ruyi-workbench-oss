// Retry a rejected image request with the text from its attachments. 04ib owns the capability decision.
// A turn can outlive the settings it started with. Check the last published choice just before dispatch.
ProviderMediaHooks.assertPictures = (body, headers) => {
  if (!ModelSight.pictures(body).length) return false;
  const id = ProviderConnection.serviceOf(headers)?.id;
  if (id && lastGoodConfig?.providers?.some(p => p.id === id && p.vision === false))
    throw Object.assign(Error('privacy.policy_changed'), { code: 'privacy.policy_changed' });
  return true;
};
const modelSightStore = DurableJsonStore.create({
  id: 'model-sight', file: () => path.join(paths.data, 'model-sight.json'), schemaVersion: 1, quarantine: false,   // damaged: found out anew
  defaultValue: () => ({ schema: 1, models: {} }),
  sanitize: value => ({ schema: 1, models: Object.fromEntries(Object.entries(value?.models && typeof value.models === 'object' ? value.models : {}).filter(([id, row]) => /^[a-f0-9]{32}$/.test(id) && row && typeof row === 'object')
    .map(([id, row]) => [id, { ...(typeof row.list === 'boolean' ? { list: row.list } : {}), ...(Number(row.refused) > 0 ? { refused: Number(row.refused) } : {}), ...(row.taken === true ? { taken: true } : {}) }])) }),
  capacity: [{ path: 'models', max: 2000 }],
});
let modelSightSaving = null;   // a list of models can bring hundreds of answers at once: they are written together
Object.assign(ModelSightHooks, {
  rows: () => modelSightStore.readSync().models,   // held by another program: as if nothing were known
  save: models => { modelSightSaving ||= setImmediate(() => {
    modelSightSaving = null;
    const state = modelSightStore.readSync();
    if (state.models === models) modelSightStore.write(state).catch(() => {});   // never write a temporary default from a failed read
  }); },
});

// OCR can finish after Stop. Only copy the result into the attachment while the turn is active.
const pictureWordsUntold = new WeakSet();   // read here, so the page has not shown who read them: the answer says it
async function readPictureWords(files, session, signal, touch = () => {}) {
  const pictures = (Array.isArray(files) ? files : []).filter(file => VisualPipeline.hasImageAttachment([file]));
  for (const file of pictures) {
    if (file.ocrBy || file.ocrError) continue;
    signal?.throwIfAborted();
    const copy = { ...file }, words = maybeOcrImageAttachment(copy, session.id, true);
    let stop;
    try { await (signal ? Promise.race([words, new Promise(resolve => signal.addEventListener('abort', stop = resolve, { once: true }))]) : words); }
    finally { signal?.removeEventListener('abort', stop); }
    signal?.throwIfAborted();
    Object.assign(file, pictureWords(copy, session.kind === 'steward' ? 4000 : IMAGE_OCR_MAX_CHARS));
    pictureWordsUntold.add(file); touch();
  }
  return pictures;
}
VisualMediaHooks.words = readPictureWords;

const pictureNotices = {};
// service is the turn's private copy. A retry changes its image gate.
function createPictureSending({ service, model, session, history, pending = new WeakSet(), media, url, tools, touch = () => {}, signal, locale }) {
  const en = getPromptPack(locale) === PROMPT_EN;
  const ofThisTurn = () => (session?.messages || []).filter(m => m.role === 'user' && m.turnSeq === session.turnSeq && Array.isArray(m.attachments));
  async function readWords(rows) {
    const files = [];
    for (const message of ofThisTurn()) {
      if (!VisualPipeline.hasImageAttachment(message.attachments)) continue;
      const before = buildAttachmentPrompt(message.attachments), row = rows.find(one => typeof one.content === 'string' && one.content.includes(before));
      if (!row) continue;
      files.push(...await readPictureWords(message.attachments, session, signal, touch));
      row.content = row.content.replace(before, () => buildAttachmentPrompt(message.attachments));
    }
    return files;
  }
  // In its own words, short and in one line. The text is cut already (07), so the end of the JSON can be missing.
  function reason(call) {
    const said = String(call.httpError || call.transportError), own = /"(?:message|msg|detail|status_msg)"\s*:\s*"((?:[^"\\]|\\.)+)/.exec(said)?.[1];
    const clean = providerScrubSecrets(own ? safeJsonParse(`"${own}"`, own) : said, service);
    return redact(stripUrlUserinfo(clean)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  }
  function tell(call, files, why, refused) {
    const read = files.filter(file => file.ocrText), by = name => read.some(file => file.ocrBy === name), none = files.length - read.length;
    const lang = en ? 'en-US' : 'zh-CN', catalog = pictureNotices[lang] ||= Object.fromEntries(Object.entries(doctorLocaleCatalog(lang)).filter(([key]) => key.startsWith('provider.vision.notice.')));
    const line = (key, params) => doctorFill(catalog['provider.vision.notice.' + key], params);
    const reader = by('scan-text') ? line(by('windows') ? 'both' : 'scan') : 'Windows';
    const value = [line(why), read.length ? line('reader', { reader }) : files.length && line('none'),
      read.length && none && line('partial', { count: none }), refused && line('reason', { reason: reason(refused) })].filter(Boolean).join(en ? ' ' : '');
    for (const file of files) pictureWordsUntold.delete(file);
    call.dropped = [...(call.dropped || []), { field: 'pictures', value: `[${value}]` }];
  }
  const failed = call => Boolean(call.httpError || call.transportError), tooLong = call => call.contextOverflow || isContextOverflowError(call.httpError);
  const answered = call => call.text?.trim() || call.toolCalls?.length;
  const putBack = rows => { for (const [row, content] of rows) row.content = content; };
  let broken = 0, overflow, retry, open = null, sent, held = false, desk = '';
  // Keep the destination in local metadata only. Pending rows may go to the selected endpoint until answered.
  const recipient = endpoint => service.id && endpoint && fitHash(JSON.stringify([service.id, endpoint]), 32);
  function appendToolImages(images, budget, onEvent) {
    const rows = history(), start = rows.length;
    for (const { parts, toolCallId, note } of images) {
      const row = { role: 'user', content: parts };
      rows.push(row); pending.add(row);
      onEvent?.({ type: 'tool_image', toolCallId, note });
    }
    return VisualPipeline.pruneOldImages(rows, start, budget);
  }
  // The rules for the desktop were those of a model that sees. They go beside the last message of a request only, never into the conversation.
  function deskRule(rows) {
    const at = desk ? rows.findLastIndex(row => row?.role === 'user') : -1;
    if (at < 0) return rows;
    const row = rows[at], content = typeof row.content === 'string' ? row.content + '\n' + desk : Array.isArray(row.content) ? [...row.content, { type: 'text', text: desk }] : undefined;
    if (!content) return rows;
    const out = rows.slice(); out[at] = { ...row, content }; return out;
  }
  function view(projected, endpoint, summary) {
    const choice = open || held ? service : ModelSight.see(service, model, endpoint);
    if (!summary) { service.vision = choice.vision; service.visionBy = choice.visionBy; sent = []; }
    if (!choice.vision) { const rows = VisualPipeline.textOnlyHistory(projected); return desk && !summary ? deskRule(rows) : rows; }
    const target = recipient(endpoint), raw = history();
    return projected.map((row, i) => {
      if (!VisualPipeline.hasVisual(row)) return row;
      const original = raw[i], previous = original?.meta?.pictureRecipient;
      if (previous ? previous !== target : !pending.has(original) && choice.visionBy !== 'person')
        return VisualPipeline.textOnlyHistory([row])[0];
      if (!summary) sent.push(original);
      return row;
    });
  }
  function restore() {
    if (!open) return;
    putBack(open.were); service.vision = true; open = null;
  }
  function taken(call) {
    broken = 0;
    if (answered(call)) {
      for (const row of sent || []) if (pending.delete(row)) row.meta = { ...row.meta, pictureRecipient: recipient(url()) };
      ModelSight.noteTaken(service, url(), model);
    }
    return call;
  }
  function settle(call) {
    const { why, said, at, were, files, refused, first } = open, lost = failed(call);
    // Something else is wrong now, and the turn deals with it: it asks once more, as things stand.
    if (lost && why !== 'long' && (call.toolsRejected || tooLong(call) || why !== 'broken' && providerCallIsTransient(call))) return call;
    // The answer of another address than the one that was entered is worth more than the refusal it came with.
    if (lost || !answered(call)) { restore(); return answered(call) || call.reasoning || /provider\.redirected/.test(call.httpError || '') ? call : first; }
    open = null;
    const sure = ModelSight.noteRefused(at, model, said, why === 'long' ? [] : refused.pictures || ModelSight.pictures({ messages: were.map(([, content]) => ({ content })) }));
    // A picture that came before stays in the conversation, unless the refused request had nothing else in it: then it is what
    // was refused. A known refusal (sure) holds every picture back by itself, so those rows can stay as well.
    const before = were.filter(([, , old]) => old);
    if (sure || before.length < were.length) putBack(before);
    held = true; service.visionBy = sure ? 'refused' : 'held';
    tell(call, files, sure ? 'unsupported' : 'now', sure ? null : refused);
    return call;
  }
  const send = async request => {
    const first = retry || await request(); retry = null;
    let call = first, at = url();
    if (open) return settle(call);
    if (!service.vision) {
      const untold = failed(call) ? [] : ofThisTurn().flatMap(m => m.attachments).filter(file => pictureWordsUntold.has(file));
      if (untold.length) tell(call, untold, { person: 'off', held: 'held' }[service.visionBy] || 'unsupported');
      return call;
    }
    const prepared = Boolean(media?.endpoint()), rows = sent || history().filter(VisualPipeline.hasVisual);
    if (!prepared && !rows.length && !call.pictures) return call;   // call.pictures: the failed request had some, also when they stand in no row (stills of a video, 10)
    if (!failed(call)) return taken(call);
    // Too long: the turn makes the conversation shorter first, if there is one. Out of order: it is asked again first (not with
    // prepared pictures: they go out once).
    const why = !tooLong(call) ? ModelSight.refusal(call, service)
      : call.text || call.reasoning || call.toolCalls?.length || service.visionBy === 'person' && !/^HTTP 413\b/.test(call.httpError) ? '' : 'long';
    if (why === 'long' && history().length > 1 && !overflow && !prepared) { overflow = call; return call; }
    if (!why || why === 'broken' && ++broken !== (prepared ? 1 : 2)) return call;
    logEvent({ kind: 'pictures_refused', sessionId: session?.id, provider: service.id, model, why });
    const were = rows.map(row => [row, row.content, !!row.meta?.pictureRecipient && !pending.has(row)]);
    const old = rows.filter((row, i) => were[i][2]), mine = rows.filter((row, i) => !were[i][2]);
    try {
      if (old.length && rows.length > 1 && !prepared && why !== 'long') {
        VisualPipeline.compactMedia(old, mine.length ? old.length : old.length - 1);
        call = await request(); at = url();
        if (!failed(call) && answered(call)) return taken(call);
        putBack(were);
        if (!ModelSight.refusal(call, service) || tooLong(call)) return call;
      }
      const said = ModelSight.refusal(call, service) === 'said';
      VisualPipeline.compactMedia(old, old.length);
      service.vision = false;
      for (const row of mine) row.content = row.content.map(part => part?.text).filter(Boolean).join('\n') + (/^\[(?:以下是)?工具 /.test(row.content[0]?.text || '') ? `\n[image omitted: ${said ? 'the model has no vision' : 'the service did not take it'}]` : '');
      const files = await readWords(mine);
      if (prepared) { await media.clear(); history().push({ role: 'user', content: `[The pictures of the last tool results were not sent: ${said ? 'the model has no vision' : 'the service did not take them'}.]` }); }
      // The rules for the desktop were those of a model that sees: said in the view of the requests that follow (view).
      if (tools?.().some(one => /(?:ocr_find_text|ui_find)$/.test(one?.function?.name))) desk = getPromptPack(locale).desktop.text;
      open = { why, said, at, were, files, refused: call, first };
      call = await request();
    } catch (error) { putBack(were); service.vision = true; open = null; throw error; }
    return settle(call);
  };
  // Reuse the rejected call when compaction left the request unchanged. Never resend its pixels first.
  function retryOverflow(call) {
    if (!overflow || call !== overflow || signal?.aborted) return false;
    retry = call; return true;
  }
  return Object.assign(send, { restore, view, pending, appendToolImages, retryOverflow });
}
ModelSightHooks.sending = createPictureSending;
