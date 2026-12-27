// The words a component brings along in its registration: which messages call it (`triggers`), at most three short rules for
// the model (`rules`) and the tools it asks to be treated as reading tools (`readOnly`). The text for authors is
// docs/components/registration-v2.md (both languages).
// They are in the registration because the first turn needs them before the component is connected. They are data: literal
// words, limited and cleaned, never a regular expression or a script, and they change no permission. A field with a fault is
// not used at all, the other two are. Without a field of its own a component that the workbench knows by itself has the
// built-in words below; the two are never added together.
// Who asks: the tools of the first turn and the level of a tool (07), the rules of a turn (06), the settings page (04f).
const ComponentWords = (() => {
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const toolName = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
  const clean = v => v.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim();

  // ---- reading a registration ----
  // One field. The first fault throws the whole field away; its place is what the settings page names.
  class Fault extends Error {}
  const need = (ok, at) => { if (!ok) throw new Fault(at); };
  const rows = (value, at, max) => { need(Array.isArray(value) && value.length >= 1 && value.length <= max, at); return value; };
  const wordsOf = (value, at, max) => Object.freeze(rows(value, at, max).map((word, i) => {
    need(typeof word === 'string' && word === word.trim() && !/\p{Cc}/u.test(word) && [...word].length >= 2 && [...word].length <= 32, at + '[' + i + ']');
    return word;
  }));
  // One letter is enough on either side of a pair: 念 … 出来.
  const sideOf = (value, at) => Object.freeze(rows(value, at, 12).map((word, i) => {
    need(typeof word === 'string' && word === word.trim() && !/\p{Cc}/u.test(word) && [...word].length >= 1 && [...word].length <= 32, at + '[' + i + ']');
    return word;
  }));
  const toolsOf = (value, at, max) => Object.freeze([...new Set(rows(value, at, max).map((name, i) => { need(typeof name === 'string' && toolName.test(name), at + '[' + i + ']'); return name; }))]);
  const fields = {
    triggers(value) {
      need(plain(value), 'triggers');
      const out = {};
      if (value.words !== undefined) out.words = wordsOf(value.words, 'triggers.words', 64);
      if (value.pairs !== undefined) out.pairs = Object.freeze(rows(value.pairs, 'triggers.pairs', 4).map((row, i) => {
        const at = 'triggers.pairs[' + i + ']';
        need(plain(row), at);
        need(Number.isInteger(row.within) && row.within >= 1 && row.within <= 40, at + '.within');
        return Object.freeze({ first: sideOf(row.first, at + '.first'), then: sideOf(row.then, at + '.then'), within: row.within });
      }));
      if (value.first !== undefined) {
        const first = value.first, at = 'triggers.first';
        need(plain(first), at);
        out.first = Object.freeze({ tools: toolsOf(first.tools, at + '.tools', 8), words: first.words === undefined ? null : wordsOf(first.words, at + '.words', 64),
          cases: Object.freeze(first.cases === undefined ? [] : rows(first.cases, at + '.cases', 4).map((row, i) => {
            const here = at + '.cases[' + i + ']';
            need(plain(row), here);
            return Object.freeze({ words: wordsOf(row.words, here + '.words', 32), tools: toolsOf(row.tools, here + '.tools', 8) });
          })) });
      }
      need(out.words || out.pairs || out.first?.words, 'triggers');   // without a word nothing ever calls it
      return Object.freeze(out);
    },
    rules(value) {
      const total = { zh: 0, en: 0 };
      return Object.freeze(rows(value, 'rules', 3).map((row, i) => {
        const at = 'rules[' + i + ']', out = {};
        need(plain(row), at);
        for (const lang of ['zh', 'en']) if (row[lang] !== undefined) {
          need(typeof row[lang] === 'string', at + '.' + lang);
          out[lang] = clean(row[lang]);
          total[lang] += out[lang].length;
          need(out[lang] && out[lang].length <= 2000 && total[lang] <= 4000, at + '.' + lang);
        }
        need(out.zh || out.en, at);
        if (row.when !== undefined) { need(typeof row.when === 'string' && toolName.test(row.when), at + '.when'); out.when = row.when; }
        return Object.freeze(out);
      }));
    },
    readOnly: value => toolsOf(value, 'readOnly', 16),
  };
  // {triggers, rules, readOnly, faults}: null = the registration says nothing, or nothing that can be used.
  function read(raw) {
    const out = { triggers: null, rules: null, readOnly: null }, faults = [];
    for (const [name, field] of Object.entries(fields)) {
      if (!plain(raw) || raw[name] === undefined) continue;
      try { out[name] = field(raw[name]); } catch (error) { if (!(error instanceof Fault)) throw error; faults.push(error.message); }
    }
    return Object.freeze({ ...out, faults: Object.freeze(faults) });
  }

  // ---- matching ----
  // Case does not count. Where a word begins or ends with a Latin letter or a digit no other one may touch that end.
  const edge = '[\\p{Script=Latin}\\p{Nd}]', touches = new RegExp('^' + edge, 'u'), ends = new RegExp(edge + '$', 'u');
  const literal = word => (touches.test(word) ? '(?<!' + edge + ')' : '') + word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&') + (ends.test(word) ? '(?!' + edge + ')' : '');
  const anyOf = list => '(?:' + list.map(literal).join('|') + ')';
  const compiled = new WeakMap();
  const matcher = (key, source) => { if (!compiled.has(key)) compiled.set(key, new RegExp(source(), 'iu')); return compiled.get(key); };
  const has = (list, message) => matcher(list, () => anyOf(list)).test(message);
  // Whether the message calls the component.
  const calls = (triggers, message) => !!triggers.words && has(triggers.words, message)
    || (triggers.pairs || []).some(pair => matcher(pair, () => anyOf(pair.first) + '.{0,' + pair.within + '}' + anyOf(pair.then)).test(message));
  // Its tools that belong into the table of the first turn. Names, not looked up yet.
  function first(triggers, message) {
    const row = triggers.first;
    if (!row || !(row.words ? has(row.words, message) : calls(triggers, message))) return [];
    return (row.cases.find(one => has(one.words, message)) || row).tools;
  }

  // ---- components the workbench knows by itself ----
  // For registrations without these fields. `first` gets the message and a test for a tool being in the catalog.
  // rules: texts of the prompt pack (06b `capability`), from this version of the component on.
  const motionFile = /\b(?:fbx|glb|gltf|bvh|mixamo|mocap)\b|\.blend\b|动捕|animation[ _-]?sequence|blender action/i;
  const motionTalk = message => motionFile.test(message) || /motion_|动作|姿态|骨骼|重定向|建模|动画|关键帧|blender|kimodo|retarget|keyfram|motion capture|animate/i.test(message);
  const spoken = /配音|旁白|台词|对白|朗读|口型|(?:念|读|说)(?:出来|一遍)|开口说话|会说话|voice[ -]?over|text[ -]to[ -]speech|\btts\b|lip[ -]?sync|narrat(?:e|ion|or)|\bdialogue\b/i;
  const scans = /扫描件|扫描版|扫描的|识字|(?:图片|照片|截图)里的(?:文?字|内容)|\bocr\b|\bscann?ed\b|\bscans\b|text (?:in|from) (?:the |a |this |these )?(?:photo|picture|image)/i;
  const builtin = Object.freeze({
    kimodo: Object.freeze({
      calls: message => /(?:\bkimodo\b|\bruyi[ _-]*motion(?:[ _-]*engine)?\b|\bmotion_audition\b|动作预检|动作预算|动作选片|动作资产|角色动作|动作引擎|骨骼动画|滑脚|足部锁定|穿模|(?:角色|人物).{0,20}(?:搬箱|持物|转身|急停|走路|行走|跑步|待机|坐下)|(?:生成|制作|做).{0,12}(?:待机|跑步|走路|转身)动作|(?:skeletal|character) animation|foot[ -]?sliding|motion[ -]?capture)/i.test(message),
      // A file that already holds animation starts with reading it. An engine without the import keeps the usual start:
      // new motion is generated, only a request to join or cut takes begins with the editor.
      first(message, offered) {
        if (!motionTalk(message)) return [];
        if (motionFile.test(message) && offered('motion_asset_inspect')) return ['kimodo_info', 'kimodo_status', 'motion_guide', 'motion_asset_inspect'];
        const joins = /拼接|衔接|接起来|接在一起|合并|剪辑|裁剪|剪掉|motion_compose|\b(?:join|stitch|splice|trim|concatenate|crossfade)/i.test(message);
        return ['kimodo_info', joins ? 'motion_compose' : 'kimodo_generate', 'motion_plan', 'motion_guide'];
      },
      // An older engine has no planner, and its turns stay as they were.
      rules: Object.freeze({ from: 2, texts: Object.freeze([{ key: 'motionBrief' }, { key: 'motionPlan', when: 'motion_plan' }, { key: 'motionAssets', when: 'motion_asset_inspect' }].map(Object.freeze)) }),
    }),
    // Lines to be spoken begin with the tool that speaks and the one that lists the voices.
    voice: Object.freeze({ first: message => spoken.test(message) ? ['voice_generate', 'voice_voices'] : [] }),
    // Scans and photos with text. Without its tools in the table a model takes the component for not installed.
    'scan-text': Object.freeze({ first: message => scans.test(message) ? ['scan_read', 'scan_status', 'scan_text'] : [] }),
  });
  return Object.freeze({ read, calls, first, builtin, motionTalk });
})();
