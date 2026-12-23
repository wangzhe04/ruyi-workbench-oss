# Local voice

[中文](ruyi-voice.md) · **English**

Ruyi 3.1 comes with a voice component. It speaks lines with the voices that Windows already has: completely offline, no model to download, no graphics card. It reports when every word starts and ends, usually within 20 ms, so you can write the dialogue first and then let a character raise a hand, turn or move the lips on exactly the right word.

## Just ask

> Mia and Ben stand next to a car. Mia: "Good evening, please close the door." Ben: "All right, let's go!" Speak these two lines and stress "go".

> Make Ben slower and leave half a second more between the lines.

> Let Ben point when he says "go".

Ruyi tells you which voice was used, and when every line and word starts and ends. A take needs a second or two, so try again as often as you like.

## What you can change

| You want | Say |
|---|---|
| Who speaks | Give each line a character name. Every character gets a different voice, a man and a woman first. You can also ask for "Zira" or "a male voice" |
| Speed, pitch, volume | Speed 0.5 to 2 times, pitch 5 semitones up or down, volume 0 to 1 |
| Pauses | 0.4 s between lines unless you say otherwise. A line with only "……" is a silence |
| Stress | Name the word. One per line works best |
| Two languages in one line | One or two English words in a Chinese sentence keep the same voice. A whole English passage gets an English voice |

These voices have no moods. Feeling comes from the words, the pauses and the movement.

One request takes up to 100 lines, 20,000 characters and 20 minutes of sound. Tags such as `<break>` and emoji are not read aloud.

## What you get

| File | Content |
|---|---|
| `speech.wav` | All lines, 48 kHz, 16 bit, mono, every voice equally loud |
| `line-001.wav` … | One file per line, exactly that piece of the whole. A single line is `speech.wav` itself |
| `subtitles.srt`, `subtitles.vtt` | Subtitles, long lines are split |
| `mouth.json` | Mouth shapes with tables for ARKit and Oculus, see the [format](ruyi-voice-mouth.md) |
| `timings.json` | Start and end of every line and word in milliseconds |

The files are beside the data folder of the workbench in `<data folder>-components/voice/studio/jobs/<job>/out/`, by default `.ruyi-workbench-components` in your user folder. Ask Ruyi to copy them into your project. A voice belongs to the project it was made for: threads of other projects can neither read nor find it with the file tools. Commands follow their own permission. Old jobs are not deleted by themselves. The storage page shows how much they use. Delete their folders when you no longer need them; a minute of sound takes about 11 MB.

The text of your lines is in these folders, and it is not encrypted. Ruyi therefore does not offer the local voice while work-data encryption or privacy protection is on. The settings page says why, and it comes back when you turn them off.

Voices that are finished stay yours. After you switch the component off, turn on privacy protection or rename the project folder, the thread that made them can still play and copy them. A new thread in the renamed folder does not know old voices. Use "Open folder" in the row "Local voice" under Settings → Tools & integrations → Add-on components then; the storage page has the same button. With work-data encryption on, Ruyi cannot read its records of finished work, so use the button, too.

The word times come from the speech engine. Words after a pause are corrected by the actual sound. Every result carries a `word_times` check that says how far the sound and the times are apart if they do not match.

A take also appears in the HyperLink records of the project. You can compare takes, choose one, put it on a timeline and line it up with motion. Every word is a sync point there, finer than the segments of speech recognition. The [motion workflow](ruyi-hyperlink-motion-workflow_EN.md) shows how. The project records hold times and checksums only, never the spoken text.

## More voices

Ask Ruyi which voices there are. An English Windows usually has David and Zira.

To add one: Windows Settings → Time & language → Speech → Manage voices → Add voices, choose the language, done. Installing needs the internet once, after that the voice works offline. If a language has no voice, Ruyi tells you what to install and does not produce a broken file.

The natural voices of Narrator are reserved for Narrator. Windows does not offer them to other programs.

## Questions

- **It says there is no voice.** Reduced editions of Windows can lack speech. Add a voice as described above. On managed computers a restriction on PowerShell also makes the voices unavailable. Ruyi says so, and an administrator has to allow it.
- **Some words were not spoken.** The warning names the line and the characters. Usually the voice does not know that script. Choose a voice of that language. A foreign letter or word inside a sentence, such as π, does not stop the rest of the script.
- **The first time is slow.** On a busy computer Windows speech can need half a minute to start. Ruyi says that it is still starting. Try again a moment later.
- **The workbench was closed in the middle of a job.** Open it again and ask Ruyi to go on with that job. It finishes the work.
- **I do not want it.** Settings → Tools & integrations → Add-on components, switch off "Local voice". Its program ends right away.

## For developers

The component lives in `ruyi-workbench/components/voice/`. It is a Node program without dependencies, written from the HyperLink [module contract](ruyi-hyperlink-core-modules.md), and a model for connecting a component of your own, see its [notes](../../ruyi-workbench/components/voice/README.md).
