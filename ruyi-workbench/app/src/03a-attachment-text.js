// 03a-attachment-text.js - 附件记录里带着的文字:只带开头一段时断在哪里、全长是多少。不认识别的模块。
// 附件的文字只带开头一段:断在行尾,没有行尾就别断在一个数中间 —— item1014,1014014 断成 item1014,101 就是另一个数。
function attachmentHead(text, most) {
  if (text.length <= most) return text;
  const line = text.lastIndexOf('\n', most - 1);
  return line > most / 2 ? text.slice(0, line + 1) : text.slice(0, most).replace(/[\ud800-\udbff]$|[\d.,]{1,40}$/, '');
}
// 附件记录里的文字(开头一段)和它的全长,从页面交回来的记录里取:只收认得的字段。
function attachmentWords(item, most) {
  const out = {};
  for (const [field, total] of [['textPreview', 'textChars'], ['transcript', 'transcriptChars'], ['ocrText', 'ocrChars']]) {
    if (typeof item[field] !== 'string') continue;
    out[field] = attachmentHead(item[field], most);
    const whole = Math.max(item[field].length, Number.isSafeInteger(item[total]) ? item[total] : 0);
    if (whole > out[field].length) out[total] = whole;
  }
  if (out.transcriptChars && Number.isSafeInteger(item.transcriptBytes) && item.transcriptBytes >= out.transcriptChars) out.transcriptBytes = item.transcriptBytes;
  if (!out.transcript && typeof item.transcribeError === 'string') out.transcribeError = item.transcribeError.slice(0, 60);
  return out;
}
// The whole transcript of a long recording stands beside it. The record holds only the beginning.
const transcriptFileOf = file => file.path + '.transcript.txt';
