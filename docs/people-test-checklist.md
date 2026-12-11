# People test checklist

One page for the Milestone 3 test: two people, Monday 14 and Tuesday 15
December 2026. For each person, record three things: could they play a
clip, could they follow the English lines, and could they open a heritage
term.

The address for testers: https://rawi-captions.vercel.app/clip

**Not ready for testers yet.** The page opens at this address, but captions
do not work until version 0 of the speech model is live and allows this
address. Do not hand the address to a tester until the web app thread has
confirmed captions on it and this note has been removed.

## Ten minutes before each session

1. Open the address above on your own phone.
2. Tap the first sample clip and wait for the captions. This also wakes the
   speech model, so the tester does not wait for it.
3. Scroll to the small text under the captions. **Captions by model** must
   show the version 0 model ID. If it shows `stub`, stop: the captions are
   placeholders, and the test does not count.
4. Check that each caption has an English line under it and that at least
   one word is underlined.
5. Have the tester use their own phone if they can. Any recent iPhone or
   Android phone works. Sound on, or headphones.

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
  still be starting": wait one minute and tap **Try again**.
- "English lines are missing": the captions are still valid. Note it and
  carry on with Task 1 and Task 3.
- The same message a second time: check the phone's connection, then tell
  the web app thread.

## Afterwards

Send the filled table to the web app thread. The milestone passes when both
people have a row and the model ID in both rows is the version 0 model, not
`stub`.
