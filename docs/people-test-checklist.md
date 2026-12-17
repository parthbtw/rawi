# People test checklist

One page for the people test of the Rawi MVP: at least two people, by
Tuesday 15 December 2026. Each person tries the five parts of the app on
their own phone, and has their own speech captioned in Listen and in a
Voice card. So the test covers the live speech model, not only saved
captions.

The address for testers: https://rawi-captions.vercel.app

| Part | Where the tester finds it | Task |
| --- | --- | --- |
| Home, stories and heritage words | The menu button (two short lines) at the top of the first page, then **Home** | 1 |
| Listen: live captions of their own voice | **Start listening** on the first page, or **Listen** on Home | 2 |
| Voice card: record, check, agree, publish, QR code | **Make a Voice card** on Home, or **Save as Voice card** in Listen | 3 |
| Majlis: join a room and read along | **Join a Majlis** on the first page | 4 |
| Word passport | **Passport** on Home | 5 |

Run the test only when all five parts are on the live address. The names
in bold are the app's own English names for its buttons and pages.

## What you need

- Your own phone, to check the app before each session and to scan the
  tester's Voice card.
- A second device to host the Majlis: a laptop with Chrome or Safari, or a
  second phone. Keep it charged and keep its Majlis page open for the
  whole session.
- A recorded clip on that device, for the check before each session and
  for the Majlis: an audio file of Emirati Arabic, at most 5 minutes and
  25 MB, that may be played to the tester.
  The app's example clip works. It is a computer voice with heritage
  words. To get it, open
  https://swcqu0frwahfolwl.public.blob.vercel-storage.com/samples/heritage-2.wav
  on the host device and save the file.
- About 25 minutes for each tester.

## Ten minutes before each session

The speech model sleeps when nobody uses it. Waking it usually takes about
30 seconds, but it has taken over 4 minutes, and the page then shows a
failure. So keep it awake for the session:

1. Open https://github.com/parthbtw/rawi/actions/workflows/asr-warm.yml
   and sign in to GitHub.
2. Click **Run workflow**. Leave **warm** on `on` and **target** on `live`.
   Click the green **Run workflow** button. Wait for the green tick, about
   one minute.
3. On the host device open https://rawi-captions.vercel.app/clip. Under
   **Your own clip**, tap **Choose an audio file** and choose the clip you
   saved. Opening the page alone does not show the model; the upload wakes
   it. Wait until the page says **Speech model ready:** followed by
   `parthbtw/rawi-emirati-asr`, the fine-tuned model that runs on the live
   service since 13 December 2026, and the clip's captions appear. Write
   the model in the table. If it shows `stub`, stop: the captions are
   placeholders, and the test does not count. If it says **Speech model:
   no answer yet**, wait one minute and tap **Check again**.
4. On your own phone open https://rawi-captions.vercel.app/listen and tap
   **Start listening**. Allow the microphone if the phone asks. Say one
   sentence in Arabic and wait for its caption with an English line under
   it. If no caption appears within a minute, check that the warm workflow
   shows a green tick, then try again. Tap **Stop**. If the page says
   **Saved captions**, you are not on the live address: open the address
   for testers again.
5. On the host device open https://rawi-captions.vercel.app/majlis/new
   (the **Start a Majlis** page). Leave **Line under the Arabic on the big
   screen** on English and tap **Start the Majlis**. Under **Invite the
   room**, the page shows a QR code and a 6 digit code.
6. Under **Captions from**, choose **Recorded clip**. If the clip was
   prepared on this device before, it appears by itself. If not, tap
   **Prepare a clip** and choose the clip file: the speech model writes its
   captions once. Wait until the page says **Translations ready for** a
   number **of** the same number **lines**. Leave the page open for
   Task 4.
7. Have the tester use their own phone if they can: a recent iPhone with
   Safari or an Android phone with Chrome. Sound on, or headphones.

