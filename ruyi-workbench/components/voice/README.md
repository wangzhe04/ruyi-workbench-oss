# Voice component

Lines of dialogue to sound with word times (usually within 20 ms), offline, with the voices of Windows 10 and 11. An MCP server over stdio in plain Node (20 or later), no packages. User guide: `docs/architecture/ruyi-voice.md` and `ruyi-voice_EN.md` in the repository.

It ships with the workbench and is also the reference for a component that takes part in Ruyi HyperLink: the workbench knows nothing about it except `component.json`.

## Files

| File | Does |
|---|---|
| `component.json` | Registration and HyperLink declaration, `name` and, for the English interface, `nameEn`: which tool submits, asks and stops, where the files lie, which clock they use |
| `server.js` | The four tools and MCP |
| `lib/jobs.js` | Job folders, ids, claims, resuming, sealing, receipts |
| `lib/render.js` | One script to sound, words and mouth |
| `lib/text.js` | Checks, cleaning, languages, casting, markup |
| `lib/audio.js`, `lib/mouth.js`, `lib/subtitles.js` | Sound arithmetic, mouth shapes, captions |
| `lib/speech.js`, `speech.ps1` | The helper process and its client |
| `lib/guide.js` | Advice for the model, sent only when it asks (`voice_voices` with `help: true`) |

## What a component has to do for HyperLink

1. **Declare.** `hyperlink.tools` gives each tool a role: `submit`, `status`, `cancel` or `info`. Registered components write full paths. Components in this folder may write `"command": "node"` and a plain folder name for `studio`; the workbench puts their work into `<data folder>-components/<id>/` and passes that folder as `RUYI_COMPONENT_DATA`. Every component also states what it keeps, whether anything leaves the computer, which workbench it needs and its licences; see "Rules every component states" in `docs/architecture/ruyi-hyperlink-components_EN.md`. This one says `"storesText": true`: it keeps text of the user in the open and is therefore not offered while work-data encryption or privacy protection is on. It says `"sendsOut": false`, because it speaks with the voices of Windows on this computer and opens no connection. Its licences name no weights: the voices belong to Windows and are not part of it.
2. **Use the request key.** The workbench fills the argument named by `key` (`idempotencyKey`) and expects `id = first 32 hex digits of sha256("ruyi.hyperlink.v1/<component id>/<key>")`. It then knows the job even if the answer is lost. The same key with another request must be refused.
3. **Accept, then work.** Write down the request before answering. Answer `{ok:true, id, state:"running", stage, progress}`, or the finished result if it only takes a moment. A refusal that created no job says `{ok:false, executed:false, error}`.
4. **Publish at once.** Build the files in a side folder, then rename it. Nobody may see half a result.
5. **Seal and check.** Keep size and sha256 of every file. Compare them on every status call and answer `{ok:true, state:"failed", code:"….artifact_changed"}` if one differs. Report a passed `artifact_integrity` only after this comparison.
6. **Send the receipt.** `rlink: {schema, profile: <component id>, operation, artifacts: [{path, role, type, bytes, sha256, durationMs}], checks, timeline}`. Paths are relative to the studio: `jobs/<job id>/…`. Never put spoken text or prompts into it.
7. **Survive.** A job whose process is gone must go on, or end, when somebody asks for its id. Here a claim file with the next number decides which process works on it.

## Facts about the voices worth knowing

- SAPI opens both voice stores of Windows and writes words, phonemes and mouth positions with times on the clock of the samples into the `EVNT` chunk of the WAV file.
- Windows registers the Chinese voice Kangkang with the sound data of Yaoyao. SAPI therefore speaks with the wrong voice, WinRT with the right one. `speech.ps1` recognises such entries and uses WinRT, which reports words but no mouth shapes. Those are taken from a second voice that says the same words and moved word by word.
- All voices of Microsoft produce 16 kHz. The conversion of SAPI adds audible mirror tones, so `lib/audio.js` does it.
- Entities such as `&amp;` shift every reported position. The markup uses full-width characters instead.

## Tests

```
node --test dev-harness/unit/voice-component-parts.test.js      functions only
node --test dev-harness/unit/voice-component-server.test.js     the process, with a fake speech helper
node --test dev-harness/unit/voice-component-real.test.js       the voices of this computer, skips without any
node --test dev-harness/unit/voice-component-helper.test.js     restricted, missing and slow PowerShell
node --test dev-harness/unit/bundled-components.test.js         how the workbench finds it
node dev-harness/voice-hyperlink.e2e.js [--real]                the whole way through HyperLink
```

`RUYI_VOICE_STUDIO` sets another folder for the work, `RUYI_VOICE_HELPER` replaces PowerShell by a Node script. Licence: Apache-2.0, like the workbench.
