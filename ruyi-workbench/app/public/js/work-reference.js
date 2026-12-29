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
  const request = input.replace(/^(?:(?:(?:please|could you|can you|i['’]d like you to)\b|请你?|麻烦你?|帮我|能不能)[，,]?\s*)+/, '');
  if (/^(?:再来一个|新建|做一个新的|(?:make |create )?(?:a )?new\b)/.test(request) || /^\/|\brlink:/.test(input)) return [];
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

export function sharedWork(records) {
  const work = records[0]?.work;
  return records.every(row => (row.work?.ref ?? row.work) === (work?.ref ?? work)) ? work : undefined;
}

export const describeWork = (v, name = v.group.name) => ({ ref:v.ref, number:v.group.number, name, version:v.version });

export function workFor(text, { open, groups = [], pinned, removed, byRef, limited = v => v.limited, title }) {
  if (removed) return {};
  if (pinned) {
    const v = byRef ? byRef.get(pinned.ref) : groups.flatMap(g => g.versions).find(v => v.ref === pinned.ref);
    if (v && !limited(v)) return { work:{ ...describeWork(v,title?.(v) || v.group.name || pinned.name), ref:pinned.ref } };
    if (!byRef && !groups.length) return { work:pinned };
  }
  if (!groups.length && !open) return {};
  const found = pinned ? [] : resolveWork(text,groups,open) ?? (open ? [open] : []);
  const usable = v => !limited(v);
  if (found.length === 1 && usable(found[0])) return { work:describeWork(found[0],title?.(found[0])) };
  const choices = found.filter(usable);
  const ask = choices.length || !text ? choices : groups.map(g => g.cover).filter(usable);
  return ask.length ? { ask } : {};
}