A warm speech model costs about 0.90 US dollars an hour. When the last
session of the day is over, run the same workflow again with **warm** set
to `off`. Each Majlis spends at most 0.50 US dollars on translation. The
English lines of Listen and Clip stop for the rest of the day once
everyone together has used 1 US dollar of translation; the Arabic
captions carry on. The phones on one Wi-Fi can use at most 40 percent of
that dollar together, 0.40 US dollars, or about two hours of five phones
in Listen nonstop. After that, English stops on that Wi-Fi only.

## About the stories

The story **A wedding, lunch and the fish market** is a computer voice
(**Example, computer voice**) and holds the heritage words. The stories
marked **Real speech, from Mixat** are chosen examples where general speech
models go wrong, not a sample of typical accuracy. If a tester asks how
accurate the captions are in general, say that these stories do not answer
that; the benchmark does.

Stories play from saved captions and do not use the speech model. That is
why the tester speaks in Tasks 2 and 3.

## Before the tasks

Use a nickname or a number, not a full name. Ask first: "May I note down
your answers for my project?" If they say no, do not record anything.

Then say: "In two tasks Rawi listens to your voice. In one of them you can
publish a short Voice card that anyone with its link can hear. You can use
a nickname on it, and we can delete it afterwards."

If the tester prefers Arabic buttons, open the menu on the first page and
tap **العربية** at its top, or tap **More** on Home and choose **العربية**
under **App language**. **English** in the same place switches back. On a
phone set to Arabic, Rawi already starts in Arabic. The choice stays on
that phone. The tasks stay the same.

## What to say

Read each task aloud once. Do not point at the screen or explain the page.
If the tester is stuck for more than one minute, mark the task **No**, then
help them so the next task can run.

1. "Please open this page." Give them the address, or let them scan it from
   your screen.
2. **Task 1, a story and a heritage word.** "Find a story in Rawi and play
   it. Read along, then tell me in your own words what the speaker talked
   about. After that, find a word that is special to Al Dhafra and tell me
   what it means."
   Yes for the story means: captions appeared, they heard the story, and
   they retell the main point of at least two lines, without help.
   Yes for the word means: they opened an explanation and can say what the
   word means.
   Where it is: the menu button at the top of the first page, **Home**,
   the **Stories** tab, then a story.
   Underlined words open their meaning. Only the story **A wedding, lunch
   and the fish market** has such words. If the tester played another
   story, first say: "Now play the story about the wedding."
3. **Task 2, Listen.** Read the speaking tips below aloud first. Then say:
   "Open Listen and talk to Rawi for about half a minute in your own
   Arabic: about your day, your work or a place you like. Then read what
   Rawi wrote."
   Yes means: captions of their own words appeared, with an English line
   under each, without help.
   Then ask: "How much of what you said did Rawi write correctly: all,
   most, some or none?" Write down their answer and the seconds from their
   first word to the first caption.
   Where it is: **Start listening** on the first page, or **Listen** on
   Home. The phone asks to use the microphone: they tap **Allow**. While
   the page says **Waking the speech model**, the first caption can take a
   few minutes.
   If the phone cannot use the microphone at all, the tester can upload a
   recording of their own voice instead: **Clip**, then **Choose an audio
   file** under **Your own clip**. It counts for this task.
4. **Task 3, Voice card.** "Make a Voice card: record yourself for up to 30
   seconds about something you know, check the words, publish it, and show
   me its QR code."
   Yes means: they published a card of their own voice, its captions show
   their words, and the QR code opens the card on your phone.
   Where it is: **Make a Voice card** on Home, or **Save as Voice card** in
   Listen after **Stop**. Under **Length** they can choose 30 seconds, then
   tap **Start recording**. The recording stops by itself at that length; to
   stop sooner, they tap the square in the bar at the bottom of the screen
   (**Stop recording**). Then come **Check the words** (a tap on a line
   fixes a wrong word) and **Next**. On **About you**, a nickname or a first
   name goes under **Nickname or first name, shown on the card**, a
   **Place** is needed (for example Liwa), and **WhatsApp number
   (optional)** can stay empty. A number put there is public: anyone who
   opens the card can see it and message the tester. Under the fields, the
   same page lists the points of **Before you publish**. Let the tester read
   them and decide alone. If they do not want a public card, write
   **Declined** for Task 3; it is not a No. After **I agree. Publish my
   card.** and **Your card is ready**, they tap **Open my card**, then the
   QR button at the bottom corner of the card (**Show the QR code**). Scan
   the code with your phone's camera and check that the card plays their
   voice.
   At the bottom of the card, a line starts with **Captions by** and names
   a model. Write that model in the table.
