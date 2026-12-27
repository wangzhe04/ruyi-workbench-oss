// ===== 04ib: can this model look at pictures? =====
// A person may say it for a service (`vision`: yes, `visionOff`: no), and that stays. For whoever says nothing Ruyi finds it out. That
// answer belongs to the model, not to the service. The first of these that knows something decides:
//   refused   this service has said that this model takes no pictures
//   held      it did not take the last two pictures and said nothing clear: none for a quarter of an hour
//   service   its own list of models says what the model takes
//   name      the family is known (FAMILIES)
//   taken     a picture was sent before, and it was not refused
//   unknown   nobody knows. The picture is sent, and the answer is remembered; 13cc sends the message again when it is a no.
// Everybody who asks reads `vision` in the copy that see() makes (05 activeOpenAiProvider, 08 for the model of a helper).
// Needs only 04h, 04ha, 04i and 01w. What is remembered is kept by 13cc, which fills ModelSightHooks.
const ModelSightHooks = {};   // rows(): { [key]: { list, refused, taken } }, save(), sending()
const ModelSight = (() => {
  const DAY = 24 * 60 * 60 * 1000;
  // [name, takes pictures, why, the day it was entered]. The first line that fits decides. The name is written in small letters and
  // without the maker in front of it (`qwen/…`, `us.anthropic.…`). A line begins where the name begins, so that `my-gpt-4o` or `gpt-4ok` fit
  // none: a name that is not here is not guessed at. A wrong yes costs one refused request, a wrong no hides the pictures: enter a
  // no only for a family that is sure to be text only.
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
  const THING = '(?:images?|pictures?|vision|visual|multi-?modal|image_url|input_image)(?![\\w/])(?!\\s*(?:formats?|types?|sizes?|files?|urls?|larger|bigger|over|above|of type|with)\\b)';
  const REFUSES = [
    new RegExp(`(?:\\bnot|n't|cannot)\\s+(?:currently\\s+|yet\\s+)?(?:support|accept|allow|take)\\w*\\s+(?:(?:any|the|native)\\s+)?${THING}`, 'i'),
    new RegExp(`\\b${THING}['"\`]?\\s+(?:(?:inputs?|contents?|understanding|parts?|blocks?)\\s+)?(?:(?:is|are)\\s+)?(?:currently\\s+)?(?:not\\s+(?:currently\\s+)?(?:supported|enabled|available|accepted|allowed|permitted)|unsupported|disabled)`, 'i'),
    new RegExp(`\\bunsupported\\s+(?:content(?:\\s+(?:types?|parts?))?\\s*:?\\s*['"\`]?${THING}|${THING}\\s+inputs?\\b)`, 'i'),
    /(?:unknown variant|invalid (?:content )?(?:value|type):?|input tag)\s*['"`]?(?:image_url|input_image|image)['"`]|only supported by certain models|not a (?:vlm\b|vision|multi-?modal)|text[- ]only (?:model|prompt)|at most 0 images?|no endpoints? found that supports? image|\bmmproj\b/i,
    /(?:不|未|无法|没有)\s*(?:支持|接受|开通|启用|具备)(?:(?!该|这)[^。\n]){0,8}(?:图片|图像|视觉|多模态)(?!(?:的)?(?:格式|大小|尺寸|类型))|(?:(?:图片|图像)(?:输入|理解)|视觉(?:输入|理解|能力)?|多模态(?:输入|能力)?)(?:暂)?(?:不支持|不可用|未开通|未启用)|不是(?:多模态|视觉)/,
  ];
  const refuses = said => REFUSES.some(one => one.test(String(said || '')));
  // The kinds of the pictures in a request: ['image/png', …].
  const pictures = body => (body?.messages || body?.input || []).flatMap(row => (Array.isArray(row?.content) ? row.content : []).filter(part => ['image_url', 'input_image', 'image'].includes(part?.type))
    .map(part => /^data:([\w/.+-]+)/.exec(part.image_url?.url || part.image_url || '')?.[1] || part.source?.media_type || ''));
  // What a failure before the first output says about the pictures that were in the request. The words above are only a hint; 13cc tries
  // it without them, and only an answer proves that they were it. 'said': it takes none. 'maybe': it gave another reason or none.
  // 'broken': out of order or cut off, which may pass by itself. '': key, money or too many requests, or a person's yes that is not contradicted.
  function refusal(call, service) {
    const said = String(call?.httpError || call?.transportError || '');
    if (!said || call.text || call.reasoning || call.toolCalls?.length || /^\s*HTTP (?:40[12]|429)\b/.test(said) || providerOutOfCredit(said)) return '';
    if (call.picturesRefused || refuses(said)) return 'said';
    return service.visionBy === 'person' || call.toolsRejected ? '' : providerCallIsTransient(call) ? 'broken' : 'maybe';
  }

  // What is remembered belongs to the address and the model. Neither stands in the key, because an address can hold a password.
  const loose = {}, doubts = new Map(), WHILE = 15 * 60 * 1000;   // doubts: { at, again } of the last refusal that may have been about the picture
  const rows = () => ModelSightHooks.rows?.() || loose;
  const key = (url, model) => fitHash(String(url || '').replace(/[?#][\s\S]*$/, '').replace(/\/\/[^/@]*@/, '//') + '\n' + model, 32);
  const urlOf = service => providerWireProtocol(service).completionUrl(ProviderConnection.withoutQuery(service));
  function keep(url, model, change) {
    if (!url || !model) return;
    const all = rows(), id = key(url, model), was = all[id] || {};
    if (Object.keys(change).every(one => was[one] === change[one])) return;
    delete all[id]; all[id] = { ...was, ...change };
    ModelSightHooks.save?.();
  }
  function find(service, model) {
    const id = key(urlOf(service), model), row = rows()[id] || {}, known = family(model);
    // A program on this computer or in its network can be started again with other settings under the same name: ask it again tomorrow.
    if (row.refused > Date.now() - (providerBaseIsLocalOrLan(service.baseUrl) ? 1 : 30) * DAY) return [false, 'refused'];
    if (typeof row.list === 'boolean' || known) return typeof row.list === 'boolean' ? [row.list, 'service'] : [known.sees, 'name'];
    const doubt = doubts.get(id);
    return row.taken ? [true, 'taken'] : doubt?.again && doubt.at > Date.now() - WHILE ? [false, 'held'] : [true, 'unknown'];
  }
  // The service as this model has it. A copy: a turn writes into its own `vision` when the service refuses a picture.
  function see(service, model) {
    if (!service) return service;
    const name = String(model || service.model || service.models?.[0]?.id || service.models?.[0] || '').trim();
    const own = service.vision === true && (!service.visionBy || service.visionBy === 'person') ? true : service.visionOff === true ? false : null;
    const [vision, visionBy] = own === null ? find(service, name) : [own, 'person'];
    return { ...service, vision, visionBy };
  }
  // The service refused pictures and has answered without them. Says whether that is about the model: yes when it said so of one ordinary
  // picture, and neither its list nor the name nor a picture that it took says otherwise. Else it may be about these pictures (too many,
  // too large, a kind it does not know, what they show), and the next one goes out again; the second refusal in a row stops that for a while.
  function noteRefused(url, model, said, kinds) {
    const id = key(url, model), row = rows()[id] || {}, sees = row.list ?? (family(model)?.sees || row.taken === true);
    if (sees || kinds.length > 1) return false;
    if (said && kinds.every(kind => !kind || /png|jpe?g/i.test(kind))) { keep(url, model, { refused: Date.now() }); return true; }
    if (kinds.length) doubts.set(id, { at: Date.now(), again: doubts.get(id)?.at > Date.now() - WHILE });
    if (doubts.size > 256) doubts.delete(doubts.keys().next().value);
    return false;
  }
  return Object.freeze({ FAMILIES, family, listed, see, refuses, pictures, refusal, noteRefused,
    // Neither the list nor the name says that it sees: also a service that takes a picture may drop it without a word.
    unproven: service => ['unknown', 'taken'].includes(service?.visionBy),
    noteList: (service, model, sees) => { if (typeof sees === 'boolean') keep(urlOf(service), model, { list: sees }); },
    noteTaken: (service, url, model) => { doubts.delete(key(url, model)); if (service.visionBy !== 'unknown') return; service.visionBy = 'taken'; keep(url, model, { taken: true }); } });
})();
