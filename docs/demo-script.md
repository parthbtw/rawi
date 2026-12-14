# Demo script

The stage script for Liwa. If Rawi reaches the top 10, Parth presents it in
person on Saturday 26 December 2026, in a public hall with local people and
up to 30 family business stalls. The slot is three minutes.

Every step runs on the live app, https://rawi-captions.vercel.app. The
Majlis, the Voice card and Results reach it when Parth merges them after the
people test. Rehearse there and never on a preview: a preview cannot start
a Majlis.

Three rules hold for every word said on stage:

- Show only what the live app really does. Nothing is mocked up.
- Use only the numbers in `docs/benchmark.md`. They are the same numbers the
  Results screen shows. Say no other figure, and round none of them up.
- Name nobody who has not agreed to be named, and quote nobody. Anything made
  with a computer voice is called a computer voice.

## The plan in one paragraph

The hall reads along. Everyone joins a Majlis on their own phone, a speaker
talks in Emirati Arabic, and each line appears on the big screen in Arabic
and on every phone with English, Hindi or Urdu under it. If the live part
cannot start, the same Majlis plays a recorded clip instead. That clip is
the backup, and it does not need the speech model. Then a Voice card for the
stalls, then the proof.

## What is on stage

| Device | What it does | Where |
| --- | --- | --- |
| Host phone | Starts the Majlis. Its host page holds the microphone, the recorded clip and the questions, and plays the clip aloud. | In Parth's hand, close to the speaker. Connected to the hall's sound, by cable or Bluetooth, if the hall has a sound system, so the hall can hear the clip. |
| Stage laptop | Three browser tabs, in this order: 1. the big screen of the Majlis, 2. the example Voice card, 3. Results. | Connected to the projector and to power. |

## Before the day

1. One week before, and again the day before, open
   https://supabase.com/dashboard and check that the project `rawi` is
   active. Supabase pauses a free project after a week of low activity, and
   sends an email first. If it is paused, open it and click **Resume
   project**.
2. Choose the backup clip: a recording in Emirati Arabic that may be played
   in public, from a speaker who agreed to that. The host page takes an
   audio file of at most 5 minutes and 25 MB.
3. The day before, prepare the clip on the host phone:
   1. Wake the speech model as in `docs/people-test-checklist.md`, section
      "Ten minutes before each session", steps 1 and 2. Preparing a clip
      writes its captions with the speech model once.
   2. On the host phone open `https://rawi-captions.vercel.app/majlis/new`
      (the **Start a Majlis** page) and tap **Start the Majlis**.
   3. Under **Captions from**, choose **Recorded clip**, tap **Prepare a
      clip** and choose the file.
   4. Wait until the page says **Translations ready for** a number **of** the
      same number **lines**. The clip is now kept in this phone's browser.
      Tap **End the Majlis**. The clip stays.
   5. If the page says **This browser cannot keep the clip**, the clip is
      lost when the page closes. Then prepare it again on the day, after the
      speech model is awake.
   6. Turn the warm workflow off again (same page, **warm** set to `off`).
4. Rehearse the whole script once with the same two devices, the clip
   included, and time it.

## On the day, 15 minutes before

1. Wake the speech model and keep it awake: `docs/people-test-checklist.md`,
   section "Ten minutes before each session", steps 1 and 2. It costs about
   0.90 US dollars an hour, so turn it off after the talk.
2. On the host phone, stop the screen from locking during the talk: on an
   iPhone, **Settings**, **Display & Brightness**, **Auto-Lock**, **Never**.
   Set it back afterwards.
3. On the host phone, start a practice Majlis: open
   `https://rawi-captions.vercel.app/majlis/new` and tap **Start the
   Majlis**. Choose **Microphone**, tap **Start listening**, say one sentence
   close to the phone and wait for its caption. Tap **Stop listening**, then
   **End the Majlis**. This way the show room starts empty.
4. Start the show Majlis on the host phone the same way. Under **Line
   under the Arabic on the big screen**, choose English. Tap **Start the
   Majlis**.
5. Under **Captions from**, choose **Recorded clip**. The kept clip appears
   and its translations are prepared for this room. Wait until it says
   **Translations ready for** all lines. Then choose **Microphone** again.
6. Tap **Copy the big screen link** and send the link to the stage laptop,
   for example in a message to yourself. Open it there as tab 1.
7. On the stage laptop open tab 2,
   `https://rawi-captions.vercel.app/card/example-heritage-2`, and tab 3,
   `https://rawi-captions.vercel.app/results`. Go back to tab 1.
8. Make the browser full screen: **F11** on Windows, **Control+Command+F**
   on a Mac. **Control+Tab** moves to the next tab on both.
9. Check that the big screen shows the code, the QR code and **No phones
   yet**.

## The script

The times are where each part starts. The lines to say are in quotes. They
are about 350 words, which take about two and a quarter minutes at an easy
pace. The speaker takes 30 seconds and the joining about 15. That fills the
three minutes, so rehearse with a timer. If it runs long, drop the second
Voice card line first.

### 0:00 Open

Stage laptop on tab 1, the big screen with the code.

> "Good evening. Rawi means storyteller. General speech AI mishears
> Emirati Arabic. Rawi is a speech model fine-tuned on Emirati speech,
> inside an app that lets everyone in this hall read along, in their own
> language."

### 0:15 Everyone joins

> "Take out your phone. Point the camera at this QR code, or go to the
> address on the screen and type the six digits. No app and no account.
> Then choose English, Hindi or Urdu, or Arabic only."

