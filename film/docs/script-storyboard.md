# Rawi launch film: script, storyboard and beat map

4:00 exactly (240 s, 14,400 frames at 60 fps), 1920 by 1080. One Remotion timeline.
The grid is 120 beats a minute: one beat is 0.5 s (30 frames), one bar is 2 s (120 frames),
the film is 120 bars. Every scene change is on a bar line and every big landing is on a beat.

All on-screen text is English. Arabic appears only as Rawi's own captions, its name and its
heritage words, copied from the app, the glossary and the saved captions. No voiceover.
The only voices are Emirati speech clips and the app's own example voices, each labelled.

## The one thread

A thin thread runs through the whole film and never breaks. It lies flat in silence. Where a
voice speaks it opens the diamond of the Rawi mark, by the real loudness of the real audio, with
the app's own mapping (flat at -55 dBFS, fully open at -12 dBFS, 50 ms up, 250 ms down).
Between scenes the camera follows the thread, so most scene changes are a move along it.
The mark itself only changes its diamond angle, its scale and its opacity, in one flat colour.
The thread is a plain line and may travel, bend and weave.

| Scene | The thread is |
| --- | --- |
| 1 | a flat line on black, then the mark opening with a voice |
| 2 | the baseline of the two huge words, then the seam where the frame splits |
| 3 | the line that gathers the pieces and opens into the mark |
| 4 | the edge of the phone, then the underline of each headline |
| 5 | the underline of the heritage word, then the path the word flies along |
| 6 | the dotted wireframe, the weave of the Voice card, the first row of the QR code |
| 7 | the lines from one speaker to every phone |
| 8 | the rail the pills run on |
| 9 | the three bars of the chart |
| 10 | the line that ties the card, the poster and the phone |
| 11 | the mark folding flat, opening once more, and the last flat line |

## Beat map

| Scene | Time | Bars | Style | Ground | Pace |
| --- | --- | --- | --- | --- | --- |
| 1 Silence, then a voice | 0:00 to 0:08 | 1 to 4 | B | pure black | still, one voice |
| 2 The problem | 0:08 to 0:26 | 5 to 13 | A | pale sky, then navy inside the split | fast, a landing on every bar |
| 3 The reveal | 0:26 to 0:36 | 14 to 18 | B into C | the full Welcome gradient | one slow opening |
| 4 Listen | 0:36 to 1:16 | 19 to 38 | C, then B | calm pale sky | calm, the real take |
| 5 The words that carry the place | 1:16 to 1:38 | 39 to 49 | B | card blues into black | story |
| 6 A stall finds its customers | 1:38 to 2:10 | 50 to 65 | B | pale sky and white | story with a pay-off |
| 7 The Majlis | 2:10 to 2:40 | 66 to 80 | B | the stage ground, blue to lilac with woven bands | the widest move |
| 8 Everything else | 2:40 to 2:56 | 81 to 88 | A | blue, white and black in turn | the fastest part |
| 9 The proof | 2:56 to 3:24 | 89 to 102 | C | calm pale sky | slow, room to breathe |
| 10 Who gains | 3:24 to 3:42 | 103 to 111 | B | card blues, warm and quiet | quiet |
| 11 The end | 3:42 to 4:00 | 112 to 120 | C's ending | pale ground falling to black | silence |

Three speeds on purpose: fast (2, 8), story (1, 3, 5, 6, 7, 10), calm (4, 9, 11). Every fast part
is followed by a calm one: 2 by 3 and 4, 8 by 9. Dark and light alternate: 1 dark, 2 light,
3 dark to light, 4 light, 5 dark, 6 light, 7 mid blue, 8 mixed, 9 light, 10 dark, 11 light to black.

## Scene by scene

Times are film time. "Label" means small, readable text in a corner (28 px at 1080, solid colour).

