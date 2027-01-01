// Live talk (4.0; docs/architecture/live-talk.md): how a service that listens and speaks at once is spoken to over a WebSocket. One row per service, and
// everything that differs between them is in its row; who needs to know asks TalkWire.of(kind). Written from the public documents of the services and held
// by a stand-in (unit/talk-wire.test.js): no real one has been called yet.
//
//   label, voice, model    shown, and used when nothing else was chosen; model(host): not every address of a service has every model
//   mine(host)             is this an address of the service? So the key that is there already is found
//   packetMs, paced        how much sound goes into one message; paced: no faster than it was spoken
//   keyHeader(key)         where the key goes when the person has not said otherwise (01w)
//   address(base)          the address of the socket, from the address of the service
//   open(words)            the first messages: who it is, its voice, its tools. readyOn: the message that says it has understood
//   begin, sound, finish   a sentence: it begins, its sound, it has ended and an answer is wanted. drop: it was no sentence
//   cancel                 be silent
//   results([{ id, output }], on)  what the tools brought, all of them at once. on: it is to speak on. speaksOn: it does so whether it is told to or not
//   close                  the last word
// What comes back is the same for all: TalkWire.read(row, message) -> [{ type, ... }]
//   ready · heard { text } · answer · sound { audio } · words { text } · call { id, name, args } · over { cancelled, usage } · wrong { code, message }
const TalkWire = (() => {
  const JSON_TOOL = tool => ({ name: tool.name, description: tool.description, parameters: { type: 'object', properties: tool.properties || {}, required: Object.keys(tool.properties || {}) } });
  // http is for a stand-in on this computer; everything else is encrypted.
  function socketOf(base, path) {
    let from; try { from = new URL(String(base || '').trim()); } catch { return ''; }
    const here = ['127.0.0.1', 'localhost', '[::1]'].includes(from.hostname);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(from.protocol)) return '';
    return (here && ['http:', 'ws:'].includes(from.protocol) ? 'ws://' : 'wss://') + from.host + path;
  }
  const append = audio => ({ type: 'input_audio_buffer.append', audio });

  const qwen = Object.freeze({
    label: { zh: '千问', en: 'Qwen' }, voice: 'Cherry', mine: host => /(?:^|\.)aliyuncs\.com$/i.test(host), model: host => (/^dashscope/i.test(host) ? 'qwen3.5-omni-flash-realtime' : 'qwen3.8-omni-flash-realtime'),   // 3.8 answers at the address of a workspace only
    packetMs: 100, paced: false, speaksOn: false, readyOn: 'session.updated',
    keyHeader: key => [['authorization', 'Bearer ' + key]],
    address: (base, model) => socketOf(base, '/api-ws/v1/realtime?model=' + encodeURIComponent(model)),
    // The end of a sentence is known here (public/js/talk-gate.js), so the service is told not to look for it.
    open: ({ instructions, tools, voice }) => [{ type: 'session.update', session: { modalities: ['text', 'audio'], instructions, turn_detection: null, input_audio_transcription: { model: 'qwen3-asr-flash-realtime' },
      audio: { input: { format: { type: 'pcm', sample_rate: 16000 } }, output: { format: { type: 'pcm', sample_rate: 24000 }, voice } }, tools: tools.map(tool => ({ type: 'function', function: JSON_TOOL(tool) })) } }],
    begin: () => [], sound: append, finish: () => [{ type: 'input_audio_buffer.commit' }, { type: 'response.create' }], drop: () => [{ type: 'input_audio_buffer.clear' }], cancel: () => [{ type: 'response.cancel' }],
    results: (list, on) => [...list.map(({ id, output }) => ({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: id, output } })), ...(on ? [{ type: 'response.create' }] : [])], close: () => [],
  });
  const doubao = Object.freeze({
    label: { zh: '豆包', en: 'Doubao' }, voice: 'zh_female_vv_jupiter_bigtts', mine: host => host === 'openspeech.bytedance.com', model: () => '1.3.0.0',
    packetMs: 20, paced: true, speaksOn: true, readyOn: 'session.created',
    keyHeader: key => [['x-api-key', key]],
    address: base => socketOf(base, '/api/v3/realtime'),
    open: ({ instructions, tools, voice, model }) => [{ type: 'session.create', session: { model, instructions, audio: { input: { format: { type: 'pcm', rate: 16000 } }, output: { format: { type: 'pcm_s16le', rate: 24000 }, voice } }, tools: tools.map(tool => ({ type: 'function', ...JSON_TOOL(tool) })) } }, { type: 'input_audio_mute.commit' }],
    // It counts on sound all the time: a closed microphone has to be told.
    begin: () => [{ type: 'input_audio_unmute.commit' }], sound: append, finish: () => [{ type: 'input_audio_buffer.commit' }, { type: 'input_audio_mute.commit' }], drop: () => [{ type: 'input_audio_mute.commit' }], cancel: () => [{ type: 'response.cancel' }],
    results: list => [{ type: 'conversation.item.create', items: list.map(({ id, output }) => ({ call_id: id, role: 'tool', content: [{ type: 'input_text', text: output }] })) }], close: () => [{ type: 'session.close' }],
  });
  const SERVICES = Object.freeze({ qwen, doubao });
  const of = kind => (typeof kind === 'string' && Object.hasOwn(SERVICES, kind) ? SERVICES[kind] : null);

  const text = value => (typeof value === 'string' ? value : '');
  const said = message => text(message.delta) || text(message.transcript) || text(message.text);   // Doubao's document does not name the field
  function read(row, message) {
    const type = text(message?.type);
    if (type === row.readyOn) return [{ type: 'ready' }];
    switch (type) {
      case 'conversation.item.input_audio_transcription.completed': return [{ type: 'heard', text: said(message).trim() }];
      case 'response.created': return [{ type: 'answer' }];
      case 'response.audio.delta': case 'response.output_audio.delta': return [{ type: 'sound', audio: text(message.delta) }];
      case 'response.audio_transcript.delta': case 'response.output_audio_transcript.delta': case 'response.output_text.delta': return [{ type: 'words', text: said(message) }];
      case 'response.function_call_arguments.done': return (Array.isArray(message.items) ? message.items : [message]).slice(0, 8).map(call => ({ type: 'call', id: text(call?.call_id), name: text(call?.name), args: text(call?.arguments) }));
      case 'response.canceled': case 'response.cancelled': return [{ type: 'over', cancelled: true, usage: null }];
      case 'response.done': {
        const usage = message.response?.usage, count = value => Math.max(0, Math.round(Number(value) || 0));
        return [{ type: 'over', cancelled: /^cancell?ed$/.test(text(message.response?.status)), usage: usage && typeof usage === 'object' && count(usage.input_tokens) + count(usage.output_tokens) ? { input_tokens: count(usage.input_tokens), output_tokens: count(usage.output_tokens) } : null }];
      }
      case 'error': return [{ type: 'wrong', code: text(message.error?.code) || text(message.error?.type), message: text(message.error?.message) }];
      default: return [];
    }
  }
  return Object.freeze({ of, kinds: Object.keys(SERVICES), read });
})();
