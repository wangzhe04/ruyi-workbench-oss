// What "contains these words" means in the conversation search. The page and the tools promise it in a heading, so it is
// decided here, once: for messages (13ap), for titles and summaries (13as) and for the group of related conversations (13ao).
//   word      what stands between spaces or punctuation; a Chinese run of four or more characters is cut into words,
//             without function words and question words;
//   contains  the phrase as typed, or every word. One of several words has to start where a word starts, if its script writes
//             spaces (cat food: category, not concat); one of one or two letters and a code (k8s-prod-1) have to match
//             completely. A phrase that begins in the middle of a word (cat: concat) counts, but after the others.
const SearchWords = (() => {
  const fold = text => String(text == null ? '' : text).normalize('NFKC').toUpperCase().normalize('NFKC').replace(/\s+/g, ' ');
  const LETTER = /[\p{L}\p{N}]/u, UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
  const inWord = char => char !== undefined && LETTER.test(char) && !UNSPACED.test(char);
  const FUNCTION_CHARS = /^[的了是在和与及或把被给对从到为以那这哪有个一吗呢吧啊么我你他她它们谁要会能可该想很都也就还才再又不没]$/;
  const QUESTION_WORDS = /^(?:多少|多少钱|什么|怎么|怎样|为什么|为何|哪些|哪个|哪里|几个|几天|几点|多久|几时|何时|怎么样|怎么办|如何|是否|能否|可以|一下|我们|你们|他们)$/;
  const ENGLISH_ASKS = /^\s*(?:who|whom|whose|what|which|where|when|why|how)\b|\?\s*$/i;
  const ENGLISH_FRAME = /^(?:who|whom|whose|what|which|where|when|why|how|many|much|a|an|the|of|to|in|on|at|for|by|with|and|or|is|are|was|were|be|been|do|does|did|has|have|had|can|could|will|would|should|i|we|you|they|he|she|it|my|our|your|their|his|her|its|this|that|these|those|there)$/i;
  const ENGLISH_ASKS_TOO = /^\s*(?:do|does|did|is|are|am|was|were|can|could|shall|should|will|would|may|must|has|have|had)\b/i;
  const CHINESE_ASKS = /什么|怎么|怎样|为何|如何|是否|能否|可否|多少|多[久大长远高重快]|几(?!乎)|谁|哪|吗|呢|有没有|要不要|能不能|是不是|会不会|(?:没|没有)$/;
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
  function chineseWords(run) {
    if (run.length < 4 || !segmenter) return FUNCTION_CHARS.test(run) || QUESTION_WORDS.test(run) ? [] : [run];
    // A single character belongs to what stands before it: 供应|商 is one word, and 蓝|海 a name that the splitter does
    // not know.
    const out = []; let open = false;
    for (const { segment } of segmenter.segment(run)) {
      const filler = FUNCTION_CHARS.test(segment) || QUESTION_WORDS.test(segment);
      if (!filler && open && [...segment].length === 1) out[out.length - 1] += segment;
      else if (!filler) out.push(segment);
      open = !filler;
    }
    return out;
  }
  function wordsOf(query) {
    const text = String(query || '').normalize('NFKC'), asks = ENGLISH_ASKS.test(text), out = [];
    for (const part of text.split(/[\s,、。;!?]+|:(?=\s|$)/)) {
      const bare = part.replace(/^["'“”‘’「」『』《》〈〉【】()\[\]{}<>…]+|["'“”‘’「」『』《》〈〉【】()\[\]{}<>….]+$/gu, '');
      for (const run of bare.match(/[㐀-鿿]+|[^㐀-鿿]+/gu) || []) {
        if (/[㐀-鿿]/u.test(run)) out.push(...chineseWords(run));
        else if (LETTER.test(run) && !(asks && ENGLISH_FRAME.test(run))) out.push(run.replace(/^[^\p{L}\p{N}.#@_/\\~-]+|[^\p{L}\p{N}+#_/\\]+$/gu, ''));
      }
    }
    return [...new Map(out.filter(Boolean).map(word => [fold(word), word])).values()];
  }
  // A whole question, and not a few words to look for: it asks something and has at least four words, filler words included.
  function wholeQuestion(query) {
    const text = String(query || '').normalize('NFKC').trim(); if (!ENGLISH_ASKS.test(text) && !ENGLISH_ASKS_TOO.test(text) && !CHINESE_ASKS.test(text)) return false;
    return !!segmenter && [...segmenter.segment(text)].filter(part => part.isWordLike).length >= 4;
  }
  const idChar = char => [...char.normalize('NFKC').toLowerCase()].every(value => 'abcdefghijklmnopqrstuvwxyz0123456789-_:'.includes(value));
  // identify: finds codes in a text (06ha structuredIds). A shared beginning or end is a different code.
  function plan(query, identify = () => []) {
    const phrase = fold(query).trim(), codes = identify(query);
    const words = wordsOf(query).filter(word => !identify(word).some(id => codes.includes(id))).map(word => {
      const text = fold(word), letters = inWord(text[0]);
      return { text, start: letters, whole: letters && text.length <= 2 };
    });
    return { phrase, codes, identify, words: [...codes.map(id => ({ text: id.toUpperCase(), code: id })), ...words] };
  }
  function codeAt(text, word, identify, middle) {
    for (let at = text.indexOf(word.text); at >= 0; at = text.indexOf(word.text, at + 1)) {
      if (middle && at === 0) continue;
      let left = at, right = at + word.text.length;
      while (left > 0 && at - left < 512 && idChar(text[left - 1])) left--;
      while (right < text.length && right - at - word.text.length < 512 && idChar(text[right])) right++;
      if (left > 0 && idChar(text[left - 1]) || right < text.length && idChar(text[right])) continue;
      if (identify(text.slice(left, right)).includes(word.code)) return at;
    }
    return -1;
  }
  // Position of a word in folded text, or -1. middle: the text is a later piece of a longer one. What stands at its very
  // beginning may have begun before; the piece before it holds the same place with its surroundings.
  function wordAt(text, word, identify, middle = false) {
    if (word.code) return codeAt(text, word, identify, middle);
    for (let at = text.indexOf(word.text); at >= 0; at = text.indexOf(word.text, at + 1)) {
      if (middle && at === 0) continue;
      if (word.start && at > 0 && inWord(text[at - 1])) continue;
      if (word.whole && inWord(text[at + word.text.length])) continue;
      return at;
    }
    return -1;
  }
  // Where the phrase stands: { at, inside }, or null. inside: it begins in the middle of a word. A place where a typed code
  // would go on to the left or right is a different code and no place at all.
  function phraseAt(asked, text, middle = false) {
    const phrase = asked.phrase; let inner = null;
    if (!phrase.length) return null;
    for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + 1)) {
      const before = text[at - 1], after = text[at + phrase.length];
      if (asked.codes.length && (at > 0 && idChar(phrase[0]) && idChar(before) || after !== undefined && idChar(phrase[phrase.length - 1]) && idChar(after) && !/^[-_:]$/.test(after))) continue;
      if (middle && at === 0 || inWord(phrase[0]) && inWord(before)) { inner ||= { at, inside: true }; continue; }
      return { at, inside: false };
    }
    return inner;
  }
  // 0: the phrase, 1: all words or the phrase inside a word, 2: at least half of two or more words, or all typed codes (not a
  // literal hit), -1: none. The other words of a question about a code seldom stand in its answer, and hardly ever in one in another language.
  function tierOf(asked, phrase, found) {
    if (asked.words.some(word => word.code && !found.has(word))) return -1;
    if (phrase) return phrase.inside ? 1 : 0;
    if (!asked.words.length) return -1;
    if (found.size === asked.words.length) return 1;
    return asked.codes.length || asked.words.length > 1 && found.size * 2 >= asked.words.length ? 2 : -1;
  }
  const foundIn = (asked, text) => new Set(asked.words.filter(word => wordAt(text, word, asked.identify) >= 0));
  const tier = (asked, text) => tierOf(asked, phraseAt(asked, text), foundIn(asked, text));
  return Object.freeze({ fold, wordsOf, wholeQuestion, plan, wordAt, phraseAt, foundIn, tierOf, tier });
})();
