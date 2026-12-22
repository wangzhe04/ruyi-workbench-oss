# Mouth track: `ruyi.voice.mouth.v1`

> 本页是给开发者的格式说明：本地配音组件写出的 `mouth.json` 怎样读。使用方法见[本地配音](ruyi-voice.md)。

`mouth.json` tells which shape a mouth has at every moment of a sound file. The [voice component](ruyi-voice_EN.md) writes it beside `speech.wav`. In a HyperLink receipt it is the artifact with `type: "voice.mouth"`, `role: "mouth"`. All times are whole milliseconds on the clock of the sound.

```jsonc
{ "schema": "ruyi.voice.mouth.v1", "unit": "ms", "durationMs": 4473,
  "audio":  { "file": "speech.wav", "sha256": "…" },     // the sound these keys belong to. Compare the digest before use
  "source": "windows",                                   // "windows": reported by the voice. "loudness": only estimated
  "fields": ["startMs", "endMs", "shape", "strength"],
  "keys":   [[0,60,"rest",0], [60,87,"tip",0.62], [88,235,"wide",0.8], [235,415,"open",0.86], …],
  "shapes": { "open": { "sounds": "a", "oculus": "aa", "letter": "D", "arkit": { "jawOpen": 0.6, "mouthLowerDownLeft": 0.3, … } }, … } }
```

* The keys are sorted and cover `0` to `durationMs` without a gap. `endMs` is exclusive.
* `strength` (0 to 1) says how clearly the shape is made: soft speech opens the mouth less. `closed` and `bite` are always 1, `rest` is 0.
* `shapes` is the complete table, so a reader needs nothing but this file. Unknown shapes: use the neighbouring key. Unknown fields: ignore them.
* Every speaker is in the same track. `timings.json` has the lines with `speaker`, `startMs` and `endMs`: give each face only the keys inside its own lines and `rest` elsewhere.

| Shape | Sounds | Oculus / OVR | Drawing | Main ARKit blendshapes at strength 1 |
|---|---|---|---|---|
| `rest` | silence | `sil` | X | none |
| `closed` | p b m | `PP` | A | mouthPress 0.4, mouthRollLower 0.25, mouthRollUpper 0.2 |
| `bite` | f v | `FF` | G | mouthRollLower 0.45, mouthUpperUp 0.25, jawOpen 0.06 |
| `tongue` | th | `TH` | H | tongueOut 0.25, mouthLowerDown 0.2, jawOpen 0.15 |
| `tip` | t d n l | `DD` (also use it for `nn`) | B | mouthLowerDown 0.25, jawOpen 0.14 |
| `back` | k g ng h | `kk` | B | jawOpen 0.2, mouthLowerDown 0.2 |
| `push` | sh ch j zh q x | `CH` | B | mouthFunnel 0.5, mouthPucker 0.2, jawOpen 0.1 |
| `narrow` | s z c | `SS` | B | mouthStretch 0.3, mouthLowerDown 0.3, jawOpen 0.04 |
| `curl` | r er | `RR` | B | mouthFunnel 0.3, mouthPucker 0.25, jawOpen 0.15 |
| `open` | a | `aa` | D | jawOpen 0.6, mouthLowerDown 0.3 |
| `mid` | e, short a and u | `E` | C | jawOpen 0.33, mouthLowerDown 0.3 |
| `wide` | i, y | `ih` | B | mouthSmile 0.3, mouthStretch 0.25, jawOpen 0.16 |
| `round` | o | `oh` | E | mouthFunnel 0.55, jawOpen 0.38 |
| `pucker` | u, w, ü | `ou` | F | mouthPucker 0.75, mouthFunnel 0.2, jawOpen 0.14 |

`mouthPress`, `mouthUpperUp`, `mouthLowerDown`, `mouthStretch` and `mouthSmile` stand for the Left and Right pair. *Drawing* is the letter in the nine-shape sets of 2D tools.

## From keys to frames

Do not switch shapes from one frame to the next. For the time `t` of a frame:

1. The weight of a key rises over 60 ms around `startMs` and falls over 60 ms around `endMs` (linear, half before and half after the edge), times `strength`.
2. If the weights of all shapes add up to more than 1, divide them by the sum. The rest up to 1 is `rest`.
3. A `closed` or `bite` that lies between two frames would disappear. Give the frame nearest to its middle this shape alone. Viewers forgive a wrong vowel, not lips that stay open on "m".
4. Face curve = sum of `weight × arkit[name]` over the shapes. Scale `jawOpen` for the character: 1.2 for a cartoon, 0.8 for a quiet film face.

`sample(track, fps)` in `ruyi-workbench/components/voice/lib/mouth.js` does steps 1 to 3 and is covered by tests. For 30 fps motion, frame `n` is `t = n × 1000 / 30`. Do not add up rounded frame times.

The lips move slightly before the sound. That is right, and `timings.json` accounts for it: after a pause a *word* starts where it can be heard, the *mouth* a few milliseconds earlier.
