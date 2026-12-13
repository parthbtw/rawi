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
  listen: {
    title: "Listen",
    backHome: "Back to home",
    timer: "Time listened",
    captions: "Captions",
    status: {
      off: "Ready to listen",
      ready: "Ready",
      waking: "Waking the speech model",
      starting: "Starting the microphone",
      listening: "Listening",
      paused: "Paused by the phone",
      noConnection: "No connection",
      finishing: "Finishing the last captions",
      stopped: "Stopped",
      error: "Could not start",
    },
    hint: {
      idle: "Speak in Emirati Arabic. Captions appear here phrase by phrase, with English under each line.",
      privacy:
        "Your voice goes to Rawi's speech model to write the captions, and the words go to a translation service for the English lines. Rawi stores no recording unless you make a Voice card.",
      permissionPrompt: "Your phone will ask to use the microphone.",
      waking: "The first wake can take a few minutes. You can start now: captions follow once it is awake.",
      noConnectionListening: "Keep talking. Captions follow when the connection is back.",
      noConnectionIdle: "Rawi cannot reach the speech model right now. Check the connection and try again.",
      paused: "The phone paused the microphone. Listening goes on by itself when it can.",
      savedCaptions:
        "Saved captions: this build cannot reach the speech model, so every phrase shows a placeholder sentence, not what was said.",
      englishUnavailable: "English lines are not available right now.",
      englishLimited: "English lines are paused for a moment and follow soon.",
      englishOffline: "English lines follow when the connection is back.",
      missed: "Some words here could not be captioned.",
      screenOnRefused: "The phone did not keep the screen on. It asks again at your next tap.",
      screenOnUnsupported: "This browser cannot keep the screen on. Touch the screen now and then.",
      noSignal: "The microphone sends only silence. Check that no other app is using it.",
      cardFirstMinute: "A Voice card holds one minute, so it keeps the first minute of this session.",
    },
    ended: {
      noSpeech: {
        one: "Stopped after 1 minute without speech.",
        other: "Stopped after {n} minutes without speech.",
      } satisfies Plural,
      maxLength: {
        one: "Stopped at the 1 minute limit for one session.",
        other: "Stopped at the {n} minute limit for one session.",
      } satisfies Plural,
    },
    errors: {
      permission_denied: "The microphone is blocked for this site.",
      no_microphone: "No microphone was found on this device.",
      microphone_busy: "Another app or a call is using the microphone. End it and try again.",
      insecure_context: "The microphone works only on an https address.",
      unsupported: "This browser cannot record audio here. Try Safari or Chrome.",
      audio_failed: "The audio could not start. Reload the page and try again.",
      clip_unreadable: "This browser cannot play that file. Try a WAV, MP3 or M4A file.",
      no_service: "This build has no speech service address.",
    },
    // More help under an error, where there is some.
    errorHelp: {
      permission_denied:
        "On iPhone: tap the Page Menu button at the left of the address bar, tap More, and under Website Settings set Microphone to Allow. Or open Settings, then Apps, then Safari, then Microphone. Then reload this page.",
    },
    actions: {
      start: "Start listening",
      stop: "Stop",
      keepListening: "Tap to keep listening",
      saveCard: "Save as Voice card",
      startAgain: "Start again",
      tryAgain: "Try again",
    },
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
} as const;

type Widen<T> = T extends string
  ? string
  : T extends Plural
    ? Plural
    : { readonly [K in keyof T]: Widen<T[K]> };

/** The shape every language file must fill. */
export type Strings = Widen<typeof en>;
