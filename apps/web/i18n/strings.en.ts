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
} as const;

type Widen<T> = T extends string
  ? string
  : T extends Plural
    ? Plural
    : { readonly [K in keyof T]: Widen<T[K]> };

/** The shape every language file must fill. */
export type Strings = Widen<typeof en>;
