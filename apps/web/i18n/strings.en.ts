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
  listen: {
    title: "Listen",
    backHome: "Back to home",
    passportCount: {
      zero: "Your Word passport has no words yet",
      one: "1 word in your Word passport",
      other: "{n} words in your Word passport",
    } satisfies Plural,
    // Read aloud when a heritage word joins the passport. {word} is the word.
    wordAdded: "Added to your Word passport: {word}",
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
      wakingLong: "The first wake can take a few minutes. You can start now: captions follow once it is awake.",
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
      permission_denied:
        "The microphone is blocked for this site. On iPhone: tap the Page Menu button at the left of the address bar, tap More, and under Website Settings set Microphone to Allow. Or open Settings, then Apps, then Safari, then Microphone. Then reload this page.",
      no_microphone: "No microphone was found on this device.",
      microphone_busy: "Another app or a call is using the microphone. End it and try again.",
      insecure_context: "The microphone works only on an https address.",
      unsupported: "This browser cannot record audio here. Try Safari or Chrome.",
      audio_failed: "The audio could not start. Reload the page and try again.",
      clip_unreadable: "This browser cannot play that file. Try a WAV, MP3 or M4A file.",
      no_service: "This build has no speech service address.",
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
} as const;

type Widen<T> = T extends string
  ? string
  : T extends Plural
    ? Plural
    : { readonly [K in keyof T]: Widen<T[K]> };

/** The shape every language file must fill. */
export type Strings = Widen<typeof en>;
