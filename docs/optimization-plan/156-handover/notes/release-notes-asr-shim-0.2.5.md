**English version below.**

# 本地语音识别（Qwen3-ASR）0.2.5

长录音转成的文字现在更通顺，错字更少。

把一段长录音交给如意，对它说：「把这段录音转成文字。」

## 改了什么

长录音要分成几段来识别。以前每 28 秒切一刀，常常切在半句话中间。那里会多出一个句号，有时还丢字。现在切在 10 到 28 秒之间最长的停顿处，多半是一句话说完的地方。

很长的录音（大约 45 分钟以上）也保留时间记录，也就是哪段文字在录音的什么时候。这时记录会粗一些，文字不受影响。

## 测过什么

用的是电脑合成的语音，有的很吵，有的几乎不停顿。

| 识别模型 | 录音 | 切在半句话中间 | 认错、漏掉或多出的字词 |
|---|---|---|---|
| 较小的（0.6B） | 八段，共 25 分钟 | 以前 51 处里 31 处，现在 61 处里 0 处 | 5870 个里，以前 43 个，现在 19 个 |
| 较大的（1.7B） | 其中四段 | 以前 25 处里 13 处，现在 32 处里 0 处 | 2762 个里，以前 6 个，现在 1 个 |

## 还做不到的

- **切在逗号处时，逗号仍会变成句号。** 上面 61 处里有 17 处这样。
- 说话的人十几秒不停顿，或者杂音和说话一样响时，仍可能切在词的中间。
- 在如意里用麦克风说话，本来就按停顿分段，多半不受这次改动影响。

## 没有测过

- 真人的长录音，包括真实的会议。只用电脑合成的语音量过。

---

# Local speech recognition (Qwen3-ASR) 0.2.5

Text from long recordings now reads better and has fewer mistakes.

Give Ruyi a long recording and say: "Turn this recording into text."

## What changed

A long recording is recognised in pieces. Before, it was cut every 28 seconds, often in the middle of a sentence. There an extra full stop appeared, and sometimes a character was lost. Now it is cut at the longest pause between 10 and 28 seconds, mostly where a sentence ends.

Very long recordings (from about 45 minutes) also keep their time marks, which say at what time in the recording each part of the text was spoken. These marks are then less exact. The text is not affected.

## What was tested

The speech was made by a computer (synthetic speech). Some of it was noisy, and some had almost no pauses.

| Recognition model | Recordings | Cuts in the middle of a clause (part of a sentence) | Characters or words wrong, missing or extra |
|---|---|---|---|
| Smaller (0.6B) | eight, 25 minutes in all | 31 of 51 before, 0 of 61 now | of 5,870: 43 before, 19 now |
| Larger (1.7B) | four of them | 13 of 25 before, 0 of 32 now | of 2,762: 6 before, 1 now |

## What it still cannot do

- **Where a cut falls on a comma, the comma still becomes a full stop.** This happened at 17 of the 61 cuts above.
- If somebody speaks for more than ten seconds or so without a pause, or the noise is as loud as the speech, a cut can still fall into a word.
- When you speak into the microphone in Ruyi, the speech is already split at pauses, so this change mostly does not affect it.

## Not tested

- Long recordings of real people, including real meetings. The measurements used only synthetic speech.
