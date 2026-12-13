# People test checklist

One page for the Milestone 3 test: two people, Monday 14 and Tuesday 15
December 2026. For each person, record three things: could they play a
clip, could they follow the English lines, and could they open a heritage
term.

The address for testers: https://rawi-captions.vercel.app/clip

## Ten minutes before each session

The speech model sleeps when nobody uses it. Waking it usually takes about
30 seconds, but it has taken over 4 minutes, and the page then shows a
failure. So keep it awake for the session:

1. Open https://github.com/parthbtw/rawi/actions/workflows/asr-warm.yml
   and sign in to GitHub.
2. Click **Run workflow**. Leave **warm** on `on` and **target** on `live`.
   Click the green **Run workflow** button. Wait for the green tick, about
   one minute.
3. Open the address for testers on your own phone.
4. Tap the first sample clip, **A wedding, lunch and the fish market**, and
   wait for the captions. If a message in a box appears, wait one minute
   and tap **Try again**. It gives three captions, each with one
   underlined word.
5. Scroll to the small text under the captions. **Captions by model** must
   show the fine-tuned model, `parthbtw/rawi-emirati-asr`, which runs on
   the live service since 13 December 2026. If it shows `stub`, stop: the
   captions are placeholders, and the test does not count. If it shows any
   other name, note it in the table and tell the web app thread.
6. Check that each caption has an English line under it and that at least
   one word is underlined.
7. Have the tester use their own phone if they can. Any recent iPhone or
   Android phone works. Sound on, or headphones.

A warm speech model costs about 0.90 US dollars an hour. When the session
is over, run the same workflow again with **warm** set to `off`.

## About the sample clips

The first clip is synthetic speech and holds the heritage terms. The four
clips marked **Real speech, from Mixat** are chosen examples where general
speech models go wrong, not a sample of typical accuracy. If a tester asks
how accurate the captions are in general, say that these clips do not
answer that; the benchmark does.

## What to say

Read each task aloud once. Do not point at the screen or explain the page.
If the tester is stuck for more than one minute, mark the task **No**, then
help them so the next task can run.

1. "Please open this page." Give them the address, or let them scan it from
   your screen.
2. **Task 1, play a clip.** "Pick one of the sample clips and play it."
   Yes means: captions appeared and they heard the clip, without help.
3. **Task 2, follow the English.** "Play it again and read along. Then tell
   me in your own words what the speaker talked about."
   Yes means: they retell the main point of at least two lines.
4. **Task 3, open a heritage term.** "Some words are special to Al Dhafra.
   Find one and tell me what it means."
   Yes means: they opened an explanation and can say what the word means.
   Only the clip **A wedding, lunch and the fish market** has such words.
   If the tester played another clip, first say: "Now play the first clip,
   about the wedding."
5. "Was anything confusing or slow?" Write their words down as they say
   them.

## What to record

Use a nickname or a number, not a full name. Ask first: "May I note down
your answers for my project?" If they say no, do not record anything.

| | Person 1 | Person 2 |
| --- | --- | --- |
| Nickname or number | | |
| Date and time | | |
| Phone and browser (for example iPhone 15, Safari) | | |
| Reads Arabic? (yes, a little, no) | | |
| Clip they played | | |
| Model ID shown under the captions | | |
| Task 1: played a clip (Yes or No) | | |
| Task 2: followed the English lines (Yes or No) | | |
| Task 3: opened a heritage term (Yes or No) | | |
| Which term they opened | | |
| Seconds from tapping the clip to the first caption | | |
| What went wrong, in their words | | |

## If something breaks

1. Take a screenshot of the page, including any message in a box.
2. Note the time and what the tester tapped just before.
3. Try once more on your own phone with the same clip.
4. Send the screenshot, the time and the note to the web app thread.

Common messages and what they mean:

- "The speech service took too long" or "could not be reached. It may
  still be waking up": wait one minute and tap **Try again**. If it
  happens twice, check that the warm workflow above shows a green tick.
- "Speech model: no answer yet" under the page title: wait one minute and
  tap **Check again**.
- "English lines are missing": the captions are still valid. Note it and
  carry on with Task 1 and Task 3.
- The same message a second time: check the phone's connection, then tell
  the web app thread.

## If a tester records their own clip

The tasks above use the sample clips. If a tester also wants to upload a
recording of their own voice, four habits give better captions:

1. Start speaking within a few seconds of pressing record.
2. Do not leave long silences inside the clip.
3. Keep the voice at an even loudness from sentence to sentence.
4. Record in a quiet place and hold the phone close, so the voice is
   clearly louder than the room.

The first two come from version 0, which sometimes timed the first
captions too early after a long silence. The speech service that went
live with the fine-tuned model on 13 December 2026 guards against that,
and the habits still give cleaner clips. The third is a caution, not a
known fault of the live model: in a rehearsal on 12 December 2026 a trial
checkpoint of the fine-tuned model wrote a very faint sentence right
before a loud one wrongly or left it out. In the rehearsal of
13 December 2026 the model that is live wrote the faint sentence of the
same generated clips as well as version 0 did. The fourth is a known
limit of the live speech service since 13 December 2026: it shortens
quiet stretches of five seconds or more, and speech that is no louder
than the room noise can lose its last words or be dropped with such a
stretch.

## Afterwards

Send the filled table to the web app thread. The milestone passes when both
people have a row and the model ID in both rows is
`parthbtw/rawi-emirati-asr`, not `stub`.