### Scene 1. Silence, then a voice (0:00 to 0:08)

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 0:00 | Black. A white thread draws across the frame, left to right, and lies flat. A slow push in. | | true silence |
| 0:02 | A real Emirati voice starts. The diamond opens and closes with her loudness. | Label: "Real Emirati speech, from the Mixat dataset" | the voice alone (Mixat test clip 00994, from its first word) |
| 0:03.5 | Words arrive one by one from a soft blur, under the thread. | "Every place has a voice." | |
| 0:07 | The voice ends its phrase, the diamond folds flat, and the thread pulls the camera to the right. | | a low tone swells into the bar line |

### Scene 2. The problem (0:08 to 0:26)

Clip: Mixat test 00994. Checked on 19 Dec 2026: the human transcript in the dataset starts with
صياح, OpenAI's saved caption starts with صياع, Rawi's saved caption starts with صياح
(`apps/web/lib/study/captions.json`, and row 994 of the test split of `sqrk/mixat-tri`).
The English beside each word is the app's own saved translation of that caption: "Shouting" for
Rawi's line and "Loss" for OpenAI's line.

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 0:08 | Hard change to pale sky. Two lines slam in, huge, from the right. | "General speech AI" / "mishears it." | pulse starts, hit on the landing |
| 0:10 | The first word of the clip is heard again. The word fills the upper half, whole and joined. | صياح with the small label "Human transcript" | the voice says the one word |
| 0:12 | The second word lands under it. | صياع with the small label "OpenAI's model wrote". Label: "A chosen example, not typical accuracy." | low hit |
| 0:14 | The last letter of each word lights up, blue above and red below, through a mask on the whole joined word. The frame splits open along the thread between the two words, and light shards burst from the seam. | "One letter." | split sound |
| 0:16 | Inside the gap, on navy: the two meanings. | "A different word." then "Shouting" beside صياح and "Loss" beside صياع, with the small label "English from the app's translation of each caption" | |
| 0:20 | A huge number slams in from the right and lands on the bar line. Each character gets its own panel. | "Even OpenAI's model gets" / "17.7%" / "of words wrong" and under it "on the Mixat test set" | low hit |
| 0:25 | The panels break into pieces. | | one bar fill |

An Arabic word is never cut into letters and never letter spaced. Each word moves as one piece.

### Scene 3. The reveal (0:26 to 0:36)

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 0:26 | The pieces are pulled into one thread across the frame. Behind it the ground opens into the full Welcome gradient: pale cyan with light streaks, the violet fold with its sharp edge, navy into black, with grain and the fine grid on the fold. | | the first warm chord |
| 0:27 | The thread opens into the mark, as the app does it: 0 to 45 degrees in 720 ms, scale 0.86 to 1. | | the opening sound |
| 0:28 | The name, with the Arabic name beside it. | "Rawi" and راوي | |
| 0:30 | | "The storyteller." | |
| 0:32 | The tagline, exactly as on the app's Welcome screen. | "Al Dhafra's voices, understood." | |
| 0:35 | The mark folds flat. The thread travels down and draws the edge of a phone. | | |

### Scene 4. Listen, the heart of the film (0:36 to 1:16)

One phone on calm pale sky. Every screen in it is the real capture of the live app.

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 0:36 | The phone settles, showing the real Listen screen. Headline on the left, phone on the right. | "Someone speaks" / "Emirati." | calm, sparse music |
| 0:40 | A finger taps Start listening. From here the capture is one unbroken take. | Label, for the whole take: "Live app, one take, not sped up" and "Real Emirati speech, from the Mixat dataset" | the real voice, music ducked under it |
| 0:40 to 0:47 | The camera moves slowly to the mark at the top of the screen, which follows her voice. | | |
| about 0:47 | Arabic words arrive in the app, each sharpening from a blur. The camera drifts down to them. | "Rawi writes" / "it down." | |
| about 0:55 | The English appears under each line. The camera moves to it. | "And you" / "understand." | |
| 1:04 | The camera pulls back to the whole phone. The take ends at 1:06, 26 s after it began. | | |
| 1:06 | Fact one, with the thread as its underline. | "Our own speech model," / "fine-tuned on Emirati Arabic." | |
| 1:11 | Fact two. | "On any phone." / "Nothing to install." | |

