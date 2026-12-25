'use strict';

import { el } from './util.js';
import { t } from './i18n.js';

// 当前模型看不了图时,图里的字是谁读的(服务端 04 pictureWords)。以前一个字都不说,Windows 读错的数字看着像真的。
const PICTURE_WORDS = Object.freeze({
  'scan-text': ['chat.pictureWords.component', 'chat.pictureWords.componentHelp'], windows: ['chat.pictureWords.windows', 'chat.pictureWords.windowsHelp'],
  empty: ['chat.pictureWords.empty', 'chat.pictureWords.emptyHelp'], nobody: ['chat.pictureWords.nobody', 'chat.pictureWords.nobodyHelp'],
});

// 附件上的一小句话:图里的字是谁读的。两处托盘(工作台、管家)共用;没有这回事时是 null。
export function pictureWordsNote(file) {
  if (!Object.hasOwn(PICTURE_WORDS, file.ocrBy || '')) return null;
  const words = el('span', 'muted', t(PICTURE_WORDS[file.ocrBy][0]));
  words.title = t(PICTURE_WORDS[file.ocrBy][1]);
  return words;
}
