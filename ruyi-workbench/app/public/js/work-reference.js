// A match is a version from collectSeries. null means ordinary prose, [] an explicit reference with no match.
const digits = '零一二三四五六七八九';
const ordinals = ['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'];
function ordinal(word) {
  if (/^[1-9]\d*$/.test(word)) return Number(word);
  if (ordinals.includes(word)) return ordinals.indexOf(word) + 1;
  if (/^[一二三四五六七八九]$/.test(word)) return digits.indexOf(word);
  const tens = /^([二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(word);
  return tens ? (digits.indexOf(tens[1]) || 1) * 10 + digits.indexOf(tens[2]) : 0;
}

export function resolveWork(text, groups, open) {
  const input = text.trim().toLowerCase();
  if (/^(?:再来一个|新建|做一个新的|(?:make |create )?(?:a )?new\b|\/)|\brlink:/.test(input)) return [];
  const mentions = [...input.matchAll(/第\s*([零一二三四五六七八九十百\d]+)\s*(个|件|版)|\b(version|work|item)\s*#?(\d+)\b|\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+(one|work|item|version)\b/g)]
    .filter(m => m[2] !== '个' || !/^\s*(?:角色|人物|人|镜头|动作|场景|片段|关键帧|关节|对象|物体|模型|音轨|图层)/.test(input.slice(m.index + m[0].length)));
  if (/那个.*那个|\bone\b.*\bone\b/s.test(input)) return [];
  if (/\bthis one\b|这(?:个|件|版)/.test(input)) return mentions.length || input.includes('那个') ? [] : null;
  const named = /^(?:把|让|选|用|改|换成|请把)?([^，。！？、\n]{1,48}?)的那个/.exec(input) ||
    /^(?:use |make |change |pick )?(?:the )?([a-z][a-z0-9 '-]{0,47}?) one\b/.exec(input);
  if (mentions.length) {
    const [,zh,unit,kind,n,en,what] = mentions[0];
    if (mentions.length !== 1 || input.includes('那个') || named && what !== 'one') return [];
    const number = ordinal(zh || n || en), type = unit || kind || what;
    const work = groups.find(g => g.number === number)?.cover;
    const version = open?.group.versions.find(v => v.version === number);
    if (type === '版' || type === 'version') return version ? [version] : [];
    if (type === '个' || type === 'one') return [...new Set([work,version].filter(Boolean))];
    return work ? [work] : [];
  }
  if (!named) return null;
  const word = named[1].trim();
  if (!word) return [];
  const has = value => typeof value === 'string' && (/[a-z]/.test(word)
    ? (' ' + value.toLowerCase().replace(/[^a-z0-9'-]+/g,' ') + ' ').includes(' ' + word + ' ')
    : value.includes(word));
  const found = [];
  for (const g of groups) {
    if (has(g.name)) found.push(g.cover);
    else for (const v of g.versions) {
      if ([v.work?.name,v.work?.change,v.work?.said].some(has)) found.push(v);
    }
  }
  return found;
}

export function resolveWorkLine(draft,{ words, open, groups, byRef, limited, action }) {
  const previous = draft.replaced && draft.pinned ? {} : draft;
  let { pinned, base, dismissed, confirm, choice } = previous;
  if (action === 'navigate' && !words) dismissed = false;
  let found;
  if (pinned) found = [byRef.get(pinned)].filter(Boolean);
  else {
    // On the grid a number could only name a work. Keep that context as the shelf changes.
    if (words && base === undefined) base = open?.ref ?? null;
    const context = base ? byRef.get(base) : open;
    found = resolveWork(words,groups,base === null ? null : context);
    if (!found) {
      if (words && context) base = context.ref;
      found = context ? [context] : [];
    }
  }
  const matches = found.filter(v => !limited(v));
  const key = matches.map(v => v.ref).join();
  if (key !== previous.key) {
    // A refresh can change which version a work number points to while the draft stays the same.
    confirm = !!words && words === previous.words;
    choice = null;
  }
  const selected = !dismissed && (found.length === 1 && !confirm ? matches[0] : matches.find(v => v.ref === choice));
  // Only a version still open at Send can be switched for a second press.
  if (action === 'taken' && !pinned && !choice && base && selected?.ref === base && open?.ref === base)
    base = words = undefined;
  return { state:{ pinned,base,dismissed,confirm,choice,key,words,replaced:false }, matches, selected };
}

// The draft outlives the shelf page. Resolve its references against the current series on each render.
const drafts = new WeakMap();
export function workDraft(input, sessionId) {
  if (!drafts.has(input)) {
    drafts.set(input,{ sessionId,state:{} });
    const clear = () => { if (!input.value) drafts.get(input).state = {}; };
    let replacing;
    input.addEventListener('beforeinput',() => {
      replacing = input.value && input.selectionStart === 0 && input.selectionEnd === input.value.length ? drafts.get(input).state : null;
    });
    input.addEventListener('input',() => {
      const draft = drafts.get(input);
      if (draft.state === replacing && draft.state.pinned) draft.state.replaced = true;
      replacing = null;
      clear();
    });
    input.addEventListener('ruyi:composer-sent',() => queueMicrotask(clear));
  }
  if (drafts.get(input).sessionId !== sessionId) drafts.set(input,{ sessionId,state:{} });
  return drafts.get(input).state;
}

// Bound only while the thread's shelf is in view. Capture before clearing the draft.
export const workReference = { read: () => undefined };