The three headline times follow the take: each lands on the first beat after its event in the
real capture. If the best take is shorter or longer, the facts move, never the take's speed.

### Scene 5. The words that carry the place (1:16 to 1:38)

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 1:16 | A whip along the thread into a dark ground. The phone shows the app's example story. | "Some words carry" / "a whole place." Label: "Computer voice" | the example story's voice, the groove starts |
| 1:19 | In the caption, بشت lights up green. The camera pushes into it. | | a pluck |
| 1:21 | The word lifts off its line as one piece and opens into its word page: the meaning and its link to Al Dhafra, as the app shows them. | "138 heritage words," / "explained." | |
| 1:27 | The word flies along the thread into the Word passport in 700 ms and the stamp lands: down from 1.5 times its size, 12 degrees past its angle, squashed to 0.94, settled in 460 ms. | "Collect the ones" / "you hear." | the stamp |
| 1:32 | The passport with more words, then the phrase of the day on Home. | | |

### Scene 6. A stall finds its customers (1:38 to 2:10)

The label "Example. Not a real business. Computer voice." stays on screen for the whole scene.

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 1:38 | The thread draws a dotted wireframe of a phone screen. The wireframe fills in and becomes the real card maker, with the stall kind chosen and the WhatsApp number field in view. | "A family business has" / "one minute to talk." | weave ticks |
| 1:44 | The example stall's voice plays. The thread weaves the Voice card's pattern row by row while it speaks, and the real card stands there. | "Rawi turns it" / "into a card." | the example voice, ducked music |
| 1:52 | The card turns over in 600 ms. Its QR code draws itself square by square from one corner. | | ticks, one per group of squares |
| 1:57 | The poster slides out of a printer slot and stands up. | "Print it." / "Put it on the stall." | paper |
| 2:03 | A second phone frames the poster's code, and the card opens on it. The visitor reads the stall's words in English. | "Now every visitor" / "understands." | a lift in the music at bar 62 |

### Scene 7. The Majlis (2:10 to 2:40)

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 2:10 | The stage ground. One phone: the host's real screen, the mark following the speaker. | "One voice." Label: "Real Emirati speech, from the Mixat dataset" | the room's real voice |
| 2:16 | Threads run out from the speaker to one phone, then three, then the camera pulls far back over a whole room of small lights. | "A whole room" / "reads along." Label while the lights show: "Illustration" | the widest sound of the film |
| 2:24 | The camera dives back to three real phones, side by side, each showing the same line. | "English. Hindi. Urdu." | |
| 2:32 | The camera pulls back to the big screen on a wall, then to the printed room poster. | | |

No number of phones is ever printed. The three reader screens and the big screen are real
captures of one live room. The room of lights is a drawing and says so.

### Scene 8. Everything else (2:40 to 2:56)

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 2:40 to 2:47 | A wall of pills runs on the thread, rows in opposite directions. Every second one pill fills and its real screen snaps in beside it. | "Voice card", "Clip", "Stories", "Search", "Places", "Posters", "Phrase of the day" | a hit on beats 1 and 3 of every bar |
| 2:47 | Strips of screens snap together into one phone. | | |
| 2:49 | The phone turns once, and the whole app is in Arabic, mirrored, right to left. | | a whoosh |
| 2:51 | | "And it all works" / "in Arabic too." | a long tail into the next bar |

### Scene 9. The proof (2:56 to 3:24)

Every number is from `docs/benchmark.md`, table "Results under metric version 3".

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 2:56 | Calm pale ground. | "Words wrong, on real Emirati speech." / "Lower is better." | a pad and a slow pulse |
| 3:00 | Three threads pull across and stop at different lengths, shortest first. The numbers count up on the same curve. | "Mixat test set": "Rawi 11.9%", "The same model before our training 16.0%", "OpenAI's model 17.7%" | a low hit as each stops |
| 3:07 | The first group dims and moves up. Three more threads. | "Casablanca Emirati test set": "22.6%", "30.7%", "36.8%" | |
| 3:13 | | Label: "Never trained on these tests. Trained on other clips from the same two collections." | |
| 3:14 | | "Three people who speak Emirati Arabic" / "tried it on their own phones." | |
| 3:19 | | "All three got captions and English" / "for their own speech." | |