5. **Task 4, Majlis.** "I have started a Majlis on my laptop. Join it on
   your phone, read it in English, and follow what is said." If the host
   device is a phone, say "on my other phone" instead.
   As soon as their phone shows the Majlis, tap **Play the clip** on the
   host device. If there is time, choose **Microphone** under **Captions
   from**, tap **Start listening**, say one sentence yourself, then tap
   **Stop listening**.
   Yes means: they joined without help, and the clip's lines arrived on
   their phone with an English line under the Arabic.
   Note whether they joined with the QR code or with the code.
   Where it is: **Join a Majlis** on the first page, the **Join a Majlis**
   button at the top of Home, next to the passport number, or the
   **Majlis** tile on Home and then **Join a Majlis**. They type the 6
   digit code from your screen, or tap **Scan a QR code** and point the
   camera at your screen. Under **Read in**, they choose English.
6. **Task 5, Word passport.** "Open your Word passport. Tell me one word
   you collected today, and where in Al Dhafra it belongs."
   Yes means: they opened the passport and named one word and its place.
   Where it is: **Passport** on Home, or **Word passport** in the menu. A
   tap on a word shows its place and, where there is one, a time of year.
   The words come from the stories, Listen, the Majlis and Voice cards on
   this phone.
7. "Was anything confusing or slow?" Write their words down as they say
   them.

## Speaking tips

Read these aloud before Task 2. They give better captions in Listen and in
a Voice card:

1. Start speaking within a few seconds of pressing the button.
2. Do not leave long silences while you talk.
3. Keep the voice at an even loudness from sentence to sentence.
4. Speak in a quiet place and hold the phone close, so the voice is
   clearly louder than the room.

The first two come from version 0, which sometimes timed the first
captions too early after a long silence. The speech service that went
live with the fine-tuned model on 13 December 2026 guards against that,
and the habits still give cleaner recordings. The third is a caution, not
a known fault of the live model: in a rehearsal on 12 December 2026 a
trial checkpoint of the fine-tuned model wrote a very faint sentence right
before a loud one wrongly or left it out. In the rehearsal of
13 December 2026 the model that is live wrote the faint sentence of the
same generated clips as well as version 0 did. The fourth is a known
limit of the live speech service since 13 December 2026: it shortens
quiet stretches of five seconds or more, and speech that is no louder
than the room noise can lose its last words or be dropped with such a
stretch.

## What to record

| | Person 1 | Person 2 |
| --- | --- | --- |
| Nickname or number | | |
| Date and time | | |
| Phone and browser (for example iPhone 15, Safari) | | |
| Reads Arabic? (yes, a little, no) | | |
| Speaks Emirati Arabic? (yes, a little, no) | | |
| Model shown on the Clip page before the session | | |
| Task 1: played a story and retold it (Yes or No) | | |
| Task 1: opened a heritage word (Yes or No), and which word | | |
| Task 2: their own speech captioned in Listen, or their upload on Clip (Yes or No) | | |
| Task 2: seconds from their first word to the first caption | | |
| Task 2: how much Rawi wrote correctly, in their words (all, most, some, none) | | |
| Task 3: published a Voice card of their own voice (Yes, No or Declined) | | |
| Task 3: model named after **Captions by** on the card | | |
| Task 3: number of lines they fixed by hand | | |
| Task 3: the QR code opened the card on your phone (Yes or No) | | |
| Task 4: joined the Majlis (Yes or No), and with the QR code or the code | | |
| Task 4: read the clip's lines with English (Yes or No) | | |
| Task 5: named a word from the passport and its place (Yes or No) | | |
| Voice card kept or deleted after the session | | |
| What went wrong, in their words | | |

