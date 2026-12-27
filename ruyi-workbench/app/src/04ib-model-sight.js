// ===== 04ib: can this model look at pictures? =====
// A saved boolean controls the whole service. In automatic mode each turn gets a copy for its model.
// 13cc stores the observations and handles picture retries.
const ModelSightHooks = {};   // rows(): { [key]: { list, refused, taken } }, save(), sending()
const ModelSight = (() => {
  const DAY = 24 * 60 * 60 * 1000;
  // First match on the lowercase name without a vendor prefix. Only mark known text-only families false.
  const E = '(?=$|[-:@_.])';
  const FAMILIES = [
    [`(?:^|.*[-_.])(?:embed(?:ding)?s?|rerank(?:er)?|asr|whisper|transcribe|tts|speech|realtime|audio|moderation)\\d*${E}`, false, 'made for search or for speech', '2026-12-27'],
    ['(?:.*(?<!no|non)[-_.:\\d])?(?:vl|vlm|vision|omni|multimodal|llava)\\d*' + E, true, 'the name says that it looks at pictures', '2026-12-27'],
    ['(?:bakllava|moondream|minicpm-[vo]|internvl|cogvlm|molmo|smolvlm|pixtral|qvq|deepseek-ocr)', true, 'made to look at pictures', '2026-12-27'],
    ['gpt-(?:3\\.?5|oss)' + E + '|gpt-4(?:-32k)?(?:-\\d{4}(?:-preview)?)?$|gpt-4-turbo-preview$|o1-(?:mini|preview)' + E + '|o3-mini' + E, false, 'OpenAI: text only', '2026-12-27'],
    ['(?:(?:chat)?gpt-4o(?!-(?:mini-)?search)|gpt-4\\.[15]|gpt-4-turbo|gpt-[5-9](?!.*(?:spark|search))|o1|o3|o4-mini)' + E, true, 'OpenAI: GPT-4o and later', '2026-12-27'],
    ['claude-(?:2|instant)' + E, false, 'Anthropic: before Claude 3', '2026-12-27'],
    ['claude-(?:3(?:[.-][57])?|(?:opus|sonnet|haiku|fable|mythos)-\\d+|\\d(?:[.-]\\d)?-(?:opus|sonnet|haiku))' + E, true, 'Anthropic: Claude 3 and later', '2026-12-27'],
    ['gemini-(?:(?:1\\.5|[2-9](?:\\.\\d)?)-(?:pro|flash|ultra)|(?:pro|flash)(?:-lite)?-latest)' + E, true, 'Google: Gemini 1.5 and later', '2026-12-27'],
    ['gemma-?3[:-](?:1b|270m)' + E, false, 'Google: the two smallest of Gemma 3', '2026-12-27'],
    ['gemma-?(?:3(?=$|[:-](?:latest|4b|12b|27b))|4' + E + ')', true, 'Google: Gemma 3 from 4b on, Gemma 4', '2026-12-27'],
    ['qwen3\\.[56]-(?:plus|flash|\\d+b)' + E, true, 'Qwen 3.5 and 3.6', '2026-12-27'],
    ['(?:qwq' + E + '|qwen(?:1\\.5|2|2\\.5|3)(?::|-(?:coder|math|next|max|\\d+(?:\\.\\d+)?b)' + E + '))', false, 'Qwen up to 3: only its VL and omni models look', '2026-12-27'],
    ['deepseek-(?:v[23](?:\\.\\d)?|r1|coder)' + E, false, 'DeepSeek V2, V3, R1: text only', '2026-12-27'],
    ['glm-\\d(?:\\.\\d)?v' + E, true, 'GLM: the V models', '2026-12-27'],
    ['glm-(?:4(?:\\.[5-7])?|5)(?:-(?:plus|air|airx|x|flash|flashx|long|\\d{4}))*$', false, 'GLM up to 5 without V: text only', '2026-12-27'],
    ['kimi-(?:k2\\.[56]|latest)' + E, true, 'Kimi K2.5 and K2.6', '2026-12-27'],
    ['kimi-k2(?:$|-(?:\\d{4}|turbo|thinking|instruct)' + E + ')|moonshot-v1-(?:8k|32k|128k|auto)$', false, 'Kimi K2 and Moonshot v1: text only', '2026-12-27'],
    ['doubao-seed-(?:1[.-][68]|2[.-]0)' + E, true, 'Doubao Seed 1.6 and later', '2026-12-27'],
    ['doubao-(?:1[.-]5-)?(?:pro|lite)-\\d+k', false, 'Doubao 1.5 without vision: text only', '2026-12-27'],
    ['minimax-(?:text-01|m1|m2(?:\\.[0-5])?)' + E, false, 'MiniMax M1 and M2: text only', '2026-12-27'],
    ['llama-?4' + E, true, 'Meta: Llama 4', '2026-12-27'],
    ['(?:meta-)?llama-?v?3(?:[.p][13])?(?:$|:|-\\d+b' + E + ')|llama-?3\\.2(?:$|:latest|[:-][13]b' + E + ')', false, 'Meta: Llama 3 without vision in its name', '2026-12-27'],
    ['(?:mistral-small-?3\\.[12]|mistral-small-(?:2503|2506|latest)|mistral-medium-(?:3|25\\d\\d|latest)|mistral-large-(?:3|2512|latest)|ministral-3)' + E, true, 'Mistral Small 3.1, Medium 3, Large 3 and later', '2026-12-27'],
    ['(?:codestral|mixtral|open-mi[sx]tral)' + E + '|mistral(?:$|:|-7b' + E + ')', false, 'Mistral 7B, Mixtral, Codestral: text only', '2026-12-27'],
    ['grok-4' + E, true, 'xAI: Grok 4 and later', '2026-12-27'],
    ['grok-(?:3|code)' + E, false, 'xAI: Grok 3 and Grok Code', '2026-12-27'],
    ['nova-(?:2-)?(?:lite|pro|premier)' + E, true, 'Amazon: Nova but not Micro', '2026-12-27'],
    ['nova-(?:2-)?micro' + E, false, 'Amazon: Nova Micro', '2026-12-27'],
  ].map(([name, sees, why, on]) => Object.freeze({ name: new RegExp('^(?:' + name + ')'), sees, why, on }));
  const plainName = model => String(model || '').trim().toLowerCase().split('/').at(-1)
    .replace(/^(?:(?:us|eu|jp|au|apac|global)\.)?(?:anthropic|amazon|meta|mistral|google|qwen|deepseek|openai|moonshotai|zai|minimax)\./, '');
  const family = model => { const name = plainName(model); return name ? FAMILIES.find(row => row.name.test(name)) : undefined; };

  // What the list of models of a service says about one of them: true, false, or undefined where it says nothing. Every service has its
  // own words: input_modalities (OpenRouter, xAI), modality "text+image->text", capabilities as a list (Ollama) or as fields (Mistral,
  // Anthropic, Copilot), supports_image_in (Moonshot), type "vlm" (LM Studio).
  function listed(entry) {
    if (!entry || typeof entry !== 'object') return undefined;
    const inside = entry.architecture && typeof entry.architecture === 'object' ? entry.architecture : {}, can = entry.capabilities;
    for (const takes of [entry.input_modalities, entry.inputModalities, entry.supported_input_modalities, inside.input_modalities, entry.modalities?.input]) {
      const words = Array.isArray(takes) ? takes.map(one => String(one).toLowerCase()) : [];
      if (words.some(one => /^(?:image|vision)s?$/.test(one))) return true;
      if (words.includes('text')) return false;
    }
    const way = /^([^>]*text[^>]*)->/.exec(String(inside.modality || entry.modality || '').toLowerCase());
    if (way) return /image|vision/.test(way[1]);
    const fields = can && typeof can === 'object' && !Array.isArray(can) ? [can.vision, can.image_input?.supported ?? can.image_input, can.supports?.vision] : [];
    for (const field of [entry.supports_image_in, entry.supports_image_input, entry.supports_vision, entry.vision, ...fields]) if (typeof field === 'boolean') return field;
    if (Array.isArray(can) && can.some(one => ['completion', 'vision'].includes(one))) return can.includes('vision');
    return entry.type === 'vlm' ? true : undefined;
  }

  // A refusal that means every picture, not this one: a picture that is too large or damaged says nothing about the model.
  const THING = '(?:images?|pictures?|vision|visual|multi-?modal|image_url|input_image)';
  const END = '(?=\\s*(?:$|[.!?"，。]|(?:by|for|on) (?:this|the) model\\b))';
  const REFUSES = [
    new RegExp(`(?:\\bnot|n't|cannot)\\s+(?:currently\\s+|yet\\s+)?(?:support|accept|allow|take)\\w*\\s+(?:(?:any|the|native)\\s+)?${THING}(?:\\s+inputs?)?${END}`, 'i'),
    new RegExp(`\\b${THING}['"\`]?\\s+(?:(?:inputs?|contents?|understanding|parts?|blocks?)\\s+)?(?:(?:is|are)\\s+)?(?:currently\\s+)?(?:not\\s+(?:currently\\s+)?(?:supported|enabled|available|accepted|allowed|permitted)|unsupported|disabled)${END}`, 'i'),
    new RegExp(`\\bunsupported\\s+(?:content(?:\\s+(?:types?|parts?))?\\s*:?\\s*['"\`]?${THING}['"\`]?|${THING}\\s+inputs?)${END}`, 'i'),
    new RegExp(`\\b${THING}['"\`]?\\s+(?:inputs?\\s+)?(?:(?:is|are)\\s+)?only supported by certain models\\b`, 'i'),
    /(?:unknown variant|invalid (?:content )?(?:value|type):?|input tag)\s*['"`]?(?:image_url|input_image|image)['"`]|not a (?:vlm\b|vision|multi-?modal)|text[- ]only (?:model|prompt)|at most 0 images?|no endpoints? found that supports? image|\bmmproj\b/i,
    /(?:(?:不|未|无法|没有)\s*(?:支持|接受|开通|启用|具备)\s*(?:图片|图像|视觉|多模态)(?:输入|理解|能力)?|(?:(?:图片|图像)(?:输入|理解)|视觉(?:输入|理解|能力)?|多模态(?:输入|能力)?)(?:暂)?(?:不支持|不可用|未开通|未启用)|不是(?:多模态|视觉)模型)(?=\s*(?:$|[，。！,.!"]))/,
  ];
  const fileSpecific = /\b(?:(?:this|your|uploaded|provided|smaller) (?:image|picture|file)|resize|too large|corrupt(?:ed)?|invalid image format)\b|这张图|该图片|图片过大|压缩图片/i;
  const rejection = (said, flagged) => flagged || REFUSES.some(one => one.test(said)) ? fileSpecific.test(said) ? 'maybe' : 'said' : '';
  const refuses = said => rejection(said) === 'said';
  // Anthropic can also nest images in a tool result.
  const pictures = body => [].concat(body?.messages || body?.input || []).flatMap(row => (Array.isArray(row?.content) ? row.content : [])
    .flatMap(part => part?.type === 'tool_result' ? part.content : part).filter(part => ['image_url', 'input_image', 'image'].includes(part?.type))
    .map(part => /^data:([\w/.+-]+)/.exec(part.image_url?.url || part.image_url || '')?.[1] || part.source?.media_type || ''));
  // Classify failures before any output. A text-only retry must succeed before recording a refusal.
  function refusal(call, service) {
    const said = String(call?.httpError || call?.transportError || '');
    if (!said || call.text || call.reasoning || call.toolCalls?.length || /^\s*HTTP (?:40[12]|429)\b/.test(said) || providerOutOfCredit(said)) return '';
    const why = rejection(said, call.picturesRefused);
    if (why) return why;
    return service.visionBy === 'person' || call.toolsRejected ? '' : providerCallIsTransient(call) ? 'broken' : 'maybe';
  }

  // What is remembered belongs to the address and the model. Neither stands in the key, because an address can hold a password.
  const loose = {}, doubts = new Map(), WHILE = 15 * 60 * 1000;   // doubts: { at, again } of the last refusal that may have been about the picture
  const rows = () => ModelSightHooks.rows?.() || loose;
  const key = (url, model) => fitHash(String(url || '').replace(/[?#][\s\S]*$/, '').replace(/\/\/[^/@]*@/, '//') + '\n' + model, 32);
  const urlOf = service => providerWireProtocol(service).completionUrl(ProviderConnection.withoutQuery(service));
  function keep(url, model, change) {
    const all = rows(), id = key(url, model), was = all[id] || {};
    if (!url || !model || Object.keys(change).every(one => was[one] === change[one])) return;
    delete all[id]; all[id] = { ...was, ...change };
    ModelSightHooks.save?.(all);
  }
  function find(service, model, endpoint) {
    const id = key(endpoint || urlOf(service), model), row = rows()[id] || {}, known = family(model);
    if (typeof row.list === 'boolean') return [row.list, 'service'];
    if (known) return [known.sees, 'name'];
    if (row.taken) return [true, 'taken'];
    if (row.refused > Date.now() - (providerBaseIsLocalOrLan(endpoint || service.baseUrl) ? 1 : 30) * DAY) return [false, 'refused'];
    const doubt = doubts.get(id);
    return doubt?.again && doubt.at > Date.now() - WHILE ? [false, 'held'] : [true, 'unknown'];
  }
  const choice = p => (p.visionBy && p.visionBy !== 'person') || (p.vision === undefined && !p.visionOff) ? undefined : p.vision === true;
  // The service as this model has it. A copy: a turn writes into its own `vision` when the service refuses a picture.
  function see(service, model, endpoint) {
    if (!service) return service;
    const name = String(model || service.model || service.models?.[0]?.id || service.models?.[0] || '').trim();
    const own = choice(service);
    const [vision, visionBy] = own === undefined ? find(service, name, endpoint) : [own, 'person'];
    return { ...service, vision, visionBy };
  }
  // Only one ordinary picture can give evidence about an unknown model. Two ambiguous refusals pause attempts briefly.
  function noteRefused(url, model, said, kinds) {
    const id = key(url, model), row = rows()[id] || {}, sees = row.list ?? (family(model)?.sees || row.taken === true);
    if (sees || kinds.length !== 1 || !/^image\/(?:png|jpe?g)$/i.test(kinds[0])) return false;
    if (said) keep(url, model, { refused: Date.now() }); else doubts.set(id, { at: Date.now(), again: doubts.get(id)?.at > Date.now() - WHILE });
    if (doubts.size > 256) doubts.delete(doubts.keys().next().value);
    return said;
  }
  return Object.freeze({ FAMILIES, family, listed, choice, see, refuses, pictures, refusal, noteRefused,
    // Neither the list nor the name says that it sees: also a service that takes a picture may drop it without a word.
    unproven: service => ['unknown', 'taken'].includes(service?.visionBy),
    noteList: (service, model, sees) => { if (typeof sees === 'boolean') keep(urlOf(service), model, { list: sees }); },
    noteTaken: (service, url, model) => { if (service.visionBy !== 'unknown') return; service.visionBy = 'taken'; keep(url, model, { taken: true }); } });
})();