### Scene 10. Who gains (3:24 to 3:42)

Three portraits made only of Rawi's own shapes, light and screens. No people.

| Time | Picture | Text |
| --- | --- | --- |
| 3:24 | A storyteller's Voice card, turning slowly in soft light. | "The storyteller" / "is heard." |
| 3:29 | The stall's printed poster. | "The stall" / "is understood." |
| 3:34 | A visitor's phone with English under the Arabic. | "The visitor" / "belongs." |
| 3:39 | The thread ties the three in one frame, then lifts. | |

### Scene 11. The end (3:42 to 4:00)

| Time | Picture | Text | Sound |
| --- | --- | --- | --- |
| 3:42 | The pale ground falls to black. The mark folds into a flat thread, then opens one last time. | | the music falls away |
| 3:46 | The name and the tagline. A large QR code on a white tile, with the address in plain text beside it. Nothing moves near the code. | "Rawi" / "Al Dhafra's voices, understood." / "rawi-captions.vercel.app" | the last note dies by 3:56 |
| 3:46 to 3:57 | Held still, 11 s. | Small: "TATWEER Hackathon, Track 2: Community" / "Emirati speech: Mixat, by Maryam Khalifa Al Ali and Hanan Aldarmaki, CC BY-NC-SA 4.0" / "Music and sound: original" | |
| 3:58 | Everything but the thread fades. | | true silence |
| 3:59 | The flat thread. | | true silence |

## Honesty rules the cut must keep

1. Every app screen is a real capture of https://rawi-captions.vercel.app in its phone layout, or is
   drawn from the app's own geometry with the same real content (the mark, the woven pattern, a QR
   code with the same content). Around a screen: camera, depth, light, the thread. Inside it: nothing.
2. The Listen take is one unbroken real time capture from the live site with the real speech model,
   labelled "Live app, one take, not sped up". Nowhere else is a shortened wait called real time.
3. Every voice is labelled: "Real Emirati speech, from the Mixat dataset" or "Computer voice".
   A Mixat clip is a chosen example, and the film says so once, in scene 2.
4. Only the numbers of `docs/benchmark.md`. No invented users, quotes, downloads, partners or stalls.
5. The testers are "three people who speak Emirati Arabic". No names, no faces, no Majlis claim.
6. The example stall card says on screen: "Example. Not a real business. Computer voice."
7. The film says what Rawi is made for. It never says Rawi is used in Liwa or by a festival.
8. The woven pattern is inspired by Al Sadu and is never called Sadu.
9. No key, token, email address or private link is ever on screen.

## Choices made without asking (Parth is away)

| Choice | Why |
| --- | --- |
| Scene 1 uses the first seconds of clip 00994, the same clip scene 2 is about. | The viewer hears the word before seeing how it was misheard. |
| The frame in scene 2 splits between the two words, and the different letter is tinted through a mask. | An Arabic word must never be cut into letters. |
| The wrong letter is red (the app's own error colour) and the right one blue. Green is kept for heritage words only. | Green must always mean a heritage word. |
| "17.7%" is set as a number with a percent sign. | It reads faster at this size. The number is unchanged. |
| Scene 9 adds one small line: "Trained on other clips from the same two collections." | `docs/benchmark.md` says so, and without it "Never trained on these tests" could be read as more than it is. |
| The room of lights in scene 7 carries the small label "Illustration". | The brief says it is a drawing. The label makes sure nobody counts phones. |
| The music is composed in code on the grid, not licensed. | Exact timing and a clean licence. Nobody here can hear it, so Parth must listen to v1. |
| The QR code at the end is dark on a white tile. | Light on dark codes fail on some phone cameras. |