Wait until the big screen counts phones reading.

### 0:40 Live captions

> "Now someone will speak in Emirati Arabic for about thirty seconds. Watch
> the screen."

Hold the host phone a hand's width from the speaker's mouth and tap **Start
listening**. The host page says **Listening**, and **Hearing speech** while
the speaker talks. Give the speaker's name only if they agreed to it. Let
them speak for about 30 seconds, then tap **Stop listening**.

> "Each line arrives a moment after it is said: Arabic and English on the
> big screen, and your language on your phone. Heritage words light up. Tap
> one to see what it means in Al Dhafra. Your phone keeps every heritage
> word you hear in its Word passport."

The backup. Use it when the host page still says **Waking the speech
model** a few seconds after **Start listening**, when it says **The speech
model cannot be reached**, or when no line has appeared 15 seconds after the
speaker began. Under **Captions from**, choose **Recorded clip** and tap
**Play the clip**. The microphone stops by itself.

> "Let me play a recording instead, so you can see the same thing."

The words after the clip are the same as above.

### 1:35 Voice card

**Control+Tab** to tab 2, the example card.

> "For the stalls in this hall: a Voice card. A stall owner records up to a
> minute about their craft, checks the words, adds a name, a place and a
> WhatsApp number if they want, agrees, and publishes. It works in Arabic.
> This one is an example, made with computer voices. Its pattern is woven
> from the recording, inspired by Al Sadu weaving."

Click **Show the QR code**.

> "Turned over, it is a QR code for the stall: a visitor hears the owner's
> own voice and reads the story in Arabic and English."

### 2:10 The proof

**Control+Tab** to tab 3, Results.

> "Does it hear better? Rawi is Cohere Transcribe 2.0, the best general
> model we tested, fine-tuned on Emirati speech. We scored both on two
> public test sets of real Emirati speech that Rawi never trained on. On
> Casablanca's Emirati test, the general model makes 30.7 word errors in
> every 100 words. Rawi makes 22.6. On Mixat, 16.0 against 11.9. On
> heritage words spoken by computer voices, Rawi wrote 181 of 191, against
> 134. One number is worse: on Mixat's second reference, which spells
> English words in Arabic letters, Rawi's character error rate is 9.2
> against 8.4, because it writes most English words in Latin letters. Every
> number is on the Results screen."

Only once the listener study has run: add one sentence with its result,
exactly as the Results screen states it.

### 2:50 Close

**Control+Tab** to tab 1.

> "Rawi: Al Dhafra's voices, understood. Thank you. Stall owners, come and
> make your Voice card after this."

## Where the numbers come from

Every number above is in `docs/benchmark.md`:

| Said on stage | Row in `docs/benchmark.md` |
| --- | --- |
| 30.7 and 22.6 | "Results under metric version 3", Casablanca Emirati test, WER %, Cohere Transcribe 2.0 and Rawi fine-tuned |
| 16.0 and 11.9 | The same table, Mixat test |
| 181 of 191 and 134 | The same table, heritage test, distinctive heritage terms |
| 9.2 against 8.4 | The same section, the rows against Mixat's second reference (transliteration), CER % |

The word error rates are the ones with "and" joined, the fair comparison
that the rule for keeping the model uses.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The host page still says **Waking the speech model** a few seconds after **Start listening**. | Switch to **Recorded clip** and tap **Play the clip**. |
| No line 15 seconds after the speaker began. | Switch to **Recorded clip** and tap **Play the clip**. |
| Phones in the hall cannot join. | Carry on. The big screen shows every line. |
| The big screen does not load. | On the stage laptop open `https://rawi-captions.vercel.app/home` and click the first story under Stories. It plays at once with captions and English and never wakes the speech model. |
| The host page says lines go out in Arabic only. | Carry on. The Arabic always arrives. The spending limit or the translation service held back the rest. |
| Results does not load. | Say the numbers in this script. They are the same. |

## If someone asks

Short answers that are true. Keep to them.

- **Was Rawi trained on the test sets?** No. The two test splits were never
  used to train, tune or choose a model. Rawi was scored on them once, on 13
  December 2026, as a go or no-go check. It did train on other clips of the
  same two collections, so the result shows a gain on speech of that kind.
- **Is the heritage result from real people?** No. The heritage test set is
  synthetic speech, written for this project and voiced by text to speech,
  and not checked by a native speaker. Rawi also trained on other synthetic
  heritage clips from the same service. It shows that Rawi learned to write
  these words, not that it hears them better from people.
- **Where does it go wrong?** Besides the weaker number above, a very faint
  sentence right before a loud one can be missed, and speech no louder than
  the room can lose its end, or be dropped, after a pause of five seconds or
  more. Both are in `docs/benchmark.md` under "Known limits".
- **Can I download the model?** No. Rawi was trained on Casablanca, whose
  licence (CC BY-NC-ND 4.0) does not allow sharing adapted material. Whether
  a model counts as that is not settled, so the fine-tuned weights stay
  private.
- **What happens to my voice?** The speech model turns the sound into text
  and does not save the sound. The Majlis server receives only the lines of
  text, has them translated, and deletes them after 24 hours unless the host
  keeps them. A Voice card is saved only after the speaker agrees, and the
  speaker gets a private link that deletes the card and the recording.
- **Which languages?** The captions are Arabic. In a Majlis each phone reads
  English, Hindi or Urdu under them. Saved stories and clips have English
  lines.