## If something breaks

1. Take a screenshot of the page, including any message in a box.
2. Note the time and what the tester tapped just before.
3. Try once more on your own phone in the same way.
4. Send the screenshot, the time and the note to the project chat.

Common messages and what they mean:

- On Clip, "The speech service took too long" or "could not be reached.
  It may still be waking up": wait one minute and tap **Try again**. If it
  happens twice, check that the warm workflow above shows a green tick.
- On Clip, **Speech model: no answer yet**: wait one minute and tap
  **Check again**.
- In Listen, **The microphone is blocked for this site.**: follow the help
  under it. On an iPhone, tap the page menu button at the left of the
  address bar, tap **More**, and under **Website Settings** set
  **Microphone** to **Allow**. Then reload the page.
- In Listen, **English lines are paused for a few minutes because many
  people are asking for English at once. The Arabic captions carry on.**:
  more phones than usual asked for English in a few minutes, on the same
  Wi-Fi or everywhere together. Carry on; the English follows after a few
  minutes.
- In Listen, **English lines have stopped until tomorrow: today's
  translation budget is used up. The Arabic captions carry on.**, or on
  Clip **English lines are missing: English lines have stopped until
  tomorrow: today's translation budget is used up.**: everyone together
  has used today's English, or the phones on this Wi-Fi have used their
  share of it. In the second case a phone on mobile data still gets
  English. Carry on with the Arabic captions, note it, and send the note
  to the project chat.
- **Saved captions** in Listen, or **Practice mode** on the Majlis host
  page: this is not the live address, so nothing reaches the speech model.
  Open the address for testers again. A task done there does not count.
- In a Voice card, after the recording the page waits for its captions.
  If the connection drops then, it can wait up to 3 minutes: wait, and
  check the connection. If it then says **No words were heard. Try again
  closer to the phone.** although the tester spoke, the connection was the
  cause, not the tester: tap **Start recording** once the connection is
  back. After a quiet recording the same message means the voice was too
  faint: tap **Start recording** with the phone closer.
- In a Voice card, **Voice cards are not available here yet.** or **Rawi
  cannot take more Voice cards right now.**: note it, go on with Task 4,
  and send the note to the project chat.
- When joining, **There is no Majlis with this code.**: check the code on
  the host device. A code stops working 24 hours after the Majlis started.
- **Reconnecting** on the tester's phone in a Majlis: wait. The lines
  follow when the connection is back.
- In the passport, **This browser does not let Rawi keep words on this
  phone.**: the browser is in private mode. The words stay until the page
  closes. Note it.
- "English lines are missing" under a story: the captions are still valid.
  Note it and carry on.
- The same message a second time: check the phone's connection, then send
  the note.

## Afterwards

1. Ask the tester whether they want to keep their Voice card. If not, on
   their phone open the card, tap the three dots at the top of the card
   page (**More**), then **Delete the card**, and on the next page tap
   **Delete the card** again. The page says **Your card and recording are
   deleted.** Only the phone that published the card can delete it.
2. On the host device tap **End the Majlis**. To remove its captions from
   the phones too, tap **Delete now**, then **Delete for everyone**.
3. After the last session of the day, turn the warm workflow off: same
   page, **warm** set to `off`.
4. Send the filled table to the project chat.

The milestone passes when at least two people have a row, and in each row:

- Task 2 or Task 3 is Yes, so the tester's own speech was captioned by the
  live speech model.
- The model shown on the Clip page, and on the card if they made one, is
  `parthbtw/rawi-emirati-asr`, not `stub`.
