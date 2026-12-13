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
    wakingModel: "Waking the speech model. This usually takes about 30 seconds.",
    offline: "You are offline. Saved captions still work.",
    error: "Something went wrong.",
    tryAgain: "Try again",
    close: "Close",
    back: "Back",
    copy: "Copy",
    copied: "Copied",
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
  },
  // Titles of the built-in sample clips, by clip id (lib/clip/samples.ts).
  sampleTitles: {
    "heritage-2": "A wedding, lunch and the fish market",
    "mixat-test-00564": "They got a full scholarship",
    "mixat-test-00565": "No scholarship, every dirham paid",
    "mixat-test-01490": "Healing near the people who hurt you",
    "mixat-test-00767": "The day we signed up for university",
  },
  // Al Dhafra places named in the glossary notes.
  placeNames: {
    liwa: "Liwa",
    dalma: "Dalma",
    alSila: "Al Sila",
    madinatZayed: "Madinat Zayed",
    moreeb: "Moreeb",
    ghayathi: "Ghayathi",
    alMirfa: "Al Mirfa",
    qasrAlSarab: "Qasr Al Sarab",
    sirBaniYas: "Sir Bani Yas",
  },
  pill: {
    navigation: "Main",
    home: "Home",
    record: "Record",
    more: "More",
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
  // The nine glossary categories, by their id in packages/glossary.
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
