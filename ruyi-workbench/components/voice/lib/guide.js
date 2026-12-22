'use strict';
// What a model should know before it writes lines. It is sent only when asked for (voice_voices with help), so it costs
// nothing in a thread that does not speak.
module.exports = {
  lines: [
    'One thought per line, written as people talk. Under 25 Chinese characters or 15 English words sounds best.',
    'Punctuation is the direction: a comma is a breath, …… hesitates, ？ rises. A line of only …… is a silence.',
    'Write numbers, units and short forms the way they are said.',
    'Give each character a speaker name. Cast in speakers, for example {"Ana":{"voice":"female"},"Bo":{"voice":"male","rate":0.95}}.',
    'These voices have no moods. Acting comes from words, pauses and the body. rate 0.9 is calm or tired, 1.15 excited. pitch 1 to 2 semitones at most.',
    'emphasis: at most one word per line, the one that carries the meaning.',
    'pauseAfterMs: 100 to 150 for a quick reply, 400 is normal, 800 to 1200 for a beat that matters.',
    'Check warnings and listen before animating. Changing a line moves everything after it.'
  ],
  gestures: [
    'Voice first, then the body. Plan gestures from the word times in the result: 12:door@4020-4550 is cue 12, from 4020 to 4550 ms.',
    'One gesture per sentence is enough. Choose words that point (you, there, this), count, contrast or refuse. Stay still on the rest.',
    'The stroke lands on the start of the word or up to 100 ms before it, never after. Raise the hand 300 to 600 ms earlier, hold to the end of the phrase, lower it in the pause.',
    'Breathe in during the 200 ms before a line. Blink at the end of phrases. A small nod marks the stressed word. The listener looks at the speaker about 200 ms after the first word and reacts.',
    'With HyperLink: hyperlink_select puts the voice on a track, layers [{"lane":"voice","ref":"<ref of type audio.speech>","atMs":0}]. Then hyperlink action=suggest with this track, its revision and suggestion {"mode":"dialogue","cueLayer":0,"beats":[{"cueIndex":3,"edge":"start","action":"stop-hand","hand":"left"},{"cueIndex":12,"edge":"start","action":"point","hand":"right"}]} drafts the motion phases: 2 to 8 beats, each 1 to 10 s, 30 s in all.',
    'For takes that exist, add them as layers and use suggestion {"mode":"anchors","cueLayer":0,"toleranceMs":40,"anchors":[{"motionIndex":1,"sourceFrame":20,"cueIndex":3,"edge":"start"},{"motionIndex":1,"sourceFrame":45,"cueIndex":12,"edge":"start"}]}: 2 to 24 anchors, sourceFrame is the frame of the stroke.',
    'mouth.json has the mouth shapes with ARKit and Oculus names, on the same clock.'
  ]
};
