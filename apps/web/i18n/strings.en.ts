// English interface text. The Arabic text for the same keys is in
// strings.ar.ts. Add a key here first, then the same key there.

/** Plural forms, picked with Intl.PluralRules. "{n}" is replaced by the number. */
export type Plural = {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
};

/** Version of the Voice card consent text below; stored with every card. */
export const CONSENT_VERSION = 1;

export const en = {
  app: {
    name: "Rawi",
    tagline: "Captions for Emirati Arabic",
  },
  common: {
    loading: "Loading",
    wakingModel: "Waking the speech model. This can take a few minutes.",
    offline: "You are offline. Saved captions still work.",
    error: "Something went wrong.",
    tryAgain: "Try again",
    close: "Close",
    back: "Back",
    copy: "Copy",
    copied: "Copied",
    copyFailed: "Could not copy. Select the text and copy it by hand.",
    share: "Share",
    more: "More",
    example: "Example",
    exampleComputerVoice: "Example, computer voice",
    savedCaptions: "Saved captions",
    empty: "Nothing here yet.",
    syntheticSpeech: "Synthetic speech",
    realSpeechMixat: "Real speech, from Mixat",
    chosenExamples: "Chosen examples where general speech models go wrong, not a sample of typical accuracy.",
  },
  language: {
    english: "English",
    arabic: "Arabic",
    appLanguage: "App language",
    readingLanguage: "Reading language",
    textSize: "Text size",
  },
  welcome: {
    menu: "Menu",
    headline: "Al Dhafra’s voices, understood.",
    sentence: "Rawi writes down Emirati speech as it is spoken, translates each line and explains the heritage words.",
    start: "Start listening",
    join: "Join a Majlis",
  },
  home: {
    search: "Search words and stories",
    joinMajlis: "Join a Majlis",
    passport: "Word passport",
    tabs: "Collections",
    words: "Words",
    stories: "Stories",
    places: "Places",
    voiceCards: "Your Voice cards",
    addVoiceCard: "Make a Voice card",
    actions: "Actions",
    listen: "Listen",
    majlis: "Majlis",
    voiceCard: "Voice card",
    passportTile: "Passport",
    moreTile: "More",
    viewAll: "View all",
    region: "Al Dhafra",
    heritageWords: {
      zero: "No heritage words",
      one: "1 heritage word",
      other: "{n} heritage words",
    } satisfies Plural,
  },
  voiceCard: {
    // Consent text version 1, drafted by the Voice card thread. The version
    // number is stored with every card together with the language shown.
    recordNotice: "Your voice is sent to Rawi's speech model to write the captions. Nothing is saved until you publish.",
    consentTitle: "Before you publish",
    consentPoints: {
      publicCard: "Your voice, the words, your name and place, and your WhatsApp number if you add one, go on a public card.",
      anyoneWithLink: "Anyone with the link or the QR code can see and hear it.",
      ownVoice: "Record only your own voice, or the voices of people who agreed.",
      translation: "The words, not your voice, are sent to a translation service to write the English lines.",
      deleteLink: "You get a private link that deletes the card and the recording at any time.",
    },
    agree: "I agree. Publish my card.",
    keepPrivateLink: "Keep this private link. Anyone who has it can delete your card.",
    // Voice card screens, drafted by the Voice card thread. common has
    // exampleComputerVoice, savedCaptions, wakingModel, tryAgain, copy and
    // share. The screens fill {n}, {name}, {url}, {model} and {date}.
    // Making a card
    makeTitle: "Make a Voice card",
    makeIntro: "Record up to 60 seconds about your craft, your stall or a story. Then check the words and publish.",
    start: "Start recording",
    stop: "Stop",
    secondsLeft: {
      one: "1 second left",
      other: "{n} seconds left",
    } satisfies Plural,
    weaving: "Your pattern weaves itself while you speak.",
    tooShort: "Record at least 1 second.",
    noWords: "No words were heard. Try again closer to the phone.",
    micBlocked: "Rawi cannot use the microphone. Allow it in the browser settings, then try again.",
    micBusy: "Another app or a call is using the microphone. End it, then try again.",
    micMissing: "No microphone was found on this phone.",
    cannotRecord: "This browser cannot record here. Try Safari or Chrome.",
    checkTitle: "Check the words",
    checkHint: "Tap a line to fix a wrong word.",
    edited: "Fixed by the speaker",
    recordAgain: "Record again",
    fixLine: "Fix the words of this line",
    finishing: "Writing the last words.",
    next: "Next",
    detailsTitle: "About you",
    name: "Your name",
    place: "Place",
    placeHint: "For example Liwa or Madinat Zayed",
    whatsapp: "WhatsApp number (optional)",
    whatsappHint: "Visitors can message you. The number shows on the public card.",
    nameMissing: "Add your name.",
    placeMissing: "Add a place.",
    whatsappInvalid: "This is not a phone number.",
    // Publishing
    publish: "Publish",
    steps: {
      saving: "Saving",
      uploading: "Sending your voice",
      weaving: "Weaving your pattern",
      done: "Your card is ready",
    },
    errors: {
      network: "The connection dropped. Check the signal and try again.",
      cardsFull: "Rawi cannot take more Voice cards right now. Try again tomorrow.",
      rateLimited: "Many cards were made from this network just now. Try again in a few minutes.",
      unavailable: "Voice cards are not available here yet.",
      audioInvalid: "The recording could not be used. Record again.",
    },
    // After publishing
    openCard: "Open my card",
    privateLinkTitle: "Your private link",
    copyPrivateLink: "Copy the private link",
    // The card page
    play: "Play",
    pause: "Pause",
    showQr: "Show the QR code",
    showCard: "Show the card",
    scanToListen: "Scan to listen",
    messageOnWhatsapp: "Message on WhatsApp",
    whatsappMessage: "Salam {name}, I listened to your Voice card on Rawi: {url}",
    heritageWords: "Heritage words",
    captionsBy: "Captions by {model}, saved on {date}",
    machineTranslation: "English by machine translation",
    patternNote: "Pattern inspired by Al Sadu weaving",
    printCards: "Print cards",
    notFound: "There is no card here. It may have been deleted.",
    // The private delete page
    deleteTitle: "Delete this Voice card?",
    deleteText: "This deletes the card and the recording for good.",
    deleteButton: "Delete the card",
    deleted: "Your card and recording are deleted.",
    deleteLinkBroken: "This link does not work. The card may already be deleted.",
    // The print page
    printTitle: "Print Voice cards",
    printHint: "The cards fit on one A4 sheet. Cut along the lines.",
  },
  // Titles of the built-in sample clips, by clip id (lib/clip/samples.ts).
  sampleTitles: {
    "heritage-2": "A wedding, lunch and the fish market",
    "mixat-test-00564": "They got a full scholarship",
    "mixat-test-00565": "No scholarship, every dirham paid",
    "mixat-test-01490": "Healing near the people who hurt you",
    "mixat-test-00767": "The day we signed up for university",
  },
  // Word passport (/passport), and the place and time of year rows of a
  // heritage word. plural() fills {n}; the screen fills {total}, {term} and
  // {date}. Category names are in the top-level categories section and the
  // word sheet's labels in word, so they are not repeated here. Publisher
  // keys are the `source` values of packages/glossary/events.json. Place and
  // event names come from events.json (names_en, name_ar) and month names
  // from Intl, so they are not here.
  passport: {
    title: "Word passport",
    intro: "Every heritage word you hear in Rawi is kept here, on this phone.",
    privacy: "No account. Your words never leave this phone.",
    loading: "Opening your passport",
    ofTotal: "of {total} heritage words",
    categoryProgress: "{n} of {total}",
    categoryEmpty: "No words yet",
    stillToFind: "Still to find",
    counterLabel: {
      zero: "Word passport, no words yet",
      one: "Word passport, 1 word",
      other: "Word passport, {n} words",
    } satisfies Plural,
    added: "{term} is now in your passport",
    empty: {
      title: "Your passport is empty",
      body: "Play a clip or a story, or join a Majlis. Every heritage word you hear lands here, with its place in Al Dhafra and, where there is one, a time of year to visit.",
      action: "Try a clip",
    },
    notSaved: "This browser does not let Rawi keep words on this phone. They stay until you close the page.",
    heard: {
      one: "Heard once",
      other: "Heard {n} times",
    } satisfies Plural,
    firstHeard: "First heard {date}",
    heardIn: "Heard in",
    sources: {
      listen: "Live",
      clip: "Clip",
      story: "Story",
      majlis: "Majlis",
      card: "Voice card",
    },
    visit: {
      place: "Place",
      timeOfYear: "Time of year",
      event: "Event",
      source: "Source",
      eventPage: "Open the event page",
      noTimeOfYear: "No dated event yet",
    },
    publishers: {
      "Abu Dhabi Media Office": "Abu Dhabi Media Office",
      "Visit Abu Dhabi": "Visit Abu Dhabi",
    },
    share: {
      button: "Share my passport",
      save: "Save the picture",
      making: "Making your picture",
      savedInstead: "This browser cannot share pictures, so the picture was saved instead.",
      failed: "The picture could not be made. Try again.",
      pictureTitle: "My Word passport",
      pictureCount: {
        one: "1 heritage word from Al Dhafra",
        other: "{n} heritage words from Al Dhafra",
      } satisfies Plural,
      pictureMore: {
        one: "and 1 more",
        other: "and {n} more",
      } satisfies Plural,
      text: {
        one: "I collected 1 Al Dhafra heritage word with Rawi.",
        other: "I collected {n} Al Dhafra heritage words with Rawi.",
      } satisfies Plural,
      pictureAlt: "My Word passport: my heritage words, the Rawi logo and the link",
    },
    clear: {
      button: "Empty my passport",
      confirm: "Remove every word from this phone? This cannot be undone.",
      yes: "Empty it",
      no: "Keep my words",
    },
  },
  // Caption lines (components/ui/Caption.tsx).
  caption: {
    label: "Captions",
    translationFailed: "This line could not be translated.",
  },
  // The code keypad (components/ui/Keypad.tsx).
  keypad: {
    delete: "Delete the last digit",
  },
  // Card carousels (components/ui/Carousel.tsx): screen readers hear the
  // role and the position of the card in the middle.
  carousel: {
    roleDescription: "carousel",
    position: "{n} of {total}",
  },
  pill: {
    navigation: "Main",
    home: "Home",
    record: "Record",
    more: "More",
    stopRecording: "Stop recording",
    recordingFor: {
      one: "Recording, 1 second",
      other: "Recording, {n} seconds",
    } satisfies Plural,
  },
  // The sections below are the app screens' own text: Welcome's menu, Home,
  // Clip, the story player, the word sheet, Search, More and offline.
  menu: {
    title: "Menu",
    open: "Open the menu",
    close: "Close the menu",
  },
  nav: {
    home: "Home",
    clip: "Clip",
    listen: "Listen",
    startMajlis: "Start a Majlis",
    joinMajlis: "Join a Majlis",
    voiceCard: "Make a Voice card",
    passport: "Word passport",
    results: "Results",
    search: "Search",
    more: "More",
    back: "Back",
  },
  homeScreen: {
    heard: "Heard",
    noEvent: "No dated event yet",
    placeWords: {
      zero: "No words",
      one: "1 word",
      other: "{n} words",
    } satisfies Plural,
    voiceCardLabel: "Voice card: {name}",
    passportCount: {
      zero: "No words in your passport yet",
      one: "1 word in your passport",
      other: "{n} words in your passport",
    } satisfies Plural,
  },
  clip: {
    title: "Clip",
    intro:
      "Captions for a recorded clip of Emirati Arabic, with an English line under each caption and the meaning of Al Dhafra heritage words.",
    savedStories: "Saved stories",
    savedNote: "They play at once from saved captions, without waking the speech model.",
    yourClip: "Your own clip",
    uploadLabel: "Upload your own audio file",
    uploadHint:
      "At most 25 MB and 5 minutes. Rawi's speech model wakes up to write the captions, which usually takes about 30 seconds.",
    chooseFile: "Choose an audio file",
    loading: "Loading the clip.",
    writing:
      "Writing the captions. The first clip usually takes about 30 seconds while the speech model starts, and can take a few minutes.",
    noSpeech: "No speech was found in this clip.",
    statusStarting:
      "Speech model: starting. This usually takes about 30 seconds and can take a few minutes.",
    statusReady: "Speech model ready:",
    statusRevision: "revision",
    statusNoAnswer:
      "Speech model: no answer yet. It may still be waking up. You can try a clip, or check again in a minute.",
    checkAgain: "Check again",
    notConnected: "This page is not connected to the speech service.",
    loadFailed: "The clip could not be loaded. Check your connection and try again.",
    otherProblem: "Something went wrong. Try again.",
    offlineUpload: "You are offline. A new clip needs the internet; saved stories still play.",
    errors: {
      empty: "This file is empty.",
      too_large: "This file is larger than 25 MB. Choose a shorter clip.",
      unsupported:
        "This file type is not supported. Use an audio file: WAV, MP3, M4A, FLAC, Ogg or WebM. Video files are not supported.",
      invalid_request: "The speech service could not read this upload.",
      audio_too_large: "This file is larger than 25 MB. Choose a shorter clip.",
      unsupported_audio: "The speech service could not read this audio. Try a WAV, MP3 or M4A file.",
      audio_too_long: "This clip is longer than 5 minutes. Choose a clip of 5 minutes or less.",
      internal_error: "The speech service had a problem. Try again.",
      model_unavailable: "The speech model is not available right now. Try again later.",
      network:
        "The speech service could not be reached. It may still be waking up. Wait a minute, check your connection and try again.",
      timeout:
        "The speech service took too long. It may still be waking up. Wait a minute and try again, or use a shorter clip.",
      bad_response: "The speech service sent an answer this page does not understand.",
    },
  },
  player: {
    play: "Play",
    pause: "Pause",
    playFrom: "Play from {time}",
    elapsed: "{time} of {length}",
    loadingAudio: "Loading the audio",
    audioFailed: "The audio could not be loaded. The captions are still here.",
    captions: "Captions",
    help: "Tap a time to play from that line. Tap an underlined word to see what it means.",
    translating: "Translating.",
    noEnglish: "(No English line.)",
    englishMissing: "English lines are missing: {reason}",
    heritageTerms: "Heritage terms:",
    aboutCaptions: "About these captions",
    captionsBy: "Captions by model:",
    savedOn: "saved on {date}",
    versionZero: "Version 0, the general model before Rawi's fine-tuning.",
    englishBy: "English by model:",
    stubNote: "(placeholder captions, not a transcript of this audio)",
    newWord: "New in your passport: {word}",
    notFound: "This story is not here.",
    translateErrors: {
      invalid_request: "The translation request was refused.",
      request_too_large: "The lines were too long to translate.",
      rate_limited: "Too many translation requests. Try again in a few minutes.",
      translation_unavailable: "Translation is not set up on this server.",
      translation_failed: "The translation service did not answer. Try again.",
      network: "English lines are not available right now.",
    },
  },
  word: {
    info: "Word info",
    howToSay: "How to say it",
    meaning: "Meaning",
    alDhafra: "In Al Dhafra",
    place: "Place",
    timeOfYear: "Time of year",
    source: "Source",
    sourceOf: "Source: {publisher}",
    passport: "Your passport",
    heard: "Heard on this phone",
    notHeard: "Not heard yet",
    checking: "This explanation is still being checked.",
    noTime: "No dated event yet",
    englishOnly: "The meaning is in English for now.",
    copy: "Copy how to say it",
    notFound: "This word is not in the glossary.",
  },
  // The nine glossary categories, by their id in packages/glossary. The
  // one list for every screen: Home, Search, the word sheet and the passport.
  categories: {
    camels_mazayna: "Camels and mazayna",
    pearling_sea: "Pearling and the sea",
    food_hospitality: "Food and hospitality",
    desert_life: "Desert life",
    dates_palms: "Dates and palms",
    festival_events: "Festivals and events",
    falconry: "Falconry",
    crafts: "Crafts",
    nabati_poetry: "Nabati poetry",
  },
  search: {
    title: "Search",
    cancel: "Cancel",
    hint: "Search heritage words, stories and places, in Arabic or English.",
    noResults: "Nothing matches “{query}”.",
    placeWords: "Words from {place}",
    results: {
      zero: "No results",
      one: "1 result",
      other: "{n} results",
    } satisfies Plural,
  },
  more: {
    title: "More",
    appLanguageHint: "The language of buttons and menus.",
    readingHint: "The language of the line under each caption.",
    arabicOnly: "Arabic only",
    hindi: "Hindi",
    urdu: "Urdu",
    readingNote: "Saved stories and clips have English lines. Hindi and Urdu are read in a Majlis.",
    textSizeHint: "The size of the Arabic captions.",
    sizeNormal: "Normal",
    sizeLarge: "Large",
    sizeLarger: "Larger",
    preview: "Preview",
    otherScreens: "Other screens",
  },
  offline: {
    title: "You are offline",
    body: "Captions need the internet. Saved stories you opened before still play.",
    retry: "Try again",
    open: "Open Rawi",
  },
  // The listener study (/study and /study/collect), drafted by the study
  // thread. The questions themselves are in lib/study/instrument.ts, frozen
  // with the study's version. The screens fill {n}, {total}, {file} and
  // {problem}.
  study: {
    title: "Listener study",
    intro:
      "You will hear ten short clips of Emirati Arabic. Each has captions in Arabic with an English line under them. After each clip, answer three questions. The study tests the captions, not you.",
    beforeTitle: "Before you start",
    clipsLabel: "Clips",
    clipsValue: "1 practice clip, then 10",
    timeLabel: "Time",
    timeValue: "About 15 minutes",
    nameLabel: "Your name",
    nameValue: "Never asked",
    answersLabel: "Your answers",
    answersValue: "Kept on this phone until shared",
    headphones: "Use headphones, or a quiet room.",
    start: "Start",
    notReady: "The study is not ready yet. The English lines of its clips are missing.",
    noAudio: "This page is not connected to the clip store, so the clips cannot play.",
    onPhone: "Answers on this phone",
    person: "Person {n}",
    finished: "Finished",
    atPractice: "Stopped at the practice clip",
    stoppedAt: "Stopped at clip {n} of {total}",
    continueHint: "Tap a person who stopped to continue.",
    share: "Share the answers",
    save: "Save the file",
    collect: "Join answers from several phones",
    numberTitle: "Your number",
    numberHint: "Ask the person running the study for your number.",
    numberLabel: "Your number",
    numberInvalid: "Type a number from 1 to 99.",
    numberTaken: "Number {n} has already finished on this phone. A second time is not counted.",
    next: "Next",
    aboutTitle: "About you",
    aboutHint: "Two questions that help read the result. Both are optional.",
    followsQuestion: "Do you follow spoken Emirati Arabic?",
    follows: {
      easily: "Yes, easily",
      mostly: "Mostly",
      little: "A little",
      no: "No",
    },
    readsQuestion: "Which do you read more easily?",
    reads: {
      ar: "Arabic",
      en: "English",
      same: "Both the same",
    },
    startPractice: "Start the practice clip",
    practiceTitle: "Practice clip",
    practiceNote: "This clip is for practice. Its voice is a computer voice, and its answers are not counted.",
    clipTitle: "Clip {n} of {total}",
    play: "Play the clip",
    playAgain: "Play again",
    pause: "Pause",
    loadingAudio: "Loading the clip",
    audioFailed: "The clip could not be loaded. Check the connection and try again.",
    captionsWait: "The captions appear when you press Play.",
    questionsWait: "The questions open when the clip ends. You can play it again at any time.",
    captionsLabel: "Captions",
    questionLabel: "Question {n}",
    nextClip: "Next clip",
    finish: "Finish",
    keptHere: "Your answers are kept on this phone.",
    notKept: "This browser does not keep answers on this phone. Keep this page open until the answers are shared.",
    offline: "You are offline. The clips need the internet.",
    doneTitle: "Thank you",
    doneText: "Your answers are saved on this phone. Please give the phone back to the person running the study.",
    runnerTitle: "For the person running the study",
    runnerText:
      "Share the answers file with Parth. It holds the answers of everyone who used this phone, and no names.",
    sharedDone: "The answers file was shared.",
    savedAs: "Saved as {file}",
    shareFailed: "The file could not be shared. Save it instead.",
    nextPerson: "Next person",
    collectTitle: "Join the answers",
    collectHint: "Add the answers file of every phone. The files are read on this phone and sent nowhere.",
    addFiles: "Add answers files",
    addThisPhone: "Add this phone's answers",
    thisPhone: "This phone",
    filesLabel: "Files",
    sessions: {
      zero: "No sessions",
      one: "1 session",
      other: "{n} sessions",
    } satisfies Plural,
    fileRefused: "Not used: {problem}",
    saveJoined: "Save the joined file",
    joinedHint:
      "Send the joined file to Parth. It goes into the app as lib/study/result.json, and the results page counts it.",
    noAnswers: "No answers yet",
    noAnswersText: "Add the answers files of the phones used in the study.",
  },
  // The results page (/results), drafted by the study thread. Every number
  // it shows comes from docs/benchmark.md through lib/study/benchmark.ts;
  // model names are printed as they are there. The screen fills the names
  // in braces.
  results: {
    title: "Results",
    testSets: "Test sets",
    sets: {
      mixat: "Mixat",
      casablanca: "Casablanca",
      heritage: "Heritage",
    },
    clips: {
      one: "1 clip",
      other: "{n} clips",
    } satisfies Plural,
    bigLabel: "Rawi, word error rate",
    bigCompare: "Version 0: {v0}%",
    bigSynthetic: "Synthetic speech, not checked by a native speaker",
    sections: "Sections",
    tiles: {
      weaker: "Weak spot",
      heritage: "Heritage",
      rule: "The rule",
      study: "Study",
      limits: "Limits",
    },
    werTitle: "Word error rate, {set}",
    rawiName: "Rawi fine-tuned",
    version0Name: "Version 0",
    rowDetail: "Plain {plain}, CER {cer}",
    termsOf: "{matched} of {total} terms",
    setNotes: {
      mixat: "1,585 clips of real speech, the test split of Mixat, a dataset of Emirati speech. Never used to train, tune or choose a model.",
      casablanca:
        "813 clips of real Emirati speech, the Emirati test split of Casablanca. Never used to train, tune or choose a model.",
      heritage:
        "Synthetic speech. The sentences were written for this project and voiced by text to speech. They have not been checked by a native speaker.",
    },
    werExplain:
      "Word error rate is the share of words written wrong, left out or added. Lower is better. Here a standalone \"and\" is joined to the word after it, in the reference and the model output alike, so both spellings count the same. Plain is the same transcripts without that step. CER, the character error rate, counts letters the same way.",
    modelsNote:
      "Rawi fine-tuned is Cohere Transcribe 2.0 after fine-tuning, frozen at revision {revision} before it was scored. Version 0 is Cohere Transcribe 2.0 as it comes, the model the app used before.",
    weakerTitle: "Where Rawi is weaker",
    weakerText:
      "Mixat has a second reference that writes English words in Arabic letters. Against it, Rawi's character error rate is higher than version 0's: {rawi} against {v0}.",
    weakerWhy:
      "The reason is how Rawi writes English words. Mixat's first reference holds {words} words in Latin letters, in {clips} clips. Rawi writes {rawiLatin} of them in Latin letters, as Mixat's own text does; version 0 wrote {v0Latin}. Against the second reference every such word counts as wrong letter by letter. In those clips Rawi's character error rate is {rawiSecond} against {v0Second} for version 0 against the second reference, and {rawiFirst} against {v0First} against the first. In the other {other} clips it is lower against both: {rawiOther} against {v0Other}.",
    secondReference: "Character error rate against Mixat's second reference",
    werOnly: "Word error rate {wer}",
    heritageTitle: "Heritage words, before and after",
    heritageText:
      "On the {clips} clips of the heritage test set, Rawi wrote {rawi} of the {total} distinctive heritage terms. Version 0 wrote {v0}.",
    heritageCaution:
      "The heritage test set is synthetic speech. Rawi was also trained on {training} synthetic heritage clips from the same text to speech service, with other sentences and other voices. So the rise shows that Rawi learned to write these terms when synthetic voices say them. It does not show that it hears them better from people.",
    ruleTitle: "The rule for keeping Rawi",
    ruleText:
      "Fixed on 12 December 2026, before Rawi was scored on a test set: Rawi replaces version 0 only if its word error rate, with \"and\" joined, is lower on both test sets. It was scored once, on 13 December 2026, and the result is a go.",
    ruleValue: "{rawi} against {v0}",
    ruleErrors: "Word errors in {set}",
    ruleErrorsValue: "{rawi} against {v0}, of {words} words",
    studyTitle: "Listener study",
    studyPendingTitle: "Planned for Thursday 17 December 2026",
    studyPending: "Its result will appear here, whatever it is.",
    studyAbout:
      "People heard ten real Emirati Arabic clips. Half carried Rawi's captions and half the captions of {model}, both translated to English the same way and shown in mixed order. Nobody was told which were which.",
    studyDraw: "The clips were drawn from the Mixat test split by a fixed rule that reads no model output. All ten come from one podcast.",
    q1Title: "Question 1: what the speaker says",
    rightRawi: "Right with Rawi's captions",
    rightGeneral: "Right with the general model's captions",
    rightOf: "{right} of {total}",
    perPersonTitle: "Per person",
    moreRawi: "More right with Rawi",
    moreGeneral: "More right with the general model",
    same: "The same",
    people: {
      zero: "No one",
      one: "1 person",
      other: "{n} people",
    } satisfies Plural,
    q2Title: "Question 2: how much they understood",
    q3Title: "Question 3: trust in the captions",
    averageRawi: "Average with Rawi's captions",
    averageGeneral: "Average with the general model's captions",
    averageOf: "{mean} of 5",
    spreadRawi: "Answers 1 to 5 with Rawi's captions",
    spreadGeneral: "Answers 1 to 5 with the general model's captions",
    everyAnswer: "Every answer",
    columns: {
      person: "Person",
      clip: "Clip",
      captions: "Captions",
      q1: "Answer 1",
      q2: "Answer 2",
      q3: "Answer 3",
    },
    kindRawi: "Rawi",
    kindGeneral: "General",
    right: "Right",
    wrong: "Wrong",
    notCountedTitle: "Not counted",
    repeat: "Person {n}: a second session, so it is not counted",
    unfinished: "Person {n}: not finished",
    scope: {
      one: "1 person and 10 clips from one podcast. The result shows how this person followed these clips, not how everyone follows Emirati speech.",
      other:
        "{n} people and 10 clips from one podcast. The result shows how these people followed these clips, not how everyone follows Emirati speech.",
    } satisfies Plural,
    limitsTitle: "Known limits",
    limits: {
      synthetic: "The heritage test set is synthetic speech and has not been checked by a native speaker.",
      sameCollections:
        "Rawi was trained on data from the same two collections as the two public test sets, and on synthetic heritage clips from the same text to speech service as the heritage test set.",
      baseModels: "The two base models for fine-tuning were chosen after their test set results were seen.",
      gate: "The heritage gate of the selection rule was decided after the dev results of five runs were seen, and it changed which of them leads.",
      quiet: "Speech that is not louder than the background can lose its end, or be dropped, after a pause of five seconds or more.",
      colab: "The scores come from runs on Colab. The live service runs the same model on other hardware and can write a word differently.",
      playback: "The example clips the app plays were chosen where general models go wrong. They are not a sample of typical accuracy.",
    },
    readAll: "Read the whole benchmark",
    readAllHint: "Every table and every limit.",
    offline: "You are offline. This page still works.",
  },
} as const;

type Widen<T> = T extends string
  ? string
  : T extends Plural
    ? Plural
    : { readonly [K in keyof T]: Widen<T[K]> };

/** The shape every language file must fill. */
export type Strings = Widen<typeof en>;
